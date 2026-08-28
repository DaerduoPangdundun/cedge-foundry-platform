import type {
  SimulationSystemDraftPlanningResult
} from "./simulationSystemDraftPlanningOrchestrator";
import type {
  SimulationSystemDraftProfileUpgradeActionKind
} from "./simulationSystemDraftProfileUpgradePlan";

export interface SimulationSystemDraftPlanningSnapshot {
  actionCount: number;
  actions: SimulationSystemDraftPlanningSnapshotAction[];
  fixtureCount: number;
  kindGroups: SimulationSystemDraftPlanningSnapshotKindGroup[];
  profileCount: number;
  profiles: SimulationSystemDraftPlanningSnapshotProfile[];
  targetLevel: SimulationSystemDraftPlanningResult["gaps"]["targetLevel"];
  version: 1;
}

export interface SimulationSystemDraftPlanningSnapshotProfile {
  actionCount: number;
  fixtureCount: number;
  highestLevel: string;
  missingSurfaceCount: number;
  profile: string;
  requiredCapability: string;
}

export interface SimulationSystemDraftPlanningSnapshotKindGroup {
  actionCount: number;
  kind: SimulationSystemDraftProfileUpgradeActionKind;
  profiles: string[];
}

export interface SimulationSystemDraftPlanningSnapshotAction {
  kind: SimulationSystemDraftProfileUpgradeActionKind;
  profile: string;
  surface: string;
  target: string;
}

export function snapshotSimulationSystemDraftPlanning(
  result: SimulationSystemDraftPlanningResult
): SimulationSystemDraftPlanningSnapshot {
  return {
    actionCount: result.plan.totals.actionCount,
    actions: result.plan.actions.map((action) => ({
      kind: action.kind,
      profile: action.profile,
      surface: action.surface,
      target: action.target
    })),
    fixtureCount: result.evaluation.totals.fixtureCount,
    kindGroups: result.viewModel.byKind.map((group) => ({
      actionCount: group.actionCount,
      kind: group.kind,
      profiles: group.profiles
    })),
    profileCount: result.matrix.totals.profileCount,
    profiles: result.matrix.profiles.map((profile) => ({
      actionCount: result.viewModel.byProfile.find((group) => group.profile === profile.profile)?.actionCount ?? 0,
      fixtureCount: profile.fixtureCount,
      highestLevel: profile.highestLevel,
      missingSurfaceCount: result.gaps.gaps.find((gap) => gap.profile === profile.profile)?.missingSurfaces.length ?? 0,
      profile: profile.profile,
      requiredCapability: profile.requiredCapability
    })),
    targetLevel: result.gaps.targetLevel,
    version: 1
  };
}
