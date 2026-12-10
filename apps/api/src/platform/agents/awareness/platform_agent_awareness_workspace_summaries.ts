import type {
  PlatformAgentDraftRecord,
  PlatformAgentHarnessRunRecord,
  PlatformAgentHarnessSuiteRecord,
  PlatformAgentJobRecord,
  PlatformAgentListResponse,
  PlatformAgentJobStatus,
  PlatformAgentProviderUsageSnapshotResponse,
  PlatformAgentRunRecord,
  PlatformAgentRunRequest,
  PlatformAgentRuntimeBudgetPolicyResponse,
  PlatformAgentToolBinding
} from "#shared/agents";
import type {
  AnalysisObjectMetric,
  AnalysisRelationshipMetric,
  AnalysisScenarioMetric,
  AnalysisWorkspaceResponse
} from "#shared/analysis";
import type {
  SqlStudioBuildRecord,
  SqlStudioHistoryItem,
  SqlStudioTable,
  SqlStudioWorksheet,
  SqlStudioWorkspaceResponse
} from "#shared/sql-studio";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type {
  PlatformApplicationsResponse,
  PlatformApplicationSummary
} from "#shared/applications";
import type {
  PlatformAssetGraphEdge,
  PlatformAssetGraphNode,
  PlatformAssetGraphResponse,
  PlatformAssetGraphVisibilityRequest
} from "#shared/asset-graph";
import type {
  PipelineGraphEdge,
  PipelineGraphNode,
  PipelineGraphResponse
} from "#shared/pipeline";
import type {
  FoundryConfigDraftKind,
  FoundryConfigDraftRecord,
  FoundryConfigDraftStatus,
  FoundryConfigOntologyOverlayApprovalRecord,
  FoundryConfigWorkspaceResponse
} from "#shared/foundry-config";
import type {
  CodeBranch,
  CodeBuildRecord,
  CodeChangeSummary,
  CodeCheck,
  CodeLineage,
  CodeProjectContext,
  CodeRepository
} from "#shared/code";
import type {
  PlatformModelResourceRegistryResponse,
  PlatformModelAsset
} from "#shared/model-resources";
import type {
  ModelStudioModelRecord,
  ModelStudioModelVersionRecord,
  ModelStudioTrainingJobRecord,
  ModelStudioWorkspaceResponse
} from "#shared/models";
import type {
  WorkshopDraftRecord,
  WorkshopPlacedWidget,
  WorkshopPublishedAppRecord
} from "#shared/workshop";
import type {
  ActionTypeDefinition,
  ActionTypeRegistryResponse
} from "#shared/actions";
import type {
  McpToolSurfaceRecord,
  McpToolSurfaceResponse
} from "#shared/mcp";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { SearchResult } from "#shared/evidence";
import type {
  ResourceManagementAipUsageRecord,
  ResourceManagementAipUsageSummary,
  ResourceManagementResourceQueueRecord,
  ResourceManagementResourceQueueSummary
} from "#shared/resource-management";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService,
  PlatformProjectRecord,
  PlatformProjectResourceTypeDescriptor,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceRecord
} from "../../projects/platform_project_contract.js";
import type {
  PlatformLogicService,
  PlatformActionService,
  PlatformAnalysisService,
  PlatformAssetGraphService,
  PlatformMcpService,
  PlatformModelStudioService,
  PlatformApplicationRegistryService,
  PlatformFoundryCodeService,
  PlatformDataConnectionService,
  PlatformFoundryConfigService,
  PlatformMemoryService,
  PlatformModelResourceRegistryService,
  PlatformObjectProviderRegistryResponse,
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformPipelineService,
  PlatformSqlStudioService,
  PlatformSystemService,
  PlatformWorkshopService,
  PlatformWorkflowLineageService
} from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformResourceManagementService } from "../../resource-management/platform_resource_management.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

