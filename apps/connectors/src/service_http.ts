import type { IncomingMessage, ServerResponse } from "node:http";
import {
  DATA_CONNECTION_CONNECTOR_SYNC_STREAM_MEDIA_TYPE,
  DATA_CONNECTION_CONNECTOR_SYNC_STREAM_VERSION,
  type DataConnectionConnectorRunSyncResponse,
  type DataConnectionSyncArtifact
} from "#shared/data-connection";
import type { DataConnectionConnectorRequest } from "./connector_runtime.js";
import type { ConnectorServiceRuntime } from "./service_dispatch.js";

const MAX_CONNECTOR_REQUEST_BYTES = 1024 * 1024;
const MAX_CONNECTOR_SYNC_STREAM_LINE_BYTES = 12 * 1024 * 1024;

export interface ConnectorServiceHttpRequestOptions {
  /** Optional deep health probe (native runtime/DWG converter/artifact-root readiness). */
  healthProbe?: () => Promise<ConnectorServiceHealthProbeResult>;
}

export interface ConnectorServiceHealthProbeResult {
  ok: boolean;
  details?: Record<string, unknown>;
}

export async function handleConnectorServiceHttpRequest(
  service: ConnectorServiceRuntime,
  request: IncomingMessage,
  response: ServerResponse,
  options: ConnectorServiceHttpRequestOptions = {}
): Promise<void> {
  try {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (request.method === "GET" && url.pathname === "/health") {
      await respondToHealth(service, response, options);
      return;
    }

    if (request.method === "GET" && url.pathname === "/manifest") {
      sendJson(response, 200, {
        ok: true,
        kind: "connector_service_manifest",
        generatedAt: new Date().toISOString(),
        manifest: service.runtime.manifest
      });
      return;
    }

    if (request.method !== "POST" || url.pathname !== "/dispatch") {
      sendJson(response, 404, { ok: false, error: "not_found" });
      return;
    }

    const body = JSON.parse(await readRequestBody(request)) as DataConnectionConnectorRequest;
    if (body.operation === "runSync" && service.dispatchRunSyncStream) {
      if (!String(request.headers.accept ?? "").includes(DATA_CONNECTION_CONNECTOR_SYNC_STREAM_MEDIA_TYPE)) {
        sendJson(response, 406, {
          ok: false,
          error: "streaming_sync_transport_required",
          message: `runSync requires Accept: ${DATA_CONNECTION_CONNECTOR_SYNC_STREAM_MEDIA_TYPE}.`
        });
        return;
      }
      // Observe disconnects before the first vendor read, and keep observing through the last row.
      if (response.destroyed || response.writableEnded) return;
      const controller = new AbortController();
      const disconnect = () => controller.abort();
      response.once("close", disconnect);
      response.once("error", disconnect);
      try {
        const stream = await service.dispatchRunSyncStream(body, controller.signal);
        controller.signal.throwIfAborted();
        await sendRunSyncStream(response, stream);
      } finally {
        response.off("close", disconnect);
        response.off("error", disconnect);
      }
      return;
    }
    sendJson(response, 200, await service.dispatch(body));
  } catch (err) {
    sendJson(response, err instanceof SyntaxError ? 400 : 500, {
      ok: false,
      error: "invalid_connector_request",
      message: err instanceof Error ? err.message : "Invalid connector request."
    });
  }
}

async function respondToHealth(
  service: ConnectorServiceRuntime,
  response: ServerResponse,
  options: ConnectorServiceHttpRequestOptions
): Promise<void> {
  const validation = service.validate();
  let probe: ConnectorServiceHealthProbeResult | undefined;
  if (options.healthProbe) {
    try {
      probe = await options.healthProbe();
    } catch (error) {
      probe = {
        ok: false,
        details: { error: error instanceof Error ? error.message : "health probe failed." }
      };
    }
  }
  const ok = validation.ok && (probe?.ok !== false);
  const gaps = [...validation.gaps, ...(probe?.ok === false ? ["Connector runtime health probe failed."] : [])];
  sendJson(response, ok ? 200 : 503, {
    ok,
    kind: "connector_service_health",
    generatedAt: new Date().toISOString(),
    connectorId: service.runtime.manifest.id,
    sourceTypeId: service.runtime.manifest.sourceTypeId,
    status: ok ? "ready" : "blocked",
    operations: validation.operations,
    gaps,
    ...(probe ? { probe: { ok: probe.ok, ...(probe.details ?? {}) } } : {})
  });
}

