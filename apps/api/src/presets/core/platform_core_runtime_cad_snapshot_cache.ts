import { createHash } from "node:crypto";

export interface CadNativeSnapshotIdentity { table: string; snapshotId: string; sourceSha256: string; totalRows: number; filters?:Record<string,string|string[]> }
type Snapshot<T> = { value: T; identities: CadNativeSnapshotIdentity[]; snapshotId: string };
type Entry = { json: string; bytes: number; at: number; snapshotId: string };
/** Instance-local, bounded, expiring derived data. Never a replacement for ACL or source checks. */
export class CadCandidateSnapshotCache {
  private entries = new Map<string, Entry>();
  private bytes = 0;
  constructor(private options = { maxBytes: 32 * 1024 * 1024, maxEntryBytes: 8 * 1024 * 1024,
    maxEntries: 8, ttlMs: 120_000, now: () => Date.now() }) {}
  private remove(key: string) { const entry=this.entries.get(key); if(entry) this.bytes-=entry.bytes; this.entries.delete(key); }
  get stats() { return {entries:this.entries.size,bytes:this.bytes}; }
  async read<T>(request: { key: string; expectedSnapshot?: string; validate: (identities: CadNativeSnapshotIdentity[]) => Promise<void>;
    build: () => Promise<Snapshot<T>>; signal?: AbortSignal }): Promise<Snapshot<T> & {cacheHit: boolean; cacheBytes: number}> {
    request.signal?.throwIfAborted();
    for (const [key, entry] of this.entries) if (this.options.now()-entry.at>=this.options.ttlMs) this.remove(key);
    const cached = request.expectedSnapshot ? this.entries.get(request.key) : undefined;
    if (cached && cached.snapshotId === request.expectedSnapshot) {
      const snapshot = JSON.parse(cached.json) as Snapshot<T>;
      try { await request.validate(snapshot.identities); request.signal?.throwIfAborted(); }
      catch(error) { this.remove(request.key); throw error; }
      this.entries.delete(request.key); this.entries.set(request.key,cached);
      return {...snapshot,cacheHit:true,cacheBytes:cached.bytes};
    }
    const snapshot = await request.build(); request.signal?.throwIfAborted();
    const json=JSON.stringify(snapshot), bytes=Buffer.byteLength(json);
    if (bytes<=this.options.maxEntryBytes && bytes<=this.options.maxBytes && this.options.maxEntries>0) {
      this.remove(request.key);
      while(this.entries.size && (this.bytes+bytes>this.options.maxBytes || this.entries.size>=this.options.maxEntries)) this.remove(this.entries.keys().next().value!);
      this.entries.set(request.key,{json,bytes,at:this.options.now(),snapshotId:snapshot.snapshotId}); this.bytes+=bytes;
    }
    return {...snapshot,cacheHit:false,cacheBytes:bytes};
  }
}
const caches = new WeakMap<object,CadCandidateSnapshotCache>();
export function cadCandidateSnapshotCache(owner: object) {
  let cache=caches.get(owner); if(!cache){cache=new CadCandidateSnapshotCache();caches.set(owner,cache);} return cache;
}
export function cadCandidateSnapshotCacheKey(scope: Record<string,unknown>) {
  return createHash("sha256").update(JSON.stringify({ruleVersion:"cad-filtered-snapshot-v1",...scope})).digest("hex");
}
