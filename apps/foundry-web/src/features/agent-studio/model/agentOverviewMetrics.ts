import type { PlatformAgentRunRecord } from "#shared/agents";

export type AgentOverviewMetrics = {
  sessions: number;
  users: number | null;
  helpfulPercent: number | null;
  unhelpfulPercent: number | null;
  averageSessionsPerUser: number | null;
  recordedRuns: number;
};

export function summarizeAgentRuns(runs: PlatformAgentRunRecord[]): AgentOverviewMetrics {
  const sessionIds = new Set<string>();
  const userIds = new Set<string>();
  let helpful = 0;
  let unhelpful = 0;

  runs.forEach((run) => {
    const conversationId = run.conversationId?.trim();
    if (conversationId) sessionIds.add(conversationId);
    (run.sessionLogEvents ?? []).forEach((event) => {
      const sessionRid = event.content.payload.session_rid?.trim();
      if (sessionRid) sessionIds.add(sessionRid);
      const uid = event.uid?.trim();
      if (uid) userIds.add(uid);
    });
    if (run.feedback?.rating === "helpful") helpful += 1;
    if (run.feedback?.rating === "unhelpful") unhelpful += 1;
  });

  const feedbackTotal = helpful + unhelpful;
  const sessions = sessionIds.size;
  const users = userIds.size || null;
  return {
    sessions,
    users,
    helpfulPercent: feedbackTotal ? (helpful / feedbackTotal) * 100 : null,
    unhelpfulPercent: feedbackTotal ? (unhelpful / feedbackTotal) * 100 : null,
    averageSessionsPerUser: users ? sessions / users : null,
    recordedRuns: runs.length
  };
}

export function overviewPercent(value: number | null): string {
  return value === null ? "-" : `${Math.round(value)}%`;
}

export function overviewDecimal(value: number | null): string {
  return value === null ? "-" : value.toFixed(1);
}
