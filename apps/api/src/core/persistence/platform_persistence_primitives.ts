import type { PlatformPersistenceWriteOperation } from "./platform_persistence_service.js";

export type PlatformPersistenceBackend = "postgres" | "memory";
export type PlatformPersistenceState = "initializing" | "ready" | "error";
export type PlatformPersistenceTransactionType = "SNAPSHOT" | "APPEND" | "UPDATE" | "DELETE";

export interface PlatformPersistenceStatus {
  enabled: boolean;
  backend: PlatformPersistenceBackend;
  state: PlatformPersistenceState;
  database?: string;
  user?: string;
  host?: string;
  error?: string;
}

export interface PlatformPersistenceKey {
  namespace: string;
  area: string;
  organizationId?: string;
  spaceId?: string;
}

export interface PlatformPersistenceRecordKey extends PlatformPersistenceKey {
  recordType: string;
  recordId: string;
}

export interface PlatformPersistenceRecord<T = unknown> extends PlatformPersistenceRecordKey {
  payload: T;
  createdAt: string;
  updatedAt: string;
  organizationId?: string;
  spaceId?: string;
}

export interface PlatformPersistenceRecordWriteExpectation {
  updatedAt?: string;
  payloadStatus?: string;
}

export interface PlatformPersistenceRecordPayloadTextFilter {
  path: string[];
  equals: string;
}

export interface PlatformPersistenceRecordCursor {
  updatedAt: string;
  recordId: string;
}

export interface PlatformPersistenceRecordQuery extends PlatformPersistenceKey {
  recordType: string;
  limit?: number;
  cursor?: string;
  // Legacy compatibility only; cursor pagination is preferred for large scans.
  offset?: number;
  payloadTextFilters?: PlatformPersistenceRecordPayloadTextFilter[];
}

export interface PlatformPersistenceValueKey extends PlatformPersistenceKey {
  key: string;
}

export interface PlatformPersistenceValueRecord<T = unknown> extends PlatformPersistenceValueKey {
  payload: T;
  updatedAt: string;
  organizationId?: string;
  spaceId?: string;
}

export interface PlatformPersistenceValueCursor {
  updatedAt: string;
  key: string;
}

export interface PlatformPersistenceValueQuery extends PlatformPersistenceKey {
  limit?: number;
  cursor?: string;
  // Legacy compatibility only; cursor pagination is preferred for large scans.
  offset?: number;
  keyPrefix?: string;
}

export interface PlatformPersistenceEvent extends PlatformPersistenceKey {
  eventType: string;
  recordId?: string;
  payload: Record<string, unknown>;
}

export interface PlatformPersistenceStoredEvent extends PlatformPersistenceEvent {
  eventId: string;
  createdAt: string;
}

export interface PlatformPersistenceEventCursor {
  createdAt: string;
  eventId: string;
}

export interface PlatformPersistenceEventQuery extends PlatformPersistenceKey {
  eventTypes?: string[];
  recordId?: string;
  createdAtFrom?: string;
  createdAtTo?: string;
  cursor?: string;
  payloadTextFilters?: PlatformPersistenceRecordPayloadTextFilter[];
  limit?: number;
}

export interface PlatformPersistenceTransaction<T = unknown> extends PlatformPersistenceKey {
  transactionSeq?: number;
  transactionId: string;
  stream: string;
  transactionType: PlatformPersistenceTransactionType;
  subjectId?: string;
  payload: T;
  createdAt: string;
  createdBy?: string;
}

export interface PlatformPersistenceTransactionQuery extends PlatformPersistenceKey {
  stream: string;
  transactionId?: string;
  subjectId?: string;
  afterSeq?: number;
  limit?: number;
}

export interface PlatformPersistenceProjectionCheckpoint<T = unknown> extends PlatformPersistenceKey {
  projectionId: string;
  stream: string;
  checkpointSeq: number;
  snapshotTransactionId?: string;
  snapshotAt?: string;
  state?: T;
  updatedAt: string;
}

export interface PlatformPersistenceProjectionCheckpointKey extends PlatformPersistenceKey {
  projectionId: string;
  stream: string;
}

export interface PlatformPersistenceProjectionLeaseKey extends PlatformPersistenceKey {
  projectionId: string;
  stream: string;
}

export interface PlatformPersistenceProjectionLeaseClaim extends PlatformPersistenceProjectionLeaseKey {
  workerId: string;
  leaseToken: string;
  claimedAt: string;
  leaseUntil: string;
}

export interface PlatformPersistenceProjectionLeaseRelease extends PlatformPersistenceProjectionLeaseKey {
  workerId: string;
  leaseToken: string;
}

export interface PlatformPersistenceProjectionLease extends PlatformPersistenceProjectionLeaseClaim {
  organizationId?: string;
  spaceId?: string;
  updatedAt: string;
}

export interface PlatformPersistenceProjectionBatchClaim extends PlatformPersistenceProjectionLeaseClaim {
  limit?: number;
}

export interface PlatformPersistenceProjectionBatch<T = unknown, TCheckpointState = unknown> {
  lease: PlatformPersistenceProjectionLease;
  checkpoint: PlatformPersistenceProjectionCheckpoint<TCheckpointState> | null;
  transactions: PlatformPersistenceTransaction<T>[];
}

export interface PlatformPersistenceProjectionBatchComplete<TCheckpointState = unknown> extends PlatformPersistenceProjectionLeaseRelease {
  checkpoint: PlatformPersistenceProjectionCheckpoint<TCheckpointState>;
  operations?: PlatformPersistenceWriteOperation[];
}

export interface PlatformPersistenceUpsertRecordOperation<T = unknown> {
  kind: "record.upsert";
  record: PlatformPersistenceRecord<T>;
  expected?: PlatformPersistenceRecordWriteExpectation;
}

export interface PlatformPersistenceSetValueOperation<T = unknown> {
  kind: "value.set";
  key: PlatformPersistenceValueKey;
  payload: T;
}

export interface PlatformPersistenceAppendEventOperation {
  kind: "event.append";
  event: PlatformPersistenceEvent;
}

export interface PlatformPersistenceAppendTransactionOperation<T = unknown> {
  kind: "transaction.append";
  transaction: PlatformPersistenceTransaction<T>;
}

export interface PlatformPersistenceSetProjectionCheckpointOperation<T = unknown> {
  kind: "projection-checkpoint.set";
  checkpoint: PlatformPersistenceProjectionCheckpoint<T>;
}

export type PlatformPersistencePrimitiveWriteOperation =
  | PlatformPersistenceUpsertRecordOperation
  | PlatformPersistenceSetValueOperation
  | PlatformPersistenceAppendEventOperation
  | PlatformPersistenceAppendTransactionOperation
  | PlatformPersistenceSetProjectionCheckpointOperation;
