import { createHash } from "node:crypto";
import type {
  DataConnectionSyncArtifactRowDataReference
} from "#shared/data-connection";
import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";

const CONNECTOR_ARTIFACT_COLLECTION = "data-connection-artifacts";
const CONNECTOR_ARTIFACT_MEDIA_TYPE = "application/x-ndjson" as const;
export const CONNECTOR_ARTIFACT_MAX_ROW_BYTES = 12 * 1024 * 1024;
const DEFAULT_OUTPUT_CHUNK_BYTES = 256 * 1024;

export interface DataConnectionConnectorArtifactRow {
  row?: string[];
  payload?: Record<string, unknown>;
  rowKey?: string;
  changeOperation?: "insert" | "update" | "delete";
}

export interface DataConnectionConnectorArtifactWriteOptions {
  rows: AsyncIterable<DataConnectionConnectorArtifactRow> | Iterable<DataConnectionConnectorArtifactRow>;
  artifactId: string;
  expectedRowCount?: number;
  signal?: AbortSignal;
  maxRowBytes?: number;
  outputChunkBytes?: number;
}

export interface DataConnectionConnectorArtifactReadOptions {
  signal?: AbortSignal;
  maxRowBytes?: number;
}

export interface DataConnectionConnectorArtifactStore {
  writeRows(options: DataConnectionConnectorArtifactWriteOptions): Promise<DataConnectionSyncArtifactRowDataReference>;
  readRows(
    reference: DataConnectionSyncArtifactRowDataReference,
    options?: DataConnectionConnectorArtifactReadOptions
  ): AsyncIterable<DataConnectionConnectorArtifactRow>;
}

export function createDataConnectionConnectorArtifactStore(
  blobs: PlatformBlobStore
): DataConnectionConnectorArtifactStore {
  return {
    writeRows: async (options) => {
      if (!blobs.writeStream) {
        throw new Error("Data Connection reference artifacts require streaming Blob Store writes.");
      }
      const counters = { rows: 0 };
      const reference = await blobs.writeStream({
        collection: CONNECTOR_ARTIFACT_COLLECTION,
        fileName: `${safeArtifactFileName(options.artifactId)}.ndjson`,
        mediaType: CONNECTOR_ARTIFACT_MEDIA_TYPE,
        metadata: {
          artifactId: options.artifactId,
          encoding: "utf-8",
          format: "ndjson",
          version: 1
        },
        content: encodeConnectorArtifactRows(options, counters),
        validateBeforePublish: () => {
          if (options.expectedRowCount !== undefined && counters.rows !== options.expectedRowCount) {
            throw new Error(
              `Data Connection artifact ${options.artifactId} wrote ${counters.rows} of ${options.expectedRowCount} expected rows.`
            );
          }
        }
      });
      return {
        kind: "platform_blob_ndjson_rows",
        version: 1,
        blobRef: reference.blobRef,
        sha256: reference.sha256,
        sizeBytes: reference.sizeBytes,
        rowCount: counters.rows,
        mediaType: CONNECTOR_ARTIFACT_MEDIA_TYPE,
        encoding: "utf-8"
      };
    },
    readRows: (reference, options = {}) =>
      decodeConnectorArtifactRows(blobs, reference, options)
  };
}

async function* encodeConnectorArtifactRows(
  options: DataConnectionConnectorArtifactWriteOptions,
  counters: { rows: number }
): AsyncGenerator<Uint8Array> {
  const encoder = new TextEncoder();
  const maxRowBytes = boundedPositiveInteger(
    options.maxRowBytes,
    CONNECTOR_ARTIFACT_MAX_ROW_BYTES,
    CONNECTOR_ARTIFACT_MAX_ROW_BYTES
  );
  const outputChunkBytes = boundedPositiveInteger(
    options.outputChunkBytes,
    DEFAULT_OUTPUT_CHUNK_BYTES,
    8 * 1024 * 1024
  );
  let buffered: Uint8Array[] = [];
  let bufferedBytes = 0;
  for await (const value of options.rows) {
    throwIfAborted(options.signal);
    assertConnectorArtifactRow(value);
    const encoded = encoder.encode(`${JSON.stringify(value)}\n`);
    if (encoded.byteLength > maxRowBytes) {
      throw new Error(
        `Data Connection artifact ${options.artifactId} row ${counters.rows} exceeds the ${maxRowBytes}-byte row budget.`
      );
    }
    buffered.push(encoded);
    bufferedBytes += encoded.byteLength;
    counters.rows += 1;
    if (bufferedBytes >= outputChunkBytes) {
      yield concatenateBytes(buffered, bufferedBytes);
      buffered = [];
      bufferedBytes = 0;
    }
  }
  throwIfAborted(options.signal);
  if (bufferedBytes) yield concatenateBytes(buffered, bufferedBytes);
}

