import { randomUUID } from "node:crypto";
import type { PlatformPersistenceWriteOperation } from "./platform_persistence_service.js";
import type {
  PlatformPersistenceProjectionBatch,
  PlatformPersistenceProjectionBatchClaim,
  PlatformPersistenceProjectionBatchComplete,
  PlatformPersistenceProjectionCheckpoint,
  PlatformPersistenceProjectionLease,
  PlatformPersistenceProjectionLeaseClaim,
  PlatformPersistenceProjectionLeaseRelease,
  PlatformPersistenceTransaction
} from "./platform_persistence_primitives.js";

export type PlatformProjectionRunStatus =
  | "not_acquired"
  | "empty"
  | "completed"
  | "lost_lease";

export interface PlatformProjectionRunnerClock {
  now(): Date;
}

export interface PlatformProjectionBatchPersistence {
  claimProjectionLease(
    claim: PlatformPersistenceProjectionLeaseClaim
  ): Promise<PlatformPersistenceProjectionLease | null>;
  claimProjectionBatch<T = unknown, TCheckpointState = unknown>(
    claim: PlatformPersistenceProjectionBatchClaim
  ): Promise<PlatformPersistenceProjectionBatch<T, TCheckpointState> | null>;
  completeProjectionBatch<TCheckpointState = unknown>(
    completion: PlatformPersistenceProjectionBatchComplete<TCheckpointState>
  ): Promise<boolean>;
  releaseProjectionLease(release: PlatformPersistenceProjectionLeaseRelease): Promise<boolean>;
}

type ProjectionBatchHandler<TResult, TTransactionPayload, TCheckpointState> = (
  batch: PlatformPersistenceProjectionBatch<TTransactionPayload, TCheckpointState>
) => TResult | Promise<TResult>;

export type PlatformProjectionRunnerOptions<TTransactionPayload = unknown, TCheckpointState = unknown> = {
  persistence: PlatformProjectionBatchPersistence;
  namespace: string;
  area: string;
  stream: string;
  projectionId: string;
  workerId: string;
  leaseMs: number;
  limit?: number;
  organizationId?: string;
  spaceId?: string;
  clock?: PlatformProjectionRunnerClock;
  leaseTokenFactory?: () => string;
} & (
  | { project: ProjectionBatchHandler<TCheckpointState | undefined, TTransactionPayload, TCheckpointState>; plan?: never }
  | {
      project?: never;
      plan: ProjectionBatchHandler<{
        state: TCheckpointState;
        operations: PlatformPersistenceWriteOperation[];
      }, TTransactionPayload, TCheckpointState>;
    }
);

export interface PlatformProjectionLeaseTaskOptions {
  persistence: Pick<PlatformProjectionBatchPersistence, "claimProjectionLease" | "releaseProjectionLease">;
  namespace: string;
  area: string;
  stream: string;
  projectionId: string;
  workerId: string;
  leaseMs: number;
  organizationId?: string;
  spaceId?: string;
  clock?: PlatformProjectionRunnerClock;
  leaseTokenFactory?: () => string;
  task(): Promise<{ status: "completed" | "empty"; transactionCount: number }>;
}

export interface PlatformProjectionRunResult<TTransactionPayload = unknown, TCheckpointState = unknown> {
  status: PlatformProjectionRunStatus;
  claimedAt: string;
  leaseUntil: string;
  leaseToken: string;
  transactionCount: number;
  checkpoint?: PlatformPersistenceProjectionCheckpoint<TCheckpointState>;
  transactions: PlatformPersistenceTransaction<TTransactionPayload>[];
}

const defaultClock: PlatformProjectionRunnerClock = {
  now: () => new Date()
};

export async function runPlatformProjectionLeaseTask<TTransactionPayload = unknown>(
  options: PlatformProjectionLeaseTaskOptions
): Promise<PlatformProjectionRunResult<TTransactionPayload>> {
  const clock = options.clock ?? defaultClock;
  const claimedAtDate = clock.now();
  const claimedAt = claimedAtDate.toISOString();
  const leaseUntil = new Date(claimedAtDate.getTime() + boundedLeaseMs(options.leaseMs)).toISOString();
  const leaseToken = options.leaseTokenFactory?.() ?? randomUUID();
  const scope = {
    namespace: options.namespace,
    area: options.area,
    stream: options.stream,
    projectionId: options.projectionId,
    ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options.spaceId ? { spaceId: options.spaceId } : {})
  };
  const lease = await options.persistence.claimProjectionLease({
    ...scope,
    workerId: options.workerId,
    leaseToken,
    claimedAt,
    leaseUntil
  });
  if (!lease) {
    return { status: "not_acquired", claimedAt, leaseUntil, leaseToken, transactionCount: 0, transactions: [] };
  }

  const heartbeat = startProjectionLeaseHeartbeat(options.persistence, lease, options.leaseMs, clock);
  let outcome: Awaited<ReturnType<PlatformProjectionLeaseTaskOptions["task"]>> | undefined;
  let taskError: unknown;
  try {
    outcome = await options.task();
  } catch (error) {
    taskError = error;
  } finally {
    await heartbeat.stop();
  }
  const activeLease = heartbeat.current();
  const released = heartbeat.lostLease()
    ? false
    : await options.persistence.releaseProjectionLease({
        ...scope,
        workerId: options.workerId,
        leaseToken
      });
  if (taskError !== undefined) throw taskError;
  if (!outcome) throw new Error("projection lease task completed without an outcome");
  if (heartbeat.lostLease()) {
    return {
      status: "lost_lease",
      claimedAt,
      leaseUntil: activeLease.leaseUntil,
      leaseToken,
      transactionCount: outcome.transactionCount,
      transactions: []
    };
  }
  return {
    status: released ? outcome.status : "lost_lease",
    claimedAt,
    leaseUntil: activeLease.leaseUntil,
    leaseToken,
    transactionCount: outcome.transactionCount,
    transactions: []
  };
}

