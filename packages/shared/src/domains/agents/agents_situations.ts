import type { AgentGoalBudget, AgentGoalBusinessSource, AgentGoalScope, AgentGoalSpecialist } from "./agents_supervision.js";
import type {CadWallOpeningSpanProjection} from '../drawing/cad_wall_opening_proximity.js';

export type AgentSituationSeverity = "low" | "medium" | "high" | "critical";
export interface AgentSituationPolicyRule {
  id: string; enabled: boolean; objectTypeIds: string[];
  changes: Array<"first_observed" | "changed">;
  instruction: string; minimumSeverity: AgentSituationSeverity;
  effect: "notify" | "investigate_read_only";
}
/** A person's versioned authorization for automatic, read-only work on this published source. */
export interface AgentSituationPolicy {
  version: number; mode: "observe" | "auto"; rules: AgentSituationPolicyRule[];
  assessmentBudget: AgentGoalBudget; maxAssessmentsPerHour: number; maxInvestigationsPerHour: number;
}
export interface AgentSituationAssessmentDecision {
  decision: "ignore" | "needs_information" | "needs_human" | "investigate";
  ruleId: string; severity: AgentSituationSeverity; reason: string; question?: string; evidence: string[];
}
export interface AgentSituationPolicyUsage {
  hour: string; assessments: number; investigations: number;
}

/** Persistent observation has a lifecycle independent of a finite Goal. */
export interface AgentSituationMonitor extends AgentGoalScope {
  monitorId: string; name: string; objective: string; source: AgentGoalBusinessSource;
  status: "active" | "paused" | "stopped"; revision: number; version: number;
  createdAt: string; updatedAt: string; nextCheckAt: string; checkedAt?: string;
  coverage: "pending" | "complete" | "partial" | "unavailable";
  attention?: "source_unavailable" | "membership_changed" | "paging_unavailable" | "capacity";
  caseCount: number; maxCases: number; maxEvidencePerCase: number;
  investigationBudget: AgentGoalBudget; investigationCriteria: string[]; specialists: AgentGoalSpecialist[];
  policy?: AgentSituationPolicy; policyUsage?: AgentSituationPolicyUsage;
}
export interface AgentSituationMonitorCreate {
  name: string; objective: string; source: AgentGoalBusinessSource; clientRequestId: string;
  specialists?: AgentGoalSpecialist[]; investigationBudget?: Partial<AgentGoalBudget>;
  investigationCriteria?: string[]; maxCases?: number; maxEvidencePerCase?: number;
}
export type AgentSituationCaseStatus = "observed" | "assessing" | "needs_human" | "stopping" | "stopped" | "dismissed" | "resolved";
export interface AgentSituationSubject { objectTypeId: string; objectId: string }
export interface AgentSituationInvestigationRequest {
  requestId:string;expectedRevision:number;question?:string;analysis?:import("./agents_situation_analysis.js").AgentSituationImpactRequest;
}
export interface AgentSituationResponseRequest {
  requestId: string; expectedRevision: number; question?: string; specialistId?: string;
  action: {actionTypeId: string; actionTypeVersion: string; resourceId: string; resourceType: string};
  verification: {specialistId?: string; criteria: string[]};
  analysis?:import("./agents_situation_analysis.js").AgentSituationImpactSelection;
}
export interface AgentSituationResponse {
  id: string; clientRequestId: string; investigationId: string; goalId: string;
  requestedAt: string; updatedAt: string; evidenceSeq: number;
  state: "planning" | "preparing" | "prepared" | "verification_pending" | "verifying" | "verified" | "canceling" | "stopped" | "needs_human";
  action: AgentSituationResponseRequest["action"];
  proposalId?: string; proposalStatus?: "draft" | "approved" | "rejected" | "withdrawn" | "executed" | "failed" | "reverted";
  attention?: "planning_unavailable" | "proposal_validation_failed" | "proposal_creation_unknown" | "proposal_withdrawal_unavailable" | "execution_requires_review" | "verification_pending" | "verification_failed" | "verification_budget" | "verification_stale" | "verification_expired" | "resolution_storage_unavailable" | "source_changed" | "authority_unavailable";
}
export interface AgentSituationEvidence {
  id: string; seq: number; observedAt: string; change: "first_observed" | "changed";
  applicationId: string; applicationVersion: number; objectSetId: string; membershipVersion?: string;
}
export interface AgentSituationWork {
  id: string; clientRequestId: string; state: "pending" | "active" | "ended" | "failed" | "canceling";
  requestedAt: string; goalId?: string; evidenceSeq: number; stale?: boolean; goalStatus?: string;
  mandate?: {id: string; kind: "explicit" | "policy"; mode: "read_only"; policyVersion?: number; ruleId?: string; assessmentId?: string};
  attention?: "work_unavailable" | "usage_unknown";
}
export interface AgentSituationAssessment extends AgentSituationWork {
  policyVersion: number; decision?: AgentSituationAssessmentDecision;
  disposition?: "investigation_queued" | "notify" | "ignored" | "stale" | "canceled" | "unavailable" | "capacity";
}
export interface AgentSituationVerification extends AgentSituationWork {
  responseId:string;proposalId:string;outboxId:string;cycle:number;
  disposition?:"waiting"|"needs_human"|"stale"|"verified"|"canceled";
}
export interface AgentSituationResolution {
  version:"business_verified_v1";responseId:string;verificationId:string;goalId:string;proposalId:string;outboxId:string;
  runId:string;verifiedAt:string;evidenceSeq:number;
  criteria:Array<{id:string;text:string;status:"passed";reason:string;evidence:string[]}>;
}
export interface AgentSituationCase extends AgentGoalScope {
  monitorId: string; caseId: string; subject: AgentSituationSubject;
  status: AgentSituationCaseStatus; revision: number; version: number;
  createdAt: string; updatedAt: string; lastObservedAt: string; lastEvidenceSeq: number;
  investigation?: AgentSituationWork;
  assessment?: AgentSituationAssessment;
  response?: AgentSituationResponse;
  verification?:AgentSituationVerification;
  resolution?:AgentSituationResolution;
}
export type AgentCadReviewCheck = "inspect_open_boundary" | "inspect_boundary_intersections" | "inspect_degenerate_paths" |
  "inspect_complex_boundary" | "inspect_boundary_geometry" | "inspect_source_diagnostics";
