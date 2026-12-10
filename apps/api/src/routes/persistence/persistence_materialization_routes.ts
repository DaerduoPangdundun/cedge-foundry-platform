import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, readJsonBodyWithSchema } from "../../http/route_helpers.js";
import type {
  PlatformMaterializationJobKind,
  PlatformMaterializationJobRecord,
  PlatformMaterializationJobStatus,
  PlatformMaterializationJobTrigger,
  PlatformMaterializationPersistence,
  PlatformMaterializationTargetKind
} from "../../core/persistence/platform_materialization_persistence.js";
import type { PlatformMaterializationWorkerRunOptions } from "../../core/persistence/platform_materialization_worker.js";
import {
  listPlatformMaterializationFailureReviewStates,
  transitionPlatformMaterializationFailureReview,
  type PlatformMaterializationFailureResolution,
  type PlatformMaterializationFailureReviewAction,
  type PlatformMaterializationFailureReviewState
} from "../../core/persistence/platform_materialization_failure_review.js";
import type { PlatformAuthUser } from "../../platform/identity/platform_auth.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  enumValue,
  objectBody,
  optionalText,
  requirePersistenceAdminContext,
  requiredText,
  type PersistenceRouteContext
} from "./persistence_route_common.js";
import {
  materializationFailureReviewRequestBodySchema,
  materializationWorkerRunRequestBodySchema,
  projectionCompactRequestBodySchema,
  projectionRebuildRequestBodySchema,
  projectResourceCompactionRequestBodySchema
} from "./persistence_request_schemas.js";

const MATERIALIZATION_JOB_STATUSES: readonly PlatformMaterializationJobStatus[] = [
  "queued",
  "running",
  "succeeded",
  "failed",
  "canceled"
];

const MATERIALIZATION_JOB_KINDS: readonly PlatformMaterializationJobKind[] = [
  "object_export",
  "object_index_rebuild",
  "object_index_compaction",
  "workflow_lineage_rebuild",
  "workflow_lineage_compaction",
  "global_search_rebuild",
  "global_search_compaction",
  "resource_summary_rebuild",
  "resource_summary_compaction",
  "project_resource_compaction",
  "project_resource_blob_cleanup"
];

const MATERIALIZATION_TARGET_KINDS: readonly PlatformMaterializationTargetKind[] = [
  "object_type",
  "object_set",
  "projection",
  "project_resource",
  "global_search",
  "resource_summary",
  "workflow_lineage"
];

const MATERIALIZATION_JOB_TRIGGERS: readonly PlatformMaterializationJobTrigger[] = [
  "manual",
  "scheduled",
  "projection_lag",
  "retention",
  "api"
];

const PROJECTION_REBUILD_IDS = ["object-index", "workflow-lineage", "global-search", "resource-summary"] as const;
type ProjectionRebuildId = typeof PROJECTION_REBUILD_IDS[number];
const PROJECTION_COMPACT_IDS = ["object-index", "workflow-lineage", "global-search", "resource-summary"] as const;
type ProjectionCompactId = typeof PROJECTION_COMPACT_IDS[number];
const MATERIALIZATION_FAILURE_REVIEW_ACTIONS = ["claim", "resolve", "reopen"] as const;
const MATERIALIZATION_FAILURE_RESOLUTIONS = [
  "configuration_fixed",
  "not_actionable",
  "retry_scheduled",
  "superseded",
  "other"
] as const;

interface ProjectionRebuildRequest {
  namespace: string;
  projectionId: ProjectionRebuildId;
  projectId?: string;
  runtimeId?: string;
  priority?: number;
  trigger: PlatformMaterializationJobTrigger;
  reason?: string;
}

interface ProjectionCompactRequest {
  namespace: string;
  projectionId: ProjectionCompactId;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  priority?: number;
  trigger: PlatformMaterializationJobTrigger;
  reason?: string;
}

interface ProjectResourceCompactionRequest {
  namespace: string;
  projectId: string;
  resourceId: string;
  resourceType?: string;
  priority?: number;
  trigger: PlatformMaterializationJobTrigger;
  reason?: string;
}

interface MaterializationFailureReviewRequest {
  namespace: string;
  jobId: string;
  action: PlatformMaterializationFailureReviewAction;
  resolution?: PlatformMaterializationFailureResolution;
  reason?: string;
}