export async function runPlatformProjectionBatch<TTransactionPayload = unknown, TCheckpointState = unknown>(
  options: PlatformProjectionRunnerOptions<TTransactionPayload, TCheckpointState>
): Promise<PlatformProjectionRunResult<TTransactionPayload, TCheckpointState>> {
  const clock = options.clock ?? defaultClock;
  const claimedAtDate = clock.now();
  const claimedAt = claimedAtDate.toISOString();
  const leaseUntil = new Date(claimedAtDate.getTime() + boundedLeaseMs(options.leaseMs)).toISOString();
  const leaseToken = options.leaseTokenFactory?.() ?? randomUUID();
  const scope = {
    namespace: options.namespace,
    area: options.area,
    stream: options.stream,
    projectionId: options.projectionId,
    ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options.spaceId ? { spaceId: options.spaceId } : {})
  };

  const batch = await options.persistence.claimProjectionBatch<TTransactionPayload, TCheckpointState>({
    ...scope,
    workerId: options.workerId,
    leaseToken,
    claimedAt,
    leaseUntil,
    limit: options.limit
  });

  if (!batch) {
    return { status: "not_acquired", claimedAt, leaseUntil, leaseToken, transactionCount: 0, transactions: [] };
  }

  if (!batch.transactions.length) {
    await releaseProjectionLease(options.persistence, { ...scope, workerId: options.workerId, leaseToken });
    return { status: "empty", claimedAt, leaseUntil, leaseToken, transactionCount: 0, transactions: [] };
  }

  const heartbeat = startProjectionLeaseHeartbeat(
    options.persistence,
    batch.lease,
    options.leaseMs,
    clock
  );
  let state: TCheckpointState | undefined;
  let operations: PlatformPersistenceWriteOperation[] | undefined;
  try {
    if (options.plan) {
      ({ state, operations } = await options.plan(batch));
    } else {
      state = await options.project(batch);
    }
  } finally {
    await heartbeat.stop();
  }
  const activeLease = heartbeat.current();
  if (heartbeat.lostLease()) {
    return {
      status: "lost_lease",
      claimedAt,
      leaseUntil: activeLease.leaseUntil,
      leaseToken,
      transactionCount: batch.transactions.length,
      transactions: batch.transactions
    };
  }
  const lastTransaction = batch.transactions[batch.transactions.length - 1];
  const checkpoint: PlatformPersistenceProjectionCheckpoint<TCheckpointState> = {
    ...scope,
    checkpointSeq: lastTransaction.transactionSeq ?? 0,
    snapshotTransactionId: lastTransaction.transactionId,
    updatedAt: clock.now().toISOString(),
    ...(state === undefined ? {} : { state })
  };
  const completed = await options.persistence.completeProjectionBatch({
    ...scope,
    workerId: options.workerId,
    leaseToken,
    checkpoint,
    ...(operations?.length ? { operations } : {})
  });

  return {
    status: completed ? "completed" : "lost_lease",
    claimedAt,
    leaseUntil: activeLease.leaseUntil,
    leaseToken,
    transactionCount: batch.transactions.length,
    checkpoint,
    transactions: batch.transactions
  };
}

interface ProjectionLeaseHeartbeat {
  current(): PlatformPersistenceProjectionLeaseClaim;
  lostLease(): boolean;
  stop(): Promise<void>;
}

function startProjectionLeaseHeartbeat(
  persistence: Pick<PlatformProjectionBatchPersistence, "claimProjectionLease">,
  initialLease: PlatformPersistenceProjectionLease,
  requestedLeaseMs: number,
  clock: PlatformProjectionRunnerClock
): ProjectionLeaseHeartbeat {
  const leaseMs = boundedLeaseMs(requestedLeaseMs);
  const heartbeatMs = Math.max(250, Math.min(10_000, Math.floor(leaseMs / 3)));
  let active: PlatformPersistenceProjectionLeaseClaim = initialLease;
  let stopped = false;
  let lost = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> = Promise.resolve();

  const schedule = (): void => {
    if (stopped || lost) return;
    timer = setTimeout(() => {
      timer = undefined;
      inFlight = (async () => {
        const renewedAt = clock.now();
        const renewed = await persistence.claimProjectionLease({
          namespace: initialLease.namespace,
          area: initialLease.area,
          stream: initialLease.stream,
          projectionId: initialLease.projectionId,
          ...(initialLease.organizationId ? { organizationId: initialLease.organizationId } : {}),
          ...(initialLease.spaceId ? { spaceId: initialLease.spaceId } : {}),
          workerId: initialLease.workerId,
          leaseToken: initialLease.leaseToken,
          claimedAt: renewedAt.toISOString(),
          leaseUntil: new Date(renewedAt.getTime() + leaseMs).toISOString()
        });
        if (!renewed) {
          lost = true;
          return;
        }
        active = renewed;
      })().catch(() => {
        lost = true;
      }).finally(schedule);
    }, heartbeatMs);
    timer.unref?.();
  };

  schedule();
  return {
    current: () => active,
    lostLease: () => lost,
    stop: async () => {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
      await inFlight;
    }
  };
}

async function releaseProjectionLease(
  persistence: Pick<PlatformProjectionBatchPersistence, "releaseProjectionLease">,
  release: PlatformPersistenceProjectionLeaseRelease
): Promise<void> {
  await persistence.releaseProjectionLease(release);
}

function boundedLeaseMs(value: number): number {
  return Math.max(1000, Math.min(Number.isFinite(value) ? Math.floor(value) : 30000, 30 * 60 * 1000));
}
