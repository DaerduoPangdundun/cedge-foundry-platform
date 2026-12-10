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
import { PIPELINE_DATASET_OUTPUT_COMMIT, type PipelineDatasetOutputCommitEvidence } from "../../platform/projects/files/platform_project_pipeline_dataset_output.js";
import { PlatformPersistenceConflictError } from "../../core/persistence/platform_persistence_helpers.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import { preparePipelineOutputDatasetWrite } from "./output_dataset_history.js";
import type { PipelineOutputWritePlan } from "./output_write_mode.js";
import { preparePipelineOutputDatasetTarget } from "./output_dataset_target.js";
import { pipelineOutputArtifactBinaryFile } from "./output_file_format.js";
import { pipelineOutputFileSchema } from "./output_file_schema.js";
import { pipelineDatasetAccess, isScheduledPipelineOutputAccess } from "../core/pipeline_dataset_access.js";
import { assertSimulationDatasetBoundary, assertSimulationRows } from "./simulation_output_governance.js";
import {
  assertDatasetFileHead,
  DATASET_OUTPUT_TRANSACTION_PREFIX,
  datasetHistoryAtTransaction,
  datasetOutputDigest,
  datasetOutputNeedsHistory,
  datasetOutputRowsDigest,
  readDatasetFileHead,
  replayDatasetOutput
} from "./output_dataset_persistence_commit.js";

const PIPELINE_CHECKPOINT_RESOURCE_TYPE = "upload-files";
const PIPELINE_CHECKPOINT_METADATA_KEY = "pipelineCheckpointKey";
const PIPELINE_OUTPUT_RESOURCE_TYPE = "dataset";
const PIPELINE_OUTPUT_METADATA_KEY = "pipelineOutputKey";
const DATASET_OUTPUT_WRITE_ATTEMPTS = 4;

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
  artifact: Pick<PipelineDeploymentArtifact, "targetId" | "datasetTarget">,
  dataBranchName: string
): string {
  return artifact.datasetTarget?.resourceId
    ?? stableResourceId("pipeline-output", binding, artifact.targetId, dataBranchName);
}

