import type {
  SimulationSystemDraftPlanningSnapshotDiff,
  SimulationSystemDraftPlanningSnapshotDiffChange
} from "./simulationSystemDraftPlanningSnapshotDiff";

export type SimulationSystemDraftPlanningSnapshotDiffSeverity =
  | "none"
  | "info"
  | "warning"
  | "critical";

export interface SimulationSystemDraftPlanningSnapshotDiffViewModel {
  actionChangeCount: number;
  hasChanges: boolean;
  kindGroupChangeCount: number;
  profileChangeCount: number;
  severity: SimulationSystemDraftPlanningSnapshotDiffSeverity;
  summaries: string[];
  targetChanged: boolean;
  totalChangeCount: number;
}

export function viewModelForSimulationSystemDraftPlanningSnapshotDiff(
  diff: SimulationSystemDraftPlanningSnapshotDiff
): SimulationSystemDraftPlanningSnapshotDiffViewModel {
  return {
    actionChangeCount: diff.summary.actionChangeCount,
    hasChanges: diff.summary.totalChangeCount > 0,
    kindGroupChangeCount: diff.summary.kindGroupChangeCount,
    profileChangeCount: diff.summary.profileChangeCount,
    severity: diffSeverity(diff),
    summaries: diffSummaries(diff),
    targetChanged: diff.targetChanged,
    totalChangeCount: diff.summary.totalChangeCount
  };
}

function diffSeverity(
  diff: SimulationSystemDraftPlanningSnapshotDiff
): SimulationSystemDraftPlanningSnapshotDiffSeverity {
  if (diff.summary.totalChangeCount === 0) return "none";
  if (diff.targetChanged || hasChangeKind(diff, "removed")) return "critical";
  if (hasChangeKind(diff, "changed")) return "warning";
  return "info";
}

function diffSummaries(diff: SimulationSystemDraftPlanningSnapshotDiff): string[] {
  const summaries: string[] = [];
  if (diff.targetChanged) summaries.push("target level changed");
  summaries.push(...changeSummaries("profile", diff.profileChanges));
  summaries.push(...changeSummaries("kind group", diff.kindGroupChanges));
  summaries.push(...changeSummaries("action", diff.actionChanges));
  return summaries;
}

function changeSummaries(
  label: string,
  changes: SimulationSystemDraftPlanningSnapshotDiffChange[]
): string[] {
  return changes.map((change) => `${label} ${change.kind}: ${change.key}`);
}

function hasChangeKind(
  diff: SimulationSystemDraftPlanningSnapshotDiff,
  kind: SimulationSystemDraftPlanningSnapshotDiffChange["kind"]
): boolean {
  return [
    ...diff.profileChanges,
    ...diff.kindGroupChanges,
    ...diff.actionChanges
  ].some((change) => change.kind === kind);
}
