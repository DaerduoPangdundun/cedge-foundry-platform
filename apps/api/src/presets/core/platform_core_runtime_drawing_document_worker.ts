import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {readFile} from "node:fs/promises";
import {prepareDrawingDocumentDisplayExecution, DrawingDocumentCapacityError as SharedDisplayCapacityError,
  type DrawingDocumentDisplayWorkerRequest} from '@foundry-platform/drawing-document-engine';

export const DRAWING_DOCUMENT_MAX_BYTES = 32 * 1024 * 1024;
export const DRAWING_DOCUMENT_MAX_PAGES = 500;
const MAX_WORKER_OUTPUT = 7 * 1024 * 1024;
const WORKER_TIMEOUT_MS = 20_000;
const WORKER_TERMINATION_GRACE_MS = 1_000;
let active = false;
const MIB = 1024 * 1024;
const pending: Array<{resolve:()=>void;reject:(error:unknown)=>void;signal?:AbortSignal;abort:()=>void}> = [];

export class DrawingDocumentCapacityError extends Error {code = "requires_capacity";}
export class DrawingDocumentBusyError extends DrawingDocumentCapacityError {override code = "renderer_busy";retryable = true;retryAfterMs = WORKER_TIMEOUT_MS;}

/** Polling can miss native short peaks; a reported Linux peak must also fit. */
export function enforceDrawingDocumentPeakRss(resourceUsage:unknown,rssLimitBytes:number,platform:string=process.platform){
  if(platform!=="linux")return;
  const usage=resourceUsage&&typeof resourceUsage==="object"?resourceUsage as Record<string,unknown>:{};
  if(typeof usage.peakRssKiB!=="number"||!Number.isFinite(usage.peakRssKiB)||usage.peakRssKiB<=0)throw new Error("The renderer returned invalid Linux memory measurements.");
  if(usage.peakRssKiB*1024>rssLimitBytes)throw new DrawingDocumentCapacityError(`The selected PDF exceeded its ${Math.floor(rssLimitBytes/MIB)} MiB renderer RSS budget. Use a smaller source or increase the configured document-renderer memory budget together with application memory capacity.`);
}

async function acquireRenderer(signal?:AbortSignal):Promise<void>{
  signal?.throwIfAborted();
  if(!active){active=true;return;}
  if(pending.length>=8)throw new DrawingDocumentBusyError("The document renderer queue is full; retry after a page completes.");
  return new Promise((resolve,reject)=>{
    const entry={resolve,reject,signal,abort:()=>{
      const index=pending.indexOf(entry);if(index>=0)pending.splice(index,1);
      reject(signal?.reason??new Error("Document rendering was canceled."));
    }};
    pending.push(entry);signal?.addEventListener("abort",entry.abort,{once:true});
    if(signal?.aborted)entry.abort();
  });
}
function releaseRenderer(){
  while(pending.length){
    const next=pending.shift()!;next.signal?.removeEventListener("abort",next.abort);
    if(next.signal?.aborted){next.reject(next.signal.reason);continue;}
    next.resolve();return;
  }
  active=false;
}

