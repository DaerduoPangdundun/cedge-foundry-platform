import { spawn } from "node:child_process";
import type { CadBridgeDispatch, CadBridgeRequest, CadBridgeResponse } from "./bridge_contract.js";
import { cadExecutionRequest, cadProtocolRequest, waitForCadExecution } from "./bridge_execution.js";

const protocols = new Map([
  ["cad-native-preview-session.v1", 1],
  ["cad-native-preview-session.v2", 2],
  ["cad-native-preview-session.v3", 3],
  ["cad-native-preview-session.v4", 4]
]);
const maximumInputBytes = 1024 * 1024;
const maximumOutputBytes = 12 * 1024 * 1024;
const maximumBundleBytes = 32 * 1024 * 1024;
const tables = new Set(["drawings", "layers", "texts", "inserts", "entities",
  "quantity_primitives", "quantity_coverage", "takeoff_summary"]);

type Source = Pick<CadBridgeRequest, "sourceRoot" | "artifactRoot"> & { file: string };
type Pending = {
  resolve: (value: CadBridgeResponse) => void;
  reject: (error: Error) => void;
};

export interface CadNativePreviewPreparation {
  finished: Promise<boolean>;
  abort(): Promise<void>;
}

class PreviewSessionUnsupported extends Error {}

/** One request in flight. Disconnects terminate this process before its source can be released. */
function startWorker(executablePath: string, onExit: () => void) {
  const child = spawn(executablePath, ["--preview-session"], {
    stdio: ["pipe", "pipe", "pipe"], windowsHide: true
  });
  let version = 0;
  let finishGreeting!: () => void;
  const ready = new Promise<void>(resolve => { finishGreeting = resolve; });
  let active = false;
  let outputBudget = maximumOutputBytes;
  let stopping: Promise<void> | undefined;
  let failed: Error | undefined;
  let exited = false;
  let pending: Pending | undefined;
  let chunks: Buffer[] = [];
  let size = 0;
  const closed = new Promise<void>(resolve => {
    child.once("close", (code) => {
      exited = true;
      failed ??= !version && code === 64
        ? new PreviewSessionUnsupported("The CAD executable does not support native preview sessions.")
        : new Error("CAD native preview process closed before completing the request.");
      finishGreeting();
      pending?.reject(failed);
      onExit();
      resolve();
    });
  });
  const close = () => stopping ??= (async () => {
    if (exited) return;
    child.kill();
    const escalation = setTimeout(() => child.kill("SIGKILL"), 2_000);
    escalation.unref();
    try { await closed; }
    finally { clearTimeout(escalation); }
  })();
  const fail = (error: Error) => {
    failed ??= error;
    void close();
  };
  child.once("error", fail);
  // An older executable can close stdin before announcing its protocol.
  child.stdin.on("error", () => undefined);
  child.stderr.resume();

  child.stdout.on("data", (chunk: Buffer) => {
    let start = 0;
    while (start < chunk.length && !stopping) {
      const newline = chunk.indexOf(0x0a, start);
      const part = chunk.subarray(start, newline === -1 ? chunk.length : newline);
      size += part.length;
      if (size > outputBudget) {
        fail(new Error("CAD native preview response exceeds its output budget."));
        return;
      }
      chunks.push(part);
      if (newline === -1) return;
      const line = Buffer.concat(chunks, size).toString("utf8");
      chunks = [];
      size = 0;
      start = newline + 1;
      if (!version) {
        version = protocols.get(line) ?? 0;
        if (!version) {
          fail(new Error("CAD native preview session protocol is invalid."));
          return;
        }
        finishGreeting();
        continue;
      }
      try {
        const response = JSON.parse(line) as CadBridgeResponse;
        if (!pending || !response || typeof response.ok !== "boolean") {
          throw new Error("CAD native preview session returned an invalid response.");
        }
        const listener = pending;
        pending = undefined;
        listener.resolve(response);
      } catch (error) {
        fail(error instanceof Error ? error : new Error("Invalid CAD native preview response."));
      }
    }
  });

  return {
    get available() { return !active && !stopping && !exited; },
    async read(request: CadBridgeRequest, serialized: string, prepare: boolean) {
      active = true;
      try {
        await waitForCadExecution(ready, request);
        if (failed) throw failed;
        const bundle = request.operation === "preview_bundle";
        if ((bundle && version < 2) || (request.validateCanonicalDwg && version < 3) ||
            (prepare && version < 4)) return undefined;
        outputBudget = bundle ? maximumBundleBytes : maximumOutputBytes;
        const work = new Promise<CadBridgeResponse>((resolve, reject) => {
          pending = { resolve, reject };
          child.stdin.write(serialized + "\n");
        });
        return await waitForCadExecution(work, request);
      }
      catch (error) { await close(); throw error; }
      finally { pending = undefined; active = false; }
    },
    close
  };
}

