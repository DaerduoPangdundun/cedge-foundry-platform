import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionConnectorTestConnectionRequest,
  DataConnectionConnectorTestConnectionResponse,
  DataConnectionRegistryResponse,
  DataConnectionWebhook
} from "#shared/data-connection";
import type { DataConnectionConnectorAdapter } from "./adapter.js";
import { executeConnectorBackedDataConnectionOperation } from "./operation_executor.js";
import { createInMemoryPlatformRateLimitService } from "../../core/limits/platform_rate_limit.js";

describe("connector-backed data connection operation executor", () => {
  it("dispatches source test operations through the matching connector adapter", async () => {
    const calls: DataConnectionConnectorTestConnectionRequest[] = [];
    const adapter: DataConnectionConnectorAdapter = {
      manifest: connectorManifest("heavy.connector", "heavy-source"),
      catalog: () => emptyCatalog(),
      testConnection: (request): DataConnectionConnectorTestConnectionResponse => {
        calls.push(request);
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "testConnection",
          status: "ready",
          summary: "Heavy connector reached vendor runtime.",
          diagnostics: [{
            severity: "info",
            code: "vendor.runtime.ready",
            message: "License service reachable."
          }]
        };
      }
    };

    const operation = await executeConnectorBackedDataConnectionOperation(
      registry(),
      [adapter],
      {
        operationType: "test_source",
        targetId: "source-heavy",
        requestedBy: "operator",
        projectId: "project-one"
      },
      {
        now: () => "2026-06-01T00:00:00.000Z",
        randomId: () => "operation-heavy"
      }
    );

    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.connectorId, "heavy.connector");
    assert.equal(calls[0]?.sourceTypeId, "heavy-source");
    assert.equal(calls[0]?.sourceId, "source-heavy");
    assert.equal(calls[0]?.projectId, "project-one");
    assert.equal(operation?.operationId, "operation-heavy");
    assert.equal(operation?.status, "completed");
    assert.equal(operation?.detail, "Heavy connector reached vendor runtime.");
    assert.deepEqual(operation?.diagnostics, ["License service reachable."]);
    assert.equal(operation?.provenance.requestedBy, "operator");
  });

  it("returns null when no connector adapter can execute the requested operation", async () => {
    assert.equal(
      await executeConnectorBackedDataConnectionOperation(registry(), [], {
        operationType: "test_source",
        targetId: "source-heavy"
      }),
      null
    );
    assert.equal(
      await executeConnectorBackedDataConnectionOperation(registry(), [{
        manifest: connectorManifest("heavy.connector", "heavy-source"),
        catalog: () => emptyCatalog()
      }], {
        operationType: "test_source",
        targetId: "source-heavy"
      }),
      null
    );
  });

  it("does not test a saved configured source through the platform-level adapter", async () => {
    let adapterCalled = false;
    const scopedRegistry = registry();
    const baseSource = scopedRegistry.sources[0]!;
    scopedRegistry.sources = [{
      ...baseSource,
      id: "configured-postgres-source",
      kind: "heavy-source",
      health: {
        configured: false,
        summary: "Source configuration is saved; its connector runtime is not bound.",
        diagnostics: ["Connector runtime binding required."]
      },
      projectBindings: [{
        projectId: "project-one",
        resourceId: "configured-postgres-source",
        resourceType: "data_connection.source",
        origin: "configured_source"
      }]
    }];
    const adapter: DataConnectionConnectorAdapter = {
      manifest: connectorManifest("heavy.connector", "heavy-source"),
      catalog: () => emptyCatalog(),
      testConnection: (request): DataConnectionConnectorTestConnectionResponse => {
        adapterCalled = true;
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "testConnection",
          status: "ready",
          summary: "Platform adapter is ready.",
          diagnostics: []
        };
      }
    };

    const operation = await executeConnectorBackedDataConnectionOperation(
      scopedRegistry,
      [adapter],
      {
        operationType: "test_source",
        targetId: "configured-postgres-source",
        projectId: "project-one"
      },
      {
        now: () => "2026-06-01T00:00:00.000Z",
        randomId: () => "runtime-unbound-operation"
      }
    );

    assert.equal(adapterCalled, false);
    assert.equal(operation?.status, "blocked");
    assert.equal(operation?.detail, "Source configuration is saved, but its connector runtime is not bound.");
    assert.match(operation?.diagnostics[1] ?? "", /platform-level connector adapter was not used/i);
  });

  it("dispatches a saved configured source only through its instance adapter", async () => {
    const scopedRegistry = registry();
    const baseSource = scopedRegistry.sources[0]!;
    scopedRegistry.sources = [{
      ...baseSource,
      id: "configured-postgres-source",
      kind: "heavy-source",
      health: { configured: false, summary: "Runtime pending.", diagnostics: [] },
      projectBindings: [{ projectId: "project-one", origin: "configured_source" }]
    }];
    let instanceCalled = false;
    let platformCalled = false;
    const response = (request: DataConnectionConnectorTestConnectionRequest): DataConnectionConnectorTestConnectionResponse => ({
      ok: true,
      kind: "data_connection_connector_response",
      generatedAt: "2026-06-01T00:00:00.000Z",
      connectorId: request.connectorId,
      sourceTypeId: request.sourceTypeId,
      operation: "testConnection",
      status: "ready",
      summary: "Instance is ready.",
      diagnostics: []
    });
    const instanceAdapter: DataConnectionConnectorAdapter = {
      manifest: connectorManifest("instance.connector", "heavy-source"),
      sourceIds: ["configured-postgres-source"],
      catalog: () => emptyCatalog(),
      testConnection: (request) => {
        instanceCalled = true;
        return response(request);
      }
    };
    const platformAdapter: DataConnectionConnectorAdapter = {
      manifest: connectorManifest("platform.connector", "heavy-source"),
      catalog: () => emptyCatalog(),
      testConnection: (request) => {
        platformCalled = true;
        return response(request);
      }
    };

    const operation = await executeConnectorBackedDataConnectionOperation(scopedRegistry, [instanceAdapter, platformAdapter], {
      operationType: "test_source",
      targetId: "configured-postgres-source",
      projectId: "project-one"
    });

    assert.equal(instanceCalled, true);
    assert.equal(platformCalled, false);
    assert.equal(operation?.status, "completed");
  });

  it("passes abort signals into connector source test operations", async () => {
    const controller = new AbortController();
    let observedSignal: AbortSignal | undefined;
    const adapter: DataConnectionConnectorAdapter = {
      manifest: connectorManifest("heavy.connector", "heavy-source"),
      catalog: () => emptyCatalog(),
      testConnection: (request, options): DataConnectionConnectorTestConnectionResponse => {
        observedSignal = options?.signal;
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: request.connectorId,
          sourceTypeId: request.sourceTypeId,
          operation: "testConnection",
          status: "ready",
          summary: "ok",
          diagnostics: []
        };
      }
    };

    await executeConnectorBackedDataConnectionOperation(
      registry(),
      [adapter],
      {
        operationType: "test_source",
        targetId: "source-heavy"
      },
      {
        signal: controller.signal
      }
    );

    assert.equal(observedSignal, controller.signal);
  });

  it("blocks connector source test operations when connector call budget is exhausted", async () => {
    let called = false;
    const adapter: DataConnectionConnectorAdapter = {
      manifest: connectorManifest("heavy.connector", "heavy-source"),
      catalog: () => emptyCatalog(),
      testConnection: (): DataConnectionConnectorTestConnectionResponse => {
        called = true;
        return {
          ok: true,
          kind: "data_connection_connector_response",
          generatedAt: "2026-06-01T00:00:00.000Z",
          connectorId: "heavy.connector",
          sourceTypeId: "heavy-source",
          operation: "testConnection",
          status: "ready",
          summary: "should not run",
          diagnostics: []
        };
      }
    };

    const operation = await executeConnectorBackedDataConnectionOperation(
      registry(),
      [adapter],
      {
        operationType: "test_source",
        targetId: "source-heavy"
      },
      {
        budget: {
          maxConnectorCalls: 0
        },
        now: () => "2026-06-01T00:00:00.000Z",
        randomId: () => "budget-blocked-operation"
      }
    );

    assert.equal(called, false);
    assert.equal(operation?.status, "blocked");
    assert.equal(operation?.operationId, "budget-blocked-operation");
    assert.match(operation?.detail ?? "", /connector call budget exceeded: 1\/0/i);
    assert.deepEqual(operation?.diagnostics, ["Data Connection connector call budget exceeded: 1/0."]);
  });

  it("validates outbound webhook payloads as dry-runs and records rate-limit audit state", async () => {
    let fetchCalled = false;
    let rateLimitCalls = 0;
    const backingRateLimits = createInMemoryPlatformRateLimitService();
    const rateLimits = {
      consume: async (...args: Parameters<typeof backingRateLimits.consume>) => {
        rateLimitCalls += 1;
        return backingRateLimits.consume(...args);
      },
      reset: (key: string) => backingRateLimits.reset(key)
    };
    const request = {
      operationType: "test_webhook" as const,
      targetId: "webhook-heavy",
      payload: { workOrderId: "WO-1001" },
      projectId: "project-webhook-dry-run",
      organizationId: "org-a",
      spaceId: "space-a"
    };
    const operation = await executeConnectorBackedDataConnectionOperation(
      registry({ webhook: webhook({ rateLimit: { windowMs: 60_000, maxRequests: 1 } }) }),
      [],
      request,
      {
        now: () => "2026-06-01T00:00:00.000Z",
        randomId: () => "operation-webhook-dry-run",
        rateLimits,
        webhookFetch: async () => {
          fetchCalled = true;
          return new Response(null, { status: 202 });
        }
      }
    );
    const blocked = await executeConnectorBackedDataConnectionOperation(
      registry({ webhook: webhook({ rateLimit: { windowMs: 60_000, maxRequests: 1 } }) }),
      [],
      request,
      {
        now: () => "2026-06-01T00:00:00.000Z",
        randomId: () => "operation-webhook-rate-limited",
        rateLimits
      }
    );
    const isolatedTenant = await executeConnectorBackedDataConnectionOperation(
      registry({ webhook: webhook({ rateLimit: { windowMs: 60_000, maxRequests: 1 } }) }),
      [],
      {
        ...request,
        organizationId: "org-b",
        spaceId: "space-b"
      },
      {
        now: () => "2026-06-01T00:00:00.000Z",
        randomId: () => "operation-webhook-isolated-tenant",
        rateLimits
      }
    );

    assert.equal(fetchCalled, false);
    assert.equal(rateLimitCalls, 3);
    assert.equal(operation?.operationId, "operation-webhook-dry-run");
    assert.equal(operation?.status, "completed");
    assert.equal(operation?.targetKind, "webhook");
    assert.equal(operation?.webhookDispatch?.dryRun, true);
    assert.equal(operation?.webhookDispatch?.dispatchMode, "dry_run");
    assert.equal(operation?.webhookDispatch?.schemaValidated, true);
    assert.equal(operation?.webhookDispatch?.rateLimit?.remaining, 0);
    assert.match(operation?.detail ?? "", /no outbound HTTP request was sent/i);
    assert.equal(blocked?.status, "blocked");
    assert.match(blocked?.detail ?? "", /exceeded rate limit/i);
    assert.equal(isolatedTenant?.status, "completed");
  });

  it("rejects governed webhook rate limiting without an explicit tenant", async () => {
    await assert.rejects(
      executeConnectorBackedDataConnectionOperation(
        registry({ webhook: webhook({ rateLimit: { windowMs: 60_000, maxRequests: 1 } }) }),
        [],
        {
          operationType: "test_webhook",
          targetId: "webhook-heavy",
          payload: { workOrderId: "WO-tenantless" },
          projectId: "project-webhook"
        },
        { now: () => "2026-06-01T00:00:00.000Z" }
      ),
      /requires explicit organizationId and spaceId/
    );
  });

  it("blocks governed webhook execution when payload schema validation fails", async () => {
    const operation = await executeConnectorBackedDataConnectionOperation(
      registry({
        webhook: webhook({
          payloadSchema: {
            contentType: "application/json",
            requiredFields: ["workOrderId"],
            maxPayloadBytes: 128
          }
        })
      }),
      [],
      {
        operationType: "test_webhook",
        targetId: "webhook-heavy",
        payload: { status: "ready" },
        projectId: "project-webhook-schema"
      },
      {
        now: () => "2026-06-01T00:00:00.000Z",
        randomId: () => "operation-webhook-schema"
      }
    );

    assert.equal(operation?.status, "blocked");
    assert.equal(operation?.webhookDispatch?.schemaValidated, false);
    assert.match(operation?.detail ?? "", /missing required field: workOrderId/i);
  });

  it("dispatches live webhooks only when the execution policy and request both allow it", async () => {
    const calls: Array<{ input: Parameters<typeof fetch>[0]; init?: RequestInit }> = [];
    const operation = await executeConnectorBackedDataConnectionOperation(
      registry({
        webhook: webhook({
          dispatchMode: "live",
          rateLimit: { windowMs: 60_000, maxRequests: 2 }
        })
      }),
      [],
      {
        operationType: "test_webhook",
        targetId: "webhook-heavy",
        payload: { workOrderId: "WO-2001" },
        dryRun: false,
        idempotencyKey: "idempotency-2001",
        projectId: "project-webhook-live",
        organizationId: "org-live",
        spaceId: "space-live"
      },
      {
        now: () => "2026-06-01T00:00:00.000Z",
        randomId: () => "operation-webhook-live",
        webhookFetch: async (input, init) => {
          calls.push({ input, init });
          return new Response(null, { status: 202 });
        },
        webhookResolve: async () => [{ address: "93.184.216.34", family: 4 }]
      }
    );

    assert.equal(calls.length, 1);
    assert.equal(String(calls[0]?.input), "https://example.test/hooks/writeback");
    assert.equal(calls[0]?.init?.method, "POST");
    assert.equal(new Headers(calls[0]?.init?.headers).get("idempotency-key"), "idempotency-2001");
    assert.equal(operation?.status, "completed");
    assert.equal(operation?.webhookDispatch?.dryRun, false);
    assert.equal(operation?.webhookDispatch?.dispatchMode, "live");
    assert.equal(operation?.webhookDispatch?.statusCode, 202);
  });

  it("cancels and blocks live webhook responses that exceed the bounded byte budget", async () => {
    let cancelled = false;
    const oversizedResponse = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(1_048_576));
        controller.enqueue(new Uint8Array([1]));
      },
      cancel() {
        cancelled = true;
      }
    });
    const operation = await executeConnectorBackedDataConnectionOperation(
      registry({ webhook: webhook({ dispatchMode: "live" }) }),
      [],
      {
        operationType: "test_webhook",
        targetId: "webhook-heavy",
        payload: { workOrderId: "WO-oversized-response" },
        dryRun: false,
        projectId: "project-webhook-bounded-response",
        organizationId: "org-webhook-bounded-response",
        spaceId: "space-webhook-bounded-response"
      },
      {
        webhookFetch: async () => new Response(oversizedResponse, { status: 200 }),
        webhookResolve: async () => [{ address: "93.184.216.34", family: 4 }]
      }
    );

    assert.equal(cancelled, true);
    assert.equal(operation?.status, "blocked");
    assert.match(operation?.detail ?? "", /Webhook response exceeded 1048576 bytes/);
    assert.equal(operation?.webhookDispatch?.responseBody, undefined);
  });

  it("restricts Function source HTTP calls to an eligible imported HTTPS origin", async () => {
    const sourceRegistry = registry();
    Object.assign(sourceRegistry.sources[0]!, {
      authMode: "none",
      endpoint: "https://api.example.test",
      capabilities: ["use_in_code"],
      codeImport: {
        apiName: "heavyApi",
        allowImport: true,
        enableExports: true,
        certificateChainConfigured: true
      }
    });
    const calls: Array<{ input: Parameters<typeof fetch>[0]; init?: RequestInit }> = [];
    const operation = await executeConnectorBackedDataConnectionOperation(
      sourceRegistry,
      [],
      {
        operationType: "function_source_request",
        targetId: "source-heavy",
        payload: {
          method: "GET",
          url: "https://api.example.test/v1/status",
          headers: {
            accept: "application/json",
            authorization: "must-not-leave-worker"
          }
        },
        organizationId: "org-functions",
        spaceId: "space-functions"
      },
      {
        webhookFetch: async (input, init) => {
          calls.push({ input, init });
          return new Response(JSON.stringify({ ready: true }), {
            status: 200,
            headers: { "content-type": "application/json" }
          });
        },
        webhookResolve: async () => [{ address: "93.184.216.34", family: 4 }]
      }
    );
    assert.equal(calls.length, 1);
    assert.equal(String(calls[0]?.input), "https://api.example.test/v1/status");
    const headers = new Headers(calls[0]?.init?.headers);
    assert.equal(headers.get("accept"), "application/json");
    assert.equal(headers.get("authorization"), null);
    assert.equal(operation?.status, "completed");
    assert.equal(operation?.sourceRequest?.statusCode, 200);
    assert.deepEqual(operation?.sourceRequest?.responseBody, { ready: true });

    const crossOrigin = await executeConnectorBackedDataConnectionOperation(
      sourceRegistry,
      [],
      {
        operationType: "function_source_request",
        targetId: "source-heavy",
        payload: { url: "https://other.example.test/steal" },
        organizationId: "org-functions",
        spaceId: "space-functions"
      }
    );
    assert.equal(crossOrigin?.status, "blocked");
    assert.match(crossOrigin?.detail ?? "", /imported source HTTPS origin/);
  });

  it("cancels and blocks Function source responses that exceed the bounded byte budget", async () => {
    const sourceRegistry = registry();
    Object.assign(sourceRegistry.sources[0]!, {
      authMode: "none",
      endpoint: "https://api.example.test",
      capabilities: ["use_in_code"],
      codeImport: {
        apiName: "heavyApi",
        allowImport: true,
        enableExports: true,
        certificateChainConfigured: true
      }
    });
    let cancelled = false;
    const oversizedResponse = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(1_048_576));
        controller.enqueue(new Uint8Array([1]));
      },
      cancel() {
        cancelled = true;
      }
    });
    const operation = await executeConnectorBackedDataConnectionOperation(
      sourceRegistry,
      [],
      {
        operationType: "function_source_request",
        targetId: "source-heavy",
        payload: { url: "https://api.example.test/v1/oversized" },
        organizationId: "org-functions",
        spaceId: "space-functions"
      },
      {
        webhookFetch: async () => new Response(oversizedResponse, { status: 200 }),
        webhookResolve: async () => [{ address: "93.184.216.34", family: 4 }]
      }
    );

    assert.equal(cancelled, true);
    assert.equal(operation?.status, "blocked");
    assert.match(operation?.detail ?? "", /Function source response exceeded 1048576 bytes/);
    assert.equal(operation?.sourceRequest, undefined);
  });

  it("blocks live webhook SSRF targets before invoking the transport", async () => {
    let transportCalled = false;
    const operation = await executeConnectorBackedDataConnectionOperation(
      registry({ webhook: webhook({ dispatchMode: "live", url: "http://127.0.0.1/internal" }) }),
      [],
      {
        operationType: "test_webhook",
        targetId: "webhook-heavy",
        payload: { workOrderId: "WO-SSRF" },
        dryRun: false,
        projectId: "project-webhook-ssrf"
      },
      {
        webhookFetch: async () => {
          transportCalled = true;
          return new Response(null, { status: 200 });
        }
      }
    );

    assert.equal(transportCalled, false);
    assert.equal(operation?.status, "blocked");
    assert.match(operation?.detail ?? "", /non-public address|require HTTPS/iu);
  });
});

