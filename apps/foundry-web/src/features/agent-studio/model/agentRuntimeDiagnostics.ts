import type {
  PlatformAgentJobsResponse,
  PlatformAgentProviderUsageAlertsResponse,
  PlatformAgentProviderUsageSnapshotResponse,
  PlatformAgentRuntimeDynamicNodeQueueResponse
} from "#shared/agents";
import { agentAttentionDiagnosticCard } from "./agentAttentionDiagnostics";

export type AgentStudioOperatorDiagnosticStatus =
  | "idle"
  | "ok"
  | "info"
  | "active"
  | "warning"
  | "critical";

export type AgentStudioOperatorDiagnosticCard = {
  id: string;
  title: string;
  status: AgentStudioOperatorDiagnosticStatus;
  headline: string;
  reasons: string[];
  metrics: Array<{ label: string; value: string }>;
  details: Array<{
    id: string;
    selectionType:
      | "agentJob"
      | "agentProviderUsageAlert"
      | "agentRuntimeDynamicNodeQueueItem"
      | "agentRuntimeDynamicNodeTerminalEvidence";
    title: string;
    status: string;
    meta: string;
    payload: unknown;
  }>;
};

export type AgentStudioOperatorDiagnostics = {
  status: AgentStudioOperatorDiagnosticStatus;
  cards: AgentStudioOperatorDiagnosticCard[];
};

const STATUS_RANK: Record<AgentStudioOperatorDiagnosticStatus, number> = {
  idle: 0,
  ok: 1,
  info: 2,
  active: 3,
  warning: 4,
  critical: 5
};

function stringMetric(value: number | undefined): string {
  return String(value ?? 0);
}

function percentMetric(value: number | undefined): string {
  return `${Math.round((value ?? 0) * 100)}%`;
}

function compactId(value: string | undefined): string {
  if (!value) return "";
  return value.length > 18 ? `${value.slice(0, 8)}...${value.slice(-6)}` : value;
}

function operatorStatus(statuses: AgentStudioOperatorDiagnosticStatus[]): AgentStudioOperatorDiagnosticStatus {
  return statuses.reduce((current, candidate) =>
    STATUS_RANK[candidate] > STATUS_RANK[current] ? candidate : current, "idle");
}

export function agentJobsDiagnosticCard(response: PlatformAgentJobsResponse | null | undefined): AgentStudioOperatorDiagnosticCard {
  const diagnostics = response?.diagnostics;
  const runnerIntegrityValues = Object.values(response?.runnerHandoffIntegrity ?? {});
  const invalidRunnerHandoffs = runnerIntegrityValues.filter((integrity) => integrity.status === "invalid").length;
  const validRunnerHandoffs = runnerIntegrityValues.filter((integrity) => integrity.status === "valid").length;
  const status = operatorStatus([
    diagnostics?.status ?? (response?.jobs.length ? "active" : "idle"),
    invalidRunnerHandoffs > 0 ? "critical" : runnerIntegrityValues.length ? "info" : "idle"
  ]);
  return {
    id: "jobs",
    title: "Jobs",
    status,
    headline: diagnostics
      ? `${diagnostics.runningJobs} running, ${diagnostics.queuedJobs} queued`
      : response?.jobs.length
        ? `${response.jobs.length} job(s) returned`
        : "No jobs returned",
    reasons: [
      ...(diagnostics?.reasons ?? []),
      ...(invalidRunnerHandoffs > 0 ? ["invalid_runner_handoff"] : []),
      ...(validRunnerHandoffs > 0 && invalidRunnerHandoffs === 0 ? ["runner_handoff_evidence"] : [])
    ],
    metrics: [
      { label: "total", value: stringMetric(diagnostics?.totalJobs ?? response?.total) },
      { label: "compaction", value: `${stringMetric(diagnostics?.usableCompactionPackets)}/${stringMetric(diagnostics?.compactionPackets)}` },
      { label: "continuations", value: stringMetric(diagnostics?.runtimeContinuationJobs) },
      { label: "dynamic queue", value: stringMetric(diagnostics?.dynamicQueueItems) },
      { label: "payload missing", value: stringMetric(diagnostics?.payloadMissingDynamicQueueItems) },
      { label: "runner evidence", value: `${validRunnerHandoffs}/${runnerIntegrityValues.length}` }
    ],
    details: (response?.jobs ?? []).slice(0, 4).map((job) => {
      const runnerIntegrity = response?.runnerHandoffIntegrity?.[job.jobId];
      return {
        id: job.jobId,
        selectionType: "agentJob",
        title: compactId(job.jobId),
        status: runnerIntegrity?.status === "invalid" ? "critical" : job.status,
        meta: [
          job.jobType,
          job.progress?.stage,
          runnerIntegrity ? `runner ${runnerIntegrity.status}` : "",
          runnerIntegrity?.errors.length ? runnerIntegrity.errors.join(",") : "",
          job.workerId ? `worker ${compactId(job.workerId)}` : "",
          job.error ? "error" : ""
        ].filter(Boolean).join(" / "),
        payload: runnerIntegrity
          ? {
              ...job,
              runnerHandoffIntegrity: runnerIntegrity
            }
          : job
      };
    })
  };
}

