import { createHash, randomUUID } from "node:crypto";
import type {
  GovernedExternalTaskCancelRequest,
  GovernedExternalTaskAlertResponse,
  GovernedExternalTaskAlertThresholds,
  GovernedExternalTaskClaimRequest,
  GovernedExternalTaskClaimResponse,
  GovernedExternalTaskCompleteRequest,
  GovernedExternalTaskEnqueueRequest,
  GovernedExternalTaskEnqueueResponse,
  GovernedExternalTaskHeartbeatRequest,
  GovernedExternalTaskListResponse,
  GovernedExternalTaskRetryRequest,
  GovernedExternalTaskRunRecord,
  GovernedExternalTaskRunResponse,
  GovernedExternalTaskRunStatus,
  GovernedExternalTaskRouting,
  GovernedExternalTaskSchedulingPolicyRecord,
  GovernedExternalTaskWorkerHeartbeatRequest,
  GovernedExternalTaskWorkerHeartbeatResponse,
  GovernedExternalTaskWorkerDesiredState,
  GovernedExternalTaskWorkerLifecycleAuditResponse,
  GovernedExternalTaskWorkerLifecycleRequest,
  GovernedExternalTaskWorkerLifecycleResponse,
  GovernedExternalTaskWorkerRecord,
  GovernedExternalTaskWorkerRoutingBinding,
  GovernedExternalTaskWorkerResponse,
  GovernedExternalTaskWorkerStatus,
  PlatformPostgresBackupInventoryResponse
} from "#shared";
import type { WriteProposalRecord } from "#shared/actions";
import type { ControlPanelApprovalRecord } from "#shared/control-panel";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  GOVERNED_EXTERNAL_TASK_AREA,
  GOVERNED_EXTERNAL_TASK_RECORD_TYPE,
  GOVERNED_EXTERNAL_TASK_WORKER_RECORD_TYPE,
  PLATFORM_GOVERNED_EXTERNAL_TASK_MAX_CLAIM_TASKS,
  type PlatformGovernedExternalTaskPersistence,
  type PlatformGovernedExternalTaskRecord
} from "../../core/persistence/platform_governed_external_task_persistence.js";
import { reconcileGovernedExternalTaskAlerts } from "./governed_external_task_alerts.js";
import { readPlatformPostgresBackupInventory } from "./platform_postgres_backup_inventory.js";

export {
  GOVERNED_EXTERNAL_TASK_AREA,
  GOVERNED_EXTERNAL_TASK_RECORD_TYPE,
  GOVERNED_EXTERNAL_TASK_WORKER_RECORD_TYPE
} from "../../core/persistence/platform_governed_external_task_persistence.js";
const DEFAULT_LEASE_MS = 120_000;
const MIN_LEASE_MS = 30_000;
const MAX_LEASE_MS = 10 * 60_000;
const DEFAULT_TASK_MAX_CONCURRENT_RUNS = 1;
const DEFAULT_ALERT_THRESHOLDS: GovernedExternalTaskAlertThresholds = {
  workerHeartbeatStaleAfterMs: 120_000,
  queueAgeWarningMs: 15 * 60_000
};
export const GOVERNED_EXTERNAL_TASK_APPROVAL_CONSUMER = "governed-external-task";

export interface GovernedExternalTaskSchedulingPolicy {
  taskId: string;
  maxConcurrentRuns: number;
  claimEnabled?: boolean;
}

export type GovernedExternalTaskCompletionValidator = (
  run: GovernedExternalTaskRunRecord,
  request: GovernedExternalTaskCompleteRequest
) => void;

export interface GovernedExternalTaskService {
  list(limit?: number): Promise<GovernedExternalTaskListResponse>;
  listAlerts(limit?: number): Promise<GovernedExternalTaskAlertResponse>;
  postgresBackupInventory(): Promise<PlatformPostgresBackupInventoryResponse>;
  prepareEnqueue(request: GovernedExternalTaskEnqueueRequest): {
    requestDigest: string;
    consumptionKey: string;
  };
  enqueue(
    request: GovernedExternalTaskEnqueueRequest,
    context: { actor: string; approval: ControlPanelApprovalRecord }
  ): Promise<GovernedExternalTaskEnqueueResponse>;
  enqueueFromWriteProposal?(
    request: GovernedExternalTaskEnqueueRequest,
    context: { actor: string; proposal: WriteProposalRecord }
  ): Promise<GovernedExternalTaskEnqueueResponse>;
  claim(request: GovernedExternalTaskClaimRequest): Promise<GovernedExternalTaskClaimResponse>;
  heartbeat(runId: string, request: GovernedExternalTaskHeartbeatRequest): Promise<GovernedExternalTaskRunResponse>;
  complete(runId: string, request: GovernedExternalTaskCompleteRequest): Promise<GovernedExternalTaskRunResponse>;
  cancel(runId: string, request: GovernedExternalTaskCancelRequest, actor: string): Promise<GovernedExternalTaskRunResponse>;
  retry(runId: string, request: GovernedExternalTaskRetryRequest, actor: string): Promise<GovernedExternalTaskRunResponse>;
  heartbeatWorker(
    request: GovernedExternalTaskWorkerHeartbeatRequest,
    principalId: string
  ): Promise<GovernedExternalTaskWorkerHeartbeatResponse>;
  setWorkerLifecycle(
    workerId: string,
    request: GovernedExternalTaskWorkerLifecycleRequest,
    actor: string
  ): Promise<GovernedExternalTaskWorkerLifecycleResponse>;
  listWorkerLifecycleAudit(limit?: number, workerId?: string): Promise<GovernedExternalTaskWorkerLifecycleAuditResponse>;
  getWorker(workerId: string, principalId: string): Promise<GovernedExternalTaskWorkerResponse>;
  authorizeWorker(workerId: string, principalId: string, options?: { requireActive?: boolean }): Promise<void>;
}

export class GovernedExternalTaskServiceError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
    this.name = "GovernedExternalTaskServiceError";
  }
}