import {
  PLATFORM_AGENT_LIST_ANALYSIS_TOOL_NAME,
  PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL_NAME,
  PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL_NAME
} from "./platform_agent_awareness_tool_names.js";

import type {
  PlatformAgentAwarenessAccountSummary,
  PlatformAgentAwarenessActionTypeCatalogSummary,
  PlatformAgentAwarenessActionTypeSummary,
  PlatformAgentAwarenessAgentCatalogAgentSummary,
  PlatformAgentAwarenessAgentCatalogSummary,
  PlatformAgentAwarenessAgentFilters,
  PlatformAgentAwarenessAgentOperations,
  PlatformAgentAwarenessAnalysisCatalogSummary,
  PlatformAgentAwarenessAnalysisObjectMetricSummary,
  PlatformAgentAwarenessAnalysisRelationshipMetricSummary,
  PlatformAgentAwarenessAnalysisScenarioMetricSummary,
  PlatformAgentAwarenessAnalysisWorkspaceSummary,
  PlatformAgentAwarenessApplicationCatalogSummary,
  PlatformAgentAwarenessApplicationSummary,
  PlatformAgentAwarenessAssetGraphEdgeSummary,
  PlatformAgentAwarenessAssetGraphKindCount,
  PlatformAgentAwarenessAssetGraphNodeSummary,
  PlatformAgentAwarenessAssetGraphSummary,
  PlatformAgentAwarenessCodeBranchSummary,
  PlatformAgentAwarenessCodeBuildSummary,
  PlatformAgentAwarenessCodeCatalogSummary,
  PlatformAgentAwarenessCodeCheckSummary,
  PlatformAgentAwarenessCodeRepositorySummary,
  PlatformAgentAwarenessCollectRequest,
  PlatformAgentAwarenessContext,
  PlatformAgentAwarenessDataConnectionCatalogSummary,
  PlatformAgentAwarenessDataConnectionSourceSummary,
  PlatformAgentAwarenessDataConnectionSyncSummary,
  PlatformAgentAwarenessFoundryConfigApprovalSummary,
  PlatformAgentAwarenessFoundryConfigCatalogSummary,
  PlatformAgentAwarenessFoundryConfigDraftSummary,
  PlatformAgentAwarenessFoundryConfigWorkspaceSummary,
  PlatformAgentAwarenessGlobalIndex,
  PlatformAgentAwarenessGlobalIndexGroup,
  PlatformAgentAwarenessIdentity,
  PlatformAgentAwarenessLogicFunctionCatalogSummary,
  PlatformAgentAwarenessLogicFunctionSummary,
  PlatformAgentAwarenessLogicParameterSummary,
  PlatformAgentAwarenessLongTurnMemoryDatasetSummary,
  PlatformAgentAwarenessLongTurnMemorySummary,
  PlatformAgentAwarenessMcpToolCatalogSummary,
  PlatformAgentAwarenessMcpToolSummary,
  PlatformAgentAwarenessModelAssetSummary,
  PlatformAgentAwarenessModelBindingSummary,
  PlatformAgentAwarenessModelEndpointSummary,
  PlatformAgentAwarenessModelResourceCatalogSummary,
  PlatformAgentAwarenessModelStudioCatalogSummary,
  PlatformAgentAwarenessModelStudioMetricSummary,
  PlatformAgentAwarenessModelStudioModelSummary,
  PlatformAgentAwarenessModelStudioTrainingJobSummary,
  PlatformAgentAwarenessModelStudioVersionSummary,
  PlatformAgentAwarenessModelStudioWorkspaceSummary,
  PlatformAgentAwarenessObjectProviderCatalogSummary,
  PlatformAgentAwarenessObjectProviderSummary,
  PlatformAgentAwarenessPipelineCatalogSummary,
  PlatformAgentAwarenessPipelineGraphEdgeSummary,
  PlatformAgentAwarenessPipelineGraphNodeSummary,
  PlatformAgentAwarenessPipelineGraphSummary,
  PlatformAgentAwarenessProjectSummary,
  PlatformAgentAwarenessProvider,
  PlatformAgentAwarenessProviderOptions,
  PlatformAgentAwarenessResourceFileRecordSummary,
  PlatformAgentAwarenessResourceFileResourceSummary,
  PlatformAgentAwarenessResourceFilesSummary,
  PlatformAgentAwarenessResourceManagementModelSummary,
  PlatformAgentAwarenessResourceManagementQueueSummary,
  PlatformAgentAwarenessResourceManagementSummary,
  PlatformAgentAwarenessResourceManagementUsageRecordSummary,
  PlatformAgentAwarenessResourceSummary,
  PlatformAgentAwarenessResourceTypeCount,
  PlatformAgentAwarenessResourceTypeSummary,
  PlatformAgentAwarenessRuntimeHarnessRunSummary,
  PlatformAgentAwarenessRuntimeHarnessSuiteSummary,
  PlatformAgentAwarenessRuntimeJobSummary,
  PlatformAgentAwarenessRuntimeRunSummary,
  PlatformAgentAwarenessRuntimeStateSummary,
  PlatformAgentAwarenessSearchPreview,
  PlatformAgentAwarenessSearchResult,
  PlatformAgentAwarenessSqlStudioBuildSummary,
  PlatformAgentAwarenessSqlStudioCatalogSummary,
  PlatformAgentAwarenessSqlStudioHistorySummary,
  PlatformAgentAwarenessSqlStudioTableSummary,
  PlatformAgentAwarenessSqlStudioWorksheetSummary,
  PlatformAgentAwarenessSqlStudioWorkspaceSummary,
  PlatformAgentAwarenessVectorIndexSummary,
  PlatformAgentAwarenessWorkflowLineageRelationshipSummary,
  PlatformAgentAwarenessWorkflowLineageResourceSummary,
  PlatformAgentAwarenessWorkflowLineageSummary,
  PlatformAgentAwarenessWorkshopCatalogSummary,
  PlatformAgentAwarenessWorkshopDraftSummary,
  PlatformAgentAwarenessWorkshopPublishedSummary
} from "./platform_agent_awareness_types.js";