type MaterializationWorkerRunRequest = Pick<
  PlatformMaterializationWorkerRunOptions,
  "namespace" | "workerId" | "leaseMs" | "kinds" | "projectId"
>;

export async function handlePersistenceMaterializationRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: PersistenceRouteContext
): Promise<boolean> {
  const defaultNamespace = context.materializationNamespace ?? "foundry-platform";
  if (request.method === "POST" && url.pathname === "/api/runtime/persistence/projections/rebuild") {
    const { user, tenant } = await requirePersistenceAdminContext(
      request,
      context,
      "persistence projection rebuild requires platform admin permission"
    );
    if (!context.persistence.materializations) {
      throw new HttpRouteError("materialization persistence is not available", 503);
    }
    const generatedAt = new Date().toISOString();
    const body = readProjectionRebuildRequest(await readJsonBodyWithSchema(request, projectionRebuildRequestBodySchema), defaultNamespace);
    const job = projectionRebuildMaterializationJob(body, user, generatedAt);
    await context.persistence.materializations.upsertMaterializationJob(body.namespace, job, tenant);
    sendJson(response, {
      ok: true,
      kind: "platform_projection_rebuild_job",
      generatedAt,
      namespace: body.namespace,
      tenant,
      job
    }, 202);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/runtime/persistence/projections/compact") {
    const { user, tenant } = await requirePersistenceAdminContext(
      request,
      context,
      "persistence projection compact requires platform admin permission"
    );
    if (!context.persistence.materializations) {
      throw new HttpRouteError("materialization persistence is not available", 503);
    }
    const generatedAt = new Date().toISOString();
    const body = readProjectionCompactRequest(await readJsonBodyWithSchema(request, projectionCompactRequestBodySchema), defaultNamespace);
    const job = await enqueueMaintenanceJob(context.persistence.materializations, body.namespace,
      projectionCompactMaterializationJob(body, user, generatedAt), tenant);
    sendJson(response, {
      ok: true,
      kind: "platform_projection_compaction_job",
      generatedAt,
      namespace: body.namespace,
      tenant,
      job
    }, 202);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/runtime/persistence/project-resources/compact") {
    const { user, tenant } = await requirePersistenceAdminContext(
      request,
      context,
      "persistence project resource compaction requires platform admin permission"
    );
    if (!context.persistence.materializations) {
      throw new HttpRouteError("materialization persistence is not available", 503);
    }
    const generatedAt = new Date().toISOString();
    const body = readProjectResourceCompactionRequest(await readJsonBodyWithSchema(request, projectResourceCompactionRequestBodySchema), defaultNamespace);
    const job = await enqueueMaintenanceJob(context.persistence.materializations, body.namespace,
      projectResourceCompactionMaterializationJob(body, user, generatedAt), tenant);
    sendJson(response, {
      ok: true,
      kind: "platform_project_resource_compaction_job",
      generatedAt,
      namespace: body.namespace,
      tenant,
      job
    }, 202);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/runtime/persistence/materializations/worker/run") {
    const { tenant } = await requirePersistenceAdminContext(
      request,
      context,
      "persistence materialization worker run requires platform admin permission"
    );
    if (!context.materializationWorker) {
      throw new HttpRouteError("materialization worker is not available", 404);
    }
    const body = readMaterializationWorkerRunRequest(await readJsonBodyWithSchema(request, materializationWorkerRunRequestBodySchema), defaultNamespace);
    const result = await context.materializationWorker.runOnce({
      ...body,
      ...tenant
    });
    sendJson(response, result, result.ok ? 200 : 503);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/persistence/materializations") {
    const { tenant } = await requirePersistenceAdminContext(
      request,
      context,
      "persistence materialization jobs require platform admin permission"
    );
    const generatedAt = new Date().toISOString();
    const namespace = optionalText(url.searchParams.get("namespace")) ?? defaultNamespace;
    const filters = {
      status: enumSearchParam(url, "status", MATERIALIZATION_JOB_STATUSES),
      kind: enumSearchParam(url, "kind", MATERIALIZATION_JOB_KINDS),
      targetKind: enumSearchParam(url, "targetKind", MATERIALIZATION_TARGET_KINDS),
      projectId: optionalSearchParam(url, "projectId"),
      materializationId: optionalSearchParam(url, "materializationId"),
      limit: boundedLimit(url.searchParams.get("limit"), 100, 500),
      ...tenant
    };
    const [jobs, failureReviewStates] = await Promise.all([
      context.persistence.materializations
        ? context.persistence.materializations.listMaterializationJobs(namespace, filters)
        : [],
      listPlatformMaterializationFailureReviewStates(context.persistence, namespace, {
        ...tenant,
        limit: 500
      })
    ]);
    sendJson(response, {
      ok: true,
      kind: "platform_materialization_jobs",
      generatedAt,
      namespace,
      summary: summarizeMaterializationJobs(jobs, failureReviewStates),
      failureReviews: summarizeMaterializationFailureReviews(jobs, failureReviewStates),
      jobs
    });
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/runtime/persistence/materializations/failures/reviews/lifecycle") {
    const { user, tenant } = await requirePersistenceAdminContext(
      request,
      context,
      "persistence materialization failure review lifecycle requires platform admin permission"
    );
    if (!context.persistence.materializations) {
      throw new HttpRouteError("materialization persistence is not available", 404);
    }
    const body = readMaterializationFailureReviewRequest(await readJsonBodyWithSchema(request, materializationFailureReviewRequestBodySchema), defaultNamespace);
    const job = await context.persistence.materializations.getMaterializationJob(body.namespace, body.jobId, tenant);
    if (!job) throw new HttpRouteError("materialization job was not found", 404);
    const result = await transitionPlatformMaterializationFailureReview(context.persistence, {
      namespace: body.namespace,
      job,
      action: body.action,
      actor: user.userId || user.username || user.displayName,
      recordedAt: new Date().toISOString(),
      ...tenant,
      ...(body.resolution ? { resolution: body.resolution } : {}),
      ...(body.reason ? { reason: body.reason } : {})
    });
    sendJson(response, result);
    return true;
  }

  return false;
}

