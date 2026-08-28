import {
  diffSimulationSystemDraftPlanningClosedLoopProofBundles,
  type SimulationSystemDraftPlanningClosedLoopProofBundleDiff
} from "./simulationSystemDraftPlanningClosedLoopProofBundleDiff";
import {
  evaluateSimulationSystemDraftPlanningClosedLoopProofBundlePolicy,
  type SimulationSystemDraftPlanningClosedLoopProofBundlePolicyResult
} from "./simulationSystemDraftPlanningClosedLoopProofBundlePolicy";
import {
  parseSimulationSystemDraftPlanningClosedLoopProofBundle,
  type SimulationSystemDraftPlanningClosedLoopProofBundle
} from "./simulationSystemDraftPlanningClosedLoopProofBundle";

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewInput {
  after: SimulationSystemDraftPlanningClosedLoopProofBundle;
  before: SimulationSystemDraftPlanningClosedLoopProofBundle;
}

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewJsonInput {
  afterJson: string;
  beforeJson: string;
}

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReview {
  diff?: SimulationSystemDraftPlanningClosedLoopProofBundleDiff;
  issueCount: number;
  issues: string[];
  policy?: SimulationSystemDraftPlanningClosedLoopProofBundlePolicyResult;
  status: "accepted" | "rejected";
}

export function reviewSimulationSystemDraftPlanningClosedLoopProofBundles(
  input: SimulationSystemDraftPlanningClosedLoopProofBundleReviewInput
): SimulationSystemDraftPlanningClosedLoopProofBundleReview {
  const diff = diffSimulationSystemDraftPlanningClosedLoopProofBundles(input.before, input.after);
  return {
    diff,
    issueCount: 0,
    issues: [],
    policy: evaluateSimulationSystemDraftPlanningClosedLoopProofBundlePolicy(diff),
    status: "accepted"
  };
}

export function reviewSimulationSystemDraftPlanningClosedLoopProofBundleJson(
  input: SimulationSystemDraftPlanningClosedLoopProofBundleReviewJsonInput
): SimulationSystemDraftPlanningClosedLoopProofBundleReview {
  const before = parseSimulationSystemDraftPlanningClosedLoopProofBundle(input.beforeJson);
  const after = parseSimulationSystemDraftPlanningClosedLoopProofBundle(input.afterJson);
  const issues = [
    ...prefixedIssues("before", before.issues),
    ...prefixedIssues("after", after.issues)
  ];
  if (issues.length > 0 || !before.bundle || !after.bundle) {
    return {
      issueCount: issues.length,
      issues,
      status: "rejected"
    };
  }
  return reviewSimulationSystemDraftPlanningClosedLoopProofBundles({
    after: after.bundle,
    before: before.bundle
  });
}

function prefixedIssues(prefix: string, issues: string[]): string[] {
  return issues.map((issue) => `${prefix}: ${issue}`);
}
