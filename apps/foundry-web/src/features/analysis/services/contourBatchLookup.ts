import { actionProposalIdempotencyIdentityText, type WriteProposalDetailResponse } from "#shared/actions";
import type { PlatformAuthSessionResponse } from "#shared/identity";
import { apiGet } from "../../../shared/api";
import type { ContourProposalBatchCheckpoint, ContourProposalBatchResult } from "./contourProposalBatch";

export async function lookupContourBatchProposals(checkpoint: ContourProposalBatchCheckpoint, createdBy: string) {
  const session = await apiGet<PlatformAuthSessionResponse>("/api/auth/session");
  const actor = session.principal?.id ?? session.user?.userId;
  const organizationId = session.session?.organizationId;
  const spaceId = session.session?.spaceId;
  if (!session.authenticated || actor !== createdBy || !organizationId || !spaceId) throw new Error("The original batch actor and active tenant are required for lookup.");
  const results: ContourProposalBatchResult[] = [];
  for (const item of checkpoint.items) {
    try {
      const identity = actionProposalIdempotencyIdentityText({ organizationId, spaceId, actor,
        projectId: checkpoint.projectId, actionTypeId: item.request.actionTypeId ?? item.request.operation, key: item.request.idempotencyKey! });
      const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity));
      const proposalId = `proposal-request-${Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("")}`;
      const { proposal } = await apiGet<WriteProposalDetailResponse>(`/api/proposals/${proposalId}?projectId=${encodeURIComponent(checkpoint.projectId)}`);
      if (proposal.proposalId !== proposalId || proposal.projectId !== checkpoint.projectId || proposal.requestedBy !== actor
        || proposal.actionTypeId !== item.request.actionTypeId || proposal.target !== item.request.target) throw new Error("The proposal does not match the stored batch request.");
      results.push({ objectId: item.objectId, proposalId, status: proposal.status });
    } catch (error) {
      if (error && typeof error === "object" && "status" in error && error.status === 404) results.push({ objectId: item.objectId });
      else results.push({ objectId: item.objectId, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return results;
}
