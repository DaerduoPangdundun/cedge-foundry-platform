import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionProjectStreamCreateRequest,
  DataConnectionStreamAppendRequest,
  DataConnectionStreamKernel
} from "../data_connection/streaming/stream_kernel.js";
import {
  EDGE_TELEMETRY_MAX_REQUEST_BYTES,
  edgeTelemetryStreamSchema
} from "../data_connection/streaming/edge_gateway_ingest.js";
import type { DataConnectionStreamWorkerRegistry } from "../data_connection/streaming/stream_worker_registry.js";
import {
  authService,
  dataConnectionService,
  projectService,
  registryResponse,
  withDataConnectionApi
} from "./data_connection.test_support.js";

describe("Data Connection Streaming routes", () => {
  it("creates a governed project Stream with verified tenant and actor scope", async () => {
    const requests: unknown[] = [];
    const streamKernel = {
      createProjectStream: async (request: DataConnectionProjectStreamCreateRequest) => {
        requests.push(request);
        return {
          definition: {
            ...request,
            streamId: "stream-one",
            resourceId: "resource-one",
            status: "configured",
            schemaDigest: "schema-one",
            createdAt: "2026-07-28T06:00:00.000Z",
            updatedAt: "2026-07-28T06:00:00.000Z"
          },
          resource: { resourceId: "resource-one" }
        };
      },
      setStatus: async () => {
        throw new Error("not used");
      },
      append: async () => {
        throw new Error("not used");
      },
      listProjectStreams: async () => [],
      read: async () => ({ records: [] })
    } as unknown as DataConnectionStreamKernel;

    await withDataConnectionApi(async ({ request }) => {
      const response = await request("/api/data-connection/streams?projectId=project-one", {
        method: "POST",
        body: {
          sourceId: "source-redis-local",
          syncId: "orders-sync",
          sourceBinding: {
            kind: "redis_stream",
            streamKey: "orders",
            consumerGroup: "foundry-orders"
          },
          name: "Orders",
          partitionCount: 1,
          compression: "none",
          schemaMode: "explicit",
          schema: [{ name: "orderId", type: "string", nullable: false }],
          hotRetentionSeconds: 60
        }
      });
      assert.equal(response.status, 201);
      assert.equal((response.body.definition as Record<string, unknown>).streamId, "stream-one");
    }, {
      dataConnection: redisDataConnectionService(),
      auth: authService("member-one"),
      projects: projectService("member", "member-one"),
      streamKernel
    });

    assert.deepEqual(requests[0], {
      sourceId: "source-redis-local",
      syncId: "orders-sync",
      sourceBinding: {
        kind: "redis_stream",
        streamKey: "orders",
        consumerGroup: "foundry-orders"
      },
      name: "Orders",
      partitionCount: 1,
      compression: "none",
      schemaMode: "explicit",
      schema: [{ name: "orderId", type: "string", nullable: false }],
      hotRetentionSeconds: 60,
      organizationId: "platform",
      spaceId: "platform-default",
      projectId: "project-one",
      actor: "member-one"
    });
  });

  it("fails closed when a Stream is bound to an unavailable or non-Redis source", async () => {
    const streamKernel = {
      createProjectStream: async () => {
        throw new Error("must not create");
      }
    } as unknown as DataConnectionStreamKernel;
    await withDataConnectionApi(async ({ request }) => {
      const missing = await request("/api/data-connection/streams?projectId=project-one", {
        method: "POST",
        body: streamCreateBody({ sourceId: "missing-source" })
      });
      const nonStreaming = await request("/api/data-connection/streams?projectId=project-one", {
        method: "POST",
        body: streamCreateBody({ sourceId: "source-codebeamer-rest" })
      });
      assert.equal(missing.status, 404);
      assert.equal(nonStreaming.status, 409);
    }, {
      dataConnection: redisDataConnectionService(),
      auth: authService("member-one"),
      projects: projectService("member", "member-one"),
      streamKernel
    });
  });

  it("creates and ingests a tenant-scoped HTTPS edge gateway Stream", async () => {
    const creates: DataConnectionProjectStreamCreateRequest[] = [];
    const appends: DataConnectionStreamAppendRequest[] = [];
    const definition = {
      streamId: "stream-water-quality",
      projectId: "project-one",
      resourceId: "resource-water-quality",
      sourceId: "source-edge-gateway",
      syncId: "sync-edge-gateway",
      sourceBinding: { kind: "edge_gateway" as const, gatewayId: "gateway-pond-a", protocol: "https_batch" as const },
      name: "Water quality",
      status: "running" as const,
      partitionCount: 4,
      compression: "zstd" as const,
      schemaMode: "explicit" as const,
      schemaDigest: "edge-schema-v1",
      schema: edgeTelemetryStreamSchema(),
      hotRetentionSeconds: 86_400,
      createdAt: "2026-08-20T00:00:00.000Z",
      updatedAt: "2026-08-20T00:00:00.000Z"
    };
    const streamKernel = {
      createProjectStream: async (request: DataConnectionProjectStreamCreateRequest) => {
        creates.push(request);
        return { definition: { ...definition, status: "configured" as const }, resource: { resourceId: definition.resourceId } };
      },
      listProjectStreams: async () => [definition],
      append: async (request: DataConnectionStreamAppendRequest) => {
        appends.push(request);
        return {
          records: request.records.map((record, index) => ({
            ...record,
            recordId: `edge-record-${index}`,
            streamId: definition.streamId,
            projectId: definition.projectId,
            resourceId: definition.resourceId,
            sourceId: definition.sourceId,
            syncId: definition.syncId,
            schemaDigest: definition.schemaDigest,
            storageTier: "hot" as const,
            receivedAt: record.receivedAt!
          })),
          checkpoints: []
        };
      }
    } as unknown as DataConnectionStreamKernel;

    await withDataConnectionApi(async ({ request }) => {
      const created = await request("/api/data-connection/streams?projectId=project-one", {
        method: "POST",
        body: {
          sourceId: definition.sourceId,
          syncId: definition.syncId,
          sourceBinding: definition.sourceBinding,
          name: definition.name,
          partitionCount: definition.partitionCount,
          compression: definition.compression,
          schemaMode: definition.schemaMode,
          schema: definition.schema,
          hotRetentionSeconds: definition.hotRetentionSeconds
        }
      });
      assert.equal(created.status, 201);

      const ingested = await request(
        "/api/data-connection/streams/stream-water-quality/edge-ingest?projectId=project-one",
        {
          method: "POST",
          body: {
            gatewayId: "gateway-pond-a",
            batchId: "batch-0001",
            records: [{
              deviceId: "sensor-do-01",
              bootId: "boot-20260820",
              sequence: 1,
              observedAt: new Date().toISOString(),
              measurements: { dissolvedOxygen: 4.8 }
            }]
          }
        }
      );
      assert.equal(ingested.status, 202);
      assert.equal(ingested.body.kind, "edge_telemetry_batch");
      assert.equal(ingested.body.accepted, 1);
    }, {
      dataConnection: edgeDataConnectionService(),
      auth: authService("member-one"),
      projects: projectService("member", "member-one"),
      streamKernel
    });

    assert.equal(creates[0]?.organizationId, "platform");
    assert.equal(creates[0]?.spaceId, "platform-default");
    assert.equal(appends[0]?.organizationId, "platform");
    assert.equal(appends[0]?.spaceId, "platform-default");
    assert.equal(appends[0]?.records[0]?.checkpointKind, "edge_sequence");
  });

  it("requires project write access before accepting an edge telemetry batch", async () => {
    let appended = false;
    const streamKernel = {
      listProjectStreams: async () => [],
      append: async () => {
        appended = true;
        throw new Error("must not append");
      }
    } as unknown as DataConnectionStreamKernel;
    await withDataConnectionApi(async ({ request }) => {
      const response = await request(
        "/api/data-connection/streams/stream-water-quality/edge-ingest?projectId=project-one",
        {
          method: "POST",
          body: {
            gatewayId: "gateway-pond-a",
            batchId: "batch-denied",
            records: [{
              deviceId: "sensor-do-01",
              bootId: "boot-20260820",
              sequence: 1,
              observedAt: new Date().toISOString(),
              measurements: { dissolvedOxygen: 4.8 }
            }]
          }
        }
      );
      assert.equal(response.status, 403);
    }, {
      dataConnection: edgeDataConnectionService(),
      auth: authService("viewer-one"),
      projects: projectService("viewer", "viewer-one"),
      streamKernel
    });
    assert.equal(appended, false);
  });

  it("rejects an oversized edge telemetry request before invoking the Stream Kernel", async () => {
    let listed = false;
    const streamKernel = {
      listProjectStreams: async () => {
        listed = true;
        return [];
      }
    } as unknown as DataConnectionStreamKernel;
    await withDataConnectionApi(async ({ request }) => {
      const response = await request(
        "/api/data-connection/streams/stream-water-quality/edge-ingest?projectId=project-one",
        {
          method: "POST",
          body: {
            gatewayId: "gateway-pond-a",
            batchId: "batch-oversized",
            records: [{
              deviceId: "sensor-do-01",
              bootId: "boot-20260820",
              sequence: 1,
              observedAt: new Date().toISOString(),
              measurements: { padding: "x".repeat(EDGE_TELEMETRY_MAX_REQUEST_BYTES) }
            }]
          }
        }
      );
      assert.equal(response.status, 413);
      assert.match(String(response.body.error), /too large/i);
    }, {
      dataConnection: edgeDataConnectionService(),
      auth: authService("member-one"),
      projects: projectService("member", "member-one"),
      streamKernel
    });
    assert.equal(listed, false);
  });

  it("exposes tenant-scoped cold archive manifests through the Stream domain route", async () => {
    const scopes: unknown[] = [];
    const streamKernel = {
      listArchives: async (scope: unknown) => {
        scopes.push(scope);
        return [{
          archiveId: "archive-one",
          streamId: "stream-one",
          recordCount: 3,
          sha256: "a".repeat(64)
        }];
      }
    } as unknown as DataConnectionStreamKernel;

    await withDataConnectionApi(async ({ request }) => {
      const response = await request(
        "/api/data-connection/streams/stream-one/archives?projectId=project-one"
      );
      assert.equal(response.status, 200);
      assert.equal((response.body.archives as unknown[]).length, 1);
    }, {
      dataConnection: dataConnectionService(),
      auth: authService("member-one"),
      projects: projectService("member", "member-one"),
      streamKernel
    });

    assert.deepEqual(scopes, [{
      organizationId: "platform",
      spaceId: "platform-default",
      projectId: "project-one",
      streamId: "stream-one"
    }]);
  });

  it("exposes deterministic forward Stream replay with an append-sequence cursor", async () => {
    const requests: unknown[] = [];
    const streamKernel = {
      replay: async (scope: unknown) => {
        requests.push(scope);
        return {
          records: [{ recordId: "record-11", appendSequence: "11" }],
          nextCursor: { appendSequence: "11" }
        };
      }
    } as unknown as DataConnectionStreamKernel;
    await withDataConnectionApi(async ({ request }) => {
      const response = await request(
        "/api/data-connection/streams/stream-one/replay?projectId=project-one&partitionId=0&checkpointScope=device-a%2Fboot-1&afterAppendSequence=10&limit=25"
      );
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.nextCursor, { appendSequence: "11" });
    }, {
      dataConnection: dataConnectionService(),
      auth: authService("member-one"),
      projects: projectService("member", "member-one"),
      streamKernel
    });
    assert.deepEqual(requests, [{
      organizationId: "platform",
      spaceId: "platform-default",
      projectId: "project-one",
      streamId: "stream-one",
      partitionId: 0,
      checkpointScope: "device-a/boot-1",
      cursor: { appendSequence: "10" },
      limit: 25
    }]);
  });

  it("routes Stream controls and metrics through the project-scoped worker registry", async () => {
    const calls: Array<{ action: string; request: unknown }> = [];
    const metrics = {
      status: "running" as const,
      batches: 2,
      messagesClaimed: 0,
      messagesRead: 3,
      messagesCommitted: 3,
      messagesAcknowledged: 3,
      consecutiveFailures: 0,
      totalFailures: 0
    };
    const health = {
      ok: true as const,
      kind: "data_connection_stream_health" as const,
      generatedAt: "2026-07-28T06:00:00.000Z",
      projectId: "project-one",
      streamId: "stream-one",
      resourceId: "resource-one",
      sourceId: "source-redis-local",
      syncId: "sync-one",
      localWorkerAttached: true,
      health: { status: "healthy" as const, reasons: [] },
      summary: {
        definitionStatus: "running" as const,
        totalPartitions: 1,
        ready: 0,
        running: 1,
        replayRequired: 0,
        paused: 0,
        stopped: 0,
        blocked: 0,
        activeLeases: 1,
        expiredLeases: 0,
        maxConsecutiveFailures: 0
      }
    };
    const streamWorkers = {
      start: async (request) => {
        calls.push({ action: "start", request });
        return metrics;
      },
      pause: async () => metrics,
      resume: async () => metrics,
      stop: async () => metrics,
      metrics: async (request) => {
        calls.push({ action: "metrics", request });
        return metrics;
      },
      health: async (request) => {
        calls.push({ action: "health", request });
        return health;
      },
      alerts: async (request, userId) => {
        calls.push({ action: "alerts", request: { request, userId } });
        return {
        ok: true,
        kind: "data_connection_stream_alerts",
        generatedAt: health.generatedAt,
        health,
        alerts: [],
        events: [],
        subscriptions: [],
        notifications: []
        };
      },
      upsertAlertSubscription: async (request, userId, body) => {
        calls.push({ action: "subscribe", request: { request, userId, body } });
        return {
        subscriptionId: "subscription-one",
        projectId: "project-one",
        streamId: "stream-one",
        resourceId: "resource-one",
        sourceId: "source-redis-local",
        syncId: "sync-one",
        userId: "member-one",
        enabled: true,
        minimumSeverity: "attention",
        notifyOn: ["opened", "resolved"],
        createdAt: health.generatedAt,
        updatedAt: health.generatedAt
        };
      },
      reconcileAlert: async (request) => {
        calls.push({ action: "reconcile", request });
        return {
        ok: true,
        kind: "data_connection_stream_alert_reconcile",
        generatedAt: health.generatedAt,
        notifications: []
        };
      },
      reconcileAlertSubscriptions: async () => ({
        generatedAt: health.generatedAt,
        checkedStreams: 0,
        transitionedAlerts: 0,
        deliveredNotifications: 0
      }),
      close: async () => undefined
    } as DataConnectionStreamWorkerRegistry;

    await withDataConnectionApi(async ({ request }) => {
      const started = await request(
        "/api/data-connection/streams/stream-one/control?projectId=project-one",
        { method: "POST", body: { action: "start" } }
      );
      const observed = await request(
        "/api/data-connection/streams/stream-one/metrics?projectId=project-one"
      );
      const observedHealth = await request(
        "/api/data-connection/streams/stream-one/health?projectId=project-one"
      );
      const alerts = await request(
        "/api/data-connection/streams/stream-one/alerts?projectId=project-one"
      );
      const subscription = await request(
        "/api/data-connection/streams/stream-one/alert-subscription?projectId=project-one",
        { method: "PUT", body: { enabled: true } }
      );
      const reconciled = await request(
        "/api/data-connection/streams/stream-one/alerts/reconcile?projectId=project-one",
        { method: "POST" }
      );
      assert.equal(started.status, 200);
      assert.equal(observed.status, 200);
      assert.equal(observed.body.messagesCommitted, 3);
      assert.equal(observedHealth.status, 200);
      assert.equal(
        (observedHealth.body.health as { status: string }).status,
        "healthy"
      );
      assert.equal(alerts.status, 200);
      assert.equal(subscription.status, 200);
      assert.equal(reconciled.status, 200);
      assert.equal(subscription.body.kind, "data_connection_stream_alert_subscription");
    }, {
      dataConnection: dataConnectionService(),
      auth: authService("member-one"),
      projects: projectService("member", "member-one"),
      streamWorkers
    });

    assert.equal(calls[0]?.action, "start");
    assert.deepEqual(calls[0]?.request, {
      organizationId: "platform",
      spaceId: "platform-default",
      projectId: "project-one",
      actor: "member-one",
      streamId: "stream-one"
    });
    assert.deepEqual(
      calls.find((call) => call.action === "alerts")?.request,
      {
        request: {
          organizationId: "platform",
          spaceId: "platform-default",
          projectId: "project-one",
          streamId: "stream-one"
        },
        userId: "member-one"
      }
    );
  });

  it("rejects invalid controls and fails closed when the Stream runtime is absent", async () => {
    await withDataConnectionApi(async ({ request }) => {
      const invalid = await request(
        "/api/data-connection/streams/stream-one/control?projectId=project-one",
        { method: "POST", body: { action: "restart" } }
      );
      const unavailable = await request(
        "/api/data-connection/streams/stream-one/metrics?projectId=project-one"
      );
      assert.equal(invalid.status, 503);
      assert.equal(unavailable.status, 503);
    }, {
      dataConnection: dataConnectionService(),
      auth: authService("member-one"),
      projects: projectService("member", "member-one")
    });
  });
});

