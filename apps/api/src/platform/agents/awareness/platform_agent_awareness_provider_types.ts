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

import type {
  PlatformAgentAwarenessAccountSummary,
  PlatformAgentAwarenessActionTypeCatalogSummary,
  PlatformAgentAwarenessActionTypeSummary,
  PlatformAgentAwarenessAgentCatalogAgentSummary,
  PlatformAgentAwarenessAgentCatalogSummary,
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
} from "./platform_agent_awareness_summary_types.js";

export interface PlatformAgentAwarenessContext {
  generatedAt: string;
  runtimeId?: string;
  identity?: PlatformAgentAwarenessIdentity;
  scope: {
    permission: "actor_scoped";
    actor?: string;
    actorGroups?: string[];
    organizationId?: string;
    spaceId?: string;
    currentProjectId?: string;
  };
  account?: PlatformAgentAwarenessAccountSummary;
  project?: PlatformAgentAwarenessProjectSummary;
  searchPreview?: {
    query: string;
    results: PlatformAgentAwarenessSearchResult[];
  };
  searchPreviews?: PlatformAgentAwarenessSearchPreview[];
  globalIndex?: PlatformAgentAwarenessGlobalIndex;
  objectProviders?: PlatformAgentAwarenessObjectProviderCatalogSummary;
  applications?: PlatformAgentAwarenessApplicationCatalogSummary;
  workshop?: PlatformAgentAwarenessWorkshopCatalogSummary;
  analysis?: PlatformAgentAwarenessAnalysisCatalogSummary;
  sqlStudio?: PlatformAgentAwarenessSqlStudioCatalogSummary;
  modelStudio?: PlatformAgentAwarenessModelStudioCatalogSummary;
  modelResources?: PlatformAgentAwarenessModelResourceCatalogSummary;
  actionTypes?: PlatformAgentAwarenessActionTypeCatalogSummary;
  mcpTools?: PlatformAgentAwarenessMcpToolCatalogSummary;
  assetGraph?: PlatformAgentAwarenessAssetGraphSummary;
  longTurnMemory?: PlatformAgentAwarenessLongTurnMemorySummary;
  dataConnections?: PlatformAgentAwarenessDataConnectionCatalogSummary;
  pipelines?: PlatformAgentAwarenessPipelineCatalogSummary;
  foundryConfig?: PlatformAgentAwarenessFoundryConfigCatalogSummary;
  code?: PlatformAgentAwarenessCodeCatalogSummary;
  workflowLineage?: PlatformAgentAwarenessWorkflowLineageSummary;
  resourceManagement?: PlatformAgentAwarenessResourceManagementSummary;
  resourceFiles?: PlatformAgentAwarenessResourceFilesSummary;
  runtimeState?: PlatformAgentAwarenessRuntimeStateSummary;
  agentCatalog?: PlatformAgentAwarenessAgentCatalogSummary;
  logicFunctions?: PlatformAgentAwarenessLogicFunctionCatalogSummary;
  notes?: string[];
}

export interface PlatformAgentAwarenessCollectRequest {
  modelAccess?: import("../../../aip_control/aip_control.js").AipModelAccessContext;
  draft: PlatformAgentDraftRecord;
  request: PlatformAgentRunRequest;
  input: string;
  maxProjects?: number;
  maxResources?: number;
  maxResourceTypes?: number;
  maxResourceManagementItems?: number;
  maxResourceFileResources?: number;
  maxResourceFilesPerResource?: number;
  maxRuntimeStateItems?: number;
  maxAgentCatalogItems?: number;
  maxApplicationItems?: number;
  maxWorkshopItems?: number;
  maxAnalysisItems?: number;
  maxSqlStudioItems?: number;
  maxModelStudioItems?: number;
  maxModelResourceItems?: number;
  maxActionTypeItems?: number;
  maxMcpToolItems?: number;
  maxAssetGraphItems?: number;
  maxPipelineItems?: number;
  maxFoundryConfigItems?: number;
  maxCodeItems?: number;
  maxLogicFunctionItems?: number;
  maxDataConnectionItems?: number;
  maxMemoryDatasets?: number;
  maxLineageItems?: number;
  globalIndexLimit?: number;
  searchLimit?: number;
}

export interface PlatformAgentAwarenessProvider {
  collect(request: PlatformAgentAwarenessCollectRequest): Promise<PlatformAgentAwarenessContext | null>;
}

