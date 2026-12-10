import { nodeWidthPct } from "../core/pipelineConstants";
import type {
  PipelineEdge,
  PipelineLocalDeploymentStatus,
  PipelineLocalOutputRecord,
  PipelineNode,
  Sync
} from "../core/pipelineTypes";

function finiteCoordinate(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function offsetCoordinate(value: number, offset: number, fallback = 0): number {
  const base = finiteCoordinate(value, fallback);
  const next = base + offset;
  return Number.isFinite(next) ? next : base;
}

function localOutputSubtitle(deploymentStatus: PipelineLocalDeploymentStatus): string {
  if (deploymentStatus === "running") return "Deploying...";
  if (deploymentStatus === "succeeded") return "Deployed and built";
  if (deploymentStatus === "dirty") return "Changes not deployed";
  return "Not yet deployed";
}

export function localOutputNodesFromRecords(
  outputs: PipelineLocalOutputRecord[],
  nodes: PipelineNode[],
  deploymentStatus: PipelineLocalDeploymentStatus = "idle",
  displacedSourceNodeIds: ReadonlySet<string> = new Set()
): PipelineNode[] {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  return outputs.flatMap((output) => {
    const sourceNode = nodeById.get(output.sourceNodeId);
    if (!sourceNode) return [];
    const lineageSyncs = upstreamSyncsForNode(sourceNode, nodeById);
    const trainedModelOutput = Boolean(sourceNode.localTransform?.steps?.some((step) => step.kind === "batchInference"));
    const sourceX = finiteCoordinate(sourceNode.x);
    const sourceY = finiteCoordinate(sourceNode.y);
    const outputY = displacedSourceNodeIds.has(output.sourceNodeId)
      ? offsetCoordinate(sourceY, 9, sourceY)
      : sourceY;
    const node: PipelineNode = {
      id: output.id,
      kind: "output",
      label: output.targetName,
      subtitle: localOutputSubtitle(deploymentStatus),
      status: deploymentStatus === "running" || deploymentStatus === "dirty" ? "partial" : "ready",
      target: output.targetName,
      payload: {
        target: output.targetName,
        syncs: lineageSyncs,
        ontologyOutput: output.ontologyOutput
      },
      localPreview: output.preview,
      localPreviewIsSample: sourceNode.localPreviewIsSample,
      trainedModelOutput,
      x: offsetCoordinate(sourceX, 22, sourceX),
      y: outputY,
      provenance: {
        sourceContract: trainedModelOutput ? "model_studio_batch_output" : "local_pipeline_output",
        confidence: "derived"
      }
    };
    return [node];
  });
}

function upstreamSyncsForNode(
  node: PipelineNode,
  nodeById: ReadonlyMap<string, PipelineNode>,
  visited = new Set<string>()
): Sync[] {
  if (visited.has(node.id)) return [];
  visited.add(node.id);

  if (node.localTransform) {
    const upstream = nodeById.get(node.localTransform.sourceNodeId);
    return upstream ? upstreamSyncsForNode(upstream, nodeById, visited) : [];
  }
  if (node.kind === "sync" && node.syncId) {
    return [{ ...(node.payload as Sync), id: node.syncId }];
  }
  if (node.kind === "output") {
    const syncs = (node.payload as { syncs?: Sync[] }).syncs;
    return Array.isArray(syncs) ? syncs : [];
  }
  if (node.kind === "join") {
    const join = (node.payload as { join?: { leftNodeId?: string; rightNodeId?: string } }).join;
    return [join?.leftNodeId, join?.rightNodeId]
      .flatMap((nodeId) => nodeId ? upstreamSyncsForNode(nodeById.get(nodeId) ?? node, nodeById, visited) : []);
  }
  return [];
}

export function localOutputEdgesFromRecords(outputs: PipelineLocalOutputRecord[], nodes: PipelineNode[]): PipelineEdge[] {
  const nodeIds = new Set(nodes.map((node) => node.id));
  return outputs.flatMap((output) => {
    if (!nodeIds.has(output.sourceNodeId) || !nodeIds.has(output.id)) return [];
    return [{
      id: `${output.sourceNodeId}->${output.id}:output`,
      from: output.sourceNodeId,
      to: output.id,
      status: "ready",
      relationType: "sync_materializes_output",
      provenance: {
        sourceContract: "local_pipeline_output",
        confidence: "derived"
      }
    }];
  });
}