export function createGovernedExternalTaskService(options: {
  persistence: PlatformPersistenceService;
  namespace: string;
  schedulingPolicies?: GovernedExternalTaskSchedulingPolicy[];
  alertThresholds?: GovernedExternalTaskAlertThresholds;
  completionValidators?: Readonly<Record<string, GovernedExternalTaskCompletionValidator>>;
  appRoot?: string;
}): GovernedExternalTaskService {
  const { namespace } = options;
  const persistence = requireGovernedExternalTaskPersistence(options.persistence);
  const schedulingPolicies = normalizeSchedulingPolicies(options.schedulingPolicies ?? []);
  const registeredTaskIds = options.schedulingPolicies === undefined
    ? undefined
    : new Set(schedulingPolicies.keys());
  const claimEnabledTaskIds = options.schedulingPolicies === undefined
    ? undefined
    : new Set(options.schedulingPolicies.filter((policy) => policy.claimEnabled !== false).map((policy) => policy.taskId));
  const alertThresholds = options.alertThresholds ?? DEFAULT_ALERT_THRESHOLDS;
  const completionValidators = new Map(Object.entries(options.completionValidators ?? {}));
  return {
    list: async (limit = 100) => {
      const [runRecords, workerRecords] = await Promise.all([
        persistence.listRuns(namespace, {
          limit: boundedInteger(limit, 1, 500, 100)
        }),
        persistence.listWorkers(namespace)
      ]);
      const runs = runRecords.map((record) => record.payload);
      const workers = workerRecords.map((record) => workerPresence(record.payload, runs));
      return {
        ok: true,
        kind: "governed_external_task_runs",
        generatedAt: new Date().toISOString(),
        runs,
        summary: taskStatusSummary(runs),
        workers,
        workerSummary: workerStatusSummary(workers),
        workerLifecycleSummary: workerLifecycleSummary(workers),
        fleetCapacity: fleetCapacity(workers),
        schedulingPolicies: schedulingPolicyRecords(schedulingPolicies, runs, workers)
      };
    },
    listAlerts: async (limit = 50) => withTaskLock(persistence, "alerts", async () => {
      const [runRecords, workerRecords] = await Promise.all([
        persistence.listAllRuns(namespace),
        persistence.listWorkers(namespace)
      ]);
      const runs = runRecords.map((record) => record.payload);
      const workers = workerRecords.map((record) => workerPresence(record.payload, runs));
      return reconcileGovernedExternalTaskAlerts({ persistence, namespace, runs, workers, thresholds: alertThresholds, limit });
    }),
    postgresBackupInventory: async () => readPlatformPostgresBackupInventory(options.appRoot ?? process.cwd()),
    prepareEnqueue: (request) => {
      assertRegisteredTaskIds([requiredIdentifier(request.taskId, "taskId")], registeredTaskIds);
      return {
        requestDigest: governedExternalTaskRequestDigest(request),
        consumptionKey: governedExternalTaskApprovalConsumptionKey(request)
      };
    },
    enqueue: async (request, context) => withTaskLock(
      persistence,
      `enqueue:${request.taskId}:${request.idempotencyKey}`,
      async () => {
        assertRegisteredTaskIds([requiredIdentifier(request.taskId, "taskId")], registeredTaskIds);
        return enqueueTask(persistence, namespace, request, {
          requestedBy: context.actor,
          approvedBy: validateApproval(
            request.taskId,
            request.approvalId,
            context.approval,
            context.actor,
            request.idempotencyKey,
            governedExternalTaskRequestDigest(request),
            governedExternalTaskApprovalConsumptionKey(request)
          ),
          approvalSource: "control_panel"
        }, registeredTaskIds);
      }
    ),
    enqueueFromWriteProposal: async (request, context) => withTaskLock(
      persistence,
      `enqueue:${request.taskId}:${request.idempotencyKey}`,
      async () => {
        assertRegisteredTaskIds([requiredIdentifier(request.taskId, "taskId")], registeredTaskIds);
        return enqueueTask(persistence, namespace, request, {
          requestedBy: context.actor,
          approvedBy: validateWriteProposalApproval(request, context.proposal, context.actor),
          approvalSource: "write_proposal"
        }, registeredTaskIds);
      }
    ),
    claim: async (request) => claimTask(
      persistence,
      namespace,
      request,
      schedulingPolicies,
      registeredTaskIds,
      claimEnabledTaskIds
    ),
    heartbeat: async (runId, request) => withTaskLock(
      persistence,
      `run:${runId}`,
      async () => heartbeatTask(persistence, namespace, runId, request)
    ),
    complete: async (runId, request) => withTaskLock(
      persistence,
      `run:${runId}`,
      async () => completeTask(persistence, namespace, runId, request, completionValidators)
    ),
    cancel: async (runId, request, actor) => withTaskLock(
      persistence,
      `run:${runId}`,
      async () => cancelTask(persistence, namespace, runId, request, actor)
    ),
    retry: async (runId, request, actor) => withTaskLock(
      persistence,
      `run:${runId}`,
      async () => retryTask(persistence, namespace, runId, request, actor)
    ),
    heartbeatWorker: async (request, principalId) => withTaskLock(
      persistence,
      `worker:${request.workerId}`,
      async () => heartbeatWorker(persistence, namespace, request, principalId, registeredTaskIds, claimEnabledTaskIds)
    ),
    setWorkerLifecycle: async (workerId, request, actor) => withTaskLock(
      persistence,
      `worker:${workerId}`,
      async () => setWorkerLifecycle(persistence, namespace, workerId, request, actor)
    ),
    listWorkerLifecycleAudit: async (limit = 50, workerId) => listWorkerLifecycleAudit(
      persistence,
      namespace,
      limit,
      workerId
    ),
    getWorker: async (workerId, principalId) => getWorker(persistence, namespace, workerId, principalId),
    authorizeWorker: async (workerId, principalId, authorizeOptions) => authorizeWorker(
      persistence,
      namespace,
      workerId,
      principalId,
      authorizeOptions
    )
  };
}

