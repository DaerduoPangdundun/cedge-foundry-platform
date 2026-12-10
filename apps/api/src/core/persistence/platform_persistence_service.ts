import type {
  PlatformPersistenceAppendEventOperation,
  PlatformPersistenceEvent,
  PlatformPersistenceEventQuery,
  PlatformPersistenceProjectionBatch,
  PlatformPersistenceProjectionBatchClaim,
  PlatformPersistenceProjectionBatchComplete,
  PlatformPersistenceProjectionCheckpoint,
  PlatformPersistenceProjectionCheckpointKey,
  PlatformPersistenceProjectionLease,
  PlatformPersistenceProjectionLeaseClaim,
  PlatformPersistenceProjectionLeaseRelease,
  PlatformPersistencePrimitiveWriteOperation,
  PlatformPersistenceRecord,
  PlatformPersistenceRecordKey,
  PlatformPersistenceRecordQuery,
  PlatformPersistenceRecordWriteExpectation,
  PlatformPersistenceSetValueOperation,
  PlatformPersistenceStatus,
  PlatformPersistenceStoredEvent,
  PlatformPersistenceTransaction,
  PlatformPersistenceTransactionQuery,
  PlatformPersistenceUpsertRecordOperation,
  PlatformPersistenceValueKey,
  PlatformPersistenceValueQuery,
  PlatformPersistenceValueRecord
} from "./platform_persistence_primitives.js";
import type {
  PlatformPersistenceExtensionWriteOperation,
  PlatformPersistenceExtensions
} from "./platform_persistence_extensions.js";
import type {
  PlatformPersistenceHealthResponse,
  PlatformPersistenceSummaryResponse
} from "./platform_persistence_summary.js";
import type {
  PlatformPersistenceProjectionHealthQuery,
  PlatformPersistenceProjectionHealthResponse
} from "./platform_persistence_projection_health.js";
import type { PlatformPersistenceAdvisoryLockOptions } from "./platform_persistence_advisory_lock.js";

export type {
  PlatformPersistenceAppendEventOperation,
  PlatformPersistenceSetValueOperation,
  PlatformPersistenceUpsertRecordOperation,
  PlatformPersistenceValueRecord
};

export type PlatformPersistenceWriteOperation =
  | PlatformPersistencePrimitiveWriteOperation
  | PlatformPersistenceExtensionWriteOperation;

export interface PlatformPersistenceService extends PlatformPersistenceExtensions {
  /** Only adapters implementing the guarded project/execution/event atomic combination opt in. */
  readonly supportsExecutionProjectBatch?: true;
  status(): PlatformPersistenceStatus;
  ready(): Promise<void>;
  ping(): Promise<PlatformPersistenceHealthResponse>;
  summary(): Promise<PlatformPersistenceSummaryResponse>;
  projectionHealth?(query?: PlatformPersistenceProjectionHealthQuery): Promise<PlatformPersistenceProjectionHealthResponse>;
  getRecord<T>(key: PlatformPersistenceRecordKey): Promise<PlatformPersistenceRecord<T> | null>;
  listRecords<T>(query: PlatformPersistenceRecordQuery): Promise<PlatformPersistenceRecord<T>[]>;
  upsertRecord<T>(record: PlatformPersistenceRecord<T>, expected?: PlatformPersistenceRecordWriteExpectation): Promise<void>;
  getValue<T>(key: PlatformPersistenceValueKey): Promise<T | null>;
  listValues?<T>(query: PlatformPersistenceValueQuery): Promise<PlatformPersistenceValueRecord<T>[]>;
  setValue<T>(key: PlatformPersistenceValueKey, payload: T): Promise<void>;
  appendEvent(event: PlatformPersistenceEvent): Promise<void>;
  listEvents?(query: PlatformPersistenceEventQuery): Promise<PlatformPersistenceStoredEvent[]>;
  appendTransaction?<T>(transaction: PlatformPersistenceTransaction<T>): Promise<PlatformPersistenceTransaction<T>>;
  listTransactions?<T>(query: PlatformPersistenceTransactionQuery): Promise<PlatformPersistenceTransaction<T>[]>;
  getProjectionCheckpoint?<T>(key: PlatformPersistenceProjectionCheckpointKey): Promise<PlatformPersistenceProjectionCheckpoint<T> | null>;
  setProjectionCheckpoint?<T>(checkpoint: PlatformPersistenceProjectionCheckpoint<T>): Promise<void>;
  claimProjectionLease?(claim: PlatformPersistenceProjectionLeaseClaim): Promise<PlatformPersistenceProjectionLease | null>;
  claimProjectionBatch?<T = unknown, TCheckpointState = unknown>(
    claim: PlatformPersistenceProjectionBatchClaim
  ): Promise<PlatformPersistenceProjectionBatch<T, TCheckpointState> | null>;
  completeProjectionBatch?<TCheckpointState = unknown>(
    completion: PlatformPersistenceProjectionBatchComplete<TCheckpointState>
  ): Promise<boolean>;
  releaseProjectionLease?(release: PlatformPersistenceProjectionLeaseRelease): Promise<boolean>;
  writeBatch(operations: PlatformPersistenceWriteOperation[], options?: import("./platform_execution_batch_commit.js").PlatformPersistenceWriteBatchOptions): Promise<void>;
  close?(): Promise<void>;
  withAdvisoryLock?<T>(
    key: string,
    task: () => Promise<T>,
    options?: PlatformPersistenceAdvisoryLockOptions
  ): Promise<T>;
  withAdvisoryLocks?<T>(
    keys: readonly string[],
    task: () => Promise<T>,
    options?: PlatformPersistenceAdvisoryLockOptions
  ): Promise<T>;
}
