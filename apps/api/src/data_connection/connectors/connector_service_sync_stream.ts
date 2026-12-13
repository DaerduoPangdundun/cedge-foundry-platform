import {
  DATA_CONNECTION_CONNECTOR_SYNC_STREAM_VERSION,
  type DataConnectionConnectorRunSyncResponse,
  type DataConnectionSyncArtifact,
  type DataConnectionSyncArtifactStreamRow
} from "#shared/data-connection";
import type { DataConnectionConnectorArtifactStore } from "./connector_artifact_store.js";

export const CONNECTOR_SERVICE_SYNC_STREAM_MAX_LINE_BYTES = 12 * 1024 * 1024;
export const CONNECTOR_SERVICE_SYNC_STREAM_MAX_TOTAL_BYTES = 64 * 1024 * 1024 * 1024;

export interface ReadConnectorServiceSyncStreamOptions {
  artifactStore: DataConnectionConnectorArtifactStore;
  inactivityTimeoutMs: number;
  maxLineBytes?: number;
  maxTotalBytes?: number;
  signal?: AbortSignal;
}

export async function readConnectorServiceSyncStream(
  response: Response,
  options: ReadConnectorServiceSyncStreamOptions
): Promise<DataConnectionConnectorRunSyncResponse> {
  if (!response.body) throw new Error("Connector service sync stream response has no body.");
  const lines = readBoundedConnectorSyncLines(response.body, options)[Symbol.asyncIterator]();
  try {
    return await consumeConnectorSyncLines(lines, options);
  } finally {
    // Protocol errors and artifact-store failures can leave the generator suspended at a yield.
    await lines.return(undefined);
  }
}

async function consumeConnectorSyncLines(
  lines: AsyncIterator<Record<string, unknown>>,
  options: ReadConnectorServiceSyncStreamOptions
): Promise<DataConnectionConnectorRunSyncResponse> {
  const header = await nextConnectorSyncLine(lines, "header");
  if (
    header.kind !== "data_connection_connector_sync_stream_header"
    || header.version !== DATA_CONNECTION_CONNECTOR_SYNC_STREAM_VERSION
    || !isRecord(header.response)
    || header.response.operation !== "runSync"
    || !Array.isArray(header.response.runs)
  ) {
    throw new Error("Connector service returned an invalid sync stream header.");
  }
  const syncResponse = header.response as unknown as DataConnectionConnectorRunSyncResponse;
  const artifacts = syncArtifactIndex(syncResponse);
  const populated = new Set<string>();
  for (;;) {
    const line = await nextConnectorSyncLine(lines, "artifact or completion");
    if (line.kind === "data_connection_connector_sync_stream_error") {
      throw new Error(syncStreamErrorMessage(line));
    }
    if (line.kind === "data_connection_connector_sync_stream_complete") break;
    if (
      line.kind !== "data_connection_connector_sync_stream_artifact_start"
      || typeof line.runId !== "string"
      || typeof line.artifactId !== "string"
    ) {
      throw new Error("Connector service sync stream expected an artifact start line.");
    }
    const key = syncArtifactKey(line.runId, line.artifactId);
    const indexed = artifacts.get(key);
    if (!indexed) throw new Error(`Connector service streamed undeclared artifact ${line.artifactId}.`);
    if (populated.has(key)) throw new Error(`Connector service repeated artifact stream ${line.artifactId}.`);
    const completion: { metadata?: Record<string, string> } = {};
    const reference = await options.artifactStore.writeRows({
      artifactId: indexed.artifact.artifactId,
      rows: readConnectorSyncArtifactRows(lines, line.runId, line.artifactId, completion),
      ...(indexed.artifact.rowCount !== undefined ? { expectedRowCount: indexed.artifact.rowCount } : {}),
      signal: options.signal
    });
    indexed.artifact.rowDataReference = reference;
    indexed.artifact.rowCount = reference.rowCount;
    if (completion.metadata) {
      indexed.artifact.metadata = { ...indexed.artifact.metadata, ...completion.metadata };
    }
    populated.add(key);
  }
  for (const [key, indexed] of artifacts) {
    if (isRowBearingArtifact(indexed.artifact) && !populated.has(key)) {
      throw new Error(`Connector service omitted artifact stream ${indexed.artifact.artifactId}.`);
    }
  }
  for (const run of syncResponse.runs) {
    const rowArtifacts = (run.artifacts ?? []).filter(isRowBearingArtifact);
    if (rowArtifacts.length) {
      run.rows = rowArtifacts.reduce((sum, artifact) => sum + (artifact.rowDataReference?.rowCount ?? 0), 0);
    }
  }
  const trailing = await lines.next();
  if (!trailing.done) throw new Error("Connector service sync stream contains data after completion.");
  return syncResponse;
}

