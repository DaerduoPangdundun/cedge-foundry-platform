import type { ActionType } from "../../../shared/types";
import { loadObjectExplorerRecord, saveObjectExplorerActionTarget } from "../../object-explorer/public/objectExplorerPublic";
import { prepareContourProposalBatch, type ContourProposalBatchItem } from "./contourProposalBatch";

export function contourBatchActions(actions: ActionType[], projectId: string, objectTypeId: string) {
  return actions.filter(action => action.projectId === projectId
    && action.executor?.name === "project_dataset_object_update" && action.executor.supported
    && action.effects.length === 1 && action.effects[0].kind === "update"
    && action.effects[0].target === objectTypeId && !!action.effects[0].objectParameterId);
}

/** Read-only preview; proposal creation is deliberately excluded. */
export async function loadContourBatchPreview(projectId: string, objectTypeId: string, objectIds: readonly string[], signal?: AbortSignal) {
  const records = [];
  for (const objectId of [...new Set(objectIds)]) {
    signal?.throwIfAborted();
    const { record } = await loadObjectExplorerRecord(objectTypeId, objectId, projectId, signal);
    if (record.objectTypeId !== objectTypeId || record.objectId !== objectId) throw new Error("Object preview identity does not match the selection.");
    records.push(record);
  }
  return records;
}

/** Called only after the operator confirms submission of the displayed preview. */
export async function createContourPreviewedBatch(input: {
  projectId: string; objectTypeId: string; action: ActionType;
  records: Awaited<ReturnType<typeof loadContourBatchPreview>>;
  parameters: Record<string, unknown>;
  signal?: AbortSignal;
}) {
  const { projectId, objectTypeId, action } = input;
  if (!contourBatchActions([action], projectId, objectTypeId).length || !input.records.length) {
    throw new Error("The selected Action does not support these objects.");
  }
  const parameterId = action.effects[0].objectParameterId!;
  const items: ContourProposalBatchItem[] = [];
  for (const record of input.records) {
    input.signal?.throwIfAborted();
    if (record.objectTypeId !== objectTypeId || typeof record.properties.updatedAt !== "string"
      || !Number.isFinite(Date.parse(record.properties.updatedAt))) throw new Error("The previewed object revision is missing.");
    const savedObjectSetId = await saveObjectExplorerActionTarget(projectId, record, {
      resourceId: action.resourceId, resourceType: action.resourceType
    });
    items.push({ objectId: record.objectId, request: {
      projectId, actionTypeId: action.id, resourceId: action.resourceId, resourceType: action.resourceType,
      target: `${objectTypeId}/${record.objectId}`, savedObjectSetId, persist: true,
      idempotencyKey: `analysis_${crypto.randomUUID()}`,
      question: `${action.title || action.id}: ${record.displayName || record.objectId}`,
      rationale: action.description || action.title || action.id,
      parameters: { ...input.parameters, [parameterId]: { objectTypeId, objectId: record.objectId }, expectedUpdatedAt: record.properties.updatedAt }
    } });
  }
  return prepareContourProposalBatch(projectId, items);
}