async function heartbeatWorker(
  persistence: PlatformGovernedExternalTaskPersistence,
  namespace: string,
  request: GovernedExternalTaskWorkerHeartbeatRequest,
  principalId: string,
  registeredTaskIds?: ReadonlySet<string>,
  claimEnabledTaskIds?: ReadonlySet<string>
): Promise<GovernedExternalTaskWorkerHeartbeatResponse> {
  const workerId = requiredIdentifier(request.workerId, "workerId");
  const authenticatedPrincipalId = requiredIdentifier(principalId, "principalId");
  const supportedTaskIds = normalizeSupportedTaskIds(request.supportedTaskIds);
  assertRegisteredTaskIds(supportedTaskIds, registeredTaskIds);
  assertClaimEnabledTaskIds(supportedTaskIds, claimEnabledTaskIds);
  const startedAt = requiredIsoDate(request.startedAt, "startedAt");
  const now = new Date().toISOString();
  const current = await persistence.getWorker(namespace, workerId);
  if (current && !sameActor(current.payload.principalId, authenticatedPrincipalId)) {
    throw new GovernedExternalTaskServiceError("Governed task worker is registered to a different principal", 403);
  }
  const worker: GovernedExternalTaskWorkerRecord = {
    kind: "governed_external_task_worker",
    workerId,
    principalId: authenticatedPrincipalId,
    status: "online",
    desiredState: current?.payload.desiredState ?? "active",
    supportedTaskIds,
    routingBindings: current?.payload.routingBindings ?? [],
    startedAt,
    lastHeartbeatAt: now,
    offlineAfterMs: boundedInteger(request.offlineAfterMs, 30_000, 15 * 60_000, 60_000),
    capacity: 1,
    activeRunCount: 0,
    availableCapacity: 1,
    ...(request.version ? { version: boundedText(request.version, 100) } : {}),
    ...(request.hostname ? { hostname: boundedText(request.hostname, 255) } : {}),
    ...(request.processId !== undefined ? { processId: boundedInteger(request.processId, 1, 2_147_483_647, 1) } : {}),
    ...(current?.payload.lifecycleChangedAt ? { lifecycleChangedAt: current.payload.lifecycleChangedAt } : {}),
    ...(current?.payload.lifecycleChangedBy ? { lifecycleChangedBy: current.payload.lifecycleChangedBy } : {}),
    ...(current?.payload.lifecycleReason ? { lifecycleReason: current.payload.lifecycleReason } : {})
  };
  const record: PlatformGovernedExternalTaskRecord<GovernedExternalTaskWorkerRecord> = {
    recordId: workerId,
    payload: worker,
    createdAt: current?.createdAt ?? now,
    updatedAt: now
  };
  await persistence.commit(namespace, [{
    kind: "worker.upsert",
    record,
    ...(current ? { expected: { updatedAt: current.updatedAt } } : {})
  }, {
    kind: "event.append",
    event: {
      eventType: current ? "governed_external_task.worker_heartbeat" : "governed_external_task.worker_registered",
      recordId: workerId,
      payload: { workerId, principalId: authenticatedPrincipalId, supportedTaskIds }
    }
  }]);
  return {
    ok: true,
    kind: "governed_external_task_worker_heartbeat",
    generatedAt: now,
    worker
  };
}

async function getWorker(
  persistence: PlatformGovernedExternalTaskPersistence,
  namespace: string,
  workerId: string,
  principalId: string
): Promise<GovernedExternalTaskWorkerResponse> {
  const id = requiredIdentifier(workerId, "workerId");
  const principal = requiredIdentifier(principalId, "principalId");
  const [record, activeRuns] = await Promise.all([
    persistence.getWorker(namespace, id),
    persistence.listRuns(namespace, {
      limit: 5,
      payloadTextFilters: [
        { path: ["workerId"], equals: id },
        { path: ["status"], equals: "running" }
      ]
    })
  ]);
  if (!record) throw new GovernedExternalTaskServiceError("Governed task worker is not registered", 404);
  if (!sameActor(record.payload.principalId, principal)) {
    throw new GovernedExternalTaskServiceError("Governed task worker is registered to a different principal", 403);
  }
  return {
    ok: true,
    kind: "governed_external_task_worker",
    generatedAt: new Date().toISOString(),
    worker: workerPresence(record.payload, activeRuns.map((run) => run.payload))
  };
}

async function setWorkerLifecycle(
  persistence: PlatformGovernedExternalTaskPersistence,
  namespace: string,
  workerId: string,
  request: GovernedExternalTaskWorkerLifecycleRequest,
  actor: string
): Promise<GovernedExternalTaskWorkerLifecycleResponse> {
  const id = requiredIdentifier(workerId, "workerId");
  const desiredState = workerDesiredState(request.desiredState);
  const changedBy = requiredText(actor, "actor", 200);
  const reason = requiredText(request.reason, "reason", 1_000);
  const current = await persistence.getWorker(namespace, id);
  if (!current) throw new GovernedExternalTaskServiceError("Governed task worker is not registered", 404);
  const now = new Date().toISOString();
  const routingBindings = request.routingBindings === undefined
    ? current.payload.routingBindings ?? []
    : normalizeRoutingBindings(request.routingBindings);
  const worker = workerPresence({
    ...current.payload,
    desiredState,
    routingBindings,
    lifecycleChangedAt: now,
    lifecycleChangedBy: changedBy,
    lifecycleReason: reason
  }, [], Date.now());
  const record: PlatformGovernedExternalTaskRecord<GovernedExternalTaskWorkerRecord> = {
    ...current,
    payload: worker,
    updatedAt: now
  };
  await persistence.commit(namespace, [{
    kind: "worker.upsert",
    record,
    expected: { updatedAt: current.updatedAt }
  }, {
    kind: "event.append",
    event: {
      eventType: "governed_external_task.worker_lifecycle_changed",
      recordId: id,
      payload: {
        workerId: id,
        previousState: current.payload.desiredState ?? "active",
        nextState: desiredState,
        desiredState,
        changedBy,
        reason,
        routingBindings
      }
    }
  }]);
  return {
    ok: true,
    kind: "governed_external_task_worker_lifecycle",
    generatedAt: now,
    worker
  };
}