async function sendRunSyncStream(
  response: ServerResponse,
  result: Awaited<ReturnType<NonNullable<ConnectorServiceRuntime["dispatchRunSyncStream"]>>>
): Promise<void> {
  assertSyncStreamResult(result.response, result.artifacts);
  response.statusCode = 200;
  response.setHeader("content-type", `${DATA_CONNECTION_CONNECTOR_SYNC_STREAM_MEDIA_TYPE}; charset=utf-8`);
  const streamWriter = createConnectorSyncStreamWriter(response);
  try {
    await streamWriter.write({
      kind: "data_connection_connector_sync_stream_header",
      version: DATA_CONNECTION_CONNECTOR_SYNC_STREAM_VERSION,
      response: result.response
    });
    for (const artifact of result.artifacts) {
      await streamWriter.write({
        kind: "data_connection_connector_sync_stream_artifact_start",
        runId: artifact.runId,
        artifactId: artifact.artifactId
      });
      for await (const row of artifact.rows) {
        await streamWriter.write({
          kind: "data_connection_connector_sync_stream_row",
          value: row
        });
      }
      const metadata = artifact.completionMetadata?.();
      assertCompletionMetadata(metadata, artifact.artifactId);
      await streamWriter.write({
        kind: "data_connection_connector_sync_stream_artifact_end",
        runId: artifact.runId,
        artifactId: artifact.artifactId,
        ...(metadata && Object.keys(metadata).length ? { metadata } : {})
      });
    }
    await streamWriter.write({ kind: "data_connection_connector_sync_stream_complete" });
    response.end();
  } catch (error) {
    if (!response.writableEnded && !response.destroyed) {
      await streamWriter.write({
        kind: "data_connection_connector_sync_stream_error",
        message: error instanceof Error ? error.message : "Connector sync stream failed."
      }).catch(() => undefined);
      response.end();
    } else {
      response.destroy(error instanceof Error ? error : undefined);
    }
  } finally {
    streamWriter.dispose();
  }
}

function assertCompletionMetadata(
  metadata: Record<string, string> | undefined,
  artifactId: string
): void {
  if (metadata === undefined) return;
  const entries = Object.entries(metadata);
  if (entries.length > 32) throw new Error(`Connector sync artifact ${artifactId} completion metadata exceeds 32 fields.`);
  let bytes = 0;
  for (const [key, value] of entries) {
    if (!/^[A-Za-z][A-Za-z0-9_.-]{0,127}$/u.test(key) || typeof value !== "string") {
      throw new Error(`Connector sync artifact ${artifactId} completion metadata is invalid.`);
    }
    bytes += Buffer.byteLength(key, "utf8") + Buffer.byteLength(value, "utf8");
  }
  if (bytes > 64 * 1024) throw new Error(`Connector sync artifact ${artifactId} completion metadata exceeds 65536 bytes.`);
}

function assertSyncStreamResult(
  response: DataConnectionConnectorRunSyncResponse,
  streams: Array<{ artifactId: string; runId: string }>
): void {
  if (response.operation !== "runSync") throw new Error("Connector sync stream response must be a runSync response.");
  const expected = new Set<string>();
  for (const run of response.runs) {
    for (const artifact of run.artifacts ?? []) {
      assertStreamArtifactSkeleton(artifact);
      if (isRowBearingArtifact(artifact)) expected.add(`${run.runId}\u0000${artifact.artifactId}`);
    }
  }
  const actual = new Set<string>();
  for (const stream of streams) {
    const key = `${stream.runId}\u0000${stream.artifactId}`;
    if (actual.has(key)) throw new Error(`Duplicate connector sync artifact stream ${stream.artifactId}.`);
    actual.add(key);
  }
  if (expected.size !== actual.size || [...expected].some((key) => !actual.has(key))) {
    throw new Error("Connector sync stream descriptors do not match the response artifacts.");
  }
}