export const cadHatchReviewCheckByReason={
  open_source_line_path:"inspect_open_boundary",
  crossing_or_touching_paths:"inspect_boundary_intersections",
  unresolved_or_degenerate_path:"inspect_degenerate_paths",
  containment_budget_exceeded:"inspect_complex_boundary",
  invalid_boundary_geometry:"inspect_boundary_geometry",
  other:"inspect_source_diagnostics",
} as const satisfies Record<string,AgentCadReviewCheck>;

export function cadHatchReasonKey(reason:string):keyof typeof cadHatchReviewCheckByReason {
  const code=reason.split(":",1)[0]??"";
  return Object.hasOwn(cadHatchReviewCheckByReason,code)?code as keyof typeof cadHatchReviewCheckByReason:"other";
}
export interface AgentSituationCaseView {
  /** Current object access is checked before subject, evidence or linked work is exposed. */
  visible: boolean; caseId: string; monitorId: string; status: AgentSituationCaseStatus; revision: number; version: number;
  subject?: AgentSituationSubject; investigation?: AgentSituationCase["investigation"]; evidence?: AgentSituationEvidence[];
  assessment?: AgentSituationAssessment;
  response?: AgentSituationResponse;
  verification?:AgentSituationVerification;
  resolution?:AgentSituationResolution;
  lastObservedAt?: string; lastEvidenceSeq?: number;
  cadReview?: {failureCount: number; snapshotId: string; sourceSha256: string;
    checks?: Array<{check: AgentCadReviewCheck; sampledCount: number}>;
    reviewSource?: {projectId: string; resourceId: string; fileId: string}};
  cadWallReview?: {reviewedCandidateCount:number;overlapCount:number;sharedOnlyCount:number;snapshotId:string;sourceSha256:string;
    inventoryCoverage?:"complete_within_policy"|"partial"|"unknown";
    inventoryReasons?:AgentCadWallInventoryReason[];
    overlapSegmentCount?:number;
    overlapEdgeSamples?:Array<{handle:string;segmentIndex:number;candidateCount:number;peakConcurrentCandidates?:number;peakRanges?:Array<readonly [number,number]>;peakRangeCount?:number;points?:readonly [readonly [number,number],readonly [number,number]];
      ranges?:Array<readonly [number,number]>;rangeCount?:number}>;
    overlapSamples?:string[][];
    openingReview?:AgentCadWallOpeningReview;
    reviewSource?:{projectId:string;resourceId:string;fileId:string}};
}
export type AgentCadWallOpeningReview={
  openingSnapshotId:string;openingTotal:number;openingRowsSampled:number;
  scannedWallCandidates:number;totalWallCandidates:number;geometryOnly:true;
  pairs:Array<{openingHandle:string;openingId:string;wallId:string;wallHandles:string[];distanceRaw:number;distanceMeters:number|null;
    projection?:CadWallOpeningSpanProjection}>;
};
export const CAD_WALL_SITUATION_APPLICATION="platform.cad.wall-station-review";
export const CAD_WALL_SITUATION_SUBJECT="platform.cad.wall-station-review.v1";
export const CAD_WALL_INVENTORY_REASONS=['units_unresolved','segment_limit','pair_limit','row_limit','coverage_unverified'] as const;
export type AgentCadWallInventoryReason=(typeof CAD_WALL_INVENTORY_REASONS)[number];
export type AgentCadWallInventory={coverage:'complete_within_policy'|'partial'|'unknown';candidateCount:number;reasons:AgentCadWallInventoryReason[]};
export type AgentCadWallReviewSource={projectId:string;resourceId:string;fileId:string;sourceSha256:string};
export type AgentCadWallSnapshotChoice={
  jobId:string;projectId:string;resourceId:string;fileName:string;finishedAt:string;
  inventory?:AgentCadWallInventory;
  reviewSource?:AgentCadWallReviewSource;
};
export type AgentCadWallSnapshotChoices={items:AgentCadWallSnapshotChoice[];truncated:boolean};

