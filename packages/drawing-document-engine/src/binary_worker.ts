import {spawn} from "node:child_process";
import {readFile} from "node:fs/promises";
import {workerAssetPath,DRAWING_DOCUMENT_ENGINE_BUNDLE,type DrawingDocumentWorkerRuntime} from "./native_runtime.js";
import {DrawingDocumentWorkerError} from "./errors.js";
import type {DrawingDocumentDisplayWorkerRequest} from './display_types.js';
import {DRAWING_DOCUMENT_MAX_BYTES,DrawingDocumentCapacityError,currentCgroupBudget,enforceDrawingDocumentPeakRss} from "./memory.js";
const MAX_WORKER_OUTPUT = 7 * 1024 * 1024, WORKER_TIMEOUT_MS=20_000, WORKER_TERMINATION_GRACE_MS=1_000, MIB=1024*1024;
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

export async function runDrawingDocumentBinaryWorkerFromSource(loadContent:()=>Promise<Buffer>, expectedBytes:number,
  request:DrawingDocumentWorkerRequest | DrawingDocumentRegionWorkerRequest | DrawingDocumentVisualWorkerRequest | DrawingDocumentDisplayWorkerRequest, runtime: DrawingDocumentWorkerRuntime, signal?:AbortSignal,authorize?:()=>Promise<void>,onWorkerClosed?:()=>Promise<void>):Promise<DrawingDocumentWorkerResponse>{
  signal?.throwIfAborted();
  const batch = request.operation === 'comparison_region_batch_display';
  if (!Number.isSafeInteger(expectedBytes)||expectedBytes<1||expectedBytes > DRAWING_DOCUMENT_MAX_BYTES) throw new Error("The PDF must contain between 1 byte and 32 MiB.");
  {
    signal?.throwIfAborted();
    const budget = await currentCgroupBudget(expectedBytes,runtime.memoryLimitMiB), content = await loadContent();
    if(content.byteLength !== expectedBytes)throw new Error("The PDF byte length changed during the authorized read.");
    signal?.throwIfAborted();
    const python = runtime.pythonExecutable;
    const worker = await workerAssetPath(request.operation);
    const runtimeMemoryLimitMiB = request.operation === "region" ? Math.min(192, budget.memoryLimitMiB) : budget.memoryLimitMiB;
    const rssLimitBytes = request.operation === "region" ? Math.min(128 * MIB, budget.rssLimitBytes) : budget.rssLimitBytes;
    await authorize?.();signal?.throwIfAborted();
    const result=await new Promise<DrawingDocumentWorkerResponse>((resolve, reject) => {
      const child = spawn(python, ["-I", "-B", worker], {windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"]});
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
      const timer = setTimeout(() => stop(batch ? new DrawingDocumentCapacityError('The comparison display batch exceeded its fixed 20 second time limit.') : new Error("Document rendering exceeded its 20 second time limit.")), WORKER_TIMEOUT_MS);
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
        if (outputBytes > (batch ? 6*MIB+16*1024+1 : MAX_WORKER_OUTPUT)) stop(batch ? new DrawingDocumentCapacityError('The comparison display batch exceeds its fixed aggregate output budget.') : new Error("The document preview exceeds the worker output limit."));
        else chunks.push(chunk);
      });
      child.on("close", code => {
        if (settled) return;
        exited = true; settled = true; cleanup();
        const finish=async()=>{
          await onWorkerClosed?.();
          if (failure) throw failure;
          const output = Buffer.concat(chunks), newline = output.indexOf(10);
          if (newline < 0 || newline > (batch ? 16*1024 : 256 * 1024)) throw new Error("The project PDF renderer returned invalid output.");
          const metadata = JSON.parse(output.subarray(0, newline).toString("utf8")) as Record<string, unknown>;
          if (code !== 0 || metadata.ok !== true) {
            const message=typeof metadata.error === "string" ? metadata.error : "The project PDF renderer failed.";
            if(metadata.code==="requires_capacity")throw new DrawingDocumentCapacityError(message);
            throw new DrawingDocumentWorkerError(typeof metadata.code === "string" && /^[a-z0-9_]{1,128}$/u.test(metadata.code) ? metadata.code : "worker_failed", message);
          }
          if (request.operation === "inspect" || request.operation === "page") {
            const document=metadata.document as Record<string,unknown>|undefined;
            if(!document||typeof document!=="object"||Array.isArray(document)||document.parser!=="pymupdf"||document.parserVersion!==DRAWING_DOCUMENT_ENGINE_BUNDLE.python.pymupdf)
              throw new DrawingDocumentWorkerError("renderer_unavailable","The PDF parser differs from the fixed engine bundle.");
          }
          enforceDrawingDocumentPeakRss(metadata.resourceUsage,rssLimitBytes);
          const image = output.subarray(newline + 1), render = metadata.render as Record<string, unknown> | undefined;
          if (batch && image.byteLength > 6*MIB) throw new DrawingDocumentCapacityError('The comparison display batch exceeds its fixed aggregate PNG budget.');
          if (request.operation !== "inspect" && (!render || render.sizeBytes !== image.byteLength || image.byteLength < 8 || image.byteLength > 6 * 1024 * 1024
            || !image.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])))) throw new Error("The document page image is invalid.");
          if (request.operation === "inspect" && image.byteLength !== 0) throw new Error("Document inspection returned an unexpected binary payload.");
          return {metadata, image};
        };
        void finish().then(resolve,error=>reject(error instanceof Error ? error : new Error("The project PDF renderer failed.")));
      });
      if (signal?.aborted) abort();
      if (!failure) {
        try {
          const header = Buffer.from(JSON.stringify({...request,runtimeMemoryLimitMiB}) + "\n");
          if (batch && header.byteLength > 16*1024) throw new Error('The comparison display batch request exceeds its fixed header budget.');
          child.stdin.write(header);
          child.stdin.end(content);
        } catch (error) { stop(error instanceof Error ? error : new Error("The project PDF renderer input failed.")); }
      }
    });
    await authorize?.();signal?.throwIfAborted();return result;
  }
}
