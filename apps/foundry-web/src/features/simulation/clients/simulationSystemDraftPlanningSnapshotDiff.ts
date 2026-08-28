import type {
  SimulationSystemDraftPlanningSnapshot,
  SimulationSystemDraftPlanningSnapshotAction,
  SimulationSystemDraftPlanningSnapshotKindGroup,
  SimulationSystemDraftPlanningSnapshotProfile
} from "./simulationSystemDraftPlanningSnapshot";

export type SimulationSystemDraftPlanningSnapshotDiffChangeKind =
  | "added"
  | "removed"
  | "changed";

export interface SimulationSystemDraftPlanningSnapshotDiff {
  actionChanges: SimulationSystemDraftPlanningSnapshotDiffChange[];
  kindGroupChanges: SimulationSystemDraftPlanningSnapshotDiffChange[];
  profileChanges: SimulationSystemDraftPlanningSnapshotDiffChange[];
  summary: SimulationSystemDraftPlanningSnapshotDiffSummary;
  targetChanged: boolean;
}

export interface SimulationSystemDraftPlanningSnapshotDiffChange {
  after?: unknown;
  before?: unknown;
  kind: SimulationSystemDraftPlanningSnapshotDiffChangeKind;
  key: string;
}

export interface SimulationSystemDraftPlanningSnapshotDiffSummary {
  actionChangeCount: number;
  kindGroupChangeCount: number;
  profileChangeCount: number;
  totalChangeCount: number;
}

export function diffSimulationSystemDraftPlanningSnapshots(
  before: SimulationSystemDraftPlanningSnapshot,
  after: SimulationSystemDraftPlanningSnapshot
): SimulationSystemDraftPlanningSnapshotDiff {
  const profileChanges = diffByKey(before.profiles, after.profiles, (profile) => profile.profile);
  const kindGroupChanges = diffByKey(before.kindGroups, after.kindGroups, (group) => group.kind);
  const actionChanges = diffByKey(before.actions, after.actions, actionKey);
  const targetChanged = before.targetLevel !== after.targetLevel;
  return {
    actionChanges,
    kindGroupChanges,
    profileChanges,
    summary: {
      actionChangeCount: actionChanges.length,
      kindGroupChangeCount: kindGroupChanges.length,
      profileChangeCount: profileChanges.length,
      totalChangeCount: actionChanges.length + kindGroupChanges.length + profileChanges.length
        + (targetChanged ? 1 : 0)
    },
    targetChanged
  };
}

function diffByKey<TItem>(
  beforeItems: TItem[],
  afterItems: TItem[],
  keyOf: (item: TItem) => string
): SimulationSystemDraftPlanningSnapshotDiffChange[] {
  const beforeMap = new Map(beforeItems.map((item) => [keyOf(item), item]));
  const afterMap = new Map(afterItems.map((item) => [keyOf(item), item]));
  const keys = [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort();
  const changes: SimulationSystemDraftPlanningSnapshotDiffChange[] = [];
  for (const key of keys) {
    const before = beforeMap.get(key);
    const after = afterMap.get(key);
    if (!before) {
      changes.push({ after, kind: "added", key });
    } else if (!after) {
      changes.push({ before, kind: "removed", key });
    } else if (stableValue(before) !== stableValue(after)) {
      changes.push({ after, before, kind: "changed", key });
    }
  }
  return changes;
}

function actionKey(action: SimulationSystemDraftPlanningSnapshotAction): string {
  return `${action.profile}:${action.surface}:${action.kind}`;
}

function stableValue(value: unknown): string {
  return JSON.stringify(value);
}
