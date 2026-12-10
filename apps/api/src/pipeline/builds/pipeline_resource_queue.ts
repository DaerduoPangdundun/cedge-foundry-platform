import { randomUUID } from "node:crypto";
import type { ResourceManagementResourceQueueRecord } from "#shared/resource-management";
import { PlatformPersistenceAdvisoryLockOverloadError, PlatformPersistenceAdvisoryLockTimeoutError } from "../../core/persistence/platform_persistence_advisory_lock.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformExecutionCursor, PlatformExecutionRecord } from "../../platform/executions/platform_execution_kernel.js";
import { PlatformOperationError } from "../../platform/operations/platform_operation_registry.js";
import type { PlatformResourceManagementService } from "../../platform/resource-management/platform_resource_management.js";
import { platformTenantScope, type PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { pipelineError, pipelineHash } from "../core/pipeline_execution_authority.js";

const KIND = "pipeline.resource-queue-reservation";
const ACTIVE_LEASE_MS = 90_000;
const WAIT_LEASE_MS = 10_000;
const QUEUE_CPU_UNITS_PER_BUILD = 1;
export const PIPELINE_QUEUE_RETRY_MS = 1_000;

export type PipelineResourceQueues = Pick<PlatformResourceManagementService, "listResourceQueues">;

export class PipelineResourceQueueWait extends PlatformOperationError {
  constructor() {
    super("pipeline_resource_queue_waiting", "Pipeline build is waiting for its configured CPU resource queue.", 429);
  }
}

interface PipelineQueueRequest {
  queues?: PipelineResourceQueues;
  persistence?: PlatformPersistenceService;
  tenant: PlatformTenantScope;
  namespace: string;
  projectId: string;
  resourceId: string;
  branchName: string;
  actor: string;
  executionId: string;
  keepQueuePosition?: boolean;
}

type Reservation = { expiresAt: string; token?: string };
type Row = PlatformExecutionRecord<Reservation>;

export function effectivePipelineCpuQueue(
  queues: readonly ResourceManagementResourceQueueRecord[], projectId: string, branchName: string
): ResourceManagementResourceQueueRecord | undefined {
  const cpuQueues = queues.filter(queue => queue.type === "vcpu");
  const priority = cpuQueues.filter(queue => queue.priorityBranches?.some(branch =>
    branch.projectId === projectId && branch.branchName === branchName));
  const project = cpuQueues.filter(queue => queue.projectIds.includes(projectId));
  const defaults = cpuQueues.filter(queue => queue.defaultQueue);
  const matches = priority.length ? priority : project.length ? project : defaults;
  if (matches.length > 1) throw pipelineError("Multiple CPU resource queues match this Pipeline build. Resolve the queue assignments before building.", 409);
  return matches[0];
}

/** Owns admission for the in-process Pipeline worker. Queue state is durable and a reservation is fenced before writes. */
export async function withPipelineResourceQueue<T>(
  input: PipelineQueueRequest, work: (assertActive?: () => Promise<void>) => Promise<T>
): Promise<T> {
  const { queues, persistence, namespace, projectId, resourceId, branchName, actor } = input;
  if (!queues) return work();
  const tenant = platformTenantScope(input.tenant);
  const currentQueue = async () => {
    const summary = await queues.listResourceQueues({ ...tenant, projectId, includeDefaults: true });
    if (summary.status !== "connected") throw pipelineError("Pipeline resource queue configuration is unavailable.", 503);
    return effectivePipelineCpuQueue(summary.queues, projectId, branchName);
  };
  const initialQueue = await currentQueue();
  if (!initialQueue) return work();
  if (!actor.trim()) throw pipelineError("Pipeline resource queue admission requires a verified actor.", 401);

  const kernel = persistence?.executions;
  const write = kernel?.compareAndSetExecution?.bind(kernel);
  const withLock = persistence?.withAdvisoryLock?.bind(persistence);
  if (!kernel || !write || !withLock) {
    throw pipelineError("Configured Pipeline resource queues require durable admission storage.", 503);
  }
  const queueId = initialQueue.queueId;
  const reservationId = `pipeline-queue-${pipelineHash({ queueId, projectId, resourceId, executionId: input.executionId })}`;
  const key = `pipeline-resource-queue:${pipelineHash({ namespace, ...tenant, queueId })}`;
  const lock = <R>(task: () => Promise<R>) => withLock(key, task);
  const get = () => kernel.getExecution<Reservation>(namespace, reservationId, tenant);
  const token = randomUUID();
  const expiration = (ms: number) => new Date(Date.now() + ms).toISOString();

  const save = async (previous: Row | null, status: "queued" | "admitted" | "released", body: Reservation, queuedAt: string) => {
    const now = new Date().toISOString();
    const previousAttempt = previous?.currentAttempt ?? 1;
    const attempt = previous?.status === "released" ? previousAttempt + 1 : previousAttempt;
    const startedAt = previous?.status === "released" ? now : previous?.startedAt ?? now;
    const saved = await write<Reservation>({
      ...tenant, namespace, executionId: reservationId, kindId: KIND, status, projectId, resourceId,
      correlationId: queueId, attempt, maxAttempts: attempt, queuedAt, startedAt,
      ...(status === "released" ? { finishedAt: now } : {}), changedAt: now, changedBy: actor, body
    }, previous?.revision ?? null);
    if (!saved) throw pipelineError("Pipeline resource queue reservation changed before it could be saved.", 409);
    return saved;
  };

  const lease = await lock(async () => {
    const queue = await currentQueue();
    if (!queue || queue.queueId !== queueId) throw new PipelineResourceQueueWait();
    if (!Number.isSafeInteger(queue.limit) || queue.limit < 0 || !Number.isSafeInteger(queue.used) || queue.used < 0) {
      throw pipelineError("Pipeline resource queue capacity is invalid.", 503);
    }
    if (!await kernel.getKind(namespace, KIND, tenant)) {
      await kernel.registerKind({
        ...tenant, namespace, kindId: KIND, displayName: "Pipeline resource queue reservation", scope: "project",
        lifecycle: "job", allowedStatuses: ["queued", "admitted", "released"], terminalStatuses: ["released"], defaultMaxAttempts: 1
      });
    }
    const previous = await get();
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    if (previous?.status === "admitted" && previous.body.expiresAt > now) return undefined;
    const existingPosition = previous?.status === "queued" && previous.body.expiresAt > now ? previous.queuedAt : undefined;
    let newestWaitingAt = nowMs - 1;
    let hasEarlierWaiter = false;
    let used = queue.used;
    let cursor: PlatformExecutionCursor | undefined;
    do {
      const page = await kernel.listExecutions<Reservation>({
        ...tenant, namespace, kindId: KIND, correlationId: queueId, statuses: ["queued", "admitted"],
        updatedAtOrAfter: new Date(nowMs - ACTIVE_LEASE_MS).toISOString(), limit: 100, cursor
      });
      for (const row of page.executions) {
        if (row.executionId === reservationId || row.body.expiresAt <= now) continue;
        if (row.status === "admitted") used += QUEUE_CPU_UNITS_PER_BUILD;
        if (row.status === "queued") {
          newestWaitingAt = Math.max(newestWaitingAt, Date.parse(row.queuedAt));
          if (!existingPosition || row.queuedAt < existingPosition || row.queuedAt === existingPosition && row.executionId < reservationId) {
            hasEarlierWaiter = true;
          }
        }
      }
      cursor = page.nextCursor;
    } while (cursor);
    const queuedAt = existingPosition ?? new Date(newestWaitingAt + 1).toISOString();
    if (hasEarlierWaiter || used + QUEUE_CPU_UNITS_PER_BUILD > queue.limit) {
      if (input.keepQueuePosition) await save(previous, "queued", { expiresAt: expiration(WAIT_LEASE_MS) }, queuedAt);
      return undefined;
    }
    return save(previous, "admitted", { expiresAt: expiration(ACTIVE_LEASE_MS), token }, queuedAt);
  }).catch((error: unknown) => {
    if (error instanceof PlatformPersistenceAdvisoryLockTimeoutError || error instanceof PlatformPersistenceAdvisoryLockOverloadError) {
      throw new PipelineResourceQueueWait();
    }
    throw error;
  });
  if (!lease) throw new PipelineResourceQueueWait();
  let expiresAt = lease.body.expiresAt;

  let lost = false;
  let heartbeat = Promise.resolve();
  const heartbeatInterval = setInterval(() => {
    heartbeat = heartbeat.then(() => lock(async () => {
      const current = await get();
      if (current?.status !== "admitted" || current.body.token !== token || current.body.expiresAt <= new Date().toISOString()) {
        lost = true;
        return;
      }
      const renewed = await save(current, "admitted", { expiresAt: expiration(ACTIVE_LEASE_MS), token }, current.queuedAt);
      expiresAt = renewed.body.expiresAt;
    })).catch(() => { lost = true; });
  }, ACTIVE_LEASE_MS / 3);
  heartbeatInterval.unref();

  try {
    return await work(async () => {
      await heartbeat;
      if (lost || expiresAt <= new Date().toISOString()) {
        throw pipelineError("Pipeline resource queue reservation expired before publishing.", 409);
      }
    });
  } finally {
    clearInterval(heartbeatInterval);
    await heartbeat;
    await lock(async () => {
      const current = await get();
      if (current?.status === "admitted" && current.body.token === token) {
        await save(current, "released", { expiresAt: new Date().toISOString() }, current.queuedAt);
      }
    }).catch(() => { /* The finite lease also releases an abandoned reservation. */ });
  }
}
