import type {
  DataConnectionWriteBackProposalAuditEntry,
  DataConnectionWriteBackProposalExecutionResponse,
  DataConnectionWriteBackProposalRecord
} from "#shared/data-connection";

export function boundedWriteBackProposalLimit(limit = 30): number {
  return Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 30, 200));
}

export function boundedWriteBackProposalDrainLimit(limit = 10): number {
  return Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 10, 50));
}

export function writeBackProposalAuditTrail(
  proposals: DataConnectionWriteBackProposalRecord[]
): DataConnectionWriteBackProposalAuditEntry[] {
  return proposals
    .flatMap((proposal) => writeBackProposalAuditEntries(proposal))
    .sort((left, right) => right.at.localeCompare(left.at) || right.proposalId.localeCompare(left.proposalId));
}

function writeBackProposalAuditEntries(
  proposal: DataConnectionWriteBackProposalRecord
): DataConnectionWriteBackProposalAuditEntry[] {
  const entries: DataConnectionWriteBackProposalAuditEntry[] = [{
    ...writeBackProposalAuditBase(proposal),
    event: "created",
    at: proposal.createdAt,
    status: proposal.status,
    recordCount: proposal.recordCount,
    completedCount: proposal.completedCount,
    blockedCount: proposal.blockedCount,
    ...writeBackProposalAuditFields({
      actor: proposal.requestedBy,
      operationId: proposal.operationId,
      reason: proposal.nextActions.join("; ")
    })
  }];
  if (proposal.decidedAt && proposal.approvedBy) {
    entries.push({
      ...writeBackProposalAuditBase(proposal),
      event: "approved",
      at: proposal.decidedAt,
      status: proposal.status,
      recordCount: proposal.recordCount,
      ...writeBackProposalAuditFields({
        actor: proposal.approvedBy,
        changeTicket: proposal.changeTicket,
        reason: proposal.decisionReason
      })
    });
  }
  if (proposal.decidedAt && (proposal.rejectedBy || proposal.status === "rejected")) {
    entries.push({
      ...writeBackProposalAuditBase(proposal),
      event: "rejected",
      at: proposal.decidedAt,
      status: proposal.status,
      recordCount: proposal.recordCount,
      ...writeBackProposalAuditFields({
        actor: proposal.rejectedBy,
        changeTicket: proposal.changeTicket,
        reason: proposal.decisionReason
      })
    });
  }
  for (const attempt of proposal.executionAttempts ?? []) {
    entries.push({
      ...writeBackProposalAuditBase(proposal),
      event: "execution_attempted",
      at: attempt.attemptedAt,
      status: attempt.status,
      recordCount: attempt.recordCount,
      completedCount: attempt.completedCount,
      blockedCount: attempt.blockedCount,
      ...writeBackProposalAuditFields({
        actor: attempt.attemptedBy,
        operationId: attempt.operationId,
        attemptId: attempt.attemptId,
        detail: attempt.detail,
        reason: attempt.blockers.join("; ")
      })
    });
  }
  if (proposal.executedAt && proposal.status === "execution_recorded") {
    entries.push({
      ...writeBackProposalAuditBase(proposal),
      event: "execution_recorded",
      at: proposal.executedAt,
      status: proposal.status,
      recordCount: proposal.recordCount,
      completedCount: proposal.completedCount,
      blockedCount: proposal.blockedCount,
      ...writeBackProposalAuditFields({
        actor: proposal.executedBy,
        operationId: proposal.executionOperationId,
        reason: proposal.executionReason
      })
    });
  }
  if (proposal.status === "execution_failed" || proposal.status === "blocked") {
    const latestAttempt = proposal.executionAttempts?.[proposal.executionAttempts.length - 1];
    if (latestAttempt) {
      entries.push({
        ...writeBackProposalAuditBase(proposal),
        event: "execution_failed",
        at: latestAttempt.attemptedAt,
        status: proposal.status,
        recordCount: proposal.recordCount,
        completedCount: latestAttempt.completedCount,
        blockedCount: latestAttempt.blockedCount,
        ...writeBackProposalAuditFields({
          actor: latestAttempt.attemptedBy,
          operationId: latestAttempt.operationId,
          attemptId: latestAttempt.attemptId,
          detail: latestAttempt.detail,
          reason: latestAttempt.blockers.join("; ")
        })
      });
    }
  }
  if (proposal.reconciledAt) {
    entries.push({
      ...writeBackProposalAuditBase(proposal),
      event: "reconciled",
      at: proposal.reconciledAt,
      status: proposal.status,
      recordCount: proposal.recordCount,
      completedCount: proposal.completedCount,
      blockedCount: proposal.blockedCount,
      ...writeBackProposalAuditFields({
        actor: proposal.reconciledBy,
        reason: proposal.reconciliationReason
      })
    });
  }
  return entries;
}

function writeBackProposalAuditFields(
  fields: Partial<DataConnectionWriteBackProposalAuditEntry>
): Partial<DataConnectionWriteBackProposalAuditEntry> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Partial<DataConnectionWriteBackProposalAuditEntry>;
}

function writeBackProposalAuditBase(
  proposal: DataConnectionWriteBackProposalRecord
): Pick<DataConnectionWriteBackProposalAuditEntry, "proposalId" | "projectId" | "resourceId" | "sourceTypeId" | "objectRef" | "action"> {
  return {
    proposalId: proposal.proposalId,
    ...(proposal.projectId ? { projectId: proposal.projectId } : {}),
    ...(proposal.resourceId ? { resourceId: proposal.resourceId } : {}),
    sourceTypeId: proposal.sourceTypeId,
    objectRef: proposal.objectRef,
    action: proposal.action
  };
}

export function proposalFieldConflictCount(proposal: DataConnectionWriteBackProposalRecord): number {
  const latestAttempt = proposal.executionAttempts?.[proposal.executionAttempts.length - 1];
  return latestAttempt?.writes?.reduce((count, write) => count + (write.fieldConflicts?.length ?? 0), 0) ?? 0;
}

export function latestAttemptTimestamp(proposal: DataConnectionWriteBackProposalRecord): string | undefined {
  const latestAttempt = proposal.executionAttempts?.[proposal.executionAttempts.length - 1];
  return latestAttempt?.attemptedAt;
}

export function proposalExecutionHasRevisionConflict(
  execution: DataConnectionWriteBackProposalExecutionResponse
): boolean {
  const attempts = execution.proposal.executionAttempts ?? [];
  const latestAttempt = attempts[attempts.length - 1];
  return execution.proposal.status === "execution_failed"
    && Boolean(latestAttempt?.writes?.some((write) =>
      write.status === "blocked" && write.currentRevision !== undefined
    ));
}