async function listWorkerLifecycleAudit(
  persistence: PlatformGovernedExternalTaskPersistence,
  namespace: string,
  limit: number,
  workerId?: string
): Promise<GovernedExternalTaskWorkerLifecycleAuditResponse> {
  const events = await persistence.listEvents(namespace, {
    eventTypes: ["governed_external_task.worker_lifecycle_changed"],
    ...(workerId ? { recordId: requiredIdentifier(workerId, "workerId") } : {}),
    limit: boundedInteger(limit, 1, 500, 50)
  });
  return {
    ok: true,
    kind: "governed_external_task_worker_lifecycle_audit",
    generatedAt: new Date().toISOString(),
    events: events.map((event) => {
      const payload = event.payload as Record<string, unknown>;
      const nextState = workerDesiredState(String(payload.nextState ?? payload.desiredState ?? ""));
      const previousState = optionalWorkerDesiredState(payload.previousState);
      return {
        eventId: event.eventId,
        workerId: requiredIdentifier(String(payload.workerId ?? event.recordId ?? ""), "workerId"),
        ...(previousState ? { previousState } : {}),
        nextState,
        changedBy: requiredText(String(payload.changedBy ?? "unknown"), "changedBy", 200),
        reason: requiredText(String(payload.reason ?? "No reason recorded"), "reason", 1_000),
        changedAt: event.createdAt
      };
    })
  };
}

async function authorizeWorker(
  persistence: PlatformGovernedExternalTaskPersistence,
  namespace: string,
  workerId: string,
  principalId: string,
  options: { requireActive?: boolean } = {}
): Promise<void> {
  const id = requiredIdentifier(workerId, "workerId");
  const principal = requiredIdentifier(principalId, "principalId");
  const record = await persistence.getWorker(namespace, id);
  if (!record) throw new GovernedExternalTaskServiceError("Governed task worker must register before claiming work", 409);
  if (!sameActor(record.payload.principalId, principal)) {
    throw new GovernedExternalTaskServiceError("Governed task worker is registered to a different principal", 403);
  }
  if (workerPresence(record.payload, []).status !== "online") {
    throw new GovernedExternalTaskServiceError("Governed task worker heartbeat is offline", 409);
  }
  if (options.requireActive && (record.payload.desiredState ?? "active") !== "active") {
    throw new GovernedExternalTaskServiceError("Governed task worker is not active", 409);
  }
}

async function enqueueTask(
  persistence: PlatformGovernedExternalTaskPersistence,
  namespace: string,
  request: GovernedExternalTaskEnqueueRequest,
  context: {
    requestedBy: string;
    approvedBy: string;
    approvalSource: "control_panel" | "write_proposal";
  },
  registeredTaskIds?: ReadonlySet<string>
): Promise<GovernedExternalTaskEnqueueResponse> {
  const taskId = requiredIdentifier(request.taskId, "taskId");
  const idempotencyKey = requiredText(request.idempotencyKey, "idempotencyKey", 200);
  assertRegisteredTaskIds([taskId], registeredTaskIds);
  const requestDigest = governedExternalTaskRequestDigest(request);
  const existing = await persistence.listRuns(namespace, {
    limit: 2,
    payloadTextFilters: [
      { path: ["taskId"], equals: taskId },
      { path: ["idempotencyKey"], equals: idempotencyKey }
    ]
  });
  if (existing[0]) {
    if (existing[0].payload.requestDigest !== requestDigest) {
      throw new GovernedExternalTaskServiceError("Governed task idempotency key is already bound to different immutable parameters", 409);
    }
    return enqueueResponse(existing[0].payload, false);
  }
  const now = new Date().toISOString();
  const run: GovernedExternalTaskRunRecord = {
    kind: "governed_external_task_run",
    runId: `task_run_${randomUUID()}`,
    taskId,
    idempotencyKey,
    approvalId: requiredIdentifier(request.approvalId, "approvalId"),
    approvalSource: context.approvalSource,
    status: "queued",
    requestedBy: requiredText(context.requestedBy, "actor", 200),
    approvedBy: requiredText(context.approvedBy, "approval reviewer", 200),
    parameters: recordPayload(request.parameters),
    ...(request.routing ? { routing: normalizeTaskRouting(request.routing) } : {}),
    requestDigest,
    attempt: 0,
    maxAttempts: boundedInteger(request.maxAttempts, 1, 5, 1),
    createdAt: now,
    updatedAt: now,
    queuedAt: now
  };
  await persistTransition(persistence, namespace, null, run, "governed_external_task.queued");
  return enqueueResponse(run, true);
}

async function claimTask(
  persistence: PlatformGovernedExternalTaskPersistence,
  namespace: string,
  request: GovernedExternalTaskClaimRequest,
  schedulingPolicies: Map<string, number>,
  registeredTaskIds?: ReadonlySet<string>,
  claimEnabledTaskIds?: ReadonlySet<string>
): Promise<GovernedExternalTaskClaimResponse> {
  const workerId = requiredIdentifier(request.workerId, "workerId");
  const supportedTaskIds = normalizeSupportedTaskIds(request.supportedTaskIds);
  assertRegisteredTaskIds(supportedTaskIds, registeredTaskIds);
  assertClaimEnabledTaskIds(supportedTaskIds, claimEnabledTaskIds);
  const registeredWorker = await persistence.getWorker(namespace, workerId);
  if (registeredWorker) {
    const unregisteredCapabilities = supportedTaskIds.filter(
      (taskId) => !registeredWorker.payload.supportedTaskIds.includes(taskId)
    );
    if (unregisteredCapabilities.length) {
      throw new GovernedExternalTaskServiceError(
        `Governed task claim exceeds the worker's registered capabilities: ${unregisteredCapabilities.join(", ")}`,
        403
      );
    }
  }
  const now = new Date().toISOString();
  const claimed = await persistence.claimNextRun(namespace, {
    workerId,
    supportedTaskIds,
    routingBindings: normalizeRoutingBindings(registeredWorker?.payload.routingBindings ?? []),
    taskConcurrency: supportedTaskIds.map((taskId) => ({
      taskId,
      maxConcurrentRuns: taskConcurrencyLimit(schedulingPolicies, taskId)
    })),
    leaseMs: boundedInteger(request.leaseMs, MIN_LEASE_MS, MAX_LEASE_MS, DEFAULT_LEASE_MS),
    now
  });
  return claimResponse(claimed?.payload ?? null);
}

