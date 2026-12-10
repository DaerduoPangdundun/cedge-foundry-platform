import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {drawingDocumentMemoryBudget, DrawingDocumentCapacityError, enforceDrawingDocumentPeakRss} from "./platform_core_runtime_drawing_document_worker.js";
import {DRAWING_DOCUMENT_PATH_PROOF_LIMITS as LIMITS, DrawingDocumentPathProofError, drawingDocumentPathProofSchema,
  parseDrawingDocumentPathProofRequest, type DrawingDocumentPathProof, type DrawingDocumentPathProofRequest} from "./platform_core_runtime_drawing_document_path_proof_contract.js";

const MIB = 1024 * 1024;
export const DRAWING_DOCUMENT_PATH_PROOF_RUNTIME_SEALS = Object.freeze({
  "drawing_document_path_proof_worker.py": "f05e904537874ba205e28f45980bc6be50e3261bc6e3a828ca98b1eb7d9f5a09",
  "drawing_document_index_worker.py": "b7a41ea78215f31060dcb3daf490fd05eefe04242558026dc75e949c727ac0ce",
  "drawing_document_index_geometry.py": "194aea143513cdec332781c4954e213ba5b6d98dbc6a9733accf3833f770451e",
});
const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export type DrawingDocumentPathProofWorkerResult = {proof: DrawingDocumentPathProof; bytes: Buffer;
  supervisor: {platform: string; workerSha256: string; memoryLimitMiB: number; rssLimitBytes: number;
    rssProtection: "linux-polled-and-reported-peak" | "native-platform-reported-only"}};
/** Server/test options only. Neither executable paths nor certificates are request fields. */
export type DrawingDocumentPathProofWorkerOptions = {onChildStarted?: (pid: number) => void; timeoutMs?: number};

async function currentMemoryBudget(inputBytes: number) {
  if (process.platform === "linux") for (const [limitPath, currentPath] of [
    ["/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory.current"],
    ["/sys/fs/cgroup/memory/memory.limit_in_bytes", "/sys/fs/cgroup/memory/memory.usage_in_bytes"]]) {
    try {
      const [limit, current] = await Promise.all([readFile(limitPath!, "utf8"), readFile(currentPath!, "utf8")]);
      const maximum = Number(limit.trim()), usage = Number(current.trim());
      if (Number.isFinite(maximum) && maximum > 0 && maximum < Number.MAX_SAFE_INTEGER && Number.isFinite(usage) && usage >= 0)
        return drawingDocumentMemoryBudget(inputBytes, {maximum, current: usage});
    } catch (error) {if (error instanceof DrawingDocumentCapacityError) throw error;}
  }
  return drawingDocumentMemoryBudget(inputBytes);
}

/**
 * Fixed, sealed native worker. The caller owns a shared drawing-heavy lease before
 * entering this function, so the authorized PDF loader never runs in a waiter.
 * Rejection is delayed until actual child close, including protocol/cancel failures.
 */
