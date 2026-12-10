import {
  isNotepadAiJobRecord,
  type NotepadAiJobRecord,
  type NotepadAiJobStatus,
  type NotepadAiProgressEvent
} from "#shared/notepad-ai";

const NEXT_STATUSES: Record<NotepadAiJobStatus, readonly NotepadAiJobStatus[]> = {
  queued: ["running", "canceled"],
  running: ["succeeded", "failed", "canceled"],
  succeeded: [],
  failed: [],
  canceled: []
};
export function assertNotepadAiExpiredInterruption(job: NotepadAiJobRecord, expected: {updatedAt: string; leaseToken: string; expiredAt: string}): void {
  if (!isNotepadAiJobRecord(job) || job.status !== "failed" || job.error !== "native_unknown_dispatch_outcome" || !job.leaseToken
    || job.leaseToken !== expected.leaseToken || job.finishedAt !== job.updatedAt || job.updatedAt !== expected.expiredAt
    || !job.leaseUntil || !Number.isFinite(Date.parse(expected.expiredAt)) || !Number.isFinite(Date.parse(expected.updatedAt))
    || job.leaseUntil > expected.expiredAt || expected.updatedAt > expected.expiredAt || job.nextAttemptAt !== undefined)
    throw new Error("Invalid native Notepad expired-lease interruption");
}

export function transitionNotepadAiJob(
  job: NotepadAiJobRecord,
  status: NotepadAiJobStatus,
  now: string,
  details: {
    progress?: NotepadAiProgressEvent;
    proposalId?: string;
    error?: string;
    workerId?: string;
    leaseToken?: string;
    leaseUntil?: string;
  } = {}
): NotepadAiJobRecord {
  if (!NEXT_STATUSES[job.status].includes(status)) {
    throw new Error(`Notepad AI job cannot transition from ${job.status} to ${status}`);
  }
  const { nextAttemptAt: _nextAttemptAt, ...transitionable } = job;
  const next: NotepadAiJobRecord = {
    ...transitionable,
    status,
    updatedAt: now,
    ...(details.progress ? { progress: details.progress } : {}),
    ...(status === "running" ? {
      startedAt: job.startedAt ?? now,
      attempt: job.attempt + 1,
      ...(details.workerId ? { workerId: details.workerId } : {}),
      ...(details.leaseToken ? { leaseToken: details.leaseToken } : {}),
      ...(details.leaseUntil ? { leaseUntil: details.leaseUntil } : {})
    } : {}),
    ...(["succeeded", "failed", "canceled"].includes(status) ? { finishedAt: now } : {}),
    ...(status === "succeeded" && details.proposalId ? { proposalId: details.proposalId } : {}),
    ...(status === "failed" && details.error ? { error: details.error } : {}),
    ...(status === "canceled" ? { cancellationRequestedAt: now } : {})
  };
  if (!isNotepadAiJobRecord(next)) {
    throw new Error(`Notepad AI job transition to ${status} is missing required terminal evidence`);
  }
  return next;
}

export function claimNotepadAiJob(
  job: NotepadAiJobRecord,
  workerId: string,
  leaseToken: string,
  now: string,
  leaseUntil: string
): NotepadAiJobRecord {
  if (job.cancellationRequestedAt) throw new Error("Notepad AI job has a pending cancellation request");
  if (job.nextAttemptAt && job.nextAttemptAt > now) {
    throw new Error(`Notepad AI job ${job.jobId} retry is not due`);
  }
  if (job.attempt >= (job.maxAttempts ?? 1)) {
    throw new Error(`Notepad AI job ${job.jobId} exhausted its attempts`);
  }
  if (job.status !== "queued" && !(job.status === "running" && job.leaseUntil && job.leaseUntil <= now)) {
    throw new Error(`Notepad AI job ${job.jobId} is not claimable`);
  }
  const { nextAttemptAt: _nextAttemptAt, error: _error, ...claimable } = job;
  const claimed: NotepadAiJobRecord = {
    ...claimable,
    status: "running",
    attempt: job.attempt + 1,
    workerId,
    leaseToken,
    leaseUntil,
    startedAt: job.startedAt ?? now,
    updatedAt: now
  };
  if (!isNotepadAiJobRecord(claimed)) throw new Error("Notepad AI claimed job is invalid");
  return claimed;
}

export function retryNotepadAiJob(
  job: NotepadAiJobRecord,
  now: string,
  error: string,
  nextAttemptAt = notepadAiJobNextAttemptAt(job.attempt, now)
): NotepadAiJobRecord {
  if (job.status !== "running") {
    throw new Error(`Notepad AI job cannot retry from ${job.status}`);
  }
  if (job.attempt >= (job.maxAttempts ?? 1)) {
    throw new Error(`Notepad AI job ${job.jobId} exhausted its attempts`);
  }
  const {
    workerId: _workerId,
    leaseToken: _leaseToken,
    leaseUntil: _leaseUntil,
    finishedAt: _finishedAt,
    ...retryable
  } = job;
  const next: NotepadAiJobRecord = {
    ...retryable,
    status: "queued",
    nextAttemptAt,
    updatedAt: now,
    error,
    progress: {
      phase: "error",
      status: "failed",
      message: `Attempt ${job.attempt} failed; retry scheduled.`
    }
  };
  if (!isNotepadAiJobRecord(next)) throw new Error("Notepad AI retry job is invalid");
  return next;
}

export function notepadAiJobNextAttemptAt(attempt: number, now: string): string {
  const parsed = Date.parse(now);
  if (!Number.isFinite(parsed)) throw new Error("Notepad AI retry requires a valid timestamp");
  const delayMs = Math.min(60_000, 1_000 * (2 ** Math.max(0, attempt - 1)));
  return new Date(parsed + delayMs).toISOString();
}
