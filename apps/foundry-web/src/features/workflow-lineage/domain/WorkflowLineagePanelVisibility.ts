import type { WorkflowLineageNode } from "#shared/workflow-lineage";

export type WorkflowLineagePanelVisibility = {
  detailsPanelOpen: boolean;
  workshopPanelOpen: boolean;
};

export function workflowLineagePanelVisibility({
  leftCollapsed,
  presentationMode,
  previewCollapsed,
  selectedNodeKind,
  workshopPreviewAvailable = false
}: {
  leftCollapsed: boolean;
  presentationMode: boolean;
  previewCollapsed: boolean;
  selectedNodeKind?: WorkflowLineageNode["kind"];
  workshopPreviewAvailable?: boolean;
}): WorkflowLineagePanelVisibility {
  const workshopSelection = selectedNodeKind === "workshop";
  const workshopPanelOpen = !presentationMode
    && !previewCollapsed
    && (workshopSelection || workshopPreviewAvailable);
  return {
    detailsPanelOpen: !presentationMode && Boolean(selectedNodeKind) && !leftCollapsed && !(workshopSelection && workshopPanelOpen),
    workshopPanelOpen
  };
}
