import {bodylessMutationRequestSchema} from "../../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  DataConnectionMirrorSchemaChangeStatus,
  DataConnectionMirrorSchemaReviewDecisionRequest,
  DataConnectionMirrorSchemaReviewStatus,
  DataConnectionSourceMirrorAlertSubscriptionUpsertRequest,
  DataConnectionSourceMirrorCheckpointControlRequest,
  DataConnectionSourceMirrorCheckpointDrainRequest,
  DataConnectionSourceMirrorCheckpointStatus,
  DataConnectionSourceMirrorMode,
  DataConnectionSourceMirrorRunRecord,
  DataConnectionSourceMirrorRunStatus,
  DataConnectionSourceMirrorStatus
} from "#shared/data-connection";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";
import type { DataConnectionRouteController } from "../../data_connection/routes/route_controller.js";
import { sendDataConnectionControllerJson } from "./data_connection_http_result.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  readPositiveIntegerQueryParam
} from "../../http/route_helpers.js";
import {
  requestIdSchema,
  requestIsoTimestampSchema,
  requestNonNegativeIntegerSchema,
  requestPositiveIntegerSchema,
  requestRequiredTextSchema,
  requestStrictObject,
  requestStringListSchema,
  requestTextSchema
} from "../../http/request_schema.js";

const MIRROR_SCHEMA_REVIEW_STATUSES = new Set<DataConnectionMirrorSchemaReviewStatus>([
  "pending",
  "approved",
  "rejected",
  "superseded"
]);

const MIRROR_SCHEMA_CHANGE_STATUSES = new Set<DataConnectionMirrorSchemaChangeStatus>([
  "first_seen",
  "unchanged",
  "changed"
]);

const SOURCE_MIRROR_MODES = new Set<DataConnectionSourceMirrorMode>([
  "snapshot",
  "append",
  "update",
  "incremental",
  "cdc"
]);

const dataConnectionMirrorAccessPrincipalSetSchema = requestStrictObject({
  actors: requestStringListSchema,
  groups: requestStringListSchema
});

const dataConnectionMirrorSecuritySchema = requestStrictObject({
  policyId: requestIdSchema.optional(),
  markings: requestStringListSchema,
  read: dataConnectionMirrorAccessPrincipalSetSchema.optional(),
  operate: dataConnectionMirrorAccessPrincipalSetSchema.optional(),
  manage: dataConnectionMirrorAccessPrincipalSetSchema.optional()
});

const dataConnectionMirrorSchemaArtifactSchema = requestStrictObject({
  artifactId: requestIdSchema,
  name: requestRequiredTextSchema,
  entityRef: requestIdSchema.optional(),
  fieldCount: requestNonNegativeIntegerSchema,
  rowCount: requestNonNegativeIntegerSchema.optional(),
  truncated: z.boolean().optional(),
  fields: z.array(requestStrictObject({
    name: requestIdSchema,
    type: requestTextSchema.optional(),
    origin: requestTextSchema.optional(),
    linked: requestNonNegativeIntegerSchema.optional()
  })).max(100_000)
});

const dataConnectionMirrorSchemaChangeSummarySchema = requestStrictObject({
  status: z.enum(["first_seen", "unchanged", "changed"]),
  changedAt: requestIsoTimestampSchema,
  previousFieldFingerprint: requestIdSchema.optional(),
  previousSchemaDigest: requestIdSchema.optional(),
  addedFields: requestStringListSchema,
  removedFields: requestStringListSchema,
  changedFields: requestStringListSchema
});

const dataConnectionMirrorSchemaGovernanceSchema = requestStrictObject({
  schemaDigest: requestIdSchema.optional(),
  fieldFingerprint: requestIdSchema,
  artifacts: z.array(dataConnectionMirrorSchemaArtifactSchema).max(10_000),
  publication: requestStrictObject({
    mode: z.literal("auto_published_projection"),
    reviewState: z.enum(["published_without_manual_approval", "schema_changed_review_recommended"]),
    reason: requestRequiredTextSchema
  }),
  change: dataConnectionMirrorSchemaChangeSummarySchema.optional(),
  evidence: z.array(requestTextSchema).max(10_000)
});