function readMaterializationFailureReviewRequest(input: unknown, defaultNamespace: string): MaterializationFailureReviewRequest {
  const body = objectBody(input);
  return {
    namespace: optionalText(body.namespace) ?? defaultNamespace,
    jobId: requiredText(body.jobId, "jobId is required"),
    action: enumValue(
      body.action,
      MATERIALIZATION_FAILURE_REVIEW_ACTIONS,
      "action must be claim, resolve, or reopen"
    ),
    resolution: optionalEnumValue(
      body.resolution,
      MATERIALIZATION_FAILURE_RESOLUTIONS,
      "resolution must be configuration_fixed, not_actionable, retry_scheduled, superseded, or other"
    ),
    reason: optionalText(body.reason)
  };
}

function readMaterializationWorkerRunRequest(input: unknown, defaultNamespace: string): MaterializationWorkerRunRequest {
  const body = objectBody(input);
  return {
    namespace: optionalText(body.namespace) ?? defaultNamespace,
    workerId: optionalText(body.workerId),
    leaseMs: optionalPositiveInteger(body.leaseMs, "leaseMs"),
    kinds: optionalEnumList(body.kinds, MATERIALIZATION_JOB_KINDS, "kinds contains an unsupported materialization job kind"),
    projectId: optionalText(body.projectId)
  };
}

function readProjectResourceCompactionRequest(input: unknown, defaultNamespace: string): ProjectResourceCompactionRequest {
  const body = objectBody(input);
  return {
    namespace: optionalText(body.namespace) ?? defaultNamespace,
    projectId: requiredText(body.projectId, "projectId is required"),
    resourceId: requiredText(body.resourceId, "resourceId is required"),
    resourceType: optionalText(body.resourceType),
    priority: optionalPriority(body.priority),
    trigger: enumValue(
      body.trigger,
      MATERIALIZATION_JOB_TRIGGERS,
      "trigger must be manual, scheduled, projection_lag, retention, or api",
      "manual"
    ),
    reason: optionalText(body.reason)
  };
}

