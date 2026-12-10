import {bodylessMutationRequestSchema} from "../../http/bodyless_mutation_request_schema.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  DataConnectionRegistryResponse,
  DataConnectionStreamAlertSubscriptionUpsertRequest
} from "#shared/data-connection";
import type { PlatformDataConnectionService } from "../../core/runtime/platform_runtime_services.js";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";
import type {
  DataConnectionProjectStreamCreateRequest,
  DataConnectionStreamKernel
} from "../../data_connection/streaming/stream_kernel.js";
import {
  EDGE_TELEMETRY_MAX_REQUEST_BYTES,
  ingestEdgeTelemetryBatch,
  type EdgeTelemetryBatchRequest
} from "../../data_connection/streaming/edge_gateway_ingest.js";
import type {
  DataConnectionStreamWorkerRegistry
} from "../../data_connection/streaming/stream_worker_registry.js";
import { sendJson } from "../../http/http.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithLimitAndSchema,
  readJsonBodyWithSchema,
  readPositiveIntegerQueryParam
} from "../../http/route_helpers.js";
import {
  requestIdSchema,
  requestIsoTimestampSchema,
  requestNonNegativeIntegerSchema,
  requestPositiveIntegerSchema,
  requestRequiredTextSchema,
  requestStrictObject
} from "../../http/request_schema.js";

export interface DataConnectionStreamRouteContext {
  dataConnection: PlatformDataConnectionService;
  streamKernel?: DataConnectionStreamKernel;
  streamWorkers?: DataConnectionStreamWorkerRegistry;
  serviceScope: DataConnectionProjectScope;
}

const dataConnectionStreamSourceBindingSchema = z.discriminatedUnion("kind", [
  requestStrictObject({
    kind: z.literal("redis_stream"),
    streamKey: requestRequiredTextSchema,
    consumerGroup: requestRequiredTextSchema
  }),
  requestStrictObject({
    kind: z.literal("edge_gateway"),
    gatewayId: requestIdSchema,
    protocol: z.literal("https_batch")
  }),
  requestStrictObject({
    kind: z.literal("postgres_cdc"),
    slot: requestIdSchema,
    schema: requestIdSchema,
    table: requestIdSchema
  })
]);

const dataConnectionProjectStreamCreateRequestSchema = requestStrictObject({
  sourceId: requestIdSchema,
  syncId: requestIdSchema.optional(),
  sourceBinding: dataConnectionStreamSourceBindingSchema,
  name: requestRequiredTextSchema,
  partitionCount: requestPositiveIntegerSchema.max(100_000),
  compression: z.enum(["none", "gzip", "snappy", "zstd", "lz4"]),
  schemaMode: z.enum(["inferred", "explicit"]),
  schema: z.array(requestStrictObject({
    name: requestIdSchema,
    type: requestIdSchema,
    nullable: z.boolean()
  })).max(10_000),
  hotRetentionSeconds: requestPositiveIntegerSchema,
  streamId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional()
});

const edgeTelemetryBatchRequestSchema = requestStrictObject({
  gatewayId: requestIdSchema,
  batchId: requestIdSchema,
  records: z.array(requestStrictObject({
    deviceId: requestIdSchema,
    bootId: requestIdSchema,
    sequence: requestNonNegativeIntegerSchema,
    observedAt: requestIsoTimestampSchema,
    quality: z.enum(["good", "uncertain", "bad"]).optional(),
    measurements: z.record(z.string(), z.json())
  })).min(1).max(10_000)
});

const dataConnectionStreamAlertSubscriptionUpsertRequestSchema: z.ZodType<DataConnectionStreamAlertSubscriptionUpsertRequest> = requestStrictObject({
  enabled: z.boolean(),
  minimumSeverity: z.enum(["attention", "critical"]).optional(),
  notifyOn: z.array(z.enum(["opened", "resolved"])).max(2).optional()
});

const dataConnectionStreamControlRequestSchema = requestStrictObject({
  action: z.enum(["start", "pause", "resume", "stop"])
});

