import type {
  DataConnectionSourceInstance,
  DataConnectionSyncRunRecord,
  DataConnectionSyncRunStatus,
  DataConnectionSyncSnapshot
} from "./data_connection_core.js";
import type {
  DataConnectionConnectorAgentLease,
  DataConnectionConnectorDiagnostic,
  DataConnectionConnectorWriteBackAction,
  DataConnectionConnectorWriteBackRecord,
  DataConnectionConnectorWriteBackResult,
  DataConnectionConnectorWriteBackResponse,
  DataConnectionConnectorWriteBackStatus
} from "./data_connection_connectors.js";
import type {
  DataConnectionOperationRecord,
  DataConnectionOperationStatus,
  DataConnectionSourceHealthRecord
} from "./data_connection_operations.js";
import type { PageEnvelope } from "../../pagination.js";

export interface DataConnectionSyncRunResponse {
  ok: boolean;
  kind: "data_connection_sync_run";
  generatedAt: string;
  root: string;
  runs: DataConnectionSyncRunRecord[];
  snapshots?: DataConnectionSyncSnapshot[];
  summary: {
    requested: number;
    completed: number;
    blocked: number;
    queued: number;
    rows: number;
  };
}

export interface DataConnectionSyncRunCursor {
  startedAt: string;
  runId: string;
}

export interface DataConnectionSyncRunsResponse extends PageEnvelope<DataConnectionSyncRunRecord, DataConnectionSyncRunCursor> {
    ok: boolean;
    kind: "data_connection_sync_runs";
    generatedAt: string;
    root: string;
}

export interface DataConnectionOperationResponse {
  ok: boolean;
  kind: "data_connection_operation";
  generatedAt: string;
  root: string;
  operation: DataConnectionOperationRecord;
}

export interface DataConnectionWriteBackRequest {
  sourceTypeId: string;
  idempotencyKey?: string;
  objectRef: string;
  action: DataConnectionConnectorWriteBackAction;
  records: DataConnectionConnectorWriteBackRecord[];
  dryRun?: boolean;
  justification?: string;
  requestedBy?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  organizationId?: string;
  spaceId?: string;
  branchName?: string;
}

export interface DataConnectionWriteBackProposal {
  proposalId: string;
  status: "dry_run_ready" | "approved" | "rejected" | "blocked" | "execution_failed" | "execution_recorded";
  approvalRequired: boolean;
  executionMode: "dry_run" | "live_write";
  title: string;
  target: string;
  requestedBy?: string;
  createdAt: string;
  dryRun: boolean;
  nextActions: string[];
}

export interface DataConnectionWriteBackProposalExecutionAttempt {
  attemptId: string;
  operationId: string;
  status: "completed" | "blocked";
  attemptedAt: string;
  attemptedBy?: string;
  recordCount: number;
  completedCount: number;
  blockedCount: number;
  detail: string;
  blockers: string[];
  writes?: DataConnectionConnectorWriteBackResult[];
}

export type DataConnectionWriteBackProposalDispatchReason =
  | "connector_outcome_unknown"
  | "partial_completion"
  | "invalid_connector_response";

export interface DataConnectionWriteBackProposalExecutionDispatch {
  dispatchId: string;
  startedAt: string;
  state: "dispatching" | "uncertain";
  reason?: DataConnectionWriteBackProposalDispatchReason;
}

export interface DataConnectionWriteBackProposalRecord extends DataConnectionWriteBackProposal {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  organizationId?: string;
  spaceId?: string;
  branchName?: string;
  sourceTypeId: string;
  objectRef: string;
  sourceId?: string;
  operationId: string;
  executionOperationId?: string;
  action: DataConnectionConnectorWriteBackAction;
  records: DataConnectionConnectorWriteBackRecord[];
  recordCount: number;
  blockedCount: number;
  completedCount: number;
  executedAt?: string;
  executedBy?: string;
  executionReason?: string;
  executionAttempts?: DataConnectionWriteBackProposalExecutionAttempt[];
  executionDispatch?: DataConnectionWriteBackProposalExecutionDispatch;
  nextRetryAt?: string;
  retryAfterSeconds?: number;
  approvedBy?: string;
  rejectedBy?: string;
  decidedAt?: string;
  decisionReason?: string;
  changeTicket?: string;
  reconciledAt?: string;
  reconciledBy?: string;
  reconciliationReason?: string;
  fieldReconciliations?: DataConnectionWriteBackProposalFieldReconciliation[];
}

export interface DataConnectionWriteBackProposalFieldReconciliation {
  recordId?: string;
  field: string;
  action: "keep_proposed" | "accept_current" | "use_value";
  proposedValue?: unknown;
  currentValue?: unknown;
  baselineValue?: unknown;
  resolvedValue?: unknown;
}

export interface DataConnectionWriteBackResponse {
  ok: boolean;
  kind: "data_connection_writeback";
  generatedAt: string;
  proposal: DataConnectionWriteBackProposal;
  connector: DataConnectionConnectorWriteBackResponse;
  operation: DataConnectionOperationRecord;
  summary: {
    requested: number;
    completed: number;
    blocked: number;
    dryRun: boolean;
  };
}

export interface DataConnectionWriteBackProposalsResponse {
  ok: boolean;
  kind: "data_connection_writeback_proposals";
  generatedAt: string;
  proposals: DataConnectionWriteBackProposalRecord[];
  summary: DataConnectionWriteBackProposalQueueSummary;
  auditTrail: DataConnectionWriteBackProposalAuditEntry[];
}

