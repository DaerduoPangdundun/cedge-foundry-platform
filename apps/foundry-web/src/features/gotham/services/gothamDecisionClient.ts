import type {
  PlatformApplicationSummary,
  PlatformOperationalApplicationAwarenessFocus,
  PlatformOperationalApplicationDecisionsResponse
} from "#shared/applications";
import type {
  WriteProposalApprovalReadinessResponse,
  WriteProposalLifecycleReadinessResponse,
  WriteProposalWithdrawalReadinessResponse,
  WriteProposalRecord,
  WriteProposalTransitionResponse,
  WriteDecisionReviewRequest,
  WriteDecisionReviewResponse,
  WriteOutcomeEvidenceSourceCatalogResponse,
  WriteOutcomeObservationRequest,
  WriteOutcomeObservationResponse,
  WriteShadowExecutionResponse
} from "#shared/actions";
import { apiGet, apiPost } from "../../../shared/api";
import { withProjectResourceQuery } from "../../../shared/project-query";
import { operationalWorkshopBinding } from "../../operational-app/model/operationalApplication";

export function gothamDecisionsPath(
  application: PlatformApplicationSummary,
  limit = 50,
  at?: string,
  focus?: PlatformOperationalApplicationAwarenessFocus
): string | null {
  const binding = operationalWorkshopBinding(application);
  if (!binding) return null;
  const path = withProjectResourceQuery(
    `/api/operational-apps/${encodeURIComponent(application.applicationId)}/decisions`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
  const url = new URL(path, "http://localhost");
  url.searchParams.set("limit", String(Math.max(1, Math.min(Math.floor(limit), 100))));
  if (at && focus) {
    throw new Error("Focused current decisions cannot be combined with historical replay.");
  }
  if (at) url.searchParams.set("at", normalizedReplayAt(at));
  if (focus) {
    const normalized = normalizedDecisionFocus(focus);
    url.searchParams.set("focusObjectTypeId", normalized.objectTypeId);
    url.searchParams.set("focusObjectId", normalized.objectId);
    if (normalized.objectSetId) {
      url.searchParams.set("focusObjectSetId", normalized.objectSetId);
    }
  }
  return `${url.pathname}${url.search}`;
}

export function gothamDecisionsMatchApplication(
  decisions: PlatformOperationalApplicationDecisionsResponse,
  application: PlatformApplicationSummary,
  at?: string,
  focus?: PlatformOperationalApplicationAwarenessFocus
): boolean {
  const binding = operationalWorkshopBinding(application);
  const projectionMatches = at
    ? decisions.projection.mode === "historical"
      && decisions.projection.requestedAt === normalizedReplayAt(at)
      && (decisions.projection.proposals === "unavailable"
        || decisions.history?.requestedAt === normalizedReplayAt(at))
    : decisions.projection.mode === "current";
  const versionMatches = at ? true : decisions.applicationVersion === application.version;
  const focusMatches = focus
    ? sameDecisionFocus(decisions.focus, normalizedDecisionFocus(focus))
    : decisions.focus === undefined;
  return Boolean(
    binding
    && decisions.applicationId === application.applicationId
    && versionMatches
    && decisions.scope.projectId === binding.projectId
    && decisions.scope.resourceId === binding.resourceId
    && decisions.scope.resourceType === binding.resourceType
    && projectionMatches
    && focusMatches
  );
}

export async function loadGothamDecisions(
  application: PlatformApplicationSummary,
  focus: PlatformOperationalApplicationAwarenessFocus,
  signal?: AbortSignal
): Promise<PlatformOperationalApplicationDecisionsResponse> {
  const path = gothamDecisionsPath(application, 50, undefined, focus);
  if (!path) throw new Error("The selected application does not have a supported decision binding.");
  return apiGet<PlatformOperationalApplicationDecisionsResponse>(path, { signal });
}

export async function loadGothamHistoricalDecisions(
  application: PlatformApplicationSummary,
  at: string,
  signal?: AbortSignal
): Promise<PlatformOperationalApplicationDecisionsResponse> {
  const path = gothamDecisionsPath(application, 50, at);
  if (!path) throw new Error("The selected application does not have a supported historical decision binding.");
  return apiGet<PlatformOperationalApplicationDecisionsResponse>(path, { signal });
}

export async function executeGothamProposalShadow(
  application: PlatformApplicationSummary,
  proposalId: string,
  rationale?: string
): Promise<WriteShadowExecutionResponse> {
  const path = gothamProposalShadowPath(application, proposalId);
  if (!path) throw new Error("The selected application does not have a supported decision binding.");
  return apiPost<WriteShadowExecutionResponse>(path, rationale?.trim() ? { rationale: rationale.trim() } : {});
}

export function gothamProposalApprovalReadinessPath(
  application: PlatformApplicationSummary,
  proposalId: string
): string | null {
  const binding = operationalWorkshopBinding(application);
  if (!binding) return null;
  return withProjectResourceQuery(
    `/api/proposals/${encodeURIComponent(proposalId)}/approval-readiness`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
}

export async function loadGothamProposalApprovalReadiness(
  application: PlatformApplicationSummary,
  proposalId: string,
  signal?: AbortSignal
): Promise<WriteProposalApprovalReadinessResponse> {
  const path = gothamProposalApprovalReadinessPath(application, proposalId);
  if (!path) throw new Error("The selected application does not have a supported decision binding.");
  return apiGet<WriteProposalApprovalReadinessResponse>(path, { signal });
}

export function gothamProposalLifecycleReadinessPath(
  application: PlatformApplicationSummary,
  proposalId: string
): string | null {
  const binding = operationalWorkshopBinding(application);
  if (!binding) return null;
  return withProjectResourceQuery(
    `/api/proposals/${encodeURIComponent(proposalId)}/lifecycle-readiness`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
}

export async function loadGothamProposalLifecycleReadiness(
  application: PlatformApplicationSummary,
  proposalId: string,
  signal?: AbortSignal
): Promise<WriteProposalLifecycleReadinessResponse> {
  const path = gothamProposalLifecycleReadinessPath(application, proposalId);
  if (!path) throw new Error("The selected application does not have a supported decision binding.");
  return apiGet<WriteProposalLifecycleReadinessResponse>(path, { signal });
}

export function gothamProposalWithdrawalReadinessPath(
  application: PlatformApplicationSummary,
  proposalId: string
): string | null {
  const binding = operationalWorkshopBinding(application);
  if (!binding) return null;
  return withProjectResourceQuery(
    `/api/proposals/${encodeURIComponent(proposalId)}/withdrawal-readiness`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
}

export async function loadGothamProposalWithdrawalReadiness(
  application: PlatformApplicationSummary,
  proposalId: string,
  signal?: AbortSignal
): Promise<WriteProposalWithdrawalReadinessResponse> {
  const path = gothamProposalWithdrawalReadinessPath(application, proposalId);
  if (!path) throw new Error("The selected application does not have a supported decision binding.");
  return apiGet<WriteProposalWithdrawalReadinessResponse>(path, { signal });
}

export async function approveGothamProposal(
  application: PlatformApplicationSummary,
  proposalId: string,
  comment?: string
): Promise<WriteProposalRecord> {
  const path = gothamProposalDecisionPath(application, proposalId, "approve");
  if (!path) throw new Error("The selected application does not have a supported decision binding.");
  const response = await apiPost<WriteProposalTransitionResponse>(path, {
    attestation: "decide_as_current_principal",
    ...(comment?.trim() ? { comment: comment.trim() } : {})
  });
  return response.proposal;
}

export async function rejectGothamProposal(
  application: PlatformApplicationSummary,
  proposalId: string,
  reason: string
): Promise<WriteProposalRecord> {
  const path = gothamProposalDecisionPath(application, proposalId, "reject");
  if (!path) throw new Error("The selected application does not have a supported decision binding.");
  const response = await apiPost<WriteProposalTransitionResponse>(path, {
    attestation: "decide_as_current_principal",
    reason: reason.trim()
  });
  return response.proposal;
}

export async function withdrawGothamProposal(
  application: PlatformApplicationSummary,
  proposalId: string,
  reason: string
): Promise<WriteProposalRecord> {
  const path = gothamProposalDecisionPath(application, proposalId, "withdraw");
  if (!path) throw new Error("The selected application does not have a supported decision binding.");
  const response = await apiPost<WriteProposalTransitionResponse>(path, {
    attestation: "withdraw_as_current_principal",
    reason: reason.trim()
  });
  return response.proposal;
}

export function gothamProposalDecisionPath(
  application: PlatformApplicationSummary,
  proposalId: string,
  decision: "approve" | "reject" | "withdraw"
): string | null {
  const binding = operationalWorkshopBinding(application);
  if (!binding) return null;
  return withProjectResourceQuery(
    `/api/proposals/${encodeURIComponent(proposalId)}/${decision}`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
}

export function gothamProposalShadowPath(
  application: PlatformApplicationSummary,
  proposalId: string
): string | null {
  const binding = operationalWorkshopBinding(application);
  if (!binding) return null;
  return withProjectResourceQuery(
    `/api/proposals/${encodeURIComponent(proposalId)}/shadow-execute`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
}

export async function recordGothamProposalOutcome(
  application: PlatformApplicationSummary,
  proposalId: string,
  request: WriteOutcomeObservationRequest
): Promise<WriteOutcomeObservationResponse> {
  const path = gothamProposalOutcomePath(application, proposalId);
  if (!path) throw new Error("The selected application does not have a supported decision binding.");
  return apiPost<WriteOutcomeObservationResponse>(path, request);
}

export async function loadGothamOutcomeEvidenceSources(
  application: PlatformApplicationSummary,
  proposalId: string,
  sourceKind: WriteOutcomeEvidenceSourceCatalogResponse["sourceKind"],
  query = "",
  signal?: AbortSignal
): Promise<WriteOutcomeEvidenceSourceCatalogResponse> {
  const path = gothamOutcomeEvidenceSourcesPath(application, proposalId, sourceKind, query);
  if (!path) throw new Error("The selected application does not have a supported decision binding.");
  return apiGet<WriteOutcomeEvidenceSourceCatalogResponse>(path, { signal });
}

export function gothamOutcomeEvidenceSourcesPath(
  application: PlatformApplicationSummary,
  proposalId: string,
  sourceKind: WriteOutcomeEvidenceSourceCatalogResponse["sourceKind"],
  query = ""
): string | null {
  const binding = operationalWorkshopBinding(application);
  if (!binding) return null;
  const path = withProjectResourceQuery(
    `/api/proposals/${encodeURIComponent(proposalId)}/outcome-evidence-sources`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
  const url = new URL(path, "http://localhost");
  url.searchParams.set("kind", sourceKind);
  if (query.trim()) url.searchParams.set("query", query.trim());
  url.searchParams.set("limit", "20");
  return `${url.pathname}${url.search}`;
}

export function gothamProposalOutcomePath(
  application: PlatformApplicationSummary,
  proposalId: string
): string | null {
  const binding = operationalWorkshopBinding(application);
  if (!binding) return null;
  return withProjectResourceQuery(
    `/api/proposals/${encodeURIComponent(proposalId)}/outcome-observations`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
}

export async function reviewGothamProposalDecision(
  application: PlatformApplicationSummary,
  proposalId: string,
  request: WriteDecisionReviewRequest
): Promise<WriteDecisionReviewResponse> {
  const path = gothamProposalDecisionReviewPath(application, proposalId);
  if (!path) throw new Error("The selected application does not have a supported decision binding.");
  return apiPost<WriteDecisionReviewResponse>(path, request);
}

export function gothamProposalDecisionReviewPath(
  application: PlatformApplicationSummary,
  proposalId: string
): string | null {
  const binding = operationalWorkshopBinding(application);
  if (!binding) return null;
  return withProjectResourceQuery(
    `/api/proposals/${encodeURIComponent(proposalId)}/decision-reviews`,
    binding.projectId,
    binding.resourceId,
    binding.resourceType
  );
}

function normalizedReplayAt(value: string): string {
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) throw new Error("Replay time must be an ISO-8601 timestamp.");
  return timestamp.toISOString();
}

function normalizedDecisionFocus(
  focus: PlatformOperationalApplicationAwarenessFocus
): PlatformOperationalApplicationAwarenessFocus {
  const objectTypeId = focus.objectTypeId.trim();
  const objectId = focus.objectId.trim();
  const objectSetId = focus.objectSetId?.trim();
  if (!objectTypeId || !objectId) {
    throw new Error("Decision focus requires an object type and object identity.");
  }
  return {
    objectTypeId,
    objectId,
    ...(objectSetId ? { objectSetId } : {})
  };
}

function sameDecisionFocus(
  actual: PlatformOperationalApplicationAwarenessFocus | undefined,
  expected: PlatformOperationalApplicationAwarenessFocus
): boolean {
  return Boolean(
    actual
    && actual.objectTypeId === expected.objectTypeId
    && actual.objectId === expected.objectId
    && actual.objectSetId === expected.objectSetId
  );
}
