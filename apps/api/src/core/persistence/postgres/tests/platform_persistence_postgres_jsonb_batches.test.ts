import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  mappedPostgresValues,
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";

describe("serializedPostgresJsonbBatches", () => {
  it("bounds encoded parameters by row count and UTF-8 bytes", () => {
    const batches = [...serializedPostgresJsonbBatches([
      { id: "one", text: "一".repeat(10) },
      { id: "two", text: "二".repeat(10) },
      { id: "three", text: "三".repeat(10) }
    ], (row) => row, { maxRows: 2, maxBytes: 120 })];

    assert.deepEqual(batches.map((batch) => batch.rowCount), [2, 1]);
    assert.deepEqual(batches.map((batch) => batch.rows.map((row) => row.id)), [["one", "two"], ["three"]]);
    assert.ok(batches.every((batch) => Buffer.byteLength(batch.json, "utf8") <= 120));
    assert.deepEqual(batches.flatMap((batch) => (
      JSON.parse(batch.json) as Array<{ id: string }>
    ).map((row) => row.id)), ["one", "two", "three"]);
  });

  it("rejects one row that cannot fit instead of emitting an oversized parameter", () => {
    assert.throws(
      () => [...serializedPostgresJsonbBatches(
        [{ id: "oversized", text: "x".repeat(200) }],
        (row) => row,
        { maxBytes: 100, rowLabel: (row) => row.id }
      )],
      /row oversized is .* exceeds the 100-byte batch limit/
    );
  });

  it("maps incrementally instead of creating a transformed whole-input array", () => {
    let mapped = 0;
    const batches = serializedPostgresJsonbBatches(
      Array.from({ length: 100 }, (_, index) => index),
      (value) => {
        mapped += 1;
        return { value };
      },
      { maxRows: 2 }
    );

    const first = batches.next();
    assert.equal(first.done, false);
    assert.equal(first.value?.rowCount, 2);
    assert.equal(mapped, 3);
  });

  it("maps execution inputs lazily without a second whole-operation array", () => {
    let mapped = 0;
    const values = mappedPostgresValues([1, 2, 3], (value) => {
      mapped += 1;
      return value * 2;
    });

    assert.equal(mapped, 0);
    assert.deepEqual(values.next(), { value: 2, done: false });
    assert.equal(mapped, 1);
    assert.deepEqual([...values], [4, 6]);
    assert.equal(mapped, 3);
  });

  it("bounds one atomic JSONB value before it reaches PostgreSQL", () => {
    assert.deepEqual(
      serializedPostgresJsonbValue({ text: "ok" }, { maxBytes: 64, valueLabel: "audit record" }),
      { json: '{"text":"ok"}', encodedBytes: 13 }
    );
    assert.throws(
      () => serializedPostgresJsonbValue(
        { text: "x".repeat(100) },
        { maxBytes: 64, valueLabel: "audit record" }
      ),
      /JSONB audit record is .* exceeds the 64-byte value limit/
    );
  });
});