export async function handleDataConnectionStreamRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: DataConnectionStreamRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/data-connection/streams")) return false;

  if (request.method === "POST" && url.pathname === "/api/data-connection/streams") {
    const streamKernel = requireStreamKernel(context.streamKernel);
    const scoped = requiredDataConnectionStreamScope(context.serviceScope);
    const body = await readJsonBodyWithSchema(request, dataConnectionProjectStreamCreateRequestSchema);
    const registry = await context.dataConnection.registry(context.serviceScope);
    requireDataConnectionStreamingSource(registry, body);
    sendJson(response, await runDataConnectionStreamRoute(() => streamKernel.createProjectStream({
      ...body,
      ...scoped
    })), 201);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/streams") {
    const streamKernel = requireStreamKernel(context.streamKernel);
    const scoped = requiredDataConnectionStreamScope(context.serviceScope);
    const streams = await runDataConnectionStreamRoute(() => streamKernel.listProjectStreams({
      organizationId: scoped.organizationId,
      spaceId: scoped.spaceId,
      projectId: scoped.projectId,
      ...(url.searchParams.get("sourceId")?.trim()
        ? { sourceId: url.searchParams.get("sourceId")!.trim() }
        : {}),
      ...(url.searchParams.get("syncId")?.trim()
        ? { syncId: url.searchParams.get("syncId")!.trim() }
        : {})
    }));
    sendJson(response, { streams });
    return true;
  }

  const streamRecordsMatch = matchRoutePath(url, "/api/data-connection/streams/:streamId/records");
  if (request.method === "GET" && streamRecordsMatch) {
    const streamKernel = requireStreamKernel(context.streamKernel);
    const scoped = requiredDataConnectionStreamScope(context.serviceScope);
    const partitionId = optionalNonNegativeIntegerQueryParam(url, "partitionId");
    sendJson(response, await runDataConnectionStreamRoute(() => streamKernel.read({
      organizationId: scoped.organizationId,
      spaceId: scoped.spaceId,
      projectId: scoped.projectId,
      streamId: streamRecordsMatch.streamId,
      ...(partitionId === undefined ? {} : { partitionId }),
      ...(url.searchParams.has("checkpointScope")
        ? { checkpointScope: url.searchParams.get("checkpointScope")!.trim() }
        : {}),
      ...(url.searchParams.get("storageTier") === "hot" || url.searchParams.get("storageTier") === "cold"
        ? { storageTier: url.searchParams.get("storageTier") as "hot" | "cold" }
        : {}),
      limit: readPositiveIntegerQueryParam(url, "limit", 100, 1_000)
    })));
    return true;
  }

  const streamReplayMatch = matchRoutePath(url, "/api/data-connection/streams/:streamId/replay");
  if (request.method === "GET" && streamReplayMatch) {
    const streamKernel = requireStreamKernel(context.streamKernel);
    const scoped = requiredDataConnectionStreamScope(context.serviceScope);
    const partitionId = optionalNonNegativeIntegerQueryParam(url, "partitionId");
    const afterAppendSequence = url.searchParams.get("afterAppendSequence")?.trim();
    if (afterAppendSequence && !/^\d+$/u.test(afterAppendSequence)) {
      throw new HttpRouteError("afterAppendSequence must be a non-negative decimal integer", 400);
    }
    sendJson(response, await runDataConnectionStreamRoute(() => streamKernel.replay({
      organizationId: scoped.organizationId,
      spaceId: scoped.spaceId,
      projectId: scoped.projectId,
      streamId: streamReplayMatch.streamId,
      ...(partitionId === undefined ? {} : { partitionId }),
      ...(url.searchParams.has("checkpointScope")
        ? { checkpointScope: url.searchParams.get("checkpointScope")!.trim() }
        : {}),
      ...(url.searchParams.get("storageTier") === "hot" || url.searchParams.get("storageTier") === "cold"
        ? { storageTier: url.searchParams.get("storageTier") as "hot" | "cold" }
        : {}),
      ...(afterAppendSequence ? { cursor: { appendSequence: afterAppendSequence } } : {}),
      limit: readPositiveIntegerQueryParam(url, "limit", 100, 1_000)
    })));
    return true;
  }

  const edgeIngestMatch = matchRoutePath(url, "/api/data-connection/streams/:streamId/edge-ingest");
  if (request.method === "POST" && edgeIngestMatch) {
    const streamKernel = requireStreamKernel(context.streamKernel);
    const scoped = requiredDataConnectionStreamScope(context.serviceScope);
    const body = await readJsonBodyWithLimitAndSchema(
      request,
      EDGE_TELEMETRY_MAX_REQUEST_BYTES,
      edgeTelemetryBatchRequestSchema
    );
    sendJson(response, await runDataConnectionStreamRoute(() => ingestEdgeTelemetryBatch(streamKernel, {
      ...body,
      organizationId: scoped.organizationId,
      spaceId: scoped.spaceId,
      projectId: scoped.projectId,
      streamId: edgeIngestMatch.streamId
    })), 202);
    return true;
  }

  const streamArchivesMatch = matchRoutePath(url, "/api/data-connection/streams/:streamId/archives");
  if (request.method === "GET" && streamArchivesMatch) {
    const streamKernel = requireStreamKernel(context.streamKernel);
    const scoped = requiredDataConnectionStreamScope(context.serviceScope);
    const archives = await runDataConnectionStreamRoute(() => streamKernel.listArchives({
      organizationId: scoped.organizationId,
      spaceId: scoped.spaceId,
      projectId: scoped.projectId,
      streamId: streamArchivesMatch.streamId
    }));
    sendJson(response, { archives });
    return true;
  }

  const streamMetricsMatch = matchRoutePath(url, "/api/data-connection/streams/:streamId/metrics");
  if (request.method === "GET" && streamMetricsMatch) {
    const streamWorkers = requireStreamWorkers(context.streamWorkers, "control");
    const scoped = requiredDataConnectionStreamScope(context.serviceScope);
    sendJson(response, await runDataConnectionStreamRoute(() => streamWorkers.metrics({
      organizationId: scoped.organizationId,
      spaceId: scoped.spaceId,
      projectId: scoped.projectId,
      streamId: streamMetricsMatch.streamId
    })));
    return true;
  }

  const streamHealthMatch = matchRoutePath(url, "/api/data-connection/streams/:streamId/health");
  if (request.method === "GET" && streamHealthMatch) {
    const streamWorkers = requireStreamWorkers(context.streamWorkers, "health");
    const scoped = requiredDataConnectionStreamScope(context.serviceScope);
    sendJson(response, await runDataConnectionStreamRoute(() => streamWorkers.health({
      organizationId: scoped.organizationId,
      spaceId: scoped.spaceId,
      projectId: scoped.projectId,
      streamId: streamHealthMatch.streamId
    })));
    return true;
  }

  const streamAlertsMatch = matchRoutePath(url, "/api/data-connection/streams/:streamId/alerts");
  if (request.method === "GET" && streamAlertsMatch) {
    const streamWorkers = requireStreamWorkers(context.streamWorkers, "alerts");
    const scoped = requiredDataConnectionStreamScope(context.serviceScope);
    sendJson(response, await runDataConnectionStreamRoute(() => streamWorkers.alerts({
      organizationId: scoped.organizationId,
      spaceId: scoped.spaceId,
      projectId: scoped.projectId,
      streamId: streamAlertsMatch.streamId
    }, scoped.actor)));
    return true;
  }

  const streamAlertSubscriptionMatch = matchRoutePath(
    url,
    "/api/data-connection/streams/:streamId/alert-subscription"
  );
  if (request.method === "PUT" && streamAlertSubscriptionMatch) {
    const streamWorkers = requireStreamWorkers(context.streamWorkers, "alerts");
    const scoped = requiredDataConnectionStreamScope(context.serviceScope);
    const body = await readJsonBodyWithSchema(request, dataConnectionStreamAlertSubscriptionUpsertRequestSchema);
    sendJson(response, await runDataConnectionStreamRoute(async () => ({
      ok: true,
      kind: "data_connection_stream_alert_subscription",
      generatedAt: new Date().toISOString(),
      subscription: await streamWorkers.upsertAlertSubscription({
        organizationId: scoped.organizationId,
        spaceId: scoped.spaceId,
        projectId: scoped.projectId,
        streamId: streamAlertSubscriptionMatch.streamId
      }, scoped.actor, body)
    })));
    return true;
  }

  const streamAlertReconcileMatch = matchRoutePath(
    url,
    "/api/data-connection/streams/:streamId/alerts/reconcile"
  );
  if (request.method === "POST" && streamAlertReconcileMatch) {
    const streamWorkers = requireStreamWorkers(context.streamWorkers, "alerts");
    const scoped = requiredDataConnectionStreamScope(context.serviceScope);
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    sendJson(response, await runDataConnectionStreamRoute(() => streamWorkers.reconcileAlert({
      organizationId: scoped.organizationId,
      spaceId: scoped.spaceId,
      projectId: scoped.projectId,
      streamId: streamAlertReconcileMatch.streamId
    })));
    return true;
  }

  const streamControlMatch = matchRoutePath(url, "/api/data-connection/streams/:streamId/control");
  if (request.method === "POST" && streamControlMatch) {
    const streamWorkers = requireStreamWorkers(context.streamWorkers, "control");
    const scoped = requiredDataConnectionStreamScope(context.serviceScope);
    const { action } = await readJsonBodyWithSchema(request, dataConnectionStreamControlRequestSchema);
    sendJson(response, await runDataConnectionStreamRoute(() => streamWorkers[action]({
      ...scoped,
      streamId: streamControlMatch.streamId
    })));
    return true;
  }

  return false;
}

