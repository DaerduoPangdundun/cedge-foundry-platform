import type {
  SimulationSystemDraftPlanningClosedLoopProofBundle
} from "./simulationSystemDraftPlanningClosedLoopProofBundle";

export type SimulationSystemDraftPlanningClosedLoopProofBundleDiffChangeKind =
  | "changed";

export type SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity =
  | "none"
  | "info"
  | "warning"
  | "critical";

export interface SimulationSystemDraftPlanningClosedLoopProofBundleDiff {
  changes: SimulationSystemDraftPlanningClosedLoopProofBundleDiffChange[];
  hasChanges: boolean;
  severity: SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity;
  summaries: string[];
  summary: SimulationSystemDraftPlanningClosedLoopProofBundleDiffSummary;
}

export interface SimulationSystemDraftPlanningClosedLoopProofBundleDiffChange {
  after: unknown;
  before: unknown;
  key: string;
  kind: SimulationSystemDraftPlanningClosedLoopProofBundleDiffChangeKind;
}

export interface SimulationSystemDraftPlanningClosedLoopProofBundleDiffSummary {
  criticalChangeCount: number;
  gateChanged: boolean;
  mergeDecisionChanged: boolean;
  statusChanged: boolean;
  totalChangeCount: number;
}

export function diffSimulationSystemDraftPlanningClosedLoopProofBundles(
  before: SimulationSystemDraftPlanningClosedLoopProofBundle,
  after: SimulationSystemDraftPlanningClosedLoopProofBundle
): SimulationSystemDraftPlanningClosedLoopProofBundleDiff {
  const changes = bundleSummaryKeys().flatMap((key) => diffValue(key, valueForKey(before, key), valueForKey(after, key)));
  const statusChanged = changed(changes, "status");
  const gateChanged = changed(changes, "summary.gateStatus");
  const mergeDecisionChanged = changed(changes, "summary.allowMerge");
  const criticalChangeCount = changes.filter((change) => criticalKeys().includes(change.key)).length;
  return {
    changes,
    hasChanges: changes.length > 0,
    severity: diffSeverity(changes, after, statusChanged, gateChanged, mergeDecisionChanged),
    summaries: changes.map((change) => `${change.key} changed: ${String(change.before)} -> ${String(change.after)}`),
    summary: {
      criticalChangeCount,
      gateChanged,
      mergeDecisionChanged,
      statusChanged,
      totalChangeCount: changes.length
    }
  };
}

function diffValue(
  key: string,
  before: unknown,
  after: unknown
): SimulationSystemDraftPlanningClosedLoopProofBundleDiffChange[] {
  return before === after ? [] : [{ after, before, key, kind: "changed" }];
}

function valueForKey(
  bundle: SimulationSystemDraftPlanningClosedLoopProofBundle,
  key: string
): unknown {
  switch (key) {
    case "status":
      return bundle.status;
    case "issueCount":
      return bundle.issueCount;
    case "summary.allowMerge":
      return bundle.summary.allowMerge;
    case "summary.gateStatus":
      return bundle.summary.gateStatus;
    case "summary.primaryAction":
      return bundle.summary.primaryAction;
    case "summary.committedTickCount":
      return bundle.summary.committedTickCount;
    case "summary.lastCommittedTick":
      return bundle.summary.lastCommittedTick;
    case "summary.ledgerAuthority":
      return bundle.summary.ledgerAuthority;
    case "summary.tickAuthority":
      return bundle.summary.tickAuthority;
    case "summary.workerCallbackCommitCount":
      return bundle.summary.workerCallbackCommitCount;
    case "summary.workerWriteStepCount":
      return bundle.summary.workerWriteStepCount;
    case "summary.summaryChangeCount":
      return bundle.summary.summaryChangeCount;
    case "summary.totalChangeCount":
      return bundle.summary.totalChangeCount;
    case "summary.issueCount":
      return bundle.summary.issueCount;
    default:
      return undefined;
  }
}

function bundleSummaryKeys(): string[] {
  return [
    "status",
    "issueCount",
    "summary.allowMerge",
    "summary.gateStatus",
    "summary.primaryAction",
    "summary.committedTickCount",
    "summary.lastCommittedTick",
    "summary.ledgerAuthority",
    "summary.tickAuthority",
    "summary.workerCallbackCommitCount",
    "summary.workerWriteStepCount",
    "summary.summaryChangeCount",
    "summary.totalChangeCount",
    "summary.issueCount"
  ];
}

function criticalKeys(): string[] {
  return ["status", "summary.allowMerge", "summary.gateStatus"];
}

function changed(
  changes: SimulationSystemDraftPlanningClosedLoopProofBundleDiffChange[],
  key: string
): boolean {
  return changes.some((change) => change.key === key);
}

function diffSeverity(
  changes: SimulationSystemDraftPlanningClosedLoopProofBundleDiffChange[],
  after: SimulationSystemDraftPlanningClosedLoopProofBundle,
  statusChanged: boolean,
  gateChanged: boolean,
  mergeDecisionChanged: boolean
): SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity {
  if (changes.length === 0) return "none";
  if (after.status === "rejected" || after.summary.gateStatus === "block") return "critical";
  if (statusChanged || gateChanged || mergeDecisionChanged) return "warning";
  if (changes.some((change) => authorityEvidenceKeys().includes(change.key))) return "warning";
  return after.summary.totalChangeCount > 0 ? "info" : "none";
}

function authorityEvidenceKeys(): string[] {
  return ["summary.ledgerAuthority", "summary.tickAuthority"];
}
