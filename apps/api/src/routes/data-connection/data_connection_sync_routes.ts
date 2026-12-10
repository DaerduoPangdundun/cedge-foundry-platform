import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  DataConnectionOperationRequest,
  DataConnectionSyncScheduleDrainRequest,
  DataConnectionSyncScheduleUpsertRequest,
  DataConnectionSyncRunRequest
} from "#shared/data-connection";
import { sendDataConnectionControllerJson } from "./data_connection_http_result.js";
import {
  HttpRouteError,
  readJsonBodyWithSchema,
  readPositiveIntegerQueryParam
} from "../../http/route_helpers.js";
import {
  requestIdSchema,
  requestIsoTimestampSchema,
  requestPositiveIntegerSchema,
  requestStrictObject,
  requestStringListSchema
} from "../../http/request_schema.js";
import type { DataConnectionRouteController } from "../../data_connection/routes/route_controller.js";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";

export interface DataConnectionSyncRouteContext {
  controller: DataConnectionRouteController;
  serviceScope: DataConnectionProjectScope;
  actor?: string;
}

const dataConnectionScopeRequestShape = {
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional()
};

const dataConnectionTransactionTypeSchema = z.enum(["snapshot", "append", "update"]);

const dataConnectionSyncScheduleOperationalPolicySchema = requestStrictObject({
  ingestionSemantics: z.enum(["snapshot_polling", "incremental_polling", "change_data_capture"]),
  eventTime: z.discriminatedUnion("mode", [
    requestStrictObject({ mode: z.literal("processing_time") }),
    requestStrictObject({
      mode: z.literal("source_event_time"),
      field: requestIdSchema,
      maxLatenessSeconds: requestPositiveIntegerSchema
    })
  ]),
  freshnessObjective: requestStrictObject({
    kind: z.literal("internal_slo"),
    maxDataAgeSeconds: requestPositiveIntegerSchema,
    upstreamSlaVerified: z.boolean(),
    upstreamSlaEvidence: z.string().max(4_096).optional()
  }),
  executionBudget: requestStrictObject({
    maxConnectorCalls: requestPositiveIntegerSchema,
    maxWallClockMs: requestPositiveIntegerSchema
  }),
  failurePolicy: requestStrictObject({
    maxConsecutiveFailures: requestPositiveIntegerSchema,
    initialBackoffMs: requestPositiveIntegerSchema,
    maxBackoffMs: requestPositiveIntegerSchema
  }),
  retention: requestStrictObject({
    mode: z.literal("declared"),
    policyId: requestIdSchema,
    generationRetentionDays: requestPositiveIntegerSchema,
    governanceRetentionDays: requestPositiveIntegerSchema,
    activeGenerationProtection: z.literal(true),
    archiveRequired: z.literal(true)
  }).optional()
});

const dataConnectionSyncScheduleUpsertRequestSchema: z.ZodType<DataConnectionSyncScheduleUpsertRequest> = requestStrictObject({
  scheduleId: requestIdSchema.optional(),
  syncId: requestIdSchema,
  intervalMs: requestPositiveIntegerSchema,
  nextRunAt: requestIsoTimestampSchema.optional(),
  status: z.enum(["active", "paused", "blocked"]).optional(),
  dryRun: z.boolean().optional(),
  forceBuild: z.boolean().optional(),
  transactionType: dataConnectionTransactionTypeSchema.optional(),
  operationalPolicy: dataConnectionSyncScheduleOperationalPolicySchema.optional(),
  objectRefs: requestStringListSchema.optional(),
  requestedBy: requestIdSchema.optional(),
  ...dataConnectionScopeRequestShape
});

const dataConnectionSyncScheduleDrainRequestSchema: z.ZodType<DataConnectionSyncScheduleDrainRequest> = requestStrictObject({
  limit: requestPositiveIntegerSchema.max(10_000).optional(),
  now: requestIsoTimestampSchema.optional(),
  dryRun: z.boolean().optional(),
  requestedBy: requestIdSchema.optional(),
  scheduleIds: requestStringListSchema.optional()
});

