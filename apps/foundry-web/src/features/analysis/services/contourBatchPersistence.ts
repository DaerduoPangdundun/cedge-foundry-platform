import { apiGet, apiPost } from "../../../shared/api";
import type { PlatformProjectResourceResponse } from "../../../shared/types";
import { prepareContourProposalBatch, type ContourProposalBatchCheckpoint, type ContourProposalBatchItem } from "./contourProposalBatch";

export const CONTOUR_BATCH_RESOURCE_TYPE = "action-proposal-batch";

function canonical(value: unknown): string {
  const normalize = (item: unknown): unknown => Array.isArray(item) ? item.map(normalize)
    : item && typeof item === "object" ? Object.fromEntries(Object.entries(item).filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => [k, normalize(v)])) : item;
  return JSON.stringify(normalize(value));
}

async function checkpointResourceId(checkpoint: ContourProposalBatchCheckpoint) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(checkpoint)));
  return `action-batch-${Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("")}`;
}

export function parseContourBatchCheckpoint(value: unknown, projectId: string): ContourProposalBatchCheckpoint {
  if (!value || typeof value !== "object") throw new Error("Batch checkpoint is missing.");
  const checkpoint = value as Partial<ContourProposalBatchCheckpoint>;
  if (checkpoint.version !== 1 || checkpoint.projectId !== projectId || !Array.isArray(checkpoint.items)
    || checkpoint.items.some(item => !item || typeof item.objectId !== "string" || !item.request || typeof item.request !== "object")) {
    throw new Error("Batch checkpoint does not belong to this project or has an unsupported format.");
  }
  return prepareContourProposalBatch(projectId, checkpoint.items as ContourProposalBatchItem[]).checkpoint();
}

/** This write must finish before any proposal in the batch can be sent. */
export async function saveContourBatchCheckpoint(checkpoint: ContourProposalBatchCheckpoint, name: string) {
  const validated = parseContourBatchCheckpoint(checkpoint, checkpoint.projectId);
  const resourceId = await checkpointResourceId(validated);
  let response: PlatformProjectResourceResponse;
  try {
    response = await apiPost<PlatformProjectResourceResponse>(
      `/api/projects/${encodeURIComponent(checkpoint.projectId)}/resources`, {
      resourceId, name, kind: "file", resourceType: CONTOUR_BATCH_RESOURCE_TYPE, icon: "properties", status: "active",
      metadata: { batchCheckpoint: validated }
    });
  } catch (error) {
    // A lost create response or a concurrent retry may already have stored it.
    try {
      const existing = await loadContourBatchCheckpoint(checkpoint.projectId, resourceId);
      if (canonical(existing.checkpoint) !== canonical(validated)) throw error;
      return existing.resource;
    } catch { throw error; }
  }
  if (response.resource.resourceId !== resourceId || response.resource.projectId !== checkpoint.projectId || response.resource.resourceType !== CONTOUR_BATCH_RESOURCE_TYPE
    || canonical(parseContourBatchCheckpoint(response.resource.metadata?.batchCheckpoint, checkpoint.projectId)) !== canonical(validated)) {
    throw new Error("The native batch resource did not preserve the complete checkpoint.");
  }
  return response.resource;
}

export async function loadContourBatchCheckpoint(projectId: string, resourceId: string) {
  const response = await apiGet<PlatformProjectResourceResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}`
  );
  if (response.resource.projectId !== projectId || response.resource.resourceId !== resourceId
    || response.resource.resourceType !== CONTOUR_BATCH_RESOURCE_TYPE) throw new Error("The resource is not a batch in this project.");
  const checkpoint = parseContourBatchCheckpoint(response.resource.metadata?.batchCheckpoint, projectId);
  if (await checkpointResourceId(checkpoint) !== resourceId) throw new Error("The original batch checkpoint has been modified.");
  return { resource: response.resource, checkpoint };
}
