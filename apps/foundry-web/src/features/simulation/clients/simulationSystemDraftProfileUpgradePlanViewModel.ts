import type {
  SimulationSystemDraftProfileUpgradeAction,
  SimulationSystemDraftProfileUpgradeActionKind,
  SimulationSystemDraftProfileUpgradePlan
} from "./simulationSystemDraftProfileUpgradePlan";

export interface SimulationSystemDraftProfileUpgradePlanViewModel {
  actionCount: number;
  byKind: SimulationSystemDraftProfileUpgradePlanKindGroup[];
  byProfile: SimulationSystemDraftProfileUpgradePlanProfileGroup[];
  empty: boolean;
  profileCount: number;
  targetLevel: SimulationSystemDraftProfileUpgradePlan["targetLevel"];
}

export interface SimulationSystemDraftProfileUpgradePlanProfileGroup {
  actionCount: number;
  actions: SimulationSystemDraftProfileUpgradeAction[];
  asyncActionCount: number;
  derivedActionCount: number;
  fixtureKeys: string[];
  profile: string;
}

export interface SimulationSystemDraftProfileUpgradePlanKindGroup {
  actionCount: number;
  actions: SimulationSystemDraftProfileUpgradeAction[];
  kind: SimulationSystemDraftProfileUpgradeActionKind;
  profiles: string[];
}

export function viewModelForSimulationSystemDraftProfileUpgradePlan(
  plan: SimulationSystemDraftProfileUpgradePlan
): SimulationSystemDraftProfileUpgradePlanViewModel {
  return {
    actionCount: plan.totals.actionCount,
    byKind: kindGroups(plan.actions),
    byProfile: profileGroups(plan.actions),
    empty: plan.totals.actionCount === 0,
    profileCount: plan.profileCount,
    targetLevel: plan.targetLevel
  };
}

function profileGroups(
  actions: SimulationSystemDraftProfileUpgradeAction[]
): SimulationSystemDraftProfileUpgradePlanProfileGroup[] {
  return [...new Set(actions.map((action) => action.profile))]
    .sort()
    .map((profile) => {
      const profileActions = actions.filter((action) => action.profile === profile);
      return {
        actionCount: profileActions.length,
        actions: profileActions,
        asyncActionCount: profileActions.filter((action) => action.kind === "async_evidence").length,
        derivedActionCount: profileActions.filter((action) => action.kind === "derived_evidence").length,
        fixtureKeys: uniqueStrings(profileActions.flatMap((action) => action.fixtureKeys)),
        profile
      };
    });
}

function kindGroups(
  actions: SimulationSystemDraftProfileUpgradeAction[]
): SimulationSystemDraftProfileUpgradePlanKindGroup[] {
  const kinds: SimulationSystemDraftProfileUpgradeActionKind[] = ["derived_evidence", "async_evidence"];
  return kinds
    .map((kind) => {
      const kindActions = actions.filter((action) => action.kind === kind);
      return {
        actionCount: kindActions.length,
        actions: kindActions,
        kind,
        profiles: uniqueStrings(kindActions.map((action) => action.profile))
      };
    })
    .filter((group) => group.actionCount > 0);
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)].sort();
}
