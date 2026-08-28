import type {
  WriteExecutionOutboxAlertRecord,
  WriteExecutionOutboxRecord
} from "#shared/actions";

export function writeExecutionOutboxAlert(
  outbox: WriteExecutionOutboxRecord,
  existing?: WriteExecutionOutboxAlertRecord
): WriteExecutionOutboxAlertRecord {
  const active = outbox.status === "failed";
  const changedAt = outbox.updatedAt;
  return {
    alertId: `governed-write-outbox:${outbox.outboxId}`,
    outboxId: outbox.outboxId,
    proposalId: outbox.proposalId,
    severity: "critical",
    active,
    message: outbox.blockedReason ?? "Governed write execution exhausted its retry budget.",
    attempt: outbox.attempt,
    maxAttempts: outbox.maxAttempts,
    firstOpenedAt: existing?.firstOpenedAt ?? changedAt,
    lastChangedAt: changedAt,
    ...(!active ? { resolvedAt: changedAt } : {}),
    ...(outbox.projectId ? { projectId: outbox.projectId } : {}),
    ...(outbox.resourceId ? { resourceId: outbox.resourceId } : {}),
    ...(outbox.resourceType ? { resourceType: outbox.resourceType } : {}),
    ...(outbox.organizationId ? { organizationId: outbox.organizationId } : {}),
    ...(outbox.spaceId ? { spaceId: outbox.spaceId } : {})
  };
}
