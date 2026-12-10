import type { PipelineProjectBinding } from "#shared/pipeline";
import type { WorkflowLineageEdge, WorkflowLineageNode } from "#shared/workflow-lineage";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import type { PlatformProjectAccessOptions, PlatformProjectResourceRecord, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { pipelineOutputDatasetTransactionId } from "../../pipeline/outputs/output_dataset_persistence.js";
import { edge, node } from "./workflow_lineage_model.js";

type ArtifactScope = PlatformProjectContextFilters & PlatformTenantScope & PlatformProjectAccessOptions;

const receiptContract = "pipeline.dataset_output_commit";
const inputFileContract = "pipeline.verified_input_file";

function artifactReadError(message: string, status: number): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

function visibleResourceFailure(error: unknown): boolean {
  const status = (error as { status?: number } | undefined)?.status;
  return status === 403 || status === 404;
}

export async function readPublishedArtifactLineage(
  projects: PlatformProjectService | undefined,
  scope: ArtifactScope,
  datasetResourceId: string
): Promise<{ datasetNode: WorkflowLineageNode; relatedNodes: WorkflowLineageNode[]; edges: WorkflowLineageEdge[] }> {
  const projectId = scope.projectId;
  if (!projectId || !scope.actor) throw artifactReadError("Artifact lineage requires a verified Project scope.", 400);
  if (!projects?.getResource) throw artifactReadError("Project resources are unavailable.", 503);

  const loaded = (await projects.getResource(projectId, datasetResourceId, scope)).resource;
  if (loaded.projectId !== projectId || loaded.resourceType !== "dataset" || loaded.status !== "active") {
    throw artifactReadError("Dataset artifact was not found.", 404);
  }
  const datasetNode = artifactNode(loaded, "output", 74, 50, "project.dataset");
  const projection = { datasetNode, relatedNodes: [] as WorkflowLineageNode[], edges: [] as WorkflowLineageEdge[] };
  const stamp = loaded.metadata?.pipelineOutput as {
    pipelineResourceId?: unknown; outputId?: unknown; dataBranchName?: unknown;
    executionId?: unknown; fileTransactionId?: unknown;
  } | undefined;
  if (!stamp || !projects.readPipelineDatasetOutputCommit) return projection;
  const { pipelineResourceId, outputId, dataBranchName, executionId, fileTransactionId } = stamp;
  if (typeof pipelineResourceId !== "string" || typeof outputId !== "string" || typeof executionId !== "string"
    || typeof dataBranchName !== "string" || typeof fileTransactionId !== "string") return projection;

  const binding: PipelineProjectBinding = { projectId, resourceId: pipelineResourceId, resourceType: "data-pipeline" };
  if (pipelineOutputDatasetTransactionId(binding, datasetResourceId, outputId, dataBranchName, executionId) !== fileTransactionId) {
    return projection;
  }
  const receipt = await projects.readPipelineDatasetOutputCommit(projectId, datasetResourceId, fileTransactionId, scope)
    .catch((error: unknown) => {
      if (visibleResourceFailure(error)) return null;
      throw error;
    });
  if (!receipt || receipt.result.targetId !== outputId) return projection;
  const result = receipt.result;
  datasetNode.provenance.sourceContract = receiptContract;
  datasetNode.artifact!.publication = {
    executionId,
    transactionId: receipt.transactionId,
    outputId: result.targetId,
    dataBranchName,
    materializedAt: result.materializedAt,
    rowCount: result.rowCount,
    columns: result.columns?.map(({ key, label, type }) => ({ key, label: label ?? key, type }))
  };

  const getVisible = async (resourceId: string) => {
    const read = await projects.getResource!(projectId, resourceId, scope).catch((error: unknown) => {
      if (visibleResourceFailure(error)) return null;
      throw error;
    });
    return read?.resource.projectId === projectId ? read.resource : undefined;
  };
  const pipeline = await getVisible(pipelineResourceId);
  if (!pipeline || pipeline.resourceType !== "data-pipeline" || pipeline.status === "archived") return projection;

  const producer = artifactNode(pipeline, "sync", 43, 50, receiptContract);
  projection.relatedNodes.push(producer);
  projection.edges.push(artifactEdge(producer.id, datasetNode.id, "pipeline_build_writes", receiptContract));
  const uniqueInputs = new Map((result.provenance.inputDatasetFiles ?? []).map((file) => [
    `${file.resourceId}:${file.fileId}`, file
  ]));
  const inputs = await mapWithConcurrency([...uniqueInputs.values()], 4, async (file, index) => {
    const resource = await getVisible(file.resourceId);
    if (!resource || resource.status === "archived") return undefined;
    const input = artifactNode(resource, "source", 12, Math.min(90, 45 + index * 12), inputFileContract);
    input.id = `data-artifact-file:${resource.resourceId}:${file.fileId}`;
    input.artifact!.inputFile = { fileId: file.fileId, sha256: file.sha256 };
    return input;
  });
  for (const input of inputs) {
    if (!input) continue;
    projection.relatedNodes.push(input);
    projection.edges.push(artifactEdge(input.id, producer.id, "pipeline_build_reads", inputFileContract));
  }
  return projection;
}

function artifactNode(
  resource: PlatformProjectResourceRecord,
  kind: "source" | "sync" | "output",
  x: number,
  y: number,
  sourceContract: string
): WorkflowLineageNode {
  return node({
    id: `data-artifact:${resource.resourceId}`,
    kind, x, y,
    label: resource.name,
    subtitle: "",
    status: "ready",
    icon: kind === "sync" ? "flow-linear" : "panel-table",
    branchState: "live",
    resourceId: resource.resourceId,
    artifact: {
      projectId: resource.projectId,
      resourceType: resource.resourceType,
      createdAt: resource.createdAt,
      updatedAt: resource.updatedAt
    },
    sourceContract,
    confidence: "declared"
  });
}

function artifactEdge(from: string, to: string, relationType: string, sourceContract: string): WorkflowLineageEdge {
  return edge({ id: `${from}->${to}:${relationType}`, from, to, relationType, sourceContract, confidence: "declared" });
}
