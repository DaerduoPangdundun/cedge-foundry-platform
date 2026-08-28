import type {
  WriteExecutionOutboxAlertRecord,
  WriteExecutionOutboxRecord,
  WriteProposalObjectFocus,
  WriteProposalRecord
} from "#shared/actions";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export type PlatformWriteProposalPersistenceFilters = PlatformTenantScope & {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  actionTypeIds?: string[];
  objectFocus?: WriteProposalObjectFocus;
};

export type PlatformWriteExecutionOutboxDrainQuery = PlatformWriteProposalPersistenceFilters & {
  now: string;
  force?: boolean;
};

export type PlatformWriteExecutionOutboxClaimRequest = PlatformWriteExecutionOutboxDrainQuery & {
  workerId: string;
  leaseTokenSeed: string;
  leaseUntil: string;
};

export interface PlatformWriteExecutionOutboxClaimFence {
  workerId: string;
  leaseToken: string;
  leaseUntil: string;
  fence: number;
}

export interface PlatformWriteExecutionOutboxClaim extends PlatformWriteExecutionOutboxClaimFence {
  outbox: WriteExecutionOutboxRecord;
}

export interface PlatformWriteExecutionOutboxRenewRequest extends PlatformTenantScope, PlatformWriteExecutionOutboxClaimFence {
  outboxId: string;
  now: string;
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

export interface PlatformWriteProposalPersistence {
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
  ): Promise<PlatformWriteExecutionOutboxClaimFence | null>;
  upsertWriteExecutionOutbox(
    namespace: string,
    outbox: WriteExecutionOutboxRecord,
    event: PlatformGovernedWriteAuditEvent,
    expectedClaim?: PlatformWriteExecutionOutboxClaimFence
  ): Promise<void>;
}
