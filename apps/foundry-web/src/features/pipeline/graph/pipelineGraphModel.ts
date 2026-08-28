import type {
  JoinTransform,
  UnionTransform,
  NodePosition,
  PipelineEdge,
  PipelineLocalDeploymentStatus,
  PipelineLocalOutputRecord,
  PipelineLocalTransformRecord,
  PipelineLocalUploadRecord,
  PipelineNode,
  PipelineWelcomeActionId
} from "../core/pipelineTypes";
import {
  nodeHeightPct,
  nodeWidthPct
} from "../core/pipelineConstants";
import { localJoinEdgesFromTransforms, localJoinNodesFromTransforms } from "../local/pipelineLocalJoins";
import { localUnionEdgesFromTransforms, localUnionNodesFromTransforms } from "../local/pipelineLocalUnion";
import { localOutputEdgesFromRecords, localOutputNodesFromRecords } from "../local/pipelineLocalOutputs";
import { localTransformEdgesFromRecords, localTransformNodesFromRecords } from "../local/pipelineLocalTransforms";
import {
  localUploadNodesFromRecords,
  type PipelineLocalUploadGraphLabels
} from "../local/pipelineLocalUploads";

export interface PipelineGraphModelInput {
  remoteNodes: PipelineNode[];
  remoteEdges: PipelineEdge[];
  localUploads: PipelineLocalUploadRecord[];
  localTransforms: PipelineLocalTransformRecord[];
  localOutputs: PipelineLocalOutputRecord[];
  joinTransforms: JoinTransform[];
  unionTransforms?: UnionTransform[];
  nodePositions: Record<string, NodePosition>;
  pipelinePathPrefix: string;
  pipelineStarted: boolean;
  pipelineStartMode: PipelineWelcomeActionId | null;
  resourceWorkspaceActive?: boolean;
  localDeploymentStatus: PipelineLocalDeploymentStatus;
  deploymentRunningStage: "initializing" | "building";
  localUploadLabels?: PipelineLocalUploadGraphLabels;
}

export interface PipelineGraphModel {
  localUploadNodes: PipelineNode[];
  localUploadTransformNodes: PipelineNode[];
  localBaseNodes: PipelineNode[];
  localJoinNodes: PipelineNode[];
  localUnionNodes?: PipelineNode[];
  localJoinTransformNodes: PipelineNode[];
  localOutputSourceNodes: PipelineNode[];
  localTransformSourceNodeIds: ReadonlySet<string>;
  localTransformEdges: PipelineEdge[];
  localJoinTransformEdges: PipelineEdge[];
  localJoinEdges: PipelineEdge[];
  localUnionEdges?: PipelineEdge[];
  localOutputDeploymentStatus: PipelineLocalDeploymentStatus;
  localOutputNodes: PipelineNode[];
  localOutputEdges: PipelineEdge[];
  graphNodes: PipelineNode[];
  graphEdges: PipelineEdge[];
  displayNodes: PipelineNode[];
  nodeById: Map<string, PipelineNode>;
  outputNodes: PipelineNode[];
}

