import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { DataConnectionSyncArtifactStreamRow } from "#shared/data-connection";

const MAX_STREAM_ROW_BYTES = 12 * 1024 * 1024;

export async function* streamVerifiedCadJsonlRows(options: {
  expectedBytes: number;
  expectedRows: number;
  expectedSha256: string;
  fieldNames: string[];
  path: string;
  primaryKeyIndex: number;
}): AsyncGenerator<DataConnectionSyncArtifactStreamRow> {
  const file = await stat(options.path);
  if (!file.isFile() || file.size !== options.expectedBytes) {
    throw new Error("CAD takeoff summary byte count does not match its artifact manifest.");
  }
  const hash = createHash("sha256");
  let pending = Buffer.alloc(0);
  let rows = 0;
  for await (const value of createReadStream(options.path)) {
    const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
    hash.update(chunk);
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    if (pending.length > MAX_STREAM_ROW_BYTES && !pending.includes(0x0a)) {
      throw new Error(`CAD takeoff summary row exceeds ${MAX_STREAM_ROW_BYTES} bytes.`);
    }
    let newline = pending.indexOf(0x0a);
    while (newline >= 0) {
      const line = pending.subarray(0, newline);
      pending = pending.subarray(newline + 1);
      if (line.length > MAX_STREAM_ROW_BYTES) throw new Error(`CAD takeoff summary row exceeds ${MAX_STREAM_ROW_BYTES} bytes.`);
      const projected = cadJsonlStreamRow(line, options.fieldNames, options.primaryKeyIndex);
      if (projected) {
        rows += 1;
        yield projected;
      }
      newline = pending.indexOf(0x0a);
    }
  }
  const tail = pending.subarray(0, pending.at(-1) === 0x0d ? -1 : undefined);
  if (tail.length) {
    if (tail.length > MAX_STREAM_ROW_BYTES) throw new Error(`CAD takeoff summary row exceeds ${MAX_STREAM_ROW_BYTES} bytes.`);
    const projected = cadJsonlStreamRow(tail, options.fieldNames, options.primaryKeyIndex);
    if (projected) {
      rows += 1;
      yield projected;
    }
  }
  if (rows !== options.expectedRows) throw new Error("CAD takeoff summary row count does not match its artifact manifest.");
  if (hash.digest("hex") !== options.expectedSha256) throw new Error("CAD takeoff summary digest does not match its artifact manifest.");
}

function cadJsonlStreamRow(
  line: Buffer,
  fieldNames: string[],
  primaryKeyIndex: number
): DataConnectionSyncArtifactStreamRow | undefined {
  const text = line.toString("utf8").replace(/\r$/u, "").trim();
  if (!text) return undefined;
  const parsed = JSON.parse(text) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("CAD takeoff summary contains a non-object JSONL row.");
  }
  const record = parsed as Record<string, unknown>;
  const row = fieldNames.map((name) => connectorCell(record[name]));
  return {
    row,
    ...(primaryKeyIndex >= 0 ? { rowKey: row[primaryKeyIndex] ?? "" } : {})
  };
}

function connectorCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  return JSON.stringify(value);
}
