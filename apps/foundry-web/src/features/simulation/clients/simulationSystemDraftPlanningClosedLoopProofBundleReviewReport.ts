import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity
} from "./simulationSystemDraftPlanningClosedLoopProofBundleDiff";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReview
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReview";
import type {
  SimulationSystemDraftPlanningRegressionStatus
} from "./simulationSystemDraftPlanningRegressionPolicy";

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport {
  allowMerge: boolean;
  changeCount: number;
  diffSeverity?: SimulationSystemDraftPlanningClosedLoopProofBundleDiffSeverity;
  generatedAt: string;
  issueCount: number;
  issues: string[];
  kind: "simulation_system_draft_closed_loop_proof_bundle_review_report";
  policyStatus?: SimulationSystemDraftPlanningRegressionStatus;
  reasons: string[];
  reviewStatus: "accepted" | "rejected";
  version: 1;
}

export interface SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportValidationResult {
  issueCount: number;
  issues: string[];
  report?: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport;
  status: "accepted" | "rejected";
}

export function buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport(
  review: SimulationSystemDraftPlanningClosedLoopProofBundleReview,
  generatedAt: string
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport {
  return {
    allowMerge: review.policy?.allowMerge ?? false,
    changeCount: review.diff?.summary.totalChangeCount ?? 0,
    diffSeverity: review.diff?.severity,
    generatedAt,
    issueCount: review.issueCount,
    issues: review.issues,
    kind: "simulation_system_draft_closed_loop_proof_bundle_review_report",
    policyStatus: review.policy?.status,
    reasons: review.policy?.reasons ?? review.issues,
    reviewStatus: review.status,
    version: 1
  };
}

export function parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport(
  reportJson: string
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportValidationResult {
  try {
    return validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport(JSON.parse(reportJson));
  } catch {
    return {
      issueCount: 1,
      issues: ["closed-loop proof bundle review report is not valid JSON"],
      status: "rejected"
    };
  }
}

export function validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport(
  value: unknown
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportValidationResult {
  const issues = reviewReportIssues(value);
  return issues.length > 0
    ? { issueCount: issues.length, issues, status: "rejected" }
    : {
      issueCount: 0,
      issues,
      report: value as SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport,
      status: "accepted"
    };
}

function reviewReportIssues(value: unknown): string[] {
  if (!isRecord(value)) return ["closed-loop proof bundle review report must be an object"];
  const issues: string[] = [];
  if (value.kind !== "simulation_system_draft_closed_loop_proof_bundle_review_report") {
    issues.push("closed-loop proof bundle review report kind is invalid");
  }
  if (value.version !== 1) issues.push("closed-loop proof bundle review report version must be 1");
  if (typeof value.allowMerge !== "boolean") issues.push("allowMerge must be a boolean");
  if (!isNonNegativeInteger(value.changeCount)) issues.push("changeCount must be a non-negative integer");
  if (!isString(value.generatedAt)) issues.push("generatedAt must be a string");
  if (!isNonNegativeInteger(value.issueCount)) issues.push("issueCount must be a non-negative integer");
  if (!Array.isArray(value.issues)) issues.push("issues must be an array");
  if (!Array.isArray(value.reasons)) issues.push("reasons must be an array");
  if (!isReviewStatus(value.reviewStatus)) issues.push("reviewStatus is invalid");
  if (value.diffSeverity !== undefined && !isDiffSeverity(value.diffSeverity)) issues.push("diffSeverity is invalid");
  if (value.policyStatus !== undefined && !isPolicyStatus(value.policyStatus)) issues.push("policyStatus is invalid");
  issues.push(...reviewReportConsistencyIssues(value));
  return issues;
}

function reviewReportConsistencyIssues(value: Record<string, unknown>): string[] {
  const issues: string[] = [];
  if (isNonNegativeInteger(value.issueCount) && Array.isArray(value.issues) && value.issueCount !== value.issues.length) {
    issues.push("issueCount must match issues length");
  }
  if (value.reviewStatus === "accepted" && value.policyStatus === undefined) {
    issues.push("accepted review reports require policyStatus");
  }
  if (value.reviewStatus === "accepted" && value.diffSeverity === undefined) {
    issues.push("accepted review reports require diffSeverity");
  }
  if (value.reviewStatus === "rejected" && value.allowMerge !== false) {
    issues.push("rejected review reports cannot allow merge");
  }
  return issues;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isReviewStatus(value: unknown): boolean {
  return value === "accepted" || value === "rejected";
}

function isDiffSeverity(value: unknown): boolean {
  return value === "none" || value === "info" || value === "warning" || value === "critical";
}

function isPolicyStatus(value: unknown): boolean {
  return value === "pass" || value === "warn" || value === "fail";
}
