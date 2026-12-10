import {spawn} from "node:child_process";
import {readFile} from "node:fs/promises";
import {workerAssetPath, DRAWING_DOCUMENT_ENGINE_BUNDLE, type DrawingDocumentWorkerRuntime} from "./native_runtime.js";
import {DrawingDocumentWorkerError} from "./errors.js";
import type {DrawingDocumentIndexMessage, DrawingDocumentIndexSummary} from "./index_types.js";
import {PDF_INDEX_LIMITS, parsePdfIndexHeader, parsePdfIndexRecord, parsePdfIndexSummary} from "./index_contract.js";
import {assertDrawingDocumentIndexRecordPreparation, prepareDrawingDocumentIndexRecord, readDrawingDocumentPreparedIndexRecord,
  type DrawingDocumentIndexRecordPreparation, type DrawingDocumentPreparedIndexRecord} from "./clip_path_pool.js";
import {DRAWING_DOCUMENT_MAX_BYTES, DrawingDocumentCapacityError, drawingDocumentMemoryBudget,
  enforceDrawingDocumentPeakRss} from "./memory.js";

const TIMEOUT_MS = 120_000;
const TERMINATION_GRACE_MS = 1_000;

/** Explicit internal host transport. The JSON wire and ordinary onMessage
 * callback remain unchanged. A prepared cap is validation reuse, not authority. */
export interface DrawingDocumentPreparedIndexTransport {
  preparation: DrawingDocumentIndexRecordPreparation;
  onRecord(prepared: DrawingDocumentPreparedIndexRecord, signal: AbortSignal): Promise<void>;
}

async function budgetForSource(bytes: number, runtime: DrawingDocumentWorkerRuntime) {
  if (process.platform === "linux") {
    for (const [limit, current] of [["/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory.current"],
      ["/sys/fs/cgroup/memory/memory.limit_in_bytes", "/sys/fs/cgroup/memory/memory.usage_in_bytes"]]) {
      try {
        const [maximum, usage] = await Promise.all([readFile(limit!, "utf8"), readFile(current!, "utf8")]);
        const cgroup = {maximum: Number(maximum.trim()), current: Number(usage.trim())};
        if (Number.isSafeInteger(cgroup.maximum) && cgroup.maximum > 0 && Number.isSafeInteger(cgroup.current) && cgroup.current >= 0)
          return drawingDocumentMemoryBudget(bytes, cgroup, runtime.memoryLimitMiB);
      } catch (error) {if (error instanceof DrawingDocumentCapacityError) throw error;}
    }
  }
  return drawingDocumentMemoryBudget(bytes, undefined, runtime.memoryLimitMiB);
}

