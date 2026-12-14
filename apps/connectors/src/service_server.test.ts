import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { StartedConnectorServiceServer } from "./service_server.js";
import { createConnectorServiceRuntime } from "./service_dispatch.js";
import { handleConnectorServiceHttpRequest, type ConnectorServiceHealthProbeResult } from "./service_http.js";
import { startConnectorServiceServer } from "./service_server.js";
import { createDassaultConnectorServiceRuntime } from "./vendors/dassault/service.js";
import type { ConnectorServiceRuntime } from "./service_dispatch.js";
import type { DataConnectionSyncArtifactStreamRow } from "#shared/data-connection";

let started: StartedConnectorServiceServer | undefined;

afterEach(async () => {
  if (!started) return;
  await started.close();
  started = undefined;
});

describe("connector service server", () => {
  it("starts a connector service process boundary with the shared dispatch route", async () => {
    started = await startConnectorServiceServer(
      createConnectorServiceRuntime(createDassaultConnectorServiceRuntime())
    );

    const healthResponse = await fetch(`${started.url}/health`);
    const health = await healthResponse.json();
    assert.equal(healthResponse.status, 200);
    assert.equal(health.connectorId, "dassault.3dexperience");

    const response = await fetch(`${started.url}/dispatch`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operation: "discoverSources",
        connectorId: "dassault.3dexperience",
        sourceTypeId: "dassault-3dexperience"
      })
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.kind, "data_connection_connector_response");
    assert.equal(body.operation, "discoverSources");
    assert.equal(body.diagnostics[0]?.code, "dassault.discovery.scaffold");
  });

  it("rejects requests without the configured bearer token", async () => {
    started = await startConnectorServiceServer(
      createConnectorServiceRuntime(createDassaultConnectorServiceRuntime()),
      { bearerToken: "scale-token" }
    );

    const unauthorized = await fetch(`${started.url}/health`);
    assert.equal(unauthorized.status, 401);

    const wrongToken = await fetch(`${started.url}/health`, {
      headers: { authorization: "Bearer other-token" }
    });
    assert.equal(wrongToken.status, 401);

    const authorized = await fetch(`${started.url}/health`, {
      headers: { authorization: "Bearer scale-token" }
    });
    assert.equal(authorized.status, 200);
  });

  it("keeps serving health checks after an oversized request body abort", async () => {
    started = await startConnectorServiceServer(
      createConnectorServiceRuntime(createDassaultConnectorServiceRuntime())
    );

    const oversized = Buffer.alloc(1024 * 1024 + 1, 0x61);
    let abortError: unknown = null;
    try {
      await fetch(`${started.url}/dispatch`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: oversized
      });
    } catch (error) {
      abortError = error;
    }
    assert.ok(abortError !== undefined, "the aborted request should fail or be rejected");

    const after = await fetch(`${started.url}/health`);
    assert.equal(after.status, 200);
    assert.equal(((await after.json()) as { status?: string }).status, "ready");
  });

  it("delivers a sync_stream_error frame when artifact rows fail mid-stream", async () => {
    const dassaultRuntime = createDassaultConnectorServiceRuntime();
    const generatedAt = "2026-08-23T00:00:00.000Z";
    async function* explodingRows(): AsyncIterable<DataConnectionSyncArtifactStreamRow> {
      yield { row: ["a"] };
      throw new Error("drawing handle vanished mid-extraction");
    }
    const flaky: ConnectorServiceRuntime = {
      runtime: dassaultRuntime,
      dispatch: async () => {
        throw new Error("dispatch should not be used for runSync");
      },
      dispatchRunSyncStream: async () => ({
        response: {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt,
          connectorId: dassaultRuntime.manifest.id,
          sourceTypeId: dassaultRuntime.manifest.sourceTypeId,
          operation: "runSync",
          runs: [{
            runId: "vendor-run-flaky",
            syncId: "sync-flaky",
            syncName: "Flaky sync",
            sourceId: "source-flaky",
            sourceName: "Flaky source",
            status: "completed",
            mode: "manual",
            target: "object-store",
            dryRun: false,
            rows: 2,
            startedAt: generatedAt,
            finishedAt: generatedAt,
            detail: "materialized",
            blockers: [],
            toolNames: [],
            artifacts: [{
              artifactId: "artifact-flaky",
              kind: "snapshot_table",
              name: "Flaky table",
              fields: [{ name: "value", type: "string", origin: "source", linked: 0 }],
              rowCount: 2,
              truncated: false,
              generatedAt
            }]
          }],
          diagnostics: []
        },
        artifacts: [{
          runId: "vendor-run-flaky",
          artifactId: "artifact-flaky",
          rows: explodingRows()
        }]
      }),
      validate: () => ({ ok: true, operations: [], gaps: [] })
    };

    let serverError: unknown = null;
    const { createServer } = await import("node:http");
    const rawServer = createServer((request, response) => {
      void handleConnectorServiceHttpRequest(flaky, request, response).catch((error) => {
        serverError = error;
      });
    });
    await new Promise<void>((resolveListen) => rawServer.listen(0, "127.0.0.1", resolveListen));
    const address = rawServer.address();
    assert.ok(address && typeof address === "object");
    const baseUrl = `http://127.0.0.1:${address.port}`;
    try {
      const streamResponse = await fetch(`${baseUrl}/dispatch`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/x-foundry-connector-sync-ndjson"
        },
        body: JSON.stringify({
          connectorId: dassaultRuntime.manifest.id,
          sourceTypeId: dassaultRuntime.manifest.sourceTypeId,
          operation: "runSync",
          syncIds: ["sync-flaky"]
        })
      });
      assert.equal(streamResponse.status, 200);
      const text = await streamResponse.text();
      const lines = text.trim().split("\n").map((line) => JSON.parse(line) as { kind?: string; message?: string });
      assert.equal(lines[0]?.kind, "data_connection_connector_sync_stream_header");
      // A failed stream must NOT end with a completion marker: complete means
      // everything landed; the failure travels in-band and the response ends.
      const errorFrameIndex = lines.findIndex((line) => line.kind === "data_connection_connector_sync_stream_error");
      assert.ok(errorFrameIndex > 0, "the failure must travel as an in-band error frame");
      assert.equal(lines.at(-1)?.kind, "data_connection_connector_sync_stream_error");
      assert.equal(lines.some((line) => line.kind === "data_connection_connector_sync_stream_complete"), false);
      assert.match(String(lines[errorFrameIndex]?.message), /vanished mid-extraction/);
      assert.equal(serverError, null, "a mid-stream row failure must not escape as an unhandled rejection");

      const health = await fetch(`${baseUrl}/health`);
      assert.equal(health.status, 200);
    } finally {
      await new Promise<void>((resolveClose) => rawServer.close(() => resolveClose()));
    }
  });

  it("merges a deep health probe into /health and fails closed when the probe fails", async () => {
    let probeOk = false;
    started = await startConnectorServiceServer(
      createConnectorServiceRuntime(createDassaultConnectorServiceRuntime()),
      {
        healthProbe: async (): Promise<ConnectorServiceHealthProbeResult> => probeOk
          ? { ok: true, details: { ezdxfReady: true, dwgreadReady: false, artifactRootFreeBytes: 1024 } }
          : { ok: false, details: { error: "ezdxf import failed" } }
      }
    );

    const blocked = await fetch(`${started.url}/health`);
    assert.equal(blocked.status, 503);
    const blockedBody = await blocked.json() as { status?: string; gaps?: string[]; probe?: { ok?: boolean } };
    assert.equal(blockedBody.status, "blocked");
    assert.deepEqual(blockedBody.gaps, ["Connector runtime health probe failed."]);
    assert.equal(blockedBody.probe?.ok, false);

    probeOk = true;
    const ready = await fetch(`${started.url}/health`);
    assert.equal(ready.status, 200);
    const readyBody = await ready.json() as { status?: string; probe?: Record<string, unknown> };
    assert.equal(readyBody.status, "ready");
    assert.equal(readyBody.probe?.ezdxfReady, true);
    assert.equal(readyBody.probe?.dwgreadReady, false);
  });
});