const dataConnectionSourceMirrorAlertSubscriptionUpsertRequestSchema: z.ZodType<DataConnectionSourceMirrorAlertSubscriptionUpsertRequest> = requestStrictObject({
  sourceId: requestIdSchema,
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  enabled: z.boolean(),
  minimumSeverity: z.enum(["attention", "critical"]).optional(),
  notifyOn: z.array(z.enum(["opened", "resolved"])).max(2).optional()
});

const dataConnectionSourceMirrorRunRecordSchema: z.ZodType<DataConnectionSourceMirrorRunRecord> = requestStrictObject({
  runId: requestIdSchema,
  mirrorId: requestIdSchema,
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  sourceId: requestIdSchema,
  sourceName: requestRequiredTextSchema,
  sourceInstanceId: requestIdSchema.optional(),
  mode: z.enum(["snapshot", "append", "update", "incremental", "cdc"]),
  status: z.enum(["queued", "running", "completed", "failed", "canceled"]),
  targetDatasetId: requestIdSchema.optional(),
  targetObjectTypeId: requestIdSchema.optional(),
  checkpointBefore: z.string().max(32_768).optional(),
  checkpointAfter: z.string().max(32_768).optional(),
  watermark: z.string().max(32_768).optional(),
  schemaVersion: requestTextSchema.optional(),
  schemaDigest: requestIdSchema.optional(),
  startedAt: requestIsoTimestampSchema,
  finishedAt: requestIsoTimestampSchema.optional(),
  rowsMirrored: requestNonNegativeIntegerSchema.optional(),
  bytesMirrored: requestNonNegativeIntegerSchema.optional(),
  changesInserted: requestNonNegativeIntegerSchema.optional(),
  changesUpdated: requestNonNegativeIntegerSchema.optional(),
  changesDeleted: requestNonNegativeIntegerSchema.optional(),
  errorCode: requestIdSchema.optional(),
  errorMessage: requestTextSchema.optional(),
  security: dataConnectionMirrorSecuritySchema.optional(),
  diagnostics: z.array(requestTextSchema).max(10_000),
  provenance: requestStrictObject({
    provider: z.literal("source_mirror"),
    registryVersion: requestTextSchema.optional(),
    sourceSystem: requestRequiredTextSchema,
    schemaGovernance: dataConnectionMirrorSchemaGovernanceSchema.optional()
  })
});

const dataConnectionSourceMirrorCheckpointDrainRequestSchema: z.ZodType<DataConnectionSourceMirrorCheckpointDrainRequest> = requestStrictObject({
  limit: requestPositiveIntegerSchema.max(10_000).optional(),
  now: requestIsoTimestampSchema.optional(),
  dryRun: z.boolean().optional(),
  requestedBy: requestIdSchema.optional(),
  workerId: requestIdSchema.optional(),
  leaseDurationMs: requestPositiveIntegerSchema.optional()
});

const dataConnectionSourceMirrorCheckpointControlRequestSchema: z.ZodType<DataConnectionSourceMirrorCheckpointControlRequest> = requestStrictObject({
  action: z.enum(["pause", "cancel", "resume"]),
  reason: requestTextSchema.optional(),
  requestedBy: requestIdSchema.optional()
});

const dataConnectionMirrorSchemaReviewDecisionRequestSchema: z.ZodType<DataConnectionMirrorSchemaReviewDecisionRequest> = requestStrictObject({
  decision: z.enum(["approved", "rejected"]),
  decidedBy: requestIdSchema.optional(),
  reason: requestTextSchema.optional()
});

const SOURCE_MIRROR_STATUSES = new Set([
  "idle",
  "running",
  "healthy",
  "lagging",
  "failed",
  "paused"
]);

const SOURCE_MIRROR_RUN_STATUSES = new Set<DataConnectionSourceMirrorRunStatus>([
  "queued",
  "running",
  "completed",
  "failed",
  "canceled"
]);