/** Measured renderer working set plus source-buffer and raster headroom; the AS limit reserves 64 MiB for mappings above the RSS budget. */
export function drawingDocumentMemoryBudget(inputBytes: number, cgroup?: {maximum: number; current: number}, capturedMemoryLimitMiB?:number) {
  const requiredBytes = 80 * MIB + 2 * inputBytes;
  const configuredLimit = capturedMemoryLimitMiB ?? Number(process.env.FOUNDRY_DRAWING_DOCUMENT_MAX_MEMORY_MIB ?? 192);
  const memoryLimitMiB = Number.isInteger(configuredLimit) && configuredLimit >= 128 && configuredLimit <= 512 ? configuredLimit : 192;
  if (cgroup && cgroup.maximum - cgroup.current < requiredBytes) throw new DrawingDocumentCapacityError(
    `The PDF renderer requires ${Math.ceil(requiredBytes / MIB)} MiB of available memory for this file; the application currently has ${Math.max(0,Math.floor((cgroup.maximum-cgroup.current)/MIB))} MiB. Use a smaller PDF or increase application memory capacity.`);
  const configuredRssLimitBytes=(memoryLimitMiB-64)*MIB;
  // The child's own PDF bytes are already counted in its RSS. Reserve one Node
  // source buffer and 16 MiB of parent/output headroom, without subtracting them twice.
  const rssLimitBytes = cgroup ? Math.max(64 * MIB, Math.min(configuredRssLimitBytes, cgroup.maximum - cgroup.current - inputBytes - 16 * MIB)) : configuredRssLimitBytes;
  return {memoryLimitMiB, rssLimitBytes, requiredBytes, cgroup: cgroup ?? null};
}
async function currentCgroupBudget(inputBytes: number,capturedMemoryLimitMiB?:number) {
  if (process.platform !== "linux") return drawingDocumentMemoryBudget(inputBytes,undefined,capturedMemoryLimitMiB);
  for (const [limitPath,currentPath] of [["/sys/fs/cgroup/memory.max","/sys/fs/cgroup/memory.current"],
    ["/sys/fs/cgroup/memory/memory.limit_in_bytes","/sys/fs/cgroup/memory/memory.usage_in_bytes"]]) {
    try {
      const [limit,current] = await Promise.all([readFile(limitPath,"utf8"),readFile(currentPath,"utf8")]);
      const maximum = Number(limit.trim()), usage = Number(current.trim());
      if (Number.isFinite(maximum) && maximum > 0 && maximum < Number.MAX_SAFE_INTEGER && Number.isFinite(usage) && usage >= 0)
        return drawingDocumentMemoryBudget(inputBytes,{maximum,current:usage},capturedMemoryLimitMiB);
    } catch (error) {if (error instanceof DrawingDocumentCapacityError) throw error;}
  }
  return drawingDocumentMemoryBudget(inputBytes,undefined,capturedMemoryLimitMiB);
}

export type DrawingDocumentWorkerRequest = {
  operation: "inspect" | "page"; rotation: 0 | 90 | 180 | 270; pageNumber: number; pageStart: number; pageLimit: number;
};
export type DrawingDocumentWorkerResponse = { metadata: Record<string, unknown>; image: Buffer };
export type DrawingDocumentRegionWorkerRequest = {
  operation: "region"; sourceSha256: string; pageNumber: number; rotation: 0 | 90 | 180 | 270;
  expectedFrame: {coordinateSystem: "page-points-y-up"; pageNumber: number; width: number; height: number;
    rotation: 0 | 90 | 180 | 270; cropBox: [number, number, number, number]};
  roi: [number, number, number, number]; maxEdge: 960; maxDpi: 600;
  /** Preview density cap; omitted OCR requests retain their fixed original policy. */
  pixelsPerPagePoint?: number;
};
export type DrawingDocumentVisualWorkerRequest = {
  operation: "compare_visual"; pairingConfirmed: true; matrix: [number, number, number, number, number, number];
  sources: Array<{sourceSha256: string; sizeBytes: number; pageNumber: number; expectedFrame: DrawingDocumentRegionWorkerRequest["expectedFrame"]}>;
  bounds?: [number, number, number, number]; excludedBounds: Array<[number, number, number, number]>;
  pixelTolerance: number; registrationTolerancePixels: number; minRegionPixels: number;
  /** Fixed target density; omitted comparisons preserve automatic sampling. */
  pixelsPerPagePoint?: number;
};

