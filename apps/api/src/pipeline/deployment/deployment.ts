import {
  pipelineNodeUpstreamSyncIds as localOutputUpstreamSyncIds,
  pipelineLocalUploadNodeParts as localUploadNodeParts,
  pipelineUpstreamNodeIds,
  pipelineWorkspaceInputIds
} from "./pipeline_dependencies.js";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  isPipelineJsonInputFile,
  parsePipelineDelimitedInput,
  parsePipelineJsonInput,
  PipelineDelimitedInputError,
  pipelineJsonInputCell
} from "#shared/pipeline";
import type {
  PipelineBatchComputeProfile,
  PipelineDatasetReference,
  PipelineDeploymentArtifact,
  PipelineDeploymentScope,
  PipelineGraphNode,
  PipelineLocalFilePreview,
  PipelinePreviewColumn,
  PipelineWorkspaceState
} from "#shared/pipeline";
import type { PlatformProjectResourceFileRecord } from "#shared/projects";
import type { DataConnectionRegistryResponse, DataConnectionSecurityMarkings } from "#shared/data-connection";
import type {
  PlatformDataConnectionService,
  PlatformModelStudioService
} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformOntologyService} from "../../core/runtime/platform_runtime_services.js";
import {materializeObjectEditHistoryOutput} from "../outputs/object_edit_history_output.js";
import type { DataConnectionMirrorDatasetPersistence } from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { propagatedProjectAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import { graphFromRegistry } from "../core/graph.js";
import { pipelineCatalogAccess, pipelineDatasetAccess } from "../core/pipeline_dataset_access.js";
import { buildPipelinePreview } from "../preview/preview.js";
import {
  buildPipelineIncrementalWriteWindow,
  pipelineDefaultWriteModeEvidence,
  pipelineIncrementalEvents,
  type PipelineIncrementalWriteWindow
} from "./default_write_mode_evidence.js";
import { materializePipelineMediaSetArtifact } from "../outputs/media_set_deployment_artifact.js";
import { requirePipelineVirtualTableOutputRuntime } from "../outputs/virtual_table_output.js";
import { materializePipelineJobGroupOutputs } from "./deployment_job_group_executor.js";
import {
  createPipelineTabularMaterializer,
  pipelineWorkspaceCombinations,
  type PipelineTabularMaterialization
} from "./tabular_transform_materialization.js";

interface PipelineDeploymentExecutionOptions {
  dataConnection: PlatformDataConnectionService;
  mirrorDataset?: DataConnectionMirrorDatasetPersistence;
  modelStudio?: PlatformModelStudioService;
  projects?: PlatformProjectService;
  ontology?: Pick<PlatformOntologyService,"registry">;
  namespace: string;
  executionId?: string;
}

type PipelineDeploymentFilters = PlatformProjectContextFilters & DataConnectionProjectScope;

export interface PipelineDeploymentExecution {
  executionId: string;
  startedAt: string;
  durationMs: number;
  scope: PipelineDeploymentScope;
  artifacts: PipelineDeploymentArtifact[];
}

type PipelineDeploymentError = Error & { status?: number };

interface LocalOutputMaterialization extends Omit<PipelineTabularMaterialization, "columns"> {
  columns?: PipelinePreviewColumn[];
  objectEditHistoryCoverage?: PipelineDeploymentArtifact["objectEditHistoryCoverage"];
}

interface DirectSyncMaterialization extends LocalOutputMaterialization {
  deltaMaterialized: boolean;
}

interface DirectSyncMaterializationAttempt {
  materialization?: DirectSyncMaterialization;
  diagnostics: string[];
}

export interface PipelineDeploymentJobGroup {
  id: string;
  name: string;
  outputIds: string[];
  computeProfile: PipelineBatchComputeProfile;
}

export interface PipelineDeploymentCheckpoint {
  transformId: string;
  strategy: NonNullable<PipelineWorkspaceState["localTransforms"][number]["checkpoint"]>["strategy"];
  jobGroupIds: string[];
  outputIds: string[];
}

/**
 * Pipeline Builder job groups inherit security markings from every input in
 * the group, including inputs that are not directly connected to a given
 * output. The output materializers already carry the markings for their own
 * upstream paths; this pass promotes the union across all outputs in the
 * group before the artifacts are persisted.
 */
export function applyPipelineJobGroupSecurityInheritance(
  artifacts: PipelineDeploymentArtifact[],
  jobGroup: PipelineDeploymentJobGroup
): PipelineDeploymentArtifact[] {
  const outputIds = new Set(jobGroup.outputIds);
  const groupArtifacts = artifacts.filter((artifact) => outputIds.has(artifact.targetId));
  if (groupArtifacts.length < 2) return artifacts;

  const groupSecurity = mergedSecurityMarkings(undefined, groupArtifacts.map((artifact) =>
    artifact.provenance.security
  ));
  return artifacts.map((artifact) => {
    if (!outputIds.has(artifact.targetId)) return artifact;
    const inheritedMarkings = groupSecurity.markings.filter((marking) =>
      !artifact.provenance.security.markings.includes(marking)
    );
    const security = mergedSecurityMarkings(groupSecurity, [artifact.provenance.security]);
    return {
      ...artifact,
      provenance: {
        ...artifact.provenance,
        security,
        diagnostics: inheritedMarkings.length
          ? [
              ...artifact.provenance.diagnostics,
              `Job group ${jobGroup.name} inherited security markings across outputs: ${inheritedMarkings.join(", ")}.`
            ]
          : artifact.provenance.diagnostics
      }
    };
  });
}

function deploymentError(message: string, status = 422): PipelineDeploymentError {
  const error = new Error(message) as PipelineDeploymentError;
  error.status = status;
  return error;
}

function uniqueIds(values: string[] | undefined): string[] {
  return [...new Set((values ?? []).filter(Boolean))];
}

export function pipelineDeploymentJobGroups(
  workspace: PipelineWorkspaceState,
  outputIds: string[]
): PipelineDeploymentJobGroup[] {
  const selectedOutputIds = new Set(outputIds);
  const assignedOutputIds = new Set<string>();
  const defaultProfile = workspace.buildSettings?.computeProfile ?? "medium";
  const groups: PipelineDeploymentJobGroup[] = [];
  for (const group of workspace.buildSettings?.jobGroups ?? []) {
    const groupOutputIds = group.outputIds.filter((outputId) => selectedOutputIds.has(outputId));
    if (!groupOutputIds.length) continue;
    for (const outputId of groupOutputIds) {
      if (assignedOutputIds.has(outputId)) {
        throw deploymentError(`pipeline output ${outputId} belongs to more than one job group`, 400);
      }
      assignedOutputIds.add(outputId);
    }
    groups.push({
      id: group.id,
      name: group.name,
      outputIds: groupOutputIds,
      computeProfile: group.computeProfile ?? defaultProfile
    });
  }
  for (const outputId of outputIds) {
    if (assignedOutputIds.has(outputId)) continue;
    groups.push({
      id: `${outputId}:default`,
      name: outputId,
      outputIds: [outputId],
      computeProfile: defaultProfile
    });
  }
  return groups;
}

export function pipelineDeploymentCheckpoints(
  workspace: PipelineWorkspaceState,
  jobGroups: PipelineDeploymentJobGroup[]
): PipelineDeploymentCheckpoint[] {
  const outputIdsByCheckpoint = new Map<string, string[]>();
  for (const transform of workspace.localTransforms) {
    if (transform.checkpoint) outputIdsByCheckpoint.set(transform.id, []);
  }
  if (!outputIdsByCheckpoint.size) return [];

  const inputIdsByNode = pipelineWorkspaceInputIds(workspace);
  for (const output of workspace.localOutputs) {
    for (const nodeId of pipelineUpstreamNodeIds(inputIdsByNode, output.sourceNodeId)) {
      outputIdsByCheckpoint.get(nodeId)?.push(output.id);
    }
  }
  return workspace.localTransforms.flatMap((transform) => {
    if (!transform.checkpoint) return [];
    const outputIds = outputIdsByCheckpoint.get(transform.id)!;
    const outputIdSet = new Set(outputIds);
    const jobGroupIds = jobGroups
      .filter((group) => group.outputIds.some((outputId) => outputIdSet.has(outputId)))
      .map((group) => group.id);
    return jobGroupIds.length ? [{
      transformId: transform.id,
      strategy: transform.checkpoint.strategy,
      jobGroupIds,
      outputIds
    }] : [];
  });
}

async function materializeCheckpointRows(
  rows: string[][],
  strategy: PipelineDeploymentCheckpoint["strategy"]
): Promise<string[][]> {
  if (strategy !== "shortTermDisk") return rows.map((row) => [...row]);
  const directory = await mkdtemp(join(tmpdir(), "foundry-pipeline-checkpoint-"));
  const filePath = join(directory, "rows.json");
  try {
    await writeFile(filePath, JSON.stringify(rows), "utf8");
    return JSON.parse(await readFile(filePath, "utf8")) as string[][];
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function materializePipelineCheckpoint(
  workspace: PipelineWorkspaceState,
  checkpoint: PipelineDeploymentCheckpoint,
  jobGroup: PipelineDeploymentJobGroup,
  registry: DataConnectionRegistryResponse,
  materializedAt: string,
  materializeNode: ReturnType<typeof createPipelineTabularMaterializer>
): Promise<{
  artifact?: PipelineDeploymentArtifact;
  diagnostic: string;
}> {
  const transform = workspace.localTransforms.find((candidate) => candidate.id === checkpoint.transformId);
  if (!transform || transform.preview.kind !== "tabular") {
    throw deploymentError(`pipeline checkpoint ${checkpoint.transformId} is not a materializable tabular transform`, 400);
  }
  const result = await materializeNode(transform.id);
  const rows = await materializeCheckpointRows(result.rows, checkpoint.strategy);
  const upstreamSyncIds = localOutputUpstreamSyncIds(workspace, transform.sourceNodeId);
  const upstreamSources = sourceContractsForSyncIds(registry, upstreamSyncIds);
  const diagnostic = `Checkpoint ${transform.id} materialized with ${checkpoint.strategy} for job group ${jobGroup.name}.`;
  if (checkpoint.strategy !== "outputData") return { diagnostic };
  return {
    diagnostic,
    artifact: {
      targetId: transform.id,
      nodeKind: "checkpoint",
      checkpoint: {
        strategy: checkpoint.strategy,
        jobGroupIds: checkpoint.jobGroupIds
      },
      datasetName: `${transform.label} checkpoint`,
      materializedAt,
      rowCount: rows.length,
      columns: result.columns,
      rows,
      provenance: {
        provider: "pipeline_checkpoint_output_data",
        sourceIds: uniqueIds([...upstreamSources.map((source) => source.id), ...result.sourceIds]),
        syncIds: uniqueIds([...upstreamSyncIds, ...(result.syncIds ?? [])]),
        security: mergedSecurityMarkings(result.security, upstreamSources.map((source) => source.security)),
        ...(result.inputDatasetFiles?.length ? { inputDatasetFiles: result.inputDatasetFiles } : {}),
        diagnostics: [...result.diagnostics, diagnostic]
      }
    }
  };
}

async function deploymentArtifactFromLocalOutput(
  workspace: PipelineWorkspaceState,
  output: PipelineWorkspaceState["localOutputs"][number],
  registry: DataConnectionRegistryResponse,
  scope: PipelineDeploymentFilters,
  options: PipelineDeploymentExecutionOptions,
  materializedAt: string,
  incrementalWindow: PipelineIncrementalWriteWindow,
  materializeNode: ReturnType<typeof createPipelineTabularMaterializer>
): Promise<PipelineDeploymentArtifact> {
  const virtualTable = output.virtualTableOutput
    ? requirePipelineVirtualTableOutputRuntime(output, registry)
    : undefined;
  if (output.mediaSetOutput) {
    const projectId = scope.projectId?.trim();
    const access = pipelineDeploymentProjectAccess(scope);
    if (!projectId || !access || !options.projects) {
      throw deploymentError(`media set output ${output.id} requires verified project file access`, 403);
    }
    return materializePipelineMediaSetArtifact({
      access,
      materializedAt,
      output,
      projectId,
      projects: options.projects,
      workspace
    });
  }
  if (output.preview.kind !== "tabular") {
    throw deploymentError(`pipeline output ${output.id} is not a materializable tabular output`);
  }
  const directSyncMaterialization = await materializeDirectSyncOutput(
    workspace,
    output,
    scope,
    options,
    incrementalWindow
  );
  const fullMaterialization = directSyncMaterialization.materialization
    ?? await fullLocalOutputMaterialization(workspace, output, scope, options, materializeNode);
  const datasetReference = output.preview.datasetReference;
  const mappingProvenance = output.materializationProvenance;
  const upstreamSyncIds = localOutputUpstreamSyncIds(workspace, output.sourceNodeId);
  const upstreamSources = sourceContractsForSyncIds(registry, upstreamSyncIds);
  const sourceIds = uniqueIds([
    ...(mappingProvenance?.sourceIds ?? []),
    ...upstreamSources.map((source) => source.id),
    ...fullMaterialization.sourceIds,
    datasetReference?.sourceId,
    datasetReference?.resourceId,
    datasetReference?.datasetId
  ].filter((value): value is string => Boolean(value)));
  const syncIds = uniqueIds([...(mappingProvenance?.syncIds ?? []), ...upstreamSyncIds, ...(fullMaterialization.syncIds ?? [])]);
  const incrementalEvidence = pipelineDefaultWriteModeEvidence(
    incrementalWindow,
    syncIds,
    directSyncMaterialization.materialization?.deltaMaterialized === true
  );
  return {
    targetId: output.id,
    nodeKind: "localOutput",
    datasetName: output.targetName || output.preview.datasetName,
    materializedAt,
    rowCount: fullMaterialization.rows.length,
    columns: fullMaterialization.columns ?? output.preview.columns,
    rows: fullMaterialization.rows,
    ...(fullMaterialization.objectEditHistoryCoverage ? {objectEditHistoryCoverage:fullMaterialization.objectEditHistoryCoverage} : {}),
    ...(output.ontologyOutput ? { ontologyOutput: output.ontologyOutput } : {}),
    ...(virtualTable ? { virtualTableOutput: virtualTable.definition } : {}),
    ...(incrementalEvidence ? { defaultWriteModeEvidence: incrementalEvidence } : {}),
    provenance: {
      provider: mappingProvenance?.provider ?? "pipeline_workspace_local_output",
      sourceIds,
      syncIds,
      security: mergedSecurityMarkings(mappingProvenance?.security, [
        ...upstreamSources.map((source) => source.security),
        fullMaterialization.security,
        virtualTable?.source.security
      ]),
      ...(fullMaterialization.inputDatasetFiles?.length ? { inputDatasetFiles: fullMaterialization.inputDatasetFiles } : {}),
      diagnostics: [
        `Materialized from local workspace output ${output.id}.`,
        ...upstreamSources.map((source) => `Resolved governed upstream Source ${source.id} from its sync contract.`),
        ...(virtualTable ? [`Resolved writable Virtual Table Source ${virtualTable.source.id}.`] : []),
        ...directSyncMaterialization.diagnostics,
        ...fullMaterialization.diagnostics,
        ...(mappingProvenance?.snapshotIds.map((snapshotId) => `Governed source snapshot ${snapshotId}.`) ?? []),
        ...(mappingProvenance?.activeViewTransactionIds?.map((transactionId) =>
          `Dataset Kernel governed active-view transaction ${transactionId}.`) ?? []),
        ...(mappingProvenance?.diagnostics ?? []),
        ...(datasetReference
          ? [`Upstream dataset ${datasetReference.datasetId} from project resource ${datasetReference.resourceId ?? "unknown"}.`]
          : [])
      ]
    }
  };
}

async function materializeDirectSyncOutput(
  workspace: PipelineWorkspaceState,
  output: PipelineWorkspaceState["localOutputs"][number],
  scope: PipelineDeploymentFilters,
  options: PipelineDeploymentExecutionOptions,
  incrementalWindow: PipelineIncrementalWriteWindow
): Promise<DirectSyncMaterializationAttempt> {
  const syncId = directSyncId(output.sourceNodeId);
  if (!syncId || output.processLogOutput) return { diagnostics: [] };

  const configuredReadMode = workspace.layout.syncReadModes?.[syncId];
  const incrementalEvents = configuredReadMode === "incremental"
    ? pipelineIncrementalEvents(incrementalWindow, syncId)
    : undefined;
  const storedMappedSnapshot = Boolean(output.materializationProvenance
    && output.preview.rowCount === output.preview.rows.length);
  if (storedMappedSnapshot && incrementalEvents === undefined) return { diagnostics: [] };

  const read = (mode: "snapshot" | "incremental") => buildPipelinePreview(
    options.dataConnection,
    {
      nodeKind: "sync",
      syncId,
      syncReadMode: mode
    },
    scope,
    options.modelStudio,
    {
      mirrorDataset: options.mirrorDataset,
      ...(mode === "incremental" && incrementalEvents
        ? { incrementalEventsBySyncId: new Map([[syncId, incrementalEvents]]) }
        : {}),
      namespace: options.namespace,
      purpose: "materialization"
    }
  );
  let readMode: "snapshot" | "incremental" = incrementalEvents === undefined ? "snapshot" : "incremental";
  let preview = await read(readMode);
  const diagnostics: string[] = [];
  if (readMode === "incremental" && !pipelineOutputSchemaMatchesInput(output.preview.columns, preview.columns)) {
    diagnostics.push(`Direct sync ${syncId} schema differs from local output ${output.id}; incremental append is disabled.`);
    if (storedMappedSnapshot) return { diagnostics };
    readMode = "snapshot";
    preview = await read(readMode);
  }
  if (!preview.ok || !preview.provenance.actionable || preview.masked) {
    throw deploymentError(
      `pipeline output ${output.id} requires a complete governed ${readMode} from sync ${syncId}: ${preview.provenance.diagnostics.join(" ")}`,
      422
    );
  }
  if (preview.rows.length !== preview.rowCount) {
    throw deploymentError(`pipeline output ${output.id} received only ${preview.rows.length}/${preview.rowCount} rows from governed sync ${syncId}`, 422);
  }
  let rows = preview.rows;
  if (!pipelineOutputSchemaMatchesInput(output.preview.columns, preview.columns)) {
    const indexByKey = new Map(preview.columns.map((column, index) => [column.key, index]));
    const indexes = output.preview.columns.map(column => indexByKey.get(column.key) ?? -1);
    const columns = indexes.flatMap(index => preview.columns[index] ?? []);
    if (!indexes.length || new Set(indexes).size !== indexes.length || !pipelineOutputSchemaMatchesInput(output.preview.columns, columns)) {
      throw deploymentError(`pipeline output ${output.id} schema changed during the full build; refresh the upstream node and review its output mapping`, 409);
    }
    rows = rows.map(row => indexes.map(index => row[index]!));
  }
  return {
    materialization: {
      rows,
      sourceIds: preview.provenance.sourceIds,
      syncIds: preview.provenance.syncIds,
      security: preview.provenance.security,
      diagnostics: [
        `Materialized local output ${output.id} from governed sync ${syncId} in ${readMode} mode.`,
        ...preview.provenance.diagnostics
      ],
      deltaMaterialized: readMode === "incremental"
    },
    diagnostics
  };
}

function directSyncId(nodeId: string): string | undefined {
  return nodeId.startsWith("sync:") ? nodeId.slice("sync:".length).trim() || undefined : undefined;
}

function pipelineOutputSchemaMatchesInput(
  outputColumns: PipelinePreviewColumn[],
  inputColumns: PipelinePreviewColumn[]
): boolean {
  if (outputColumns.length !== inputColumns.length) return false;
  return outputColumns.every((column, index) => {
    const inputColumn = inputColumns[index];
    if (!inputColumn || column.key !== inputColumn.key || column.type !== inputColumn.type) return false;
    if (column.sourceField && inputColumn.sourceField && column.sourceField !== inputColumn.sourceField) return false;
    return true;
  });
}

function sourceContractsForSyncIds(
  registry: DataConnectionRegistryResponse,
  syncIds: string[]
): DataConnectionRegistryResponse["sources"] {
  const sourceIds = new Set(registry.syncs
    .filter((sync) => syncIds.includes(sync.id))
    .map((sync) => sync.sourceId));
  return registry.sources.filter((source) => sourceIds.has(source.id));
}

function mergedSecurityMarkings(
  primary: DataConnectionSecurityMarkings | undefined,
  upstream: Array<DataConnectionSecurityMarkings | undefined>
): DataConnectionSecurityMarkings {
  const policyIds = uniqueIds([primary?.policyId, ...upstream.map((security) => security?.policyId)]
    .filter((value): value is string => Boolean(value)));
  return {
    ...(policyIds.length === 1 ? { policyId: policyIds[0] } : {}),
    markings: uniqueIds([
      ...(primary?.markings ?? []),
      ...upstream.flatMap((security) => security?.markings ?? [])
    ])
  };
}


async function fullLocalOutputMaterialization(
  workspace: PipelineWorkspaceState,
  output: PipelineWorkspaceState["localOutputs"][number],
  scope: PipelineDeploymentFilters,
  options: PipelineDeploymentExecutionOptions,
  materializeNode: ReturnType<typeof createPipelineTabularMaterializer>
): Promise<LocalOutputMaterialization> {
  if (output.processLogOutput) {
    return fullProcessLogOutputMaterialization(workspace, output, scope, options);
  }
  const sourceNodeId = output.sourceNodeId;
  const transform = workspace.localTransforms.find((candidate) => candidate.id === sourceNodeId);
  const isRelational = /^(?:local-)?(?:join|union):/u.test(sourceNodeId)
    || workspace.localJoins.some((join) => join.id === sourceNodeId)
    || workspace.localUnions?.some((union) => union.id === sourceNodeId);
  if (transform || isRelational) {
    const result = await materializeNode(sourceNodeId);
    const expectedKeys = output.preview.columns.map(column => column.key);
    const schemaMatches = isRelational
      ? pipelineOutputSchemaMatchesInput(output.preview.columns, result.columns)
      : result.columns.length === expectedKeys.length
        && result.columns.every((column, index) => column.key === expectedKeys[index]);
    if (schemaMatches) return result;
    if (transform && !transform.steps.length) {
      // Older passthrough outputs saved a projection. Apply it to authoritative rows.
      const upstreamIndexes = new Map(result.columns.map((column, index) => [column.key, index]));
      const projection = expectedKeys.map(key => upstreamIndexes.get(key) ?? -1);
      if (projection.length && projection.every(index => index >= 0) && new Set(projection).size === projection.length) {
        return { ...result, columns: projection.map(index => result.columns[index]!),
          rows: result.rows.map(row => projection.map(index => row[index]!)) };
      }
    }
    throw deploymentError(`pipeline output ${output.id} schema changed during the full build; refresh the upstream node and review its output mapping`, 409);
  }
  const input = localUploadSource(workspace, output.sourceNodeId);
  const uploadPreview = input?.preview;
  const usesProjectFile = uploadPreview?.kind === "tabular" && isTabularUploadFile(
    uploadPreview.datasetReference?.fileName ?? input?.sourceDataset?.fileName ?? uploadPreview.fileName,
    uploadPreview.mimeType
  );
  if (output.preview.rowCount === output.preview.rows.length && !usesProjectFile) {
    return { rows: output.preview.rows, sourceIds: [], diagnostics: [] };
  }
  if (output.preview.rowCount < output.preview.rows.length) {
    throw deploymentError(`pipeline output ${output.id} preview row count is smaller than its stored rows`);
  }
  if (!input || uploadPreview?.kind !== "tabular") {
    throw deploymentError(
      `pipeline output ${output.id} contains only ${output.preview.rows.length}/${output.preview.rowCount} rows and its full source cannot be materialized server-side`
    );
  }
  if (uploadPreview.rowCount !== output.preview.rowCount || uploadPreview.columns.length !== output.preview.columns.length) {
    throw deploymentError(`pipeline output ${output.id} no longer matches its uploaded source contract`);
  }
  const result = await materializeLocalUpload(
    workspace, input, scope, options, output.preview.datasetReference
  );
  return {
    rows: result.rows, sourceIds: result.sourceIds, diagnostics: result.diagnostics,
    inputDatasetFiles: result.inputDatasetFiles
  };
}

function localUploadSource(workspace: PipelineWorkspaceState, nodeId: string) {
  const source = localUploadNodeParts(nodeId);
  const upload = source && workspace.localUploads.find((candidate) => candidate.resourceId === source.resourceId);
  const preview = source && upload?.files[source.fileIndex];
  return upload && preview ? { resourceId: upload.resourceId, sourceDataset: upload.sourceDataset, preview } : undefined;
}

function isTabularUploadFile(fileName: string, mimeType?: string): boolean {
  return /\.(?:csv|tsv)$/i.test(fileName) || isPipelineJsonInputFile(fileName, mimeType);
}

async function materializeLocalUpload(
  workspace: PipelineWorkspaceState,
  source: NonNullable<ReturnType<typeof localUploadSource>>,
  scope: PipelineDeploymentFilters,
  options: PipelineDeploymentExecutionOptions,
  fallbackReference?: PipelineDatasetReference
): Promise<PipelineTabularMaterialization> {
  const uploadPreview = source.preview;
  const datasetReference = uploadPreview.datasetReference ?? source.sourceDataset ?? fallbackReference;
  const fileName = datasetReference?.fileName ?? uploadPreview.fileName;
  if (uploadPreview.kind !== "tabular" || !isTabularUploadFile(fileName, uploadPreview.mimeType)) {
    throw deploymentError(`pipeline upload ${fileName} has no executable tabular file reader for this build`);
  }
  const projectId = scope.projectId?.trim();
  let access = pipelineDeploymentProjectAccess(scope);
  if (!projectId || !access || !options.projects) {
    throw deploymentError(`pipeline upload ${fileName} requires verified project file access for full materialization`, 403);
  }
  const projectResourceId = datasetReference?.resourceId?.trim() || source.resourceId;
  access = pipelineDatasetAccess(access, workspace.projectBinding, projectResourceId, "input");
  const listed = await options.projects.listResourceFiles(projectId, projectResourceId, access);
  const sourceFile = resolveLocalUploadSourceFile(listed.items, uploadPreview, datasetReference);
  if (!sourceFile) {
    throw deploymentError(`pipeline upload source file ${fileName} was not found`);
  }
  if (!isTabularUploadFile(sourceFile.fileName, sourceFile.mimeType)) {
    throw deploymentError(`pipeline upload ${sourceFile.fileName} no longer uses a supported tabular format`, 409);
  }
  if (datasetReference?.fileSha256 && datasetReference.fileSha256 !== sourceFile.sha256) {
    throw deploymentError(`pipeline upload ${fileName} source file checksum changed; reload the governed dataset before deploying`, 409);
  }
  const content = await options.projects.readResourceFile(projectId, projectResourceId, sourceFile.fileId, access);
  const sha256 = createHash("sha256").update(content.content).digest("hex");
  if (/^[a-f0-9]{64}$/i.test(sourceFile.sha256) && sha256 !== sourceFile.sha256.toLowerCase()) {
    throw deploymentError(`pipeline upload ${fileName} content changed after it was listed`, 409);
  }
  const text = content.content.toString("utf8");
  const labels = uploadPreview.columns.map((column) => column.label);
  const rows = /\.(?:csv|tsv)$/i.test(sourceFile.fileName)
    ? parseDelimitedFileRows(text, sourceFile.fileName, labels.length, labels)
    : parseJsonUploadRows(text, sourceFile.fileName, labels, uploadPreview.recordPath);
  if (rows.length !== uploadPreview.rowCount) {
    throw deploymentError(
      `pipeline upload ${fileName} full source row count changed: expected ${uploadPreview.rowCount}, received ${rows.length}`
    );
  }
  return {
    columns: uploadPreview.columns,
    rows,
    sourceIds: [projectResourceId, sourceFile.fileId],
    inputDatasetFiles: [{ resourceId: projectResourceId, fileId: sourceFile.fileId, sha256 }],
    diagnostics: [
      `Materialized all ${rows.length} rows from verified project file ${sourceFile.fileName}.`,
      `Project file SHA-256 ${sourceFile.sha256}.`
    ]
  };
}

function parseJsonUploadRows(text: string, fileName: string, labels: string[], recordPath?: string): string[][] {
  const input = parsePipelineJsonInput(text, recordPath);
  if (!input) {
    throw deploymentError(`pipeline upload ${fileName} no longer contains a readable JSON table`);
  }
  const fields = new Set(input.records.flatMap((record) => Object.keys(record)));
  if (fields.size !== labels.length || labels.some((label) => !fields.has(label))) {
    throw deploymentError(`pipeline upload ${fileName} fields changed; reload the JSON source before publishing`, 409);
  }
  return input.records.map((record) => labels.map((label) =>
    pipelineJsonInputCell(Object.hasOwn(record, label) ? record[label] : undefined)
  ));
}

async function fullProcessLogOutputMaterialization(
  workspace: PipelineWorkspaceState,
  output: PipelineWorkspaceState["localOutputs"][number],
  scope: PipelineDeploymentFilters,
  options: PipelineDeploymentExecutionOptions
): Promise<{ rows: string[][]; sourceIds: string[]; diagnostics: string[]; objectEditHistoryCoverage?:PipelineDeploymentArtifact["objectEditHistoryCoverage"] }> {
  const contract = output.processLogOutput!;
  const source = localUploadNodeParts(output.sourceNodeId);
  if (!source) throw deploymentError(`Machinery Process Log output ${output.id} requires one project dataset source.`);
  const projectId = scope.projectId?.trim();
  const access = pipelineDeploymentProjectAccess(scope);
  if (!projectId || !access || !options.projects) {
    throw deploymentError(`Machinery Process Log output ${output.id} requires verified project file access.`, 403);
  }
  const upload = workspace.localUploads.find((candidate) => candidate.resourceId === source.resourceId);
  const preview = upload?.files[source.fileIndex];
  if (!upload || !preview || preview.kind !== "tabular") {
    throw deploymentError(`Machinery Process Log output ${output.id} references an unavailable tabular dataset.`);
  }
  const reference = preview.datasetReference ?? upload.sourceDataset;
  const projectResourceId = reference?.resourceId?.trim() || upload.resourceId;
  const inputAccess = pipelineDatasetAccess(access, workspace.projectBinding, projectResourceId, "input");
  if(contract.kind==="object_edit_history"){
    if(!options.ontology)throw deploymentError("Object journal builds require the current published Ontology registry",503);
    return materializeObjectEditHistoryOutput({projectId,sourceResourceId:projectResourceId,
      output,access:inputAccess,projects:options.projects,ontology:options.ontology});
  }
  const inputIndexes = new Map(preview.columns.map((column, index) => [column.key, index]));
  for (const key of [contract.processIdColumnKey, contract.stateColumnKey, contract.timestampColumnKey]) {
    if (!inputIndexes.has(key)) throw deploymentError(`Machinery changelog column '${key}' is unavailable.`);
  }
  if (contract.isDeletedColumnKey && !inputIndexes.has(contract.isDeletedColumnKey)) {
    throw deploymentError(`Machinery changelog column '${contract.isDeletedColumnKey}' is unavailable.`);
  }
  const listed = await options.projects.listResourceFiles(projectId, projectResourceId, inputAccess);
  const sourceFile = resolveLocalUploadSourceFile(listed.items, preview, reference);
  if (!sourceFile) throw deploymentError(`Machinery changelog source file for ${projectResourceId} was not found.`);
  const content = await options.projects.readResourceFile(projectId, projectResourceId, sourceFile.fileId, inputAccess);
  const sourceRows = parseDelimitedFileRows(content.content.toString("utf8"), sourceFile.fileName, preview.columns.length);
  const processIdIndex = inputIndexes.get(contract.processIdColumnKey)!;
  const stateIndex = inputIndexes.get(contract.stateColumnKey)!;
  const timestampIndex = inputIndexes.get(contract.timestampColumnKey)!;
  const deletedIndex = contract.isDeletedColumnKey
    ? inputIndexes.get(contract.isDeletedColumnKey)
    : undefined;
  const observations = sourceRows.map((row, ordinal) => {
    const processId = row[processIdIndex]?.trim() ?? "";
    const state = row[stateIndex]?.trim() ?? "";
    const timestamp = row[timestampIndex]?.trim() ?? "";
    const timestampMillis = Date.parse(timestamp);
    if (!processId || !state || !timestamp || !Number.isFinite(timestampMillis)) {
      throw deploymentError(`Machinery changelog row ${ordinal + 1} requires non-empty processId, state, and timestamp.`);
    }
    return {
      processId,
      state,
      timestamp,
      timestampMillis,
      deleted: deletedIndex === undefined ? false : booleanCell(row[deletedIndex]),
      ordinal
    };
  }).sort((left, right) =>
    left.processId.localeCompare(right.processId)
    || left.timestampMillis - right.timestampMillis
    || left.ordinal - right.ordinal
  );
  const byProcess = new Map<string, typeof observations>();
  for (const observation of observations) {
    const group = byProcess.get(observation.processId) ?? [];
    group.push(observation);
    byProcess.set(observation.processId, group);
  }
  const outputIndexes = new Map(output.preview.columns.map((column, index) => [column.key, index]));
  const requiredOutputKeys = ["logId", "processId", "oldState", "newState", "timestamp"];
  for (const key of requiredOutputKeys) {
    if (!outputIndexes.has(key)) throw deploymentError(`Machinery Process Log output column '${key}' is unavailable.`);
  }
  const rows: string[][] = [];
  for (const [processId, group] of byProcess) {
    const changes = group
      .filter((observation) => !observation.deleted)
      .filter((observation, index, retained) => index === 0 || retained[index - 1]?.state !== observation.state);
    const path: string[] = [];
    for (const [index, change] of changes.entries()) {
      path.push(change.state);
      const next = changes[index + 1];
      const row = Array<string>(output.preview.columns.length).fill("");
      const set = (key: string, value: string) => { row[outputIndexes.get(key)!] = value; };
      set("logId", processLogId(processId, change.timestamp, change.state, change.ordinal));
      set("processId", processId);
      set("oldState", index ? changes[index - 1]!.state : "");
      set("newState", change.state);
      set("timestamp", change.timestamp);
      if (outputIndexes.has("isLatest")) set("isLatest", next ? "false" : "true");
      if (outputIndexes.has("durationMillis")) {
        set("durationMillis", next ? String(next.timestampMillis - change.timestampMillis) : "");
      }
      if (outputIndexes.has("stateDurationMillis")) {
        set("stateDurationMillis", next ? String(next.timestampMillis - change.timestampMillis) : "");
      }
      if (outputIndexes.has("path")) set("path", JSON.stringify(path));
      if (outputIndexes.has("actionTypeRid")) set("actionTypeRid", "");
      if (outputIndexes.has("owningRid")) set("owningRid", contract.owningRid ?? "");
      rows.push(row);
    }
  }
  return {
    rows,
    sourceIds: [projectResourceId, sourceFile.fileId],
    diagnostics: [
      `Computed ${rows.length} Machinery Process Log rows from ${sourceRows.length} ordered changelog observations.`,
      `Read the current governed project dataset file ${sourceFile.fileName}.`
    ]
  };
}

function processLogId(processId: string, timestamp: string, state: string, ordinal: number): string {
  return `process-log-${createHash("sha256")
    .update(`${processId}\u0000${timestamp}\u0000${state}\u0000${ordinal}`)
    .digest("hex")
    .slice(0, 32)}`;
}

function booleanCell(value: string | undefined): boolean {
  return ["true", "1", "yes", "y"].includes((value ?? "").trim().toLocaleLowerCase());
}

function pipelineDeploymentProjectAccess(
  scope: PipelineDeploymentFilters
): PlatformProjectAccessOptions | undefined {
  const actor = scope.actor?.trim();
  if (!actor) return undefined;
  return {
    actor,
    ...(scope.actorGroups?.length ? { actorGroups: scope.actorGroups } : {}),
    ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
    ...(scope.spaceId ? { spaceId: scope.spaceId } : {}),
    ...propagatedProjectAccessElevation(scope)
  };
}

function resolveLocalUploadSourceFile(
  files: PlatformProjectResourceFileRecord[],
  preview: PipelineLocalFilePreview,
  reference: PipelineDatasetReference | undefined
) {
  if (reference?.fileId) return files.find((file) => file.fileId === reference.fileId);
  if (reference?.fileName) return files.find((file) => file.fileName === reference.fileName);
  const previewNameMatch = files.find((file) => file.fileName === preview.fileName);
  if (previewNameMatch) return previewNameMatch;
  const delimited = files.filter((file) => {
    const name = file.fileName.toLowerCase();
    const mime = (file.mimeType ?? "").toLowerCase();
    return name.endsWith(".csv") || name.endsWith(".tsv") || mime.includes("csv") || mime.includes("tab-separated-values");
  });
  if (delimited.length === 1) return delimited[0];
  if (delimited.length > 1) {
    throw deploymentError("pipeline dataset source is ambiguous; reopen the dataset so its exact source file binding is persisted", 409);
  }
  return undefined;
}


function parseDelimitedFileRows(text: string, fileName: string, expectedColumns: number, expectedLabels?: string[]): string[][] {
  try {
    const parsed = parsePipelineDelimitedInput(fileName, text);
    if (parsed.header.length !== expectedColumns) {
      throw deploymentError(`pipeline upload ${fileName} column count changed: expected ${expectedColumns}, received ${parsed.header.length}`);
    }
    if (expectedLabels && parsed.header.some((label, index) => label !== expectedLabels[index])) {
      throw deploymentError(`pipeline upload ${fileName} header changed; reload the source before publishing`, 409);
    }
    return parsed.rows;
  } catch (error) {
    if (error instanceof PipelineDelimitedInputError) throw deploymentError(error.message, 422);
    throw error;
  }
}

async function deploymentArtifactFromGraphNode(
  node: PipelineGraphNode,
  scope: PipelineDeploymentFilters,
  options: PipelineDeploymentExecutionOptions,
  materializedAt: string,
  workspace: PipelineWorkspaceState,
  incrementalWindow: PipelineIncrementalWriteWindow,
  snapshotOnly = false
): Promise<PipelineDeploymentArtifact> {
  if (!node.previewRequest) {
    throw deploymentError(`pipeline ${node.kind} ${node.id} has no executable preview request`);
  }
  const requestedSyncId = node.previewRequest.syncId;
  const syncReadMode = requestedSyncId
    ? snapshotOnly ? "snapshot" : workspace.layout.syncReadModes?.[requestedSyncId]
    : undefined;
  const incrementalEvents = requestedSyncId && syncReadMode === "incremental"
    ? pipelineIncrementalEvents(incrementalWindow, requestedSyncId)
    : undefined;
  const deltaMaterialized = node.previewRequest.nodeKind === "sync" && incrementalEvents !== undefined;
  const preview = await buildPipelinePreview(
    options.dataConnection,
    { ...node.previewRequest, ...(syncReadMode ? { syncReadMode } : {}) },
    scope,
    options.modelStudio,
    {
      mirrorDataset: options.mirrorDataset,
      ...(requestedSyncId && incrementalEvents !== undefined
        ? { incrementalEventsBySyncId: new Map([[requestedSyncId, incrementalEvents]]) }
        : {}),
      namespace: options.namespace,
      purpose: "materialization"
    }
  );
  if (!preview.ok || !preview.provenance.actionable) {
    const diagnostics = preview.provenance.diagnostics.join(" ");
    throw deploymentError(`pipeline ${node.kind} ${node.id} is not actionable${diagnostics ? `: ${diagnostics}` : ""}`);
  }
  if (preview.rows.length !== preview.rowCount) {
    throw deploymentError(
      `pipeline ${node.kind} ${node.id} materialization returned ${preview.rows.length} of ${preview.rowCount} rows`
    );
  }
  if (preview.rows.some((row) => row.length !== preview.columns.length)
    || new Set(preview.columns.map((column) => column.key)).size !== preview.columns.length) {
    throw deploymentError(`pipeline ${node.kind} ${node.id} materialization returned an inconsistent column schema`);
  }
  const incrementalEvidence = pipelineDefaultWriteModeEvidence(
    incrementalWindow,
    preview.provenance.syncIds,
    deltaMaterialized
  );
  return {
    targetId: node.id,
    nodeKind: node.kind === "join" ? "join" : node.kind === "union" ? "union" : "output",
    datasetName: preview.datasetName,
    materializedAt,
    rowCount: preview.rows.length,
    columns: preview.columns,
    rows: preview.rows,
    ...(incrementalEvidence ? { defaultWriteModeEvidence: incrementalEvidence } : {}),
    provenance: {
      provider: preview.provenance.provider,
      sourceIds: preview.provenance.sourceIds,
      syncIds: preview.provenance.syncIds,
      security: preview.provenance.security,
      diagnostics: preview.provenance.diagnostics
    }
  };
}

export async function executePipelineDeployment(
  workspace: PipelineWorkspaceState,
  requestedScope: PipelineDeploymentScope | undefined,
  filters: PipelineDeploymentFilters,
  options: PipelineDeploymentExecutionOptions
): Promise<PipelineDeploymentExecution> {
  const startedAt = new Date().toISOString();
  const startedMs = Date.now();
  const registry = await options.dataConnection.registry(pipelineCatalogAccess(filters, workspace.projectBinding));
  const graph = await graphFromRegistry(
    registry,
    {
      joins: workspace.localJoins,
      unions: workspace.localUnions,
      dataConnectionInputs: workspace.dataConnectionInputs,
      limit: 50
    },
    filters,
    options.modelStudio,
    { mirrorDataset: options.mirrorDataset, namespace: options.namespace }
  );
  const incrementalWindow = await buildPipelineIncrementalWriteWindow({
    dataConnection: options.dataConnection,
    mirrorDataset: options.mirrorDataset,
    namespace: options.namespace,
    previousBuildAt: workspace.deployment?.deployedAt,
    scope: filters,
    syncReadModes: workspace.layout.syncReadModes
  });
  const graphOutputs = graph.nodes.filter((node) => node.kind === "output");
  const graphJoins = graph.nodes.filter((node) => node.kind === "join");
  const graphUnions = graph.nodes.filter((node) => node.kind === "union");
  const localOutputById = new Map(workspace.localOutputs.map((output) => [output.id, output]));
  const graphOutputById = new Map(graphOutputs.map((node) => [node.id, node]));
  const graphJoinById = new Map(graphJoins.map((node) => [node.id, node]));
  const graphUnionById = new Map(graphUnions.map((node) => [node.id, node]));
  const outputIds = uniqueIds(requestedScope
    ? requestedScope.outputIds
    : [...graphOutputById.keys(), ...localOutputById.keys()]);
  const joinIds = uniqueIds(requestedScope
    ? requestedScope.joinIds
    : [...graphJoinById.keys()]);
  const unionIds = uniqueIds(requestedScope
    ? requestedScope.unionIds
    : [...graphUnionById.keys()]);

  if (!outputIds.length && !joinIds.length && !unionIds.length) {
    throw deploymentError("pipeline deploy requires at least one executable output, join, or union");
  }
  for (const outputId of outputIds) {
    if (!graphOutputById.has(outputId) && !localOutputById.has(outputId)) {
      throw deploymentError(`pipeline deploy output ${outputId} was not found in the workspace graph`, 400);
    }
  }
  for (const joinId of joinIds) {
    if (!graphJoinById.has(joinId)) {
      throw deploymentError(`pipeline deploy join ${joinId} was not found in the workspace graph`, 400);
    }
  }
  for (const unionId of unionIds) {
    if (!graphUnionById.has(unionId)) {
      throw deploymentError(`pipeline deploy union ${unionId} was not found in the workspace graph`, 400);
    }
  }

  const materializedAt = new Date().toISOString();
  const graphNodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const workspaceCombinations = pipelineWorkspaceCombinations(workspace, graphNodeById);
  const materializeNode = createPipelineTabularMaterializer(workspace.localTransforms, workspaceCombinations, async (nodeId) => {
    const localUpload = localUploadSource(workspace, nodeId);
    if (localUpload) return materializeLocalUpload(workspace, localUpload, filters, options);
    const node = graphNodeById.get(nodeId);
    if (!node) throw deploymentError(`pipeline input ${nodeId} is unavailable for the full-data build`);
    const artifact = await deploymentArtifactFromGraphNode(
      node, filters, options, materializedAt, workspace, incrementalWindow, true
    );
    return {
      columns: artifact.columns,
      rows: artifact.rows,
      sourceIds: artifact.provenance.sourceIds,
      syncIds: artifact.provenance.syncIds,
      security: artifact.provenance.security,
      inputDatasetFiles: artifact.provenance.inputDatasetFiles,
      diagnostics: artifact.provenance.diagnostics
    };
  });
  async function materializeCombinationArtifact(node: PipelineGraphNode): Promise<PipelineDeploymentArtifact> {
    const combination = workspaceCombinations.get(node.id);
    if (!combination) return deploymentArtifactFromGraphNode(node, filters, options, materializedAt, workspace, incrementalWindow);
    const table = await materializeNode(node.id);
    return {
      targetId: node.id,
      nodeKind: combination.kind,
      datasetName: combination.record.label,
      materializedAt,
      rowCount: table.rows.length,
      columns: table.columns,
      rows: table.rows,
      provenance: {
        provider: combination.kind === "join" ? "derived_join_preview" : "derived_union_preview",
        sourceIds: table.sourceIds,
        syncIds: table.syncIds ?? [],
        security: table.security ?? { markings: [] },
        ...(table.inputDatasetFiles?.length ? { inputDatasetFiles: table.inputDatasetFiles } : {}),
        diagnostics: table.diagnostics
      }
    };
  }
  const artifacts: PipelineDeploymentArtifact[] = [];
  const jobGroups = pipelineDeploymentJobGroups(workspace, outputIds);
  const checkpoints = pipelineDeploymentCheckpoints(workspace, jobGroups);
  const persistedCheckpointIds = new Set<string>();
  for (const jobGroup of jobGroups) {
    const groupCheckpointDiagnostics: string[] = [];
    for (const checkpoint of checkpoints.filter((candidate) => candidate.jobGroupIds.includes(jobGroup.id))) {
      const materialized = await materializePipelineCheckpoint(
        workspace,
        checkpoint,
        jobGroup,
        registry,
        materializedAt,
        materializeNode
      );
      groupCheckpointDiagnostics.push(materialized.diagnostic);
      if (materialized.artifact && !persistedCheckpointIds.has(checkpoint.transformId)) {
        artifacts.push(materialized.artifact);
        persistedCheckpointIds.add(checkpoint.transformId);
      }
    }
    const groupArtifacts = await materializePipelineJobGroupOutputs(jobGroup.outputIds, async (outputId) => {
      const localOutput = localOutputById.get(outputId);
      const artifact = localOutput
        ? deploymentArtifactFromLocalOutput(
          workspace, localOutput, registry, filters, options, materializedAt, incrementalWindow, materializeNode
        )
        : deploymentArtifactFromGraphNode(
          graphOutputById.get(outputId)!,
          filters,
          options,
          materializedAt,
          workspace,
          incrementalWindow
        );
      const resolved = await artifact;
      return {
        ...resolved,
        provenance: {
          ...resolved.provenance,
          diagnostics: [...groupCheckpointDiagnostics, ...resolved.provenance.diagnostics]
        }
      };
    });
    artifacts.push(...applyPipelineJobGroupSecurityInheritance(groupArtifacts, jobGroup));
  }
  for (const joinId of joinIds) {
    artifacts.push(await materializeCombinationArtifact(graphJoinById.get(joinId)!));
  }
  for (const unionId of unionIds) {
    artifacts.push(await materializeCombinationArtifact(graphUnionById.get(unionId)!));
  }

  const syncIds = uniqueIds(artifacts.flatMap((artifact) => artifact.provenance.syncIds));
  return {
    executionId: options.executionId ?? randomUUID(),
    startedAt,
    durationMs: Math.max(0, Date.now() - startedMs),
    scope: {
      mode: requestedScope?.mode ?? "allOutputs",
      jobGroups,
      joinCount: joinIds.length,
      joinIds,
      unionCount: unionIds.length,
      unionIds,
      outputCount: outputIds.length,
      outputIds,
      syncCount: syncIds.length,
      syncIds
    },
    artifacts
  };
}
