import { pipelineHiddenFolderNodeIds } from "./pipelineNodeFolderModel";
import type {
  PipelineEdge,
  PipelineNode,
  PipelineNodeFolder,
  PipelineNodeViewColor,
  PipelineNodeViewState
} from "../core/pipelineTypes";

const COLOR_GROUP_NODE_PREFIX = "color-group:";

export type PipelineCollapsedColorGroup = {
  color: PipelineNodeViewColor;
  node: PipelineNode;
  memberNodes: PipelineNode[];
};

export type PipelineCanvasVisibleEdge = PipelineEdge & {
  hiddenBridge?: boolean;
  hiddenNodeCount?: number;
};

export type PipelineCanvasGraphView = {
  hiddenNodeIds: ReadonlySet<string>;
  hiddenNodes: PipelineNode[];
  collapsedColorGroups: PipelineCollapsedColorGroup[];
  visibleEdges: PipelineCanvasVisibleEdge[];
  visibleNodeById: Map<string, PipelineNode>;
  visibleNodes: PipelineNode[];
};

export function buildPipelineCanvasGraphView({
  displayNodes,
  graphEdges,
  nodeViewStates,
  nodeFolders,
  collapsedColorGroups,
  colorGroupLabel
}: {
  displayNodes: PipelineNode[];
  graphEdges: PipelineEdge[];
  nodeViewStates?: Record<string, PipelineNodeViewState>;
  nodeFolders?: PipelineNodeFolder[];
  collapsedColorGroups?: PipelineNodeViewColor[];
  colorGroupLabel?: (
    color: PipelineNodeViewColor,
    nodeCount: number
  ) => { label: string; subtitle: string };
}): PipelineCanvasGraphView {
  const effectiveNodeViewStates = nodeViewStates ?? {};
  const explicitlyHiddenNodeIds = new Set(Object.entries(effectiveNodeViewStates)
    .filter(([, state]) => state.hidden)
    .map(([nodeId]) => nodeId));
  const folderHiddenNodeIds = pipelineHiddenFolderNodeIds(nodeFolders ?? []);
  const hiddenNodeIds = new Set([...explicitlyHiddenNodeIds, ...folderHiddenNodeIds]);
  const collapsedGroups = (collapsedColorGroups ?? []).flatMap((color): PipelineCollapsedColorGroup[] => {
    const memberNodes = displayNodes.filter((node) =>
      effectiveNodeViewStates[node.id]?.color === color && !hiddenNodeIds.has(node.id));
    if (memberNodes.length < 2) return [];
    const x = memberNodes.reduce((sum, node) => sum + node.x, 0) / memberNodes.length;
    const y = memberNodes.reduce((sum, node) => sum + node.y, 0) / memberNodes.length;
    const groupDisplay = colorGroupLabel?.(color, memberNodes.length) ?? {
      label: pipelineColorGroupLabel(color),
      subtitle: `${memberNodes.length} nodes`
    };
    return [{
      color,
      memberNodes,
      node: {
        id: `${COLOR_GROUP_NODE_PREFIX}${color}`,
        kind: "join",
        label: groupDisplay.label,
        subtitle: groupDisplay.subtitle,
        status: "ready",
        x,
        y,
        payload: {
          join: {
            id: `${COLOR_GROUP_NODE_PREFIX}${color}`,
            label: groupDisplay.label,
            leftNodeId: "",
            rightNodeId: "",
            joinType: "inner",
            leftKey: "",
            rightKey: "",
            x,
            y
          }
        },
        provenance: {
          confidence: "derived",
          sourceContract: "pipeline_color_group_view"
        }
      }
    }];
  });
  const collapsedNodeIdByMemberId = new Map(collapsedGroups.flatMap((group) =>
    group.memberNodes.map((node) => [node.id, group.node.id] as const)));
  const visibleNodes = [
    ...displayNodes.filter((node) => !hiddenNodeIds.has(node.id) && !collapsedNodeIdByMemberId.has(node.id)),
    ...collapsedGroups.map((group) => group.node)
  ];
  const hiddenNodes = displayNodes.filter((node) => explicitlyHiddenNodeIds.has(node.id));
  const visibleNodeById = new Map(visibleNodes.map((node) => [node.id, node]));
  const seenEdgeIds = new Set<string>();
  const visibleEdges: PipelineCanvasVisibleEdge[] = graphEdges.flatMap((edge) => {
    const from = collapsedNodeIdByMemberId.get(edge.from) ?? edge.from;
    const to = collapsedNodeIdByMemberId.get(edge.to) ?? edge.to;
    if (from === to || !visibleNodeById.has(from) || !visibleNodeById.has(to)) return [];
    const deduplicationId = `${from}->${to}:${edge.relationType}`;
    if (seenEdgeIds.has(deduplicationId)) return [];
    seenEdgeIds.add(deduplicationId);
    return [{
      ...edge,
      id: from === edge.from && to === edge.to ? edge.id : deduplicationId,
      from,
      to
    }];
  });
  const outgoingEdges = new Map<string, PipelineEdge[]>();
  graphEdges.forEach((edge) => {
    outgoingEdges.set(edge.from, [...(outgoingEdges.get(edge.from) ?? []), edge]);
  });
  displayNodes
    .filter((node) => !hiddenNodeIds.has(node.id))
    .forEach((sourceNode) => {
      const source = collapsedNodeIdByMemberId.get(sourceNode.id) ?? sourceNode.id;
      if (!visibleNodeById.has(source)) return;
      const pending = (outgoingEdges.get(sourceNode.id) ?? [])
        .filter((edge) => hiddenNodeIds.has(edge.to))
        .map((edge) => ({
          edge,
          hiddenNodeIds: new Set([edge.to])
        }));
      while (pending.length) {
        const current = pending.pop();
        if (!current) continue;
        for (const nextEdge of outgoingEdges.get(current.edge.to) ?? []) {
          if (hiddenNodeIds.has(nextEdge.to)) {
            if (current.hiddenNodeIds.has(nextEdge.to)) continue;
            pending.push({
              edge: nextEdge,
              hiddenNodeIds: new Set([...current.hiddenNodeIds, nextEdge.to])
            });
            continue;
          }
          const target = collapsedNodeIdByMemberId.get(nextEdge.to) ?? nextEdge.to;
          if (source === target || !visibleNodeById.has(target)) continue;
          const deduplicationId = `${source}->${target}:${nextEdge.relationType}`;
          if (seenEdgeIds.has(deduplicationId)) continue;
          seenEdgeIds.add(deduplicationId);
          visibleEdges.push({
            ...nextEdge,
            id: `hidden:${deduplicationId}`,
            from: source,
            to: target,
            hiddenBridge: true,
            hiddenNodeCount: current.hiddenNodeIds.size
          });
        }
      }
    });

  return {
    collapsedColorGroups: collapsedGroups,
    hiddenNodeIds,
    hiddenNodes,
    visibleEdges,
    visibleNodeById,
    visibleNodes
  };
}

export function pipelineColorGroupNodeColor(node: PipelineNode): PipelineNodeViewColor | null {
  if (node.provenance?.sourceContract !== "pipeline_color_group_view") return null;
  const color = node.id.slice(COLOR_GROUP_NODE_PREFIX.length);
  return ["blue", "green", "orange", "purple", "gray"].includes(color)
    ? color as PipelineNodeViewColor
    : null;
}

function pipelineColorGroupLabel(color: PipelineNodeViewColor): string {
  return `${color[0]?.toUpperCase()}${color.slice(1)} group`;
}
