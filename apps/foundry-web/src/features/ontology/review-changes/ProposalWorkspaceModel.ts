import type {
  OntologyWorkingState,
  OntologyWorkingStateHistoryEvent,
  OntologyWorkingStateMergeChecks,
  OntologyWorkingStatePreviewStatusResponse,
  OntologyWorkingStateResourceRef
} from "#shared/ontology";
import type { FoundryConfigDraftRecord } from "../../../shared/types";

export type ProposalWorkspaceTab = "overview" | "preview" | "review" | "changelog";

export type ProposalWorkspaceOverview = {
  proposals: number;
  affectedResources: number;
  authors: string[];
  reviewers: string[];
  approvedReviews: number;
  requiredApprovals: number;
  pendingApprovalTasks: number;
  readyToMerge: boolean;
  latestUpdatedAt?: string;
};

export type ProposalPreviewRow = {
  resource: OntologyWorkingStateResourceRef;
  workingStateId: string;
  workingStateTitle: string;
  branchId?: string;
  validation: OntologyWorkingStateMergeChecks["validation"];
  indexEvidence: "ready" | "missing" | "unavailable" | "not_applicable";
  catalogRevision?: string;
};

export type ProposalHistoryGroup = {
  workingStateId: string;
  workingStateTitle: string;
  events: OntologyWorkingStateHistoryEvent[];
};

export type ProposalChangelogRow = OntologyWorkingStateHistoryEvent & {
  workingStateTitle: string;
};

export function proposalWorkspaceOverview(
  drafts: readonly FoundryConfigDraftRecord[],
  workingStates: readonly OntologyWorkingState[]
): ProposalWorkspaceOverview {
  const authors = uniqueStrings([
    ...drafts.map((draft) => draft.createdBy),
    ...workingStates.map((workingState) => workingState.createdBy),
    ...workingStates.map((workingState) => workingState.proposal?.requestedBy)
  ]);
  const reviewers = uniqueStrings(workingStates.flatMap((workingState) => [
    workingState.proposal?.reviewer,
    workingState.proposal?.approvedBy,
    workingState.proposal?.rejectedBy,
    ...workingState.resourceReviews.map((review) => review.reviewer)
  ]));
  const resources = new Set(workingStates.flatMap((workingState) =>
    workingState.affectedResources.map(resourceIdentity)
  ));
  let approvedReviews = 0;
  let requiredApprovals = 0;
  let pendingApprovalTasks = 0;
  for (const workingState of workingStates) {
    for (const policy of workingState.protectionPolicies) {
      const approvals = new Set(workingState.resourceReviews
        .filter((review) => review.decision === "approved" && sameResource(review.resource, policy.resource))
        .map((review) => review.reviewer)).size;
      approvedReviews += Math.min(approvals, policy.requiredApprovals);
      requiredApprovals += policy.requiredApprovals;
      if (approvals < policy.requiredApprovals) pendingApprovalTasks += 1;
    }
  }
  const updatedAt = [...drafts.map((draft) => draft.updatedAt), ...workingStates.map((state) => state.updatedAt)]
    .filter(Boolean)
    .sort((left, right) => right.localeCompare(left))[0];
  return {
    proposals: Math.max(workingStates.length, drafts.length),
    affectedResources: resources.size,
    authors,
    reviewers,
    approvedReviews,
    requiredApprovals,
    pendingApprovalTasks,
    readyToMerge: workingStates.length > 0 && workingStates.every((workingState) => workingState.mergeChecks.ready),
    ...(updatedAt ? { latestUpdatedAt: updatedAt } : {})
  };
}

export function proposalPreviewRows(
  workingStates: readonly OntologyWorkingState[],
  previewStatusByWorkingState: ReadonlyMap<string, OntologyWorkingStatePreviewStatusResponse> = new Map()
): ProposalPreviewRow[] {
  const seen = new Set<string>();
  const rows: ProposalPreviewRow[] = [];
  for (const workingState of workingStates) {
    for (const resource of workingState.affectedResources) {
      if (resource.kind !== "object_type") continue;
      const identity = resourceIdentity(resource);
      if (seen.has(identity)) continue;
      seen.add(identity);
      const preview = previewStatusByWorkingState.get(workingState.workingStateId);
      const indexed = preview?.objectTypes.find((objectType) => objectType.objectTypeId === resource.id)?.indexed;
      const indexEvidence = preview?.status === "not_applicable"
        ? "not_applicable"
        : preview?.source === "global_branching" && indexed === true
          ? "ready"
          : preview?.source === "global_branching" && indexed === false
            ? "missing"
            : "unavailable";
      rows.push({
        resource,
        workingStateId: workingState.workingStateId,
        workingStateTitle: workingState.title,
        ...(workingState.branchId ? { branchId: workingState.branchId } : {}),
        validation: workingState.mergeChecks.validation,
        indexEvidence,
        ...(preview?.catalogRevision ? { catalogRevision: preview.catalogRevision } : {})
      });
    }
  }
  return rows;
}

export function proposalChangelogRows(groups: readonly ProposalHistoryGroup[]): ProposalChangelogRow[] {
  return groups
    .flatMap((group) => group.events.map((event) => ({ ...event, workingStateTitle: group.workingStateTitle })))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

export function humanizeProposalEventType(eventType: string): string {
  const leaf = eventType.split(".").filter(Boolean).at(-1) ?? eventType;
  return leaf
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^./, (letter) => letter.toUpperCase());
}

function resourceIdentity(resource: OntologyWorkingStateResourceRef): string {
  return [resource.kind, resource.id, resource.projectId, resource.resourceId, resource.resourceType]
    .map((value) => value ?? "")
    .join(":");
}

function sameResource(left: OntologyWorkingStateResourceRef, right: OntologyWorkingStateResourceRef): boolean {
  return resourceIdentity(left) === resourceIdentity(right);
}

function uniqueStrings(values: Array<string | undefined>): string[] {
  return [...new Set(values.map((value) => value?.trim()).filter((value): value is string => Boolean(value)))];
}