const dataConnectionSyncRunRequestSchema: z.ZodType<DataConnectionSyncRunRequest> = requestStrictObject({
  syncIds: requestStringListSchema.min(1),
  idempotencyKey: requestIdSchema.optional(),
  objectRefs: requestStringListSchema.optional(),
  dryRun: z.boolean().optional(),
  transactionType: dataConnectionTransactionTypeSchema.optional(),
  executionScope: requestStrictObject({
    kind: z.literal("pipeline_job_group"),
    jobGroupId: requestIdSchema,
    jobGroupName: z.string().trim().min(1).max(4_096),
    outputId: requestIdSchema,
    outputName: z.string().trim().min(1).max(4_096),
    outputIds: requestStringListSchema.optional(),
    outputNames: z.array(z.string().trim().min(1).max(4_096)).max(10_000).optional(),
    syncIds: requestStringListSchema.min(1)
  }).optional(),
  sourceCursor: z.string().max(32_768).optional(),
  checkpointBefore: z.string().max(32_768).optional(),
  requestedBy: requestIdSchema.optional(),
  branchName: requestIdSchema.optional(),
  organizationId: requestIdSchema.optional(),
  spaceId: requestIdSchema.optional(),
  ...dataConnectionScopeRequestShape
});

const dataConnectionOperationRequestSchema: z.ZodType<DataConnectionOperationRequest> = requestStrictObject({
  operationType: z.enum(["test_source", "check_agent", "test_webhook", "function_source_request", "validate_config", "writeback_records"]),
  targetId: requestIdSchema.optional(),
  payload: z.json().optional(),
  dryRun: z.boolean().optional(),
  idempotencyKey: requestIdSchema.optional(),
  requestedBy: requestIdSchema.optional(),
  ...dataConnectionScopeRequestShape
});

export async function handleDataConnectionSyncRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: DataConnectionSyncRouteContext
): Promise<boolean> {
  if (request.method === "GET" && url.pathname === "/api/data-connection/syncs") {
    sendDataConnectionControllerJson(response, await context.controller.syncs(context.serviceScope));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/runs") {
    const limit = readPositiveIntegerQueryParam(url, "limit", 30);
    const cursor = dataConnectionSyncRunCursorFromUrl(url);
    sendDataConnectionControllerJson(response, await context.controller.runs(limit, {
      ...context.serviceScope,
      ...optionalQueryStringProperty(url, "sourceId"),
      ...optionalQueryStringProperty(url, "syncId"),
      ...(cursor ? { cursor } : {})
    }));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/sync-schedules") {
    const limit = readPositiveIntegerQueryParam(url, "limit", 30);
    const cursor = dataConnectionSyncScheduleCursorFromUrl(url);
    sendDataConnectionControllerJson(response, await context.controller.syncSchedules(limit, {
      ...context.serviceScope,
      ...(cursor ? { cursor } : {})
    }));
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/data-connection/sync-schedules") {
    const body = await readJsonBodyWithSchema(request, dataConnectionSyncScheduleUpsertRequestSchema);
    sendDataConnectionControllerJson(response, await context.controller.upsertSyncSchedule({
      ...body,
      ...(context.actor ? { requestedBy: context.actor } : {})
    }, context.serviceScope));
    return true;
  }

  const syncScheduleDeleteMatch = url.pathname.match(/^\/api\/data-connection\/sync-schedules\/([^/]+)$/u);
  if (request.method === "DELETE" && syncScheduleDeleteMatch) {
    const scheduleId = decodeURIComponent(syncScheduleDeleteMatch[1] ?? "");
    sendDataConnectionControllerJson(response, await context.controller.deleteSyncSchedule(scheduleId, context.serviceScope));
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/data-connection/sync-schedules/drain") {
    const body = await readJsonBodyWithSchema(request, dataConnectionSyncScheduleDrainRequestSchema);
    sendDataConnectionControllerJson(response, await context.controller.drainSyncSchedules({
      ...body,
      ...(context.actor ? { requestedBy: context.actor } : {})
    }, context.serviceScope));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/operations") {
    const limit = readPositiveIntegerQueryParam(url, "limit", 30);
    const cursor = dataConnectionOperationCursorFromUrl(url);
    sendDataConnectionControllerJson(response, await context.controller.operations(limit, {
      ...context.serviceScope,
      ...(cursor ? { cursor } : {})
    }));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/snapshots") {
    const limit = readPositiveIntegerQueryParam(url, "limit", 30);
    const cursor = dataConnectionSyncSnapshotCursorFromUrl(url);
    sendDataConnectionControllerJson(response, await context.controller.snapshots(limit, {
      ...context.serviceScope,
      ...(cursor ? { cursor } : {})
    }));
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/data-connection/syncs/run") {
    const body = await readJsonBodyWithSchema(request, dataConnectionSyncRunRequestSchema);
    sendDataConnectionControllerJson(response, await context.controller.runSyncs({
      ...body,
      ...(context.actor ? { requestedBy: context.actor } : {})
    }, context.serviceScope));
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/data-connection/syncs/plan") {
    const body = await readJsonBodyWithSchema(request, dataConnectionSyncRunRequestSchema);
    sendDataConnectionControllerJson(response, await context.controller.planSyncs({
      ...body,
      ...(context.actor ? { requestedBy: context.actor } : {})
    }, context.serviceScope));
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/data-connection/operations") {
    const body = await readJsonBodyWithSchema(request, dataConnectionOperationRequestSchema);
    sendDataConnectionControllerJson(response, await context.controller.runOperation({
      ...body,
      ...(context.actor ? { requestedBy: context.actor } : {})
    }, context.serviceScope));
    return true;
  }

  return false;
}