const SOURCE_MIRROR_CHECKPOINT_STATUSES = new Set<DataConnectionSourceMirrorCheckpointStatus>([
  "ready",
  "running",
  "replay_required",
  "blocked",
  "paused"
]);

export interface DataConnectionSourceMirrorRouteContext {
  controller: DataConnectionRouteController;
  serviceScope: DataConnectionProjectScope;
  actor?: string;
}

export async function handleDataConnectionSourceMirrorRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: DataConnectionSourceMirrorRouteContext
): Promise<boolean> {
  const { controller, serviceScope, actor } = context;

  if (request.method === "GET" && url.pathname === "/api/data-connection/source-mirrors") {
    const limit = readPositiveIntegerQueryParam(url, "limit", 30);
    sendDataConnectionControllerJson(
      response,
      await controller.sourceMirrors(limit, dataConnectionSourceMirrorScopeFromUrl(url, serviceScope))
    );
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/source-mirror-health") {
    sendDataConnectionControllerJson(
      response,
      await controller.sourceMirrorHealth(dataConnectionSourceMirrorHealthScopeFromUrl(url, serviceScope))
    );
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/source-mirror-alerts") {
    sendDataConnectionControllerJson(
      response,
      await controller.sourceMirrorAlerts(dataConnectionSourceMirrorAlertScopeFromUrl(url, serviceScope))
    );
    return true;
  }

  if (request.method === "PUT" && url.pathname === "/api/data-connection/source-mirror-alert-subscription") {
    const body = await readJsonBodyWithSchema(request, dataConnectionSourceMirrorAlertSubscriptionUpsertRequestSchema);
    sendDataConnectionControllerJson(
      response,
      await controller.upsertSourceMirrorAlertSubscription(
        body,
        dataConnectionSourceMirrorAlertScopeFromUrl(url, serviceScope)
      )
    );
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/data-connection/source-mirror-alerts/reconcile") {
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    sendDataConnectionControllerJson(
      response,
      await controller.reconcileSourceMirrorAlert(dataConnectionSourceMirrorAlertScopeFromUrl(url, serviceScope))
    );
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/source-mirror-governance") {
    sendDataConnectionControllerJson(
      response,
      await controller.sourceMirrorGovernance(dataConnectionSourceMirrorGovernanceScopeFromUrl(url, serviceScope))
    );
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/source-mirror-runs") {
    const limit = readPositiveIntegerQueryParam(url, "limit", 30);
    sendDataConnectionControllerJson(
      response,
      await controller.sourceMirrorRuns(limit, dataConnectionSourceMirrorRunScopeFromUrl(url, serviceScope))
    );
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/data-connection/source-mirror-runs") {
    const body = await readJsonBodyWithSchema(request, dataConnectionSourceMirrorRunRecordSchema);
    sendDataConnectionControllerJson(response, await controller.recordSourceMirrorRun(body, serviceScope));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/source-mirror-checkpoints") {
    const limit = readPositiveIntegerQueryParam(url, "limit", 30);
    sendDataConnectionControllerJson(
      response,
      await controller.sourceMirrorCheckpoints(limit, dataConnectionSourceMirrorCheckpointScopeFromUrl(url, serviceScope))
    );
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/data-connection/source-mirror-checkpoints/drain") {
    const body = await readJsonBodyWithSchema(request, dataConnectionSourceMirrorCheckpointDrainRequestSchema);
    sendDataConnectionControllerJson(response, await controller.drainSourceMirrorCheckpoints({
      ...body,
      ...(actor ? { requestedBy: actor } : {})
    }, serviceScope));
    return true;
  }

  const sourceMirrorCheckpointControlMatch = matchRoutePath(
    url,
    "/api/data-connection/source-mirror-checkpoints/:checkpointId/control"
  );
  if (request.method === "POST" && sourceMirrorCheckpointControlMatch) {
    const body = await readJsonBodyWithSchema(request, dataConnectionSourceMirrorCheckpointControlRequestSchema);
    sendDataConnectionControllerJson(response, await controller.controlSourceMirrorCheckpoint(
      sourceMirrorCheckpointControlMatch.checkpointId,
      {
        ...body,
        ...(actor ? { requestedBy: actor } : {})
      },
      serviceScope
    ));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/mirror-schema-snapshots") {
    const limit = readPositiveIntegerQueryParam(url, "limit", 30);
    sendDataConnectionControllerJson(
      response,
      await controller.mirrorSchemaSnapshots(limit, dataConnectionMirrorSchemaSnapshotScopeFromUrl(url, serviceScope))
    );
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/mirror-schema-reviews") {
    const limit = readPositiveIntegerQueryParam(url, "limit", 30);
    sendDataConnectionControllerJson(
      response,
      await controller.mirrorSchemaReviews(limit, dataConnectionMirrorSchemaReviewScopeFromUrl(url, serviceScope))
    );
    return true;
  }

  const mirrorSchemaReviewDecisionMatch = matchRoutePath(
    url,
    "/api/data-connection/mirror-schema-reviews/:reviewId/decision"
  );
  if (request.method === "POST" && mirrorSchemaReviewDecisionMatch) {
    const body = await readJsonBodyWithSchema(request, dataConnectionMirrorSchemaReviewDecisionRequestSchema);
    sendDataConnectionControllerJson(response, await controller.decideMirrorSchemaReview(
      mirrorSchemaReviewDecisionMatch.reviewId,
      {
        ...body,
        ...(actor ? { decidedBy: actor } : {})
      },
      serviceScope
    ));
    return true;
  }

  return false;
}