async function heartbeatTask(
  persistence: PlatformGovernedExternalTaskPersistence,
  namespace: string,
  runId: string,
  request: GovernedExternalTaskHeartbeatRequest
): Promise<GovernedExternalTaskRunResponse> {
  const record = await requireTaskRecord(persistence, namespace, runId);
  assertLeaseOwner(record.payload, request.workerId, request.leaseToken);
  const now = new Date();
  if (leaseExpired(record.payload, now)) throw new GovernedExternalTaskServiceError("Governed task lease expired", 409);
  const leaseMs = boundedInteger(request.leaseMs, MIN_LEASE_MS, MAX_LEASE_MS, DEFAULT_LEASE_MS);
  const run = {
    ...record.payload,
    updatedAt: now.toISOString(),
    lastHeartbeatAt: now.toISOString(),
    leaseUntil: new Date(now.getTime() + leaseMs).toISOString()
  };
  await persistTransition(persistence, namespace, record, run, "governed_external_task.heartbeat");
  return runResponse(run);
}

async function completeTask(
  persistence: PlatformGovernedExternalTaskPersistence,
  namespace: string,
  runId: string,
  request: GovernedExternalTaskCompleteRequest,
  completionValidators: ReadonlyMap<string, GovernedExternalTaskCompletionValidator>
): Promise<GovernedExternalTaskRunResponse> {
  const record = await requireTaskRecord(persistence, namespace, runId);
  assertLeaseOwner(record.payload, request.workerId, request.leaseToken);
  const now = new Date();
  if (leaseExpired(record.payload, now)) throw new GovernedExternalTaskServiceError("Governed task lease expired", 409);
  if (request.status === "cancelled" && !record.payload.cancellationRequestedAt) {
    throw new GovernedExternalTaskServiceError("Governed task cancellation was not requested", 409);
  }
  completionValidators.get(record.payload.taskId)?.(record.payload, request);
  const retry = request.status === "failed" && request.retryable === true && record.payload.attempt < record.payload.maxAttempts;
  const run = withoutLease({
    ...record.payload,
    status: retry ? "queued" : request.status,
    updatedAt: now.toISOString(),
    queuedAt: retry ? now.toISOString() : record.payload.queuedAt,
    finishedAt: retry ? undefined : now.toISOString(),
    ...(request.status === "cancelled" ? { cancellationCompletedAt: now.toISOString() } : {}),
    ...(Number.isInteger(request.exitCode) ? { exitCode: request.exitCode } : {}),
    ...(request.summary ? { summary: boundedText(request.summary, 4_000) } : {}),
    ...(request.artifactRefs ? { artifactRefs: request.artifactRefs.slice(0, 32).map((item) => boundedText(item, 1_000)) } : {}),
    ...(request.result ? { result: recordPayload(request.result) } : {}),
    ...(request.error ? { error: boundedText(request.error, 4_000) } : {})
  });
  await persistTransition(
    persistence,
    namespace,
    record,
    run,
    retry ? "governed_external_task.retry_scheduled" : `governed_external_task.${request.status}`
  );
  return runResponse(run);
}

async function cancelTask(
  persistence: PlatformGovernedExternalTaskPersistence,
  namespace: string,
  runId: string,
  request: GovernedExternalTaskCancelRequest,
  actor: string
): Promise<GovernedExternalTaskRunResponse> {
  const record = await requireTaskRecord(persistence, namespace, runId);
  if (record.payload.status !== "queued" && record.payload.status !== "running") {
    throw new GovernedExternalTaskServiceError(`Governed task is ${record.payload.status}`, 409);
  }
  if (record.payload.cancellationRequestedAt) return runResponse(record.payload);
  const now = new Date().toISOString();
  const requestedBy = requiredText(actor, "actor", 200);
  const reason = requiredText(request.reason, "reason", 1_000);
  const cancellation = {
    cancellationRequestedAt: now,
    cancellationRequestedBy: requestedBy,
    cancellationReason: reason
  };
  const run = record.payload.status === "queued"
    ? withoutLease({
      ...record.payload,
      ...cancellation,
      status: "cancelled",
      updatedAt: now,
      finishedAt: now,
      cancellationCompletedAt: now
    })
    : {
      ...record.payload,
      ...cancellation,
      updatedAt: now
    };
  await persistTransition(
    persistence,
    namespace,
    record,
    run,
    record.payload.status === "queued"
      ? "governed_external_task.cancelled"
      : "governed_external_task.cancellation_requested",
    { requestedBy, reason }
  );
  return runResponse(run);
}

async function retryTask(
  persistence: PlatformGovernedExternalTaskPersistence,
  namespace: string,
  runId: string,
  request: GovernedExternalTaskRetryRequest,
  actor: string
): Promise<GovernedExternalTaskRunResponse> {
  const source = await requireTaskRecord(persistence, namespace, runId);
  if (source.payload.status !== "failed" && source.payload.status !== "cancelled") {
    throw new GovernedExternalTaskServiceError(`Governed task is ${source.payload.status}`, 409);
  }
  const [queuedRetries, runningRetries] = await Promise.all([
    persistence.listRuns(namespace, {
      limit: 1,
      payloadTextFilters: [
        { path: ["retryOfRunId"], equals: source.payload.runId },
        { path: ["status"], equals: "queued" }
      ]
    }),
    persistence.listRuns(namespace, {
      limit: 1,
      payloadTextFilters: [
        { path: ["retryOfRunId"], equals: source.payload.runId },
        { path: ["status"], equals: "running" }
      ]
    })
  ]);
  const existing = queuedRetries[0] ?? runningRetries[0];
  if (existing) throw new GovernedExternalTaskServiceError(`Governed task already has active retry ${existing.payload.runId}`, 409);
  const now = new Date().toISOString();
  const requestedBy = requiredText(actor, "actor", 200);
  const reason = requiredText(request.reason, "reason", 1_000);
  const retryRun: GovernedExternalTaskRunRecord = {
    kind: "governed_external_task_run",
    runId: `task_run_${randomUUID()}`,
    taskId: source.payload.taskId,
    idempotencyKey: `${source.payload.idempotencyKey}:retry:${randomUUID()}`,
    approvalId: source.payload.approvalId,
    status: "queued",
    requestedBy: source.payload.requestedBy,
    approvedBy: source.payload.approvedBy,
    parameters: structuredClone(source.payload.parameters),
    attempt: 0,
    maxAttempts: source.payload.maxAttempts,
    createdAt: now,
    updatedAt: now,
    queuedAt: now,
    retryOfRunId: source.payload.runId,
    retryRequestedAt: now,
    retryRequestedBy: requestedBy,
    retryReason: reason
  };
  await persistTransition(
    persistence,
    namespace,
    null,
    retryRun,
    "governed_external_task.manual_retry_queued",
    { requestedBy, reason, retryOfRunId: source.payload.runId }
  );
  return runResponse(retryRun);
}

