import type {
  DataConnectionWriteBackProposalActivityBucket,
  DataConnectionWriteBackProposalQueueSummary,
  DataConnectionWriteBackProposalRecord
} from "#shared/data-connection";
import { hasUnresolvedDataConnectionWriteBackDispatch } from "#shared/data-connection";

export function createWriteBackProposalSummaryAccumulator(now = new Date()): {
  add(proposal: DataConnectionWriteBackProposalRecord): void;
  value(): DataConnectionWriteBackProposalQueueSummary;
} {
  const counts = {
    total: 0,
    review: 0,
    approved: 0,
    runnable: 0,
    waitingRetry: 0,
    failed: 0,
    executed: 0,
    rejected: 0,
    fieldConflicts: 0,
    editedResolutions: 0
  };
  const activity = new Map<string, DataConnectionWriteBackProposalActivityBucket>();
  const fromMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6);
  let oldestReviewAt: string | undefined;
  let nextRetryAt: string | undefined;
  let latestFailureAt: string | undefined;
  let latestExecutedAt: string | undefined;
  return {
    add(proposal) {
      counts.total += 1;
      const noUnresolvedDispatch = !hasUnresolvedDataConnectionWriteBackDispatch(proposal);
      const canRetry = noUnresolvedDispatch && proposal.status === "execution_failed";
      const retryDue = canRetry && writeBackProposalRetryDue(proposal, now);
      if (proposal.status === "dry_run_ready") {
        counts.review += 1;
        oldestReviewAt = earlierTimestamp(oldestReviewAt, proposal.createdAt);
      }
      if (proposal.status === "approved") counts.approved += 1;
      if ((noUnresolvedDispatch && proposal.status === "approved") || retryDue) counts.runnable += 1;
      if (canRetry && !retryDue) {
        counts.waitingRetry += 1;
        nextRetryAt = earlierTimestamp(nextRetryAt, proposal.nextRetryAt);
      }
      if (proposal.status === "execution_failed" || proposal.status === "blocked") {
        counts.failed += 1;
        latestFailureAt = laterTimestamp(
          latestFailureAt,
          latestAttemptTimestamp(proposal) ?? proposal.executedAt ?? proposal.createdAt
        );
      }
      if (proposal.status === "execution_recorded") {
        counts.executed += 1;
        latestExecutedAt = laterTimestamp(
          latestExecutedAt,
          proposal.executedAt ?? latestAttemptTimestamp(proposal) ?? proposal.createdAt
        );
      }
      if (proposal.status === "rejected") counts.rejected += 1;
      counts.fieldConflicts += proposalFieldConflictCount(proposal);
      counts.editedResolutions += (
        proposal.fieldReconciliations
          ?.filter((reconciliation) => reconciliation.action === "use_value").length ?? 0
      );
      incrementProposalActivity(activity, proposal.createdAt, fromMs, "created");
      if (proposal.status === "approved") incrementProposalActivity(activity, proposal.decidedAt, fromMs, "approved");
      if (proposal.status === "rejected") incrementProposalActivity(activity, proposal.decidedAt, fromMs, "rejected");
      if (proposal.status === "execution_recorded") {
        incrementProposalActivity(activity, proposal.executedAt ?? latestAttemptTimestamp(proposal), fromMs, "executed");
      }
      if (proposal.status === "execution_failed" || proposal.status === "blocked") {
        incrementProposalActivity(activity, latestAttemptTimestamp(proposal) ?? proposal.executedAt, fromMs, "failed");
      }
      incrementProposalActivity(activity, proposal.reconciledAt, fromMs, "reconciled");
    },
    value() {
      return {
        ...counts,
        ...(oldestReviewAt ? { oldestReviewAt } : {}),
        ...(nextRetryAt ? { nextRetryAt } : {}),
        ...(latestFailureAt ? { latestFailureAt } : {}),
        ...(latestExecutedAt ? { latestExecutedAt } : {}),
        activity: Array.from(activity.values()).sort((left, right) => left.date.localeCompare(right.date))
      };
    }
  };
}

export function writeBackProposalRetryDue(
  proposal: { nextRetryAt?: string },
  now: Date
): boolean {
  if (!proposal.nextRetryAt) return true;
  const retryAt = Date.parse(proposal.nextRetryAt);
  return !Number.isFinite(retryAt) || retryAt <= now.getTime();
}

function incrementProposalActivity(
  buckets: Map<string, DataConnectionWriteBackProposalActivityBucket>,
  value: string | undefined,
  fromMs: number,
  field: Exclude<keyof DataConnectionWriteBackProposalActivityBucket, "date">
): void {
  if (!value) return;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || ms < fromMs) return;
  const date = new Date(ms).toISOString().slice(0, 10);
  const bucket = buckets.get(date) ?? {
    date,
    created: 0,
    approved: 0,
    rejected: 0,
    executed: 0,
    failed: 0,
    reconciled: 0
  };
  bucket[field] += 1;
  buckets.set(date, bucket);
}

function proposalFieldConflictCount(proposal: DataConnectionWriteBackProposalRecord): number {
  const latestAttempt = proposal.executionAttempts?.[proposal.executionAttempts.length - 1];
  return latestAttempt?.writes?.reduce((count, write) => count + (write.fieldConflicts?.length ?? 0), 0) ?? 0;
}

function latestAttemptTimestamp(proposal: DataConnectionWriteBackProposalRecord): string | undefined {
  return proposal.executionAttempts?.[proposal.executionAttempts.length - 1]?.attemptedAt;
}

function earlierTimestamp(current: string | undefined, candidate: string | undefined): string | undefined {
  if (!candidate) return current;
  const candidateMs = Date.parse(candidate);
  if (!Number.isFinite(candidateMs)) return current;
  if (!current) return candidate;
  const currentMs = Date.parse(current);
  return !Number.isFinite(currentMs) || candidateMs < currentMs ? candidate : current;
}

function laterTimestamp(current: string | undefined, candidate: string | undefined): string | undefined {
  if (!candidate) return current;
  const candidateMs = Date.parse(candidate);
  if (!Number.isFinite(candidateMs)) return current;
  if (!current) return candidate;
  const currentMs = Date.parse(current);
  return !Number.isFinite(currentMs) || candidateMs > currentMs ? candidate : current;
}