export function dataConnectionMirrorSchemaReviewScopeFromUrl(
  url: URL,
  scope: DataConnectionProjectScope
) {
  const status = optionalQueryString(url, "status");
  const changeStatus = optionalQueryString(url, "changeStatus");
  const cursor = dataConnectionMirrorSchemaReviewCursorFromUrl(url);
  const mirrorId = optionalQueryString(url, "mirrorId");
  const sourceId = optionalQueryString(url, "sourceId");
  const sourceInstanceId = optionalQueryString(url, "sourceInstanceId");
  const targetDatasetId = optionalQueryString(url, "targetDatasetId");
  const targetObjectTypeId = optionalQueryString(url, "targetObjectTypeId");
  const datasetKernelRepairReviewId = optionalQueryString(url, "datasetKernelRepairReviewId");
  const schemaDigest = optionalQueryString(url, "schemaDigest");
  const fieldFingerprint = optionalQueryString(url, "fieldFingerprint");
  if (status && !MIRROR_SCHEMA_REVIEW_STATUSES.has(status as DataConnectionMirrorSchemaReviewStatus)) {
    throw new HttpRouteError(`unknown mirror schema review status: ${status}`, 400);
  }
  if (changeStatus && !MIRROR_SCHEMA_CHANGE_STATUSES.has(changeStatus as DataConnectionMirrorSchemaChangeStatus)) {
    throw new HttpRouteError(`unknown mirror schema change status: ${changeStatus}`, 400);
  }
  return {
    ...scope,
    ...(status ? { status: status as DataConnectionMirrorSchemaReviewStatus } : {}),
    ...(changeStatus ? { changeStatus: changeStatus as DataConnectionMirrorSchemaChangeStatus } : {}),
    ...(mirrorId ? { mirrorId } : {}),
    ...(sourceId ? { sourceId } : {}),
    ...(sourceInstanceId ? { sourceInstanceId } : {}),
    ...(targetDatasetId ? { targetDatasetId } : {}),
    ...(targetObjectTypeId ? { targetObjectTypeId } : {}),
    ...(datasetKernelRepairReviewId ? { datasetKernelRepairReviewId } : {}),
    ...(schemaDigest ? { schemaDigest } : {}),
    ...(fieldFingerprint ? { fieldFingerprint } : {}),
    ...(cursor ? { cursor } : {})
  };
}

function dataConnectionMirrorSchemaReviewCursorFromUrl(url: URL) {
  const requestedAt = optionalQueryString(url, "cursorReviewRequestedAt");
  const reviewId = optionalQueryString(url, "cursorReviewId");
  if (!requestedAt && !reviewId) return undefined;
  if (!requestedAt || !reviewId) {
    throw new HttpRouteError("cursorReviewRequestedAt and cursorReviewId must be provided together", 400);
  }
  return { requestedAt, reviewId };
}

