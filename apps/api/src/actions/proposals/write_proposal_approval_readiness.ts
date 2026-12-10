import type {
  WriteProposalApprovalQueueResponse,
  WriteProposalApprovalReadinessResponse,
  WriteProposalParticipantPlan,
  WriteProposalRecord
} from "#shared/actions";
import type { PlatformObjectSetPrincipal } from "#shared/objects";
import {actionEvidenceOrigin} from "../authority/action_evidence_origin.js";

export function isVerifiedProposalAdministrator(principal: PlatformObjectSetPrincipal): boolean {
  return Boolean(principal.id?.trim() && principal.source === "verified_session"
    && principal.permissions?.includes("platform.admin"));
}

export function governedProposalApprovalReadiness(
  proposal: WriteProposalRecord,
  principal: PlatformObjectSetPrincipal
): WriteProposalApprovalReadinessResponse {
  const principalId = principal.id?.trim();
  const verified = Boolean(principalId && principal.source === "verified_session");
  const administrator = isVerifiedProposalAdministrator(principal);
  const approvalRoles = [...(proposal.approvalRoles ?? [])];
  const approvalGroups = [...(proposal.approvalGroups ?? [])];
  const principalGroups = normalizedAuthoritySet(principal.groups);
  const matchedGroups = approvalGroups.filter((group) => principalGroups.has(normalizedAuthority(group)));
  const requesterConflict = Boolean(principalId && proposal.requestedBy
    && normalizedAuthority(principalId) === normalizedAuthority(proposal.requestedBy));
  const selfReview=administrator&&!proposal.logicEvidence&&!actionEvidenceOrigin(proposal)?.reference.responseId;
  const checks: WriteProposalApprovalReadinessResponse["checks"] = [
    {
      id: "proposal_state",
      status: proposal.status === "draft" ? "ready" : "blocked",
      message: proposal.status === "draft" ? "Proposal is awaiting a decision." : `Proposal state '${proposal.status}' cannot accept a new decision.`
    },
    {
      id: "verified_identity",
      status: verified ? "ready" : "blocked",
      message: verified ? "Decision identity comes from the verified session." : "A verified session identity is required."
    },
    {
      id: "separation_of_duties",
      status: verified && (!requesterConflict || selfReview) ? "ready" : "blocked",
      message: requesterConflict && selfReview ? "Verified platform administrator may review their own Proposal; the decision is audited."
        : requesterConflict ? "The Proposal requester cannot decide the same Proposal." : "Requester and decision maker are separated."
    },
    {
      id: "approval_role",
      status: approvalRoles.length && !administrator ? "blocked" : "ready",
      message: administrator ? "Verified platform administrator has approval authority." : approvalRoles.length
        ? "Legacy approval roles are retired; recreate the Proposal from a group-governed ActionType."
        : "Legacy approval roles are not configured.",
      ...(approvalRoles.length ? { required: approvalRoles, matched: [] } : {})
    },
    {
      id: "approval_group",
      status: administrator || !approvalGroups.length || matchedGroups.length > 0 ? "ready" : "blocked",
      message: administrator ? "Verified platform administrator has approval authority."
        : !approvalGroups.length || matchedGroups.length > 0 ? "Required approval group is satisfied." : "The current principal lacks required approval-group membership.",
      ...(approvalGroups.length ? { required: approvalGroups, matched: matchedGroups } : {})
    }
  ];
  return {
    ok: true,
    kind: "write_proposal_approval_readiness",
    generatedAt: new Date().toISOString(),
    proposalId: proposal.proposalId,
    ...(proposal.projectId ? { projectId: proposal.projectId } : {}),
    status: proposal.status,
    principal: { ...(principalId ? { id: principalId } : {}), verified },
    authority: { approvalRoles, approvalGroups, separationOfDuties: proposal.separationOfDuties === true },
    checks,
    canDecide: checks.every((check) => check.status === "ready")
  };
}