function readProjectionCompactRequest(input: unknown, defaultNamespace: string): ProjectionCompactRequest {
  const body = objectBody(input);
  const projectionId = enumValue(
    body.projectionId,
    PROJECTION_COMPACT_IDS,
    "projectionId must be object-index, workflow-lineage, global-search, or resource-summary"
  );
  const projectId = optionalText(body.projectId);
  const resourceId = optionalText(body.resourceId);
  const resourceType = optionalText(body.resourceType);
  if (projectionId === "object-index" && (projectId || resourceId || resourceType)) {
    throw new HttpRouteError("object-index projection compaction does not accept project or resource scope", 400);
  }
  if (projectionId === "resource-summary" && (projectId || resourceId || resourceType)) {
    throw new HttpRouteError("resource-summary projection compaction does not accept project or resource scope", 400);
  }
  if (projectionId === "global-search" && (projectId || resourceId || resourceType)) {
    throw new HttpRouteError("global-search projection compaction does not accept project or resource scope", 400);
  }
  return {
    namespace: optionalText(body.namespace) ?? defaultNamespace,
    projectionId,
    projectId,
    resourceId,
    resourceType,
    priority: optionalPriority(body.priority),
    trigger: enumValue(
      body.trigger,
      MATERIALIZATION_JOB_TRIGGERS,
      "trigger must be manual, scheduled, projection_lag, retention, or api",
      "manual"
    ),
    reason: optionalText(body.reason)
  };
}

function readProjectionRebuildRequest(input: unknown, defaultNamespace: string): ProjectionRebuildRequest {
  const body = objectBody(input);
  const projectionId = enumValue(
    body.projectionId,
    PROJECTION_REBUILD_IDS,
    "projectionId must be object-index, workflow-lineage, global-search, or resource-summary"
  );
  const projectId = optionalText(body.projectId);
  const runtimeId = optionalText(body.runtimeId);
  if ((projectionId === "global-search" || projectionId === "object-index") && (projectId || runtimeId)) {
    throw new HttpRouteError(`${projectionId} projection rebuild does not accept project or runtime scope`, 400);
  }
  return {
    namespace: optionalText(body.namespace) ?? defaultNamespace,
    projectionId,
    projectId,
    runtimeId,
    priority: optionalPriority(body.priority),
    trigger: enumValue(
      body.trigger,
      MATERIALIZATION_JOB_TRIGGERS,
      "trigger must be manual, scheduled, projection_lag, retention, or api",
      "manual"
    ),
    reason: optionalText(body.reason)
  };
}

async function enqueueMaintenanceJob(
  materializations: PlatformMaterializationPersistence,
  namespace: string,
  job: PlatformMaterializationJobRecord,
  tenant: PlatformTenantScope
): Promise<PlatformMaterializationJobRecord> {
  if (materializations.enqueueMaintenanceJob) {
    return materializations.enqueueMaintenanceJob(namespace, job, tenant);
  }
  await materializations.upsertMaterializationJob(namespace, job, tenant);
  return job;
}

function projectResourceCompactionMaterializationJob(
  request: ProjectResourceCompactionRequest,
  user: PlatformAuthUser,
  generatedAt: string
): PlatformMaterializationJobRecord {
  const materializationId = `project-resource-files:project:${request.projectId}:resource:${request.resourceId}`;
  return {
    jobId: `${materializationId}:compact:${generatedAt}:${randomUUID()}`,
    materializationId,
    kind: "project_resource_compaction",
    status: "queued",
    target: {
      kind: "project_resource",
      stream: "project-resource-files",
      projectId: request.projectId,
      resourceId: request.resourceId,
      ...(request.resourceType ? { resourceType: request.resourceType } : {})
    },
    trigger: request.trigger,
    requestedAt: generatedAt,
    queuedAt: generatedAt,
    updatedAt: generatedAt,
    ...(request.priority !== undefined ? { priority: request.priority } : {}),
    createdBy: user.userId || user.username,
    output: {
      kind: "project_resource",
      projectId: request.projectId,
      resourceId: request.resourceId
    },
    progress: {
      phase: "queued",
      ...(request.reason ? { message: request.reason } : {})
    },
    ...(request.reason ? { diagnostics: [request.reason] } : {})
  };
}

