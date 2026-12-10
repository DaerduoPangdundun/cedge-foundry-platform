import type { PlatformAgentJobRecord } from "#shared/agents";

type PlatformAgentJobAttempt = NonNullable<PlatformAgentJobRecord["attemptHistory"]>[number];

export function appendAgentJobAttemptHistory(
  job: PlatformAgentJobRecord,
  workerId: string,
  startedAt: string,
  leaseUntil?: string
): PlatformAgentJobRecord {
  const attempt: PlatformAgentJobAttempt = {
    attempt: job.attempts,
    workerId,
    status: "running",
    startedAt,
    ...(leaseUntil ? { leaseUntil } : {})
  };
  return {
    ...job,
    attemptHistory: [
      ...(job.attemptHistory ?? []),
      attempt
    ].slice(-20)
  };
}

export function finalizeAgentJobAttemptHistory(
  job: PlatformAgentJobRecord,
  status: PlatformAgentJobAttempt["status"],
  completedAt: string,
  patch: Partial<Pick<PlatformAgentJobAttempt, "error" | "result">> = {}
): PlatformAgentJobRecord {
  const attemptHistory = job.attemptHistory;
  if (!attemptHistory?.length) return job;
  const lastIndex = attemptHistory.length - 1;
  const last = attemptHistory[lastIndex];
  const startedAtMs = Date.parse(last.startedAt);
  const completedAtMs = Date.parse(completedAt);
  return {
    ...job,
    attemptHistory: attemptHistory.map((attempt, index) => index === lastIndex
      ? {
        ...attempt,
        status,
        completedAt,
        ...(Number.isFinite(startedAtMs) && Number.isFinite(completedAtMs)
          ? { durationMs: Math.max(0, completedAtMs - startedAtMs) }
          : {}),
        ...patch
      }
      : attempt)
  };
}