async function* readConnectorSyncArtifactRows(
  lines: AsyncIterator<Record<string, unknown>>,
  runId: string,
  artifactId: string,
  completion: { metadata?: Record<string, string> }
): AsyncGenerator<DataConnectionSyncArtifactStreamRow> {
  for (;;) {
    const line = await nextConnectorSyncLine(lines, `rows for artifact ${artifactId}`);
    if (line.kind === "data_connection_connector_sync_stream_error") {
      throw new Error(syncStreamErrorMessage(line));
    }
    if (line.kind === "data_connection_connector_sync_stream_row") {
      if (!isArtifactStreamRow(line.value)) {
        throw new Error(`Connector service returned an invalid row for artifact ${artifactId}.`);
      }
      yield line.value;
      continue;
    }
    if (line.kind === "data_connection_connector_sync_stream_artifact_end") {
      if (line.runId !== runId || line.artifactId !== artifactId) {
        throw new Error(`Connector service ended the wrong artifact stream while reading ${artifactId}.`);
      }
      completion.metadata = completionMetadata(line.metadata, artifactId);
      return;
    }
    throw new Error(`Connector service sync stream interrupted artifact ${artifactId}.`);
  }
}

function completionMetadata(value: unknown, artifactId: string): Record<string, string> | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error(`Connector service returned invalid completion metadata for ${artifactId}.`);
  const entries = Object.entries(value);
  if (entries.length > 32) throw new Error(`Connector service returned too much completion metadata for ${artifactId}.`);
  const result: Record<string, string> = {};
  let bytes = 0;
  for (const [key, entry] of entries) {
    if (!/^[A-Za-z][A-Za-z0-9_.-]{0,127}$/u.test(key) || typeof entry !== "string") {
      throw new Error(`Connector service returned invalid completion metadata for ${artifactId}.`);
    }
    bytes += Buffer.byteLength(key, "utf8") + Buffer.byteLength(entry, "utf8");
    result[key] = entry;
  }
  if (bytes > 64 * 1024) throw new Error(`Connector service completion metadata exceeds 65536 bytes for ${artifactId}.`);
  return result;
}

function syncArtifactIndex(response: DataConnectionConnectorRunSyncResponse): Map<
  string,
  { artifact: DataConnectionSyncArtifact }
> {
  const result = new Map<string, { artifact: DataConnectionSyncArtifact }>();
  for (const run of response.runs) {
    if (!run || typeof run.runId !== "string") throw new Error("Connector service sync stream run is invalid.");
    for (const artifact of run.artifacts ?? []) {
      if (!artifact || typeof artifact.artifactId !== "string" || !artifact.artifactId.trim()) {
        throw new Error("Connector service sync stream artifact is invalid.");
      }
      if (
        artifact.rows !== undefined
        || artifact.rowKeys !== undefined
        || artifact.changeOperations !== undefined
        || artifact.rowDataReference !== undefined
      ) {
        throw new Error(`Connector service sync stream artifact ${artifact.artifactId} contains retired or pre-published row data.`);
      }
      const key = syncArtifactKey(run.runId, artifact.artifactId);
      if (result.has(key)) throw new Error(`Connector service sync stream repeats artifact ${artifact.artifactId}.`);
      result.set(key, { artifact });
    }
  }
  return result;
}

async function nextConnectorSyncLine(
  lines: AsyncIterator<Record<string, unknown>>,
  expected: string
): Promise<Record<string, unknown>> {
  const next = await lines.next();
  if (next.done) throw new Error(`Connector service sync stream ended before ${expected}.`);
  return next.value;
}

