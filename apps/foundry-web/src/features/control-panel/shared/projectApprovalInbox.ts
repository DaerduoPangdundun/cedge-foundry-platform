import { apiGet, apiPost } from "../../../shared/api";
import type { ControlPanelApprovalRecord } from "../../../shared/types";
import type {
  OntologyWorkingState,
  OntologyWorkingStateResourceReviewBatchRequest,
  OntologyWorkingStateResponse,
  OntologyWorkingStatesResponse,
} from "#shared/ontology";
import type {
  WriteProposalRecord,
  WriteProposalListResponse,
} from "#shared/actions";
import type { FoundryConfigDraftResponse } from "#shared/foundry-config";
import { withProjectIdQuery, withProjectResourceQuery } from "../../../shared/project-query";
import { loadCompleteControlPanelApprovalDirectory } from "./approvals";
import {
  buildActionTrainingLabelDecisionUrl,
  isActionTrainingLabelApproval,
} from "../panels/ApprovalsPanelModel";

export type ProjectApprovalItem =
  | {
      source: "ontology";
      id: string;
      title: string;
      createdAt: string;
      pending: boolean;
      status: string;
      record: OntologyWorkingState;
    }
  | {
      source: "platform";
      id: string;
      title: string;
      createdAt: string;
      pending: boolean;
      status: string;
      record: ControlPanelApprovalRecord;
    }
  | {
      source: "action";
      id: string;
      title: string;
      createdAt: string;
      pending: boolean;
      status: string;
      record: WriteProposalRecord;
    };

function scoped(path: string, projectId: string) {
  return `${path}${path.includes("?") ? "&" : "?"}projectId=${encodeURIComponent(projectId)}`;
}

export async function publishProjectModel(
  item: ProjectApprovalItem,
  projectId: string,
) {
  if (
    item.source !== "ontology" ||
    item.record.projectId !== projectId ||
    !item.record.canPublish
  )
    throw new Error("This model is not ready for publication");
  const model = item.record;
  return apiPost<FoundryConfigDraftResponse>(
    withProjectResourceQuery(
      `/api/foundry-config/drafts/${encodeURIComponent(item.id)}/publish`,
      projectId,
      model.resourceId,
      model.resourceType,
      model.branchId,
    ),
    {
      notes: ["Publish approved model from the project approval inbox"],
      expectedStatus: model.phase,
      expectedUpdatedAt: model.updatedAt,
      expectedRevision: model.revision,
    },
  );
}

export async function loadProjectApprovalInbox(
  projectId: string,
  signal: AbortSignal,
) {
  const results = await Promise.allSettled([
    loadCompleteControlPanelApprovalDirectory({ projectId }, undefined, signal),
    apiGet<OntologyWorkingStatesResponse>(
      scoped("/api/ontology/working-states?limit=500", projectId),
      { signal },
    ),
    loadProposals(projectId, signal),
  ]);
  const items: ProjectApprovalItem[] = [];
  const errors: string[] = [];
  const [platform, ontology, actions] = results;
  if (platform.status === "fulfilled")
    for (const record of platform.value.items) {
      if (record.payload?.projectId !== projectId) continue;
      items.push({
        source: "platform",
        id: record.approvalId,
        title: record.title,
        createdAt: record.createdAt,
        status: record.status,
        pending: record.status === "pending",
        record,
      });
    }
  if (ontology.status === "fulfilled")
    for (const record of ontology.value.workingStates) {
      if (
        record.projectId !== projectId ||
        record.phase === "draft" ||
        record.phase === "validated"
      )
        continue;
      const reviewRequired = record.policyIssues.some(
        (issue) => issue.code === "resource_approval_required",
      );
      const reviewRejected = record.policyIssues.some(
        (issue) => issue.code === "resource_review_rejected",
      );
      items.push({
        source: "ontology",
        id: record.workingStateId,
        title: record.title,
        createdAt: record.createdAt,
        status:
          record.phase === "in_review"
            ? reviewRejected
              ? "rejected"
              : reviewRequired
                ? "in_review"
                : "approved"
            : record.phase,
        pending:
          record.phase === "in_review" && reviewRequired && !reviewRejected,
        record,
      });
    }
  if (actions.status === "fulfilled")
    for (const record of actions.value) {
      if (record.projectId !== projectId) continue;
      items.push({
        source: "action",
        id: record.proposalId,
        title: record.title,
        createdAt: record.createdAt,
        status: record.status,
        pending: record.status === "draft",
        record,
      });
    }
  results.forEach((result, index) => {
    if (result.status === "rejected")
      errors.push(
        `${["platform", "ontology", "action"][index]}: ${result.reason instanceof Error ? result.reason.message : "Unavailable"}`,
      );
  });
  // The ontology API currently exposes a bounded list without a cursor.
  if (
    ontology.status === "fulfilled" &&
    ontology.value.workingStates.length >= 500
  )
    errors.push(
      "Ontology inbox reached its 500 item limit; older records may be omitted.",
    );
  return {
    items: items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    errors,
  };
}