async function* decodeConnectorArtifactRows(
  blobs: PlatformBlobStore,
  reference: DataConnectionSyncArtifactRowDataReference,
  options: DataConnectionConnectorArtifactReadOptions
): AsyncGenerator<DataConnectionConnectorArtifactRow> {
  assertConnectorArtifactReference(reference);
  const maxRowBytes = boundedPositiveInteger(
    options.maxRowBytes,
    CONNECTOR_ARTIFACT_MAX_ROW_BYTES,
    CONNECTOR_ARTIFACT_MAX_ROW_BYTES
  );
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const digest = createHash("sha256");
  let pending = "";
  let pendingBytes = 0;
  let sizeBytes = 0;
  let rowCount = 0;
  for await (const chunk of blobs.stream(reference.blobRef)) {
    throwIfAborted(options.signal);
    sizeBytes += chunk.byteLength;
    digest.update(chunk);
    const bytes = chunk;
    let offset = 0;
    let newline = bytes.indexOf(0x0a, offset);
    while (newline >= 0) {
      const segment = bytes.subarray(offset, newline);
      assertConnectorArtifactPendingBytes(pendingBytes, segment.byteLength, maxRowBytes);
      pendingBytes += segment.byteLength;
      pending += decoder.decode(segment, { stream: true });
      pending += decoder.decode();
      const line = pending;
      pending = "";
      pendingBytes = 0;
      if (line.trim()) {
        const row = parseConnectorArtifactRow(line, rowCount);
        rowCount += 1;
        yield row;
      }
      offset = newline + 1;
      newline = bytes.indexOf(0x0a, offset);
    }
    if (offset < bytes.length) {
      const segment = bytes.subarray(offset);
      assertConnectorArtifactPendingBytes(pendingBytes, segment.byteLength, maxRowBytes);
      pendingBytes += segment.byteLength;
      pending += decoder.decode(segment, { stream: true });
    }
  }
  pending += decoder.decode();
  if (pending.trim()) {
    if (Buffer.byteLength(pending, "utf8") > maxRowBytes) {
      throw new Error(`Data Connection artifact row exceeds the ${maxRowBytes}-byte read budget.`);
    }
    yield parseConnectorArtifactRow(pending, rowCount);
    rowCount += 1;
  }
  const actualDigest = digest.digest("hex");
  if (actualDigest !== reference.sha256) {
    throw new Error(`Data Connection artifact digest mismatch: expected ${reference.sha256}, received ${actualDigest}.`);
  }
  if (sizeBytes !== reference.sizeBytes) {
    throw new Error(`Data Connection artifact byte count mismatch: expected ${reference.sizeBytes}, received ${sizeBytes}.`);
  }
  if (rowCount !== reference.rowCount) {
    throw new Error(`Data Connection artifact row count mismatch: expected ${reference.rowCount}, received ${rowCount}.`);
  }
}

function assertConnectorArtifactPendingBytes(
  currentBytes: number,
  nextBytes: number,
  maxRowBytes: number
): void {
  if (currentBytes + nextBytes > maxRowBytes) {
    throw new Error(`Data Connection artifact row exceeds the ${maxRowBytes}-byte read budget.`);
  }
}

function parseConnectorArtifactRow(line: string, index: number): DataConnectionConnectorArtifactRow {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch (error) {
    throw new Error(
      `Data Connection artifact row ${index} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  assertConnectorArtifactRow(value, index);
  return value;
}

function assertConnectorArtifactRow(
  value: unknown,
  index?: number
): asserts value is DataConnectionConnectorArtifactRow {
  const prefix = index === undefined ? "Data Connection artifact row" : `Data Connection artifact row ${index}`;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${prefix} must be an object.`);
  const row = value as Partial<DataConnectionConnectorArtifactRow>;
  const hasRow = Array.isArray(row.row) && row.row.every((cell) => typeof cell === "string");
  const hasPayload = Boolean(row.payload && typeof row.payload === "object" && !Array.isArray(row.payload));
  if (hasRow === hasPayload) {
    throw new Error(`${prefix} must contain exactly one string row array or object payload.`);
  }
  if (row.rowKey !== undefined && (typeof row.rowKey !== "string" || !row.rowKey.trim())) {
    throw new Error(`${prefix} rowKey must be a non-empty string.`);
  }
  if (
    row.changeOperation !== undefined
    && row.changeOperation !== "insert"
    && row.changeOperation !== "update"
    && row.changeOperation !== "delete"
  ) {
    throw new Error(`${prefix} changeOperation is invalid.`);
  }
}

function assertConnectorArtifactReference(reference: DataConnectionSyncArtifactRowDataReference): void {
  if (
    reference.kind !== "platform_blob_ndjson_rows"
    || reference.version !== 1
    || reference.mediaType !== CONNECTOR_ARTIFACT_MEDIA_TYPE
    || reference.encoding !== "utf-8"
    || !reference.blobRef
    || !/^[a-f0-9]{64}$/.test(reference.sha256)
    || !Number.isSafeInteger(reference.sizeBytes)
    || reference.sizeBytes < 0
    || !Number.isSafeInteger(reference.rowCount)
    || reference.rowCount < 0
  ) {
    throw new Error("Data Connection artifact reference is invalid.");
  }
}

function concatenateBytes(chunks: Uint8Array[], size: number): Uint8Array {
  if (chunks.length === 1) return chunks[0]!;
  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

function boundedPositiveInteger(value: number | undefined, fallback: number, maximum: number): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value <= 0) throw new Error("Data Connection artifact byte budget must be positive.");
  return Math.max(1, Math.min(Math.floor(value), maximum));
}

function safeArtifactFileName(value: string): string {
  const normalized = value.replace(/[^A-Za-z0-9_.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120);
  return normalized || "connector-artifact";
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  if (signal.reason instanceof Error) throw signal.reason;
  throw new Error("Data Connection connector artifact operation was canceled.");
}
