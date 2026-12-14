import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createServer, type RequestListener, type Server, type ServerResponse } from "node:http";
import { afterEach, describe, it } from "node:test";
import { createConnectorServiceRuntime } from "./service_dispatch.js";
import {
  createConnectorSyncStreamWriter,
  handleConnectorServiceHttpRequest
} from "./service_http.js";
import { createDassaultConnectorServiceRuntime } from "./vendors/dassault/service.js";
import type { DataConnectionConnectorRuntime } from "./connector_runtime.js";

let server: Server | undefined;

afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server?.close((err) => err ? reject(err) : resolve());
  });
  server = undefined;
});

describe("connector service HTTP dispatch", () => {
  it("propagates a dropped HTTP connection while the first vendor page is pending", {timeout: 5000}, async () => {
    let start!: () => void;
    let cancel!: () => void;
    const started = new Promise<void>(resolve => { start = resolve; });
    const cancelled = new Promise<void>(resolve => { cancel = resolve; });
    const runtime = streamingRuntime();
    runtime.runSyncStream = async (_request, signal) => {
      start();
      assert.ok(signal);
      signal.addEventListener("abort", cancel, {once: true});
      await cancelled;
      throw signal.reason;
    };
    const service = createConnectorServiceRuntime(runtime);
    const url = await listen((request, response) => void handleConnectorServiceHttpRequest(service, request, response));
    const controller = new AbortController();
    const request = fetch(url + "/dispatch", {
      method: "POST", signal: controller.signal,
      headers: { accept: "application/x-foundry-connector-sync-ndjson", "content-type": "application/json" },
      body: JSON.stringify({ operation: "runSync", connectorId: "stream.fixture", sourceTypeId: "stream-fixture", syncIds: ["fixture"] })
    }).catch(() => undefined);
    await started;
    controller.abort();
    await Promise.all([cancelled, request]);
  });

  it("exposes service health and manifest without dispatching connector work", async () => {
    const service = createConnectorServiceRuntime(createDassaultConnectorServiceRuntime());
    const baseUrl = await listen((request, response) => {
      void handleConnectorServiceHttpRequest(service, request, response);
    });

    const healthResponse = await fetch(`${baseUrl}/health`);
    const health = await healthResponse.json();
    assert.equal(healthResponse.status, 200);
    assert.equal(health.kind, "connector_service_health");
    assert.equal(health.connectorId, "dassault.3dexperience");
    assert.deepEqual(health.operations, ["testConnection", "discoverSources"]);

    const manifestResponse = await fetch(`${baseUrl}/manifest`);
    const manifest = await manifestResponse.json();
    assert.equal(manifestResponse.status, 200);
    assert.equal(manifest.kind, "connector_service_manifest");
    assert.equal(manifest.manifest.runtime.placement, "connector_service");
  });

  it("exposes runtime dispatch through POST /dispatch", async () => {
    const service = createConnectorServiceRuntime(createDassaultConnectorServiceRuntime());
    const baseUrl = await listen((request, response) => {
      void handleConnectorServiceHttpRequest(service, request, response);
    });

    const response = await fetch(`${baseUrl}/dispatch`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operation: "testConnection",
        connectorId: "dassault.3dexperience",
        sourceTypeId: "dassault-3dexperience"
      })
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.kind, "data_connection_connector_response");
    assert.equal(body.operation, "testConnection");
    assert.equal(body.diagnostics[0]?.code, "dassault.runtime.scaffold");
  });

  it("keeps non-dispatch paths out of the connector service API", async () => {
    const service = createConnectorServiceRuntime(createDassaultConnectorServiceRuntime());
    const baseUrl = await listen((request, response) => {
      void handleConnectorServiceHttpRequest(service, request, response);
    });

    const response = await fetch(`${baseUrl}/other`, { method: "POST" });
    assert.equal(response.status, 404);
  });

  it("streams runSync rows as backpressured NDJSON and refuses the legacy JSON accept contract", async () => {
    const service = createConnectorServiceRuntime(streamingRuntime());
    const baseUrl = await listen((request, response) => {
      void handleConnectorServiceHttpRequest(service, request, response);
    });
    const requestBody = JSON.stringify({
      operation: "runSync",
      connectorId: "stream.fixture",
      sourceTypeId: "stream-fixture",
      syncIds: ["sync-fixture"]
    });
    const refused = await fetch(`${baseUrl}/dispatch`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: requestBody
    });
    assert.equal(refused.status, 406);

    const response = await fetch(`${baseUrl}/dispatch`, {
      method: "POST",
      headers: {
        accept: "application/x-foundry-connector-sync-ndjson",
        "content-type": "application/json"
      },
      body: requestBody
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /^application\/x-foundry-connector-sync-ndjson/u);
    const text = await response.text();
    const lines = text.trim().split("\n").map((line) => JSON.parse(line));
    assert.equal(lines[0]?.kind, "data_connection_connector_sync_stream_header");
    assert.equal(lines.filter((line) => line.kind === "data_connection_connector_sync_stream_row").length, 1_000);
    assert.deepEqual(lines.find((line) => line.kind === "data_connection_connector_sync_stream_artifact_end")?.metadata, {
      sourceChecksumSha256: "b".repeat(64)
    });
    assert.equal(lines.at(-1)?.kind, "data_connection_connector_sync_stream_complete");
  });

  it("keeps response lifecycle listeners bounded across repeated backpressure", async () => {
    class BackpressuredResponse extends EventEmitter {
      destroyed = false;
      writableEnded = false;
      maxCloseListeners = 0;
      maxErrorListeners = 0;
      maxDrainListeners = 0;

      write(): boolean {
        setImmediate(() => {
          this.maxCloseListeners = Math.max(this.maxCloseListeners, this.listenerCount("close"));
          this.maxErrorListeners = Math.max(this.maxErrorListeners, this.listenerCount("error"));
          this.maxDrainListeners = Math.max(this.maxDrainListeners, this.listenerCount("drain"));
          this.emit("drain");
        });
        return false;
      }
    }

    const response = new BackpressuredResponse();
    const writer = createConnectorSyncStreamWriter(response as unknown as ServerResponse);
    for (let index = 0; index < 32; index += 1) {
      await writer.write({ kind: "fixture", index });
    }
    assert.equal(response.maxCloseListeners, 1);
    assert.equal(response.maxErrorListeners, 1);
    assert.equal(response.maxDrainListeners, 1);
    writer.dispose();
    assert.equal(response.listenerCount("close"), 0);
    assert.equal(response.listenerCount("error"), 0);
    assert.equal(response.listenerCount("drain"), 0);
  });
});

