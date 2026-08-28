import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  copyPostgresDatasetKernelPrimitives,
  datasetKernelPrimitiveCopyLines
} from "../platform_persistence_postgres_dataset_kernel_copy.js";
import { boundedPostgresCopyTextBatches } from "../platform_persistence_postgres_copy.js";

function record(payload: unknown = { text: "tab\tline\nslash\\" }) {
  return {
    namespace: "foundry",
    area: "dataset-kernel",
    recordType: "row_event",
    recordId: "event-1",
    payload,
    createdAt: "2026-08-10T00:00:00.000Z",
    updatedAt: "2026-08-10T00:00:01.000Z",
    organizationId: "platform",
    spaceId: "platform-default"
  };
}

describe("Dataset Kernel PostgreSQL COPY", () => {
  it("streams bounded escaped text rows without changing JSON payload semantics", async () => {
    const lines = [];
    for await (const line of datasetKernelPrimitiveCopyLines([record()])) lines.push(line);
    assert.equal(lines.length, 1);
    const fields = lines[0]!.trimEnd().split("\t");
    assert.deepEqual(fields.slice(0, 3), ["foundry", "row_event", "event-1"]);
    const decodedPayload = fields[3]!.replace(/\\([tnr\\])/g, (_match, escaped: string) => ({
      t: "\t", n: "\n", r: "\r", "\\": "\\"
    })[escaped] ?? escaped);
    assert.deepEqual(JSON.parse(decodedPayload), { text: "tab\tline\nslash\\" });
  });

  it("rejects one oversized payload before it reaches PostgreSQL", async () => {
    await assert.rejects(async () => {
      for await (const _line of datasetKernelPrimitiveCopyLines([record({ text: "x".repeat(2048) })], 1024)) {
        // Drain the generator to exercise its pre-write bound.
      }
    }, /Dataset Kernel COPY payload .* exceeds the 1024-byte value limit/);
  });

  it("keeps the JSONB path available for clients without COPY support", async () => {
    let queried = false;
    const result = await copyPostgresDatasetKernelPrimitives({
      query: async () => {
        queried = true;
        return { rows: [], rowCount: 0 };
      }
    } as never, { organizationId: "platform", spaceId: "platform-default" }, [record()], { enabled: true });
    assert.equal(result, false);
    assert.equal(queried, false);
  });

  it("bounds COPY staging by rows and encoded bytes without splitting one row", () => {
    const batches = [...boundedPostgresCopyTextBatches(
      ["a".repeat(600), "b".repeat(600), "c", "d", "e"],
      (value) => `${value}\n`,
      { maxRows: 2, maxBytes: 1024 }
    )];
    assert.deepEqual(batches.map((batch) => batch.rowCount), [1, 2, 2]);
    assert.equal(batches.every((batch) => batch.encodedBytes <= 1024), true);

    const oversized = [...boundedPostgresCopyTextBatches(
      ["x".repeat(2048)],
      (value) => `${value}\n`,
      { maxRows: 10, maxBytes: 1024 }
    )];
    assert.equal(oversized[0]?.rowCount, 1);
    assert.equal(oversized[0]?.oversizedSingleRow, true);
  });
});