async function requireTaskRecord(
  persistence: PlatformGovernedExternalTaskPersistence,
  namespace: string,
  runId: string
): Promise<PlatformGovernedExternalTaskRecord<GovernedExternalTaskRunRecord>> {
  const record = await persistence.getRun(namespace, requiredIdentifier(runId, "runId"));
  if (!record) throw new GovernedExternalTaskServiceError(`Unknown governed task run: ${runId}`, 404);
  return record;
}

function validateApproval(
  taskId: string,
  approvalId: string,
  approval: ControlPanelApprovalRecord,
  actor: string,
  idempotencyKey: string,
  requestDigest: string,
  consumptionKey: string
): string {
  if (approval.approvalId !== approvalId) throw new GovernedExternalTaskServiceError("Approval id does not match", 409);
  if (approval.status !== "approved") throw new GovernedExternalTaskServiceError("Governed task requires an approved approval", 409);
  const requester = approval.requestedByPrincipalId ?? approval.requestedBy;
  const reviewer = approval.reviewedByPrincipalId ?? approval.reviewedBy;
  if (!requester || !reviewer) throw new GovernedExternalTaskServiceError("Governed task approval is missing stable participant identity", 409);
  if (sameActor(requester, reviewer)) {
    throw new GovernedExternalTaskServiceError("Governed task approval must be reviewed by a different account", 409);
  }
  if (!sameActor(requester, actor)) {
    throw new GovernedExternalTaskServiceError("Governed task enqueue actor must match the approval requester", 403);
  }
  if (
    approval.payload?.kind !== "governed_external_task_request"
    || approval.payload.governedTaskId !== taskId
    || approval.payload.idempotencyKey !== idempotencyKey
    || approval.payload.requestDigest !== requestDigest
  ) {
    throw new GovernedExternalTaskServiceError("Approval is not bound to the immutable governed task request", 409);
  }
  if (
    approval.consumption?.consumer !== GOVERNED_EXTERNAL_TASK_APPROVAL_CONSUMER
    || approval.consumption.idempotencyKey !== consumptionKey
  ) {
    throw new GovernedExternalTaskServiceError("Governed task approval must be consumed by the immutable request before enqueue", 409);
  }
  return reviewer;
}

function validateWriteProposalApproval(
  request: GovernedExternalTaskEnqueueRequest,
  proposal: WriteProposalRecord,
  actor: string
): string {
  if (proposal.proposalId !== request.approvalId) {
    throw new GovernedExternalTaskServiceError("Write Proposal id does not match the governed task approval id", 409);
  }
  if (proposal.status !== "approved" || !proposal.approvedAt || !proposal.approvedBy) {
    throw new GovernedExternalTaskServiceError("Governed task requires an approved Write Proposal", 409);
  }
  if (!proposal.requestedBy) {
    throw new GovernedExternalTaskServiceError("Write Proposal is missing stable requester identity", 409);
  }
  if (sameActor(proposal.requestedBy, proposal.approvedBy)) {
    throw new GovernedExternalTaskServiceError("Write Proposal approval must be reviewed by a different account", 409);
  }
  if (!sameActor(proposal.requestedBy, actor)) {
    throw new GovernedExternalTaskServiceError("Governed task handoff actor must match the Write Proposal requester", 403);
  }
  const parameters = recordPayload(request.parameters);
  if (parameters.proposalId !== proposal.proposalId
    || parameters.actionTypeId !== proposal.actionTypeId
    || parameters.actionTypeVersion !== proposal.actionTypeVersion) {
    throw new GovernedExternalTaskServiceError("Governed task handoff is not bound to the approved Write Proposal identity", 409);
  }
  if (parameters.intentId !== request.idempotencyKey || proposal.parameters?.intentId !== request.idempotencyKey) {
    throw new GovernedExternalTaskServiceError("Governed task handoff idempotency key is not bound to the approved Write Proposal intent", 409);
  }
  for (const [key, value] of Object.entries(proposal.parameters ?? {})) {
    if (canonicalJson(parameters[key]) !== canonicalJson(value)) {
      throw new GovernedExternalTaskServiceError(`Governed task handoff changed approved Write Proposal parameter: ${key}`, 409);
    }
  }
  return proposal.approvedBy;
}

export function governedExternalTaskRequestDigest(
  request: Pick<GovernedExternalTaskEnqueueRequest, "taskId" | "idempotencyKey" | "parameters" | "routing" | "maxAttempts">
): string {
  const canonical = canonicalJson({
    taskId: requiredIdentifier(request.taskId, "taskId"),
    idempotencyKey: requiredText(request.idempotencyKey, "idempotencyKey", 200),
    parameters: recordPayload(request.parameters),
    routing: request.routing ? normalizeTaskRouting(request.routing) : null,
    maxAttempts: boundedInteger(request.maxAttempts, 1, 5, 1)
  });
  if (Buffer.byteLength(canonical, "utf8") > 64 * 1024) {
    throw new GovernedExternalTaskServiceError("Governed task immutable request exceeds 64 KiB", 400);
  }
  return `sha256:${createHash("sha256").update(canonical, "utf8").digest("hex")}`;
}

export function governedExternalTaskApprovalConsumptionKey(
  request: Pick<GovernedExternalTaskEnqueueRequest, "taskId" | "idempotencyKey" | "parameters" | "routing" | "maxAttempts">
): string {
  return governedExternalTaskRequestDigest(request);
}

function normalizeTaskRouting(value: GovernedExternalTaskRouting): GovernedExternalTaskRouting {
  return {
    projectId: requiredIdentifier(value.projectId, "routing projectId"),
    resourceType: requiredIdentifier(value.resourceType, "routing resourceType"),
    resourceId: requiredIdentifier(value.resourceId, "routing resourceId"),
    ...(value.providerBindingId
      ? { providerBindingId: requiredIdentifier(value.providerBindingId, "routing providerBindingId") }
      : {})
  };
}

