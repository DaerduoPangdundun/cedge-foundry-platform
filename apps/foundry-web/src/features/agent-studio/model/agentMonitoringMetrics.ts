import type { PlatformAgentRunRecord } from "#shared/agents";

export type AgentMonitoringMetrics = {
  totalRuns: number;
  completedRuns: number;
  failedRuns: number;
  incompleteRuns: number;
  completionPercent: number | null;
  runtimeErrors: number;
  sessionEvents: number;
  toolCalls: number;
  feedbackResponses: number;
  helpfulFeedback: number;
  unhelpfulFeedback: number;
  helpfulPercent: number | null;
  unhelpfulPercent: number | null;
};

export function summarizeAgentMonitoring(runs: PlatformAgentRunRecord[]): AgentMonitoringMetrics {
  const completedRuns = runs.filter((run) => run.status === "completed").length;
  const failedRuns = runs.filter((run) => run.status === "failed").length;
  const incompleteRuns = runs.filter((run) => run.status === "incomplete").length;
  const totalRuns = runs.length;
  const helpfulFeedback = runs.filter((run) => run.feedback?.rating === "helpful").length;
  const unhelpfulFeedback = runs.filter((run) => run.feedback?.rating === "unhelpful").length;
  const feedbackResponses = helpfulFeedback + unhelpfulFeedback;
  return {
    totalRuns,
    completedRuns,
    failedRuns,
    incompleteRuns,
    completionPercent: totalRuns ? (completedRuns / totalRuns) * 100 : null,
    runtimeErrors: runs.reduce(
      (count, run) => count + run.trace.filter((event) => event.type === "runtime_error").length,
      0
    ),
    sessionEvents: runs.reduce((count, run) => count + (run.sessionLogEvents?.length ?? 0), 0),
    toolCalls: runs.reduce((count, run) => count + run.toolCalls.length, 0),
    feedbackResponses,
    helpfulFeedback,
    unhelpfulFeedback,
    helpfulPercent: feedbackResponses ? (helpfulFeedback / feedbackResponses) * 100 : null,
    unhelpfulPercent: feedbackResponses ? (unhelpfulFeedback / feedbackResponses) * 100 : null
  };
}

export function monitoringPercent(value: number | null): string {
  return value === null ? "-" : `${Math.round(value)}%`;
}
