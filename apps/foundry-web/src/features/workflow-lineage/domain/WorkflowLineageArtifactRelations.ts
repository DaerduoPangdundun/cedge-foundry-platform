import type { WorkflowLineageEdge, WorkflowLineageNode } from "#shared/workflow-lineage";
import { ontologyResourcePath } from "../../../shared/ontology-route";
import { workflowLineageOntologyObjectTypeId } from "../bulk-actions/WorkflowLineageBulkOperations";

export type WorkflowLineageArtifactType = "input" | "pipeline" | "dataset" | "objectType";

export type WorkflowLineageRelatedArtifact = {
  node: WorkflowLineageNode;
  type: WorkflowLineageArtifactType;
  href: string;
};

export function workflowLineageArtifactHref(node: WorkflowLineageNode): string | undefined {
  if (!node.artifact || !node.resourceId) return undefined;
  const { projectId, resourceType } = node.artifact;
  const section = resourceType === "data-pipeline" ? "pipeline"
    : resourceType === "dataset" || node.artifact.inputFile ? "datasetPreview" : "files";
  return `/foundry/?${new URLSearchParams({ section, projectId, resourceId: node.resourceId, resourceType })}`;
}

export function workflowLineageRelatedArtifacts(
  dataset: WorkflowLineageNode | null,
  edges: readonly WorkflowLineageEdge[],
  nodeById: ReadonlyMap<string, WorkflowLineageNode>
): WorkflowLineageRelatedArtifact[] {
  if (!dataset?.artifact) return [];
  const { projectId } = dataset.artifact;
  const artifacts = new Map<string, WorkflowLineageRelatedArtifact>();
  const producerIds = new Set<string>();

  function addResource(nodeId: string, type: WorkflowLineageArtifactType): boolean {
    const node = nodeById.get(nodeId);
    if (node?.artifact?.projectId !== projectId) return false;
    const href = workflowLineageArtifactHref(node);
    if (!href) return false;
    if (!artifacts.has(href)) artifacts.set(href, { node, href, type });
    return true;
  }

  for (const edge of edges) {
    if (edge.to === dataset.id && edge.relationType === "pipeline_build_writes") {
      if (addResource(edge.from, "pipeline")) producerIds.add(edge.from);
    }
    if (edge.from !== dataset.id || edge.relationType !== "dataset_defines_object_type") continue;
    const node = nodeById.get(edge.to);
    const objectTypeId = node && workflowLineageOntologyObjectTypeId(node);
    if (node && objectTypeId) {
      const href = ontologyResourcePath({ projectId, resourceType: "objectType", resourceId: objectTypeId, page: "config" });
      artifacts.set(href, { node, href, type: "objectType" });
    }
  }
  for (const edge of edges) {
    if (edge.relationType !== "pipeline_build_reads" || !producerIds.has(edge.to)) continue;
    addResource(edge.from, nodeById.get(edge.from)?.artifact?.resourceType === "dataset" ? "dataset" : "input");
  }
  return Array.from(artifacts.values());
}