function assertStreamArtifactSkeleton(artifact: DataConnectionSyncArtifact): void {
  if (artifact.rows !== undefined || artifact.rowKeys !== undefined || artifact.changeOperations !== undefined) {
    throw new Error(`Connector sync stream artifact ${artifact.artifactId} contains retired inline rows.`);
  }
  if (artifact.rowDataReference !== undefined) {
    throw new Error(`Connector sync stream artifact ${artifact.artifactId} must not predeclare a platform Blob reference.`);
  }
}

function isRowBearingArtifact(artifact: DataConnectionSyncArtifact): boolean {
  return artifact.kind === "sample_table" || artifact.kind === "snapshot_table" || artifact.kind === "change_events";
}

export interface ConnectorSyncStreamWriter {
  write(value: unknown): Promise<void>;
  dispose(): void;
}

export function createConnectorSyncStreamWriter(
  response: ServerResponse
): ConnectorSyncStreamWriter {
  let disconnected: Error | undefined;
  let pendingDrainListener: (() => void) | undefined;
  let pendingReject: ((error: Error) => void) | undefined;

  const clearPendingDrain = (): void => {
    if (pendingDrainListener) response.off("drain", pendingDrainListener);
    pendingDrainListener = undefined;
    pendingReject = undefined;
  };
  const markDisconnected = (error: Error): void => {
    disconnected ??= error;
    const reject = pendingReject;
    clearPendingDrain();
    reject?.(disconnected);
  };
  const onClose = (): void => {
    markDisconnected(new Error("Connector sync stream client disconnected."));
  };
  const onError = (error: Error): void => {
    markDisconnected(error);
  };
  response.on("close", onClose);
  response.on("error", onError);

  return {
    async write(value: unknown): Promise<void> {
      const line = `${JSON.stringify(value)}\n`;
      if (Buffer.byteLength(line, "utf8") > MAX_CONNECTOR_SYNC_STREAM_LINE_BYTES) {
        throw new Error(`Connector sync stream line exceeded ${MAX_CONNECTOR_SYNC_STREAM_LINE_BYTES} bytes.`);
      }
      if (disconnected || response.destroyed || response.writableEnded) {
        throw disconnected ?? new Error("Connector sync stream client disconnected.");
      }
      if (response.write(line, "utf8")) return;
      if (pendingDrainListener) {
        throw new Error("Connector sync stream writes must remain sequential.");
      }
      await new Promise<void>((resolve, reject) => {
        const onDrain = (): void => {
          clearPendingDrain();
          resolve();
        };
        pendingDrainListener = onDrain;
        pendingReject = reject;
        response.once("drain", onDrain);
        if (disconnected) markDisconnected(disconnected);
      });
    },
    dispose(): void {
      clearPendingDrain();
      response.off("close", onClose);
      response.off("error", onError);
    }
  };
}

function readRequestBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > MAX_CONNECTOR_REQUEST_BYTES) {
        reject(new Error("Connector request body is too large."));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("error", reject);
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

function sendJson(response: ServerResponse, statusCode: number, body: unknown): void {
  // The client may have disconnected (e.g. an oversized-body abort); writing to
  // a destroyed socket must never escalate into an unhandled error event.
  if (response.destroyed || response.writableEnded) return;
  try {
    response.statusCode = statusCode;
    response.setHeader("content-type", "application/json; charset=utf-8");
    response.end(JSON.stringify(body));
  } catch {
    response.destroy();
  }
}