function requireStreamKernel(
  streamKernel: DataConnectionStreamKernel | undefined
): DataConnectionStreamKernel {
  if (!streamKernel) {
    throw new HttpRouteError("data connection Stream Kernel is unavailable", 503);
  }
  return streamKernel;
}

function requireStreamWorkers(
  streamWorkers: DataConnectionStreamWorkerRegistry | undefined,
  capability: "control" | "health" | "alerts"
): DataConnectionStreamWorkerRegistry {
  if (!streamWorkers) {
    throw new HttpRouteError(`data connection Stream worker ${capability} is unavailable`, 503);
  }
  return streamWorkers;
}

function requireDataConnectionStreamingSource(
  registry: DataConnectionRegistryResponse,
  request: Pick<DataConnectionProjectStreamCreateRequest, "sourceId" | "syncId" | "sourceBinding">
): void {
  const sourceId = typeof request.sourceId === "string" ? request.sourceId.trim() : "";
  if (!sourceId) throw new HttpRouteError("Stream sourceId is required", 400);
  const source = registry.sources.find((candidate) => candidate.id === sourceId);
  if (!source) throw new HttpRouteError(`Data Connection source not found: ${sourceId}`, 404);
  if (request.sourceBinding.kind === "redis_stream" && source.kind !== "redis") {
    throw new HttpRouteError(`Data Connection source does not support Redis Streaming: ${sourceId}`, 409);
  }
  if (request.sourceBinding.kind === "edge_gateway"
    && source.kind !== "webhook"
    && source.runtime !== "external_http") {
    throw new HttpRouteError(`Data Connection source does not support edge HTTPS ingestion: ${sourceId}`, 409);
  }
  const requestedSyncId = typeof request.syncId === "string" ? request.syncId.trim() : "";
  if (requestedSyncId && registry.syncs.some((sync) => sync.id === requestedSyncId)) {
    throw new HttpRouteError(`Streaming Sync identity already exists: ${requestedSyncId}`, 409);
  }
}