export function providerUsageDiagnosticCard(
  usage: PlatformAgentProviderUsageSnapshotResponse | null | undefined,
  alerts?: PlatformAgentProviderUsageAlertsResponse | null
): AgentStudioOperatorDiagnosticCard {
  const pressure = usage?.pressure;
  const alertSummary = alerts?.summary;
  const status = operatorStatus([
    pressure?.status ?? "idle",
    alertSummary?.status ?? "idle"
  ]);
  const limitingReason = pressure?.limitingReason ?? alertSummary?.limitingReason;
  return {
    id: "provider-usage",
    title: "Provider usage",
    status,
    headline: limitingReason
      ? `${limitingReason} at ${percentMetric(Math.max(pressure?.maxUsageRatio ?? 0, alertSummary?.maxUsageRatio ?? 0))}`
      : pressure
        ? `Provider pressure ${pressure.status}`
        : "Provider usage not loaded",
    reasons: Array.from(new Set([
      ...(pressure?.reasons ?? []),
      ...(alertSummary?.reasons ?? [])
    ])),
    metrics: [
      { label: "windows", value: stringMetric(pressure?.windowCount) },
      { label: "max usage", value: percentMetric(Math.max(pressure?.maxUsageRatio ?? 0, alertSummary?.maxUsageRatio ?? 0)) },
      { label: "warning", value: stringMetric((pressure?.warningWindows ?? 0) + (alertSummary?.warningAlerts ?? 0)) },
      { label: "critical", value: stringMetric((pressure?.criticalWindows ?? 0) + (alertSummary?.criticalAlerts ?? 0)) },
      { label: "alerts", value: stringMetric(alertSummary?.alertCount ?? alerts?.total) }
    ],
    details: (alerts?.alerts ?? []).slice(0, 4).map((alert) => ({
      id: alert.alertId,
      selectionType: "agentProviderUsageAlert",
      title: compactId(alert.alertId),
      status: alert.usageRatio >= 1 ? "critical" : "warning",
      meta: `${alert.reason} / ${percentMetric(alert.usageRatio)} / ${alert.provider}:${alert.model}`,
      payload: alert
    }))
  };
}

export function runtimeDynamicNodeQueueDiagnosticCard(
  response: PlatformAgentRuntimeDynamicNodeQueueResponse | null | undefined
): AgentStudioOperatorDiagnosticCard {
  const healthStatus = response?.health.status;
  const terminalStatus = response?.terminalEvidenceSummary?.status;
  const status = operatorStatus([
    healthStatus === "ok" ? "ok" : healthStatus ?? "idle",
    terminalStatus === "none" ? "idle" : terminalStatus ?? "idle"
  ]);
  const summary = response?.summary;
  const terminal = response?.terminalEvidenceSummary;
  return {
    id: "runtime-dynamic-node-queue",
    title: "Dynamic node queue",
    status,
    headline: summary
      ? `${summary.executableItems} executable, ${summary.runningItems} running`
      : "Dynamic node queue not loaded",
    reasons: [
      ...(response?.health.reasons ?? []),
      ...(terminal?.reasons ?? [])
    ],
    metrics: [
      { label: "queued", value: stringMetric(summary?.queuedItems) },
      { label: "running", value: stringMetric(summary?.runningItems) },
      { label: "claimed", value: stringMetric(summary?.claimedItems) },
      { label: "terminal evidence", value: stringMetric(terminal?.terminalEvidenceItems) },
      { label: "failed terminal", value: stringMetric(terminal?.failedItems) }
    ],
    details: [
      ...(response?.items ?? []).slice(0, 3).map((item) => ({
        id: item.queueItemId,
        selectionType: "agentRuntimeDynamicNodeQueueItem" as const,
        title: compactId(item.queueItemId),
        status: item.claimed ? "claimed" : item.executable ? "executable" : "queued",
        meta: `${item.kind} / ${item.reason} / node ${compactId(item.nodeId)}`,
        payload: item
      })),
      ...(response?.terminalEvidence ?? []).slice(0, 3).map((item) => ({
        id: item.queueItemId,
        selectionType: "agentRuntimeDynamicNodeTerminalEvidence" as const,
        title: compactId(item.queueItemId),
        status: item.status,
        meta: `${item.kind} / ${item.reason} / node ${compactId(item.nodeId)}`,
        payload: item
      }))
    ].slice(0, 4)
  };
}

export function agentStudioOperatorDiagnostics({
  attentionJobs,
  jobs,
  providerUsage,
  providerAlerts,
  runtimeDynamicNodeQueue
}: {
  attentionJobs?: PlatformAgentJobsResponse | null;
  jobs?: PlatformAgentJobsResponse | null;
  providerUsage?: PlatformAgentProviderUsageSnapshotResponse | null;
  providerAlerts?: PlatformAgentProviderUsageAlertsResponse | null;
  runtimeDynamicNodeQueue?: PlatformAgentRuntimeDynamicNodeQueueResponse | null;
}): AgentStudioOperatorDiagnostics {
  const cards = [
    ...(attentionJobs || jobs ? [agentAttentionDiagnosticCard(attentionJobs ?? jobs!, !!attentionJobs)] : []),
    agentJobsDiagnosticCard(jobs),
    providerUsageDiagnosticCard(providerUsage, providerAlerts),
    runtimeDynamicNodeQueueDiagnosticCard(runtimeDynamicNodeQueue)
  ];
  return {
    status: operatorStatus(cards.map((card) => card.status)),
    cards
  };
}
