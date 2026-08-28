import type { SimulationMinimalClosedLoopSurface } from "./simulationMinimalClosedLoopClient";
import type {
  SimulationSystemDraftProfileGap,
  SimulationSystemDraftProfileGapAnalysis
} from "./simulationSystemDraftProfileGapAnalysis";

export type SimulationSystemDraftProfileUpgradeActionKind =
  | "derived_evidence"
  | "async_evidence";

export interface SimulationSystemDraftProfileUpgradeAction {
  fixtureKeys: string[];
  kind: SimulationSystemDraftProfileUpgradeActionKind;
  profile: string;
  rank: number;
  surface: SimulationMinimalClosedLoopSurface;
  target: string;
}

export interface SimulationSystemDraftProfileUpgradePlan {
  actions: SimulationSystemDraftProfileUpgradeAction[];
  profileCount: number;
  targetLevel: SimulationSystemDraftProfileGapAnalysis["targetLevel"];
  totals: SimulationSystemDraftProfileUpgradePlanTotals;
}

export interface SimulationSystemDraftProfileUpgradePlanTotals {
  actionCount: number;
  asyncActionCount: number;
  derivedActionCount: number;
  profileWithActionCount: number;
}

export function buildSimulationSystemDraftProfileUpgradePlan(
  analysis: SimulationSystemDraftProfileGapAnalysis
): SimulationSystemDraftProfileUpgradePlan {
  const actions = analysis.gaps.flatMap(actionsForGap).sort((left, right) => left.rank - right.rank);
  return {
    actions,
    profileCount: analysis.totals.profileCount,
    targetLevel: analysis.targetLevel,
    totals: {
      actionCount: actions.length,
      asyncActionCount: actions.filter((action) => action.kind === "async_evidence").length,
      derivedActionCount: actions.filter((action) => action.kind === "derived_evidence").length,
      profileWithActionCount: new Set(actions.map((action) => action.profile)).size
    }
  };
}

function actionsForGap(
  gap: SimulationSystemDraftProfileGap
): SimulationSystemDraftProfileUpgradeAction[] {
  return gap.missingSurfaces.map((surface) => ({
    fixtureKeys: gap.fixtureKeys,
    kind: actionKind(surface),
    profile: gap.profile,
    rank: actionRank(surface, gap.profile),
    surface,
    target: targetForSurface(surface)
  }));
}

function actionKind(surface: SimulationMinimalClosedLoopSurface): SimulationSystemDraftProfileUpgradeActionKind {
  return surface === "workers" || surface === "replay_evidence"
    ? "async_evidence"
    : "derived_evidence";
}

function actionRank(surface: SimulationMinimalClosedLoopSurface, profile: string): number {
  return surfaceOrder(surface) * 100 + profileOrder(profile);
}

function surfaceOrder(surface: SimulationMinimalClosedLoopSurface): number {
  const order: SimulationMinimalClosedLoopSurface[] = [
    "rollups",
    "spatial",
    "proposal_evidence",
    "workers",
    "replay_evidence"
  ];
  const index = order.indexOf(surface);
  return index < 0 ? order.length : index;
}

function targetForSurface(surface: SimulationMinimalClosedLoopSurface): string {
  if (surface === "rollups") return "add rollup evidence reads";
  if (surface === "spatial") return "add spatial evidence reads";
  if (surface === "proposal_evidence") return "add proposal evidence reads";
  if (surface === "workers") return "add worker evidence reads";
  if (surface === "replay_evidence") return "add worker replay evidence reads";
  return `add ${surface} evidence`;
}

function profileOrder(profile: string): number {
  const order = ["city", "operations", "quality", "throughput"];
  const index = order.indexOf(profile);
  return index < 0 ? order.length : index;
}
