import type { WriteProposalDetailResponse } from "#shared/actions";
import { apiGet } from "../../../shared/api";
import type { ContourProposalBatchItem, ContourProposalBatchResult } from "./contourProposalBatch";

/** Refresh known proposals without creating, approving or executing any request. */
export async function refreshContourBatchStatus(projectId: string, items: readonly ContourProposalBatchItem[], results: readonly ContourProposalBatchResult[]) {
  const refreshed: ContourProposalBatchResult[] = [];
  for (const result of results) {
    if (!result.proposalId) { refreshed.push({ ...result }); continue; }
    try {
      const item = items.find(item => item.objectId === result.objectId);
      if (!item || item.request.projectId !== projectId) throw new Error("The proposal is not in this batch.");
      const response = await apiGet<WriteProposalDetailResponse>(`/api/proposals/${encodeURIComponent(result.proposalId)}?projectId=${encodeURIComponent(projectId)}`);
      const proposal = response.proposal;
      if (proposal.proposalId !== result.proposalId || proposal.projectId !== projectId
        || proposal.target !== item.request.target || proposal.actionTypeId !== item.request.actionTypeId) throw new Error("The returned proposal does not match this batch row.");
      refreshed.push({ objectId: result.objectId, proposalId: proposal.proposalId, status: proposal.status });
    } catch (error) {
      refreshed.push({ objectId: result.objectId, proposalId: result.proposalId, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return refreshed;
}
