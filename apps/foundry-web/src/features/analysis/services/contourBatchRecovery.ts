import type { PlatformAuthSessionResponse } from "#shared/identity";
import { apiGet } from "../../../shared/api";
import { loadAllProjectResources } from "../../../shared/projectResourcePagination";
import { CONTOUR_BATCH_RESOURCE_TYPE, loadContourBatchCheckpoint } from "./contourBatchPersistence";
import { prepareContourProposalBatch, type ContourProposalBatchResult } from "./contourProposalBatch";

async function currentUser() {
  const session = await apiGet<PlatformAuthSessionResponse>("/api/auth/session");
  if (!session.authenticated || !session.user?.userId) throw new Error("Sign in to recover your own batch.");
  return session.user.userId;
}

export async function listContourRecoverableBatches(projectId: string) {
  const userId = await currentUser();
  const resources = await loadAllProjectResources({ projectId, context: "Analysis batch recovery", filters: { resourceType: CONTOUR_BATCH_RESOURCE_TYPE } });
  return resources.filter(resource => resource.projectId === projectId && resource.resourceType === CONTOUR_BATCH_RESOURCE_TYPE && resource.createdBy === userId);
}

export async function inspectContourRecoverableBatch(projectId: string, resourceId: string) {
  const userId = await currentUser();
  const stored = await loadContourBatchCheckpoint(projectId, resourceId);
  if (stored.resource.createdBy !== userId) throw new Error("Only the original batch creator can resume this batch from the analysis workspace.");
  return stored;
}

export async function resumeContourBatch(projectId: string, resourceId: string, onProgress: (row: ContourProposalBatchResult) => void) {
  // Re-read both the current identity and the authoritative checkpoint at the moment of submission.
  const stored = await inspectContourRecoverableBatch(projectId, resourceId);
  return prepareContourProposalBatch(projectId, stored.checkpoint.items).submit({ onProgress });
}