export interface PlatformAgentAwarenessAgentFilters {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
}

export interface PlatformAgentAwarenessAgentOperations {
  list(
    limit: number,
    filters?: PlatformAgentAwarenessAgentFilters
  ): Promise<PlatformAgentListResponse>;
  listRuns(
    agentId: string,
    limit: number,
    filters?: PlatformAgentAwarenessAgentFilters
  ): Promise<{ total: number; runs: PlatformAgentRunRecord[] }>;
  listJobs(
    agentId: string,
    limit: number,
    filters?: PlatformAgentAwarenessAgentFilters
  ): Promise<{ total: number; jobs: PlatformAgentJobRecord[] }>;
  listHarnessRuns(
    agentId: string,
    limit: number,
    filters?: PlatformAgentAwarenessAgentFilters
  ): Promise<{ total: number; runs: PlatformAgentHarnessRunRecord[] }>;
  listHarnessSuites(
    agentId: string,
    limit: number,
    filters?: PlatformAgentAwarenessAgentFilters
  ): Promise<{ total: number; suites: PlatformAgentHarnessSuiteRecord[] }>;
  getProviderUsageSnapshot?(
    agentId: string,
    filters?: PlatformAgentAwarenessAgentFilters,
    actor?: { userId?: string; organizationId?: string; teamId?: string }
  ): Promise<PlatformAgentProviderUsageSnapshotResponse>;
  getRuntimeBudgetPolicy?(
    agentId: string,
    filters?: PlatformAgentAwarenessAgentFilters
  ): Promise<PlatformAgentRuntimeBudgetPolicyResponse>;
}

export interface PlatformAgentAwarenessProviderOptions {
  runtimeId?: string;
  projects?: PlatformProjectService;
  objects?: Pick<PlatformObjectService, "providers">;
  analysis?: Pick<PlatformAnalysisService, "workspace"> | (() => Pick<PlatformAnalysisService, "workspace"> | undefined);
  sqlStudio?: Pick<PlatformSqlStudioService, "workspace"> | (() => Pick<PlatformSqlStudioService, "workspace"> | undefined);
  modelStudio?: Pick<PlatformModelStudioService, "workspace"> | (() => Pick<PlatformModelStudioService, "workspace"> | undefined);
  workshop?: Pick<PlatformWorkshopService, "listDrafts" | "listPublishedApps"> | (() => Pick<PlatformWorkshopService, "listDrafts" | "listPublishedApps"> | undefined);
  applications?: Pick<PlatformApplicationRegistryService, "list"> | (() => Pick<PlatformApplicationRegistryService, "list"> | undefined);
  dataConnection?: Pick<PlatformDataConnectionService, "registry">;
  logic?: Pick<PlatformLogicService, "registry">;
  system?: PlatformSystemService;
  memory?: Pick<PlatformMemoryService, "listLongTurn">;
  modelResources?: Pick<PlatformModelResourceRegistryService, "registry">;
  actions?: Pick<PlatformActionService, "registryForScope" | "registry">;
  mcp?: Pick<PlatformMcpService, "toolSurface">;
  assetGraph?: Pick<PlatformAssetGraphService, "materialize">;
  pipeline?: Pick<PlatformPipelineService, "graph">;
  foundryConfig?: Pick<PlatformFoundryConfigService, "workspace" | "listDrafts" | "listOntologyOverlayApprovals"> | (() => Pick<PlatformFoundryConfigService, "workspace" | "listDrafts" | "listOntologyOverlayApprovals"> | undefined);
  code?: Pick<PlatformFoundryCodeService, "listRepositories" | "listBranches" | "listChecks" | "listBuilds" | "getChanges" | "getLineage"> | ((tenant?: PlatformTenantScope) => Pick<PlatformFoundryCodeService, "listRepositories" | "listBranches" | "listChecks" | "listBuilds" | "getChanges" | "getLineage"> | undefined);
  workflowLineage?: Pick<PlatformWorkflowLineageService, "lineage">;
  resourceManagement?: Pick<PlatformResourceManagementService, "listAipUsage" | "listResourceQueues">;
  agentOperations?: PlatformAgentAwarenessAgentOperations | (() => PlatformAgentAwarenessAgentOperations | undefined);
  now?: () => Date;
}
