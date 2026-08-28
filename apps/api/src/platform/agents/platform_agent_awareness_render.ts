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
  PlatformAgentRuntimeBudgetPolicyResponse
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
} from "../projects/platform_project_contract.js";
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
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformResourceManagementService } from "../resource-management/platform_resource_management.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";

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

export function renderPlatformAgentAwarenessForModel(context: PlatformAgentAwarenessContext | null | undefined): string {
  if (!context) return "";
  const availableCatalogs = [
    context.project ? `- project_resources: ${context.project.totalResources ?? 0} resource(s).` : "",
    context.objectProviders ? `- ontology_object_providers: ${context.objectProviders.objectTypeCount} object type(s).` : "",
    context.applications ? `- applications: ${context.applications.applicationCount} app(s).` : "",
    context.workshop ? `- workshop: ${context.workshop.publishedCount} published app(s), ${context.workshop.draftCount} draft(s).` : "",
    context.analysis ? `- analysis: ${context.analysis.workspaceCount} workspace(s), ${context.analysis.objectMetricCount} object metric(s).` : "",
    context.sqlStudio ? `- sql_studio: ${context.sqlStudio.workspaceCount} workspace(s), ${context.sqlStudio.tableCount} table(s).` : "",
    context.modelStudio ? `- model_studio: ${context.modelStudio.workspaceCount} workspace(s), ${context.modelStudio.modelCount} model(s).` : "",
    context.dataConnections ? `- data_connections: ${context.dataConnections.sourceCount} source(s), ${context.dataConnections.syncCount} sync(s).` : "",
    context.pipelines ? `- pipelines: ${context.pipelines.graphCount} graph(s), ${context.pipelines.nodeCount} node(s).` : "",
    context.foundryConfig ? `- foundry_config: ${context.foundryConfig.workspaceCount} workspace(s), ${context.foundryConfig.draftCount} draft(s).` : "",
    context.code ? `- code: ${context.code.repositoryCount} repo(s), ${context.code.checkCount} check(s).` : "",
    context.logicFunctions ? `- logic_functions: ${context.logicFunctions.functionCount} function(s).` : "",
    context.agentCatalog ? `- agent_catalog: ${context.agentCatalog.agentCount} agent(s).` : "",
    context.resourceManagement ? `- resource_management: usage status=${context.resourceManagement.aipUsage.status}.` : "",
    context.runtimeState ? `- runtime_state: status=${context.runtimeState.status}, runs=${context.runtimeState.recentRuns.total}.` : "",
    context.longTurnMemory?.datasets.length ? `- long_turn_memory: ${context.longTurnMemory.datasetCount} dataset(s).` : ""
  ].filter(Boolean);
  const compactLines: string[] = [
    "Active platform awareness context. Scope is limited to the current project by default.",
    context.runtimeId ? `Runtime: ${context.runtimeId}` : "",
    `Scope: ${context.scope.permission}${context.scope.currentProjectId ? `, currentProject=${context.scope.currentProjectId}` : ""}.`,
    context.identity
      ? `Current actor: ${[
          context.identity.displayName,
          context.identity.username,
          context.identity.userId
        ].filter(Boolean).join(" / ")}`
      : "",
    context.project
      ? `Current project: ${[
          context.project.name,
          context.project.projectId,
          context.project.status,
          context.project.portfolio
        ].filter(Boolean).join(" / ")}`
      : "",
    context.project?.description ? `Project description: ${context.project.description}` : "",
    context.project?.currentAgentResourceName || context.project?.currentAgentResourceId
      ? `Current agent resource: ${[
          context.project.currentAgentResourceName,
          context.project.currentAgentResourceId
        ].filter(Boolean).join(" / ")}`
      : "",
    typeof context.project?.totalResources === "number"
      ? `Current project resource count: ${context.project.totalResources}`
      : "",
    context.project?.resourceTypes?.length
      ? [
          "Current project resource types:",
          ...context.project.resourceTypes.map((resourceType) => `- ${resourceType.resourceType}: ${resourceType.count}`)
        ].join("\n")
      : "",
    context.resourceFiles?.resources.length
      ? `Current project has ${context.resourceFiles.totalFileCount} file(s) across ${context.resourceFiles.resourceCount} resource(s). File ids and file content are not injected into this prompt; use only explicitly configured resource tools when file access is required.`
      : "",
    availableCatalogs.length
      ? [
          "Lightweight platform catalog signals. Treat these as counts and routing hints, not as full catalog contents:",
          ...availableCatalogs
        ].join("\n")
      : "",
    context.globalIndex?.groups.length
      ? [
          "Current-project index preview by kind:",
          ...context.globalIndex.groups.map((group) => `- ${group.kind}: ${group.count} preview result(s)`)
        ].join("\n")
      : "",
    context.searchPreviews?.some((preview) => preview.results.length)
      ? "Search preview signals exist for the current project. Use only explicitly configured search tools when the user asks for lookup or discovery."
      : "",
    "Do not use account, all, or cross_project scope unless a separate admin workflow explicitly grants that broader scope.",
    context.notes?.length ? `Awareness notes: ${context.notes.slice(0, 3).join("; ")}` : ""
  ].filter(Boolean);
  return compactLines.join("\n").slice(0, 5000);
}

