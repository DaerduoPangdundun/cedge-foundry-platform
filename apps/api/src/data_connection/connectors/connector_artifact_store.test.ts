import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createLocalPlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import { createDataConnectionConnectorArtifactStore } from "./connector_artifact_store.js";

describe("Data Connection connector artifact store", () => {
  it("scans many NDJSON rows from one Blob chunk without chunk-sized text retention", async () => {
    const total = 10_000;
    const bytes = Buffer.from(Array.from({ length: total }, (_, index) =>
      `${JSON.stringify({ row: [`id-${index}`], rowKey: `id-${index}` })}\n`
    ).join(""), "utf8");
    const artifacts = createDataConnectionConnectorArtifactStore({
      writeStream: async () => { throw new Error("not used"); },
      stream: async function* () { yield bytes; }
    } as never);
    const reference = {
      kind: "platform_blob_ndjson_rows" as const,
      version: 1 as const,
      blobRef: "test:one-large-chunk",
      sha256: createHash("sha256").update(bytes).digest("hex"),
      sizeBytes: bytes.byteLength,
      rowCount: total,
      mediaType: "application/x-ndjson" as const,
      encoding: "utf-8" as const
    };

    let count = 0;
    for await (const row of artifacts.readRows(reference)) {
      assert.equal(row.rowKey, `id-${count}`);
      count += 1;
    }
    assert.equal(count, total);
  });

  it("round-trips a large generated row stream through a content-addressed Blob without collecting rows", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-connector-artifact-"));
    try {
      const blobs = createLocalPlatformBlobStore(root, { namespace: "artifact-stream" });
      const artifacts = createDataConnectionConnectorArtifactStore(blobs);
      const total = 20_000;
      let produced = 0;
      async function* rows() {
        for (let index = 0; index < total; index += 1) {
          produced += 1;
          yield {
            row: [`id-${index.toString().padStart(6, "0")}`, `value-${index}`],
            rowKey: `id-${index.toString().padStart(6, "0")}`
          };
        }
      }

      const reference = await artifacts.writeRows({
        artifactId: "large-generated-stream",
        rows: rows(),
        expectedRowCount: total,
        outputChunkBytes: 4 * 1024
      });
      assert.equal(produced, total);
      assert.equal(reference.rowCount, total);
      assert.match(reference.sha256, /^[a-f0-9]{64}$/);
      assert.ok(reference.sizeBytes > 0);

      let consumed = 0;
      let first: string | undefined;
      let last: string | undefined;
      for await (const item of artifacts.readRows(reference)) {
        first ??= item.row![0];
        last = item.row![0];
        consumed += 1;
      }
      assert.equal(consumed, total);
      assert.equal(first, "id-000000");
      assert.equal(last, "id-019999");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("deletes an incomplete artifact when the producer row count is wrong", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-connector-artifact-count-"));
    try {
      const blobs = createLocalPlatformBlobStore(root, { namespace: "artifact-count" });
      const artifacts = createDataConnectionConnectorArtifactStore(blobs);
      await assert.rejects(
        () => artifacts.writeRows({
          artifactId: "wrong-count",
          rows: [{ row: ["one"] }],
          expectedRowCount: 2
        }),
        /wrote 1 of 2 expected rows/
      );
      assert.deepEqual(await blobs.list({ collection: "data-connection-artifacts" }), []);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("fails closed when reference integrity evidence is altered", async () => {
    const root = await mkdtemp(join(tmpdir(), "foundry-connector-artifact-digest-"));
    try {
      const blobs = createLocalPlatformBlobStore(root, { namespace: "artifact-digest" });
      const artifacts = createDataConnectionConnectorArtifactStore(blobs);
      const reference = await artifacts.writeRows({
        artifactId: "digest-proof",
        rows: [{ row: ["one"] }],
        expectedRowCount: 1
      });
      const altered = { ...reference, sha256: "0".repeat(64) };
      await assert.rejects(async () => {
        for await (const _row of artifacts.readRows(altered)) {
          // Consume the stream so final digest and count proofs execute.
        }
      }, /digest mismatch/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