export interface DataConnectionWriteBackProposalQueueSummary {
  total: number;
  review: number;
  approved: number;
  runnable: number;
  waitingRetry: number;
  failed: number;
  executed: number;
  rejected: number;
  fieldConflicts: number;
  editedResolutions: number;
  oldestReviewAt?: string;
  nextRetryAt?: string;
  latestFailureAt?: string;
  latestExecutedAt?: string;
  activity?: DataConnectionWriteBackProposalActivityBucket[];
}

export interface DataConnectionWriteBackProposalActivityBucket {
  date: string;
  created: number;
  approved: number;
  rejected: number;
  executed: number;
  failed: number;
  reconciled: number;
}

export interface DataConnectionWriteBackProposalAuditEntry {
  proposalId: string;
  event:
    | "created"
    | "approved"
    | "rejected"
    | "execution_attempted"
    | "execution_recorded"
    | "execution_failed"
    | "reconciled";
  at: string;
  actor?: string;
  projectId?: string;
  resourceId?: string;
  sourceTypeId: string;
  objectRef: string;
  action: DataConnectionConnectorWriteBackAction;
  operationId?: string;
  attemptId?: string;
  status: DataConnectionWriteBackProposalRecord["status"] | DataConnectionWriteBackProposalExecutionAttempt["status"];
  recordCount: number;
  completedCount?: number;
  blockedCount?: number;
  changeTicket?: string;
  reason?: string;
  detail?: string;
}

export interface DataConnectionWriteBackProposalDecisionRequest {
  actor?: string;
  reason?: string;
  changeTicket?: string;
}

export interface DataConnectionWriteBackProposalResponse {
  ok: boolean;
  kind: "data_connection_writeback_proposal";
  generatedAt: string;
  proposal: DataConnectionWriteBackProposalRecord;
}

export interface DataConnectionWriteBackProposalExecutionRequest {
  actor?: string;
  reason?: string;
}

export interface DataConnectionWriteBackProposalReconcileRequest {
  actor?: string;
  reason?: string;
  fieldResolutions?: DataConnectionWriteBackProposalFieldReconciliation[];
}

export interface DataConnectionWriteBackProposalExecutionResponse {
  ok: boolean;
  kind: "data_connection_writeback_proposal_execution";
  generatedAt: string;
  proposal: DataConnectionWriteBackProposalRecord;
  connector: DataConnectionConnectorWriteBackResponse;
  operation: DataConnectionOperationRecord;
  summary: {
    requested: number;
    completed: number;
    blocked: number;
    dryRun: boolean;
  };
}

export interface DataConnectionWriteBackProposalDrainRequest {
  actor?: string;
  reason?: string;
  limit?: number;
  autoReconcileRevisionConflicts?: boolean;
}

export interface DataConnectionWriteBackProposalDrainResponse {
  ok: boolean;
  kind: "data_connection_writeback_proposal_drain";
  generatedAt: string;
  executions: DataConnectionWriteBackProposalExecutionResponse[];
  skipped: DataConnectionWriteBackProposalRecord[];
  summary: {
    requested: number;
    executed: number;
    completed: number;
    blocked: number;
    reconciled: number;
    skipped: number;
  };
}

export interface DataConnectionOperationCursor {
  finishedAt: string;
  operationId: string;
}

export interface DataConnectionOperationsResponse extends PageEnvelope<DataConnectionOperationRecord, DataConnectionOperationCursor> {
    ok: boolean;
    kind: "data_connection_operations";
    generatedAt: string;
    root: string;
}

export interface DataConnectionSourceInstancesResponse {
  ok: boolean;
  kind: "data_connection_source_instances";
  generatedAt: string;
  total: number;
  sourceInstances: DataConnectionSourceInstance[];
}

export interface DataConnectionSyncSnapshotCursor {
  finishedAt: string;
  snapshotId: string;
}

export interface DataConnectionSyncSnapshotsResponse extends PageEnvelope<DataConnectionSyncSnapshot, DataConnectionSyncSnapshotCursor> {
    ok: boolean;
    kind: "data_connection_sync_snapshots";
    generatedAt: string;
    root: string;
    total: number;
    totalMode?: "exact" | "lower_bound";
}

export interface DataConnectionSourceHealthRecordsResponse {
  ok: boolean;
  kind: "data_connection_source_health_records";
  generatedAt: string;
  total: number;
  healthRecords: DataConnectionSourceHealthRecord[];
  summary: {
    ready: number;
    partial: number;
    blocked: number;
    planned: number;
    configured: number;
    unconfigured: number;
  };
}

export function hasUnresolvedDataConnectionWriteBackDispatch(
  proposal: Pick<DataConnectionWriteBackProposalRecord, "status" | "executionDispatch" | "executionAttempts">
): boolean {
  const nonterminal = proposal.status === "approved" || proposal.status === "execution_failed"
    || proposal.status === "dry_run_ready" || proposal.status === "blocked";
  return proposal.executionDispatch != null || (
    Array.isArray(proposal.executionAttempts) && proposal.executionAttempts.some((attempt) =>
      (attempt?.status === "blocked" && typeof attempt.completedCount === "number" && attempt.completedCount > 0)
      || (nonterminal && attempt?.status === "completed")
    )
  );
}
