import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity
} from "./simulationSystemDraftPlanningClosedLoopProofBundleDiff";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";
import type {
  SimulationSystemDraftPlanningRegressionStatus
} from "./simulationSystemDraftPlanningRegressionPolicy";

export type SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportPrimaryAction =
  | "accept_review"
  | "inspect_issues"
  | "review_bundle_changes";

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModel {
  allowMerge: boolean;
  changeCount: number;
  issueCount: number;
  messages: string[];
  policyStatus?: SimulationSystemDraftPlanningRegressionStatus;
  primaryAction: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportPrimaryAction;
  reviewStatus: "accepted" | "rejected";
  severity: SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity;
}

export function viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport(
  report: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModel {
  return {
    allowMerge: report.allowMerge,
    changeCount: report.changeCount,
    issueCount: report.issueCount,
    messages: reportMessages(report),
    policyStatus: report.policyStatus,
    primaryAction: primaryActionForReport(report),
    reviewStatus: report.reviewStatus,
    severity: report.diffSeverity ?? "critical"
  };
}

function primaryActionForReport(
  report: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportPrimaryAction {
  if (report.reviewStatus === "rejected" || report.policyStatus === "fail") return "inspect_issues";
  if (report.policyStatus === "warn" || report.changeCount > 0) return "review_bundle_changes";
  return "accept_review";
}

function reportMessages(report: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport): string[] {
  const messages = [...report.issues, ...report.reasons];
  if (messages.length > 0) return [...new Set(messages)];
  return [`simulation closed-loop proof bundle review is ${report.reviewStatus}`];
}
