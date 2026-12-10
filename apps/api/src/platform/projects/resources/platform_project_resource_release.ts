import { randomUUID } from "node:crypto";
import type {
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalConsumeRequest,
  ControlPanelApprovalListQuery,
  ControlPanelApprovalRecord,
  ControlPanelApprovalResponse,
  ControlPanelApprovalsResponse
} from "#shared/control-panel";
import type { PlatformControlPanelApprovalConsumptionPlan } from "../../../core/runtime/platform_runtime_services.js";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectResourceReleaseCreateRequest,
  PlatformProjectResourceReleaseExecutionAction,
  PlatformProjectResourceReleaseExecutionRecord,
  PlatformProjectResourceReleaseIssue,
  PlatformProjectResourceReleaseListResponse,
  PlatformProjectResourceReleaseResponse,
  PlatformProjectResourceReleaseRollbackRecord,
  PlatformProjectResourceReleaseRollbackRequest,
  PlatformProjectResourceReleaseSnapshot,
  PlatformProjectResourceReleaseValidationRequest,
  PlatformProjectResourceReleaseValidationResponse
} from "#shared/projects";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../platform_project_contract.js";
import {
  PlatformPersistenceAdvisoryLockOverloadError,
  PlatformPersistenceAdvisoryLockTimeoutError
} from "../../../core/persistence/platform_persistence_advisory_lock.js";
import { mapWithConcurrency } from "../../../core/limits/platform_concurrency.js";

const RELEASE_APPROVAL_MODULE_ID = "resource-management";
const RELEASE_PAYLOAD_KIND = "platform_project_resource_release";
const RELEASE_ROLLBACK_PAYLOAD_KIND = "platform_project_resource_release_rollback";
const MAX_RELEASE_RESOURCES = 100;
export const PROJECT_RESOURCE_RELEASE_STATUS_READ_CONCURRENCY = 8;

interface ProjectResourceReleaseApprovalGateway {
  approvals(query?: ControlPanelApprovalListQuery): Promise<ControlPanelApprovalsResponse>;
  createApproval(request: ControlPanelApprovalCreateRequest): Promise<ControlPanelApprovalResponse>;
  planApprovalConsumption?(
    approvalId: string,
    request: ControlPanelApprovalConsumeRequest
  ): Promise<PlatformControlPanelApprovalConsumptionPlan>;
}

export interface PlatformProjectResourceReleaseContext {
  projects: PlatformProjectService;
  approvals: ProjectResourceReleaseApprovalGateway;
}

interface ResourceReleaseApprovalPayload {
  kind: typeof RELEASE_PAYLOAD_KIND;
  releaseId: string;
  projectId: string;
  requestedAt: string;
  snapshots: PlatformProjectResourceReleaseSnapshot[];
}

interface ResourceReleaseRollbackApprovalPayload {
  kind: typeof RELEASE_ROLLBACK_PAYLOAD_KIND;
  releaseId: string;
  projectId: string;
  requestedAt: string;
  reason?: string;
  snapshots: PlatformProjectResourceReleaseSnapshot[];
}

export class PlatformProjectResourceReleaseError extends Error {
  readonly details?: Record<string, unknown>;

  constructor(message: string, readonly status = 400, details?: Record<string, unknown>) {
    super(message);
    this.details = details;
  }
}

