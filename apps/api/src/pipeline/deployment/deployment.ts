import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import type { DataConnectionMirrorDatasetPersistence } from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/project_context_filtering.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { propagatedProjectAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";
import { buildPipelineGraph } from "../core/graph.js";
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

interface PipelineDeploymentExecutionOptions {
  dataConnection: PlatformDataConnectionService;
  mirrorDataset?: DataConnectionMirrorDatasetPersistence;
  modelStudio?: PlatformModelStudioService;
  projects?: PlatformProjectService;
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

interface DirectSyncMaterialization {
  rows: string[][];
  sourceIds: string[];
  diagnostics: string[];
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

function localNodeDependsOn(
  workspace: PipelineWorkspaceState,
  nodeId: string,
  upstreamNodeId: string,
  visited = new Set<string>()
): boolean {
  if (nodeId === upstreamNodeId) return true;
  if (visited.has(nodeId)) return false;
  visited.add(nodeId);
  const transform = workspace.localTransforms.find((candidate) => candidate.id === nodeId);
  if (transform) return localNodeDependsOn(workspace, transform.sourceNodeId, upstreamNodeId, visited);
  const joinRecord = workspace.localJoins.find((candidate) => candidate.id === nodeId);
  if (joinRecord) return (
    localNodeDependsOn(workspace, joinRecord.leftNodeId, upstreamNodeId, new Set(visited))
    || localNodeDependsOn(workspace, joinRecord.rightNodeId, upstreamNodeId, new Set(visited))
  );
  const unionRecord = workspace.localUnions?.find((candidate) => candidate.id === nodeId);
  return Boolean(unionRecord?.inputNodeIds.some((inputNodeId) =>
    localNodeDependsOn(workspace, inputNodeId, upstreamNodeId, new Set(visited))
  ));
}

export function pipelineDeploymentCheckpoints(
  workspace: PipelineWorkspaceState,
  jobGroups: PipelineDeploymentJobGroup[]
): PipelineDeploymentCheckpoint[] {
  return workspace.localTransforms.flatMap((transform) => {
    if (!transform.checkpoint) return [];
    const outputIds = workspace.localOutputs
      .filter((output) => localNodeDependsOn(workspace, output.sourceNodeId, transform.id))
      .map((output) => output.id);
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
  materializedAt: string
): Promise<{
  artifact?: PipelineDeploymentArtifact;
  diagnostic: string;
}> {
  const transform = workspace.localTransforms.find((candidate) => candidate.id === checkpoint.transformId);
  if (!transform || transform.preview.kind !== "tabular") {
    throw deploymentError(`pipeline checkpoint ${checkpoint.transformId} is not a materializable tabular transform`, 400);
  }
  const rows = await materializeCheckpointRows(transform.preview.rows, checkpoint.strategy);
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
      columns: transform.preview.columns,
      rows,
      provenance: {
        provider: "pipeline_checkpoint_output_data",
        sourceIds: upstreamSources.map((source) => source.id),
        syncIds: upstreamSyncIds,
        security: mergedSecurityMarkings(undefined, upstreamSources.map((source) => source.security)),
        diagnostics: [diagnostic]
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
  incrementalWindow: PipelineIncrementalWriteWindow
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
  const fullMaterialization = directSyncMaterialization.materialization ?? await fullLocalOutputMaterialization(workspace, output, scope, options);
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
  const incrementalEvidence = pipelineDefaultWriteModeEvidence(
    incrementalWindow,
    uniqueIds([...(mappingProvenance?.syncIds ?? []), ...upstreamSyncIds]),
    directSyncMaterialization.materialization?.deltaMaterialized === true
  );
  return {
    targetId: output.id,
    nodeKind: "localOutput",
    datasetName: output.targetName || output.preview.datasetName,
    materializedAt,
    rowCount: fullMaterialization.rows.length,
    columns: output.preview.columns,
    rows: fullMaterialization.rows,
    ...(output.ontologyOutput ? { ontologyOutput: output.ontologyOutput } : {}),
    ...(virtualTable ? { virtualTableOutput: virtualTable.definition } : {}),
    ...(incrementalEvidence ? { defaultWriteModeEvidence: incrementalEvidence } : {}),
    provenance: {
      provider: mappingProvenance?.provider ?? "pipeline_workspace_local_output",
      sourceIds,
      syncIds: uniqueIds([...(mappingProvenance?.syncIds ?? []), ...upstreamSyncIds]),
      security: mergedSecurityMarkings(mappingProvenance?.security, [
        ...upstreamSources.map((source) => source.security),
        virtualTable?.source.security
      ]),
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
  if (!syncId) return { diagnostics: [] };

  const configuredReadMode = workspace.layout.syncReadModes?.[syncId];
  const incrementalEvents = configuredReadMode === "incremental"
    ? pipelineIncrementalEvents(incrementalWindow, syncId)
    : undefined;
  const useIncremental = incrementalEvents !== undefined;
  const needsSnapshotRefresh = output.preview.rowCount > output.preview.rows.length;
  if (!useIncremental && !needsSnapshotRefresh) {
    return {
      diagnostics: configuredReadMode === "incremental"
        ? [`Direct sync ${syncId} has no complete append evidence; retained the stored local output snapshot.`]
        : []
    };
  }

  const readMode = useIncremental ? "incremental" : "snapshot";
  const preview = await buildPipelinePreview(
    options.dataConnection,
    {
      nodeKind: "sync",
      syncId,
      limit: 1_000,
      syncReadMode: readMode
    },
    scope,
    options.modelStudio,
    {
      mirrorDataset: options.mirrorDataset,
      ...(useIncremental
        ? { incrementalEventsBySyncId: new Map([[syncId, incrementalEvents]]) }
        : {}),
      namespace: options.namespace,
      purpose: "materialization"
    }
  );
  if (!preview.ok || !preview.provenance.actionable) {
    return {
      diagnostics: [`Direct sync ${syncId} ${readMode} materialization is unavailable; retained the stored local output snapshot.`]
    };
  }
  if (!pipelineOutputSchemaMatchesSync(output.preview.columns, preview.columns)) {
    return {
      diagnostics: [`Direct sync ${syncId} schema differs from local output ${output.id}; incremental append is disabled for this transformed output.`]
    };
  }
  if (preview.rows.length !== preview.rowCount) {
    return {
      diagnostics: [`Direct sync ${syncId} materialization returned an incomplete row set (${preview.rows.length}/${preview.rowCount}); retained the stored local output snapshot.`]
    };
  }
  return {
    materialization: {
      rows: preview.rows,
      sourceIds: preview.provenance.sourceIds,
      diagnostics: [
        `Materialized local output ${output.id} from governed sync ${syncId} in ${readMode} mode.`,
        ...preview.provenance.diagnostics
      ],
      deltaMaterialized: useIncremental
    },
    diagnostics: []
  };
}

function directSyncId(nodeId: string): string | undefined {
  return nodeId.startsWith("sync:") ? nodeId.slice("sync:".length).trim() || undefined : undefined;
}

function pipelineOutputSchemaMatchesSync(
  outputColumns: PipelinePreviewColumn[],
  syncColumns: PipelinePreviewColumn[]
): boolean {
  if (outputColumns.length !== syncColumns.length) return false;
  return outputColumns.every((column, index) => {
    const syncColumn = syncColumns[index];
    if (!syncColumn || column.key !== syncColumn.key || column.type !== syncColumn.type) return false;
    if (column.sourceField && syncColumn.sourceField && column.sourceField !== syncColumn.sourceField) return false;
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

function localOutputUpstreamSyncIds(
  workspace: PipelineWorkspaceState,
  nodeId: string,
  visited = new Set<string>()
): string[] {
  if (visited.has(nodeId)) return [];
  visited.add(nodeId);

  const transform = workspace.localTransforms.find((candidate) => candidate.id === nodeId);
  if (transform) return localOutputUpstreamSyncIds(workspace, transform.sourceNodeId, visited);
  const join = workspace.localJoins.find((candidate) => candidate.id === nodeId);
  if (join) {
    return uniqueIds([
      ...localOutputUpstreamSyncIds(workspace, join.leftNodeId, visited),
      ...localOutputUpstreamSyncIds(workspace, join.rightNodeId, visited)
    ]);
  }
  const union = workspace.localUnions?.find((candidate) => candidate.id === nodeId);
  if (union) {
    return uniqueIds(union.inputNodeIds.flatMap((inputNodeId) =>
      localOutputUpstreamSyncIds(workspace, inputNodeId, visited)
    ));
  }
  return nodeId.startsWith("sync:") ? [nodeId.slice("sync:".length)] : [];
}

async function fullLocalOutputMaterialization(
  workspace: PipelineWorkspaceState,
  output: PipelineWorkspaceState["localOutputs"][number],
  scope: PipelineDeploymentFilters,
  options: PipelineDeploymentExecutionOptions
): Promise<{ rows: string[][]; sourceIds: string[]; diagnostics: string[] }> {
  if (output.processLogOutput) {
    return fullProcessLogOutputMaterialization(workspace, output, scope, options);
  }
  if (output.preview.rowCount === output.preview.rows.length) {
    return { rows: output.preview.rows, sourceIds: [], diagnostics: [] };
  }
  if (output.preview.rowCount < output.preview.rows.length) {
    throw deploymentError(`pipeline output ${output.id} preview row count is smaller than its stored rows`);
  }
  const source = localUploadNodeParts(output.sourceNodeId);
  if (!source) {
    throw deploymentError(
      `pipeline output ${output.id} contains only ${output.preview.rows.length}/${output.preview.rowCount} rows and its full source cannot be materialized server-side`
    );
  }
  const projectId = scope.projectId?.trim();
  const access = pipelineDeploymentProjectAccess(scope);
  if (!projectId || !access || !options.projects) {
    throw deploymentError(`pipeline output ${output.id} requires verified project file access for full materialization`, 403);
  }
  const upload = workspace.localUploads.find((candidate) => candidate.resourceId === source.resourceId);
  const uploadPreview = upload?.files[source.fileIndex];
  if (!upload || !uploadPreview || uploadPreview.kind !== "tabular") {
    throw deploymentError(`pipeline output ${output.id} references an unavailable tabular upload source ${output.sourceNodeId}`);
  }
  if (uploadPreview.rowCount !== output.preview.rowCount || uploadPreview.columns.length !== output.preview.columns.length) {
    throw deploymentError(`pipeline output ${output.id} no longer matches its uploaded source contract`);
  }
  const datasetReference = uploadPreview.datasetReference ?? output.preview.datasetReference;
  const projectResourceId = datasetReference?.resourceId?.trim() || upload.resourceId;
  const listed = await options.projects.listResourceFiles(projectId, projectResourceId, access);
  const sourceFile = resolveLocalUploadSourceFile(listed.items, uploadPreview, datasetReference);
  if (!sourceFile) {
    throw deploymentError(`pipeline output ${output.id} source file ${datasetReference?.fileName ?? uploadPreview.fileName} was not found`);
  }
  if (datasetReference?.fileSha256 && datasetReference.fileSha256 !== sourceFile.sha256) {
    throw deploymentError(`pipeline output ${output.id} source file checksum changed; reload the governed dataset before deploying`, 409);
  }
  const content = await options.projects.readResourceFile(projectId, projectResourceId, sourceFile.fileId, access);
  const rows = parseDelimitedFileRows(content.content.toString("utf8"), sourceFile.fileName, output.preview.columns.length);
  if (rows.length !== output.preview.rowCount) {
    throw deploymentError(
      `pipeline output ${output.id} full source row count changed: expected ${output.preview.rowCount}, received ${rows.length}`
    );
  }
  return {
    rows,
    sourceIds: [projectResourceId, sourceFile.fileId],
    diagnostics: [
      `Materialized all ${rows.length} rows from verified project file ${sourceFile.fileName}.`,
      `Project file SHA-256 ${sourceFile.sha256}.`
    ]
  };
}

async function fullProcessLogOutputMaterialization(
  workspace: PipelineWorkspaceState,
  output: PipelineWorkspaceState["localOutputs"][number],
  scope: PipelineDeploymentFilters,
  options: PipelineDeploymentExecutionOptions
): Promise<{ rows: string[][]; sourceIds: string[]; diagnostics: string[] }> {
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
  const inputIndexes = new Map(preview.columns.map((column, index) => [column.key, index]));
  for (const key of [contract.processIdColumnKey, contract.stateColumnKey, contract.timestampColumnKey]) {
    if (!inputIndexes.has(key)) throw deploymentError(`Machinery changelog column '${key}' is unavailable.`);
  }
  if (contract.isDeletedColumnKey && !inputIndexes.has(contract.isDeletedColumnKey)) {
    throw deploymentError(`Machinery changelog column '${contract.isDeletedColumnKey}' is unavailable.`);
  }
  const reference = preview.datasetReference ?? upload.sourceDataset;
  const projectResourceId = reference?.resourceId?.trim() || upload.resourceId;
  const listed = await options.projects.listResourceFiles(projectId, projectResourceId, access);
  const sourceFile = resolveLocalUploadSourceFile(listed.items, preview, reference);
  if (!sourceFile) throw deploymentError(`Machinery changelog source file for ${projectResourceId} was not found.`);
  const content = await options.projects.readResourceFile(projectId, projectResourceId, sourceFile.fileId, access);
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

function localUploadNodeParts(nodeId: string): { resourceId: string; fileIndex: number } | null {
  const match = /^local-upload:(.+):(\d+)$/.exec(nodeId);
  return match ? { resourceId: match[1]!, fileIndex: Number(match[2]) } : null;
}

function parseDelimitedFileRows(text: string, fileName: string, expectedColumns: number): string[][] {
  const delimiter = fileName.toLowerCase().endsWith(".tsv") ? "\t" : ",";
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (quoted) {
      if (char === "\"" && next === "\"") {
        cell += "\"";
        index += 1;
      } else if (char === "\"") {
        quoted = false;
      } else {
        cell += char;
      }
      continue;
    }
    if (char === "\"") {
      quoted = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      row.push(cell);
      if (row.some((value) => value.trim())) records.push(row);
      row = [];
      cell = "";
      if (char === "\r" && next === "\n") index += 1;
    } else {
      cell += char;
    }
  }
  if (cell || row.length) {
    row.push(cell);
    if (row.some((value) => value.trim())) records.push(row);
  }
  if (!records.length) throw deploymentError(`pipeline upload ${fileName} contains no delimited records`);
  if (records[0]![0]) records[0]![0] = records[0]![0]!.replace(/^\uFEFF/, "");
  const header = records[0]!;
  if (header.length !== expectedColumns) {
    throw deploymentError(`pipeline upload ${fileName} column count changed: expected ${expectedColumns}, received ${header.length}`);
  }
  return records.slice(1)
    .filter((candidate) => candidate.some((value) => value.trim()))
    .map((candidate) => header.map((_, index) => candidate[index] ?? ""));
}

async function deploymentArtifactFromGraphNode(
  node: PipelineGraphNode,
  scope: PipelineDeploymentFilters,
  options: PipelineDeploymentExecutionOptions,
  materializedAt: string,
  workspace: PipelineWorkspaceState,
  incrementalWindow: PipelineIncrementalWriteWindow
): Promise<PipelineDeploymentArtifact> {
  if (!node.previewRequest) {
    throw deploymentError(`pipeline ${node.kind} ${node.id} has no executable preview request`);
  }
  const requestedSyncId = node.previewRequest.syncId;
  const syncReadMode = requestedSyncId
    ? workspace.layout.syncReadModes?.[requestedSyncId]
    : undefined;
  const incrementalEvents = requestedSyncId && syncReadMode === "incremental"
    ? pipelineIncrementalEvents(incrementalWindow, requestedSyncId)
    : undefined;
  const deltaMaterialized = node.previewRequest.nodeKind === "sync" && incrementalEvents !== undefined;
  const preview = await buildPipelinePreview(
    options.dataConnection,
    { ...node.previewRequest, limit: 50, ...(syncReadMode ? { syncReadMode } : {}) },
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
  const graph = await buildPipelineGraph(
    options.dataConnection,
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
  const registry = await options.dataConnection.registry(filters);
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
        materializedAt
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
        ? deploymentArtifactFromLocalOutput(workspace, localOutput, registry, filters, options, materializedAt, incrementalWindow)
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
    artifacts.push(await deploymentArtifactFromGraphNode(
      graphJoinById.get(joinId)!,
      filters,
      options,
      materializedAt,
      workspace,
      incrementalWindow
    ));
  }
  for (const unionId of unionIds) {
    artifacts.push(await deploymentArtifactFromGraphNode(
      graphUnionById.get(unionId)!,
      filters,
      options,
      materializedAt,
      workspace,
      incrementalWindow
    ));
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