/** The portable engine owns the shared five-operation admission slot. No source is read before admission. */
export async function streamDrawingDocumentIndex(options: {
  loadContent: () => Promise<Buffer>; expectedBytes: number; sourceSha256: string; pageNumber: number;
  onMessage: (message: DrawingDocumentIndexMessage, signal: AbortSignal) => Promise<void>;
  signal?: AbortSignal; runtime: DrawingDocumentWorkerRuntime; authorize?:()=>Promise<void>;onWorkerClosed?:()=>Promise<void>;
}, preparedTransport?: DrawingDocumentPreparedIndexTransport): Promise<DrawingDocumentIndexSummary> {
  let transport: Readonly<DrawingDocumentPreparedIndexTransport> | undefined;
  if (preparedTransport !== undefined) {
    if (!preparedTransport || typeof preparedTransport !== "object" || Array.isArray(preparedTransport)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(preparedTransport))
      || Object.keys(preparedTransport).length !== 2
      || Object.keys(preparedTransport).some(key => key !== "preparation" && key !== "onRecord"))
      throw new Error("A complete internal prepared-index transport is required.");
    const preparation = preparedTransport.preparation, onRecord = preparedTransport.onRecord;
    assertDrawingDocumentIndexRecordPreparation(preparation);
    if (typeof onRecord !== "function") throw new Error("A prepared-index record consumer is required.");
    transport = Object.freeze({preparation, onRecord: onRecord.bind(preparedTransport)});
  }
  const {signal} = options;
  signal?.throwIfAborted();
  if (!Number.isSafeInteger(options.expectedBytes) || options.expectedBytes < 1 || options.expectedBytes > DRAWING_DOCUMENT_MAX_BYTES
    || !/^[a-f0-9]{64}$/u.test(options.sourceSha256) || !Number.isSafeInteger(options.pageNumber)
    || options.pageNumber < 1 || options.pageNumber > 500) throw new Error("Invalid PDF index source or page.");
  const budget = await budgetForSource(options.expectedBytes, options.runtime), content = await options.loadContent();
  if (content.byteLength !== options.expectedBytes) throw new Error("The PDF changed during its authorized read.");
  signal?.throwIfAborted();
  const python = options.runtime.pythonExecutable;
  const worker = await workerAssetPath("index");
  await options.authorize?.();signal?.throwIfAborted();
  const child = spawn(python, ["-I", "-B", worker], {windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"]});
  let failure: Error | undefined, exited = false, exitCode: number | null = null;
  const consumerController = new AbortController();
  // A shared never-settled Promise would retain one reaction per native record.
  // Each wait removes its own abort listener as soon as the consumer settles.
  const consume = (message: DrawingDocumentIndexMessage, prepared?: DrawingDocumentPreparedIndexRecord) => new Promise<void>((resolve, reject) => {
    const signal = consumerController.signal; let finished = false;
    const settle = (error?: unknown) => {
      if (finished) return;
      finished = true; signal.removeEventListener("abort", abort);
      if (error !== undefined) reject(error); else resolve();
    };
    const abort = () => settle(signal.reason ?? new Error("PDF index consumption stopped."));
    signal.addEventListener("abort", abort, {once: true});
    if (signal.aborted) {abort(); return;}
    void Promise.resolve().then(() => {signal.throwIfAborted();
      return prepared === undefined ? options.onMessage(message, signal) : transport!.onRecord(prepared, signal);})
      .then(() => settle(), error => settle(error));
  });
  let terminationTimer: ReturnType<typeof setTimeout> | undefined;
  const closed = new Promise<void>(resolve => {
    child.once("close", code => {exited = true; exitCode = code; resolve();});
  });
  let closeNotified=false;
  const notifyClosed=async()=>{await closed;if(closeNotified)return;closeNotified=true;await options.onWorkerClosed?.();};
  const stop = (error: Error) => {
    if (failure) return;
    failure = error;
    consumerController.abort(error);
    child.stdin.destroy();
    if (!exited) {
      try {child.kill();} catch { /* Keep the shared slot until actual close. */ }
      terminationTimer = setTimeout(() => {
        if (!exited) {try {child.kill("SIGKILL");} catch { /* Fail closed. */ }}
      }, TERMINATION_GRACE_MS);
    }
  };
  child.once("error", () => stop(new Error("The configured PDF index runtime is unavailable.")));
  child.once("exit", () => {exited = true; clearTimeout(terminationTimer);});
  child.stderr.on("data", () => { /* Native paths and diagnostics never enter application results. */ });
  child.stdin.on("error", () => { /* A bounded error message may still arrive on stdout. */ });
  const abort = () => stop(new Error("PDF indexing was canceled."));
  signal?.addEventListener("abort", abort, {once: true});
  const timer = setTimeout(() => stop(new Error("PDF indexing exceeded its 120 second time limit.")), TIMEOUT_MS);
  const memoryMonitor = setInterval(() => {
    if (process.platform !== "linux" || !child.pid || exited || failure) return;
    void readFile(`/proc/${child.pid}/status`, "utf8").then(status => {
      const rss = /VmRSS:\s+(\d+)\s+kB/u.exec(status);
      if (rss && Number(rss[1]) * 1024 > budget.rssLimitBytes)
        stop(new DrawingDocumentCapacityError("The native PDF index exceeded its renderer RSS budget."));
    }).catch(() => undefined);
  }, 40);
  let pending = Buffer.alloc(0), outputBytes = 0, records = 0, headerSeen = false;
  const kinds = {vector: 0, text: 0, image: 0, clip: 0, context: 0}; let textCharacters = 0;
  let summary: DrawingDocumentIndexSummary | undefined;
  try {
    if (signal?.aborted) abort();
    if (!failure) {
      child.stdin.write(JSON.stringify({operation: "index", sourceSha256: options.sourceSha256,
        pageNumber: options.pageNumber, runtimeMemoryLimitMiB: budget.memoryLimitMiB}) + "\n");
      child.stdin.end(content);
    }
    for await (const data of child.stdout) {
      if (failure) break;
      const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data);
      outputBytes += bytes.byteLength;
      if (outputBytes > PDF_INDEX_LIMITS.outputBytes) throw new DrawingDocumentCapacityError("The full PDF index exceeds the configured streamed output budget.");
      let offset = 0;
      while (offset < bytes.byteLength) {
        const newline = bytes.indexOf(10, offset), end = newline < 0 ? bytes.byteLength : newline;
        const part = bytes.subarray(offset, end);
        if (pending.byteLength + part.byteLength > PDF_INDEX_LIMITS.lineBytes) throw new Error("The PDF index emitted an oversized record.");
        pending = pending.byteLength ? Buffer.concat([pending, part]) : part;
        offset = end + (newline < 0 ? 0 : 1);
        if (newline < 0) break;
        signal?.throwIfAborted();
        const message = JSON.parse(pending.toString("utf8")) as Record<string, unknown>;
        pending = Buffer.alloc(0);
        if (message.type === "error") {
          const text = typeof message.error === "string" ? message.error.slice(0, 1000) : "Native PDF indexing failed.";
          if (message.code === "requires_capacity") throw new DrawingDocumentCapacityError(text);
          throw new DrawingDocumentWorkerError(typeof message.code === "string" && /^[a-z0-9_]{1,128}$/u.test(message.code) ? message.code : "worker_failed", text);
        }
        if (summary) throw new Error("The PDF index emitted data after its sealed footer.");
        if (message.type === "header") {
          if (headerSeen || records) throw new Error("The PDF index emitted duplicate or late metadata.");
          const header = parsePdfIndexHeader(message);
          if (header.sourceSha256 !== options.sourceSha256 || header.pageNumber !== options.pageNumber) throw new Error("The PDF index source identity changed.");
          if (header.parserProfile !== DRAWING_DOCUMENT_ENGINE_BUNDLE.indexParserProfile || header.parserVersion !== DRAWING_DOCUMENT_ENGINE_BUNDLE.python.pymupdf)
            throw new Error("The PDF index parser differs from the fixed engine bundle.");
          headerSeen = true; await consume(header);
        } else if (message.type === "record") {
          if (!headerSeen) throw new Error("The PDF index emitted geometry before its metadata.");
          const prepared = transport === undefined ? undefined : prepareDrawingDocumentIndexRecord(transport.preparation, message.record);
          const record = prepared === undefined ? parsePdfIndexRecord(message.record)
            : readDrawingDocumentPreparedIndexRecord(transport!.preparation, prepared).row;
          if (record.ordinal !== records || ++records > PDF_INDEX_LIMITS.records) throw new Error("The PDF index record order or count is invalid.");
          kinds[record.kind]++;
          if (record.kind === "text") textCharacters += Array.from(record.text).length;
          await consume({type: "record", record}, prepared);
        } else if (message.type === "summary") {
          if (!headerSeen) throw new Error("The PDF index omitted its metadata.");
          summary = parsePdfIndexSummary(message);
          if (summary.recordCount !== records) throw new Error("The PDF index footer does not match its emitted records.");
          if (summary.segmentCount !== kinds.vector || summary.clipCount !== kinds.clip || summary.contextCount !== kinds.context
            || summary.textCount !== kinds.text || summary.textCharacters !== textCharacters || summary.imageCount !== kinds.image)
            throw new Error("The PDF index footer native counters do not match its emitted records.");
          await consume(summary);
        } else throw new Error("The PDF index emitted an unknown message.");
      }
    }
    await notifyClosed();
    if (failure) throw failure;
    if (exitCode !== 0 || pending.byteLength || !summary || !headerSeen) throw new Error("The PDF index ended before completing its bounded stream.");
    enforceDrawingDocumentPeakRss(summary.resourceUsage, budget.rssLimitBytes);
    await options.authorize?.();signal?.throwIfAborted();
    return summary;
  } catch (error) {
    stop(error instanceof Error ? error : new Error("Native PDF indexing failed."));
    await notifyClosed();
    throw failure;
  } finally {
    clearTimeout(timer); clearTimeout(terminationTimer); clearInterval(memoryMonitor);
    signal?.removeEventListener("abort", abort);
  }
}