function dataConnectionMirrorSchemaSnapshotScopeFromUrl(
  url: URL,
  scope: DataConnectionProjectScope
) {
  const mode = optionalQueryString(url, "mode");
  const changeStatus = optionalQueryString(url, "changeStatus");
  const cursor = dataConnectionMirrorSchemaSnapshotCursorFromUrl(url);
  if (mode && !SOURCE_MIRROR_MODES.has(mode as DataConnectionSourceMirrorMode)) {
    throw new HttpRouteError(`unknown source mirror mode: ${mode}`, 400);
  }
  if (changeStatus && !MIRROR_SCHEMA_CHANGE_STATUSES.has(changeStatus as DataConnectionMirrorSchemaChangeStatus)) {
    throw new HttpRouteError(`unknown mirror schema change status: ${changeStatus}`, 400);
  }
  return {
    ...scope,
    ...dataConnectionSourceMirrorFiltersFromUrl(url),
    ...optionalQueryStringProperty(url, "snapshotId"),
    ...optionalQueryStringProperty(url, "runId"),
    ...optionalQueryStringProperty(url, "fieldFingerprint"),
    ...(mode ? { mode: mode as DataConnectionSourceMirrorMode } : {}),
    ...(changeStatus ? { changeStatus: changeStatus as DataConnectionMirrorSchemaChangeStatus } : {}),
    ...(cursor ? { cursor } : {})
  };
}

function dataConnectionSourceMirrorScopeFromUrl(url: URL, scope: DataConnectionProjectScope) {
  const mode = optionalQueryString(url, "mode");
  const status = optionalQueryString(url, "status");
  const cursor = dataConnectionSourceMirrorCursorFromUrl(url);
  if (mode && !SOURCE_MIRROR_MODES.has(mode as DataConnectionSourceMirrorMode)) {
    throw new HttpRouteError(`unknown source mirror mode: ${mode}`, 400);
  }
  if (status && !SOURCE_MIRROR_STATUSES.has(status)) {
    throw new HttpRouteError(`unknown source mirror status: ${status}`, 400);
  }
  return {
    ...scope,
    ...dataConnectionSourceMirrorFiltersFromUrl(url),
    ...(mode ? { mode: mode as DataConnectionSourceMirrorMode } : {}),
    ...(status ? { status: status as DataConnectionSourceMirrorStatus } : {}),
    ...(cursor ? { cursor } : {})
  };
}

function dataConnectionSourceMirrorHealthScopeFromUrl(url: URL, scope: DataConnectionProjectScope) {
  const mode = optionalQueryString(url, "mode");
  if (mode && !SOURCE_MIRROR_MODES.has(mode as DataConnectionSourceMirrorMode)) {
    throw new HttpRouteError(`unknown source mirror mode: ${mode}`, 400);
  }
  const summaryScope = {
    ...scope,
    ...dataConnectionSourceMirrorFiltersFromUrl(url),
    ...(mode ? { mode: mode as DataConnectionSourceMirrorMode } : {}),
    staleAfterSeconds: readPositiveIntegerQueryParam(url, "staleAfterSeconds", 24 * 60 * 60, 30 * 24 * 60 * 60)
  };
  if (dataConnectionSourceMirrorSummaryScopeIsBounded(summaryScope)) return summaryScope;
  if (sourceMirrorSummaryGlobalRequested(url)) return { ...summaryScope, global: true };
  throw new HttpRouteError("source mirror summary requires bounded scope or global=true", 400);
}

function dataConnectionSourceMirrorGovernanceScopeFromUrl(url: URL, scope: DataConnectionProjectScope) {
  return dataConnectionSourceMirrorHealthScopeFromUrl(url, scope);
}

function dataConnectionSourceMirrorAlertScopeFromUrl(url: URL, scope: DataConnectionProjectScope) {
  const projectId = scope.projectId;
  const sourceId = optionalQueryString(url, "sourceId");
  if (!projectId) throw new HttpRouteError("source mirror alerts require projectId", 400);
  if (!sourceId) throw new HttpRouteError("source mirror alerts require sourceId", 400);
  return { ...scope, projectId, sourceId };
}