export function platformAgentAwarenessTraceMetadata(
  context: PlatformAgentAwarenessContext | null | undefined
): Record<string, unknown> | undefined {
  if (!context) return undefined;
  return {
    generatedAt: context.generatedAt,
    runtimeId: context.runtimeId,
    actor: context.identity?.userId,
    actorGroups: context.scope.actorGroups,
    organizationId: context.scope.organizationId,
    spaceId: context.scope.spaceId,
    accountProjectCount: context.account?.visibleProjectCount ?? 0,
    projectId: context.project?.projectId,
    projectName: context.project?.name,
    resourceCount: context.project?.totalResources,
    resourcePreviewCount: context.project?.resources?.length ?? 0,
    resourceTypeCount: context.project?.resourceTypes?.length ?? 0,
    searchPreviewCount: context.searchPreview?.results.length ?? 0,
    globalIndexResultCount: context.globalIndex?.resultCount ?? 0,
    globalIndexKinds: context.globalIndex?.groups.map((group) => group.kind),
    objectProviderCount: context.objectProviders?.providerCount ?? 0,
    objectProviderObjectTypeCount: context.objectProviders?.objectTypeCount ?? 0,
    objectProviderDataSourceCount: context.objectProviders?.dataSourceCount ?? 0,
    objectProviderLinkCount: context.objectProviders?.linkCount ?? 0,
    objectProviderObjectTypeIds: context.objectProviders?.providers.map((provider) => provider.objectTypeId),
    applicationProjectCount: context.applications?.projectIds.length ?? 0,
    applicationCount: context.applications?.applicationCount ?? 0,
    applicationWorkshopCount: context.applications?.workshopCount ?? 0,
    applicationAgentCount: context.applications?.agentCount ?? 0,
    applicationWorkbenchCount: context.applications?.workbenchCount ?? 0,
    applicationObjectTypeCount: context.applications?.objectTypeCount ?? 0,
    applicationToolCount: context.applications?.toolCount ?? 0,
    applicationIds: context.applications?.applications.map((application) => application.applicationId),
    workshopProjectCount: context.workshop?.projectIds.length ?? 0,
    workshopDraftCount: context.workshop?.draftCount ?? 0,
    workshopPublishedCount: context.workshop?.publishedCount ?? 0,
    workshopWidgetCount: context.workshop?.widgetCount ?? 0,
    workshopObjectVariableCount: context.workshop?.objectVariableCount ?? 0,
    workshopDataSourceCount: context.workshop?.dataSourceCount ?? 0,
    workshopActionCount: context.workshop?.actionCount ?? 0,
    workshopSavedObjectSetCount: context.workshop?.savedObjectSetCount ?? 0,
    workshopValidationErrorCount: context.workshop?.validationErrorCount ?? 0,
    workshopValidationWarningCount: context.workshop?.validationWarningCount ?? 0,
    workshopDraftIds: context.workshop?.drafts.map((draft) => draft.draftId),
    workshopPublishedAppIds: context.workshop?.published.map((app) => app.appId),
    analysisProjectCount: context.analysis?.projectIds.length ?? 0,
    analysisWorkspaceCount: context.analysis?.workspaceCount ?? 0,
    analysisObjectMetricCount: context.analysis?.objectMetricCount ?? 0,
    analysisRelationshipMetricCount: context.analysis?.relationshipMetricCount ?? 0,
    analysisScenarioMetricCount: context.analysis?.scenarioMetricCount ?? 0,
    analysisSavedObjectSetCount: context.analysis?.savedObjectSetCount ?? 0,
    analysisTotalSamples: context.analysis?.totalSamples ?? 0,
    analysisObjectTypeIds: context.analysis?.objects.map((object) => object.objectTypeId),
    analysisScenarioIds: context.analysis?.scenarios.map((scenario) => scenario.scenarioId),
    sqlStudioProjectCount: context.sqlStudio?.projectIds.length ?? 0,
    sqlStudioWorkspaceCount: context.sqlStudio?.workspaceCount ?? 0,
    sqlStudioTableCount: context.sqlStudio?.tableCount ?? 0,
    sqlStudioRawTableCount: context.sqlStudio?.rawTableCount ?? 0,
    sqlStudioAnalyticsTableCount: context.sqlStudio?.analyticsTableCount ?? 0,
    sqlStudioWorksheetCount: context.sqlStudio?.worksheetCount ?? 0,
    sqlStudioHistoryCount: context.sqlStudio?.historyCount ?? 0,
    sqlStudioBuildCount: context.sqlStudio?.buildCount ?? 0,
    sqlStudioLineageNodeCount: context.sqlStudio?.lineageNodeCount ?? 0,
    sqlStudioLineageEdgeCount: context.sqlStudio?.lineageEdgeCount ?? 0,
    sqlStudioTableIds: context.sqlStudio?.tables.map((table) => table.tableId),
    sqlStudioWorksheetIds: context.sqlStudio?.worksheets.map((worksheet) => worksheet.worksheetId),
    modelStudioProjectCount: context.modelStudio?.projectIds.length ?? 0,
    modelStudioWorkspaceCount: context.modelStudio?.workspaceCount ?? 0,
    modelStudioModelCount: context.modelStudio?.modelCount ?? 0,
    modelStudioPublishedModelCount: context.modelStudio?.publishedModelCount ?? 0,
    modelStudioVersionCount: context.modelStudio?.versionCount ?? 0,
    modelStudioTrainingJobCount: context.modelStudio?.trainingJobCount ?? 0,
    modelStudioRunningJobCount: context.modelStudio?.runningJobCount ?? 0,
    modelStudioFailedJobCount: context.modelStudio?.failedJobCount ?? 0,
    modelStudioRuntimeConfiguredCount: context.modelStudio?.runtimeConfiguredCount ?? 0,
    modelStudioModelIds: context.modelStudio?.models.map((model) => model.modelId),
    modelStudioTrainingJobIds: context.modelStudio?.trainingJobs.map((job) => job.jobId),
    modelResourceAssetCount: context.modelResources?.assetCount ?? 0,
    modelResourceEndpointCount: context.modelResources?.endpointCount ?? 0,
    modelResourceBindingCount: context.modelResources?.bindingCount ?? 0,
    modelResourceVectorIndexCount: context.modelResources?.vectorIndexCount ?? 0,
    modelResourceObjectProjectionRecordCount: context.modelResources?.objectProjectionRecordCount ?? 0,
    modelResourceChatModelCount: context.modelResources?.chatModelCount ?? 0,
    modelResourceEmbeddingModelCount: context.modelResources?.embeddingModelCount ?? 0,
    modelResourceEnabledModelCount: context.modelResources?.enabledModelCount ?? 0,
    modelResourceDefaultBindingCount: context.modelResources?.defaultBindingCount ?? 0,
    modelResourceAssetIds: context.modelResources?.assets.map((asset) => asset.assetId),
    modelResourceVectorIndexIds: context.modelResources?.vectorIndexes.map((index) => index.indexId),
    actionTypeProjectCount: context.actionTypes?.projectIds.length ?? 0,
    actionTypeCount: context.actionTypes?.actionTypeCount ?? 0,
    actionTypeApprovalRequiredCount: context.actionTypes?.approvalRequiredCount ?? 0,
    actionTypeExecutorV0SupportedCount: context.actionTypes?.executorV0SupportedCount ?? 0,
    actionTypeBlockedCount: context.actionTypes?.blockedCount ?? 0,
    actionTypeRoleProtectedCount: context.actionTypes?.roleProtectedCount ?? 0,
    actionTypeMarkingProtectedCount: context.actionTypes?.markingProtectedCount ?? 0,
    actionTypeIds: context.actionTypes?.actionTypes.map((action) => action.actionTypeId),
    mcpToolProjectCount: context.mcpTools?.projectIds.length ?? 0,
    mcpToolCount: context.mcpTools?.toolCount ?? 0,
    mcpOntologyObjectQueryCount: context.mcpTools?.ontologyObjectQueryCount ?? 0,
    mcpOntologyActionCount: context.mcpTools?.ontologyActionCount ?? 0,
    mcpLogicFunctionCount: context.mcpTools?.logicFunctionCount ?? 0,
    mcpAgentFunctionCount: context.mcpTools?.agentFunctionCount ?? 0,
    mcpRuntimeToolCount: context.mcpTools?.runtimeToolCount ?? 0,
    mcpToolIds: context.mcpTools?.tools.map((tool) => tool.toolId),
    assetGraphProjectCount: context.assetGraph?.projectIds.length ?? 0,
    assetGraphNodeCount: context.assetGraph?.nodeCount ?? 0,
    assetGraphEdgeCount: context.assetGraph?.edgeCount ?? 0,
    assetGraphValidationOk: context.assetGraph?.validationOk,
    assetGraphValidationErrorCount: context.assetGraph?.validationErrorCount ?? 0,
    assetGraphTopNodeKinds: context.assetGraph?.topNodeKinds.map((item) => item.kind),
    assetGraphPreviewNodeIds: context.assetGraph?.nodes.map((node) => node.id),
    dataConnectionProjectCount: context.dataConnections?.projectIds.length ?? 0,
    dataConnectionSourceCount: context.dataConnections?.sourceCount ?? 0,
    dataConnectionSourceInstanceCount: context.dataConnections?.sourceInstanceCount ?? 0,
    dataConnectionSyncCount: context.dataConnections?.syncCount ?? 0,
    dataConnectionAgentCount: context.dataConnections?.agentCount ?? 0,
    dataConnectionWebhookCount: context.dataConnections?.webhookCount ?? 0,
    dataConnectionBlockedCount: context.dataConnections?.blockedCount ?? 0,
    dataConnectionSourceIds: context.dataConnections?.sources.map((source) => source.id),
    pipelineProjectCount: context.pipelines?.projectIds.length ?? 0,
    pipelineGraphCount: context.pipelines?.graphCount ?? 0,
    pipelineNodeCount: context.pipelines?.nodeCount ?? 0,
    pipelineEdgeCount: context.pipelines?.edgeCount ?? 0,
    pipelineSourceCount: context.pipelines?.sourceCount ?? 0,
    pipelineSyncCount: context.pipelines?.syncCount ?? 0,
    pipelineOutputCount: context.pipelines?.outputCount ?? 0,
    pipelineJoinCount: context.pipelines?.joinCount ?? 0,
    pipelineTrainedModelCount: context.pipelines?.trainedModelCount ?? 0,
    foundryConfigProjectCount: context.foundryConfig?.projectIds.length ?? 0,
    foundryConfigWorkspaceCount: context.foundryConfig?.workspaceCount ?? 0,
    foundryConfigDraftCount: context.foundryConfig?.draftCount ?? 0,
    foundryConfigDraftStatusCounts: context.foundryConfig?.draftStatusCounts,
    foundryConfigDraftKindCounts: context.foundryConfig?.draftKindCounts,
    foundryConfigValidationErrorCount: context.foundryConfig?.validationErrorCount ?? 0,
    foundryConfigValidationWarningCount: context.foundryConfig?.validationWarningCount ?? 0,
    foundryConfigReviewRequestedCount: context.foundryConfig?.reviewRequestedCount ?? 0,
    foundryConfigApprovalCount: context.foundryConfig?.approvalCount ?? 0,
    foundryConfigImportedApprovalCount: context.foundryConfig?.importedApprovalCount ?? 0,
    foundryConfigDraftIds: context.foundryConfig?.drafts.map((draft) => draft.draftId),
    codeProjectCount: context.code?.projectIds.length ?? 0,
    codeRepositoryCount: context.code?.repositoryCount ?? 0,
    codeBranchCount: context.code?.branchCount ?? 0,
    codeCheckCount: context.code?.checkCount ?? 0,
    codeFailingCheckCount: context.code?.failingCheckCount ?? 0,
    codeBuildCount: context.code?.buildCount ?? 0,
    codeFailedBuildCount: context.code?.failedBuildCount ?? 0,
    codeChangedFileCount: context.code?.changedFileCount ?? 0,
    codeDirtyRepositoryCount: context.code?.dirtyRepositoryCount ?? 0,
    codeLineageNodeCount: context.code?.lineageNodeCount ?? 0,
    codeLineageEdgeCount: context.code?.lineageEdgeCount ?? 0,
    codeTransformCount: context.code?.transformCount ?? 0,
    codeDiagnosticCount: context.code?.diagnosticCount ?? 0,
    codeRepositoryIds: context.code?.repositories.map((repo) => repo.repoId),
    longTurnMemoryProjectCount: context.longTurnMemory?.projectIds.length ?? 0,
    longTurnMemoryProjectIds: context.longTurnMemory?.projectIds,
    longTurnMemoryDatasetCount: context.longTurnMemory?.datasetCount ?? 0,
    longTurnMemoryChunkCount: context.longTurnMemory?.chunkCount ?? 0,
    longTurnMemoryDatasetIds: context.longTurnMemory?.datasets.map((dataset) => dataset.datasetId),
    workflowLineageNodeCount: context.workflowLineage?.nodeCount ?? 0,
    workflowLineageEdgeCount: context.workflowLineage?.edgeCount ?? 0,
    workflowLineageRelationshipCount: context.workflowLineage?.relationshipCount ?? 0,
    workflowLineageBlockedCount: context.workflowLineage?.blockedCount ?? 0,
    workflowLineageChangedCount: context.workflowLineage?.changedCount ?? 0,
    resourceManagementProjectCount: context.resourceManagement?.projectIds.length ?? 0,
    resourceManagementAipUsageStatus: context.resourceManagement?.aipUsage.status,
    resourceManagementAipRequests: context.resourceManagement?.aipUsage.requests ?? 0,
    resourceManagementAipTotalTokens: context.resourceManagement?.aipUsage.totalTokens ?? 0,
    resourceManagementAipRateLimitHits: context.resourceManagement?.aipUsage.rateLimitHits ?? 0,
    resourceManagementQueueCount: context.resourceManagement?.resourceQueues.queueCount ?? 0,
    resourceManagementTotalQueueCount: context.resourceManagement?.resourceQueues.totalQueueCount ?? 0,
    resourceFileScannedResourceCount: context.resourceFiles?.scannedResourceCount ?? 0,
    resourceFileResourceCount: context.resourceFiles?.resourceCount ?? 0,
    resourceFileTotalCount: context.resourceFiles?.totalFileCount ?? 0,
    resourceFilePreviewCount: context.resourceFiles?.resources.reduce((total, resource) => total + resource.files.length, 0) ?? 0,
    agentCatalogProjectCount: context.agentCatalog?.projectIds.length ?? 0,
    agentCatalogAgentCount: context.agentCatalog?.agentCount ?? 0,
    agentCatalogPublishedCount: context.agentCatalog?.publishedCount ?? 0,
    agentCatalogDraftCount: context.agentCatalog?.draftCount ?? 0,
    agentCatalogAgentIds: context.agentCatalog?.agents.map((agent) => agent.agentId),
    logicFunctionProjectCount: context.logicFunctions?.projectIds.length ?? 0,
    logicFunctionCount: context.logicFunctions?.functionCount ?? 0,
    logicFunctionIds: context.logicFunctions?.functions.map((logicFunction) => logicFunction.functionId),
    runtimeStateStatus: context.runtimeState?.status,
    runtimeStateRunCount: context.runtimeState?.recentRuns.total ?? 0,
    runtimeStateRunPreviewCount: context.runtimeState?.recentRuns.runs.length ?? 0,
    runtimeStateJobCount: context.runtimeState?.jobs.total ?? 0,
    runtimeStateRunningJobs: context.runtimeState?.jobs.running ?? 0,
    runtimeStateFailedJobs: context.runtimeState?.jobs.failed ?? 0,
    runtimeStateHarnessSuiteCount: context.runtimeState?.harness.suiteTotal ?? 0,
    runtimeStateHarnessRunCount: context.runtimeState?.harness.runTotal ?? 0,
    runtimeStateProviderUsageStatus: context.runtimeState?.providerUsage?.status,
    runtimeStateProviderUsageMaxRatio: context.runtimeState?.providerUsage?.maxUsageRatio,
    runtimeStateBudgetPolicyConfigured: context.runtimeState?.runtimeBudgetPolicy?.configured,
    notes: context.notes
  };
}
