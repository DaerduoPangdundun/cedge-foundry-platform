import { createHash } from 'node:crypto';
import type { PlatformBlobStore } from '../../core/persistence/platform_blob_store.js';
import { cadDenied, cadStreamNext } from './cad_source.js';

const JOIN_MS = 40;
const MAX_WINDOWS = 8;

type Artifact = {blobRef:string;sizeBytes:number;sha256:string};
type Window = {offset:number;length:number;chunks:Buffer[];signal?:AbortSignal;resolve:(bytes:Buffer)=>void;reject:(error:unknown)=>void};
type Batch = { add(window:Window):boolean; scan():Promise<void> };

/** Concurrent callers can share a single verified snapshot, with independently owned output bytes. */
export function createCadSceneWindowReader(store: Pick<PlatformBlobStore,'stream'>) {
  const pending = new Map<string,Batch>();

  function createBatch(artifact: Artifact, batchKey?:string):Batch {
    const windows:Window[] = [];
    const controller = new AbortController();
    let total = 0, accepting = true;
    const closeAdmission = () => {
      accepting = false;
      if (batchKey && pending.get(batchKey) === batch) pending.delete(batchKey);
    };
    const stopIfUnused = () => {
      if (windows.every(window=>window.signal?.aborted)) {
        closeAdmission();
        controller.abort();
      }
    };
    const batch:Batch = {
      add(window) {
        // A late caller can join while its entire byte window is still ahead of the scan.
        if (!accepting || windows.length >= MAX_WINDOWS || window.offset < total) return false;
        windows.push(window);
        window.signal?.addEventListener('abort',stopIfUnused,{once:true});
        return true;
      },
      scan,
    };
    return batch;

    async function scan() {
      try {
        stopIfUnused();
        controller.signal.throwIfAborted();
        const iterator = store.stream(artifact.blobRef)[Symbol.asyncIterator]();
        const digest = createHash('sha256');
        try {
          while (true) {
            const next = await cadStreamNext(iterator,controller.signal);
            if(next.done) break;
            const start = total, chunk = next.value;
            total += chunk.length;
            if (total > artifact.sizeBytes) return cadDenied('CAD artifact exceeds its stored size.',409);
            digest.update(chunk);
            for (const window of windows) {
              if (window.signal?.aborted) continue;
              const from = Math.max(window.offset,start), to = Math.min(window.offset+window.length,total);
              if (to > from) window.chunks.push(Buffer.from(chunk.subarray(from-start,to-start)));
            }
          }
        } finally {
          closeAdmission();
          const closing = iterator.return?.();
          if (closing) {
            void closing.catch(()=>undefined);
            if (!controller.signal.aborted) {
              await cadStreamNext({next:async()=>({done:true as const,value:await closing})},controller.signal);
            }
          }
        }
        if (total !== artifact.sizeBytes || digest.digest('hex') !== artifact.sha256) return cadDenied('CAD artifact integrity changed.',409);
        for (const window of windows) window.resolve(Buffer.concat(window.chunks));
      } catch (error) {
        for (const window of windows) window.reject(error);
      } finally {
        closeAdmission();
        for (const window of windows) window.signal?.removeEventListener('abort',stopIfUnused);
      }
    }
  }

  return async (key:string|undefined, artifact:Artifact, offset:number, length:number, signal?:AbortSignal) => {
    signal?.throwIfAborted();
    const read = new Promise<Buffer>((resolve,reject)=>{
      const window = {offset,length,signal,resolve,reject,chunks:[]};
      const batchKey = key && JSON.stringify([key,artifact.blobRef,artifact.sha256,artifact.sizeBytes]);
      const existing = batchKey ? pending.get(batchKey) : undefined;
      if (existing?.add(window)) return;
      const batch = createBatch(artifact,batchKey);
      batch.add(window);
      if (!batchKey || existing) {void batch.scan();return;}
      pending.set(batchKey,batch);
      setTimeout(()=>{void batch.scan();},JOIN_MS);
    });
    // Observe late batch failures even if this one caller has already cancelled.
    void read.catch(()=>undefined);
    const result = await cadStreamNext({next:async()=>({done:true as const,value:await read})},signal);
    signal?.throwIfAborted();
    return result.value as Buffer;
  };
}