function dataConnectionSourceMirrorRunScopeFromUrl(url: URL, scope: DataConnectionProjectScope) {
  const mode = optionalQueryString(url, "mode");
  const status = optionalQueryString(url, "status");
  const cursor = dataConnectionSourceMirrorRunCursorFromUrl(url);
  if (mode && !SOURCE_MIRROR_MODES.has(mode as DataConnectionSourceMirrorMode)) {
    throw new HttpRouteError(`unknown source mirror mode: ${mode}`, 400);
  }
  if (status && !SOURCE_MIRROR_RUN_STATUSES.has(status as DataConnectionSourceMirrorRunStatus)) {
    throw new HttpRouteError(`unknown source mirror run status: ${status}`, 400);
  }
  return {
    ...scope,
    ...dataConnectionSourceMirrorFiltersFromUrl(url),
    ...optionalQueryStringProperty(url, "runId"),
    ...(mode ? { mode: mode as DataConnectionSourceMirrorMode } : {}),
    ...(status ? { status: status as DataConnectionSourceMirrorRunStatus } : {}),
    ...(cursor ? { cursor } : {})
  };
}

function dataConnectionSourceMirrorRunCursorFromUrl(url: URL) {
  const startedAt = optionalQueryString(url, "cursorMirrorRunStartedAt");
  const runId = optionalQueryString(url, "cursorMirrorRunId");
  if (!startedAt && !runId) return undefined;
  if (!startedAt || !runId) {
    throw new HttpRouteError("cursorMirrorRunStartedAt and cursorMirrorRunId must be provided together", 400);
  }
  return { startedAt, runId };
}

function dataConnectionSourceMirrorCheckpointScopeFromUrl(url: URL, scope: DataConnectionProjectScope) {
  const mode = optionalQueryString(url, "mode");
  const status = optionalQueryString(url, "status");
  const cursor = dataConnectionSourceMirrorCheckpointCursorFromUrl(url);
  if (mode && !SOURCE_MIRROR_MODES.has(mode as DataConnectionSourceMirrorMode)) {
    throw new HttpRouteError(`unknown source mirror mode: ${mode}`, 400);
  }
  if (status && !SOURCE_MIRROR_CHECKPOINT_STATUSES.has(status as DataConnectionSourceMirrorCheckpointStatus)) {
    throw new HttpRouteError(`unknown source mirror checkpoint status: ${status}`, 400);
  }
  return {
    ...scope,
    ...dataConnectionSourceMirrorFiltersFromUrl(url),
    ...optionalQueryStringProperty(url, "checkpointId"),
    ...(mode ? { mode: mode as DataConnectionSourceMirrorMode } : {}),
    ...(status ? { status: status as DataConnectionSourceMirrorCheckpointStatus } : {}),
    ...(cursor ? { cursor } : {})
  };
}

function dataConnectionSourceMirrorCheckpointCursorFromUrl(url: URL) {
  const dueAt = optionalQueryString(url, "cursorDueAt");
  const checkpointId = optionalQueryString(url, "cursorCheckpointId");
  if (!dueAt && !checkpointId) return undefined;
  if (!dueAt || !checkpointId) {
    throw new HttpRouteError("cursorDueAt and cursorCheckpointId must be provided together", 400);
  }
  return { dueAt, checkpointId };
}

function dataConnectionSourceMirrorCursorFromUrl(url: URL) {
  const updatedAt = optionalQueryString(url, "cursorUpdatedAt");
  const mirrorId = optionalQueryString(url, "cursorMirrorId");
  if (!updatedAt && !mirrorId) return undefined;
  if (!updatedAt || !mirrorId) {
    throw new HttpRouteError("cursorUpdatedAt and cursorMirrorId must be provided together", 400);
  }
  return { updatedAt, mirrorId };
}

