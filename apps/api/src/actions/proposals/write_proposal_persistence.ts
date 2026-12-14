import type {
  ActionNotificationInboxRecord,
  WriteExecutionOutboxAlertRecord,
  WriteExecutionOutboxInterruptedDispatch,
  WriteExecutionOutboxRecord,
  WriteProposalObjectFocus,
  WriteProposalRecord
} from "#shared/actions";
import { writeProposalTargetsObjectFocus } from "#shared/actions";
import type { PlatformPersistenceRecordCursor } from "../../core/persistence/platform_persistence_primitives.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export type ProposalLifecycleScope = PlatformTenantScope & { projectId?: string; resourceId?: string; resourceType?: string };

export type PlatformWriteProposalPersistenceFilters = ProposalLifecycleScope & {
  /** DatasetKernel snapshots treat missing project/resource IDs as absent, not wildcards. */
  exactDatasetScope?: true;
  actionTypeIds?: string[];
  proposalStatuses?: WriteProposalRecord["status"][];
  objectFocus?: WriteProposalObjectFocus;
  parameterEquals?: Record<string, string>;
  before?: { createdAt: string; proposalId: string };
};

export function actionWriteMatchesScope(
  record: ProposalLifecycleScope,
  filters?: PlatformWriteProposalPersistenceFilters
): boolean {
  if (!filters) return true;
  if (filters.organizationId && record.organizationId !== filters.organizationId) return false;
  if (filters.spaceId && record.spaceId !== filters.spaceId) return false;
  if (filters.resourceType && record.resourceType !== filters.resourceType) return false;
  if (filters.exactDatasetScope) {
    return (record.projectId ?? "") === (filters.projectId ?? "")
      && (record.resourceId ?? "") === (filters.resourceId ?? "");
  }
  return (!filters.projectId || record.projectId === filters.projectId)
    && (!filters.resourceId || record.resourceId === filters.resourceId);
}

export function writeProposalMatchesListQuery(proposal: WriteProposalRecord, filters: PlatformWriteProposalPersistenceFilters): boolean {
  if (filters.proposalStatuses && !filters.proposalStatuses.includes(proposal.status)) return false;
  if (Object.entries(filters.parameterEquals ?? {}).some(([key, value]) => proposal.parameters?.[key] !== value)) return false;
  if (filters.before && (proposal.createdAt.localeCompare(filters.before.createdAt) > 0 ||
    (proposal.createdAt === filters.before.createdAt && proposal.proposalId.localeCompare(filters.before.proposalId) >= 0))) return false;
  if (filters.actionTypeIds?.length && !filters.actionTypeIds.includes(proposal.actionTypeId ?? "")) return false;
  return !filters.objectFocus || writeProposalTargetsObjectFocus(proposal, filters.objectFocus);
}

export type PlatformWriteExecutionOutboxDrainQuery = PlatformWriteProposalPersistenceFilters & {
  now: string;
  force?: boolean;
};

export function writeOutboxEligibleForDrain(outbox: WriteExecutionOutboxRecord, now: string, force: boolean): boolean {
  return (outbox.status === "waiting_executor" || outbox.status === "ready_for_retry")
    && (force || !outbox.nextRetryAt || outbox.nextRetryAt <= now);
}

export type PlatformActionNotificationInboxFilters = ProposalLifecycleScope & {
  userId: string;
  groupIds?: string[];
  cursor?: PlatformPersistenceRecordCursor;
};

export interface PlatformActionNotificationInboxPage {
  notifications: ActionNotificationInboxRecord[];
  nextCursor: PlatformPersistenceRecordCursor | null;
}

export const WRITE_EXECUTION_OUTBOX_MIN_LEASE_MS = 1_000;
export const WRITE_EXECUTION_OUTBOX_MAX_LEASE_MS = 30 * 60_000;

export type PlatformWriteExecutionOutboxClaimRequest = PlatformWriteProposalPersistenceFilters & {
  force?: boolean;
  workerId: string;
  leaseTokenSeed: string;
  leaseDurationMs: number;
};

