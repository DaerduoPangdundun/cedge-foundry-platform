import { pipelineOutputSyncIds } from "../graph/pipelineGraphUtils";
import type { PipelineDeploymentScope } from "#shared/pipeline";
import type { PipelineNode } from "../core/pipelineTypes";

const OUTPUT_SELECTION_PREFIX = "__pipeline_output_selection__:";

export function pipelineDeployOutputSelectionIds(node: PipelineNode | null): string[] {
  if (!node || node.kind !== "output") return [];
  const syncIds = pipelineOutputSyncIds(node);
  return syncIds.length ? syncIds : [`${OUTPUT_SELECTION_PREFIX}${node.id}`];
}

function isOutputSelectionId(value: string): boolean {
  return value.startsWith(OUTPUT_SELECTION_PREFIX);
}

export type PipelineDeployOutputSelection = {
  allOutputsSelected: boolean;
  selectedOutputIds: string[];
  selectedOutputCount: number;
  singleJobsSelected: boolean;
};

export function pipelineDeployOutputSelection(
  outputNodes: PipelineNode[],
  selectedSyncIds: string[]
): PipelineDeployOutputSelection {
  if (!selectedSyncIds.length) {
    return {
      allOutputsSelected: outputNodes.length > 0,
      selectedOutputIds: outputNodes.map((node) => node.id),
      selectedOutputCount: outputNodes.length,
      singleJobsSelected: false
    };
  }

  const selectedSyncSet = new Set(selectedSyncIds);
  const selectedOutputIds = outputNodes
    .filter((node) => {
      const outputSyncIds = pipelineDeployOutputSelectionIds(node);
      return outputSyncIds.length > 0 && outputSyncIds.every((syncId) => selectedSyncSet.has(syncId));
    })
    .map((node) => node.id);

  return {
    allOutputsSelected: selectedOutputIds.length === outputNodes.length && outputNodes.length > 0,
    selectedOutputIds,
    selectedOutputCount: selectedOutputIds.length,
    singleJobsSelected: selectedOutputIds.length > 0
  };
}

function uniqueIds(ids: string[]): string[] {
  return ids.filter((id, index) => ids.indexOf(id) === index);
}

export function pipelineDeploymentScopeFromSelection(
  outputNodes: PipelineNode[],
  selectedSyncIds: string[],
  joinIds: string[] = [],
  unionIds: string[] = []
): PipelineDeploymentScope {
  const selection = pipelineDeployOutputSelection(outputNodes, selectedSyncIds);
  const selectedOutputIdSet = new Set(selection.selectedOutputIds);
  const syncIds = selection.singleJobsSelected
    ? uniqueIds(selectedSyncIds.filter((id) => !isOutputSelectionId(id)))
    : uniqueIds(outputNodes.flatMap((node) => pipelineOutputSyncIds(node)));
  const uniqueJoinIds = uniqueIds(joinIds);
  const uniqueUnionIds = uniqueIds(unionIds);

  return {
    mode: selection.singleJobsSelected ? "selectedOutputs" : "allOutputs",
    joinCount: uniqueJoinIds.length,
    joinIds: uniqueJoinIds,
    ...(uniqueUnionIds.length
      ? { unionCount: uniqueUnionIds.length, unionIds: uniqueUnionIds }
      : {}),
    outputCount: selection.selectedOutputCount,
    outputIds: outputNodes
      .filter((node) => selectedOutputIdSet.has(node.id))
      .map((node) => node.id),
    syncCount: syncIds.length,
    syncIds
  };
}