function projectionCompactMaterializationJob(
  request: ProjectionCompactRequest,
  user: PlatformAuthUser,
  generatedAt: string
): PlatformMaterializationJobRecord {
  if (request.projectionId === "object-index") {
    const materializationId = "object-index:snapshots";
    return {
      jobId: `${materializationId}:compact:${generatedAt}:${randomUUID()}`,
      materializationId,
      kind: "object_index_compaction",
      status: "queued",
      target: {
        kind: "projection",
        projectionId: request.projectionId,
        stream: "objects"
      },
      trigger: request.trigger,
      requestedAt: generatedAt,
      queuedAt: generatedAt,
      updatedAt: generatedAt,
      ...(request.priority !== undefined ? { priority: request.priority } : {}),
      createdBy: user.userId || user.username,
      output: { kind: "projection" },
      progress: {
        phase: "queued",
        ...(request.reason ? { message: request.reason } : {})
      },
      ...(request.reason ? { diagnostics: [request.reason] } : {})
    };
  }
  if (request.projectionId === "resource-summary") {
    const materializationId = "resource-summary:global";
    return {
      jobId: `${materializationId}:compact:${generatedAt}:${randomUUID()}`,
      materializationId,
      kind: "resource_summary_compaction",
      status: "queued",
      target: {
        kind: "resource_summary",
        projectionId: request.projectionId,
        stream: "resource-management"
      },
      trigger: request.trigger,
      requestedAt: generatedAt,
      queuedAt: generatedAt,
      updatedAt: generatedAt,
      ...(request.priority !== undefined ? { priority: request.priority } : {}),
      createdBy: user.userId || user.username,
      output: { kind: "projection" },
      progress: {
        phase: "queued",
        ...(request.reason ? { message: request.reason } : {})
      },
      ...(request.reason ? { diagnostics: [request.reason] } : {})
    };
  }
  if (request.projectionId === "global-search") {
    const materializationId = "global-search:documents";
    return {
      jobId: `${materializationId}:compact:${generatedAt}:${randomUUID()}`,
      materializationId,
      kind: "global_search_compaction",
      status: "queued",
      target: {
        kind: "global_search",
        projectionId: request.projectionId,
        stream: "global-search"
      },
      trigger: request.trigger,
      requestedAt: generatedAt,
      queuedAt: generatedAt,
      updatedAt: generatedAt,
      ...(request.priority !== undefined ? { priority: request.priority } : {}),
      createdBy: user.userId || user.username,
      output: { kind: "projection" },
      progress: {
        phase: "queued",
        ...(request.reason ? { message: request.reason } : {})
      },
      ...(request.reason ? { diagnostics: [request.reason] } : {})
    };
  }
  const scopeParts = [
    request.projectId ? `project:${request.projectId}` : "project:all",
    request.resourceId ? `resource:${request.resourceId}` : "resource:all",
    request.resourceType ? `type:${request.resourceType}` : "type:all"
  ];
  const materializationId = `workflow-lineage:${scopeParts.join(":")}`;
  return {
    jobId: `${materializationId}:compact:${generatedAt}:${randomUUID()}`,
    materializationId,
    kind: "workflow_lineage_compaction",
    status: "queued",
    target: {
      kind: "workflow_lineage",
      projectionId: request.projectionId,
      stream: "workflow-lineage",
      ...(request.projectId ? { projectId: request.projectId } : {}),
      ...(request.resourceId ? { resourceId: request.resourceId } : {}),
      ...(request.resourceType ? { resourceType: request.resourceType } : {})
    },
    trigger: request.trigger,
    requestedAt: generatedAt,
    queuedAt: generatedAt,
    updatedAt: generatedAt,
    ...(request.priority !== undefined ? { priority: request.priority } : {}),
    createdBy: user.userId || user.username,
    output: { kind: "projection" },
    progress: {
      phase: "queued",
      ...(request.reason ? { message: request.reason } : {})
    },
    ...(request.reason ? { diagnostics: [request.reason] } : {})
  };
}

function projectionRebuildMaterializationJob(
  request: ProjectionRebuildRequest,
  user: PlatformAuthUser,
  generatedAt: string
): PlatformMaterializationJobRecord {
  const definition = projectionRebuildDefinition(request.projectionId);
  const scopeParts = [
    request.projectId ? `project:${request.projectId}` : "project:all",
    request.runtimeId ? `runtime:${request.runtimeId}` : "runtime:all"
  ];
  const materializationId = `${definition.materializationPrefix}:${scopeParts.join(":")}`;
  return {
    jobId: `${materializationId}:rebuild:${generatedAt}:${randomUUID()}`,
    materializationId,
    kind: definition.kind,
    status: "queued",
    target: {
      kind: definition.targetKind,
      projectionId: request.projectionId,
      stream: definition.stream,
      ...(request.projectId ? { projectId: request.projectId } : {}),
      ...(request.runtimeId ? { runtimeId: request.runtimeId } : {})
    },
    trigger: request.trigger,
    requestedAt: generatedAt,
    queuedAt: generatedAt,
    updatedAt: generatedAt,
    ...(request.priority !== undefined ? { priority: request.priority } : {}),
    createdBy: user.userId || user.username,
    output: { kind: "projection" },
    progress: {
      phase: "queued",
      ...(request.reason ? { message: request.reason } : {})
    },
    ...(request.reason ? { diagnostics: [request.reason] } : {})
  };
}

