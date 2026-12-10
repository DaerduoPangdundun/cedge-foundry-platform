import type {
  OntologyVersion,
  OntologyVersionsResponse,
  OntologyWorkingState,
  OntologyWorkingStateHistoryEvent
} from "#shared/ontology";

export type LinkApprovalState = "not_required" | "pending" | "approved" | "rejected";
export type LinkPublicationEvidenceState = "unavailable" | "incomplete" | "verified";

export interface LinkTypeApprovalModel {
  state: LinkApprovalState;
  approved: number;
  required: number;
  rejected: boolean;
  mergeReady: boolean;
}

export interface LinkTypePublicationEvidenceModel {
  state: LinkPublicationEvidenceState;
  version?: OntologyVersion;
  active: boolean;
  issues: string[];
}

export interface LinkTypeGovernanceModel {
  pending?: OntologyWorkingState;
  published?: OntologyWorkingState;
  approval?: LinkTypeApprovalModel;
  publication: LinkTypePublicationEvidenceModel;
}

export function buildLinkTypeGovernanceModel(options: {
  linkTypeId: string;
  workingStates: OntologyWorkingState[];
  versions?: OntologyVersionsResponse;
  publishedHistory?: OntologyWorkingStateHistoryEvent[];
}): LinkTypeGovernanceModel {
  const relevant = options.workingStates
    .filter((state) => affectsLinkType(state.affectedResources, options.linkTypeId))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.workingStateId.localeCompare(left.workingStateId));
  const pending = relevant.find((state) => state.phase !== "published" && state.phase !== "rejected");
  const published = relevant.find((state) => state.phase === "published");
  return {
    ...(pending ? { pending, approval: approvalModel(pending, options.linkTypeId) } : {}),
    ...(published ? { published } : {}),
    publication: publicationEvidence({
      activeVersionId: options.versions?.activeVersion?.versionId,
      history: options.publishedHistory ?? [],
      linkTypeId: options.linkTypeId,
      published,
      versions: options.versions?.versions ?? []
    })
  };
}

function approvalModel(state: OntologyWorkingState, linkTypeId: string): LinkTypeApprovalModel {
  const policies = state.protectionPolicies.filter((policy) =>
    policy.resource.kind === "link_type" && policy.resource.id === linkTypeId
  );
  const reviews = state.resourceReviews.filter((review) =>
    review.resource.kind === "link_type" && review.resource.id === linkTypeId
  );
  const approved = new Set(reviews
    .filter((review) => review.decision === "approved")
    .map((review) => review.reviewer)).size;
  const rejected = reviews.some((review) => review.decision === "rejected");
  const required = policies.reduce((maximum, policy) => Math.max(maximum, policy.requiredApprovals), 0);
  return {
    state: rejected
      ? "rejected"
      : required === 0
        ? "not_required"
        : approved >= required
          ? "approved"
          : "pending",
    approved,
    required,
    rejected,
    mergeReady: state.mergeChecks.ready
  };
}

function publicationEvidence(options: {
  activeVersionId?: string;
  history: OntologyWorkingStateHistoryEvent[];
  linkTypeId: string;
  published?: OntologyWorkingState;
  versions: OntologyVersion[];
}): LinkTypePublicationEvidenceModel {
  if (!options.published) {
    return { state: "unavailable", active: false, issues: [] };
  }
  const version = options.versions.find((candidate) =>
    candidate.workingStateId === options.published?.workingStateId
      && affectsLinkType(candidate.affectedResources, options.linkTypeId)
  );
  const issues: string[] = [];
  if (!version) {
    issues.push("immutable_version_missing");
  } else {
    if (!version.contentHash) issues.push("content_hash_missing");
    if (version.workingStateRevision !== options.published.revision) issues.push("revision_mismatch");
  }
  const publishEvent = options.history.find((event) => {
    if (event.eventType !== "draft.published") return false;
    return text(event.payload.ontologyVersionId) === version?.versionId
      && text(event.payload.publishedVersion) === options.published?.publishedVersion;
  });
  if (!publishEvent) issues.push("publication_audit_missing_or_mismatched");
  return {
    state: issues.length ? "incomplete" : "verified",
    ...(version ? { version } : {}),
    active: Boolean(version && version.versionId === options.activeVersionId),
    issues
  };
}

function affectsLinkType(
  resources: Array<{ kind: string; id: string }>,
  linkTypeId: string
): boolean {
  return resources.some((resource) => resource.kind === "link_type" && resource.id === linkTypeId);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