export interface PlatformWriteExecutionOutboxClaimFence {
  workerId: string;
  leaseToken: string;
  leaseUntil: string;
  fence: number;
}

export interface PlatformWriteExecutionOutboxClaim extends PlatformWriteExecutionOutboxClaimFence {
  outbox: WriteExecutionOutboxRecord;
  interruptedDispatch?: WriteExecutionOutboxInterruptedDispatch;
}

export interface PlatformWriteExecutionOutboxRelease extends Pick<PlatformWriteExecutionOutboxClaimFence, "workerId" | "leaseToken" | "fence"> {
  outboxId: string;
}

export interface PlatformWriteExecutionOutboxRenewRequest extends PlatformTenantScope, PlatformWriteExecutionOutboxRelease {
  leaseDurationMs: number;
  beginDispatch?: true;
}

export interface PlatformWriteExecutionOutboxRenewal extends PlatformWriteExecutionOutboxClaimFence {
  dispatchStartedAt?: string;
}

export interface PlatformGovernedWriteAuditEvent extends PlatformTenantScope {
  namespace: string;
  eventType: string;
  subjectId: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface GovernedWriteProposalUpsertOperation extends PlatformTenantScope {
  kind: "governed-write.proposal.upsert";
  namespace: string;
  proposal: WriteProposalRecord;
  event: PlatformGovernedWriteAuditEvent;
}

export interface GovernedWriteExecutionOutboxUpsertOperation extends PlatformTenantScope {
  kind: "governed-write.execution-outbox.upsert";
  namespace: string;
  outbox: WriteExecutionOutboxRecord;
  event: PlatformGovernedWriteAuditEvent;
  expectedClaim?: PlatformWriteExecutionOutboxClaimFence;
}

export type ProposalLifecycleState = Pick<WriteProposalRecord, "proposalId" | "status">;

export interface WriteExecutionOutboxRecoveryRow {
  outbox: WriteExecutionOutboxRecord;
  cursor: PlatformPersistenceRecordCursor;
}

type TerminalReceiptOutbox = WriteExecutionOutboxRecord & { status: "executed" | "failed" | "reverted" };

export function hasTerminalExecutionReceipt(outbox: WriteExecutionOutboxRecord): outbox is TerminalReceiptOutbox {
  return outbox.status === "executed" || outbox.status === "failed" || outbox.status === "reverted";
}

export function inMemoryTerminalOutboxRecoveryPage(
  outboxes: readonly WriteExecutionOutboxRecord[],
  limit: number,
  before?: PlatformPersistenceRecordCursor
): WriteExecutionOutboxRecoveryRow[] {
  return outboxes
    .filter(hasTerminalExecutionReceipt)
    .map(outbox => ({ outbox, cursor: { updatedAt: outbox.updatedAt, recordId: outbox.outboxId } }))
    .filter(({ cursor }) => !before || compareRecoveryCursors(cursor, before) > 0)
    .sort((left, right) => compareRecoveryCursors(left.cursor, right.cursor))
    .slice(0, limit);
}

function compareRecoveryCursors(left: PlatformPersistenceRecordCursor, right: PlatformPersistenceRecordCursor): number {
  if (left.updatedAt !== right.updatedAt) return left.updatedAt > right.updatedAt ? -1 : 1;
  if (left.recordId === right.recordId) return 0;
  return left.recordId > right.recordId ? -1 : 1;
}

export function proposalLifecycleIds(ids: readonly string[]): string[] {
  if (ids.length > 200 || ids.some(id => typeof id !== "string" || !id || id.trim() !== id)) {
    throw new Error("Proposal lifecycle reads require at most 200 non-empty proposal IDs.");
  }
  return [...new Set(ids)];
}

export interface PlatformWriteProposalPersistence {
  appendWriteAuditEvent?(event: PlatformGovernedWriteAuditEvent): Promise<void>;
  /** Automatic-intake candidates only: any draft, or an approved record with
   * a nonempty string policyId. Policy matching and all execution grants remain fresh. */
  hasPendingIntakeProposals?(
    namespace: string,
    scope: Required<Pick<ProposalLifecycleScope, "organizationId" | "spaceId" | "projectId">>
  ): Promise<boolean>;
  /** Internal recovery projection. Older providers may omit it; callers must
   * then use durable individual reads, never substitute process cache state. */
  getWriteProposalLifecycleStates?(
    namespace: string,
    proposalIds: readonly string[],
    scope: ProposalLifecycleScope
  ): Promise<ProposalLifecycleState[]>;
  getWriteProposal(
    namespace: string,
    proposalId: string,
    filters?: PlatformWriteProposalPersistenceFilters
  ): Promise<WriteProposalRecord | null>;
  listWriteProposals(
    namespace: string,
    limit: number,
    filters?: PlatformWriteProposalPersistenceFilters
  ): Promise<WriteProposalRecord[]>;
  listAllWriteProposals(
    namespace: string,
    filters?: PlatformWriteProposalPersistenceFilters
  ): Promise<WriteProposalRecord[]>;
  upsertWriteProposal(
    namespace: string,
    proposal: WriteProposalRecord,
    event: PlatformGovernedWriteAuditEvent
  ): Promise<void>;
  listWriteExecutionOutbox(
    namespace: string,
    limit: number,
    filters?: PlatformWriteProposalPersistenceFilters
  ): Promise<WriteExecutionOutboxRecord[]>;
  /** Internal recovery page ordered by descending update time and outbox ID. */
  listWriteExecutionOutboxRecoveryPage(
    namespace: string,
    limit: number,
    scope: ProposalLifecycleScope,
    before?: PlatformPersistenceRecordCursor
  ): Promise<WriteExecutionOutboxRecoveryRow[]>;
  listActionNotificationInbox?(
    namespace: string,
    limit: number,
    filters: PlatformActionNotificationInboxFilters
  ): Promise<PlatformActionNotificationInboxPage>;
  listWriteExecutionOutboxAlerts?(
    namespace: string,
    limit: number,
    filters?: PlatformWriteProposalPersistenceFilters
  ): Promise<WriteExecutionOutboxAlertRecord[]>;
  listAllWriteExecutionOutbox(
    namespace: string,
    filters?: PlatformWriteProposalPersistenceFilters
  ): Promise<WriteExecutionOutboxRecord[]>;
  getWriteExecutionOutbox(
    namespace: string,
    outboxId: string,
    filters?: PlatformWriteProposalPersistenceFilters
  ): Promise<WriteExecutionOutboxRecord | null>;
  listWriteExecutionOutboxForDrain(
    namespace: string,
    limit: number,
    query: PlatformWriteExecutionOutboxDrainQuery
  ): Promise<WriteExecutionOutboxRecord[]>;
  claimWriteExecutionOutbox?(
    namespace: string,
    limit: number,
    request: PlatformWriteExecutionOutboxClaimRequest
  ): Promise<PlatformWriteExecutionOutboxClaim[]>;
  renewWriteExecutionOutboxClaim?(
    namespace: string,
    request: PlatformWriteExecutionOutboxRenewRequest
  ): Promise<PlatformWriteExecutionOutboxRenewal | null>;
  /** Only for claims whose dispatch never started. */
  releaseWriteExecutionOutboxClaims?(
    namespace: string,
    scope: ProposalLifecycleScope,
    claims: PlatformWriteExecutionOutboxRelease[]
  ): Promise<void>;
  upsertWriteExecutionOutbox(
    namespace: string,
    outbox: WriteExecutionOutboxRecord,
    event: PlatformGovernedWriteAuditEvent,
    expectedClaim?: PlatformWriteExecutionOutboxClaimFence
  ): Promise<void>;
}