function dataConnectionSyncRunCursorFromUrl(url: URL) {
  const startedAt = optionalQueryString(url, "cursorStartedAt");
  const runId = optionalQueryString(url, "cursorRunId");
  if (!startedAt && !runId) return undefined;
  if (!startedAt || !runId) {
    throw new HttpRouteError("cursorStartedAt and cursorRunId must be provided together", 400);
  }
  return { startedAt, runId };
}

function dataConnectionSyncScheduleCursorFromUrl(url: URL) {
  const nextRunAt = optionalQueryString(url, "cursorNextRunAt");
  const scheduleId = optionalQueryString(url, "cursorScheduleId");
  if (!nextRunAt && !scheduleId) return undefined;
  if (!nextRunAt || !scheduleId) {
    throw new HttpRouteError("cursorNextRunAt and cursorScheduleId must be provided together", 400);
  }
  return { nextRunAt, scheduleId };
}

function dataConnectionOperationCursorFromUrl(url: URL) {
  const finishedAt = optionalQueryString(url, "cursorFinishedAt");
  const operationId = optionalQueryString(url, "cursorOperationId");
  if (!finishedAt && !operationId) return undefined;
  if (!finishedAt || !operationId) {
    throw new HttpRouteError("cursorFinishedAt and cursorOperationId must be provided together", 400);
  }
  return { finishedAt, operationId };
}

function dataConnectionSyncSnapshotCursorFromUrl(url: URL) {
  const finishedAt = optionalQueryString(url, "cursorSnapshotFinishedAt");
  const snapshotId = optionalQueryString(url, "cursorSnapshotId");
  if (!finishedAt && !snapshotId) return undefined;
  if (!finishedAt || !snapshotId) {
    throw new HttpRouteError("cursorSnapshotFinishedAt and cursorSnapshotId must be provided together", 400);
  }
  return { finishedAt, snapshotId };
}

function optionalQueryStringProperty(url: URL, name: string): Record<string, string> {
  const value = optionalQueryString(url, name);
  return value ? { [name]: value } : {};
}

function optionalQueryString(url: URL, name: string): string | undefined {
  return url.searchParams.get(name)?.trim() || undefined;
}
