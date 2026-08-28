import type {
  SimulationWorkerFleetAlertKind,
  SimulationWorkerFleetMetricsResponse
} from "#shared/simulation";
import type { SimulationWorkerFleetSamplerHealth } from "./simulation_worker_fleet_sampler_health.js";
import type { SimulationWorkerFleetSamplerRuntimeStatus } from "./simulation_worker_fleet_sampler_runtime.js";

const ALERT_SERIES: ReadonlyArray<{
  kind: SimulationWorkerFleetAlertKind;
  severity: "warning" | "critical";
}> = Object.freeze([
  { kind: "claimable_backlog", severity: "warning" },
  { kind: "queue_without_capacity", severity: "critical" },
  { kind: "capacity_saturated", severity: "warning" },
  { kind: "stale_job_leases", severity: "critical" },
  { kind: "orphaned_active_leases", severity: "critical" }
]);

export const SIMULATION_WORKER_OPENMETRICS_CONTENT_TYPE =
  "application/openmetrics-text; version=1.0.0; charset=utf-8";

export function simulationWorkerFleetOpenMetrics(response: SimulationWorkerFleetMetricsResponse): string {
  const lines: string[] = [];
  const groups = new Map<string, { help: string; samples: typeof response.metrics }>();
  for (const sample of response.metrics) {
    assertMetricName(sample.name);
    if (!Number.isFinite(sample.value)) throw new Error(`simulation worker metric ${sample.name} is not finite`);
    const group = groups.get(sample.name) ?? { help: sample.help, samples: [] };
    if (group.help !== sample.help) throw new Error(`simulation worker metric ${sample.name} has conflicting help text`);
    group.samples.push(sample);
    groups.set(sample.name, group);
  }
  for (const [name, group] of groups) {
    lines.push(`# HELP ${name} ${escapeHelp(group.help)}`);
    lines.push(`# TYPE ${name} gauge`);
    for (const sample of group.samples) lines.push(`${name}${labels(sample.labels)} ${sample.value}`);
  }

  lines.push("# HELP simulation_worker_fleet_alert_active Whether a bounded Fleet alert is active.");
  lines.push("# TYPE simulation_worker_fleet_alert_active gauge");
  for (const series of ALERT_SERIES) {
    const active = response.alerts.some((alert) => alert.kind === series.kind) ? 1 : 0;
    lines.push(`simulation_worker_fleet_alert_active${labels({
      projectId: response.projectId,
      kind: series.kind,
      severity: series.severity
    })} ${active}`);
  }

  const generatedAtSeconds = Date.parse(response.generatedAt) / 1_000;
  if (!Number.isFinite(generatedAtSeconds)) throw new Error("simulation worker metrics generatedAt is invalid");
  lines.push("# HELP simulation_worker_fleet_snapshot_generated_timestamp_seconds Unix timestamp of the Fleet snapshot.");
  lines.push("# TYPE simulation_worker_fleet_snapshot_generated_timestamp_seconds gauge");
  lines.push(`simulation_worker_fleet_snapshot_generated_timestamp_seconds${labels({ projectId: response.projectId })} ${generatedAtSeconds}`);
  lines.push("# EOF");
  return `${lines.join("\n")}\n`;
}

export function simulationWorkerFleetSamplerRuntimeOpenMetrics(
  status: SimulationWorkerFleetSamplerRuntimeStatus,
  health: SimulationWorkerFleetSamplerHealth
): string {
  const lines = [
    "# HELP simulation_worker_fleet_sampler_up Whether the sampler supervisor is enabled and running.",
    "# TYPE simulation_worker_fleet_sampler_up gauge",
    `simulation_worker_fleet_sampler_up ${status.enabled && status.startedAt && !status.stoppedAt ? 1 : 0}`,
    "# HELP simulation_worker_fleet_sampler_in_flight Whether a sampler cycle is currently executing.",
    "# TYPE simulation_worker_fleet_sampler_in_flight gauge",
    `simulation_worker_fleet_sampler_in_flight ${status.inFlight ? 1 : 0}`,
    "# HELP simulation_worker_fleet_sampler_cycles_total Sampler supervisor cycles by bounded outcome.",
    "# TYPE simulation_worker_fleet_sampler_cycles_total counter",
    `simulation_worker_fleet_sampler_cycles_total{outcome="completed"} ${status.cyclesCompleted}`,
    `simulation_worker_fleet_sampler_cycles_total{outcome="failed"} ${status.cyclesFailed}`,
    `simulation_worker_fleet_sampler_cycles_total{outcome="skipped"} ${status.cyclesSkipped}`,
    `simulation_worker_fleet_sampler_cycles_total{outcome="deferred"} ${status.cyclesDeferred}`,
    "# HELP simulation_worker_fleet_sampler_consecutive_failures Current consecutive failed cycle count.",
    "# TYPE simulation_worker_fleet_sampler_consecutive_failures gauge",
    `simulation_worker_fleet_sampler_consecutive_failures ${status.consecutiveFailures}`,
    "# HELP simulation_worker_fleet_sampler_health Current bounded sampler health classification.",
    "# TYPE simulation_worker_fleet_sampler_health gauge",
    `simulation_worker_fleet_sampler_health${labels({ status: health.status, reason: health.reason })} 1`
  ];
  if (status.lastCompletedAt) {
    lines.push("# HELP simulation_worker_fleet_sampler_last_completed_timestamp_seconds Unix timestamp of the last completed local cycle.");
    lines.push("# TYPE simulation_worker_fleet_sampler_last_completed_timestamp_seconds gauge");
    lines.push(`simulation_worker_fleet_sampler_last_completed_timestamp_seconds ${timestampSeconds(status.lastCompletedAt)}`);
  }
  if (status.nextEligibleAt) {
    lines.push("# HELP simulation_worker_fleet_sampler_next_eligible_timestamp_seconds Unix timestamp after distributed backoff.");
    lines.push("# TYPE simulation_worker_fleet_sampler_next_eligible_timestamp_seconds gauge");
    lines.push(`simulation_worker_fleet_sampler_next_eligible_timestamp_seconds ${timestampSeconds(status.nextEligibleAt)}`);
  }
  lines.push("# EOF");
  return `${lines.join("\n")}\n`;
}

function labels(values: Readonly<Record<string, string>>): string {
  const entries = Object.entries(values).sort(([left], [right]) => left.localeCompare(right, "en"));
  if (!entries.length) return "";
  return `{${entries.map(([key, value]) => `${key}="${escapeLabel(value)}"`).join(",")}}`;
}

function escapeLabel(value: string): string {
  return value.replace(/\\/gu, "\\\\").replace(/\n/gu, "\\n").replace(/"/gu, '\\"');
}

function escapeHelp(value: string): string {
  return value.replace(/\\/gu, "\\\\").replace(/\n/gu, "\\n");
}

function assertMetricName(value: string): void {
  if (!/^[a-zA-Z_:][a-zA-Z0-9_:]*$/u.test(value)) {
    throw new Error(`simulation worker metric name is invalid: ${value}`);
  }
}

function timestampSeconds(value: string): number {
  const seconds = Date.parse(value) / 1_000;
  if (!Number.isFinite(seconds)) throw new Error("fleet sampler runtime timestamp is invalid");
  return seconds;
}