async function loadProposals(projectId: string, signal: AbortSignal) {
  const proposals: WriteProposalRecord[] = [];
  let before: { createdAt: string; proposalId: string } | undefined;
  for (let page = 0; page < 200; page++) {
    const query = encodeURIComponent(JSON.stringify(before ? { before } : {}));
    const result = await apiGet<WriteProposalListResponse>(
      scoped(`/api/proposals?limit=100&query=${query}`, projectId),
      { signal },
    );
    proposals.push(...result.proposals);
    if (result.proposals.length < 100) return proposals;
    const last = result.proposals.at(-1)!;
    if (before?.proposalId === last.proposalId)
      throw new Error("Proposal pagination did not advance");
    before = { createdAt: last.createdAt, proposalId: last.proposalId };
  }
  throw new Error("Proposal inbox exceeded its retrieval limit");
}

export async function decideProjectApproval(
  item: ProjectApprovalItem,
  projectId: string,
  decision: "approved" | "rejected",
  reason: string,
  adminSelfApproval: boolean,
) {
  if (!reason.trim() && adminSelfApproval && decision === "approved") reason = "Platform administrator self approval";
  if (!reason.trim()) throw new Error("A review reason is required");
  if (item.source === "ontology") {
    const model = item.record;
    const current = (
      await apiGet<OntologyWorkingStateResponse>(
        withProjectIdQuery(
          `/api/ontology/working-states/${encodeURIComponent(item.id)}`,
          projectId,
          model.branchId,
        ),
      )
    ).workingState;
    if (current.projectId !== projectId || current.phase !== "in_review"
      || current.branchId !== model.branchId || current.revision !== model.revision
      || current.updatedAt !== model.updatedAt)
      throw new Error("Review state changed; refresh the inbox");
    await apiPost<OntologyWorkingStateResponse>(
      withProjectIdQuery(
        `/api/ontology/working-states/${encodeURIComponent(item.id)}/resource-reviews`,
        projectId,
        model.branchId,
      ),
      {
        resources: current.protectionPolicies.map(({ resource }) => resource),
        decision,
        comment: reason.trim(),
        expectedRevision: current.revision,
        ...(adminSelfApproval ? { administrativeOverrideReason: reason.trim() } : {}),
      } satisfies OntologyWorkingStateResourceReviewBatchRequest,
    );
    return;
  }
  const routeDecision = decision === "approved" ? "approve" : "reject";
  if (item.source === "platform") {
    const trainingLabel = isActionTrainingLabelApproval(item.record);
    const path = trainingLabel
      ? buildActionTrainingLabelDecisionUrl(item.record, routeDecision)
      : scoped(
          `/api/control-panel/approvals/${encodeURIComponent(item.id)}/${routeDecision}`,
          projectId,
        );
    if (!path) throw new Error("Approval resource scope is missing");
    await apiPost(path, {
      expectedStatus: item.record.status,
      expectedUpdatedAt: item.record.updatedAt,
      notes: [reason.trim()],
      ...(adminSelfApproval && decision === "approved" && !trainingLabel
        ? { allowSelfApproval: true, selfApprovalReason: reason.trim() }
        : {}),
    });
  } else {
    await apiPost(
      scoped(
        `/api/proposals/${encodeURIComponent(item.id)}/${routeDecision}`,
        projectId,
      ),
      {
        attestation: "decide_as_current_principal",
        ...(decision === "approved"
          ? { comment: reason.trim() }
          : { reason: reason.trim() }),
      },
    );
  }
}