async function* readBoundedConnectorSyncLines(
  body: ReadableStream<Uint8Array>,
  options: ReadConnectorServiceSyncStreamOptions
): AsyncGenerator<Record<string, unknown>> {
  const maxLineBytes = boundedPositiveInteger(
    options.maxLineBytes,
    CONNECTOR_SERVICE_SYNC_STREAM_MAX_LINE_BYTES,
    CONNECTOR_SERVICE_SYNC_STREAM_MAX_LINE_BYTES
  );
  const maxTotalBytes = boundedPositiveInteger(
    options.maxTotalBytes,
    CONNECTOR_SERVICE_SYNC_STREAM_MAX_TOTAL_BYTES,
    CONNECTOR_SERVICE_SYNC_STREAM_MAX_TOTAL_BYTES
  );
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let parts: Uint8Array[] = [];
  let lineBytes = 0;
  let totalBytes = 0;
  let complete = false;
  try {
    for (;;) {
      const { done, value } = await readWithInactivityTimeout(reader, options.inactivityTimeoutMs, options.signal);
      if (done) {
        complete = true;
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxTotalBytes) {
        throw new Error(`Connector service sync stream exceeded ${maxTotalBytes} bytes.`);
      }
      let start = 0;
      for (let index = 0; index < value.byteLength; index += 1) {
        if (value[index] !== 0x0a) continue;
        options.signal?.throwIfAborted();
        const segment = value.subarray(start, index);
        parts.push(segment);
        lineBytes += segment.byteLength;
        if (lineBytes > maxLineBytes) {
          throw new Error(`Connector service sync stream line exceeded ${maxLineBytes} bytes.`);
        }
        yield parseConnectorSyncLine(parts, lineBytes, decoder);
        parts = [];
        lineBytes = 0;
        start = index + 1;
      }
      if (start < value.byteLength) {
        const segment = value.subarray(start);
        parts.push(segment);
        lineBytes += segment.byteLength;
        if (lineBytes > maxLineBytes) {
          throw new Error(`Connector service sync stream line exceeded ${maxLineBytes} bytes.`);
        }
      }
    }
    if (lineBytes) yield parseConnectorSyncLine(parts, lineBytes, decoder);
  } finally {
    if (!complete) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function parseConnectorSyncLine(
  parts: Uint8Array[],
  size: number,
  decoder: TextDecoder
): Record<string, unknown> {
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  const text = decoder.decode(bytes).replace(/\r$/u, "");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Connector service sync stream contains invalid NDJSON.");
  }
  if (!isRecord(parsed) || typeof parsed.kind !== "string") {
    throw new Error("Connector service sync stream line is invalid.");
  }
  return parsed;
}

export async function readWithInactivityTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  timeoutMs: number,
  signal?: AbortSignal,
  label = "Connector service sync stream"
): Promise<ReadableStreamReadResult<Uint8Array>> {
  signal?.throwIfAborted();
  const boundedTimeout = boundedPositiveInteger(timeoutMs, 30_000, 10 * 60 * 1_000);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    return await Promise.race([
      reader.read(),
      new Promise<never>((_resolve, reject) => {
        abort = () => reject(signal?.reason);
        signal?.addEventListener("abort", abort, { once: true });
        if (signal?.aborted) abort();
        timeout = setTimeout(
          () => reject(new Error(`${label} made no progress for ${boundedTimeout}ms.`)),
          boundedTimeout
        );
        timeout.unref?.();
      })
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
    if (abort) signal?.removeEventListener("abort", abort);
  }
}

function isArtifactStreamRow(value: unknown): value is DataConnectionSyncArtifactStreamRow {
  if (!isRecord(value)) return false;
  if (value.row !== undefined && (!Array.isArray(value.row) || value.row.some((cell) => typeof cell !== "string"))) return false;
  if (value.payload !== undefined && !isRecord(value.payload)) return false;
  if (value.rowKey !== undefined && typeof value.rowKey !== "string") return false;
  if (
    value.changeOperation !== undefined
    && value.changeOperation !== "insert"
    && value.changeOperation !== "update"
    && value.changeOperation !== "delete"
  ) return false;
  return value.row !== undefined || value.payload !== undefined;
}

function isRowBearingArtifact(artifact: DataConnectionSyncArtifact): boolean {
  return artifact.kind === "sample_table" || artifact.kind === "snapshot_table" || artifact.kind === "change_events";
}

function syncStreamErrorMessage(line: Record<string, unknown>): string {
  return typeof line.message === "string" && line.message.trim()
    ? `Connector service sync stream failed: ${line.message}`
    : "Connector service sync stream failed.";
}

function syncArtifactKey(runId: string, artifactId: string): string {
  return `${runId}\u0000${artifactId}`;
}

function boundedPositiveInteger(value: number | undefined, fallback: number, maximum: number): number {
  return Number.isSafeInteger(value) && (value ?? 0) > 0
    ? Math.min(value!, maximum)
    : fallback;
}

function isRecord(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
