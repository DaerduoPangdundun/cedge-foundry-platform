import type { PlatformPersistenceStatus } from "./platform_persistence_primitives.js";

export type PlatformPersistenceProjectionReadinessStatus =
  | "ready"
  | "lagging"
  | "leased"
  | "stale_lease";

export interface PlatformPersistenceProjectionLeaseHealthInput {
  workerId: string;
  claimedAt: string;
  leaseUntil: string;
  updatedAt?: string;
}

export interface PlatformPersistenceProjectionLeaseHealth extends PlatformPersistenceProjectionLeaseHealthInput {
  status: "active" | "expired";
}

export interface PlatformPersistenceProjectionHealthRecordInput {
  namespace: string;
  area: string;
  projectionId: string;
  stream: string;
  organizationId?: string;
  spaceId?: string;
  checkpointSeq?: number;
  checkpointUpdatedAt?: string;
  snapshotTransactionId?: string;
  snapshotAt?: string;
  latestTransactionSeq?: number;
  latestTransactionAt?: string;
  lease?: PlatformPersistenceProjectionLeaseHealthInput;
}

export interface PlatformPersistenceProjectionHealthRecord
  extends Omit<PlatformPersistenceProjectionHealthRecordInput, "lease"> {
  status: PlatformPersistenceProjectionReadinessStatus;
  checkpointSeq: number;
  latestTransactionSeq: number;
  pendingTransactions: number;
  diagnostics: string[];
  lease?: PlatformPersistenceProjectionLeaseHealth;
}

export interface PlatformPersistenceProjectionHealthResponse {
  ok: boolean;
  kind: "platform_persistence_projection_health";
  generatedAt: string;
  status: PlatformPersistenceStatus;
  summary: {
    projections: number;
    ready: number;
    lagging: number;
    leased: number;
    staleLeases: number;
    activeLeases: number;
    pendingTransactions: number;
    maxPendingTransactions: number;
  };
  projections: PlatformPersistenceProjectionHealthRecord[];
}

export interface PlatformPersistenceProjectionHealthInput {
  ok?: boolean;
  generatedAt: string;
  status: PlatformPersistenceStatus;
  projections?: PlatformPersistenceProjectionHealthRecordInput[];
}

export interface PlatformPersistenceProjectionHealthQuery {
  namespace?: string;
  area?: string;
  stream?: string;
  projectionId?: string;
  limit?: number;
}

export function platformPersistenceProjectionHealth(
  input: PlatformPersistenceProjectionHealthInput
): PlatformPersistenceProjectionHealthResponse {
  const projections = (input.projections ?? [])
    .map((projection) => platformPersistenceProjectionHealthRecord(projection, input.generatedAt))
    .sort((left, right) =>
      left.namespace.localeCompare(right.namespace) ||
      left.area.localeCompare(right.area) ||
      left.stream.localeCompare(right.stream) ||
      left.projectionId.localeCompare(right.projectionId)
    );
  const summary = {
    projections: projections.length,
    ready: projections.filter((projection) => projection.status === "ready").length,
    lagging: projections.filter((projection) => projection.status === "lagging").length,
    leased: projections.filter((projection) => projection.status === "leased").length,
    staleLeases: projections.filter((projection) => projection.status === "stale_lease").length,
    activeLeases: projections.filter((projection) => projection.lease?.status === "active").length,
    pendingTransactions: projections.reduce((total, projection) => total + projection.pendingTransactions, 0),
    maxPendingTransactions: projections.reduce(
      (max, projection) => Math.max(max, projection.pendingTransactions),
      0
    )
  };

  return {
    ok: input.ok ?? summary.staleLeases === 0,
    kind: "platform_persistence_projection_health",
    generatedAt: input.generatedAt,
    status: input.status,
    summary,
    projections
  };
}

function platformPersistenceProjectionHealthRecord(
  input: PlatformPersistenceProjectionHealthRecordInput,
  generatedAt: string
): PlatformPersistenceProjectionHealthRecord {
  const { lease: _inputLease, ...recordInput } = input;
  const checkpointSeq = boundedSequence(input.checkpointSeq);
  const latestTransactionSeq = boundedSequence(input.latestTransactionSeq);
  const pendingTransactions = Math.max(0, latestTransactionSeq - checkpointSeq);
  const lease = input.lease ? projectionLeaseHealth(input.lease, generatedAt) : undefined;
  const diagnostics: string[] = [];
  if (pendingTransactions > 0) {
    diagnostics.push(`projection is ${pendingTransactions} transaction(s) behind stream ${input.stream}`);
  }
  if (lease?.status === "expired") {
    diagnostics.push(`projection lease for worker ${lease.workerId} expired at ${lease.leaseUntil}`);
  }

  return {
    ...recordInput,
    checkpointSeq,
    latestTransactionSeq,
    pendingTransactions,
    status: projectionReadinessStatus(pendingTransactions, lease),
    diagnostics,
    ...(lease ? { lease } : {})
  };
}

function projectionLeaseHealth(
  lease: PlatformPersistenceProjectionLeaseHealthInput,
  generatedAt: string
): PlatformPersistenceProjectionLeaseHealth {
  return {
    ...lease,
    status: lease.leaseUntil <= generatedAt ? "expired" : "active"
  };
}

function projectionReadinessStatus(
  pendingTransactions: number,
  lease: PlatformPersistenceProjectionLeaseHealth | undefined
): PlatformPersistenceProjectionReadinessStatus {
  if (lease?.status === "expired") return "stale_lease";
  if (pendingTransactions > 0) return "lagging";
  if (lease?.status === "active") return "leased";
  return "ready";
}

function boundedSequence(value: number | undefined): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value ?? 0));
}
