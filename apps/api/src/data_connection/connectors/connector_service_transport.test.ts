import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type {
  DataConnectionConnectorManifest,
  DataConnectionConnectorRequest,
  DataConnectionConnectorResponse
} from "#shared/data-connection";
import {
  connectorDispatchUrl,
  connectorServiceUrl,
  createConnectorServiceHttpClient,
  createConnectorServiceHttpDispatch
} from "./connector_service_transport.js";
import { createLocalPlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import { createDataConnectionConnectorArtifactStore } from "./connector_artifact_store.js";

describe("connector service HTTP transport", () => {
  it("posts shared connector requests to the service dispatch endpoint", async () => {
    const calls: Array<{ url: string; body: DataConnectionConnectorRequest }> = [];
    const dispatch = createConnectorServiceHttpDispatch({
      endpoint: "https://connector-service.local/",
      fetchImpl: async (url, init) => {
        calls.push({
          url: String(url),
          body: JSON.parse(String(init?.body)) as DataConnectionConnectorRequest
        });
        return new Response(JSON.stringify(connectorResponse(calls[0].body)), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
    });

    const response = await dispatch({
      operation: "testConnection",
      connectorId: "dassault.3dexperience",
      sourceTypeId: "dassault-3dexperience"
    });

    assert.equal(calls[0]?.url, "https://connector-service.local/dispatch");
    assert.equal(calls[0]?.body.operation, "testConnection");
    assert.equal(response.operation, "testConnection");
    assert.equal(response.diagnostics[0]?.code, "connector.service.test");
  });

  it("returns a typed connector response when the service call fails", async () => {
    const dispatch = createConnectorServiceHttpDispatch({
      endpoint: "https://connector-service.local",
      fetchImpl: async () => {
        throw new Error("connection refused");
      }
    });

    const response = await dispatch({
      operation: "discoverSources",
      connectorId: "dassault.3dexperience",
      sourceTypeId: "dassault-3dexperience"
    });

    assert.equal(response.ok, false);
    assert.equal(response.operation, "discoverSources");
    assert.equal(response.diagnostics[0]?.code, "connector.service.request_failed");
  });

  it("gives up when a JSON response body stalls after the headers arrive", async () => {
    const encoder = new TextEncoder();
    const stalled = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('{"ok":tr'));
        // Never closes: the body stalls after headers, which must not hang forever.
      }
    });
    const dispatch = createConnectorServiceHttpDispatch({
      endpoint: "http://127.0.0.1:1",
      fetchImpl: (async () => new Response(stalled, {
        status: 200,
        headers: { "content-type": "application/json" }
      })) as unknown as typeof fetch,
      timeoutMs: 1_000
    });

    const startedAt = Date.now();
    const response = await dispatch({
      operation: "testConnection",
      connectorId: "dassault.3dexperience",
      sourceTypeId: "dassault-3dexperience"
    });
    const elapsedMs = Date.now() - startedAt;

    assert.equal(response.ok, false);
    assert.match(JSON.stringify(response.diagnostics), /made no progress|request_failed/u);
    assert.ok(elapsedMs < 10_000, `stalled body must fail fast (wall=${elapsedMs}ms)`);
  });

  it("retries a transient socket failure once for read-only operations", async () => {
    let calls = 0;
    const resetError = Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("socket reset"), { code: "ECONNRESET" })
    });
    const dispatch = createConnectorServiceHttpDispatch({
      endpoint: "https://connector-service.local",
      fetchImpl: async () => {
        calls += 1;
        if (calls === 1) throw resetError;
        return new Response(JSON.stringify(connectorResponse({
          operation: "testConnection",
          connectorId: "dassault.3dexperience",
          sourceTypeId: "dassault-3dexperience"
        })), { status: 200, headers: { "content-type": "application/json" } });
      }
    });

    const response = await dispatch({
      operation: "testConnection",
      connectorId: "dassault.3dexperience",
      sourceTypeId: "dassault-3dexperience"
    });

    assert.equal(calls, 2, "a transient network error must be retried exactly once");
    assert.equal(response.ok, true);
  });

  it("never retries runSync transport failures", async () => {
    let calls = 0;
    const resetError = Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("socket reset"), { code: "ECONNRESET" })
    });
    const dispatch = createConnectorServiceHttpDispatch({
      endpoint: "https://connector-service.local",
      fetchImpl: async () => {
        calls += 1;
        throw resetError;
      }
    });

    const response = await dispatch({
      operation: "runSync",
      connectorId: "dassault.3dexperience",
      sourceTypeId: "dassault-3dexperience",
      syncIds: ["sync-one"]
    } as Parameters<typeof dispatch>[0]);

    assert.equal(calls, 1, "runSync must not be retried");
    assert.equal(response.ok, false);
  });

  it("times out connector service requests and refuses redirects", async () => {
    const request: DataConnectionConnectorRequest = {
      operation: "testConnection",
      connectorId: "dassault.3dexperience",
      sourceTypeId: "dassault-3dexperience"
    };
    const timedOut = createConnectorServiceHttpDispatch({
      endpoint: "https://connector-service.local",
      timeoutMs: 5,
      fetchImpl: async (_url, init) => await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      })
    });
    const timeoutResponse = await timedOut(request);
    assert.equal(timeoutResponse.ok, false);
    assert.match(timeoutResponse.diagnostics[0]?.message ?? "", /timed out after 5ms/);

    const bounded = createConnectorServiceHttpDispatch({
      endpoint: "https://connector-service.local",
      timeoutMs: 20,
      maxTimeoutMs: 5,
      fetchImpl: async (_url, init) => await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      })
    });
    const boundedResponse = await bounded(request);
    assert.equal(boundedResponse.ok, false);
    assert.match(boundedResponse.diagnostics[0]?.message ?? "", /timed out after 5ms/);

    const redirected = createConnectorServiceHttpDispatch({
      endpoint: "https://connector-service.local",
      fetchImpl: async () => new Response(null, {
        status: 302,
        headers: { location: "http://attacker.example/dispatch" }
      })
    });
    const redirectResponse = await redirected(request);
    assert.equal(redirectResponse.ok, false);
    assert.match(redirectResponse.diagnostics[0]?.message ?? "", /redirects are not allowed/);
  });

  it("reads connector service health and manifest endpoints", async () => {
    const client = createConnectorServiceHttpClient({
      endpoint: "https://connector-service.local/",
      fetchImpl: async (url) => {
        if (String(url).endsWith("/health")) {
          return new Response(JSON.stringify({
            ok: true,
            kind: "connector_service_health",
            generatedAt: "2026-06-01T00:00:00.000Z",
            connectorId: "dassault.3dexperience",
            sourceTypeId: "dassault-3dexperience",
            status: "ready",
            operations: ["testConnection", "discoverSources"],
            gaps: []
          }), {
            status: 200,
            headers: { "content-type": "application/json" }
          });
        }
        return new Response(JSON.stringify({
          ok: true,
          kind: "connector_service_manifest",
          generatedAt: "2026-06-01T00:00:00.000Z",
          manifest: connectorManifest()
        }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
    });

    const health = await client.health();
    const manifest = await client.manifest();

    assert.equal(health?.kind, "connector_service_health");
    assert.deepEqual(health?.operations, ["testConnection", "discoverSources"]);
    assert.equal(manifest?.manifest.id, "dassault.3dexperience");
  });

  it("blocks dispatch when the service manifest does not match the expected connector", async () => {
    const calls: string[] = [];
    const dispatch = createConnectorServiceHttpDispatch({
      endpoint: "https://connector-service.local",
      expectedManifest: {
        id: "dassault.3dexperience",
        sourceTypeId: "dassault-3dexperience"
      },
      fetchImpl: async (url) => {
        calls.push(String(url));
        return new Response(JSON.stringify({
          ok: true,
          kind: "connector_service_manifest",
          generatedAt: "2026-06-01T00:00:00.000Z",
          manifest: {
            ...connectorManifest(),
            id: "other.connector",
            sourceTypeId: "other-source"
          }
        }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
    });

    const response = await dispatch({
      operation: "testConnection",
      connectorId: "dassault.3dexperience",
      sourceTypeId: "dassault-3dexperience"
    });

    assert.deepEqual(calls, ["https://connector-service.local/manifest"]);
    assert.equal(response.ok, false);
    assert.equal(response.operation, "testConnection");
    assert.equal(response.diagnostics[0]?.code, "connector.service.manifest_mismatch");
  });

  it("serves dispatches from the cached manifest until the cache TTL expires", async () => {
    let manifestCalls = 0;
    const dispatch = createConnectorServiceHttpDispatch({
      endpoint: "https://connector-service.local",
      expectedManifest: {
        id: "dassault.3dexperience",
        sourceTypeId: "dassault-3dexperience"
      },
      fetchImpl: async (url) => {
        if (String(url).endsWith("/manifest")) {
          manifestCalls += 1;
          return new Response(JSON.stringify({
            ok: true,
            kind: "connector_service_manifest",
            generatedAt: "2026-06-01T00:00:00.000Z",
            manifest: connectorManifest()
          }), { status: 200, headers: { "content-type": "application/json" } });
        }
        return new Response(JSON.stringify(connectorResponse({
          operation: "testConnection",
          connectorId: "dassault.3dexperience",
          sourceTypeId: "dassault-3dexperience"
        })), { status: 200, headers: { "content-type": "application/json" } });
      }
    });
    const probe = { operation: "testConnection" as const, connectorId: "dassault.3dexperience", sourceTypeId: "dassault-3dexperience" };

    await dispatch(probe);
    await dispatch(probe);

    assert.equal(manifestCalls, 1);
  });

  it("refetches the manifest on every dispatch when the cache TTL is zero", async () => {
    let manifestCalls = 0;
    const dispatch = createConnectorServiceHttpDispatch({
      endpoint: "https://connector-service.local",
      manifestCacheTtlMs: 0,
      expectedManifest: {
        id: "dassault.3dexperience",
        sourceTypeId: "dassault-3dexperience"
      },
      fetchImpl: async (url) => {
        if (String(url).endsWith("/manifest")) {
          manifestCalls += 1;
          return new Response(JSON.stringify({
            ok: true,
            kind: "connector_service_manifest",
            generatedAt: "2026-06-01T00:00:00.000Z",
            manifest: connectorManifest()
          }), { status: 200, headers: { "content-type": "application/json" } });
        }
        return new Response(JSON.stringify(connectorResponse({
          operation: "testConnection",
          connectorId: "dassault.3dexperience",
          sourceTypeId: "dassault-3dexperience"
        })), { status: 200, headers: { "content-type": "application/json" } });
      }
    });
    const probe = { operation: "testConnection" as const, connectorId: "dassault.3dexperience", sourceTypeId: "dassault-3dexperience" };

    await dispatch(probe);
    await dispatch(probe);

    assert.equal(manifestCalls, 2);
  });

  it("surfaces the last manifest failure reason in the mismatch diagnostic", async () => {
    const dispatch = createConnectorServiceHttpDispatch({
      endpoint: "https://connector-service.local",
      expectedManifest: {
        id: "dassault.3dexperience",
        sourceTypeId: "dassault-3dexperience"
      },
      fetchImpl: async (url) => {
        if (String(url).endsWith("/manifest")) {
          return new Response("service restarting", { status: 503 });
        }
        return new Response(JSON.stringify(connectorResponse({
          operation: "testConnection",
          connectorId: "dassault.3dexperience",
          sourceTypeId: "dassault-3dexperience"
        })), { status: 200, headers: { "content-type": "application/json" } });
      }
    });

    const response = await dispatch({
      operation: "testConnection",
      connectorId: "dassault.3dexperience",
      sourceTypeId: "dassault-3dexperience"
    });

    assert.equal(response.ok, false);
    assert.match(
      String(response.diagnostics[0]?.message),
      /could not be read before dispatch\. Last failure: manifest returned HTTP 503\./u
    );
  });

  it("retries manifest discovery after a transient connector service failure", async () => {
    let manifestCalls = 0;
    const dispatch = createConnectorServiceHttpDispatch({
      endpoint: "https://connector-service.local",
      expectedManifest: {
        id: "dassault.3dexperience",
        sourceTypeId: "dassault-3dexperience"
      },
      fetchImpl: async (url, init) => {
        if (String(url).endsWith("/manifest")) {
          manifestCalls += 1;
          if (manifestCalls === 1) return new Response("unavailable", { status: 503 });
          return new Response(JSON.stringify({
            ok: true,
            kind: "connector_service_manifest",
            generatedAt: "2026-06-01T00:00:00.000Z",
            manifest: connectorManifest()
          }), { status: 200, headers: { "content-type": "application/json" } });
        }
        const body = JSON.parse(String(init?.body)) as DataConnectionConnectorRequest;
        return new Response(JSON.stringify(connectorResponse(body)), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
    });
    const request: DataConnectionConnectorRequest = {
      operation: "testConnection",
      connectorId: "dassault.3dexperience",
      sourceTypeId: "dassault-3dexperience"
    };

    assert.equal((await dispatch(request)).ok, false);
    assert.equal((await dispatch(request)).ok, true);
    assert.equal(manifestCalls, 2);
  });

  it("rejects connector service responses beyond the configured byte limit", async () => {
    const dispatch = createConnectorServiceHttpDispatch({
      endpoint: "https://connector-service.local",
      maxResponseBytes: 32,
      fetchImpl: async () => new Response("{}", {
        status: 200,
        headers: {
          "content-type": "application/json",
          "content-length": "33"
        }
      })
    });

    const response = await dispatch({
      operation: "testConnection",
      connectorId: "dassault.3dexperience",
      sourceTypeId: "dassault-3dexperience"
    });

    assert.equal(response.ok, false);
    assert.equal(response.diagnostics[0]?.code, "connector.service.request_failed");
    assert.match(response.diagnostics[0]?.message ?? "", /exceeded 32 bytes/);
  });

  it("passes abort signals into manifest and dispatch service fetches", async () => {
    const controller = new AbortController();
    const observedRequests: Array<{ signal: AbortSignal | null | undefined; redirect: RequestRedirect | undefined }> = [];
    const dispatch = createConnectorServiceHttpDispatch({
      endpoint: "https://connector-service.local",
      expectedManifest: {
        id: "dassault.3dexperience",
        sourceTypeId: "dassault-3dexperience"
      },
      fetchImpl: async (url, init) => {
        observedRequests.push({ signal: init?.signal, redirect: init?.redirect });
        if (String(url).endsWith("/manifest")) {
          return new Response(JSON.stringify({
            ok: true,
            kind: "connector_service_manifest",
            generatedAt: "2026-06-01T00:00:00.000Z",
            manifest: connectorManifest()
          }), {
            status: 200,
            headers: { "content-type": "application/json" }
          });
        }
        const body = JSON.parse(String(init?.body)) as DataConnectionConnectorRequest;
        return new Response(JSON.stringify(connectorResponse(body)), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
    });

    const response = await dispatch({
      operation: "testConnection",
      connectorId: "dassault.3dexperience",
      sourceTypeId: "dassault-3dexperience"
    }, {
      signal: controller.signal
    });

    assert.equal(response.ok, true);
    assert.equal(observedRequests.length, 2);
    assert.equal(observedRequests.every((request) => request.signal instanceof AbortSignal), true);
    assert.equal(observedRequests.every((request) => request.redirect === "manual"), true);
  });

  it("normalizes dispatch URLs without double-appending the path", () => {
    assert.equal(connectorDispatchUrl("https://service/"), "https://service/dispatch");
    assert.equal(connectorDispatchUrl("https://service/dispatch"), "https://service/dispatch");
    assert.equal(connectorServiceUrl("https://service/", "/health"), "https://service/health");
    assert.equal(connectorServiceUrl("https://service/manifest", "/manifest"), "https://service/manifest");
  });

  it("requires HTTPS for non-loopback connector service endpoints", () => {
    assert.throws(
      () => connectorDispatchUrl("http://connector-service.example"),
      /must use HTTPS except on loopback/
    );
    assert.equal(connectorDispatchUrl("http://127.0.0.1:8899"), "http://127.0.0.1:8899/dispatch");
    assert.equal(connectorDispatchUrl("http://localhost:8899"), "http://localhost:8899/dispatch");
    assert.equal(connectorDispatchUrl("http://[::1]:8899"), "http://[::1]:8899/dispatch");
  });

  it("streams runSync through the governed artifact store instead of buffering JSON rows", async () => {
    const root = await mkdtemp(join(tmpdir(), "connector-service-transport-stream-"));
    try {
      const artifactStore = createDataConnectionConnectorArtifactStore(
        createLocalPlatformBlobStore(root, { namespace: "transport-stream" })
      );
      let accept = "";
      const dispatch = createConnectorServiceHttpDispatch({
        endpoint: "https://connector-service.local",
        expectedManifest: { id: "stream.connector", sourceTypeId: "stream-source" },
        fetchImpl: async (url, init) => {
          if (String(url).endsWith("/manifest")) {
            return new Response(JSON.stringify({
              ok: true,
              kind: "connector_service_manifest",
              generatedAt: "2026-08-20T00:00:00.000Z",
              manifest: {
                ...connectorManifest(),
                id: "stream.connector",
                sourceTypeId: "stream-source",
                operations: ["runSync"],
                runtime: {
                  ...connectorManifest().runtime,
                  artifactTransport: "platform_blob_ndjson_v1"
                }
              }
            }), { status: 200, headers: { "content-type": "application/json" } });
          }
          accept = new Headers(init?.headers).get("accept") ?? "";
          return new Response(syncProtocolBody(), {
            status: 200,
            headers: { "content-type": "application/x-foundry-connector-sync-ndjson" }
          });
        }
      });
      const response = await dispatch({
        operation: "runSync",
        connectorId: "stream.connector",
        sourceTypeId: "stream-source",
        syncIds: ["sync-one"]
      }, { artifactStore });
      assert.equal(accept, "application/x-foundry-connector-sync-ndjson");
      assert.equal(response.operation, "runSync");
      if (response.operation !== "runSync") return;
      assert.equal(response.runs[0]?.rows, 2);
      assert.equal(response.runs[0]?.artifacts?.[0]?.rows, undefined);
      assert.equal(response.runs[0]?.artifacts?.[0]?.rowDataReference?.rowCount, 2);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

function syncProtocolBody(): string {
  const response = {
    ok: true,
    kind: "data_connection_connector_response",
    generatedAt: "2026-08-20T00:00:00.000Z",
    connectorId: "stream.connector",
    sourceTypeId: "stream-source",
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
      detail: "streamed",
      blockers: [],
      toolNames: [],
      artifacts: [{
        artifactId: "artifact-one",
        kind: "snapshot_table",
        name: "One",
        generatedAt: "2026-08-20T00:00:01.000Z"
      }]
    }]
  };
  return [
    { kind: "data_connection_connector_sync_stream_header", version: 2, response },
    { kind: "data_connection_connector_sync_stream_artifact_start", runId: "run-one", artifactId: "artifact-one" },
    { kind: "data_connection_connector_sync_stream_row", value: { row: ["one"], rowKey: "one" } },
    { kind: "data_connection_connector_sync_stream_row", value: { row: ["two"], rowKey: "two" } },
    { kind: "data_connection_connector_sync_stream_artifact_end", runId: "run-one", artifactId: "artifact-one" },
    { kind: "data_connection_connector_sync_stream_complete" }
  ].map((line) => JSON.stringify(line)).join("\n") + "\n";
}

function connectorResponse(request: DataConnectionConnectorRequest): DataConnectionConnectorResponse {
  return {
    ok: true,
    kind: "data_connection_connector_response",
    generatedAt: "2026-06-01T00:00:00.000Z",
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "testConnection",
    status: "ready",
    summary: "ok",
    diagnostics: [{
      severity: "info",
      code: "connector.service.test",
      message: "ok"
    }]
  };
}

function connectorManifest(): DataConnectionConnectorManifest {
  return {
    id: "dassault.3dexperience",
    sourceTypeId: "dassault-3dexperience",
    name: "Dassault 3DEXPERIENCE",
    vendor: "Dassault Systemes",
    family: "PLM and manufacturing",
    protocol: "REST/native",
    version: "0.1.0",
    status: "planned",
    capabilities: ["test_connection", "discover_sources"],
    operations: ["testConnection", "discoverSources"],
    auth: {
      mode: "platform_secret",
      secretRefRequired: true,
      fields: []
    },
    runtime: {
      placement: "connector_service",
      adapterId: "dassault.3dexperience",
      serviceName: "dassault-connector-service",
      notes: []
    },
    tags: [],
    governance: {
      dataClassification: ["engineering"],
      networkPolicy: "test",
      writebackPolicy: "read-only",
      auditEvents: []
    }
  };
}
