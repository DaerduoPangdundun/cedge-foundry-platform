import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";
import {
  summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory,
  summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryJson,
  type SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryResult
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory";
import {
  evaluateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicy,
  type SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyResult
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicy";

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyRun {
  historyResult: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryResult;
  issueCount: number;
  issues: string[];
  policy?: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyResult;
  status: "accepted" | "rejected";
}

export function runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicy(
  reports: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport[]
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyRun {
  return policyRunFromHistoryResult(summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory(reports));
}

export function runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyJson(
  reportJsons: string[]
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyRun {
  return policyRunFromHistoryResult(summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryJson(reportJsons));
}

function policyRunFromHistoryResult(
  historyResult: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryResult
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyRun {
  if (historyResult.status === "rejected" || !historyResult.history) {
    return {
      historyResult,
      issueCount: historyResult.issueCount,
      issues: historyResult.issues,
      status: "rejected"
    };
  }
  return {
    historyResult,
    issueCount: 0,
    issues: [],
    policy: evaluateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicy(historyResult.history),
    status: "accepted"
  };
}
