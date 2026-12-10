import {Worker} from 'node:worker_threads';
import {createHash} from 'node:crypto';
import {PlatformOperationError} from '../../operations/platform_operation_registry.js';
import {cadDigest} from '../cad_source.js';
import {CAD_DRAFTING_LIMITS, cadDraftingCreateSchema, type CadDraftingCreateInput} from './cad_drafting_contract.js';
import type {compileDraftingDxf} from './cad_drafting_dxf.js';

type CompiledDrawing = ReturnType<typeof compileDraftingDxf>;
let active = 0;

function unavailable(message: string, status = 503): PlatformOperationError {
  return new PlatformOperationError('cad_drafting_unavailable', message, status);
}

export function captureCadDraftingInput(value: Readonly<Record<string, unknown>>) {
  const digest = cadDigest(value);
  const parsed = cadDraftingCreateSchema.safeParse(value);
  if (!parsed.success || Buffer.byteLength(JSON.stringify(parsed.data), 'utf8') > CAD_DRAFTING_LIMITS.inputBytes) {
    throw new PlatformOperationError('cad_drafting_invalid', 'Invalid bounded 2D drafting document.', 400);
  }
  if (cadDigest(parsed.data) !== digest || cadDigest(value) !== digest) {
    throw unavailable('The drawing request changed while its parameters were captured.', 409);
  }
  return {input: parsed.data, digest};
}

const workerSource = `const {parentPort,workerData}=require('node:worker_threads');
(async()=>{try {
 const module=workerData.sourceMode ? await (await import(workerData.tsxUrl)).tsImport(workerData.moduleUrl,workerData.parentUrl) : await import(workerData.moduleUrl);
 const value=module.compileDraftingDxf(workerData.input);
 parentPort.postMessage({ok:true,value});
} catch(error) {
 parentPort.postMessage({ok:false,code:error?.code==='cad_drafting_invalid'?'cad_drafting_invalid':'cad_drafting_unavailable',
 status:Number.isInteger(error?.status)&&error.status>=400&&error.status<=599?error.status:503,
 message:error?.code==='cad_drafting_invalid'&&typeof error.message==='string'?error.message.slice(0,1024):'Drawing reference compilation failed.'});
}})();`;

/** Uses the existing bounded server-worker lifecycle for numerical reference
 * compilation. Resolution waits for worker termination before releasing capacity. */
export async function compileCadDraftingInWorker(input: CadDraftingCreateInput, signal?: AbortSignal,
  options: {timeoutMs?: number} = {}): Promise<CompiledDrawing> {
  signal?.throwIfAborted();
  if (active >= 2) throw unavailable('Drawing reference compiler capacity is busy.');
  active++;
  try {
    const sourceMode = new URL(import.meta.url).pathname.endsWith('.ts');
    const moduleUrl = new URL('./cad_drafting_dxf.' + (sourceMode ? 'ts' : 'js'), import.meta.url).href;
    const worker = new Worker(workerSource, {eval: true, execArgv: [],
      resourceLimits: {maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 16, stackSizeMb: 4},
      workerData: {input, moduleUrl, parentUrl: import.meta.url, sourceMode,
        ...(sourceMode ? {tsxUrl: import.meta.resolve('tsx/esm/api')} : {})}});
    const exited = new Promise<void>(resolve => worker.once('exit', () => resolve()));
    return await new Promise<CompiledDrawing>((resolve, reject) => {
      let settled = false;
      const finish = (error?: unknown, value?: CompiledDrawing) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        void (async () => {
          let terminationError: unknown;
          try {await worker.terminate();} catch (failure) {terminationError = failure;}
          await exited;
          if (error) reject(error);
          else if (terminationError) reject(terminationError);
          else resolve(value!);
        })();
      };
      const abort = () => finish(signal?.reason ?? new Error('Drawing reference compilation aborted.'));
      const timer = setTimeout(() => finish(unavailable('Drawing reference compilation exceeded its time budget.')),
        Math.max(1, Math.min(30000, options.timeoutMs ?? 30000)));
      signal?.addEventListener('abort', abort, {once: true});
      if (signal?.aborted) return abort();
      worker.once('message', (raw: unknown) => {
        try {
          if (!raw || typeof raw !== 'object') return finish(unavailable('Drawing compiler returned an invalid response.', 502));
          const result = raw as Record<string, unknown>;
          if (result.ok === false) {
            const status = typeof result.status === 'number' && Number.isInteger(result.status)
              && result.status >= 400 && result.status <= 599 ? result.status : 503;
            const code = result.code === 'cad_drafting_invalid' ? result.code : 'cad_drafting_unavailable';
            const message = typeof result.message === 'string' ? result.message.slice(0, 1024) : 'Drawing reference compilation failed.';
            return finish(new PlatformOperationError(code, message, status));
          }
          const value = result.value as CompiledDrawing | undefined;
          if (result.ok !== true || !value || !(value.bytes instanceof Uint8Array)
              || value.bytes.length > CAD_DRAFTING_LIMITS.artifactBytes || typeof value.content !== 'string'
              || Buffer.byteLength(value.content, 'utf8') !== value.bytes.length
              || createHash('sha256').update(value.bytes).digest('hex') !== value.sha256
              || !Buffer.from(value.bytes).equals(Buffer.from(value.content, 'utf8'))
              || cadDigest(value.input) !== cadDigest(input)) {
            return finish(unavailable('Drawing compiler output did not match the captured document.', 502));
          }
          finish(undefined, {...value, bytes: Buffer.from(value.bytes)});
        } catch {
          finish(unavailable('Drawing compiler returned an invalid document.', 502));
        }
      });
      worker.once('error', () => finish(unavailable('Drawing reference compiler failed.')));
      worker.once('exit', () => {if (!settled) finish(unavailable('Drawing reference compiler stopped before completion.'));});
    });
  } finally {
    active--;
  }
}
