import { randomUUID } from "node:crypto";
import type {
  GovernedExternalTaskAlertRecord,
  GovernedExternalTaskRunRecord,
  GovernedExternalTaskWorkerRecord,
  GovernedExternalTaskWorkerRoutingBinding
} from "#shared";
import type {
  PlatformPersistenceEventQuery,
  PlatformPersistencePrimitiveWriteOperation,
  PlatformPersistenceRecord,
  PlatformPersistenceRecordPayloadTextFilter,
  PlatformPersistenceRecordQuery,
  PlatformPersistenceRecordWriteExpectation,
  PlatformPersistenceStoredEvent
} from "./platform_persistence_primitives.js";
import { listAllPersistenceRecords } from "./platform_persistence_helpers.js";
import type { PlatformPersistenceAdvisoryLockOptions } from "./platform_persistence_advisory_lock.js";

export const GOVERNED_EXTERNAL_TASK_AREA = "runtime-tasks";
export const GOVERNED_EXTERNAL_TASK_RECORD_TYPE = "platform.governed_external_task_run";
export const GOVERNED_EXTERNAL_TASK_WORKER_RECORD_TYPE = "platform.governed_external_task_worker";
export const GOVERNED_EXTERNAL_TASK_ALERT_RECORD_TYPE = "platform.governed_external_task_alert";
export const GOVERNED_EXTERNAL_TASK_ALERT_EVENT_TYPE = "governed_external_task.alert_changed";
export const PLATFORM_GOVERNED_EXTERNAL_TASK_MAX_CLAIM_TASKS = 256;