function redisDataConnectionService() {
  const service = dataConnectionService();
  const registry = registryResponse();
  return {
    ...service,
    registry: async () => ({
      ...registry,
      sources: [
        ...registry.sources,
        {
          id: "source-redis-local",
          name: "Redis",
          kind: "redis",
          status: "ready" as const,
          runtime: "redis_client" as const,
          system: "Redis",
          description: "Redis source",
          owner: "platform",
          authMode: "none" as const,
          ontologyDataSources: [],
          capabilities: ["streaming sync"],
          syncIds: [],
          agentIds: [],
          webhookIds: [],
          health: { configured: true, diagnostics: [] }
        }
      ]
    })
  };
}

function edgeDataConnectionService() {
  const service = dataConnectionService();
  const registry = registryResponse();
  return {
    ...service,
    registry: async () => ({
      ...registry,
      sources: [
        ...registry.sources,
        {
          id: "source-edge-gateway",
          name: "Pond edge gateway",
          kind: "webhook",
          status: "ready" as const,
          runtime: "external_http" as const,
          system: "Edge gateway",
          description: "Inbound HTTPS telemetry batches",
          owner: "platform",
          authMode: "api_key" as const,
          ontologyDataSources: [],
          capabilities: ["edge telemetry ingest"],
          syncIds: [],
          agentIds: [],
          webhookIds: [],
          health: { status: "ready" as const, configured: true, diagnostics: [] }
        }
      ]
    })
  };
}

function streamCreateBody(overrides: { sourceId?: string } = {}) {
  return {
    sourceId: overrides.sourceId ?? "source-redis-local",
    sourceBinding: {
      kind: "redis_stream",
      streamKey: "orders",
      consumerGroup: "foundry-orders"
    },
    name: "Orders",
    partitionCount: 1,
    compression: "none",
    schemaMode: "explicit",
    schema: [{ name: "orderId", type: "string", nullable: false }],
    hotRetentionSeconds: 60
  };
}