/** A separate display-only operation never enters the formal visual/measurement schemas. */
export type {DrawingDocumentComparisonDisplayWorkerRequest, DrawingDocumentComparisonBatchDisplayWorkerRequest, DrawingDocumentPageDisplayWorkerRequest} from '@foundry-platform/drawing-document-engine';
import type {DrawingDocumentComparisonDisplayWorkerRequest, DrawingDocumentComparisonBatchDisplayWorkerRequest, DrawingDocumentPageDisplayWorkerRequest} from '@foundry-platform/drawing-document-engine';
export type DrawingDocumentComparisonDisplayRuntime=Readonly<{pythonExecutable:string;memoryLimitMiB:number}>;
export function captureDrawingDocumentComparisonDisplayRuntime():DrawingDocumentComparisonDisplayRuntime{
  const configured=Number(process.env.FOUNDRY_DRAWING_DOCUMENT_MAX_MEMORY_MIB??192);
  return Object.freeze({pythonExecutable:process.env.FOUNDRY_DRAWING_DOCUMENT_PYTHON?.trim()||(process.platform==="win32"?"python":"python3"),
    memoryLimitMiB:Number.isInteger(configured)&&configured>=128&&configured<=512?configured:192});
}
export function runDrawingDocumentComparisonDisplayWorkerFromSources(loadContent:()=>Promise<Buffer>, expectedBytes:number,
  request:DrawingDocumentComparisonDisplayWorkerRequest, signal?:AbortSignal,runtime:DrawingDocumentComparisonDisplayRuntime=captureDrawingDocumentComparisonDisplayRuntime()):Promise<DrawingDocumentWorkerResponse>{
  const captured=structuredClone(request),load=loadContent,profile=Object.freeze({pythonExecutable:runtime.pythonExecutable,memoryLimitMiB:runtime.memoryLimitMiB});
  if(typeof profile.pythonExecutable!=="string"||!profile.pythonExecutable.trim()||profile.pythonExecutable.length>4096||!Number.isInteger(profile.memoryLimitMiB)||profile.memoryLimitMiB<128||profile.memoryLimitMiB>512)
    return Promise.reject(new Error("The fixed comparison display runtime is unavailable."));
  return runIntegratedDisplay(load,expectedBytes,captured,signal,profile);
}

/** Two display tiles share sources, policy and one fixed renderer reservation. */
export function captureDrawingDocumentComparisonBatchDisplayRuntime():DrawingDocumentComparisonDisplayRuntime{
  const current=captureDrawingDocumentComparisonDisplayRuntime();
  return Object.freeze({pythonExecutable:current.pythonExecutable,memoryLimitMiB:Math.min(192,current.memoryLimitMiB)});
}
export function runDrawingDocumentComparisonBatchDisplayWorkerFromSources(loadContent:()=>Promise<Buffer>,expectedBytes:number,
  request:DrawingDocumentComparisonBatchDisplayWorkerRequest,signal?:AbortSignal,
  runtime:DrawingDocumentComparisonDisplayRuntime=captureDrawingDocumentComparisonBatchDisplayRuntime()):Promise<DrawingDocumentWorkerResponse>{
  const captured=structuredClone(request),load=loadContent,profile=Object.freeze({pythonExecutable:runtime.pythonExecutable,memoryLimitMiB:runtime.memoryLimitMiB});
  if(captured.operation!=="comparison_region_batch_display"||typeof profile.pythonExecutable!=="string"||!profile.pythonExecutable.trim()
    ||profile.pythonExecutable.length>4096||!Number.isInteger(profile.memoryLimitMiB)||profile.memoryLimitMiB<128||profile.memoryLimitMiB>192)
    return Promise.reject(new Error("The fixed comparison batch display runtime is unavailable."));
  return runIntegratedDisplay(load,expectedBytes,captured,signal,profile);
}

/** Independent original-page display lane; legacy region/OCR and formal proof keep their original policy. */
export function runDrawingDocumentPageDisplayWorkerFromSource(loadContent:()=>Promise<Buffer>,expectedBytes:number,
  request:DrawingDocumentPageDisplayWorkerRequest,signal?:AbortSignal,runtime:DrawingDocumentComparisonDisplayRuntime=captureDrawingDocumentComparisonDisplayRuntime()):Promise<DrawingDocumentWorkerResponse>{
  const captured=structuredClone(request),load=loadContent,profile=Object.freeze({pythonExecutable:runtime.pythonExecutable,memoryLimitMiB:runtime.memoryLimitMiB});
  if(typeof profile.pythonExecutable!=="string"||!profile.pythonExecutable.trim()||profile.pythonExecutable.length>4096||!Number.isInteger(profile.memoryLimitMiB)||profile.memoryLimitMiB<128||profile.memoryLimitMiB>512)
    return Promise.reject(new Error("The fixed original-page display runtime is unavailable."));
  return runIntegratedDisplay(load,expectedBytes,captured,signal,profile);
}

/** The API retains its existing native slot and authority fences. The shared
 * engine owns all display scripts, seals, input checks and process supervision. */