function projectionRebuildDefinition(projectionId: ProjectionRebuildId): {
  kind: PlatformMaterializationJobKind;
  targetKind: PlatformMaterializationTargetKind;
  stream: string;
  materializationPrefix: string;
} {
  if (projectionId === "workflow-lineage") {
    return {
      kind: "workflow_lineage_rebuild",
      targetKind: "workflow_lineage",
      stream: "workflow-lineage",
      materializationPrefix: "workflow-lineage"
    };
  }
  if (projectionId === "resource-summary") {
    return {
      kind: "resource_summary_rebuild",
      targetKind: "resource_summary",
      stream: "resource-management",
      materializationPrefix: "resource-summary"
    };
  }
  if (projectionId === "global-search") {
    return {
      kind: "global_search_rebuild",
      targetKind: "global_search",
      stream: "global-search",
      materializationPrefix: "global-search"
    };
  }
  return {
    kind: "object_index_rebuild",
    targetKind: "projection",
    stream: "objects",
    materializationPrefix: "object-index"
  };
}

function optionalPriority(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (!Number.isFinite(value)) {
    throw new HttpRouteError("priority must be a finite number", 400);
  }
  return Math.trunc(Number(value));
}

function optionalPositiveInteger(value: unknown, name: string): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new HttpRouteError(`${name} must be a positive integer`, 400);
  }
  return parsed;
}

function optionalEnumList<T extends string>(
  value: unknown,
  values: readonly T[],
  message: string
): T[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) {
    throw new HttpRouteError(message, 400);
  }
  const parsed = value.map((item) => enumValue(item, values, message));
  return parsed.length ? parsed : undefined;
}

function optionalEnumValue<T extends string>(
  value: unknown,
  values: readonly T[],
  message: string
): T | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return enumValue(value, values, message);
}

function optionalSearchParam(url: URL, name: string): string | undefined {
  return url.searchParams.get(name) || undefined;
}

function enumSearchParam<T extends string>(
  url: URL,
  name: string,
  values: readonly T[]
): T | undefined {
  const value = url.searchParams.get(name);
  if (!value) return undefined;
  return values.includes(value as T) ? value as T : undefined;
}

function boundedLimit(raw: string | null, defaultLimit: number, maxLimit: number): number {
  if (raw === null || raw.trim() === "") return defaultLimit;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return defaultLimit;
  return Math.max(1, Math.min(Math.floor(parsed), maxLimit));
}

function summarizeMaterializationJobs(
  jobs: PlatformMaterializationJobRecord[],
  failureReviewStates: PlatformMaterializationFailureReviewState[] = []
) {
  const summary: Record<PlatformMaterializationJobStatus | "jobs" | "unresolvedFailed" | "resolvedFailed", number> = {
    jobs: jobs.length,
    queued: 0,
    running: 0,
    succeeded: 0,
    failed: 0,
    canceled: 0,
    unresolvedFailed: 0,
    resolvedFailed: 0
  };
  const reviewsByJobId = new Map(failureReviewStates.map((state) => [state.jobId, state]));
  for (const job of jobs) {
    summary[job.status] += 1;
    if (job.status === "failed") {
      if (reviewsByJobId.get(job.jobId)?.status === "resolved") summary.resolvedFailed += 1;
      else summary.unresolvedFailed += 1;
    }
  }
  return summary;
}

function summarizeMaterializationFailureReviews(
  jobs: PlatformMaterializationJobRecord[],
  states: PlatformMaterializationFailureReviewState[]
) {
  const failedJobIds = new Set(jobs.filter((job) => job.status === "failed").map((job) => job.jobId));
  const relevantStates = states.filter((state) => failedJobIds.has(state.jobId));
  const statesByJobId = new Map(relevantStates.map((state) => [state.jobId, state]));
  const openJobIds = [...failedJobIds].filter((jobId) => !statesByJobId.has(jobId));
  return {
    kind: "platform_materialization_failure_review_inventory" as const,
    totalFailed: failedJobIds.size,
    open: openJobIds.length + relevantStates.filter((state) => state.status === "open").length,
    claimed: relevantStates.filter((state) => state.status === "claimed").length,
    resolved: relevantStates.filter((state) => state.status === "resolved").length,
    states: relevantStates,
    openJobIds
  };
}