import {
  agentCatalogAgentSummary,
  agentCatalogSummary,
  agentFiltersFromRequest,
  awarenessSearchQuery,
  boundedLimit,
  cleanString,
  cleanStringArray,
  globalIndexFromResults,
  identityFromRequest,
  localizedTextValue,
  logicFunctionCatalogSummary,
  logicFunctionProjectId,
  logicFunctionSummary,
  logicParameterSummary,
  objectAccessFromRequest,
  objectProviderCatalogSummary,
  objectProviderSummary,
  projectAccessFromRequest,
  projectInventorySummary,
  projectSummary,
  resolveAgentOperations,
  resolveAnalysis,
  resolveApplicationRegistry,
  resolveCode,
  resolveFoundryConfig,
  resolveModelStudio,
  resolveSqlStudio,
  resolveWorkshop,
  resourceFileCandidateScore,
  resourceFileCandidates,
  resourceFileSummary,
  resourceFilesSummary,
  resourceSummary,
  resourceTypeCatalogSummary,
  resourceTypeCounts,
  runtimeHarnessRunSummary,
  runtimeHarnessSuiteSummary,
  runtimeJobSummary,
  runtimeRunSummary,
  runtimeStateSummary,
  searchPreview,
  searchResultSummary,
  tenantScopeFromAccess,
  uniqueRecordsById,
  uniqueStrings
} from "./platform_agent_awareness_common.js";

export interface PlatformAgentAwarenessAnalysisWorkspaceRow {
  projectId?: string;
  workspace: AnalysisWorkspaceResponse;
}