export interface PlatformGovernedExternalTaskRecord<T> {
  recordId: string;
  payload: T;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformGovernedExternalTaskListOptions {
  limit?: number;
  payloadTextFilters?: PlatformPersistenceRecordPayloadTextFilter[];
}

export interface PlatformGovernedExternalTaskEventQuery {
  eventTypes?: string[];
  recordId?: string;
  limit?: number;
}

export interface PlatformGovernedExternalTaskEvent {
  eventId: string;
  eventType: string;
  recordId?: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface PlatformGovernedExternalTaskClaimOptions {
  workerId: string;
  supportedTaskIds: string[];
  taskConcurrency: Array<{ taskId: string; maxConcurrentRuns: number }>;
  routingBindings?: GovernedExternalTaskWorkerRoutingBinding[];
  leaseMs: number;
  now: string;
}

interface GovernedExternalTaskUpsertMutation<T> {
  record: PlatformGovernedExternalTaskRecord<T>;
  expected?: PlatformPersistenceRecordWriteExpectation;
}

export type PlatformGovernedExternalTaskMutation =
  | ({ kind: "run.upsert" } & GovernedExternalTaskUpsertMutation<GovernedExternalTaskRunRecord>)
  | ({ kind: "worker.upsert" } & GovernedExternalTaskUpsertMutation<GovernedExternalTaskWorkerRecord>)
  | ({ kind: "alert.upsert" } & GovernedExternalTaskUpsertMutation<GovernedExternalTaskAlertRecord>)
  | {
    kind: "event.append";
    event: {
      eventType: string;
      recordId?: string;
      payload: Record<string, unknown>;
    };
  };

export interface PlatformGovernedExternalTaskPersistence {
  getRun(namespace: string, runId: string): Promise<PlatformGovernedExternalTaskRecord<GovernedExternalTaskRunRecord> | null>;
  listRuns(namespace: string, options?: PlatformGovernedExternalTaskListOptions): Promise<PlatformGovernedExternalTaskRecord<GovernedExternalTaskRunRecord>[]>;
  listAllRuns(namespace: string, options?: Omit<PlatformGovernedExternalTaskListOptions, "limit">): Promise<PlatformGovernedExternalTaskRecord<GovernedExternalTaskRunRecord>[]>;
  getWorker(namespace: string, workerId: string): Promise<PlatformGovernedExternalTaskRecord<GovernedExternalTaskWorkerRecord> | null>;
  listWorkers(namespace: string): Promise<PlatformGovernedExternalTaskRecord<GovernedExternalTaskWorkerRecord>[]>;
  listAlerts(namespace: string): Promise<PlatformGovernedExternalTaskRecord<GovernedExternalTaskAlertRecord>[]>;
  listEvents(namespace: string, query?: PlatformGovernedExternalTaskEventQuery): Promise<PlatformGovernedExternalTaskEvent[]>;
  claimNextRun(
    namespace: string,
    options: PlatformGovernedExternalTaskClaimOptions
  ): Promise<PlatformGovernedExternalTaskRecord<GovernedExternalTaskRunRecord> | null>;
  commit(namespace: string, mutations: PlatformGovernedExternalTaskMutation[]): Promise<void>;
  withLock<T>(key: string, task: () => Promise<T>): Promise<T>;
}

interface PlatformGovernedExternalTaskPrimitiveStore {
  getRecord<T>(key: {
    namespace: string;
    area: string;
    recordType: string;
    recordId: string;
  }): Promise<PlatformPersistenceRecord<T> | null>;
  listRecords<T>(query: PlatformPersistenceRecordQuery): Promise<PlatformPersistenceRecord<T>[]>;
  listEvents?(query: PlatformPersistenceEventQuery): Promise<PlatformPersistenceStoredEvent[]>;
  writeBatch(operations: PlatformPersistencePrimitiveWriteOperation[]): Promise<void>;
  withAdvisoryLock?<T>(key: string, task: () => Promise<T>, options?: PlatformPersistenceAdvisoryLockOptions): Promise<T>;
}

export function createPlatformGovernedExternalTaskPersistence(
  store: PlatformGovernedExternalTaskPrimitiveStore
): PlatformGovernedExternalTaskPersistence {
  const listAllRuns = async (
    namespace: string,
    options: Omit<PlatformGovernedExternalTaskListOptions, "limit"> = {}
  ) => domainRecords(await listAllPersistenceRecords<GovernedExternalTaskRunRecord>(store, {
    namespace,
    area: GOVERNED_EXTERNAL_TASK_AREA,
    recordType: GOVERNED_EXTERNAL_TASK_RECORD_TYPE,
    ...(options.payloadTextFilters ? { payloadTextFilters: options.payloadTextFilters } : {})
  }));
  const commit = async (namespace: string, mutations: PlatformGovernedExternalTaskMutation[]) => {
    await store.writeBatch(mutations.map((mutation): PlatformPersistencePrimitiveWriteOperation => {
      if (mutation.kind === "event.append") {
        return {
          kind: "event.append",
          event: {
            namespace,
            area: GOVERNED_EXTERNAL_TASK_AREA,
            eventType: mutation.event.eventType,
            ...(mutation.event.recordId ? { recordId: mutation.event.recordId } : {}),
            payload: mutation.event.payload
          }
        };
      }
      const recordType = mutation.kind === "run.upsert"
        ? GOVERNED_EXTERNAL_TASK_RECORD_TYPE
        : mutation.kind === "worker.upsert"
          ? GOVERNED_EXTERNAL_TASK_WORKER_RECORD_TYPE
          : GOVERNED_EXTERNAL_TASK_ALERT_RECORD_TYPE;
      return {
        kind: "record.upsert",
        record: {
          namespace,
          area: GOVERNED_EXTERNAL_TASK_AREA,
          recordType,
          ...mutation.record
        },
        ...(mutation.expected ? { expected: mutation.expected } : {})
      };
    }));
  };
  const withLock = async <T>(key: string, task: () => Promise<T>) => store.withAdvisoryLock
    ? store.withAdvisoryLock(`governed-external-task:${key}`, task)
    : task();
  return {
    getRun: async (namespace, runId) => domainRecord(await store.getRecord<GovernedExternalTaskRunRecord>({
      namespace,
      area: GOVERNED_EXTERNAL_TASK_AREA,
      recordType: GOVERNED_EXTERNAL_TASK_RECORD_TYPE,
      recordId: runId
    })),
    listRuns: async (namespace, options = {}) => domainRecords(await store.listRecords<GovernedExternalTaskRunRecord>({
      namespace,
      area: GOVERNED_EXTERNAL_TASK_AREA,
      recordType: GOVERNED_EXTERNAL_TASK_RECORD_TYPE,
      limit: boundedLimit(options.limit, 100),
      ...(options.payloadTextFilters ? { payloadTextFilters: options.payloadTextFilters } : {})
    })),
    listAllRuns,
    getWorker: async (namespace, workerId) => domainRecord(await store.getRecord<GovernedExternalTaskWorkerRecord>({
      namespace,
      area: GOVERNED_EXTERNAL_TASK_AREA,
      recordType: GOVERNED_EXTERNAL_TASK_WORKER_RECORD_TYPE,
      recordId: workerId
    })),
    listWorkers: async (namespace) => domainRecords(await listAllPersistenceRecords<GovernedExternalTaskWorkerRecord>(store, {
      namespace,
      area: GOVERNED_EXTERNAL_TASK_AREA,
      recordType: GOVERNED_EXTERNAL_TASK_WORKER_RECORD_TYPE
    })),
    listAlerts: async (namespace) => domainRecords(await listAllPersistenceRecords<GovernedExternalTaskAlertRecord>(store, {
      namespace,
      area: GOVERNED_EXTERNAL_TASK_AREA,
      recordType: GOVERNED_EXTERNAL_TASK_ALERT_RECORD_TYPE
    })),
    listEvents: async (namespace, query = {}) => {
      if (!store.listEvents) throw new Error("Platform event query is not available");
      const events = await store.listEvents({
        namespace,
        area: GOVERNED_EXTERNAL_TASK_AREA,
        ...(query.eventTypes ? { eventTypes: query.eventTypes } : {}),
        ...(query.recordId ? { recordId: query.recordId } : {}),
        limit: boundedLimit(query.limit, 50)
      });
      return events.map(domainEvent);
    },
    claimNextRun: async (namespace, options) => withLock("claim", async () => {
      const now = new Date(options.now);
      const [queuedRecords, runningRecords] = await Promise.all([
        listAllRuns(namespace, { payloadTextFilters: [{ path: ["status"], equals: "queued" }] }),
        listAllRuns(namespace, { payloadTextFilters: [{ path: ["status"], equals: "running" }] })
      ]);
      const candidates = [...queuedRecords, ...runningRecords];
      const concurrency = new Map(options.taskConcurrency.map((policy) => [policy.taskId, policy.maxConcurrentRuns]));
      const liveRunsByTask = candidates
        .map((record) => record.payload)
        .filter((run) => run.status === "running" && !governedTaskLeaseExpired(run, now))
        .reduce<Map<string, number>>((counts, run) => {
          counts.set(run.taskId, (counts.get(run.taskId) ?? 0) + 1);
          return counts;
        }, new Map());
      const eligible = candidates
        .filter(({ payload }) => options.supportedTaskIds.includes(payload.taskId))
        .filter(({ payload }) => governedTaskRoutingEligible(payload, options.routingBindings ?? []))
        .filter(({ payload }) => (
          payload.status === "queued"
            ? (liveRunsByTask.get(payload.taskId) ?? 0) < (concurrency.get(payload.taskId) ?? 1)
            : payload.status === "running" && governedTaskLeaseExpired(payload, now)
        ))
        .sort((left, right) => left.payload.queuedAt.localeCompare(right.payload.queuedAt));
      for (const record of eligible) {
        const current = record.payload;
        if (current.attempt >= current.maxAttempts) {
          const failed = governedTaskWithoutLease({
            ...current,
            status: "failed",
            updatedAt: options.now,
            finishedAt: options.now,
            error: current.error ?? "Worker lease expired and retry budget was exhausted."
          });
          await commit(namespace, governedTaskTransitionMutations(record, failed, "governed_external_task.failed"));
          continue;
        }
        const run: GovernedExternalTaskRunRecord = {
          ...current,
          status: "running",
          attempt: current.attempt + 1,
          updatedAt: options.now,
          startedAt: current.startedAt ?? options.now,
          workerId: options.workerId,
          leaseToken: `task_lease_${randomUUID()}`,
          leaseUntil: new Date(now.getTime() + options.leaseMs).toISOString(),
          lastHeartbeatAt: options.now,
          finishedAt: undefined,
          error: current.status === "running" ? "Previous worker lease expired; run was reclaimed." : current.error
        };
        const nextRecord = { ...record, payload: run, updatedAt: options.now };
        await commit(namespace, governedTaskTransitionMutations(record, run, "governed_external_task.claimed"));
        return nextRecord;
      }
      return null;
    }),
    commit,
    withLock
  };
}

function governedTaskRoutingEligible(
  run: GovernedExternalTaskRunRecord,
  bindings: GovernedExternalTaskWorkerRoutingBinding[]
): boolean {
  if (!run.routing) return true;
  return bindings.some((binding) => (
    binding.taskId === run.taskId
    && binding.projectId === run.routing?.projectId
    && binding.resourceType === run.routing.resourceType
    && binding.resourceId === run.routing.resourceId
    && (!run.routing.providerBindingId || binding.providerBindingId === run.routing.providerBindingId)
  ));
}

function governedTaskTransitionMutations(
  current: PlatformGovernedExternalTaskRecord<GovernedExternalTaskRunRecord>,
  run: GovernedExternalTaskRunRecord,
  eventType: string
): PlatformGovernedExternalTaskMutation[] {
  return [{
    kind: "run.upsert",
    record: {
      recordId: run.runId,
      payload: run,
      createdAt: current.createdAt,
      updatedAt: run.updatedAt
    },
    expected: { updatedAt: current.updatedAt, payloadStatus: current.payload.status }
  }, {
    kind: "event.append",
    event: {
      eventType,
      recordId: run.runId,
      payload: {
        taskId: run.taskId,
        status: run.status,
        attempt: run.attempt,
        workerId: run.workerId,
        approvalId: run.approvalId
      }
    }
  }];
}

function governedTaskLeaseExpired(run: GovernedExternalTaskRunRecord, now: Date): boolean {
  return !run.leaseUntil || run.leaseUntil <= now.toISOString();
}

function governedTaskWithoutLease(run: GovernedExternalTaskRunRecord): GovernedExternalTaskRunRecord {
  const next = { ...run };
  delete next.workerId;
  delete next.leaseToken;
  delete next.leaseUntil;
  delete next.lastHeartbeatAt;
  return next;
}

function domainRecord<T>(record: PlatformPersistenceRecord<T> | null): PlatformGovernedExternalTaskRecord<T> | null {
  if (!record) return null;
  return {
    recordId: record.recordId,
    payload: record.payload,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt
  };
}

function domainRecords<T>(records: PlatformPersistenceRecord<T>[]): PlatformGovernedExternalTaskRecord<T>[] {
  return records.map((record) => domainRecord(record)!).filter(Boolean);
}

function domainEvent(event: PlatformPersistenceStoredEvent): PlatformGovernedExternalTaskEvent {
  return {
    eventId: event.eventId,
    eventType: event.eventType,
    ...(event.recordId ? { recordId: event.recordId } : {}),
    payload: event.payload,
    createdAt: event.createdAt
  };
}

function boundedLimit(limit: number | undefined, fallback: number): number {
  if (limit === undefined) return fallback;
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new Error("governed external task persistence limit must be between 1 and 500");
  return limit;
}