export function buildPipelineGraphModel(input: PipelineGraphModelInput): PipelineGraphModel {
  const localUploadNodes = localUploadNodesFromRecords(input.localUploads, input.pipelinePathPrefix, input.localUploadLabels);
  const localUploadTransformNodes = localTransformNodesFromRecords(input.localTransforms, localUploadNodes);
  const remoteCanvasNodes = pipelineRemoteCanvasNodes(input);
  const remoteCanvasNodeIds = new Set(remoteCanvasNodes.map((node) => node.id));
  const remoteCanvasEdges = input.remoteEdges.filter((edge) =>
    remoteCanvasNodeIds.has(edge.from) && remoteCanvasNodeIds.has(edge.to)
  );
  const remoteTransformNodes = localTransformNodesFromRecords(input.localTransforms, remoteCanvasNodes);
  const usesLocalCanvas = pipelineUsesLocalCanvas(input, localUploadNodes);
  const localBaseNodes = [...localUploadNodes, ...localUploadTransformNodes];
  const localJoinNodes = localJoinNodesFromTransforms(input.joinTransforms, localBaseNodes);
  const localJoinTransformNodes = localTransformNodesFromRecords(input.localTransforms, localJoinNodes);
  const unionTransforms = input.unionTransforms ?? [];
  const localUnionNodes = localUnionNodesFromTransforms(unionTransforms, [...localBaseNodes, ...localJoinNodes, ...localJoinTransformNodes]);
  const localOutputSourceNodes = [...localBaseNodes, ...localJoinNodes, ...localJoinTransformNodes, ...localUnionNodes];
  const remoteOutputSourceNodes = [...remoteCanvasNodes, ...remoteTransformNodes];
  const outputSourceNodes = usesLocalCanvas ? localOutputSourceNodes : remoteOutputSourceNodes;
  const localTransformSourceNodeIds = new Set(input.localTransforms.map((record) => record.sourceNodeId));
  const localTransformEdges = localTransformEdgesFromRecords(input.localTransforms, localUploadNodes);
  const remoteTransformEdges = localTransformEdgesFromRecords(input.localTransforms, remoteCanvasNodes);
  const localJoinTransformEdges = localTransformEdgesFromRecords(input.localTransforms, localJoinNodes);
  const localJoinEdges = localJoinEdgesFromTransforms(input.joinTransforms, localOutputSourceNodes);
  const localUnionEdges = localUnionEdgesFromTransforms(unionTransforms, localOutputSourceNodes);
  const localOutputDeploymentStatus =
    input.localDeploymentStatus === "running" && input.deploymentRunningStage === "building"
      ? "succeeded"
      : input.localDeploymentStatus;
  const localOutputNodes = localOutputNodesFromRecords(
    input.localOutputs,
    outputSourceNodes,
    localOutputDeploymentStatus,
    localTransformSourceNodeIds
  );
  const localOutputEdges = localOutputEdgesFromRecords(input.localOutputs, [
    ...outputSourceNodes,
    ...localOutputNodes
  ]);
  const graphNodes = input.pipelineStarted
    ? usesLocalCanvas
      ? [...localOutputSourceNodes, ...localOutputNodes]
      : [...remoteCanvasNodes, ...remoteTransformNodes, ...localOutputNodes]
    : [];
  const graphEdges = usesLocalCanvas
    ? [
        ...localTransformEdges,
        ...localJoinEdges,
        ...localUnionEdges,
        ...localJoinTransformEdges,
        ...localOutputEdges
      ]
    : [
        ...visibleRemoteEdges(remoteCanvasEdges, graphNodes),
        ...remoteTransformEdges,
        ...localOutputEdges
      ];
  const positionedNodes = graphNodes.map((node) => {
    const position = input.nodePositions[node.id];
    return position ? { ...node, x: position.x, y: position.y } : node;
  });
  const explicitlyPositionedNodeIds = new Set(Object.keys(input.nodePositions));
  const displayNodes = displayNodesWithoutTransformOverlap(
    displayNodesWithReadableLineageSpacing(
      positionedNodes,
      graphEdges,
      explicitlyPositionedNodeIds
    ),
    explicitlyPositionedNodeIds
  );
  const nodeById = new Map(displayNodes.map((node) => [node.id, node]));
  const localOutputNodeIds = new Set(localOutputNodes.map((node) => node.id));
  // Once a resource declares terminal Pipeline outputs, upstream remote
  // materializations remain lineage context and are not rebuilt as outputs.
  const outputNodes = localOutputNodeIds.size
    ? displayNodes.filter((node) => localOutputNodeIds.has(node.id))
    : displayNodes.filter((node) => node.kind === "output");

  return {
    localUploadNodes,
    localUploadTransformNodes,
    localBaseNodes,
    localJoinNodes,
    localUnionNodes,
    localJoinTransformNodes,
    localOutputSourceNodes,
    localTransformSourceNodeIds,
    localTransformEdges,
    localJoinTransformEdges,
    localJoinEdges,
    localUnionEdges,
    localOutputDeploymentStatus,
    localOutputNodes,
    localOutputEdges,
    graphNodes,
    graphEdges,
    displayNodes,
    nodeById,
    outputNodes
  };
}

function pipelineUsesLocalCanvas(
  input: PipelineGraphModelInput,
  localUploadNodes: PipelineNode[]
): boolean {
  if (localUploadNodes.length > 0) return true;
  const localStartMode = input.pipelineStartMode === "uploadLocal"
    || input.pipelineStartMode === "foundryData"
    || input.pipelineStartMode === "imageTable";
  if (!localStartMode) return false;
  return input.remoteNodes.length === 0;
}

function pipelineRemoteCanvasNodes(input: PipelineGraphModelInput): PipelineNode[] {
  if (!input.resourceWorkspaceActive) return input.remoteNodes;

  const explicitMemberNodeIds = new Set<string>();
  input.localTransforms.forEach((record) => explicitMemberNodeIds.add(record.sourceNodeId));
  input.localOutputs.forEach((record) => explicitMemberNodeIds.add(record.sourceNodeId));
  input.joinTransforms.forEach((record) => {
    explicitMemberNodeIds.add(record.leftNodeId);
    explicitMemberNodeIds.add(record.rightNodeId);
  });
  (input.unionTransforms ?? []).forEach((record) => {
    record.inputNodeIds.forEach((nodeId) => explicitMemberNodeIds.add(nodeId));
  });
  if (explicitMemberNodeIds.size === 0) return [];

  // Resource membership follows lineage direction. Keeping the upstream and
  // downstream walks separate prevents a shared output target from becoming
  // an undirected hub that pulls unrelated sibling syncs into this pipeline.
  const upstreamNodeIds = directionalRemoteClosure(explicitMemberNodeIds, input.remoteEdges, "upstream");
  const downstreamNodeIds = directionalRemoteClosure(explicitMemberNodeIds, input.remoteEdges, "downstream");
  const memberNodeIds = new Set([...upstreamNodeIds, ...downstreamNodeIds]);
  const memberSyncIds = new Set(
    input.remoteNodes
      .filter((node) => memberNodeIds.has(node.id) && node.kind === "sync")
      .map((node) => node.syncId)
      .filter((syncId): syncId is string => Boolean(syncId))
  );

  return input.remoteNodes
    .filter((node) => memberNodeIds.has(node.id))
    .map((node) => scopedRemoteOutputNode(node, memberSyncIds));
}