export function analysisObjectSetSummary(objectSet: AnalysisObjectMetric["objectSet"]): PlatformAgentAwarenessAnalysisObjectMetricSummary["objectSet"] | undefined {
  if (!objectSet) return undefined;
  return {
    ...(objectSet.savedObjectSetId ? { savedObjectSetId: objectSet.savedObjectSetId } : {}),
    sourceObjectSetId: objectSet.sourceObjectSetId,
    total: objectSet.total,
    membershipVersion: objectSet.membershipVersion,
    ...(objectSet.securityPolicyId ? { securityPolicyId: objectSet.securityPolicyId } : {})
  };
}

export function analysisObjectMetricSummary(
  projectId: string | undefined,
  metric: AnalysisObjectMetric
): PlatformAgentAwarenessAnalysisObjectMetricSummary {
  return {
    ...(projectId ? { projectId } : {}),
    objectTypeId: metric.objectTypeId,
    label: localizedTextValue(metric.label) ?? metric.objectTypeId,
    ...(metric.category ? { category: metric.category } : {}),
    propertyCount: metric.propertyCount,
    linkCount: metric.linkCount,
    implementedLinkCount: metric.implementedLinkCount,
    sourceCount: metric.sourceCount,
    sampleCount: metric.sampleCount,
    dataSourceIds: metric.dataSourceIds.slice(0, 10),
    queryPatternIds: metric.queryPatternIds.slice(0, 10),
    scenarioIds: metric.scenarioIds.slice(0, 10),
    linkTypeIds: metric.linkTypeIds.slice(0, 10),
    ...(metric.objectSet ? { objectSet: analysisObjectSetSummary(metric.objectSet) } : {})
  };
}

export function analysisRelationshipMetricSummary(
  projectId: string | undefined,
  metric: AnalysisRelationshipMetric
): PlatformAgentAwarenessAnalysisRelationshipMetricSummary {
  return {
    ...(projectId ? { projectId } : {}),
    linkTypeId: metric.linkTypeId,
    label: localizedTextValue(metric.label) ?? metric.linkTypeId,
    fromObjectTypeId: metric.fromObjectTypeId,
    toObjectTypeId: metric.toObjectTypeId,
    ...(metric.cardinality ? { cardinality: metric.cardinality } : {}),
    implemented: metric.implemented,
    sampleCount: metric.sampleCount,
    dataSourceIds: metric.dataSourceIds.slice(0, 10),
    queryPatternIds: metric.queryPatternIds.slice(0, 10),
    scenarioIds: metric.scenarioIds.slice(0, 10)
  };
}

export function analysisScenarioMetricSummary(
  projectId: string | undefined,
  metric: AnalysisScenarioMetric
): PlatformAgentAwarenessAnalysisScenarioMetricSummary {
  return {
    ...(projectId ? { projectId } : {}),
    scenarioId: metric.scenarioId,
    title: metric.title,
    ...(metric.status ? { status: metric.status } : {}),
    ...(metric.riskLevel ? { riskLevel: metric.riskLevel } : {}),
    writeCapable: metric.writeCapable === true,
    ...(metric.primaryObjectTypeId ? { primaryObjectTypeId: metric.primaryObjectTypeId } : {}),
    objectTypeIds: metric.objectTypeIds.slice(0, 10),
    linkTypeIds: metric.linkTypeIds.slice(0, 10),
    actionTypeIds: metric.actionTypeIds.slice(0, 10)
  };
}