export async function validateProjectResourceRelease(
  context: PlatformProjectResourceReleaseContext,
  projectId: string,
  request: PlatformProjectResourceReleaseValidationRequest,
  access: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceReleaseValidationResponse> {
  const requestedResourceIds = releaseResourceIds(request.resourceIds);
  const selectedResourceIds = new Set(requestedResourceIds);
  const issues: PlatformProjectResourceReleaseIssue[] = duplicateResourceIssues(request.resourceIds);
  const resources = new Map<string, PlatformProjectResourceRecord>();

  for (const resourceId of requestedResourceIds) {
    const resource = await readReleaseResource(context.projects, projectId, resourceId, access);
    if (!resource) {
      issues.push({
        code: "resource_not_found",
        severity: "error",
        resourceId,
        message: `Project resource ${resourceId} was not found.`
      });
      continue;
    }
    resources.set(resourceId, resource);
    if (resource.status !== "draft") {
      issues.push({
        code: "resource_not_draft",
        severity: "error",
        resourceId,
        message: `Project resource ${resourceId} is ${resource.status}; only draft resources can enter a release.`
      });
    }
  }

  for (const resource of resources.values()) {
    for (const dependencyResourceId of dependencyResourceIds(resource)) {
      if (selectedResourceIds.has(dependencyResourceId)) continue;
      const dependency = await readReleaseResource(context.projects, projectId, dependencyResourceId, access);
      if (!dependency) {
        issues.push({
          code: "dependency_not_found",
          severity: "error",
          resourceId: resource.resourceId,
          dependencyResourceId,
          message: `Dependency ${dependencyResourceId} for ${resource.resourceId} was not found.`
        });
      } else if (dependency.status !== "active") {
        issues.push({
          code: "dependency_not_active",
          severity: "error",
          resourceId: resource.resourceId,
          dependencyResourceId,
          message: `Dependency ${dependencyResourceId} for ${resource.resourceId} is ${dependency.status}; include it in the release or activate it first.`
        });
      }
    }
  }

  const snapshots = requestedResourceIds
    .map((resourceId) => resources.get(resourceId))
    .filter((resource): resource is PlatformProjectResourceRecord => Boolean(resource))
    .map(resourceReleaseSnapshot);
  return {
    ok: true,
    kind: "platform_project_resource_release_validation",
    generatedAt: new Date().toISOString(),
    projectId,
    valid: !issues.some((issue) => issue.severity === "error"),
    snapshots,
    issues
  };
}

export async function requestProjectResourceRelease(
  context: PlatformProjectResourceReleaseContext,
  projectId: string,
  request: PlatformProjectResourceReleaseCreateRequest,
  access: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceReleaseResponse> {
  const validation = await validateProjectResourceRelease(context, projectId, request, access);
  if (!validation.valid) {
    throw new PlatformProjectResourceReleaseError("project resource release validation failed", 409, {
      projectId,
      issues: validation.issues,
      snapshots: validation.snapshots
    });
  }
  const releaseId = `release_${randomUUID()}`;
  const requestedAt = new Date().toISOString();
  const payload: ResourceReleaseApprovalPayload = {
    kind: RELEASE_PAYLOAD_KIND,
    releaseId,
    projectId,
    requestedAt,
    snapshots: validation.snapshots
  };
  const approval = await context.approvals.createApproval({
    moduleId: RELEASE_APPROVAL_MODULE_ID,
    title: textValue(request.title) ?? `Release ${validation.snapshots.length} project resources`,
    summary: textValue(request.summary) ?? `Promote a governed project resource bundle in ${projectId}.`,
    requestedBy: access.actor,
    notes: stringArray(request.notes),
    payload: payload as unknown as Record<string, unknown>
  });
  return releaseResponse(projectId, releaseId, approval.approval, validation.snapshots, validation.issues);
}

export async function listProjectResourceReleases(
  context: PlatformProjectResourceReleaseContext,
  projectId: string,
  access: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceReleaseListResponse> {
  const moduleApprovals = await listModuleApprovals(context.approvals);
  const approvals = moduleApprovals.filter((candidate) => Boolean(releaseApprovalPayload(candidate)));
  const rollbackApprovals = moduleApprovals.filter((candidate) => Boolean(releaseRollbackApprovalPayload(candidate)));
  const releases: PlatformProjectResourceReleaseResponse[] = [];
  for (const approval of approvals) {
    const payload = releaseApprovalPayload(approval);
    if (!payload || payload.projectId !== projectId) continue;
    const rollbackApproval = rollbackApprovals.find((candidate) => releaseRollbackApprovalPayload(candidate)?.releaseId === payload.releaseId);
    const rollback = rollbackApproval ? rollbackRecord(rollbackApproval, releaseRollbackApprovalPayload(rollbackApproval)!) : undefined;
    const response = releaseResponse(projectId, payload.releaseId, approval, payload.snapshots, [], rollback);
    const executions = await listReleaseExecutions(context.projects, projectId, payload.releaseId, access);
    if (executions.length) {
      response.executions = executions;
      const latestCommitted = executions.find((execution) => execution.outcome === "committed");
      if (latestCommitted) {
        response.transaction = {
          ...latestCommitted,
          outcome: "committed",
          committedAt: latestCommitted.completedAt
        };
      }
    }
    if (approval.status === "approved") {
      const current = await mapWithConcurrency(
        payload.snapshots,
        PROJECT_RESOURCE_RELEASE_STATUS_READ_CONCURRENCY,
        (snapshot) => readReleaseResource(context.projects, projectId, snapshot.resourceId, access)
      );
      if (current.length > 0 && current.every((resource) => resource && resourceAlreadyRolledBackFromRelease(resource, payload.releaseId))) {
        response.status = "rolled_back";
        if (response.rollback) response.rollback.status = "rolled_back";
      } else if (current.length > 0 && current.every((resource) => resource && resourceAlreadyPublishedByRelease(resource, payload.releaseId))) {
        response.status = "published";
      }
    }
    releases.push(response);
  }
  const executions = releases.flatMap((release) => release.executions ?? []);
  const latestCompletedAt = executions.reduce<string | undefined>((latest, execution) =>
    !latest || execution.completedAt > latest ? execution.completedAt : latest, undefined);
  return {
    ok: true,
    kind: "platform_project_resource_releases",
    generatedAt: new Date().toISOString(),
    projectId,
    total: releases.length,
    executionSummary: {
      total: executions.length,
      committed: executions.filter((execution) => execution.outcome === "committed").length,
      conflict: executions.filter((execution) => execution.outcome === "conflict").length,
      failed: executions.filter((execution) => execution.outcome === "failed").length,
      requiresReview: releases.filter((release) => {
        const latest = release.executions?.[0];
        return latest?.outcome === "conflict" || latest?.outcome === "failed";
      }).length,
      ...(latestCompletedAt ? { lastCompletedAt: latestCompletedAt } : {})
    },
    releases
  };
}

export async function requestProjectResourceReleaseRollback(
  context: PlatformProjectResourceReleaseContext,
  projectId: string,
  releaseId: string,
  request: PlatformProjectResourceReleaseRollbackRequest,
  access: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceReleaseResponse> {
  const releaseApproval = await findReleaseApproval(context.approvals, releaseId);
  const releasePayload = releaseApproval ? releaseApprovalPayload(releaseApproval) : null;
  if (!releaseApproval || !releasePayload || releasePayload.projectId !== projectId) {
    throw new PlatformProjectResourceReleaseError("project resource release not found", 404);
  }
  if (releaseApproval.status !== "approved") {
    throw new PlatformProjectResourceReleaseError("only an approved published release can be rolled back", 409, {
      issues: [releaseIssue("release_not_published", `Release ${releaseId} is not published.`)]
    });
  }
  const existing = (await listRollbackApprovals(context.approvals))
    .find((candidate) => releaseRollbackApprovalPayload(candidate)?.releaseId === releaseId && candidate.status !== "rejected");
  if (existing) {
    throw new PlatformProjectResourceReleaseError("project resource release rollback already requested", 409, {
      issues: [releaseIssue("rollback_already_requested", `Release ${releaseId} already has rollback approval ${existing.approvalId}.`)]
    });
  }

  const snapshots: PlatformProjectResourceReleaseSnapshot[] = [];
  const issues: PlatformProjectResourceReleaseIssue[] = [];
  for (const releasedSnapshot of releasePayload.snapshots) {
    const resource = await readReleaseResource(context.projects, projectId, releasedSnapshot.resourceId, access);
    if (!resource || !resourceAlreadyPublishedByRelease(resource, releaseId)) {
      issues.push(releaseIssue("resource_not_released", `Project resource ${releasedSnapshot.resourceId} is no longer owned by release ${releaseId}.`, releasedSnapshot.resourceId));
      continue;
    }
    snapshots.push(resourceReleaseSnapshot(resource));
  }
  await validateNoActiveDependents(context.projects, projectId, releasePayload.snapshots, access, issues);
  if (issues.length) {
    throw new PlatformProjectResourceReleaseError("project resource release rollback preflight failed", 409, { issues });
  }

  const requestedAt = new Date().toISOString();
  const reason = textValue(request.reason);
  const payload: ResourceReleaseRollbackApprovalPayload = {
    kind: RELEASE_ROLLBACK_PAYLOAD_KIND,
    releaseId,
    projectId,
    requestedAt,
    ...(reason ? { reason } : {}),
    snapshots
  };
  const approval = await context.approvals.createApproval({
    moduleId: RELEASE_APPROVAL_MODULE_ID,
    title: textValue(request.title) ?? `Rollback ${snapshots.length} project resources`,
    summary: textValue(request.summary) ?? reason ?? `Restore the governed resource bundle ${releaseId} to its pre-release status.`,
    requestedBy: access.actor,
    payload: payload as unknown as Record<string, unknown>
  });
  return releaseResponse(projectId, releaseId, releaseApproval, releasePayload.snapshots, [], rollbackRecord(approval.approval, payload));
}

export async function executeProjectResourceReleaseRollback(
  context: PlatformProjectResourceReleaseContext,
  projectId: string,
  releaseId: string,
  access: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceReleaseResponse> {
  return withProjectResourceReleaseLock(context.projects, projectId, releaseId, access, () =>
    executeProjectResourceReleaseRollbackUnlocked(context, projectId, releaseId, access)
  );
}

async function executeProjectResourceReleaseRollbackUnlocked(
  context: PlatformProjectResourceReleaseContext,
  projectId: string,
  releaseId: string,
  access: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceReleaseResponse> {
  const releaseApproval = await findReleaseApproval(context.approvals, releaseId);
  const releasePayload = releaseApproval ? releaseApprovalPayload(releaseApproval) : null;
  const rollbackApproval = (await listRollbackApprovals(context.approvals))
    .find((candidate) => releaseRollbackApprovalPayload(candidate)?.releaseId === releaseId);
  const rollbackPayload = rollbackApproval ? releaseRollbackApprovalPayload(rollbackApproval) : null;
  if (!releaseApproval || !releasePayload || !rollbackApproval || !rollbackPayload || releasePayload.projectId !== projectId || rollbackPayload.projectId !== projectId) {
    throw new PlatformProjectResourceReleaseError("project resource release rollback not found", 404);
  }
  if (rollbackApproval.status !== "approved") {
    throw new PlatformProjectResourceReleaseError("project resource release rollback approval is not approved", 409, {
      issues: [releaseIssue("approval_not_approved", `Rollback approval ${rollbackApproval.approvalId} is ${rollbackApproval.status}.`)]
    });
  }
  const approvalConsumption = await planReleaseApprovalConsumption(
    context.approvals,
    rollbackApproval,
    "project-resource-release.rollback",
    `${projectId}:${releaseId}:${rollbackApproval.approvalId}`,
    access.actor ?? "platform",
    { projectId, releaseId, action: "rollback" }
  );
  const executionAttempt = releaseExecutionAttempt(releaseId, "rollback", rollbackApproval.approvalId);

  const current = new Map<string, PlatformProjectResourceRecord>();
  const issues: PlatformProjectResourceReleaseIssue[] = [];
  for (const snapshot of rollbackPayload.snapshots) {
    const resource = await readReleaseResource(context.projects, projectId, snapshot.resourceId, access);
    if (!resource) {
      issues.push(releaseIssue("resource_not_found", `Project resource ${snapshot.resourceId} was not found.`, snapshot.resourceId));
      continue;
    }
    current.set(resource.resourceId, resource);
    if (resourceAlreadyRolledBackFromRelease(resource, releaseId)) continue;
    if (!resourceAlreadyPublishedByRelease(resource, releaseId)) {
      issues.push(releaseIssue("resource_not_released", `Project resource ${resource.resourceId} is no longer owned by release ${releaseId}.`, resource.resourceId));
    } else if (resource.status !== snapshot.status || resource.updatedAt !== snapshot.updatedAt) {
      issues.push(releaseIssue("resource_changed", `Project resource ${resource.resourceId} changed after rollback approval was requested.`, resource.resourceId));
    }
  }
  await validateNoActiveDependents(context.projects, projectId, releasePayload.snapshots, access, issues);
  if (issues.length) {
    await recordFailedReleaseExecution(
      context.projects,
      projectId,
      executionAttempt,
      rollbackPayload.snapshots.map((snapshot) => snapshot.resourceId),
      access,
      issues
    );
    throw new PlatformProjectResourceReleaseError("project resource release rollback preflight failed", 409, { issues });
  }

  const rolledBackAt = new Date().toISOString();
  const updates: Array<{ resourceId: string; request: { status: string; metadata: Record<string, unknown> } }> = [];
  for (const originalSnapshot of releasePayload.snapshots) {
    const resource = current.get(originalSnapshot.resourceId);
    if (!resource) continue;
    if (resourceAlreadyRolledBackFromRelease(resource, releaseId)) continue;
    const metadata = { ...(resource.metadata ?? {}) };
    const released = recordValue(metadata.platformRelease);
    delete metadata.platformRelease;
    const history = Array.isArray(metadata.platformReleaseHistory) ? [...metadata.platformReleaseHistory] : [];
    history.push({
      ...(released ?? {}),
      rollbackApprovalId: rollbackApproval.approvalId,
      rolledBackAt,
      rolledBackBy: access.actor ?? "platform"
    });
    metadata.platformReleaseHistory = history;
    metadata.platformRollback = {
      releaseId,
      approvalId: rollbackApproval.approvalId,
      rolledBackAt,
      rolledBackBy: access.actor ?? "platform",
      restoredStatus: originalSnapshot.status
    };
    updates.push({
      resourceId: resource.resourceId,
      request: { status: originalSnapshot.status, metadata }
    });
  }
  const transaction = await commitAtomicResourceUpdates(
    context.projects,
    projectId,
    updates,
    access,
    executionAttempt,
    approvalConsumption.operations
  );
  const updatedById = new Map(transaction.resources.map((resource) => [resource.resourceId, resource]));
  const resources = releasePayload.snapshots
    .map((snapshot) => updatedById.get(snapshot.resourceId) ?? current.get(snapshot.resourceId))
    .filter((resource): resource is PlatformProjectResourceRecord => Boolean(resource));
  const executionDetails = await releaseExecutionDetails(
    context.projects,
    projectId,
    releaseId,
    "rollback",
    access,
    transaction.receipt
  );
  return {
    ...releaseResponse(projectId, releaseId, releaseApproval, releasePayload.snapshots, [], {
      ...rollbackRecord(rollbackApproval, rollbackPayload),
      status: "rolled_back"
    }),
    status: "rolled_back",
    resources,
    ...executionDetails
  };
}

export async function publishProjectResourceRelease(
  context: PlatformProjectResourceReleaseContext,
  projectId: string,
  releaseId: string,
  access: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceReleaseResponse> {
  return withProjectResourceReleaseLock(context.projects, projectId, releaseId, access, () =>
    publishProjectResourceReleaseUnlocked(context, projectId, releaseId, access)
  );
}

async function publishProjectResourceReleaseUnlocked(
  context: PlatformProjectResourceReleaseContext,
  projectId: string,
  releaseId: string,
  access: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceReleaseResponse> {
  const approval = await findReleaseApproval(context.approvals, releaseId);
  const payload = approval ? releaseApprovalPayload(approval) : null;
  if (!approval || !payload || payload.projectId !== projectId) {
    throw new PlatformProjectResourceReleaseError("project resource release not found", 404);
  }
  if (approval.status !== "approved") {
    const issue: PlatformProjectResourceReleaseIssue = {
      code: "approval_not_approved",
      severity: "error",
      message: `Release approval ${approval.approvalId} is ${approval.status}.`
    };
    throw new PlatformProjectResourceReleaseError("project resource release approval is not approved", 409, { issues: [issue] });
  }
  const approvalConsumption = await planReleaseApprovalConsumption(
    context.approvals,
    approval,
    "project-resource-release.publish",
    `${projectId}:${releaseId}`,
    access.actor ?? "platform",
    { projectId, releaseId, action: "publish" }
  );
  const executionAttempt = releaseExecutionAttempt(releaseId, "publish", approval.approvalId);

  const current = new Map<string, PlatformProjectResourceRecord>();
  const issues: PlatformProjectResourceReleaseIssue[] = [];
  for (const snapshot of payload.snapshots) {
    const resource = await readReleaseResource(context.projects, projectId, snapshot.resourceId, access);
    if (!resource) {
      issues.push({
        code: "resource_not_found",
        severity: "error",
        resourceId: snapshot.resourceId,
        message: `Project resource ${snapshot.resourceId} was not found.`
      });
      continue;
    }
    current.set(resource.resourceId, resource);
    if (resourceAlreadyPublishedByRelease(resource, releaseId)) continue;
    if (resource.status !== snapshot.status || resource.updatedAt !== snapshot.updatedAt) {
      issues.push({
        code: "resource_changed",
        severity: "error",
        resourceId: resource.resourceId,
        message: `Project resource ${resource.resourceId} changed after release approval was requested.`
      });
    }
  }
  await validateApprovedReleaseDependencies(context.projects, projectId, payload.snapshots, current, access, issues);
  if (issues.some((issue) => issue.severity === "error")) {
    await recordFailedReleaseExecution(
      context.projects,
      projectId,
      executionAttempt,
      payload.snapshots.map((snapshot) => snapshot.resourceId),
      access,
      issues
    );
    throw new PlatformProjectResourceReleaseError("project resource release preflight failed", 409, { issues });
  }

  const releasedAt = new Date().toISOString();
  const updates: Array<{ resourceId: string; request: { status: string; metadata: Record<string, unknown> } }> = [];
  for (const snapshot of payload.snapshots) {
    const resource = current.get(snapshot.resourceId);
    if (!resource) continue;
    if (resourceAlreadyPublishedByRelease(resource, releaseId)) continue;
    updates.push({
      resourceId: resource.resourceId,
      request: {
        status: "active",
        metadata: {
        ...(resource.metadata ?? {}),
        platformRelease: {
          releaseId,
          approvalId: approval.approvalId,
          releasedAt,
          releasedBy: access.actor ?? "platform",
          sourceStatus: snapshot.status,
          sourceUpdatedAt: snapshot.updatedAt
        }
        }
      }
    });
  }
  const transaction = await commitAtomicResourceUpdates(
    context.projects,
    projectId,
    updates,
    access,
    executionAttempt,
    approvalConsumption.operations
  );
  const updatedById = new Map(transaction.resources.map((resource) => [resource.resourceId, resource]));
  const resources = payload.snapshots
    .map((snapshot) => updatedById.get(snapshot.resourceId) ?? current.get(snapshot.resourceId))
    .filter((resource): resource is PlatformProjectResourceRecord => Boolean(resource));
  const executionDetails = await releaseExecutionDetails(
    context.projects,
    projectId,
    releaseId,
    "publish",
    access,
    transaction.receipt
  );
  return {
    ...releaseResponse(projectId, releaseId, approval, payload.snapshots, []),
    status: "published",
    resources,
    ...executionDetails
  };
}

interface ReleaseExecutionAttempt {
  transactionId: string;
  releaseId: string;
  action: PlatformProjectResourceReleaseExecutionAction;
  approvalId: string;
  startedAt: string;
}

async function withProjectResourceReleaseLock<T>(
  projects: PlatformProjectService,
  projectId: string,
  releaseId: string,
  access: PlatformProjectAccessOptions,
  task: () => Promise<T>
): Promise<T> {
  if (!projects.withResourceReleaseLock) {
    throw new PlatformProjectResourceReleaseError("project resource release execution lock is unavailable", 503);
  }
  try {
    return await projects.withResourceReleaseLock(projectId, releaseId, task, access);
  } catch (error) {
    if (error instanceof PlatformPersistenceAdvisoryLockTimeoutError) {
      throw new PlatformProjectResourceReleaseError(
        "project resource release execution is busy; retry after the active execution finishes",
        503,
        {
          retryable: true,
          retryAfterMs: 1_000,
          waitedMs: error.waitedMs,
          issues: [releaseIssue(
            "execution_lock_timeout",
            "Another publish or rollback execution still owns this release. Retry after it finishes."
          )]
        }
      );
    }
    if (error instanceof PlatformPersistenceAdvisoryLockOverloadError) {
      throw new PlatformProjectResourceReleaseError(
        "project resource release execution queue is full; retry after current work drains",
        503,
        {
          retryable: true,
          retryAfterMs: 1_000,
          queueCapacity: error.queueCapacity,
          queued: error.queued,
          issues: [releaseIssue(
            "execution_lock_overloaded",
            "The release execution queue is at capacity. Retry after current work drains."
          )]
        }
      );
    }
    throw error;
  }
}

function releaseExecutionAttempt(
  releaseId: string,
  action: PlatformProjectResourceReleaseExecutionAction,
  approvalId: string
): ReleaseExecutionAttempt {
  return {
    transactionId: `release_tx_${randomUUID()}`,
    releaseId,
    action,
    approvalId,
    startedAt: new Date().toISOString()
  };
}

async function listReleaseExecutions(
  projects: PlatformProjectService,
  projectId: string,
  releaseId: string,
  access: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceReleaseExecutionRecord[]> {
  if (!projects.listResourceReleaseExecutions) return [];
  return projects.listResourceReleaseExecutions(projectId, releaseId, access);
}

async function releaseExecutionDetails(
  projects: PlatformProjectService,
  projectId: string,
  releaseId: string,
  action: PlatformProjectResourceReleaseExecutionAction,
  access: PlatformProjectAccessOptions,
  receipt?: PlatformProjectResourceReleaseResponse["transaction"]
): Promise<Pick<PlatformProjectResourceReleaseResponse, "transaction" | "executions">> {
  if (receipt) return { transaction: receipt, executions: [receipt] };
  const executions = await listReleaseExecutions(projects, projectId, releaseId, access);
  const committed = executions.find((execution) => execution.action === action && execution.outcome === "committed");
  if (!committed) return executions.length ? { executions } : {};
  return {
    executions,
    transaction: {
      ...committed,
      outcome: "committed",
      committedAt: committed.completedAt
    }
  };
}

async function recordFailedReleaseExecution(
  projects: PlatformProjectService,
  projectId: string,
  execution: ReleaseExecutionAttempt,
  resourceIds: string[],
  access: PlatformProjectAccessOptions,
  issues: PlatformProjectResourceReleaseIssue[] = [],
  error?: string,
  outcome: "conflict" | "failed" = issues.length ? "conflict" : "failed"
): Promise<void> {
  if (!projects.appendResourceReleaseExecution) return;
  const completedAt = new Date().toISOString();
  await projects.appendResourceReleaseExecution(projectId, {
    ...execution,
    projectId,
    outcome,
    mode: "atomic",
    actor: access.actor ?? "platform",
    resourceIds,
    resourceCount: resourceIds.length,
    operationCount: 0,
    completedAt,
    ...(issues.length ? { issues } : {}),
    ...(error ? { error } : {})
  }, access);
}

async function planReleaseApprovalConsumption(
  approvals: ProjectResourceReleaseApprovalGateway,
  approval: ControlPanelApprovalRecord,
  consumer: string,
  idempotencyKey: string,
  actor: string,
  evidence: Record<string, unknown>
): Promise<PlatformControlPanelApprovalConsumptionPlan> {
  if (!approvals.planApprovalConsumption) {
    throw new PlatformProjectResourceReleaseError(
      "project resource release approval transaction composition is unavailable",
      503
    );
  }
  return approvals.planApprovalConsumption(approval.approvalId, {
    consumer,
    idempotencyKey,
    actor,
    expectedUpdatedAt: approval.updatedAt,
    evidence
  });
}

async function commitAtomicResourceUpdates(
  projects: PlatformProjectService,
  projectId: string,
  updates: Array<{ resourceId: string; request: { status: string; metadata: Record<string, unknown> } }>,
  access: PlatformProjectAccessOptions,
  execution: ReleaseExecutionAttempt,
  additionalOperations: PlatformControlPanelApprovalConsumptionPlan["operations"] = []
): Promise<{
  resources: PlatformProjectResourceRecord[];
  receipt?: PlatformProjectResourceReleaseResponse["transaction"];
}> {
  if (!updates.length) return { resources: [] };
  if (!projects.updateResourcesAtomically) {
    await recordFailedReleaseExecution(
      projects,
      projectId,
      execution,
      updates.map((update) => update.resourceId),
      access,
      [],
      "atomic project resource update service is unavailable"
    );
    throw new PlatformProjectResourceReleaseError("atomic project resource update service is unavailable", 503);
  }
  let result: Awaited<ReturnType<NonNullable<PlatformProjectService["updateResourcesAtomically"]>>>;
  try {
    result = await projects.updateResourcesAtomically(projectId, updates, {
      ...access,
      execution,
      additionalOperations
    });
  } catch (error) {
    await recordFailedReleaseExecution(
      projects,
      projectId,
      execution,
      updates.map((update) => update.resourceId),
      access,
      [],
      error instanceof Error ? error.message : "atomic project resource update failed",
      errorStatus(error) === 409 ? "conflict" : "failed"
    );
    throw error;
  }
  if (!result.transaction) {
    throw new PlatformProjectResourceReleaseError("atomic project resource update did not persist an execution transaction", 503);
  }
  return {
    resources: result.resources,
    receipt: result.transaction
  };
}

async function validateApprovedReleaseDependencies(
  projects: PlatformProjectService,
  projectId: string,
  snapshots: PlatformProjectResourceReleaseSnapshot[],
  current: Map<string, PlatformProjectResourceRecord>,
  access: PlatformProjectAccessOptions,
  issues: PlatformProjectResourceReleaseIssue[]
): Promise<void> {
  const selected = new Set(snapshots.map((snapshot) => snapshot.resourceId));
  for (const snapshot of snapshots) {
    for (const dependencyResourceId of snapshot.dependencyResourceIds) {
      if (selected.has(dependencyResourceId)) continue;
      const dependency = current.get(dependencyResourceId)
        ?? await readReleaseResource(projects, projectId, dependencyResourceId, access);
      if (!dependency) {
        issues.push({
          code: "dependency_not_found",
          severity: "error",
          resourceId: snapshot.resourceId,
          dependencyResourceId,
          message: `Dependency ${dependencyResourceId} for ${snapshot.resourceId} was not found.`
        });
      } else if (dependency.status !== "active") {
        issues.push({
          code: "dependency_not_active",
          severity: "error",
          resourceId: snapshot.resourceId,
          dependencyResourceId,
          message: `Dependency ${dependencyResourceId} for ${snapshot.resourceId} is ${dependency.status}.`
        });
      }
    }
  }
}

async function findReleaseApproval(
  approvals: ProjectResourceReleaseApprovalGateway,
  releaseId: string
): Promise<ControlPanelApprovalRecord | null> {
  return (await listReleaseApprovals(approvals))
    .find((candidate) => releaseApprovalPayload(candidate)?.releaseId === releaseId) ?? null;
}

async function listReleaseApprovals(
  approvals: ProjectResourceReleaseApprovalGateway
): Promise<ControlPanelApprovalRecord[]> {
  return (await listModuleApprovals(approvals)).filter((candidate) => Boolean(releaseApprovalPayload(candidate)));
}

async function listRollbackApprovals(
  approvals: ProjectResourceReleaseApprovalGateway
): Promise<ControlPanelApprovalRecord[]> {
  return (await listModuleApprovals(approvals)).filter((candidate) => Boolean(releaseRollbackApprovalPayload(candidate)));
}

async function listModuleApprovals(
  approvals: ProjectResourceReleaseApprovalGateway
): Promise<ControlPanelApprovalRecord[]> {
  let cursor: ControlPanelApprovalListQuery["cursor"];
  const records: ControlPanelApprovalRecord[] = [];
  for (let pageIndex = 0; pageIndex < 100; pageIndex += 1) {
    const page = await approvals.approvals({
      moduleId: RELEASE_APPROVAL_MODULE_ID,
      limit: 100,
      ...(cursor ? { cursor } : {})
    });
    records.push(...page.items);
    if (!page.page.nextCursor) return records;
    cursor = page.page.nextCursor;
  }
  throw new PlatformProjectResourceReleaseError("project resource release approval pagination exceeded", 503);
}

function releaseRollbackApprovalPayload(approval: ControlPanelApprovalRecord): ResourceReleaseRollbackApprovalPayload | null {
  const payload = recordValue(approval.payload);
  if (payload?.kind !== RELEASE_ROLLBACK_PAYLOAD_KIND) return null;
  const releaseId = textValue(payload.releaseId);
  const projectId = textValue(payload.projectId);
  const requestedAt = textValue(payload.requestedAt);
  if (!releaseId || !projectId || !requestedAt || !Array.isArray(payload.snapshots)) return null;
  const snapshots = payload.snapshots.map(releaseSnapshotValue).filter((value): value is PlatformProjectResourceReleaseSnapshot => Boolean(value));
  if (snapshots.length !== payload.snapshots.length) return null;
  return {
    kind: RELEASE_ROLLBACK_PAYLOAD_KIND,
    releaseId,
    projectId,
    requestedAt,
    ...(textValue(payload.reason) ? { reason: textValue(payload.reason) } : {}),
    snapshots
  };
}

function releaseApprovalPayload(approval: ControlPanelApprovalRecord): ResourceReleaseApprovalPayload | null {
  const payload = recordValue(approval.payload);
  if (payload?.kind !== RELEASE_PAYLOAD_KIND) return null;
  const releaseId = textValue(payload.releaseId);
  const projectId = textValue(payload.projectId);
  const requestedAt = textValue(payload.requestedAt);
  if (!releaseId || !projectId || !requestedAt || !Array.isArray(payload.snapshots)) return null;
  const snapshots = payload.snapshots.map(releaseSnapshotValue).filter((value): value is PlatformProjectResourceReleaseSnapshot => Boolean(value));
  if (snapshots.length !== payload.snapshots.length) return null;
  return { kind: RELEASE_PAYLOAD_KIND, releaseId, projectId, requestedAt, snapshots };
}

function releaseSnapshotValue(value: unknown): PlatformProjectResourceReleaseSnapshot | null {
  const record = recordValue(value);
  const resourceId = textValue(record?.resourceId);
  const resourceType = textValue(record?.resourceType);
  const name = textValue(record?.name);
  const status = textValue(record?.status);
  const updatedAt = textValue(record?.updatedAt);
  if (!resourceId || !resourceType || !name || !updatedAt || !isResourceStatus(status)) return null;
  return {
    resourceId,
    resourceType,
    name,
    status,
    updatedAt,
    dependencyResourceIds: stringArray(record?.dependencyResourceIds)
  };
}

function releaseResponse(
  projectId: string,
  releaseId: string,
  approval: ControlPanelApprovalRecord,
  snapshots: PlatformProjectResourceReleaseSnapshot[],
  issues: PlatformProjectResourceReleaseIssue[],
  rollback?: PlatformProjectResourceReleaseRollbackRecord
): PlatformProjectResourceReleaseResponse {
  return {
    ok: true,
    kind: "platform_project_resource_release",
    generatedAt: new Date().toISOString(),
    releaseId,
    approvalId: approval.approvalId,
    projectId,
    status: approval.status,
    snapshots,
    issues,
    ...(rollback ? { rollback } : {})
  };
}

function rollbackRecord(
  approval: ControlPanelApprovalRecord,
  payload: ResourceReleaseRollbackApprovalPayload
): PlatformProjectResourceReleaseRollbackRecord {
  return {
    approvalId: approval.approvalId,
    status: approval.status,
    requestedAt: payload.requestedAt,
    ...(payload.reason ? { reason: payload.reason } : {})
  };
}

async function validateNoActiveDependents(
  projects: PlatformProjectService,
  projectId: string,
  releaseSnapshots: PlatformProjectResourceReleaseSnapshot[],
  access: PlatformProjectAccessOptions,
  issues: PlatformProjectResourceReleaseIssue[]
): Promise<void> {
  const rollbackIds = new Set(releaseSnapshots.map((snapshot) => snapshot.resourceId));
  const resources = await listAllProjectResources(projects, projectId, access);
  for (const resource of resources) {
    if (resource.status !== "active" || rollbackIds.has(resource.resourceId)) continue;
    for (const dependencyResourceId of dependencyResourceIds(resource)) {
      if (!rollbackIds.has(dependencyResourceId)) continue;
      issues.push({
        code: "active_dependent",
        severity: "error",
        resourceId: dependencyResourceId,
        dependencyResourceId: resource.resourceId,
        message: `Active project resource ${resource.resourceId} depends on ${dependencyResourceId}; include or retire the dependent before rollback.`
      });
    }
  }
}

async function listAllProjectResources(
  projects: PlatformProjectService,
  projectId: string,
  access: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceRecord[]> {
  let cursor: string | null | undefined;
  const resources: PlatformProjectResourceRecord[] = [];
  for (let pageIndex = 0; pageIndex < 100; pageIndex += 1) {
    const page = await projects.listResources(projectId, { limit: 100, ...(cursor ? { cursor } : {}), ...access });
    resources.push(...page.items);
    if (!page.page.nextCursor) return resources;
    cursor = page.page.nextCursor;
  }
  throw new PlatformProjectResourceReleaseError("project resource pagination exceeded", 503);
}

function releaseIssue(
  code: PlatformProjectResourceReleaseIssue["code"],
  message: string,
  resourceId?: string
): PlatformProjectResourceReleaseIssue {
  return { code, severity: "error", message, ...(resourceId ? { resourceId } : {}) };
}

async function readReleaseResource(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  access: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceRecord | null> {
  if (!projects.getResource) {
    throw new PlatformProjectResourceReleaseError("project resource lookup service is unavailable", 503);
  }
  try {
    return (await projects.getResource(projectId, resourceId, access)).resource;
  } catch (error) {
    if (errorStatus(error) === 404) return null;
    throw error;
  }
}

function releaseResourceIds(value: unknown): string[] {
  const ids = stringArray(value);
  if (!ids.length) throw new PlatformProjectResourceReleaseError("project resource release requires resourceIds", 400);
  if (ids.length > MAX_RELEASE_RESOURCES) {
    throw new PlatformProjectResourceReleaseError(`project resource release supports at most ${MAX_RELEASE_RESOURCES} resources`, 400);
  }
  return Array.from(new Set(ids));
}

function duplicateResourceIssues(value: unknown): PlatformProjectResourceReleaseIssue[] {
  const ids = stringArray(value);
  const seen = new Set<string>();
  const duplicateIds = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) duplicateIds.add(id);
    seen.add(id);
  }
  return Array.from(duplicateIds).map((resourceId) => ({
    code: "duplicate_resource",
    severity: "error",
    resourceId,
    message: `Project resource ${resourceId} appears more than once in the release.`
  }));
}

function dependencyResourceIds(resource: PlatformProjectResourceRecord): string[] {
  const metadata = resource.metadata ?? {};
  const values = [metadata.dependencyResourceIds, metadata.dependencies, metadata.dependsOn];
  const ids: string[] = [];
  for (const value of values) {
    if (!Array.isArray(value)) continue;
    for (const entry of value) {
      const id = textValue(entry) ?? textValue(recordValue(entry)?.resourceId);
      if (id && id !== resource.resourceId) ids.push(id);
    }
  }
  return Array.from(new Set(ids));
}

function resourceReleaseSnapshot(resource: PlatformProjectResourceRecord): PlatformProjectResourceReleaseSnapshot {
  return {
    resourceId: resource.resourceId,
    resourceType: resource.resourceType,
    name: resource.name,
    status: resource.status,
    updatedAt: resource.updatedAt,
    dependencyResourceIds: dependencyResourceIds(resource)
  };
}

function resourceAlreadyPublishedByRelease(resource: PlatformProjectResourceRecord, releaseId: string): boolean {
  return resource.status === "active"
    && textValue(recordValue(resource.metadata?.platformRelease)?.releaseId) === releaseId;
}

function resourceAlreadyRolledBackFromRelease(resource: PlatformProjectResourceRecord, releaseId: string): boolean {
  if (textValue(recordValue(resource.metadata?.platformRollback)?.releaseId) === releaseId) return true;
  const history = Array.isArray(resource.metadata?.platformReleaseHistory)
    ? resource.metadata.platformReleaseHistory
    : [];
  return history.some((entry) => {
    const record = recordValue(entry);
    return textValue(record?.releaseId) === releaseId && Boolean(textValue(record?.rolledBackAt));
  });
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map(textValue).filter((item): item is string => Boolean(item))
    : [];
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function errorStatus(error: unknown): number | undefined {
  return error && typeof error === "object" && "status" in error && typeof (error as { status?: unknown }).status === "number"
    ? (error as { status: number }).status
    : undefined;
}

function isResourceStatus(value: unknown): value is PlatformProjectResourceRecord["status"] {
  return value === "draft" || value === "active" || value === "archived" || value === "deleted";
}