function requiredDataConnectionStreamScope(
  scope: DataConnectionProjectScope
): {
  organizationId: string;
  spaceId: string;
  projectId: string;
  actor: string;
} {
  if (!scope.organizationId || !scope.spaceId) {
    throw new HttpRouteError("data connection Stream operation requires explicit tenant scope", 400);
  }
  if (!scope.projectId) {
    throw new HttpRouteError("data connection Stream operation requires projectId", 400);
  }
  if (!scope.actor) {
    throw new HttpRouteError("data connection Stream operation requires authenticated actor", 401);
  }
  return {
    organizationId: scope.organizationId,
    spaceId: scope.spaceId,
    projectId: scope.projectId,
    actor: scope.actor
  };
}

async function runDataConnectionStreamRoute<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof HttpRouteError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    const status = /not found/i.test(message)
      ? 404
      : /already exists|identity conflict|not running|not consumable|invalid stream status transition|requires explicit resume/i.test(message)
        ? 409
        : /unavailable|credentials|persistence|required for|integrity|archive manifest|archive blob/i.test(message)
          ? 503
          : 400;
    throw new HttpRouteError(message, status);
  }
}

function optionalNonNegativeIntegerQueryParam(url: URL, name: string): number | undefined {
  const raw = url.searchParams.get(name);
  if (raw === null || raw.trim() === "") return undefined;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new HttpRouteError(`${name} must be a non-negative integer`, 400);
  }
  return value;
}
