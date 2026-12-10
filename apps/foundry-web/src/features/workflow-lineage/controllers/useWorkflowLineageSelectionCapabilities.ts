import { useMemo } from "react";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import { objectTypeDeleteBinding, projectBindingFromUnknown } from "../../../shared/project-binding-model";
import {
  workflowLineageActionCriteriaCandidate,
  workflowLineageActionTypeId,
  workflowLineageFunctionUpgradeCandidate,
  workflowLineageModelReplacementCandidate,
  workflowLineageOntologyObjectTypeId,
  workflowLineageWorkshopFunctionUpgradeCandidate,
  workflowLineageWorkshopPublishCandidate
} from "../bulk-actions/WorkflowLineageBulkOperations";

export function useWorkflowLineageSelectionCapabilities({
  currentProjectId,
  selectedNodes
}: {
  currentProjectId: string | null;
  selectedNodes: readonly WorkflowLineageNode[];
}) {
  const selectedOntologyObjectTypeIds = useMemo(
    () => selectedNodes.flatMap((node) => {
      const objectTypeId = workflowLineageOntologyObjectTypeId(node);
      return objectTypeId ? [objectTypeId] : [];
    }),
    [selectedNodes]
  );
  const selectedOntologyActionTypeIds = useMemo(
    () => selectedNodes.flatMap((node) => {
      const actionTypeId = workflowLineageActionTypeId(node);
      return actionTypeId ? [actionTypeId] : [];
    }),
    [selectedNodes]
  );
  const selectedOntologyObjectTypeBindings = useMemo(
    () => selectedNodes.flatMap((node) => {
      const id = workflowLineageOntologyObjectTypeId(node);
      const binding = id ? objectTypeDeleteBinding(id, node.payload, currentProjectId) : undefined;
      return binding ? [binding] : [];
    }),
    [currentProjectId, selectedNodes]
  );
  const selectedWorkshopPublishCandidates = useMemo(
    () => selectedNodes.flatMap((node) => {
      const candidate = workflowLineageWorkshopPublishCandidate(node);
      return candidate ? [candidate] : [];
    }),
    [selectedNodes]
  );
  const selectedActionCriteriaCandidates = useMemo(
    () => selectedNodes.flatMap((node) => {
      const candidate = workflowLineageActionCriteriaCandidate(node);
      return candidate ? [candidate] : [];
    }),
    [selectedNodes]
  );
  const selectedFunctionUpgradeCandidates = useMemo(
    () => selectedNodes.flatMap((node) => {
      const candidate = workflowLineageFunctionUpgradeCandidate(node);
      return candidate ? [candidate] : [];
    }),
    [selectedNodes]
  );
  const selectedWorkshopFunctionUpgradeCandidates = useMemo(
    () => selectedNodes.flatMap((node) => {
      const candidate = workflowLineageWorkshopFunctionUpgradeCandidate(node);
      return candidate ? [candidate] : [];
    }),
    [selectedNodes]
  );
  const selectedModelReplacementCandidates = useMemo(
    () => selectedNodes.flatMap((node) => {
      const candidate = workflowLineageModelReplacementCandidate(node);
      return candidate ? [candidate] : [];
    }),
    [selectedNodes]
  );

  return {
    selectedOntologyObjectTypeIds,
    selectedOntologyActionTypeIds,
    selectedOntologyObjectTypeBindings,
    selectedNodesSupportBulkDelete: Boolean(currentProjectId) && selectedNodes.length > 1
      && selectedOntologyObjectTypeIds.length + selectedOntologyActionTypeIds.length === selectedNodes.length
      && selectedNodes.every((node) =>
        (projectBindingFromUnknown(node.payload)?.projectId ?? node.artifact?.projectId ?? currentProjectId) === currentProjectId
      ),
    selectedWorkshopPublishCandidates,
    selectedNodesSupportBulkPublish: selectedNodes.length > 1
      && selectedWorkshopPublishCandidates.length === selectedNodes.length,
    selectedActionCriteriaCandidates,
    selectedNodesSupportBulkActionCriteria: selectedNodes.length > 1
      && selectedActionCriteriaCandidates.length === selectedNodes.length
      && selectedActionCriteriaCandidates.every((candidate) => candidate.projectId === currentProjectId),
    selectedFunctionUpgradeCandidates,
    selectedNodesSupportBulkFunctionUpgrade: selectedNodes.length > 1
      && selectedFunctionUpgradeCandidates.length === selectedNodes.length
      && selectedFunctionUpgradeCandidates.every((candidate) => candidate.projectId === currentProjectId),
    selectedWorkshopFunctionUpgradeCandidates,
    selectedNodesSupportBulkWorkshopFunctionUpgrade: selectedNodes.length > 1
      && selectedWorkshopFunctionUpgradeCandidates.length === selectedNodes.length
      && selectedWorkshopFunctionUpgradeCandidates.every((candidate) => candidate.projectId === currentProjectId)
      && selectedWorkshopFunctionUpgradeCandidates.some((candidate) => candidate.upgrades.length > 0),
    selectedModelReplacementCandidates,
    selectedNodesSupportBulkModelReplacement: selectedNodes.length > 1
      && selectedModelReplacementCandidates.length === selectedNodes.length
      && selectedModelReplacementCandidates.every((candidate) => candidate.projectId === currentProjectId)
      && selectedModelReplacementCandidates.some((candidate) => candidate.modelIds.length > 0)
  };
}