function directionalRemoteClosure(
  seedNodeIds: ReadonlySet<string>,
  edges: PipelineEdge[],
  direction: "upstream" | "downstream"
): Set<string> {
  const nodeIds = new Set(seedNodeIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const edge of edges) {
      const currentId = direction === "upstream" ? edge.to : edge.from;
      const nextId = direction === "upstream" ? edge.from : edge.to;
      if (!nodeIds.has(currentId) || nodeIds.has(nextId)) continue;
      nodeIds.add(nextId);
      changed = true;
    }
  }
  return nodeIds;
}

function scopedRemoteOutputNode(node: PipelineNode, memberSyncIds: ReadonlySet<string>): PipelineNode {
  if (node.kind !== "output") return node;
  const outputPayload = node.payload as {
    syncs?: Array<{ id?: string }>;
    activeRowCount?: number;
    latestUpdatedAt?: string;
    mirrorIds?: string[];
    [key: string]: unknown;
  };
  if (!Array.isArray(outputPayload.syncs)) return node;

  const syncs = outputPayload.syncs.filter((sync) => sync.id && memberSyncIds.has(sync.id));
  const scopedPayload = { ...outputPayload, syncs };
  delete scopedPayload.activeRowCount;
  delete scopedPayload.latestUpdatedAt;
  delete scopedPayload.mirrorIds;
  return {
    ...node,
    subtitle: `${syncs.length} sync contract${syncs.length === 1 ? "" : "s"}`,
    payload: scopedPayload as PipelineNode["payload"]
  };
}

type DisplayNodeRect = {
  bottom: number;
  left: number;
  right: number;
  top: number;
};

const joinNodeHeightPct = 11;
const nodeCollisionPaddingPct = 1.5;
export const minimumConnectedNodeGapPct = 12;

export function displayNodesWithReadableLineageSpacing(
  nodes: PipelineNode[],
  edges: PipelineEdge[],
  explicitlyPositionedNodeIds: ReadonlySet<string> = new Set()
): PipelineNode[] {
  const positioned = nodes.map((node) => ({ ...node }));
  const nodeById = new Map(positioned.map((node) => [node.id, node]));
  const maxX = 100 - nodeWidthPct;

  for (let pass = 0; pass < positioned.length; pass += 1) {
    let changed = false;
    for (const edge of edges) {
      const from = nodeById.get(edge.from);
      const to = nodeById.get(edge.to);
      if (!from || !to || from.id === to.id) continue;
      if (explicitlyPositionedNodeIds.has(to.id)) continue;
      const desiredX = Math.min(maxX, from.x + nodeWidthPct + minimumConnectedNodeGapPct);
      if (to.x >= desiredX) continue;
      to.x = desiredX;
      changed = true;
    }
    if (!changed) break;
  }

  return positioned;
}

export function displayNodesWithoutTransformOverlap(
  nodes: PipelineNode[],
  explicitlyPositionedNodeIds: ReadonlySet<string> = new Set()
): PipelineNode[] {
  const placed = nodes.filter((node) => explicitlyPositionedNodeIds.has(node.id));
  return nodes.map((node) => {
    if (explicitlyPositionedNodeIds.has(node.id)) return node;
    const next = displayNodeWithoutOverlap(node, placed);
    placed.push(next);
    return next;
  });
}

function displayNodeWithoutOverlap(node: PipelineNode, placedNodes: PipelineNode[]): PipelineNode {
  let y = node.y;
  for (let attempts = 0; attempts < 20; attempts += 1) {
    const rect = nodeDisplayRect({ ...node, y });
    const overlap = placedNodes.find((candidate) => displayRectsOverlap(rect, nodeDisplayRect(candidate)));
    if (!overlap) break;
    y = nodeDisplayRect(overlap).bottom + nodeCollisionPaddingPct;
  }
  return y === node.y ? node : { ...node, y };
}

function nodeDisplayRect(node: PipelineNode): DisplayNodeRect {
  const height = node.kind === "join" ? joinNodeHeightPct : nodeHeightPct;
  return {
    bottom: node.y + height,
    left: node.x,
    right: node.x + nodeWidthPct,
    top: node.y
  };
}

function displayRectsOverlap(left: DisplayNodeRect, right: DisplayNodeRect): boolean {
  return left.left < right.right
    && left.right > right.left
    && left.top < right.bottom
    && left.bottom > right.top;
}

function visibleRemoteEdges(remoteEdges: PipelineEdge[], graphNodes: PipelineNode[]): PipelineEdge[] {
  const nodeIds = new Set(graphNodes.map((node) => node.id));
  return remoteEdges.filter((edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to));
}
