import pg from "pg";

export const DEFAULT_POSTGRES_COPY_MAX_ROW_BYTES = 8 * 1024 * 1024;
export const DEFAULT_POSTGRES_COPY_MAX_BATCH_ROWS = 1_000;
export const DEFAULT_POSTGRES_COPY_MAX_BATCH_BYTES = 2 * 1024 * 1024;

export type PostgresCopyTextBatch = {
  lines: string[];
  rowCount: number;
  encodedBytes: number;
  oversizedSingleRow: boolean;
};

export type PostgresCopyTextBatchOptions = {
  maxRows?: number;
  maxBytes?: number;
};

export function postgresCopyTextField(value: unknown): string {
  if (value === null || value === undefined) return "\\N";
  return String(value)
    .replace(/\\/g, "\\\\")
    .replace(/\t/g, "\\t")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r");
}

export function postgresClientSupportsCopy(client: pg.PoolClient): boolean {
  return typeof (client as pg.PoolClient & { processID?: unknown }).processID === "number";
}

export function boundedPostgresCopyTextLine(
  fields: Iterable<unknown>,
  rowLabel: string,
  maxRowBytes = DEFAULT_POSTGRES_COPY_MAX_ROW_BYTES
): string {
  if (!Number.isSafeInteger(maxRowBytes) || maxRowBytes < 1024) {
    throw new Error("PostgreSQL COPY maxRowBytes must be a safe integer of at least 1024");
  }
  const line = [...fields].map(postgresCopyTextField).join("\t") + "\n";
  const rowBytes = Buffer.byteLength(line, "utf8");
  if (rowBytes > maxRowBytes) {
    throw new Error(`PostgreSQL COPY row ${rowLabel} is ${rowBytes} bytes; limit is ${maxRowBytes}`);
  }
  return line;
}

/**
 * Keeps both the client-side line buffer and the PostgreSQL temporary staging
 * relation bounded. A legal row larger than the normal batch budget is emitted
 * alone and remains protected by boundedPostgresCopyTextLine's row limit.
 */
export function* boundedPostgresCopyTextBatches<T>(
  values: Iterable<T>,
  lineForValue: (value: T, index: number) => string,
  options: PostgresCopyTextBatchOptions = {}
): Generator<PostgresCopyTextBatch> {
  const maxRows = options.maxRows ?? DEFAULT_POSTGRES_COPY_MAX_BATCH_ROWS;
  const maxBytes = options.maxBytes ?? DEFAULT_POSTGRES_COPY_MAX_BATCH_BYTES;
  if (!Number.isSafeInteger(maxRows) || maxRows < 1) {
    throw new Error("PostgreSQL COPY maxRows must be a positive safe integer");
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1024) {
    throw new Error("PostgreSQL COPY maxBytes must be a safe integer of at least 1024");
  }

  let lines: string[] = [];
  let encodedBytes = 0;
  let index = 0;
  const completed = (oversizedSingleRow = false): PostgresCopyTextBatch => ({
    lines,
    rowCount: lines.length,
    encodedBytes,
    oversizedSingleRow
  });

  for (const value of values) {
    const line = lineForValue(value, index);
    const lineBytes = Buffer.byteLength(line, "utf8");
    if (lines.length && (lines.length >= maxRows || encodedBytes + lineBytes > maxBytes)) {
      yield completed();
      lines = [];
      encodedBytes = 0;
    }
    if (lineBytes > maxBytes) {
      lines = [line];
      encodedBytes = lineBytes;
      yield completed(true);
      lines = [];
      encodedBytes = 0;
    } else {
      lines.push(line);
      encodedBytes += lineBytes;
    }
    index += 1;
  }
  if (lines.length) yield completed();
}