function connectorManifest(connectorId: string, sourceTypeId: string): DataConnectionConnectorAdapter["manifest"] {
  return {
    id: connectorId,
    sourceTypeId,
    name: "Heavy connector",
    vendor: "Heavy Vendor",
    family: "PLM",
    protocol: "vendor-sdk",
    version: "0.1.0",
    status: "beta",
    capabilities: ["test_connection"],
    operations: ["testConnection"],
    auth: {
      mode: "local_runtime",
      secretRefRequired: true,
      fields: []
    },
    runtime: {
      placement: "connector_service",
      adapterId: connectorId,
      serviceName: "heavy-connector-runtime"
    },
    tags: ["heavy"],
    governance: {
      dataClassification: ["engineering"],
      networkPolicy: "Vendor runtime network.",
      writebackPolicy: "Read-only.",
      auditEvents: ["connector.testConnection"]
    }
  };
}

function registry(options: { webhook?: DataConnectionWebhook } = {}): DataConnectionRegistryResponse {
  const configuredWebhook = options.webhook;
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-01T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 1,
      syncs: 0,
      agents: 0,
      webhooks: configuredWebhook ? 1 : 0,
      ready: configuredWebhook?.status === "ready" ? 2 : 1,
      partial: configuredWebhook?.status === "partial" ? 1 : 0,
      blocked: 0,
      planned: configuredWebhook?.status === "planned" ? 1 : 0
    },
    sources: [{
      id: "source-heavy",
      name: "Heavy source",
      kind: "heavy-source",
      status: "ready",
      runtime: "external_http",
      system: "Heavy Vendor",
      description: "Heavy source",
      owner: "connector-team",
      authMode: "local_runtime",
      ontologyDataSources: [],
      capabilities: [],
      syncIds: [],
      agentIds: [],
      webhookIds: configuredWebhook ? [configuredWebhook.id] : [],
      health: {
        configured: true,
        summary: "Configured",
        diagnostics: []
      }
    }],
    sourceInstances: [],
    syncs: [],
    agents: [],
    webhooks: configuredWebhook ? [configuredWebhook] : [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      credentialStorage: "test",
      writebackPolicy: "read-only",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}

