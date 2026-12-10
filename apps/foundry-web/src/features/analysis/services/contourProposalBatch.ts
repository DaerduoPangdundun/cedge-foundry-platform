import type { WriteProposalRequest, WriteProposalResponse, WriteProposalStatus } from "#shared/actions";
import { submitObjectExplorerProposal } from "../../object-explorer/public/objectExplorerPublic";

export type ContourProposalBatchItem = {
  objectId: string;
  request: WriteProposalRequest;
};
export type ContourProposalBatchResult = {
  objectId: string;
  proposalId?: string;
  status?: WriteProposalStatus;
  error?: string;
};

export type ContourProposalBatchCheckpoint = {
  version: 1;
  projectId: string;
  items: ContourProposalBatchItem[];
};

/** Freeze previewed requests and retry with the same per-row native idempotency key. */
export function prepareContourProposalBatch(projectId: string, items: readonly ContourProposalBatchItem[]) {
  if (!projectId.trim() || !items.length) throw new Error("A project and at least one proposal are required.");
  const identities = new Set<string>();
  const keys = new Set<string>();
  const snapshot = structuredClone(items);
  for (const item of snapshot) {
    const request = item.request;
    if (!item.objectId.trim() || identities.has(item.objectId) || request.projectId !== projectId
      || !request.actionTypeId || !request.savedObjectSetId || request.persist !== true
      || !request.idempotencyKey || !/^[A-Za-z0-9_-]{16,160}$/.test(request.idempotencyKey)
      || keys.has(request.idempotencyKey) || request.inlineEditBatch || request.functionBatch) {
      throw new Error("Every batch row requires a unique object, saved target and native idempotency key in the same project.");
    }
    identities.add(item.objectId); keys.add(request.idempotencyKey);
  }
  // Keep requests private: UI edits after preview must not change a retry payload.
  const completed = new Map<string, ContourProposalBatchResult>();
  let running = false;
  return {
    size: snapshot.length,
    checkpoint(): ContourProposalBatchCheckpoint {
      return { version: 1, projectId, items: structuredClone([...snapshot]) };
    },
    async submit(options: {
      signal?: AbortSignal;
      onProgress?: (result: ContourProposalBatchResult) => void;
      submit?: (projectId: string, request: WriteProposalRequest) => Promise<WriteProposalResponse>;
    } = {}): Promise<ContourProposalBatchResult[]> {
      if (running) throw new Error("This proposal batch is already being submitted.");
      running = true;
      const results: ContourProposalBatchResult[] = [];
      try {
        for (const item of snapshot) {
          if (options.signal?.aborted) break;
          let result = completed.get(item.objectId);
          if (!result) {
            try {
              const response = await (options.submit ?? submitObjectExplorerProposal)(projectId, structuredClone(item.request));
              if (!response.proposal.proposalId || response.proposal.projectId !== projectId
                || response.proposal.actionTypeId !== item.request.actionTypeId
                || response.proposal.target !== item.request.target) {
                throw new Error("The returned proposal does not match the previewed row.");
              }
              result = { objectId: item.objectId, proposalId: response.proposal.proposalId,
                ...(response.proposal.status ? { status: response.proposal.status } : {}) };
              completed.set(item.objectId, result);
            } catch (error) {
              result = { objectId: item.objectId, error: error instanceof Error ? error.message : String(error) };
            }
          }
          results.push({ ...result });
          options.onProgress?.({ ...result });
        }
        return results;
      } finally { running = false; }
    }
  };
}