function dataConnectionMirrorSchemaSnapshotCursorFromUrl(url: URL) {
  const recordedAt = optionalQueryString(url, "cursorRecordedAt");
  const snapshotId = optionalQueryString(url, "cursorSnapshotId");
  if (!recordedAt && !snapshotId) return undefined;
  if (!recordedAt || !snapshotId) {
    throw new HttpRouteError("cursorRecordedAt and cursorSnapshotId must be provided together", 400);
  }
  return { recordedAt, snapshotId };
}

function dataConnectionSourceMirrorFiltersFromUrl(url: URL) {
  return {
    ...optionalQueryStringProperty(url, "mirrorId"),
    ...optionalQueryStringProperty(url, "sourceId"),
    ...optionalQueryStringProperty(url, "sourceInstanceId"),
    ...optionalQueryStringProperty(url, "targetDatasetId"),
    ...optionalQueryStringProperty(url, "targetObjectTypeId"),
    ...optionalQueryStringProperty(url, "schemaDigest")
  };
}

export function dataConnectionSourceMirrorSummaryScopeIsBounded(scope: {
  projectId?: string;
  resourceId?: string;
  mirrorId?: string;
  sourceId?: string;
  sourceInstanceId?: string;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  schemaDigest?: string;
}): boolean {
  return Boolean(
    scope.projectId
      || scope.mirrorId
      || (scope.sourceId && scope.sourceInstanceId)
      || (scope.targetDatasetId && scope.targetObjectTypeId)
      || (scope.targetDatasetId && scope.schemaDigest)
  );
}

export function dataConnectionGlobalSourceMirrorSummaryRequested(
  url: URL,
  scope: DataConnectionProjectScope
): boolean {
  return !scope.projectId
    && dataConnectionSourceMirrorSummaryEndpoint(url)
    && sourceMirrorSummaryGlobalRequested(url);
}

export function dataConnectionProjectlessSourceMirrorSummaryRequested(
  url: URL,
  scope: DataConnectionProjectScope
): boolean {
  return dataConnectionGlobalSourceMirrorSummaryRequested(url, scope)
    || (
      !scope.projectId
      && dataConnectionSourceMirrorSummaryEndpoint(url)
      && dataConnectionProjectlessSourceMirrorSummaryScopeIsBounded(url)
    );
}

export function dataConnectionSourceMirrorSummaryRequiresExplicitScope(
  url: URL,
  scope: DataConnectionProjectScope
): boolean {
  if (!dataConnectionSourceMirrorSummaryEndpoint(url)) return false;
  return !dataConnectionSourceMirrorSummaryScopeIsBounded({
    ...scope,
    ...dataConnectionSourceMirrorFiltersFromUrl(url)
  }) && !sourceMirrorSummaryGlobalRequested(url);
}

function dataConnectionSourceMirrorSummaryEndpoint(url: URL): boolean {
  return url.pathname === "/api/data-connection/source-mirror-health"
    || url.pathname === "/api/data-connection/source-mirror-governance";
}

function dataConnectionProjectlessSourceMirrorSummaryScopeIsBounded(url: URL): boolean {
  const filters = dataConnectionSourceMirrorFiltersFromUrl(url);
  return Boolean(
    (filters.sourceId && filters.sourceInstanceId)
      || (filters.targetDatasetId && filters.targetObjectTypeId)
      || (filters.targetDatasetId && filters.schemaDigest)
  );
}

function sourceMirrorSummaryGlobalRequested(url: URL): boolean {
  const global = optionalBooleanQueryParam(url, "global");
  if (global === false) return false;
  return global === true || optionalQueryString(url, "scope") === "global";
}

function optionalQueryStringProperty(url: URL, name: string): Record<string, string> {
  const value = optionalQueryString(url, name);
  return value ? { [name]: value } : {};
}

function optionalBooleanQueryParam(url: URL, name: string): boolean | undefined {
  const value = optionalQueryString(url, name);
  if (!value) return undefined;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new HttpRouteError(`${name} must be true or false`, 400);
}

function optionalQueryString(url: URL, name: string): string | undefined {
  const value = url.searchParams.get(name);
  return value?.trim() || undefined;
}