function webhook(options: {
  dispatchMode?: "dry_run" | "live";
  payloadSchema?: NonNullable<DataConnectionWebhook["execution"]>["payloadSchema"];
  rateLimit?: NonNullable<DataConnectionWebhook["execution"]>["rateLimit"];
  url?: string;
} = {}): DataConnectionWebhook {
  return {
    id: "webhook-heavy",
    sourceId: "source-heavy",
    name: "Heavy webhook",
    direction: "outbound",
    status: options.dispatchMode === "live" ? "ready" : "partial",
    endpointPolicy: "POST JSON payloads to allowlisted endpoint only.",
    execution: {
      dispatchMode: options.dispatchMode ?? "dry_run",
      method: "POST",
      url: options.url ?? "https://example.test/hooks/writeback",
      timeoutMs: 5_000,
      payloadSchema: options.payloadSchema ?? {
        contentType: "application/json",
        maxPayloadBytes: 256
      },
      rateLimit: options.rateLimit,
      auth: { mode: "none" }
    },
    actionTypes: [],
    guardrails: ["source access required", "payload schema validation required"],
    description: "Heavy webhook"
  };
}

function emptyCatalog(): ReturnType<DataConnectionConnectorAdapter["catalog"]> {
  return {
    sourceTypes: [],
    sources: [],
    syncs: [],
    agents: [],
    webhooks: [],
    governance: {
      credentialStorage: "test",
      writebackPolicy: "read-only",
      audit: []
    }
  };
}