export function pipelineOutputDatasetTransactionId(
  binding: PipelineProjectBinding, resourceId: string, targetId: string, dataBranchName: string, executionId: string
): string {
  return DATASET_OUTPUT_TRANSACTION_PREFIX + datasetOutputDigest([
    binding.projectId, binding.resourceId, resourceId, targetId, dataBranchName, executionId
  ]);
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

async function upsertCheckpointResource(input: {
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
}): Promise<void> {
  const file = await pipelineOutputArtifactBinaryFile(input.artifact, input.fallbackFileName);
  const existing = await optionalResource(input.projects, input.binding, input.resourceId, input.actor, input.accessOptions);
  const resourceFields = {
    name: input.artifact.datasetName,
    kind: "file",
    resourceType: input.resourceType,
    icon: "panel-table",
    status: "active",
    section: "datasetPreview",
    tags: input.tags,
    metadata: { ...input.metadata, tabularFileSchema: pipelineOutputFileSchema(input.artifact, file) }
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
    || existing.metadata?.[input.ownershipMetadataKey] !== input.ownershipKey) {
    throw persistenceError(`pipeline output resource ${input.resourceId} is owned by another resource`, 409);
  }
  if (!input.projects.getResource) throw persistenceError("pipeline output refresh service is unavailable", 503);
  if (!input.projects.replaceResourceFiles) {
    throw persistenceError("pipeline output replacement service is unavailable", 503);
  }
  await input.projects.replaceResourceFiles(input.binding.projectId, input.resourceId, {
    ...input.accessOptions,
    actor: input.actor,
    expectedUpdatedAt: existing.updatedAt,
    files: [file]
  });
  const refreshed = await input.projects.getResource(input.binding.projectId, input.resourceId, {
    ...input.accessOptions,
    actor: input.actor
  });
  await input.projects.updateResource(input.binding.projectId, input.resourceId, {
    ...input.accessOptions,
    ...resourceFields,
    fileCount: 1,
    fileNames: [file.fileName],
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
      await upsertCheckpointResource({
        projects,
        binding,
        artifact,
        actor,
        accessOptions: pipelineDatasetAccess(accessOptions, binding, resourceId, "output", PIPELINE_CHECKPOINT_RESOURCE_TYPE),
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

type PreparedDatasetOutput = {
  requestSha256: string;
  resourceUpdatedAt: string | undefined;
  transactionId: string | undefined;
  writePlan: PipelineOutputWritePlan;
};

function datasetOutputArtifacts(artifacts: PipelineDeploymentArtifact[]): PipelineDeploymentArtifact[] {
  return artifacts.filter((artifact) => (artifact.nodeKind === "output" || artifact.nodeKind === "localOutput")
    && !artifact.mediaSetOutput && !artifact.virtualTableOutput);
}

export async function preparePipelineOutputDatasetWrites(
  projects: PlatformProjectService,
  binding: PipelineProjectBinding,
  artifacts: PipelineDeploymentArtifact[],
  actor: string,
  executionId: string,
  accessOptions: PlatformProjectAccessOptions,
  dataBranchName: string,
  pipelineBranchName: string
): Promise<Map<string, PreparedDatasetOutput>> {
  const preparedWrites = new Map<string, PreparedDatasetOutput>();
  await mapWithConcurrency(datasetOutputArtifacts(artifacts).filter(datasetOutputNeedsHistory),
    PIPELINE_OUTPUT_DATASET_PERSISTENCE_CONCURRENCY, (artifact) => persistDatasetOutput({
      projects, binding, artifact, actor, executionId, accessOptions, dataBranchName, pipelineBranchName,
      capturePreparation: (prepared) => preparedWrites.set(artifact.targetId, prepared)
    }));
  return preparedWrites;
}

export async function persistPipelineOutputDatasetArtifacts(
  projects: PlatformProjectService,
  binding: PipelineProjectBinding,
  artifacts: PipelineDeploymentArtifact[],
  actor: string,
  executionId: string,
  accessOptions: PlatformProjectAccessOptions = {},
  dataBranchName = "main",
  pipelineBranchName = dataBranchName,
  preparedWrites?: ReadonlyMap<string, PreparedDatasetOutput>
): Promise<PipelineDeploymentArtifact[]> {
  const resourceIds = new Map<string, string>();
  const persistedArtifacts = new Map<string, PipelineDeploymentArtifact>();
  const selected = datasetOutputArtifacts(artifacts);

  const persisted = await mapWithConcurrency(
    selected,
    PIPELINE_OUTPUT_DATASET_PERSISTENCE_CONCURRENCY,
    async (artifact) => {
      const result = await persistDatasetOutput({ projects, binding, artifact, actor, executionId, accessOptions,
        dataBranchName, pipelineBranchName, prepared: preparedWrites?.get(artifact.targetId) });
      return { targetId: artifact.targetId, resourceId: result.datasetResourceId!, artifact: result };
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

async function persistDatasetOutput(input: {
  projects: PlatformProjectService;
  binding: PipelineProjectBinding;
  artifact: PipelineDeploymentArtifact;
  actor: string;
  executionId: string;
  accessOptions: PlatformProjectAccessOptions;
  dataBranchName: string;
  pipelineBranchName: string;
  prepared?: PreparedDatasetOutput;
  capturePreparation?: (prepared: PreparedDatasetOutput) => void;
}): Promise<PipelineDeploymentArtifact> {
  const { projects, binding, artifact, actor, executionId, dataBranchName, pipelineBranchName } = input;
  if (!executionId.trim()) throw persistenceError("pipeline Dataset output requires an execution id", 400);
  const resourceId = pipelineOutputDatasetResourceId(binding, artifact, dataBranchName);
  const ownershipKey = artifactIdentity(binding, artifact.targetId, dataBranchName);
  const accessOptions = { ...pipelineDatasetAccess(input.accessOptions, binding, resourceId, "output"), actor };
  const planInput = { projects, binding, artifact, resourceId, actor, accessOptions, dataBranchName };
  const transactionId = pipelineOutputDatasetTransactionId(binding, resourceId, artifact.targetId, dataBranchName, executionId);
  const { materializedAt: _materializedAt, rows: inputRows, ...requestArtifact } = artifact;
  const requestSha256 = datasetOutputDigest([pipelineBranchName, requestArtifact, datasetOutputRowsDigest(inputRows)]);
  const readExisting = () => optionalResource(projects, binding, resourceId, actor, accessOptions);
  const owned = (resource: PlatformProjectResourceRecord | null) =>
    resource?.resourceType === PIPELINE_OUTPUT_RESOURCE_TYPE && resource.metadata?.[PIPELINE_OUTPUT_METADATA_KEY] === ownershipKey;
  const prepareTarget = (existing: PlatformProjectResourceRecord) => preparePipelineOutputDatasetTarget({
    ...planInput, existing, ownershipKey, ownershipMetadataKey: PIPELINE_OUTPUT_METADATA_KEY
  });
  const readCommit = async () => {
    const commit = await projects.readPipelineDatasetOutputCommit?.(binding.projectId, resourceId, transactionId, accessOptions);
    if (!commit) return null;
    const existing = await readExisting();
    assertSimulationDatasetBoundary(existing, artifact);
    if (!owned(existing)) throw persistenceError(`pipeline output resource ${resourceId} is owned by another resource`, 409);
    if (artifact.datasetTarget) await prepareTarget(existing!);
    return replayDatasetOutput({ ...planInput, existing }, commit, requestSha256);
  };

  for (let attempt = 1; ; attempt++) {
    // Read the resource revision before checking for a receipt. A concurrent commit
    // after both reads will invalidate this revision in the atomic batch.
    const existing = await readExisting();
    assertSimulationDatasetBoundary(existing, artifact);
    if (existing && isScheduledPipelineOutputAccess(accessOptions) && !owned(existing)) {
      throw persistenceError("Scheduled Pipeline builds cannot claim a Dataset owned by another output", 403);
    }
    if (artifact.datasetTarget && !existing) throw persistenceError(`pipeline output target ${resourceId} was not found`, 404);
    if (existing && !artifact.datasetTarget && !owned(existing)) {
      throw persistenceError(`pipeline output resource ${resourceId} is owned by another resource`, 409);
    }
    const committed = await readCommit();
    if (committed) return committed;

    let plannedHead: Awaited<ReturnType<typeof readDatasetFileHead>> = null;
    try {
      const preparedTarget = artifact.datasetTarget
        ? await prepareTarget(existing!)
        : { artifact, claimRequested: false, metadata: existing?.metadata ?? {} };
      const head = existing ? await readDatasetFileHead(planInput) : null;
      plannedHead = head;
      const previous = preparedTarget.claimRequested ? null : existing;
      if (previous) await assertDatasetFileHead({ ...planInput, existing: previous }, head, executionId);
      const previousTransactionId = previous && datasetOutputNeedsHistory(preparedTarget.artifact) ? head?.transactionId : undefined;
      const prepared = input.prepared;
      // A changed resource or file head needs a new plan before the commit can proceed.
      const writePlan = prepared?.requestSha256 === requestSha256
        && prepared.resourceUpdatedAt === existing?.updatedAt && prepared.transactionId === head?.transactionId
        ? prepared.writePlan
        : await preparePipelineOutputDatasetWrite({
          ...planInput,
          projects: previousTransactionId ? datasetHistoryAtTransaction(projects, previousTransactionId) : projects,
          artifact: preparedTarget.artifact,
          existing: previous
        });
      if (previousTransactionId && writePlan.artifact.outputContract?.writeResult?.previousRowCount
        !== (previous?.metadata?.pipelineOutput as { rowCount?: number } | undefined)?.rowCount) {
        throw new PlatformPersistenceConflictError("Pipeline Dataset historical rows differ from committed resource metadata");
      }
      if (artifact.simulation) assertSimulationRows(writePlan.artifact, artifact.simulation.simulationId);
      const persisted = { ...writePlan.artifact, datasetResourceId: resourceId };
      if (input.capturePreparation) {
        input.capturePreparation({ requestSha256, resourceUpdatedAt: existing?.updatedAt,
          transactionId: head?.transactionId, writePlan });
        return persisted;
      }
      const { transactionType, fileArtifact } = writePlan;
      const suffix = transactionType === "APPEND" ? `-append-${artifact.materializedAt.replaceAll(/[:.]/g, "-")}` : "";
      const file = await pipelineOutputArtifactBinaryFile(fileArtifact, "pipeline-output", suffix);
      const { rows, ...result } = persisted;
      const commit: PipelineDatasetOutputCommitEvidence = {
        transactionId, requestSha256, result, rowsSha256: datasetOutputRowsDigest(rows), previousTransactionId
      };
      const metadata = {
        ...preparedTarget.metadata,
        source: "pipeline-output",
        datasetId: resourceId,
        ...(result.simulation ? { dataClass: "synthetic", simulationId: result.simulation.simulationId } : {}),
        [PIPELINE_OUTPUT_METADATA_KEY]: ownershipKey,
        pipelineOutput: {
          version: 1,
          pipelineResourceId: binding.resourceId,
          pipelineBranchName,
          dataBranchName,
          outputId: artifact.targetId,
          executionId,
          materializedAt: result.materializedAt,
          rowCount: result.rowCount,
          columns: result.columns,
          ...(result.simulation ? { simulation: result.simulation } : {}),
          ...(result.outputContract ? { outputContract: result.outputContract } : {}),
          ...(result.defaultWriteModeEvidence ? { defaultWriteModeEvidence: result.defaultWriteModeEvidence } : {}),
          ...(result.datasetTarget ? { datasetTarget: result.datasetTarget } : {}),
          ...(result.ontologyOutput ? { ontologyOutput: result.ontologyOutput } : {}),
          ...(result.objectEditHistoryCoverage ? { objectEditHistoryCoverage: result.objectEditHistoryCoverage } : {}),
          provenance: result.provenance
        },
        rowCount: result.rowCount,
        columns: result.columns.map((column) => column.key),
        tabularFileSchema: pipelineOutputFileSchema(fileArtifact, file)
      };
      const tags = ["dataset", "pipeline-output", ...(result.simulation ? ["synthetic", "simulation"] : [])];
      if (!existing) {
        await projects.createResource(binding.projectId, {
          ...accessOptions,
          resourceId,
          name: result.datasetName,
          kind: "file",
          resourceType: PIPELINE_OUTPUT_RESOURCE_TYPE,
          icon: "panel-table",
          status: "active",
          section: "datasetPreview",
          tags,
          metadata,
          fileCount: 1,
          fileNames: [file.fileName],
          files: [file],
          ...(projects.readPipelineDatasetOutputCommit ? { [PIPELINE_DATASET_OUTPUT_COMMIT]: commit } : {})
        });
      } else {
        if (!projects.commitPipelineDatasetOutputFiles || !projects.readPipelineDatasetOutputCommit) {
          throw persistenceError("pipeline output requires atomic Dataset persistence and receipt lookup", 503);
        }
        await projects.commitPipelineDatasetOutputFiles(binding.projectId, resourceId, {
          ...accessOptions,
          expectedUpdatedAt: existing.updatedAt,
          ...(head ? { expectedFileHead: head } : {}),
          name: result.datasetName,
          tags,
          metadata,
          file,
          commit,
          transactionType
        });
      }
      return persisted;
    } catch (error) {
      // A failed response can follow a committed batch. Only its durable receipt
      // can turn that response into success.
      const recovered = await readCommit();
      if (recovered) return recovered;
      if (!(error instanceof PlatformPersistenceConflictError) || attempt >= DATASET_OUTPUT_WRITE_ATTEMPTS) throw error;
      const current = await readExisting();
      if (current?.updatedAt !== existing?.updatedAt) continue;
      if (current && plannedHead) {
        const currentHead = await readDatasetFileHead(planInput);
        if (currentHead?.transactionId !== plannedHead.transactionId) continue;
      }
      throw error;
    }
  }
}
