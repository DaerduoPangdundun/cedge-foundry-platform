import { spawn } from "node:child_process";

export interface CadBridgeRequest {
  operation: "probe" | "inspect" | "preview" | "preview_bundle" | "extract";
  sourceRoot: string;
  artifactRoot: string;
  dwgreadPath?: string;
  file?: string;
  table?: string;
  fieldNames?: string[];
  limit?: number;
  tables?: string[];
  tableLimits?: Record<string, number>;
  timeoutSeconds?: number;
}

export interface CadBridgeSchemaField {
  name: string;
  type: string;
  origin?: string;
  sourceField?: string;
}

export interface CadBridgeArtifact {
  artifactId: string;
  kind: string;
  name: string;
  entityRef?: string;
  table?: string;
  path: string;
  uri: string;
  mediaType: string;
  byteSize: number;
  sha256: string;
  rowCount?: number;
  schema?: CadBridgeSchemaField[];
}

export interface CadBridgeResponse {
  ok: boolean;
  operation?: CadBridgeRequest["operation"];
  error?: {
    code?: string;
    message?: string;
    type?: string;
  };
  diagnostics?: string[];
  bridgeVersion?: string;
  schemaVersion?: string;
  pythonVersion?: string;
  ezdxfVersion?: string | null;
  ezdxfReady?: boolean;
  dwgreadPath?: string | null;
  dwgreadReady?: boolean;
  dwgreadVersion?: string | null;
  nativeGeometryPath?: string | null;
  nativeGeometryReady?: boolean;
  nativeGeometryRequired?: boolean;
  nativeGeometryVersion?: string | null;
  documentBackendPolicy?: "canonical_dxf_step_mesh_and_gltf2";
  degradedDocumentBackendAllowed?: boolean;
  supportedExtensions?: string[];
  tables?: string[];
  licenses?: Record<string, string>;
  table?: string;
  schema?: CadBridgeSchemaField[];
  rows?: string[][];
  previews?: Record<string, CadBridgeResponse>;
  rowCount?: number;
  drawingId?: string;
  sourceSha256?: string;
  manifestPath?: string;
  manifestUri?: string;
  manifestSha256?: string;
  artifacts?: CadBridgeArtifact[];
  normalizedArtifact?: CadBridgeArtifact | null;
  artifactRootFreeBytes?: number;
}

export type CadBridgeDispatch = (request: CadBridgeRequest) => Promise<CadBridgeResponse>;

export interface CadBridgeProcessOptions {
  pythonPath: string;
  pythonArgs?: string[];
  bridgePath: string;
  timeoutMs: number;
  maxOutputBytes?: number;
  /** Maximum concurrently live interpreter processes; extra calls queue FIFO. */
  maxConcurrentProcesses?: number;
}

const DEFAULT_MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const DEFAULT_MAX_CONCURRENT_PROCESSES = 3;

export function createCadBridgeProcessDispatch(options: CadBridgeProcessOptions): CadBridgeDispatch {
  const maxOutputBytes = Math.max(1024, Math.floor(options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES));
  const timeoutMs = Math.max(1_000, Math.floor(options.timeoutMs));
  const limit = Math.max(1, Math.floor(options.maxConcurrentProcesses ?? DEFAULT_MAX_CONCURRENT_PROCESSES));
  const invoke = async (request: CadBridgeRequest): Promise<CadBridgeResponse> => {
    try {
      return await invokeBridge(options, request, timeoutMs, maxOutputBytes);
    } catch (error) {
      // Resource-exhaustion spawn failures are transient; a config error
      // (ENOENT) or an extraction failure must not be masked by a retry.
      if (!TRANSIENT_SPAWN_ERROR_CODES.has((error as NodeJS.ErrnoException)?.code ?? "")) {
        throw error;
      }
      await new Promise((resolveRetry) => setTimeout(resolveRetry, BRIDGE_RETRY_DELAY_MS));
      return await invokeBridge(options, request, timeoutMs, maxOutputBytes);
    }
  };
  if (limit === Number.POSITIVE_INFINITY) return invoke;
  return createLimitedDispatch(limit, invoke);
}

const TRANSIENT_SPAWN_ERROR_CODES = new Set(["EAGAIN", "EMFILE", "ENFILE", "EPIPE"]);
const BRIDGE_RETRY_DELAY_MS = 250;

interface PendingInvocation {
  request: CadBridgeRequest;
  resolve: (response: CadBridgeResponse) => void;
  reject: (error: Error) => void;
}

/**
 * Bounds the number of simultaneously live interpreter processes so a burst of
 * concurrent previews of large drawings cannot exhaust workstation memory.
 */
export function createLimitedDispatch(
  limit: number,
  invoke: (request: CadBridgeRequest) => Promise<CadBridgeResponse>
): CadBridgeDispatch {
  const queue: PendingInvocation[] = [];
  let active = 0;
  const pump = () => {
    while (active < limit && queue.length > 0) {
      const pending = queue.shift();
      if (!pending) break;
      active += 1;
      invoke(pending.request).then(pending.resolve, pending.reject).finally(() => {
        active -= 1;
        pump();
      });
    }
  };
  return (request) => new Promise((resolve, reject) => {
    queue.push({ request, resolve, reject });
    pump();
  });
}

function invokeBridge(
  options: CadBridgeProcessOptions,
  request: CadBridgeRequest,
  timeoutMs: number,
  maxOutputBytes: number
): Promise<CadBridgeResponse> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      options.pythonPath,
      [...(options.pythonArgs ?? []), options.bridgePath, "--json-rpc"],
      {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
        env: {
          ...process.env,
          PYTHONUTF8: "1",
          PYTHONIOENCODING: "utf-8"
        }
      }
    );
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let bytes = 0;
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      callback();
    };
    const collect = (target: Buffer[], chunk: Buffer | string) => {
      if (settled) return;
      const buffer = Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > maxOutputBytes) {
        finish(() => {
          child.kill();
          reject(new Error(`CAD bridge output exceeded ${maxOutputBytes} bytes.`));
        });
        return;
      }
      target.push(buffer);
    };
    const timeout = setTimeout(() => finish(() => {
      child.kill();
      reject(new Error(`CAD bridge timed out after ${timeoutMs} ms.`));
    }), timeoutMs);
    child.stdout.on("data", (chunk) => collect(stdout, chunk));
    child.stderr.on("data", (chunk) => collect(stderr, chunk));
    // If the interpreter dies while the request payload is still flushing, the
    // EPIPE error event on stdin must not escalate into an uncaught exception.
    child.stdin.once("error", () => undefined);
    child.once("error", (error) => finish(() => reject(error)));
    child.once("close", (code) => finish(() => {
      const output = Buffer.concat(stdout).toString("utf8").trim();
      const errorOutput = Buffer.concat(stderr).toString("utf8").trim();
      if (code !== 0) {
        reject(new Error(errorOutput || `CAD bridge exited with code ${code}.`));
        return;
      }
      try {
        const response = JSON.parse(output) as CadBridgeResponse;
        if (!response || typeof response !== "object" || typeof response.ok !== "boolean") {
          reject(new Error("CAD bridge returned an invalid response."));
          return;
        }
        resolve(response);
      } catch (error) {
        reject(new Error(errorOutput || `CAD bridge did not return valid JSON: ${String(error)}`));
      }
    }));
    child.stdin.end(JSON.stringify(request));
  });
}