async function runIntegratedDisplay(load:()=>Promise<Buffer>, expectedBytes:number, request:DrawingDocumentDisplayWorkerRequest,
  signal:AbortSignal|undefined, runtime:DrawingDocumentComparisonDisplayRuntime):Promise<DrawingDocumentWorkerResponse>{
  const execute=prepareDrawingDocumentDisplayExecution(load,expectedBytes,request,runtime,signal);
  await acquireRenderer(signal);
  try{return await execute();}
  catch(error){if(error instanceof SharedDisplayCapacityError)throw new DrawingDocumentCapacityError(error.message);throw error;}
  finally{releaseRenderer();}
}

/** A fixed script consumes authorized bytes over stdin; client paths and code are never executed. */
export async function runDrawingDocumentWorker(content: Buffer, request: DrawingDocumentWorkerRequest, signal?: AbortSignal): Promise<DrawingDocumentWorkerResponse> {
  if (content.byteLength > DRAWING_DOCUMENT_MAX_BYTES) throw new Error("The PDF exceeds the 32 MiB document-processing limit.");
  return runDrawingDocumentWorkerFromSource(async()=>content, content.byteLength, request, signal);
}

/** At most eight metadata-only waiters acquire before the project blob read. */
export async function runDrawingDocumentWorkerFromSource(loadContent:()=>Promise<Buffer>, expectedBytes:number, request:DrawingDocumentWorkerRequest, signal?:AbortSignal):Promise<DrawingDocumentWorkerResponse>{
  return runDrawingDocumentBinaryWorkerFromSource(loadContent, expectedBytes, request, signal);
}

/** A fixed source-region renderer, separate from the frozen inspect/page parser. */
export async function runDrawingDocumentRegionWorkerFromSource(loadContent:()=>Promise<Buffer>, expectedBytes:number,
  request:DrawingDocumentRegionWorkerRequest, signal?:AbortSignal):Promise<DrawingDocumentWorkerResponse>{
  return runDrawingDocumentBinaryWorkerFromSource(loadContent, expectedBytes, request, signal);
}

/** The same lazy input, memory, abort, real-child-close and queue boundary protects both sources. */
export async function runDrawingDocumentVisualWorkerFromSources(loadContent:()=>Promise<Buffer>, expectedBytes:number,
  request:DrawingDocumentVisualWorkerRequest, signal?:AbortSignal):Promise<DrawingDocumentWorkerResponse>{
  return runDrawingDocumentBinaryWorkerFromSource(loadContent, expectedBytes, request, signal);
}