function streamingRuntime(): DataConnectionConnectorRuntime {
  return {
    manifest: {
      id: "stream.fixture",
      sourceTypeId: "stream-fixture",
      name: "Stream fixture",
      vendor: "Fixture",
      family: "Test",
      protocol: "NDJSON",
      version: "1.0.0",
      status: "experimental",
      capabilities: ["run_sync"],
      operations: ["runSync"],
      auth: { mode: "none", secretRefRequired: false, fields: [] },
      runtime: {
        placement: "connector_service",
        adapterId: "stream.fixture",
        artifactTransport: "platform_blob_ndjson_v1"
      },
      tags: ["test"],
      governance: {
        dataClassification: ["test"],
        networkPolicy: "test",
        writebackPolicy: "read-only",
        auditEvents: ["connector.runSync"]
      }
    },
    runSyncStream: (request) => ({
      response: {
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-08-20T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "runSync",
        diagnostics: [],
        runs: [{
          runId: "run-fixture",
          syncId: "sync-fixture",
          syncName: "Fixture",
          sourceId: "source-fixture",
          sourceName: "Fixture",
          status: "completed",
          mode: "batch",
          transactionType: "snapshot",
          target: "Fixture",
          dryRun: false,
          startedAt: "2026-08-20T00:00:00.000Z",
          finishedAt: "2026-08-20T00:00:01.000Z",
          detail: "streaming",
          blockers: [],
          toolNames: [],
          artifacts: [{
            artifactId: "artifact-fixture",
            kind: "snapshot_table",
            name: "Fixture",
            generatedAt: "2026-08-20T00:00:01.000Z"
          }]
        }]
      },
      artifacts: [{
        runId: "run-fixture",
        artifactId: "artifact-fixture",
        rows: (function* () {
          for (let index = 0; index < 1_000; index += 1) {
            yield { row: [`id-${index}`], rowKey: `id-${index}` };
          }
        })(),
        completionMetadata: () => ({ sourceChecksumSha256: "b".repeat(64) })
      }]
    })
  };
}

function listen(handler: RequestListener): Promise<string> {
  server = createServer(handler);
  return new Promise((resolve) => {
    server?.listen(0, "127.0.0.1", () => {
      const address = server?.address();
      assert(address && typeof address === "object");
      resolve(`http://127.0.0.1:${address.port}`);
    });
  });
}
