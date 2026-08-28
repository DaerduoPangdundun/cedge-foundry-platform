import type {
  SimulationWorkerPendingRecoveryCycleSummary
} from "./simulation_worker_pending_commit_recovery_cycle_summary.js";

export type SimulationWorkerPendingRecoveryCycleEventStatus =
  | "completed"
  | "error"
  | "idle"
  | "warning";

export interface SimulationWorkerPendingRecoveryCycleEvent {
  cycleId?: string;
  kind: "simulation.pending_recovery.cycle";
  occurredAt: string;
  reasons: string[];
  schemaVersion: 1;
  status: SimulationWorkerPendingRecoveryCycleEventStatus;
  summary: SimulationWorkerPendingRecoveryCycleSummary;
}

export interface BuildSimulationWorkerPendingRecoveryCycleEventInput {
  cycleId?: string;
  occurredAt: string;
  summary: SimulationWorkerPendingRecoveryCycleSummary;
}

export function buildSimulationWorkerPendingRecoveryCycleEvent(
  input: BuildSimulationWorkerPendingRecoveryCycleEventInput
): SimulationWorkerPendingRecoveryCycleEvent {
  const reasons = eventReasons(input.summary);
  return {
    ...(input.cycleId ? { cycleId: input.cycleId } : {}),
    kind: "simulation.pending_recovery.cycle",
    occurredAt: input.occurredAt,
    reasons,
    schemaVersion: 1,
    status: eventStatus(input.summary, reasons),
    summary: input.summary
  };
}

function eventStatus(
  summary: SimulationWorkerPendingRecoveryCycleSummary,
  reasons: string[]
): SimulationWorkerPendingRecoveryCycleEventStatus {
  if (summary.dueCount === 0) return "idle";
  if (reasons.includes("diagnostic_error") || reasons.includes("retry_dead_letter")) return "error";
  if (reasons.length > 0) return "warning";
  return "completed";
}

function eventReasons(summary: SimulationWorkerPendingRecoveryCycleSummary): string[] {
  const reasons: string[] = [];
  if (summary.diagnosticSeverityCounts.error > 0) reasons.push("diagnostic_error");
  if (summary.retryApplicationCounts.deadLetter > 0) reasons.push("retry_dead_letter");
  if (summary.diagnosticSeverityCounts.warning > 0) reasons.push("diagnostic_warning");
  if (summary.retryApplicationCounts.retryLater > 0) reasons.push("retry_later");
  if (summary.retryApplicationCounts.skipped > 0) reasons.push("retry_application_skipped");
  if (summary.reloadSkippedCount > 0) reasons.push("reload_skipped");
  if (summary.planSkippedByLimit > 0) reasons.push("plan_skipped_by_limit");
  if (summary.executionSkippedByLimit > 0) reasons.push("execution_skipped_by_limit");
  return reasons;
}