async function runDrawingDocumentBinaryWorkerFromSource(loadContent:()=>Promise<Buffer>, expectedBytes:number,
  request:DrawingDocumentWorkerRequest | DrawingDocumentRegionWorkerRequest | DrawingDocumentVisualWorkerRequest, signal?:AbortSignal):Promise<DrawingDocumentWorkerResponse>{
  signal?.throwIfAborted();
  if (!Number.isSafeInteger(expectedBytes)||expectedBytes<1||expectedBytes > DRAWING_DOCUMENT_MAX_BYTES) throw new Error("The PDF must contain between 1 byte and 32 MiB.");
  await acquireRenderer(signal);
  try {
    signal?.throwIfAborted();
    const budget = await currentCgroupBudget(expectedBytes), content = await loadContent();
    if(content.byteLength !== expectedBytes)throw new Error("The PDF byte length changed during the authorized read.");
    signal?.throwIfAborted();
    const python = process.env.FOUNDRY_DRAWING_DOCUMENT_PYTHON?.trim() || (process.platform === "win32" ? "python" : "python3");
    const worker = fileURLToPath(new URL(request.operation === "compare_visual" ? "./drawing_document_visual_compare_worker.py"
      : request.operation === "region" ? "./drawing_document_region_worker.py" : "./drawing_document_worker.py", import.meta.url));
    const runtimeMemoryLimitMiB = request.operation === "region" ? Math.min(192, budget.memoryLimitMiB) : budget.memoryLimitMiB;
    const rssLimitBytes = request.operation === "region" ? Math.min(128 * MIB, budget.rssLimitBytes) : budget.rssLimitBytes;
    return await new Promise((resolve, reject) => {
      const child = spawn(python, ["-I", worker], {windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"]});
      let settled = false, exited = false, outputBytes = 0, failure: Error | undefined;
      let terminationTimer: ReturnType<typeof setTimeout> | undefined;
      const chunks: Buffer[] = [];
      const cleanup = () => {
        clearTimeout(timer); clearTimeout(terminationTimer); clearInterval(memoryMonitor); signal?.removeEventListener("abort", abort);
      };
      // A rejected Promise is not evidence that a native worker exited. Keep the
      // renderer slot (and any outer heavy-worker reservation) until real close.
      const stop = (error: Error) => {
        if (settled || failure) return;
        failure = error; clearTimeout(timer); clearInterval(memoryMonitor); signal?.removeEventListener("abort", abort);
        chunks.length = 0;
        child.stdin.destroy();
        if (!exited) {
          try { child.kill(); } catch { /* Still retain the slot until close. */ }
          terminationTimer = setTimeout(() => {
            if (!exited && !settled) { try { child.kill("SIGKILL"); } catch { /* Failure remains fail-closed; never overlap a live child. */ } }
          }, WORKER_TERMINATION_GRACE_MS);
        }
      };
      const abort = () => stop(new Error("Document rendering was canceled."));
      const timer = setTimeout(() => stop(new Error("Document rendering exceeded its 20 second time limit.")), WORKER_TIMEOUT_MS);
      const memoryMonitor = setInterval(()=>{
        if(process.platform!=="linux"||!child.pid||settled||failure)return;
        void readFile(`/proc/${child.pid}/status`,"utf8").then(status=>{
          const rss = /VmRSS:\s+(\d+)\s+kB/u.exec(status);
          if(rss && Number(rss[1])*1024>rssLimitBytes)stop(new DrawingDocumentCapacityError(`The selected PDF exceeded its ${Math.floor(rssLimitBytes/MIB)} MiB renderer RSS budget. Use a smaller source or increase the configured document-renderer memory budget together with application memory capacity.`));
        }).catch(()=>undefined);
      },40);
      signal?.addEventListener("abort", abort, {once: true});
      child.on("error", () => stop(new Error("The project PDF renderer is unavailable; configure the drawing-document capability runtime.")));
      child.on("exit", () => { exited = true; clearTimeout(terminationTimer); });
      child.stdin.on("error", () => { /* Early worker rejection is read from its bounded stdout. */ });
      child.stderr.on("data", () => { /* Do not expose worker paths or native diagnostics to applications. */ });
      child.stdout.on("data", (chunk: Buffer) => {
        if (failure || settled) return;
        outputBytes += chunk.byteLength;
        if (outputBytes > MAX_WORKER_OUTPUT) stop(new Error("The document preview exceeds the worker output limit."));
        else chunks.push(chunk);
      });
      child.on("close", code => {
        if (settled) return;
        exited = true; settled = true; cleanup();
        if (failure) { reject(failure); return; }
        try {
          const output = Buffer.concat(chunks), newline = output.indexOf(10);
          if (newline < 0 || newline > 256*1024) throw new Error("The project PDF renderer returned invalid output.");
          const metadata = JSON.parse(output.subarray(0, newline).toString("utf8")) as Record<string, unknown>;
          if (code !== 0 || metadata.ok !== true) {
            const message=typeof metadata.error === "string" ? metadata.error : "The project PDF renderer failed.";
            if(metadata.code==="requires_capacity")throw new DrawingDocumentCapacityError(message);
            throw new Error(message);
          }
          enforceDrawingDocumentPeakRss(metadata.resourceUsage,rssLimitBytes);
          const image = output.subarray(newline + 1), render = metadata.render as Record<string, unknown> | undefined;
          if (request.operation !== "inspect" && (!render || render.sizeBytes !== image.byteLength || image.byteLength < 8 || image.byteLength > 6 * 1024 * 1024
            || !image.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])))) throw new Error("The document page image is invalid.");
          if (request.operation === "inspect" && image.byteLength !== 0) throw new Error("Document inspection returned an unexpected binary payload.");
          resolve({metadata, image});
        } catch (error) { reject(error instanceof Error ? error : new Error("The project PDF renderer failed.")); }
      });
      if (signal?.aborted) abort();
      if (!failure) {
        try {
          const header=Buffer.from(JSON.stringify({...request,runtimeMemoryLimitMiB}) + "\n");
          child.stdin.write(header);
          child.stdin.end(content);
        } catch (error) { stop(error instanceof Error ? error : new Error("The project PDF renderer input failed.")); }
      }
    });
  } finally { releaseRenderer(); }
}
