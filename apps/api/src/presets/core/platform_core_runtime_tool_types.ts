import type {
  PlatformAnalysisService,
  PlatformActionService,
  PlatformApplicationRegistryService,
  PlatformAssetGraphService,
  PlatformDataConnectionService,
  PlatformFoundryConfigService,
  PlatformFoundryCodeService,
  PlatformLogicService,
  PlatformMcpService,
  PlatformMemoryService,
  PlatformModelStudioService,
  PlatformModelResourceRegistryService,
  PlatformObjectService,
  PlatformPipelineService,
  PlatformSqlStudioService,
  PlatformSystemService,
  PlatformToolService,
  PlatformWorkshopService,
  PlatformWorkflowLineageService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformAgentStudioService } from "../../platform/agents/platform_agent_contract.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformResourceManagementService } from "../../platform/resource-management/platform_resource_management.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type {FoundryPooledIndexPolicyLoader} from "./drawing_document_pooled_index_producer.js";

export interface PlatformCoreToolServiceDependencies {
  cadVisualAnalyze?: (request: import("../../platform/cad/cad_visual_analysis.js").CadVisualRequest) => Promise<import("../../platform/cad/cad_visual_analysis.js").CadVisualResult>;
  /** Server composition override only; no HTTP/client qualification or codec switch. */
  drawingDocumentPooledIndexPolicy?: FoundryPooledIndexPolicyLoader;
  actions?: () => PlatformActionService | undefined;
  agents?: () => PlatformCoreAgentRuntimeOperations | undefined;
  auth?: () => Pick<PlatformAuthService, "resolveObjectSecurityPrincipal"> | undefined;
  analysis?: () => PlatformCoreAnalysisOperations | undefined;
  applications?: () => PlatformCoreApplicationRegistryOperations | undefined;
  assetGraph?: () => PlatformCoreAssetGraphOperations | undefined;
  code?: (tenant?: PlatformTenantScope) => PlatformCoreCodeOperations | undefined;
  dataConnection?: () => PlatformCoreDataConnectionOperations | undefined;
  foundryConfig?: () => PlatformCoreFoundryConfigOperations | undefined;
  logic?: () => PlatformLogicService | undefined;
  mcp?: () => PlatformCoreMcpOperations | undefined;
  memory?: () => PlatformMemoryService | undefined;
  modelStudio?: () => PlatformCoreModelStudioOperations | undefined;
  modelResources?: () => PlatformCoreModelResourceOperations | undefined;
  objects?: PlatformObjectService;
  pipeline?: () => PlatformCorePipelineOperations | undefined;
  projects?: () => PlatformProjectService | undefined;
  resourceManagement?: () => PlatformCoreResourceManagementOperations | undefined;
  sqlStudio?: () => PlatformCoreSqlStudioOperations | undefined;
  system?: () => PlatformSystemService | undefined;
  toolResults?: () => Pick<PlatformToolService, "getResult"> | undefined;
  workshop?: () => PlatformCoreWorkshopOperations | undefined;
  workflowLineage?: () => PlatformCoreWorkflowLineageOperations | undefined;
}

export type PlatformCoreAgentRuntimeOperations = Pick<
  PlatformAgentStudioService,
  | "list"
  | "listRuns"
  | "listJobs"
  | "listHarnessRuns"
  | "listHarnessSuites"
  | "getProviderUsageSnapshot"
  | "getRuntimeBudgetPolicy"
  | "getPublishedApp"
>;
export type PlatformCoreAgentRuntimeFilters = NonNullable<Parameters<PlatformCoreAgentRuntimeOperations["listRuns"]>[2]>;
export type PlatformCoreAgentProviderActor = NonNullable<Parameters<NonNullable<PlatformCoreAgentRuntimeOperations["getProviderUsageSnapshot"]>>[2]>;
export type PlatformCoreAnalysisOperations = Pick<PlatformAnalysisService, "workspace">;
export type PlatformCoreApplicationRegistryOperations = Pick<PlatformApplicationRegistryService, "list">;
export type PlatformCoreAssetGraphOperations = Pick<PlatformAssetGraphService, "hasPersistedAssetGraph" | "materialize" | "query">;
export type PlatformCoreCodeOperations = Pick<
  PlatformFoundryCodeService,
  "listRepositories" | "listBranches" | "listChecks" | "listBuilds" | "getChanges" | "getLineage"
>;
export type PlatformCoreDataConnectionOperations = Pick<
  PlatformDataConnectionService,
  "registry" | "queryGovernedDataset" | "discoverSources" | "connectorObjectPreview"
>;
export type PlatformCoreFoundryConfigOperations = Pick<PlatformFoundryConfigService, "workspace" | "listDrafts" | "listOntologyOverlayApprovals">;
export type PlatformCoreModelStudioOperations = Pick<PlatformModelStudioService, "workspace">;
export type PlatformCoreModelResourceOperations = Pick<PlatformModelResourceRegistryService, "registry">;
export type PlatformCoreMcpOperations = Pick<PlatformMcpService, "toolSurface">;
export type PlatformCorePipelineOperations = Pick<PlatformPipelineService, "graph"> & Partial<Pick<PlatformPipelineService, "workspace">>;
export type PlatformCoreSqlStudioOperations = Pick<PlatformSqlStudioService, "workspace">;
export type PlatformCoreWorkshopOperations = Pick<PlatformWorkshopService, "listDrafts" | "listPublishedApps">;
export type PlatformCoreWorkflowLineageOperations = Pick<PlatformWorkflowLineageService, "lineage">;
export type PlatformCoreResourceManagementOperations = Pick<
  PlatformResourceManagementService,
  "listAipUsage" | "listResourceQueues"
> & Partial<Pick<
  PlatformResourceManagementService,
  "listUsageCost" | "listBudgets" | "listAnomalyDetectors"
>>;
export type PlatformCoreObjectProviderRegistryScope = NonNullable<Parameters<NonNullable<PlatformObjectService["providers"]>>[0]>;
export type PlatformCoreObjectProviderRegistryResponse = Awaited<ReturnType<NonNullable<PlatformObjectService["providers"]>>>;


export interface PlatformCoreToolRunOptions {
  operation?: import("../../platform/operations/platform_operation_registry.js").PlatformOperationInvocation;
  signal?: AbortSignal;
}
