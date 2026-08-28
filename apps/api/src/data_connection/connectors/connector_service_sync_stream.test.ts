import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createLocalPlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import { createDataConnectionConnectorArtifactStore } from "./connector_artifact_store.js";
import { readConnectorServiceSyncStream } from "./connector_service_sync_stream.js";

describe("connector service streaming sync protocol", () => {
  it("moves a large NDJSON service stream into reference-backed artifacts without inline rows", async () => {
    const root = await mkdtemp(join(tmpdir(), "connector-service-sync-stream-"));
    try {
      const blobs = createLocalPlatformBlobStore(root, { namespace: "service-stream" });
      const artifactStore = createDataConnectionConnectorArtifactStore(blobs);
      const total = 20_000;
      const response = new Response(protocolBody(total), {
        headers: { "content-type": "application/x-foundry-connector-sync-ndjson" }
      });
      const result = await readConnectorServiceSyncStream(response, {
        artifactStore,
        inactivityTimeoutMs: 5_000,
        maxTotalBytes: 32 * 1024 * 1024
      });

      assert.equal(result.runs[0]?.rows, total);
      const artifact = result.runs[0]?.artifacts?.[0];
      assert.equal(artifact?.rows, undefined);
      assert.equal(artifact?.rowDataReference?.rowCount, total);
      assert.equal(artifact?.metadata?.sourceChecksumSha256, "a".repeat(64));
      let consumed = 0;
      for await (const row of artifactStore.readRows(artifact!.rowDataReference!)) {
        if (consumed === 0) assert.equal(row.rowKey, "id-0");
        consumed += 1;
      }
      assert.equal(consumed, total);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("does not publish an artifact when the service stream ends mid-artifact", async () => {
    const root = await mkdtemp(join(tmpdir(), "connector-service-sync-truncated-"));
    try {
      const blobs = createLocalPlatformBlobStore(root, { namespace: "service-stream-truncated" });
      const artifactStore = createDataConnectionConnectorArtifactStore(blobs);
      const response = new Response(lines([
        streamHeader(),
        { kind: "data_connection_connector_sync_stream_artifact_start", runId: "run-one", artifactId: "artifact-one" },
        { kind: "data_connection_connector_sync_stream_row", value: { row: ["one"], rowKey: "one" } }
      ]));
      await assert.rejects(
        () => readConnectorServiceSyncStream(response, { artifactStore, inactivityTimeoutMs: 5_000 }),
        /ended before rows for artifact artifact-one/u
      );
      assert.deepEqual(await blobs.list({ collection: "data-connection-artifacts" }), []);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("fails closed on a stalled service stream and a total-byte budget overrun", async () => {
    const root = await mkdtemp(join(tmpdir(), "connector-service-sync-budget-"));
    try {
      const blobs = createLocalPlatformBlobStore(root, { namespace: "service-stream-budget" });
      const artifactStore = createDataConnectionConnectorArtifactStore(blobs);
      await assert.rejects(
        () => readConnectorServiceSyncStream(new Response(new ReadableStream<Uint8Array>({ pull() {} })), {
          artifactStore,
          inactivityTimeoutMs: 5
        }),
        /made no progress for 5ms/u
      );
      await assert.rejects(
        () => readConnectorServiceSyncStream(new Response(lines([streamHeader()])), {
          artifactStore,
          inactivityTimeoutMs: 5_000,
          maxTotalBytes: 128
        }),
        /exceeded 128 bytes/u
      );
      assert.deepEqual(await blobs.list({ collection: "data-connection-artifacts" }), []);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

function protocolBody(total: number): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let index = -2;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index === -2) {
        controller.enqueue(encoder.encode(`${JSON.stringify(streamHeader())}\n`));
      } else if (index === -1) {
        controller.enqueue(encoder.encode(`${JSON.stringify({
          kind: "data_connection_connector_sync_stream_artifact_start",
          runId: "run-one",
          artifactId: "artifact-one"
        })}\n`));
      } else if (index < total) {
        controller.enqueue(encoder.encode(`${JSON.stringify({
          kind: "data_connection_connector_sync_stream_row",
          value: { row: [`id-${index}`, `value-${index}`], rowKey: `id-${index}` }
        })}\n`));
      } else if (index === total) {
        controller.enqueue(encoder.encode(`${JSON.stringify({
          kind: "data_connection_connector_sync_stream_artifact_end",
          runId: "run-one",
          artifactId: "artifact-one",
          metadata: { sourceChecksumSha256: "a".repeat(64) }
        })}\n`));
      } else if (index === total + 1) {
        controller.enqueue(encoder.encode(`${JSON.stringify({ kind: "data_connection_connector_sync_stream_complete" })}\n`));
      } else {
        controller.close();
      }
      index += 1;
    }
  });
}

function streamHeader() {
  return {
    kind: "data_connection_connector_sync_stream_header",
    version: 2,
    response: {
      ok: true,
      kind: "data_connection_connector_response",
      generatedAt: "2026-08-20T00:00:00.000Z",
      connectorId: "stream.test",
      sourceTypeId: "stream-test",
      operation: "runSync",
      diagnostics: [],
      runs: [{
        runId: "run-one",
        syncId: "sync-one",
        syncName: "One",
        sourceId: "source-one",
        sourceName: "One",
        status: "completed",
        mode: "batch",
        transactionType: "snapshot",
        target: "One",
        dryRun: false,
        startedAt: "2026-08-20T00:00:00.000Z",
        finishedAt: "2026-08-20T00:00:01.000Z",
        detail: "completed",
        blockers: [],
        toolNames: [],
        artifacts: [{
          artifactId: "artifact-one",
          kind: "snapshot_table",
          name: "One",
          fields: [{ name: "id", type: "STRING", origin: "stream", linked: 1 }],
          generatedAt: "2026-08-20T00:00:01.000Z"
        }]
      }]
    }
  };
}

function lines(values: unknown[]): ReadableStream<Uint8Array> {
  const content = new TextEncoder().encode(values.map((value) => JSON.stringify(value)).join("\n") + "\n");
  return new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(content); controller.close(); } });
}
