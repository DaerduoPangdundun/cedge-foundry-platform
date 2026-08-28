import type { PipelineDeploymentScope } from "#shared/pipeline";
import type {
  PipelineLocalDeploymentStatus,
  PipelineNode
} from "../core/pipelineTypes";

export function pipelineSchedulableOutputNodes(
  outputNodes: PipelineNode[],
  deploymentStatus: PipelineLocalDeploymentStatus,
  deploymentScope?: PipelineDeploymentScope
): PipelineNode[] {
  if (deploymentStatus !== "succeeded") return [];
  const deployedOutputIds = new Set(deploymentScope?.outputIds ?? []);
  if (!deployedOutputIds.size) return [];
  return outputNodes.filter((node) => deployedOutputIds.has(node.id));
}