function eligible(request: CadBridgeRequest, source: Source): boolean {
  const bundle = request.operation === "preview_bundle" && (
    request.tables?.join(",") === "walls,quantity_coverage" ||
    request.tables?.join(",") === "layouts,viewports,layers,xrefs");
  if ((!bundle && (request.operation !== "preview" || !tables.has(request.table ?? ""))) ||
      request.file !== source.file || request.artifactRoot !== source.artifactRoot ||
      request.completeQuantityExport ||
      request.sourceDisplayCapabilities?.length) return false;
  if (request.table === "drawings" && (!request.fieldNames?.length ||
      request.fieldNames.some(field => field.startsWith("scene")))) return false;
  if (/\.dxf$/iu.test(source.file)) return !request.validateCanonicalDwg;
  return /\.dwg$/iu.test(source.file) && !!request.canonicalSourceRoot &&
    !!request.canonicalFile && !!request.canonicalClassCatalogFile &&
    (!request.validateCanonicalDwg || (!!request.publishedCanonicalSourceRoot && !!request.publishedCanonicalFile));
}

/** Optional acceleration for a private source lease. Other reads keep the one-shot route. */
export function createCadNativePreviewSessions(options: {
  executablePath: string; timeoutMs: number; maxWorkers: number;
}, oneShot: CadBridgeDispatch) {
  const sources = new Map<string, Source>();
  const workers = new Map<string, ReturnType<typeof startWorker>>();
  let supported = true;
  const open = (request: CadBridgeRequest, prepare = false) => {
    const source = sources.get(request.sourceRoot);
    if (!supported || !source || !eligible(request, source)) return undefined;
    const execution = cadExecutionRequest(request, options.timeoutMs);
    const protocolRequest = cadProtocolRequest(execution);
    const serialized = JSON.stringify(prepare ? {...protocolRequest, prepareCanonicalDwg: true} : protocolRequest);
    if (Buffer.byteLength(serialized) > maximumInputBytes) return undefined;
    let worker = workers.get(source.sourceRoot);
    if (prepare && worker) return undefined;
    if (!worker) {
      if (workers.size >= options.maxWorkers) return undefined;
      worker = startWorker(options.executablePath, () => {
        if (workers.get(source.sourceRoot) === worker) workers.delete(source.sourceRoot);
      });
      workers.set(source.sourceRoot, worker);
    }
    if (!worker.available) return undefined;
    const response = worker.read(execution, serialized, prepare).catch(error => {
      if (!(error instanceof PreviewSessionUnsupported)) throw error;
      supported = false;
      return undefined;
    });
    return {execution, response, worker};
  };
  const dispatch: CadBridgeDispatch = async request => {
    const attempt = open(request);
    return await attempt?.response ?? await oneShot(attempt?.execution ?? request);
  };
  return {
    dispatch,
    prepare(request: CadBridgeRequest): CadNativePreviewPreparation | undefined {
      if (!request.validateCanonicalDwg) return undefined;
      const attempt = open(request, true);
      if (!attempt) return undefined;
      const finished = attempt.response.then(response => {
        if (response && !response.ok) throw new Error(response.error?.message ?? "Native DWG preview preparation failed.");
        return response?.ok ?? false;
      });
      return {finished, abort: attempt.worker.close};
    },
    register(source: Source) { sources.set(source.sourceRoot, source); },
    async release(sourceRoot: string) {
      sources.delete(sourceRoot);
      await workers.get(sourceRoot)?.close();
    }
  };
}