export function governedProposalApprovalQueue(
  proposals: WriteProposalRecord[],
  principal: PlatformObjectSetPrincipal,
  projectId?: string
): WriteProposalApprovalQueueResponse {
  const tasks = proposals
    .filter((proposal) => proposal.status === "draft")
    .map((proposal) => {
      const readiness = governedProposalApprovalReadiness(proposal, principal);
      const blockedChecks = readiness.checks
        .filter((check) => check.status === "blocked")
        .map((check) => check.id);
      const requesterConflict = blockedChecks.includes("separation_of_duties")
        && Boolean(principal.id && proposal.requestedBy
          && normalizedAuthority(principal.id) === normalizedAuthority(proposal.requestedBy));
      return {
        proposalId: proposal.proposalId,
        title: proposal.title,
        ...(proposal.projectId ? { projectId: proposal.projectId } : {}),
        ...(proposal.resourceId ? { resourceId: proposal.resourceId } : {}),
        ...(proposal.resourceType ? { resourceType: proposal.resourceType } : {}),
        ...(proposal.actionTypeId ? { actionTypeId: proposal.actionTypeId } : {}),
        ...(proposal.requestedBy ? { requestedBy: proposal.requestedBy } : {}),
        createdAt: proposal.createdAt,
        state: readiness.canDecide ? "ready" as const : requesterConflict ? "requester_conflict" as const : "blocked" as const,
        canDecide: readiness.canDecide,
        blockedChecks,
        requiredRoles: readiness.authority.approvalRoles,
        requiredGroups: readiness.authority.approvalGroups,
        participantPlan: governedProposalParticipantPlan(proposal)
      };
    })
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.proposalId.localeCompare(left.proposalId));
  const principalId = principal.id?.trim();
  return {
    ok: true,
    kind: "write_proposal_approval_queue",
    generatedAt: new Date().toISOString(),
    ...(projectId?.trim() ? { projectId: projectId.trim() } : {}),
    principal: {
      ...(principalId ? { id: principalId } : {}),
      verified: Boolean(principalId && principal.source === "verified_session")
    },
    summary: {
      pending: tasks.length,
      ready: tasks.filter((task) => task.state === "ready").length,
      blocked: tasks.filter((task) => task.state !== "ready").length,
      requesterConflicts: tasks.filter((task) => task.state === "requester_conflict").length
    },
    tasks
  };
}

export function governedProposalParticipantPlan(
  proposal: WriteProposalRecord
): WriteProposalParticipantPlan {
  const decisionReviewers = uniqueAuthorities((proposal.decisionReviews ?? []).map((review) => review.reviewedBy));
  return {
    minimumDistinctPrincipals: 3,
    minimumIndependentDecisionPrincipals: 2,
    remainingIndependentDecisionPrincipals: decisionReviewers.length
      ? 0
      : proposal.approvedBy
        ? 1
        : 2,
    requiredRoles: [...(proposal.approvalRoles ?? [])],
    requiredGroups: [...(proposal.approvalGroups ?? [])],
    knownParticipants: {
      ...(proposal.requestedBy ? { requester: proposal.requestedBy } : {}),
      ...(proposal.approvedBy ? { approver: proposal.approvedBy } : {}),
      ...(proposal.shadowExecution?.recordedBy ? { shadowRecorder: proposal.shadowExecution.recordedBy } : {}),
      outcomeSigners: uniqueAuthorities((proposal.outcomeObservations ?? []).map((observation) => observation.recordedBy)),
      decisionReviewers
    },
    constraints: {
      independentApproval: { mustDifferFrom: ["requester"] },
      decisionReview: { mustDifferFrom: ["requester", "approver", "shadow_recorder", "outcome_signer"] }
    }
  };
}

function normalizedAuthority(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function normalizedAuthoritySet(values: string[] | undefined): Set<string> {
  return new Set((values ?? []).map(normalizedAuthority).filter(Boolean));
}

function uniqueAuthorities(values: Array<string | undefined>): string[] {
  const unique = new Map<string, string>();
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed && !unique.has(normalizedAuthority(trimmed))) unique.set(normalizedAuthority(trimmed), trimmed);
  }
  return [...unique.values()];
}