export interface AgentSituationControl {
  id: string; monitorId: string; caseId?: string; revision: number; at: string; actor: string;
  command: "pause" | "resume" | "stop" | "reauthorize" | "dismiss" | "reopen" | "investigate" | "policy" | "assess" | "assessed" | "respond" | "response_preparing" | "response_prepared" | "response_stopped" | "response_attention" | "verify" | "verified" | "verification_attention" | "verification_recheck";
  reason?: string;
  origin?: "policy" | "response_workflow"; policyVersion?: number;
  response?: {id: string; clientRequestId: string; requestDigest: string; goalId: string; state: AgentSituationResponse["state"]; actionTypeId: string; proposalId?: string};
  assessment?: { assessmentId: string; goalId: string; evidenceSeq: number; policyVersion: number; decision?: AgentSituationAssessmentDecision; disposition?: AgentSituationAssessment["disposition"] };
  verification?:{id:string;responseId:string;goalId:string;cycle:number;disposition?:AgentSituationVerification["disposition"]};
  work?: { investigationId: string; goalId: string; evidenceSeq: number; clientRequestId: string; mandateId: string };
}
export type AgentSituationCaseBinding = { monitorId: string; caseId: string } & (
  {kind?: "investigation"; investigationId: string} | {kind: "assessment"; assessmentId: string} | {kind:"verification";verificationId:string;responseId:string}
);