export function analysisCatalogSummary(
  rows: PlatformAgentAwarenessAnalysisWorkspaceRow[],
  projectIds: string[],
  maxItems: number
): PlatformAgentAwarenessAnalysisCatalogSummary {
  const objectMetrics = rows.flatMap((row) => row.workspace.objectMetrics.map((metric) => analysisObjectMetricSummary(row.projectId, metric)));
  const relationshipMetrics = rows.flatMap((row) => row.workspace.relationshipMetrics.map((metric) => analysisRelationshipMetricSummary(row.projectId, metric)));
  const scenarioMetrics = rows.flatMap((row) => row.workspace.scenarioMetrics.map((metric) => analysisScenarioMetricSummary(row.projectId, metric)));
  const warnings = Array.from(new Set(rows.flatMap((row) => row.workspace.warnings)));
  const sortedObjects = objectMetrics.sort((left, right) =>
    right.sampleCount - left.sampleCount ||
    left.label.localeCompare(right.label) ||
    left.objectTypeId.localeCompare(right.objectTypeId)
  );
  const sortedRelationships = relationshipMetrics.sort((left, right) =>
    right.sampleCount - left.sampleCount ||
    left.label.localeCompare(right.label) ||
    left.linkTypeId.localeCompare(right.linkTypeId)
  );
  const sortedScenarios = scenarioMetrics.sort((left, right) =>
    left.title.localeCompare(right.title) ||
    left.scenarioId.localeCompare(right.scenarioId)
  );
  return {
    source: PLATFORM_AGENT_LIST_ANALYSIS_TOOL_NAME,
    scope: "visible_projects",
    projectIds,
    workspaceCount: rows.length,
    objectMetricCount: objectMetrics.length,
    relationshipMetricCount: relationshipMetrics.length,
    scenarioMetricCount: scenarioMetrics.length,
    savedObjectSetCount: rows.reduce((total, row) => total + row.workspace.summary.savedObjectSets, 0),
    totalSamples: rows.reduce((total, row) => total + row.workspace.summary.totalSamples, 0),
    warningCount: warnings.length,
    workspaces: rows.map((row) => ({
      ...(row.projectId ? { projectId: row.projectId } : {}),
      ontologyVersion: row.workspace.ontologyVersion,
      generatedAt: row.workspace.generatedAt,
      objectTypes: row.workspace.summary.objectTypes,
      relationships: row.workspace.summary.links,
      scenarios: row.workspace.summary.scenarios,
      savedObjectSets: row.workspace.summary.savedObjectSets,
      totalSamples: row.workspace.summary.totalSamples,
      warningCount: row.workspace.warnings.length
    })),
    objects: sortedObjects.slice(0, maxItems),
    relationships: sortedRelationships.slice(0, maxItems),
    scenarios: sortedScenarios.slice(0, maxItems),
    warnings
  };
}

export interface PlatformAgentAwarenessSqlStudioWorkspaceRow {
  projectId?: string;
  workspace: SqlStudioWorkspaceResponse;
}

export function sqlStudioTableSummary(
  projectId: string | undefined,
  table: SqlStudioTable
): PlatformAgentAwarenessSqlStudioTableSummary {
  return {
    ...(projectId ? { projectId } : {}),
    tableId: table.id,
    name: table.name,
    folder: table.folder,
    path: table.path,
    rid: table.rid,
    columnCount: table.columns.length,
    rowCount: table.rowCount,
    sizeLabel: table.sizeLabel,
    updatedAt: table.updatedAt,
    inputs: table.inputs?.slice(0, 10) ?? [],
    ...(table.updatedVia ? { updatedVia: table.updatedVia } : {}),
    columns: table.columns.slice(0, 12).map((column) => ({
      id: column.id,
      label: column.label,
      type: column.type
    }))
  };
}

export function sqlStudioWorksheetSummary(
  projectId: string | undefined,
  worksheet: SqlStudioWorksheet
): PlatformAgentAwarenessSqlStudioWorksheetSummary {
  return {
    ...(projectId ? { projectId } : {}),
    worksheetId: worksheet.id,
    name: worksheet.name,
    scope: worksheet.scope,
    location: worksheet.location,
    version: worksheet.version,
    savedAt: worksheet.savedAt,
    sqlPreview: worksheet.sql.slice(0, 300)
  };
}

