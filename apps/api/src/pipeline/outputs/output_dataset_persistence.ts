import { createHash } from "node:crypto";
import type {
  PipelineDeploymentArtifact,
  PipelineProjectBinding
} from "#shared/pipeline";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import { preparePipelineOutputDatasetWrite } from "./output_dataset_history.js";
import { preparePipelineOutputDatasetTarget } from "./output_dataset_target.js";
import { pipelineOutputArtifactFile } from "./output_file_format.js";

const PIPELINE_CHECKPOINT_RESOURCE_TYPE = "upload-files";
const PIPELINE_CHECKPOINT_METADATA_KEY = "pipelineCheckpointKey";
const PIPELINE_OUTPUT_RESOURCE_TYPE = "dataset";
const PIPELINE_OUTPUT_METADATA_KEY = "pipelineOutputKey";

export const PIPELINE_OUTPUT_DATASET_PERSISTENCE_CONCURRENCY = 4;

type PipelinePersistenceError = Error & { status?: number };

function persistenceError(message: string, status: number): PipelinePersistenceError {
  const error = new Error(message) as PipelinePersistenceError;
  error.status = status;
  return error;
}

function routeStatus(error: unknown): number | undefined {
  return typeof error === "object" && error !== null && "status" in error
    ? Number((error as { status?: unknown }).status)
    : undefined;
}

function stableResourceId(
  prefix: "pipeline-checkpoint" | "pipeline-output",
  binding: PipelineProjectBinding,
  targetId: string,
  dataBranchName: string
): string {
  const identity = dataBranchName === "main"
    ? `${binding.projectId}:${binding.resourceId}:${targetId}`
    : `${binding.projectId}:${binding.resourceId}:${dataBranchName}:${targetId}`;
  const digest = createHash("sha256").update(identity).digest("hex").slice(0, 24);
  return `${prefix}-${digest}`;
}

export function pipelineOutputDatasetResourceId(
  binding: PipelineProjectBinding,
  artifact: PipelineDeploymentArtifact,
  dataBranchName: string
): string {
  return artifact.datasetTarget?.resourceId
    ?? stableResourceId("pipeline-output", binding, artifact.targetId, dataBranchName);
}

function artifactIdentity(
  binding: PipelineProjectBinding,
  targetId: string,
  dataBranchName: string
): string {
  return dataBranchName === "main"
    ? `${binding.resourceId}:${targetId}`
    : `${binding.resourceId}:${dataBranchName}:${targetId}`;
}