function normalizeRoutingBindings(
  values: GovernedExternalTaskWorkerRoutingBinding[]
): GovernedExternalTaskWorkerRoutingBinding[] {
  if (!Array.isArray(values) || values.length > 256) {
    throw new GovernedExternalTaskServiceError("Worker routingBindings must be an array with at most 256 entries", 400);
  }
  const normalized = values.map((value) => ({
    taskId: requiredIdentifier(value.taskId, "routing binding taskId"),
    ...normalizeTaskRouting(value)
  }));
  const unique = new Map(normalized.map((binding) => [canonicalJson(binding), binding]));
  return [...unique.values()].sort((left, right) => canonicalJson(left).localeCompare(canonicalJson(right)));
}

function normalizeSupportedTaskIds(values: string[]): string[] {
  if (!Array.isArray(values) || values.length === 0) {
    throw new GovernedExternalTaskServiceError("supportedTaskIds is required", 400);
  }
  if (values.length > PLATFORM_GOVERNED_EXTERNAL_TASK_MAX_CLAIM_TASKS) {
    throw new GovernedExternalTaskServiceError(
      `supportedTaskIds must contain at most ${PLATFORM_GOVERNED_EXTERNAL_TASK_MAX_CLAIM_TASKS} entries`,
      400
    );
  }
  return [...new Set(values.map((taskId) => requiredIdentifier(taskId, "supportedTaskId")))];
}

function assertRegisteredTaskIds(taskIds: string[], registeredTaskIds?: ReadonlySet<string>): void {
  if (!registeredTaskIds) return;
  const unknown = taskIds.filter((taskId) => !registeredTaskIds.has(taskId));
  if (unknown.length) {
    throw new GovernedExternalTaskServiceError(`Governed external task is not registered: ${unknown.join(", ")}`, 400);
  }
}

function assertClaimEnabledTaskIds(taskIds: string[], claimEnabledTaskIds?: ReadonlySet<string>): void {
  if (!claimEnabledTaskIds) return;
  const disabled = taskIds.filter((taskId) => !claimEnabledTaskIds.has(taskId));
  if (disabled.length) {
    throw new GovernedExternalTaskServiceError(`Governed external task is not claim-enabled: ${disabled.join(", ")}`, 403);
  }
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new GovernedExternalTaskServiceError("Governed task request contains a non-finite number", 400);
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
  }
  throw new GovernedExternalTaskServiceError("Governed task request contains a non-JSON value", 400);
}

function assertLeaseOwner(run: GovernedExternalTaskRunRecord, workerId: string, leaseToken: string): void {
  if (run.status !== "running") throw new GovernedExternalTaskServiceError(`Governed task is ${run.status}`, 409);
  if (run.workerId !== workerId || run.leaseToken !== leaseToken) {
    throw new GovernedExternalTaskServiceError("Governed task lease ownership mismatch", 409);
  }
}

async function persistTransition(
  persistence: PlatformGovernedExternalTaskPersistence,
  namespace: string,
  current: PlatformGovernedExternalTaskRecord<GovernedExternalTaskRunRecord> | null,
  run: GovernedExternalTaskRunRecord,
  eventType: string,
  eventDetails: Record<string, unknown> = {}
): Promise<void> {
  const record: PlatformGovernedExternalTaskRecord<GovernedExternalTaskRunRecord> = {
    recordId: run.runId,
    payload: run,
    createdAt: current?.createdAt ?? run.createdAt,
    updatedAt: run.updatedAt
  };
  const event = {
    eventType,
    recordId: run.runId,
    payload: {
      taskId: run.taskId,
      status: run.status,
      attempt: run.attempt,
      workerId: run.workerId,
      approvalId: run.approvalId,
      ...eventDetails
    }
  };
  await persistence.commit(namespace, [{
    kind: "run.upsert",
    record,
    ...(current ? { expected: { updatedAt: current.updatedAt, payloadStatus: current.payload.status } } : {})
  }, { kind: "event.append", event }]);
}

function withoutLease(run: GovernedExternalTaskRunRecord): GovernedExternalTaskRunRecord {
  const next = { ...run };
  delete next.workerId;
  delete next.leaseToken;
  delete next.leaseUntil;
  delete next.lastHeartbeatAt;
  return next;
}

function leaseExpired(run: GovernedExternalTaskRunRecord, now: Date): boolean {
  return !run.leaseUntil || run.leaseUntil <= now.toISOString();
}

function taskStatusSummary(runs: GovernedExternalTaskRunRecord[]): Record<GovernedExternalTaskRunStatus, number> {
  const summary: Record<GovernedExternalTaskRunStatus, number> = {
    queued: 0,
    running: 0,
    succeeded: 0,
    failed: 0,
    cancelled: 0
  };
  for (const run of runs) summary[run.status] += 1;
  return summary;
}

function workerPresence(
  persisted: GovernedExternalTaskWorkerRecord,
  runs: GovernedExternalTaskRunRecord[],
  now = Date.now()
): GovernedExternalTaskWorkerRecord {
  const lastHeartbeat = Date.parse(persisted.lastHeartbeatAt);
  const online = Number.isFinite(lastHeartbeat) && lastHeartbeat + persisted.offlineAfterMs >= now;
  const activeRuns = runs.filter((run) => run.status === "running" && run.workerId === persisted.workerId);
  const activeRunId = activeRuns[0]?.runId;
  const capacity = 1;
  const availableCapacity = online && (persisted.desiredState ?? "active") === "active"
    ? Math.max(0, capacity - activeRuns.length)
    : 0;
  return {
    ...persisted,
    desiredState: persisted.desiredState ?? "active",
    status: online ? "online" : "offline",
    capacity,
    activeRunCount: activeRuns.length,
    availableCapacity,
    ...(activeRunId ? { activeRunId } : {})
  };
}