export function sqlStudioHistorySummary(
  projectId: string | undefined,
  history: SqlStudioHistoryItem
): PlatformAgentAwarenessSqlStudioHistorySummary {
  return {
    ...(projectId ? { projectId } : {}),
    historyId: history.id,
    label: history.label,
    status: history.status,
    durationMs: history.durationMs,
    startedAt: history.startedAt,
    ...(history.completedAt ? { completedAt: history.completedAt } : {}),
    ...(history.worksheetId ? { worksheetId: history.worksheetId } : {}),
    ...(history.sourceTableId ? { sourceTableId: history.sourceTableId } : {}),
    ...(history.resultTableId ? { resultTableId: history.resultTableId } : {}),
    ...(history.buildId ? { buildId: history.buildId } : {})
  };
}

export function sqlStudioBuildSummary(
  projectId: string | undefined,
  build: SqlStudioBuildRecord
): PlatformAgentAwarenessSqlStudioBuildSummary {
  return {
    ...(projectId ? { projectId } : {}),
    buildId: build.id,
    datasetId: build.datasetId,
    datasetName: build.datasetName,
    status: build.status,
    durationMs: build.durationMs,
    stageCount: build.stages.length
  };
}

export function sqlStudioCatalogSummary(
  rows: PlatformAgentAwarenessSqlStudioWorkspaceRow[],
  projectIds: string[],
  maxItems: number
): PlatformAgentAwarenessSqlStudioCatalogSummary {
  const tables = rows
    .flatMap((row) => row.workspace.folders.flatMap((folder) => folder.tables.map((table) => sqlStudioTableSummary(row.projectId, table))))
    .sort((left, right) =>
      left.folder.localeCompare(right.folder) ||
      left.name.localeCompare(right.name) ||
      left.tableId.localeCompare(right.tableId)
    );
  const worksheets = rows
    .flatMap((row) => row.workspace.worksheets.map((worksheet) => sqlStudioWorksheetSummary(row.projectId, worksheet)))
    .sort((left, right) => right.savedAt.localeCompare(left.savedAt) || left.name.localeCompare(right.name));
  const history = rows
    .flatMap((row) => row.workspace.history.map((item) => sqlStudioHistorySummary(row.projectId, item)))
    .sort((left, right) => right.startedAt.localeCompare(left.startedAt) || left.historyId.localeCompare(right.historyId));
  const builds = rows
    .flatMap((row) => row.workspace.builds.map((build) => sqlStudioBuildSummary(row.projectId, build)))
    .sort((left, right) => right.durationMs - left.durationMs || left.buildId.localeCompare(right.buildId));
  return {
    source: PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL_NAME,
    scope: "visible_projects",
    projectIds,
    workspaceCount: rows.length,
    tableCount: tables.length,
    rawTableCount: tables.filter((table) => table.folder === "raw_data").length,
    analyticsTableCount: tables.filter((table) => table.folder === "analytics_tables").length,
    worksheetCount: worksheets.length,
    historyCount: history.length,
    buildCount: builds.length,
    lineageNodeCount: rows.reduce((total, row) => total + row.workspace.lineage.nodes.length, 0),
    lineageEdgeCount: rows.reduce((total, row) => total + row.workspace.lineage.edges.length, 0),
    workspaces: rows.map((row) => ({
      ...(row.projectId ? { projectId: row.projectId } : {}),
      projectName: row.workspace.project.name,
      projectPath: row.workspace.project.path,
      owner: row.workspace.project.owner,
      generatedAt: row.workspace.generatedAt,
      folderCount: row.workspace.folders.length,
      tableCount: row.workspace.folders.reduce((total, folder) => total + folder.tables.length, 0),
      worksheetCount: row.workspace.worksheets.length,
      historyCount: row.workspace.history.length,
      buildCount: row.workspace.builds.length,
      lineageNodeCount: row.workspace.lineage.nodes.length,
      lineageEdgeCount: row.workspace.lineage.edges.length
    })),
    tables: tables.slice(0, maxItems),
    worksheets: worksheets.slice(0, maxItems),
    history: history.slice(0, maxItems),
    builds: builds.slice(0, maxItems),
    lineage: {
      nodes: rows.flatMap((row) => row.workspace.lineage.nodes.map((node) => ({
        ...(row.projectId ? { projectId: row.projectId } : {}),
        ...node
      }))).slice(0, maxItems),
      edges: rows.flatMap((row) => row.workspace.lineage.edges.map((edge) => ({
        ...(row.projectId ? { projectId: row.projectId } : {}),
        ...edge
      }))).slice(0, maxItems)
    }
  };
}

