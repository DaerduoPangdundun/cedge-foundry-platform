export const POSTGRES_JSONB_BATCH_MAX_ROWS = 5_000;
export const POSTGRES_JSONB_BATCH_MAX_BYTES = 8 * 1024 * 1024;

export type SerializedPostgresJsonbBatch<TRow = unknown> = {
  json: string;
  rowCount: number;
  rows: TRow[];
};

export type SerializedPostgresJsonbBatchOptions<T> = {
  maxRows?: number;
  maxBytes?: number;
  rowLabel?: (value: T, index: number) => string;
};

export type SerializedPostgresJsonbValue = {
  json: string;
  encodedBytes: number;
};

export type SerializedPostgresJsonbValueOptions = {
  maxBytes?: number;
  valueLabel?: string;
};

export function* mappedPostgresValues<TInput, TOutput>(
  values: Iterable<TInput>,
  mapValue: (value: TInput, index: number) => TOutput
): Generator<TOutput> {
  let index = 0;
  for (const value of values) {
    yield mapValue(value, index);
    index += 1;
  }
}

/**
 * Serializes one atomic JSONB value and rejects it before a database write when
 * the value cannot fit the platform's bounded PostgreSQL parameter budget.
 */
export function serializedPostgresJsonbValue(
  value: unknown,
  options: SerializedPostgresJsonbValueOptions = {}
): SerializedPostgresJsonbValue {
  const maxBytes = options.maxBytes ?? POSTGRES_JSONB_BATCH_MAX_BYTES;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new Error("PostgreSQL JSONB value maxBytes must be a positive safe integer");
  }
  const json = JSON.stringify(value);
  const label = options.valueLabel ?? "value";
  if (json === undefined) throw new Error(`PostgreSQL JSONB ${label} is not JSON serializable`);
  const encodedBytes = Buffer.byteLength(json, "utf8");
  if (encodedBytes > maxBytes) {
    throw new Error(
      `PostgreSQL JSONB ${label} is ${encodedBytes} bytes and exceeds the ${maxBytes}-byte value limit`
    );
  }
  return { json, encodedBytes };
}

/**
 * Maps and serializes one bounded PostgreSQL JSONB parameter at a time.
 * The caller's input is never expanded into a second whole-dataset array.
 */
export function* serializedPostgresJsonbBatches<TInput, TRow>(
  values: Iterable<TInput>,
  mapValue: (value: TInput, index: number) => TRow,
  options: SerializedPostgresJsonbBatchOptions<TRow> = {}
): Generator<SerializedPostgresJsonbBatch<TRow>> {
  const maxRows = options.maxRows ?? POSTGRES_JSONB_BATCH_MAX_ROWS;
  const maxBytes = options.maxBytes ?? POSTGRES_JSONB_BATCH_MAX_BYTES;
  if (!Number.isSafeInteger(maxRows) || maxRows < 1) throw new Error("PostgreSQL JSONB batch maxRows must be a positive safe integer");
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 3) throw new Error("PostgreSQL JSONB batch maxBytes must be at least 3");

  let encodedRows: string[] = [];
  let mappedRows: TRow[] = [];
  let encodedBytes = 2;
  let index = 0;

  for (const value of values) {
    const mapped = mapValue(value, index);
    const encodedRow = JSON.stringify(mapped);
    if (encodedRow === undefined) {
      throw new Error(`PostgreSQL JSONB batch row ${index + 1} is not JSON serializable`);
    }
    const rowBytes = Buffer.byteLength(encodedRow, "utf8");
    if (rowBytes + 2 > maxBytes) {
      const label = options.rowLabel?.(mapped, index) ?? String(index + 1);
      throw new Error(
        `PostgreSQL JSONB batch row ${label} is ${rowBytes} bytes and exceeds the ${maxBytes}-byte batch limit`
      );
    }

    const separatorBytes = encodedRows.length ? 1 : 0;
    if (encodedRows.length && (
      encodedRows.length >= maxRows
      || encodedBytes + separatorBytes + rowBytes > maxBytes
    )) {
      const completed = { json: `[${encodedRows.join(",")}]`, rowCount: encodedRows.length, rows: mappedRows };
      encodedRows = [];
      mappedRows = [];
      encodedBytes = 2;
      yield completed;
    }

    encodedBytes += (encodedRows.length ? 1 : 0) + rowBytes;
    encodedRows.push(encodedRow);
    mappedRows.push(mapped);
    index += 1;
  }

  if (encodedRows.length) {
    yield { json: `[${encodedRows.join(",")}]`, rowCount: encodedRows.length, rows: mappedRows };
  }
}
