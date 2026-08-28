import type {
  SimulationSystemDraftPlanningSnapshot,
  SimulationSystemDraftPlanningSnapshotAction,
  SimulationSystemDraftPlanningSnapshotKindGroup,
  SimulationSystemDraftPlanningSnapshotProfile
} from "./simulationSystemDraftPlanningSnapshot";

export type SimulationSystemDraftPlanningBaselineStatus = "accepted" | "rejected";
export type SimulationSystemDraftPlanningBaselineSource = "snapshot" | "report";

export interface SimulationSystemDraftPlanningBaselineValidationResult {
  issueCount: number;
  issues: string[];
  snapshot?: SimulationSystemDraftPlanningSnapshot;
  source?: SimulationSystemDraftPlanningBaselineSource;
  status: SimulationSystemDraftPlanningBaselineStatus;
}

export function parseSimulationSystemDraftPlanningBaseline(
  baselineJson: string
): SimulationSystemDraftPlanningBaselineValidationResult {
  try {
    return validateSimulationSystemDraftPlanningBaseline(JSON.parse(baselineJson));
  } catch {
    return {
      issueCount: 1,
      issues: ["simulation planning baseline is not valid JSON"],
      status: "rejected"
    };
  }
}

export function validateSimulationSystemDraftPlanningBaseline(
  value: unknown
): SimulationSystemDraftPlanningBaselineValidationResult {
  const candidate = baselineCandidate(value);
  const issues = baselineIssues(candidate.snapshot);
  return issues.length > 0
    ? { issueCount: issues.length, issues, status: "rejected" }
    : {
      issueCount: 0,
      issues,
      snapshot: candidate.snapshot as SimulationSystemDraftPlanningSnapshot,
      source: candidate.source,
      status: "accepted"
    };
}

function baselineCandidate(value: unknown): {
  snapshot: unknown;
  source: SimulationSystemDraftPlanningBaselineSource;
} {
  if (!isRecord(value)) return { snapshot: value, source: "snapshot" };
  if (value.kind !== "simulation_system_draft_planning_report") {
    return { snapshot: value, source: "snapshot" };
  }
  return { snapshot: value.snapshot, source: "report" };
}

function baselineIssues(value: unknown): string[] {
  if (!isRecord(value)) return ["simulation planning baseline must be an object"];

  const issues: string[] = [];
  if (value.version !== 1) issues.push("simulation planning baseline version must be 1");
  if (!isNonNegativeInteger(value.actionCount)) issues.push("actionCount must be a non-negative integer");
  if (!isNonNegativeInteger(value.fixtureCount)) issues.push("fixtureCount must be a non-negative integer");
  if (!isNonNegativeInteger(value.profileCount)) issues.push("profileCount must be a non-negative integer");
  if (!isString(value.targetLevel)) issues.push("targetLevel must be a string");
  if (!Array.isArray(value.profiles)) issues.push("profiles must be an array");
  if (!Array.isArray(value.kindGroups)) issues.push("kindGroups must be an array");
  if (!Array.isArray(value.actions)) issues.push("actions must be an array");
  if (issues.length > 0) return issues;

  const snapshot = value as Record<string, unknown[]> & {
    actionCount: number;
    profileCount: number;
  };
  if (snapshot.actions.length !== snapshot.actionCount) {
    issues.push("actions length must match actionCount");
  }
  if (snapshot.profiles.length !== snapshot.profileCount) {
    issues.push("profiles length must match profileCount");
  }

  issues.push(...profileIssues(snapshot.profiles));
  issues.push(...kindGroupIssues(snapshot.kindGroups));
  issues.push(...actionIssues(snapshot.actions));
  return issues;
}

function profileIssues(profiles: unknown[]): string[] {
  return profiles.flatMap((profile, index) => {
    if (!isPlanningProfile(profile)) return [`profiles[${index}] is not a valid planning profile`];
    return [];
  });
}

function kindGroupIssues(kindGroups: unknown[]): string[] {
  return kindGroups.flatMap((group, index) => {
    if (!isPlanningKindGroup(group)) return [`kindGroups[${index}] is not a valid planning kind group`];
    return [];
  });
}

function actionIssues(actions: unknown[]): string[] {
  return actions.flatMap((action, index) => {
    if (!isPlanningAction(action)) return [`actions[${index}] is not a valid planning action`];
    return [];
  });
}

function isPlanningProfile(value: unknown): value is SimulationSystemDraftPlanningSnapshotProfile {
  return isRecord(value)
    && isNonNegativeInteger(value.actionCount)
    && isNonNegativeInteger(value.fixtureCount)
    && isString(value.highestLevel)
    && isNonNegativeInteger(value.missingSurfaceCount)
    && isString(value.profile)
    && isString(value.requiredCapability);
}

function isPlanningKindGroup(value: unknown): value is SimulationSystemDraftPlanningSnapshotKindGroup {
  return isRecord(value)
    && isNonNegativeInteger(value.actionCount)
    && isString(value.kind)
    && Array.isArray(value.profiles)
    && value.profiles.every(isString);
}

function isPlanningAction(value: unknown): value is SimulationSystemDraftPlanningSnapshotAction {
  return isRecord(value)
    && isString(value.kind)
    && isString(value.profile)
    && isString(value.surface)
    && isString(value.target);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}