export interface PlatformAgentAwarenessModelStudioWorkspaceRow {
  projectId?: string;
  workspace: ModelStudioWorkspaceResponse;
}

export function modelStudioMetricSummary(metrics: ModelStudioTrainingJobRecord["metrics"]): PlatformAgentAwarenessModelStudioMetricSummary[] {
  return metrics.slice(0, 6).map((metric) => ({
    id: metric.id,
    label: metric.label,
    value: metric.value,
    ...(metric.unit ? { unit: metric.unit } : {}),
    ...(metric.direction ? { direction: metric.direction } : {})
  }));
}

export function modelStudioModelSummary(
  projectId: string | undefined,
  model: ModelStudioModelRecord
): PlatformAgentAwarenessModelStudioModelSummary {
  const latestVersion = model.versions.find((version) => version.versionId === model.latestVersionId) ?? model.versions[0];
  return {
    ...(projectId ? { projectId } : {}),
    modelId: model.modelId,
    name: model.name,
    ...(model.description ? { description: model.description } : {}),
    status: model.status,
    taskType: model.taskType,
    createdAt: model.createdAt,
    updatedAt: model.updatedAt,
    createdBy: model.createdBy,
    ...(model.projectBinding?.resourceId ? { resourceId: model.projectBinding.resourceId } : {}),
    ...(model.projectBinding?.resourceName ? { resourceName: model.projectBinding.resourceName } : {}),
    ...(model.latestVersionId ? { latestVersionId: model.latestVersionId } : {}),
    ...(latestVersion ? {
      latestVersionStatus: latestVersion.status,
      latestFramework: latestVersion.framework
    } : {}),
    versionCount: model.versions.length,
    consumerCount: model.consumers.length,
    consumerKinds: Array.from(new Set(model.consumers.map((consumer) => consumer.kind))).slice(0, 8),
    latestMetrics: latestVersion ? modelStudioMetricSummary(latestVersion.metrics) : []
  };
}

export function modelStudioVersionSummary(
  projectId: string | undefined,
  model: ModelStudioModelRecord,
  version: ModelStudioModelVersionRecord
): PlatformAgentAwarenessModelStudioVersionSummary {
  return {
    ...(projectId ? { projectId } : {}),
    modelId: model.modelId,
    modelName: model.name,
    versionId: version.versionId,
    status: version.status,
    framework: version.framework,
    createdAt: version.createdAt,
    createdBy: version.createdBy,
    adapterKind: version.adapter.kind,
    adapterEntrypoint: version.adapter.entrypoint,
    inputFieldCount: version.inputSchema.length,
    outputFieldCount: version.outputSchema.length,
    metrics: modelStudioMetricSummary(version.metrics),
    ...(version.trainingJobId ? { trainingJobId: version.trainingJobId } : {})
  };
}

