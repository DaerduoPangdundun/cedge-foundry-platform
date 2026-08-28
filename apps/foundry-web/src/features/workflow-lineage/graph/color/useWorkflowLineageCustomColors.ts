import {
  useCallback,
  useMemo,
  useState,
  type Dispatch,
  type DragEvent,
  type MouseEvent,
  type SetStateAction
} from "react";
import type {
  WorkflowLineageCustomColorGroup,
  WorkflowLineageGraphColorMode,
  WorkflowLineageTextNode
} from "#shared/workflow-lineage";
import type { I18nApi } from "../../../../i18n";
import { workflowLineageLocalId } from "../../controllers/WorkflowLineageControllerUtils";

export const workflowLineageCustomColorPalette = [
  "#2d72d2",
  "#238551",
  "#d9822b",
  "#c23030",
  "#7b59bd",
  "#d64583",
  "#008f83",
  "#5c7080"
] as const;

export const WORKFLOW_LINEAGE_COLOR_GROUP_DRAG_TYPE = "application/x-workflow-lineage-color-group";

export type WorkflowLineageNodeColorContextMenu = {
  left: number;
  nodeIds: string[];
  top: number;
};

export function workflowLineageSanitizeCustomColorGroups(
  groups: readonly WorkflowLineageCustomColorGroup[],
  validNodeIds: ReadonlySet<string>
): WorkflowLineageCustomColorGroup[] {
  return groups.map((group) => {
    const nodeIds = group.nodeIds.filter((nodeId) => validNodeIds.has(nodeId));
    return nodeIds.length === group.nodeIds.length ? group : { ...group, nodeIds };
  });
}

export function useWorkflowLineageCustomColors({
  i18n,
  recordGraphChange,
  selectedNodeIds,
  setGraphColorMode,
  setNotice,
  setSelectedNodeId,
  setSelectedNodeIds,
  setTextNodes
}: {
  i18n: I18nApi;
  recordGraphChange: () => void;
  selectedNodeIds: string[];
  setGraphColorMode: Dispatch<SetStateAction<WorkflowLineageGraphColorMode>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setSelectedNodeId: Dispatch<SetStateAction<string>>;
  setSelectedNodeIds: Dispatch<SetStateAction<string[]>>;
  setTextNodes: Dispatch<SetStateAction<WorkflowLineageTextNode[]>>;
}) {
  const [customColorGroups, setCustomColorGroups] = useState<WorkflowLineageCustomColorGroup[]>([]);
  const [nodeColorContextMenu, setNodeColorContextMenu] = useState<WorkflowLineageNodeColorContextMenu | null>(null);
  const customColorGroupByNodeId = useMemo(() => {
    const result = new Map<string, WorkflowLineageCustomColorGroup>();
    customColorGroups.forEach((group) => group.nodeIds.forEach((nodeId) => result.set(nodeId, group)));
    return result;
  }, [customColorGroups]);

  const assignNodesToGroup = useCallback((nodeIds: readonly string[], groupId: string) => {
    if (!nodeIds.length) return;
    const targetGroup = customColorGroups.find((group) => group.id === groupId);
    if (!targetGroup) return;
    recordGraphChange();
    const assigned = new Set(nodeIds);
    setCustomColorGroups((current) => current.map((group) => ({
      ...group,
      nodeIds: group.id === groupId
        ? Array.from(new Set([...group.nodeIds, ...nodeIds]))
        : group.nodeIds.filter((nodeId) => !assigned.has(nodeId))
    })));
    setTextNodes((current) => current.map((node) => assigned.has(node.id)
      ? { ...node, color: targetGroup.color }
      : node));
    setGraphColorMode("custom");
    setNodeColorContextMenu(null);
    setNotice(i18n.t("workflowLineage.customColor.assigned"));
  }, [customColorGroups, i18n, recordGraphChange, setGraphColorMode, setNotice, setTextNodes]);

  const createColorGroup = useCallback((nodeIds: readonly string[], color: string) => {
    recordGraphChange();
    const assigned = new Set(nodeIds);
    setCustomColorGroups((current) => {
      const nextIndex = current.length + 1;
      return [
        ...current.map((group) => ({
          ...group,
          nodeIds: group.nodeIds.filter((nodeId) => !assigned.has(nodeId))
        })),
        {
          id: workflowLineageLocalId("color-group"),
          name: i18n.t("workflowLineage.customColor.defaultName", { index: i18n.number(nextIndex) }),
          color,
          nodeIds: [...nodeIds]
        }
      ];
    });
    setTextNodes((current) => current.map((node) => assigned.has(node.id)
      ? { ...node, color }
      : node));
    setGraphColorMode("custom");
    setNodeColorContextMenu(null);
    setNotice(i18n.t("workflowLineage.customColor.created"));
  }, [i18n, recordGraphChange, setGraphColorMode, setNotice, setTextNodes]);

  const clearNodeColors = useCallback((nodeIds: readonly string[]) => {
    if (!nodeIds.length) return;
    recordGraphChange();
    const cleared = new Set(nodeIds);
    setCustomColorGroups((current) => current.map((group) => ({
      ...group,
      nodeIds: group.nodeIds.filter((nodeId) => !cleared.has(nodeId))
    })));
    setTextNodes((current) => current.map((node) => cleared.has(node.id)
      ? { ...node, color: "#ffffff" }
      : node));
    setNodeColorContextMenu(null);
    setNotice(i18n.t("workflowLineage.customColor.cleared"));
  }, [i18n, recordGraphChange, setNotice, setTextNodes]);

  const openNodeColorContextMenu = useCallback((
    event: MouseEvent<HTMLElement>,
    nodeId: string
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const nodeIds = selectedNodeIds.includes(nodeId) ? selectedNodeIds : [nodeId];
    if (!selectedNodeIds.includes(nodeId)) {
      setSelectedNodeIds([nodeId]);
      setSelectedNodeId(nodeId);
    }
    setNodeColorContextMenu({
      left: event.clientX,
      nodeIds,
      top: event.clientY
    });
  }, [selectedNodeIds, setSelectedNodeId, setSelectedNodeIds]);

  const handleColorGroupDragStart = useCallback((
    event: DragEvent<HTMLElement>,
    groupId: string
  ) => {
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData(WORKFLOW_LINEAGE_COLOR_GROUP_DRAG_TYPE, groupId);
  }, []);

  const handleNodeColorDrop = useCallback((event: DragEvent<HTMLElement>, nodeId: string) => {
    const groupId = event.dataTransfer.getData(WORKFLOW_LINEAGE_COLOR_GROUP_DRAG_TYPE);
    if (!groupId || !customColorGroups.some((group) => group.id === groupId)) return;
    event.preventDefault();
    event.stopPropagation();
    assignNodesToGroup([nodeId], groupId);
  }, [assignNodesToGroup, customColorGroups]);

  return {
    assignNodesToGroup,
    clearNodeColors,
    createColorGroup,
    customColorGroupByNodeId,
    customColorGroups,
    handleColorGroupDragStart,
    handleNodeColorDrop,
    nodeColorContextMenu,
    openNodeColorContextMenu,
    setCustomColorGroups,
    setNodeColorContextMenu
  };
}