function normalizeSchedulingPolicies(policies: GovernedExternalTaskSchedulingPolicy[]): Map<string, number> {
  const normalized = new Map<string, number>();
  for (const policy of policies) {
    const taskId = requiredIdentifier(policy.taskId, "taskId");
    if (normalized.has(taskId)) throw new GovernedExternalTaskServiceError(`Duplicate scheduling policy for ${taskId}`, 500);
    normalized.set(taskId, boundedInteger(policy.maxConcurrentRuns, 1, 32, DEFAULT_TASK_MAX_CONCURRENT_RUNS));
  }
  return normalized;
}

function taskConcurrencyLimit(policies: Map<string, number>, taskId: string): number {
  return policies.get(taskId) ?? DEFAULT_TASK_MAX_CONCURRENT_RUNS;
}

function schedulingPolicyRecords(
  policies: Map<string, number>,
  runs: GovernedExternalTaskRunRecord[],
  workers: GovernedExternalTaskWorkerRecord[]
): GovernedExternalTaskSchedulingPolicyRecord[] {
  const taskIds = new Set<string>([
    ...policies.keys(),
    ...runs.map((run) => run.taskId),
    ...workers.flatMap((worker) => worker.supportedTaskIds)
  ]);
  return [...taskIds].sort().map((taskId) => {
    const maxConcurrentRuns = taskConcurrencyLimit(policies, taskId);
    const eligibleWorkers = workers.filter((worker) => (
      worker.status === "online" &&
      worker.desiredState === "active" &&
      worker.supportedTaskIds.includes(taskId)
    )).length;
    const activeRuns = runs.filter((run) => run.taskId === taskId && run.status === "running").length;
    const queuedRuns = runs.filter((run) => run.taskId === taskId && run.status === "queued").length;
    const effectiveCapacity = Math.min(maxConcurrentRuns, eligibleWorkers);
    return {
      taskId,
      maxConcurrentRuns,
      eligibleWorkers,
      activeRuns,
      queuedRuns,
      effectiveCapacity,
      availableCapacity: Math.max(0, effectiveCapacity - activeRuns)
    };
  });
}

function fleetCapacity(workers: GovernedExternalTaskWorkerRecord[]) {
  const activeWorkers = workers.filter((worker) => worker.status === "online" && worker.desiredState === "active");
  const totalSlots = activeWorkers.reduce((total, worker) => total + worker.capacity, 0);
  const usedSlots = activeWorkers.reduce((total, worker) => total + worker.activeRunCount, 0);
  return {
    registeredWorkers: workers.length,
    onlineWorkers: workers.filter((worker) => worker.status === "online").length,
    activeWorkers: activeWorkers.length,
    totalSlots,
    usedSlots,
    availableSlots: Math.max(0, totalSlots - usedSlots)
  };
}

function workerLifecycleSummary(
  workers: GovernedExternalTaskWorkerRecord[]
): Record<GovernedExternalTaskWorkerDesiredState, number> {
  return workers.reduce<Record<GovernedExternalTaskWorkerDesiredState, number>>((summary, worker) => {
    summary[worker.desiredState] += 1;
    return summary;
  }, { active: 0, draining: 0, disabled: 0 });
}

function workerStatusSummary(workers: GovernedExternalTaskWorkerRecord[]): Record<GovernedExternalTaskWorkerStatus, number> {
  return workers.reduce<Record<GovernedExternalTaskWorkerStatus, number>>((summary, worker) => {
    summary[worker.status] += 1;
    return summary;
  }, { online: 0, offline: 0 });
}

function enqueueResponse(run: GovernedExternalTaskRunRecord, created: boolean): GovernedExternalTaskEnqueueResponse {
  return { ok: true, kind: "governed_external_task_enqueue", generatedAt: new Date().toISOString(), created, run };
}

function claimResponse(run: GovernedExternalTaskRunRecord | null): GovernedExternalTaskClaimResponse {
  return { ok: true, kind: "governed_external_task_claim", generatedAt: new Date().toISOString(), claimed: Boolean(run), run };
}

function runResponse(run: GovernedExternalTaskRunRecord): GovernedExternalTaskRunResponse {
  return { ok: true, kind: "governed_external_task_run", generatedAt: new Date().toISOString(), run };
}

async function withTaskLock<T>(
  persistence: PlatformGovernedExternalTaskPersistence,
  key: string,
  task: () => Promise<T>
): Promise<T> {
  return persistence.withLock(key, task);
}

function requireGovernedExternalTaskPersistence(
  persistence: PlatformPersistenceService
): PlatformGovernedExternalTaskPersistence {
  if (!persistence.governedExternalTasks) {
    throw new GovernedExternalTaskServiceError("Governed external task persistence is not available", 503);
  }
  return persistence.governedExternalTasks;
}

function recordPayload(value: Record<string, unknown> | undefined): Record<string, unknown> {
  return value && !Array.isArray(value) ? structuredClone(value) : {};
}

function sameActor(left: string | undefined, right: string | undefined): boolean {
  return Boolean(left?.trim() && right?.trim() && left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase());
}

function requiredIdentifier(value: string, label: string): string {
  const text = requiredText(value, label, 200);
  if (!/^[a-zA-Z0-9_.:/-]+$/.test(text)) throw new GovernedExternalTaskServiceError(`${label} is invalid`, 400);
  return text;
}

function workerDesiredState(value: string): GovernedExternalTaskWorkerDesiredState {
  if (value === "active" || value === "draining" || value === "disabled") return value;
  throw new GovernedExternalTaskServiceError("desiredState must be active, draining, or disabled", 400);
}

function optionalWorkerDesiredState(value: unknown): GovernedExternalTaskWorkerDesiredState | undefined {
  return value === "active" || value === "draining" || value === "disabled" ? value : undefined;
}

function requiredText(value: string | undefined, label: string, maxLength: number): string {
  const text = value?.trim();
  if (!text) throw new GovernedExternalTaskServiceError(`${label} is required`, 400);
  return boundedText(text, maxLength);
}

function requiredIsoDate(value: string | undefined, label: string): string {
  const text = requiredText(value, label, 100);
  const time = Date.parse(text);
  if (!Number.isFinite(time)) throw new GovernedExternalTaskServiceError(`${label} must be an ISO date`, 400);
  return new Date(time).toISOString();
}

function boundedText(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

function boundedInteger(value: number | undefined, min: number, max: number, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new GovernedExternalTaskServiceError(`value must be an integer between ${min} and ${max}`, 400);
  }
  return value;
}