export function modelStudioTrainingJobSummary(
  projectId: string | undefined,
  job: ModelStudioTrainingJobRecord
): PlatformAgentAwarenessModelStudioTrainingJobSummary {
  return {
    ...(projectId ? { projectId } : {}),
    jobId: job.jobId,
    name: job.name,
    status: job.status,
    taskType: job.taskType,
    framework: job.framework,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    createdBy: job.createdBy,
    ...(job.projectBinding?.resourceId ? { resourceId: job.projectBinding.resourceId } : {}),
    ...(job.projectBinding?.resourceName ? { resourceName: job.projectBinding.resourceName } : {}),
    inputDatasetId: job.inputDataset.datasetId,
    inputDatasetName: job.inputDataset.name,
    ...(job.inputDataset.projectId ? { inputDatasetProjectId: job.inputDataset.projectId } : {}),
    ...(typeof job.inputDataset.rowCount === "number" ? { inputRowCount: job.inputDataset.rowCount } : {}),
    targetColumn: job.targetColumn,
    featureCount: job.featureColumns.length,
    trainSplit: job.trainSplit,
    validationSplit: job.validationSplit,
    metrics: modelStudioMetricSummary(job.metrics),
    ...(job.outputModelId ? { outputModelId: job.outputModelId } : {}),
    ...(job.outputVersionId ? { outputVersionId: job.outputVersionId } : {}),
    ...(job.runtimeJobRef ? { runtimeJobRef: job.runtimeJobRef } : {}),
    ...(job.runtimeArtifactUri ? { runtimeArtifactUri: job.runtimeArtifactUri } : {}),
    diagnosticCount: job.diagnostics.length
  };
}

export function modelStudioCatalogSummary(
  rows: PlatformAgentAwarenessModelStudioWorkspaceRow[],
  projectIds: string[],
  maxItems: number
): PlatformAgentAwarenessModelStudioCatalogSummary {
  const models = rows
    .flatMap((row) => row.workspace.models.map((model) => modelStudioModelSummary(row.projectId, model)))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.name.localeCompare(right.name));
  const versions = rows
    .flatMap((row) => row.workspace.models.flatMap((model) =>
      model.versions.map((version) => modelStudioVersionSummary(row.projectId, model, version))
    ))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || left.versionId.localeCompare(right.versionId));
  const trainingJobs = rows
    .flatMap((row) => row.workspace.trainingJobs.map((job) => modelStudioTrainingJobSummary(row.projectId, job)))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.jobId.localeCompare(right.jobId));
  const nextActions = Array.from(new Set(rows.flatMap((row) => row.workspace.nextActions)));
  return {
    source: PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL_NAME,
    scope: "visible_projects",
    projectIds,
    workspaceCount: rows.length,
    modelCount: models.length,
    publishedModelCount: models.filter((model) => model.status === "published").length,
    versionCount: versions.length,
    trainingJobCount: trainingJobs.length,
    runningJobCount: trainingJobs.filter((job) => job.status === "running").length,
    failedJobCount: trainingJobs.filter((job) => job.status === "failed").length,
    runtimeConfiguredCount: rows.filter((row) => row.workspace.runtime.status === "configured").length,
    workspaces: rows.map((row) => ({
      ...(row.projectId ? { projectId: row.projectId } : {}),
      generatedAt: row.workspace.generatedAt,
      runtimeStatus: row.workspace.runtime.status,
      ...(row.workspace.runtime.endpoint ? { runtimeEndpoint: row.workspace.runtime.endpoint } : {}),
      runtimeIsolation: row.workspace.runtime.isolation,
      defaultFrameworks: row.workspace.runtime.defaultFrameworks,
      artifactRoot: row.workspace.runtime.artifactRoot,
      runtimeDiagnosticCount: row.workspace.runtime.diagnostics.length,
      models: row.workspace.summary.models,
      publishedModels: row.workspace.summary.publishedModels,
      trainingJobs: row.workspace.summary.trainingJobs,
      runningJobs: row.workspace.summary.runningJobs,
      failedJobs: row.workspace.summary.failedJobs,
      nextActionCount: row.workspace.nextActions.length
    })),
    models: models.slice(0, maxItems),
    versions: versions.slice(0, maxItems),
    trainingJobs: trainingJobs.slice(0, maxItems),
    nextActions: nextActions.slice(0, maxItems)
  };
}
