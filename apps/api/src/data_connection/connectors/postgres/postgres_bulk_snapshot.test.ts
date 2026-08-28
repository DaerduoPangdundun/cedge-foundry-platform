import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ColumnRow } from "./postgres_connector_client.js";
import {
  POSTGRES_COPY_ROW_MAX_BYTES,
  postgresCopyJsonRows,
  postgresReferenceSnapshotCopySql
} from "./postgres_bulk_snapshot.js";

const columns: ColumnRow[] = [
  { column_name: "part_id", data_type: "text", is_nullable: "NO", ordinal_position: 1 },
  { column_name: "display_name", data_type: "text", is_nullable: "YES", ordinal_position: 2 },
  { column_name: "attributes", data_type: "jsonb", is_nullable: "YES", ordinal_position: 3 }
];

describe("PostgreSQL reference-backed snapshots", () => {
  it("builds an identifier-quoted, primary-key ordered COPY query", () => {
    const sql = postgresReferenceSnapshotCopySql(
      { schema: "source-schema", table: "parts-table" },
      columns,
      ["part_id"]
    );
    assert.match(sql, /select "part_id", "display_name", "attributes"/);
    assert.match(sql, /from "source-schema"\."parts-table"/);
    assert.match(sql, /order by "part_id"/);
    assert.match(sql, /to stdout with \(format text\)/);
  });

  it("decodes a large arbitrarily chunked COPY stream one row at a time", async () => {
    const total = 100_000;
    async function* copyChunks() {
      for (let index = 0; index < total; index += 1) {
        const line = `${Buffer.from(JSON.stringify({
          part_id: `P-${index.toString().padStart(6, "0")}`,
          display_name: `Part ${index}`,
          attributes: { index }
        })).toString("base64")}\n`;
        const split = Math.max(1, Math.floor(line.length / 3));
        yield Buffer.from(line.slice(0, split), "ascii");
        yield Buffer.from(line.slice(split, split * 2), "ascii");
        yield Buffer.from(line.slice(split * 2), "ascii");
      }
    }

    let count = 0;
    let firstKey: string | undefined;
    let lastKey: string | undefined;
    for await (const row of postgresCopyJsonRows(
      copyChunks(),
      columns,
      ["part_id"],
      { schema: "public", table: "parts" }
    )) {
      firstKey ??= row.rowKey;
      lastKey = row.rowKey;
      assert.equal(row.row.length, 3);
      count += 1;
    }
    assert.equal(count, total);
    assert.equal(firstKey, "public.parts:part_id=P-000000");
    assert.equal(lastKey, "public.parts:part_id=P-099999");
  });

  it("scans many COPY rows from one source chunk without requiring chunk-sized text retention", async () => {
    const total = 10_000;
    const lines = Array.from({ length: total }, (_, index) =>
      `${Buffer.from(JSON.stringify({
        part_id: `B-${index}`,
        display_name: `Bulk ${index}`,
        attributes: { index }
      })).toString("base64")}\n`
    );
    async function* oneChunk() {
      yield Buffer.from(lines.join(""), "ascii");
    }

    let count = 0;
    for await (const row of postgresCopyJsonRows(
      oneChunk(),
      columns,
      ["part_id"],
      { schema: "public", table: "parts" }
    )) {
      assert.equal(row.rowKey, `public.parts:part_id=B-${count}`);
      count += 1;
    }
    assert.equal(count, total);
  });

  it("fails closed on malformed source rows", async () => {
    async function* malformed() {
      yield Buffer.from("not-base64-or-json\n", "ascii");
    }
    await assert.rejects(async () => {
      for await (const _row of postgresCopyJsonRows(
        malformed(),
        columns,
        ["part_id"],
        { schema: "public", table: "parts" }
      )) {
        // Consume the stream to execute validation.
      }
    }, /snapshot row 0.*is invalid/);
  });

  it("rejects an oversized COPY row even when the same source chunk already contains a newline", async () => {
    async function* oversized() {
      yield Buffer.from(`${"A".repeat(POSTGRES_COPY_ROW_MAX_BYTES + 1)}\n`, "ascii");
    }
    await assert.rejects(async () => {
      for await (const _row of postgresCopyJsonRows(
        oversized(),
        columns,
        ["part_id"],
        { schema: "public", table: "parts" }
      )) {
        // The row must be rejected before base64 decode or JSON parse.
      }
    }, /row 0 exceeds the .*byte row budget/u);
  });
});