export async function runDrawingDocumentPathProofWorkerFromSource(loadContent: () => Promise<Buffer>, expectedBytes: number,
  privateLocators: Omit<DrawingDocumentPathProofRequest, "operation" | "runtimeMemoryLimitMiB">, signal?: AbortSignal,
  options: DrawingDocumentPathProofWorkerOptions = {}): Promise<DrawingDocumentPathProofWorkerResult> {
  signal?.throwIfAborted();
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes < 1 || expectedBytes > LIMITS.sourceBytes)
    throw new DrawingDocumentPathProofError("source_limit", "The PDF source must contain between one byte and 32 MiB.");
  const request = parseDrawingDocumentPathProofRequest({operation: "path-proof", ...privateLocators});
  const timeoutMs = options.timeoutMs ?? 20_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 20_000)
    throw new DrawingDocumentPathProofError("runtime_policy", "The source proof deadline must fit the fixed twenty-second policy.");
  const paths = Object.keys(DRAWING_DOCUMENT_PATH_PROOF_RUNTIME_SEALS);
  const files = await Promise.all(paths.map(name => readFile(fileURLToPath(new URL(`./${name}`, import.meta.url)))));
  for (let i = 0; i < paths.length; i++) if (digest(files[i]!) !== DRAWING_DOCUMENT_PATH_PROOF_RUNTIME_SEALS[paths[i]! as keyof typeof DRAWING_DOCUMENT_PATH_PROOF_RUNTIME_SEALS])
    throw new DrawingDocumentPathProofError("runtime_seal", "The pinned native source-proof runtime changed and needs independent qualification.");
  signal?.throwIfAborted();
  const budget = await currentMemoryBudget(expectedBytes), runtimeMemoryLimitMiB = Math.min(192, budget.memoryLimitMiB),
    rssLimitBytes = Math.min(128 * MIB, budget.rssLimitBytes);
  const content = await loadContent();
  signal?.throwIfAborted();
  if (!Buffer.isBuffer(content) || content.byteLength !== expectedBytes || digest(content) !== request.sourceSha256)
    throw new DrawingDocumentPathProofError("source_changed", "The authorized original PDF bytes differ from the immutable source seal.");
  const python = process.env.FOUNDRY_DRAWING_DOCUMENT_PYTHON?.trim() || (process.platform === "win32" ? "python" : "python3");
  const worker = fileURLToPath(new URL("./drawing_document_path_proof_worker.py", import.meta.url));
  const response = await new Promise<{proof: DrawingDocumentPathProof; bytes: Buffer}>((resolve, reject) => {
    const child = spawn(python, ["-I", worker], {windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"]});
    let closed = false, exited = false, outputBytes = 0, failure: Error | undefined;
    const chunks: Buffer[] = [];
    let terminationTimer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => {clearTimeout(timer); clearTimeout(terminationTimer); clearInterval(memoryMonitor); signal?.removeEventListener("abort", abort);};
    const stop = (error: Error) => {
      if (closed || failure) return;
      failure = error; chunks.length = 0; clearTimeout(timer); clearInterval(memoryMonitor); signal?.removeEventListener("abort", abort);
      child.stdin.destroy();
      if (!exited) {
        try {child.kill();} catch { /* The lease remains held until real close. */ }
        terminationTimer = setTimeout(() => {if (!exited && !closed) try {child.kill("SIGKILL");} catch { /* Still wait for close. */ }}, 1000);
      }
    };
    const abort = () => stop(new DrawingDocumentPathProofError("canceled", "Source path certification was canceled."));
    const timer = setTimeout(() => stop(new DrawingDocumentPathProofError("timeout", "Source path certification exceeded its fixed native deadline.")), timeoutMs);
    const memoryMonitor = setInterval(() => {
      if (process.platform !== "linux" || !child.pid || closed || failure) return;
      void readFile(`/proc/${child.pid}/status`, "utf8").then(status => {
        const rss = /VmRSS:\s+(\d+)\s+kB/u.exec(status);
        if (rss && Number(rss[1]) * 1024 > rssLimitBytes)
          stop(new DrawingDocumentCapacityError("The native source path proof exceeded its bounded child RSS policy."));
      }).catch(() => undefined);
    }, 40);
    signal?.addEventListener("abort", abort, {once: true});
    child.on("error", () => stop(new DrawingDocumentPathProofError("runtime_unavailable", "The pinned native source-proof runtime is unavailable.")));
    child.on("exit", () => {exited = true; clearTimeout(terminationTimer);});
    child.stdin.on("error", () => { /* A bounded worker error is read from stdout after close. */ });
    child.stderr.on("data", () => { /* Native paths/diagnostics never enter application results. */ });
    child.stdout.on("error", () => stop(new DrawingDocumentPathProofError("worker_protocol", "The native proof stream failed.")));
    child.stdout.on("data", (chunk: Buffer) => {
      if (failure || closed) return;
      outputBytes += chunk.byteLength;
      if (outputBytes > LIMITS.outputBytes) stop(new DrawingDocumentPathProofError("output_limit", "The native path proof exceeded its fixed output byte policy."));
      else chunks.push(chunk);
    });
    child.on("close", code => {
      if (closed) return; closed = true; exited = true; cleanup();
      if (failure) {reject(failure); return;}
      try {
        const bytes = Buffer.concat(chunks), newline = bytes.indexOf(10);
        if (newline < 1 || newline !== bytes.length - 1)
          throw new DrawingDocumentPathProofError("worker_protocol", "The native proof must return exactly one bounded JSON line.");
        let value: unknown;
        try {value = JSON.parse(bytes.subarray(0, newline).toString("utf8"));} catch {
          throw new DrawingDocumentPathProofError("worker_protocol", "The native proof returned invalid JSON.");
        }
        const raw = value && typeof value === "object" ? value as Record<string, unknown> : {};
        if (code !== 0 || raw.ok !== true) {
          const errorCode = typeof raw.code === "string" && /^[a-z_]{1,64}$/u.test(raw.code) ? raw.code : "native_proof_failed";
          // Worker messages are fixed profile explanations; never relay stderr or a host path.
          const message = typeof raw.error === "string" && raw.error.length <= 300 && !/[\\]|[A-Za-z]:\//u.test(raw.error)
            ? raw.error : "The original PDF did not qualify for source operator certification.";
          throw new DrawingDocumentPathProofError(errorCode, message);
        }
        const proof = drawingDocumentPathProofSchema.safeParse(value);
        if (!proof.success || proof.data.sourceSha256 !== request.sourceSha256 || proof.data.pageNumber !== request.pageNumber || proof.data.path.pathId !== request.pathId)
          throw new DrawingDocumentPathProofError("worker_protocol", "The native proof differs from its source, page or path request.");
        enforceDrawingDocumentPeakRss(proof.data.resourceUsage, rssLimitBytes);
        resolve({proof: proof.data, bytes});
      } catch (error) {reject(error instanceof Error ? error : new DrawingDocumentPathProofError("worker_protocol", "The native proof failed validation."));}
    });
    if (child.pid && options.onChildStarted) try {options.onChildStarted(child.pid);} catch (error) {
      stop(error instanceof Error ? error : new DrawingDocumentPathProofError("runtime_observer", "The private native lifecycle observer failed."));
    }
    if (signal?.aborted) abort();
    if (!failure) try {child.stdin.write(Buffer.from(JSON.stringify({...request, runtimeMemoryLimitMiB}) + "\n")); child.stdin.end(content);}
    catch {stop(new DrawingDocumentPathProofError("worker_input", "The authorized native proof input stream failed."));}
  });
  return {...response, supervisor: {platform: process.platform, workerSha256: DRAWING_DOCUMENT_PATH_PROOF_RUNTIME_SEALS["drawing_document_path_proof_worker.py"],
    memoryLimitMiB: runtimeMemoryLimitMiB, rssLimitBytes,
    rssProtection: process.platform === "linux" ? "linux-polled-and-reported-peak" : "native-platform-reported-only"}};
}