async function optionalResource(
  projects: PlatformProjectService,
  binding: PipelineProjectBinding,
  resourceId: string,
  actor: string,
  accessOptions: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceRecord | null> {
  if (!projects.getResource) {
    throw persistenceError("pipeline output persistence requires project resource lookup service", 503);
  }
  try {
    return (await projects.getResource(binding.projectId, resourceId, {
      ...accessOptions,
      actor
    })).resource;
  } catch (error) {
    if (routeStatus(error) === 404) return null;
    throw error;
  }
}

async function upsertArtifactResource(input: {
  projects: PlatformProjectService;
  binding: PipelineProjectBinding;
  artifact: PipelineDeploymentArtifact;
  actor: string;
  accessOptions: PlatformProjectAccessOptions;
  resourceId: string;
  resourceType: string;
  ownershipMetadataKey: string;
  ownershipKey: string;
  tags: string[];
  metadata: Record<string, unknown>;
  fallbackFileName: string;
  existing?: PlatformProjectResourceRecord | null;
  fileArtifact?: PipelineDeploymentArtifact;
  transactionType?: "SNAPSHOT" | "APPEND";
  allowOwnershipClaim?: boolean;
}): Promise<void> {
  const transactionType = input.transactionType ?? "SNAPSHOT";
  const suffix = transactionType === "APPEND"
    ? `-append-${input.artifact.materializedAt.replaceAll(/[:.]/g, "-")}`
    : "";
  const file = await pipelineOutputArtifactFile(input.fileArtifact ?? input.artifact, input.fallbackFileName, suffix);
  const existing = input.existing === undefined
    ? await optionalResource(
        input.projects,
        input.binding,
        input.resourceId,
        input.actor,
        input.accessOptions
      )
    : input.existing;
  const resourceFields = {
    name: input.artifact.datasetName,
    kind: "file",
    resourceType: input.resourceType,
    icon: "panel-table",
    status: "active",
    section: "datasetPreview",
    tags: input.tags,
    metadata: input.metadata
  };

  if (!existing) {
    await input.projects.createResource(input.binding.projectId, {
      ...input.accessOptions,
      resourceId: input.resourceId,
      ...resourceFields,
      fileCount: 1,
      fileNames: [file.fileName],
      files: [file],
      actor: input.actor
    });
    return;
  }
  if (existing.resourceType !== input.resourceType
    || (existing.metadata?.[input.ownershipMetadataKey] !== input.ownershipKey && !input.allowOwnershipClaim)) {
    throw persistenceError(`pipeline output resource ${input.resourceId} is owned by another resource`, 409);
  }
  if (!input.projects.getResource) throw persistenceError("pipeline output refresh service is unavailable", 503);
  if (transactionType === "APPEND") {
    if (!input.projects.appendResourceFiles) {
      throw persistenceError("pipeline output append service is unavailable", 503);
    }
    await input.projects.appendResourceFiles(input.binding.projectId, input.resourceId, {
      ...input.accessOptions,
      actor: input.actor,
      files: [file]
    });
  } else {
    if (!input.projects.replaceResourceFiles) {
      throw persistenceError("pipeline output replacement service is unavailable", 503);
    }
    await input.projects.replaceResourceFiles(input.binding.projectId, input.resourceId, {
      ...input.accessOptions,
      actor: input.actor,
      expectedUpdatedAt: existing.updatedAt,
      files: [file]
    });
  }
  const refreshed = await input.projects.getResource(input.binding.projectId, input.resourceId, {
    ...input.accessOptions,
    actor: input.actor
  });
  await input.projects.updateResource(input.binding.projectId, input.resourceId, {
    ...input.accessOptions,
    ...resourceFields,
    ...(transactionType === "SNAPSHOT" ? { fileCount: 1, fileNames: [file.fileName] } : {}),
    actor: input.actor,
    expectedUpdatedAt: refreshed.resource.updatedAt
  });
}

export async function persistPipelineCheckpointOutputDataArtifacts(
  projects: PlatformProjectService,
  binding: PipelineProjectBinding,
  artifacts: PipelineDeploymentArtifact[],
  actor: string,
  accessOptions: PlatformProjectAccessOptions = {},
  dataBranchName = "main",
  pipelineBranchName = dataBranchName
): Promise<PipelineDeploymentArtifact[]> {
  const resourceIds = new Map<string, string>();
  const selected = artifacts.filter((artifact) =>
    artifact.nodeKind === "checkpoint" && artifact.checkpoint?.strategy === "outputData");

  const persisted = await mapWithConcurrency(
    selected,
    PIPELINE_OUTPUT_DATASET_PERSISTENCE_CONCURRENCY,
    async (artifact) => {
      const resourceId = stableResourceId("pipeline-checkpoint", binding, artifact.targetId, dataBranchName);
      const ownershipKey = artifactIdentity(binding, artifact.targetId, dataBranchName);
      await upsertArtifactResource({
        projects,
        binding,
        artifact,
        actor,
        accessOptions,
        resourceId,
        resourceType: PIPELINE_CHECKPOINT_RESOURCE_TYPE,
        ownershipMetadataKey: PIPELINE_CHECKPOINT_METADATA_KEY,
        ownershipKey,
        tags: ["dataset", "pipeline-checkpoint"],
        fallbackFileName: "pipeline-checkpoint",
        metadata: {
          source: "pipeline-checkpoint-output-data",
          datasetId: resourceId,
          [PIPELINE_CHECKPOINT_METADATA_KEY]: ownershipKey,
          pipelineResourceId: binding.resourceId,
          pipelineBranchName,
          dataBranchName,
          checkpointTransformId: artifact.targetId,
          checkpointStrategy: "outputData",
          materializedAt: artifact.materializedAt,
          jobGroupIds: artifact.checkpoint?.jobGroupIds ?? [],
          rowCount: artifact.rowCount,
          columns: artifact.columns.map((column) => column.key)
        }
      });
      return { targetId: artifact.targetId, resourceId };
    }
  );
  for (const item of persisted) resourceIds.set(item.targetId, item.resourceId);

  return artifacts.map((artifact) => {
    const datasetResourceId = resourceIds.get(artifact.targetId);
    if (!datasetResourceId || !artifact.checkpoint) return artifact;
    return {
      ...artifact,
      checkpoint: { ...artifact.checkpoint, datasetResourceId }
    };
  });
}

export async function persistPipelineOutputDatasetArtifacts(
  projects: PlatformProjectService,
  binding: PipelineProjectBinding,
  artifacts: PipelineDeploymentArtifact[],
  actor: string,
  executionId: string,
  accessOptions: PlatformProjectAccessOptions = {},
  dataBranchName = "main",
  pipelineBranchName = dataBranchName
): Promise<PipelineDeploymentArtifact[]> {
  const resourceIds = new Map<string, string>();
  const persistedArtifacts = new Map<string, PipelineDeploymentArtifact>();
  const selected = artifacts.filter((artifact) =>
    (artifact.nodeKind === "output" || artifact.nodeKind === "localOutput")
    && !artifact.mediaSetOutput
    && !artifact.virtualTableOutput);

  const persisted = await mapWithConcurrency(
    selected,
    PIPELINE_OUTPUT_DATASET_PERSISTENCE_CONCURRENCY,
    async (artifact) => {
      const resourceId = pipelineOutputDatasetResourceId(binding, artifact, dataBranchName);
      const ownershipKey = artifactIdentity(binding, artifact.targetId, dataBranchName);
      const existing = await optionalResource(projects, binding, resourceId, actor, accessOptions);
      if (artifact.datasetTarget && !existing) {
        throw persistenceError(`pipeline output target ${resourceId} was not found`, 404);
      }
      const preparedTarget = artifact.datasetTarget
        ? await preparePipelineOutputDatasetTarget({
            projects,
            binding,
            artifact,
            existing: existing!,
            actor,
            accessOptions,
            dataBranchName,
            ownershipKey,
            ownershipMetadataKey: PIPELINE_OUTPUT_METADATA_KEY
          })
        : {
            artifact,
            claimRequested: false,
            metadata: existing?.metadata ?? {}
          };
      const writePlan = await preparePipelineOutputDatasetWrite({
        projects,
        binding,
        artifact: preparedTarget.artifact,
        existing: preparedTarget.claimRequested ? null : existing,
        resourceId,
        actor,
        accessOptions,
        dataBranchName
      });
      await upsertArtifactResource({
        projects,
        binding,
        artifact: writePlan.artifact,
        fileArtifact: writePlan.fileArtifact,
        transactionType: writePlan.transactionType,
        existing,
        allowOwnershipClaim: preparedTarget.claimRequested,
        actor,
        accessOptions,
        resourceId,
        resourceType: PIPELINE_OUTPUT_RESOURCE_TYPE,
        ownershipMetadataKey: PIPELINE_OUTPUT_METADATA_KEY,
        ownershipKey,
        tags: ["dataset", "pipeline-output"],
        fallbackFileName: "pipeline-output",
        metadata: {
          ...preparedTarget.metadata,
          source: "pipeline-output",
          datasetId: resourceId,
          [PIPELINE_OUTPUT_METADATA_KEY]: ownershipKey,
          pipelineOutput: {
            version: 1,
            pipelineResourceId: binding.resourceId,
            pipelineBranchName,
            dataBranchName,
            outputId: artifact.targetId,
            executionId,
            materializedAt: artifact.materializedAt,
            rowCount: writePlan.artifact.rowCount,
            columns: writePlan.artifact.columns,
            ...(writePlan.artifact.outputContract ? { outputContract: writePlan.artifact.outputContract } : {}),
            ...(writePlan.artifact.defaultWriteModeEvidence
              ? { defaultWriteModeEvidence: writePlan.artifact.defaultWriteModeEvidence }
              : {}),
            ...(writePlan.artifact.datasetTarget ? { datasetTarget: writePlan.artifact.datasetTarget } : {}),
            ...(writePlan.artifact.ontologyOutput ? { ontologyOutput: writePlan.artifact.ontologyOutput } : {}),
            provenance: writePlan.artifact.provenance
          },
          rowCount: writePlan.artifact.rowCount,
          columns: writePlan.artifact.columns.map((column) => column.key)
        }
      });
      return { targetId: artifact.targetId, resourceId, artifact: writePlan.artifact };
    }
  );
  for (const item of persisted) {
    resourceIds.set(item.targetId, item.resourceId);
    persistedArtifacts.set(item.targetId, item.artifact);
  }

  return artifacts.map((artifact) => {
    const datasetResourceId = resourceIds.get(artifact.targetId);
    const persisted = persistedArtifacts.get(artifact.targetId) ?? artifact;
    return datasetResourceId ? { ...persisted, datasetResourceId } : artifact;
  });
}
