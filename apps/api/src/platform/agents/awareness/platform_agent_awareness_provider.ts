import type { ActionTypeRegistryResponse } from "#shared/actions";
import type { PlatformAgentListResponse } from "#shared/agents";
import type { PlatformApplicationsResponse } from "#shared/applications";
import type { CodeBranch, CodeBuildRecord, CodeChangeSummary, CodeCheck, CodeLineage, CodeProjectContext, CodeRepository } from "#shared/code";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { FoundryConfigDraftRecord, FoundryConfigWorkspaceResponse } from "#shared/foundry-config";
import type { McpToolSurfaceResponse } from "#shared/mcp";
import type { PipelineGraphResponse } from "#shared/pipeline";
import type { ResourceManagementAipUsageSummary } from "#shared/resource-management";
import type { WorkshopDraftRecord, WorkshopPublishedAppRecord } from "#shared/workshop";
import type { PlatformMcpSurfaceOptions, PlatformObjectProviderRegistryResponse } from "../../../core/runtime/platform_runtime_services.js";
import { mapWithConcurrency, settleMapWithConcurrency } from "../../../core/limits/platform_concurrency.js";
import type { PlatformProjectAccessOptions, PlatformProjectRecord, PlatformProjectResourceFileRecord, PlatformProjectResourceRecord } from "../../projects/platform_project_contract.js";
import type { PlatformAgentAwarenessCodeRepositoryRow } from "./platform_agent_awareness_catalog_summaries.js";
import type {
PlatformAgentAwarenessActionTypeCatalogSummary,
PlatformAgentAwarenessAgentFilters,
PlatformAgentAwarenessAgentCatalogSummary,
PlatformAgentAwarenessAnalysisCatalogSummary,
PlatformAgentAwarenessApplicationCatalogSummary,
PlatformAgentAwarenessAssetGraphSummary,
PlatformAgentAwarenessCodeCatalogSummary,
PlatformAgentAwarenessDataConnectionCatalogSummary,
PlatformAgentAwarenessFoundryConfigCatalogSummary,
PlatformAgentAwarenessLogicFunctionCatalogSummary,
PlatformAgentAwarenessLongTurnMemorySummary,
PlatformAgentAwarenessMcpToolCatalogSummary,
PlatformAgentAwarenessModelResourceCatalogSummary,
PlatformAgentAwarenessModelStudioCatalogSummary,
PlatformAgentAwarenessObjectProviderCatalogSummary,
PlatformAgentAwarenessPipelineCatalogSummary,
PlatformAgentAwarenessProvider,
PlatformAgentAwarenessProviderOptions,
PlatformAgentAwarenessResourceFilesSummary,
PlatformAgentAwarenessResourceManagementSummary,
PlatformAgentAwarenessResourceTypeSummary,
PlatformAgentAwarenessRuntimeStateSummary,
PlatformAgentAwarenessSearchResult,
PlatformAgentAwarenessSqlStudioCatalogSummary,
PlatformAgentAwarenessWorkflowLineageSummary,
PlatformAgentAwarenessWorkshopCatalogSummary
} from "./platform_agent_awareness_types.js";
import type { PlatformAgentAwarenessAnalysisWorkspaceRow, PlatformAgentAwarenessModelStudioWorkspaceRow, PlatformAgentAwarenessSqlStudioWorkspaceRow } from "./platform_agent_awareness_workspace_summaries.js";
import {
agentCatalogSummary,
agentFiltersFromRequest,
awarenessSearchQuery,
boundedLimit,
cleanString,
globalIndexFromResults,
identityFromRequest,
logicFunctionCatalogSummary,
objectAccessFromRequest,
objectProviderCatalogSummary,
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
resourceFileCandidates,
resourceFilesSummary,
resourceTypeCatalogSummary,
runtimeStateSummary,
searchPreview,
searchResultSummary,
tenantScopeFromAccess,
uniqueStrings
} from "./platform_agent_awareness_common.js";
import { analysisCatalogSummary, modelStudioCatalogSummary, sqlStudioCatalogSummary } from "./platform_agent_awareness_workspace_summaries.js";
import {
actionTypeCatalogSummary,
applicationCatalogSummary,
assetGraphCatalogSummary,
assetGraphVisibilityRequest,
codeCatalogAwarenessSummary,
codeProjectContextFromProject,
codeRepositoryIdentityKey,
dataConnectionCatalogSummary,
fallbackCodeProjectContext,
foundryConfigCatalogSummary,
longTurnMemorySummary,
mcpToolCatalogSummary,
modelResourceCatalogSummary,
optionalCodeAwarenessDetail,
pipelineCatalogSummary,
resourceManagementSummary,
workflowLineageSummary,
workshopCatalogSummary
} from "./platform_agent_awareness_catalog_summaries.js";
const AGENT_AWARENESS_SCOPE_READ_CONCURRENCY = 4;
const AGENT_AWARENESS_CODE_REPOSITORY_READ_CONCURRENCY = 3;

export function createPlatformAgentAwarenessProvider(
  options: PlatformAgentAwarenessProviderOptions
): PlatformAgentAwarenessProvider {
  return {
    async collect(request) {
      const projectId = cleanString(request.request.projectId) ?? cleanString(request.draft.projectId);
      const currentResourceId = cleanString(request.request.resourceId) ?? cleanString(request.draft.resourceId);
      const access = projectAccessFromRequest(request.request);
      const identity = identityFromRequest(request.request);
      const maxProjects = boundedLimit(request.maxProjects, 8, 20);
      const maxResources = boundedLimit(request.maxResources, 12, 30);
      const maxResourceTypes = boundedLimit(request.maxResourceTypes, 20, 60);
      const maxResourceManagementItems = boundedLimit(request.maxResourceManagementItems, 6, 20);
      const maxResourceFileResources = boundedLimit(request.maxResourceFileResources, 12, 30);
      const maxResourceFilesPerResource = boundedLimit(request.maxResourceFilesPerResource, 8, 20);
      const maxRuntimeStateItems = boundedLimit(request.maxRuntimeStateItems, 5, 12);
      const maxAgentCatalogItems = boundedLimit(request.maxAgentCatalogItems, 8, 20);
      const maxApplicationItems = boundedLimit(request.maxApplicationItems, 8, 20);
      const maxWorkshopItems = boundedLimit(request.maxWorkshopItems, 8, 24);
      const maxAnalysisItems = boundedLimit(request.maxAnalysisItems, 8, 24);
      const maxSqlStudioItems = boundedLimit(request.maxSqlStudioItems, 8, 24);
      const maxModelStudioItems = boundedLimit(request.maxModelStudioItems, 8, 24);
      const maxModelResourceItems = boundedLimit(request.maxModelResourceItems, 8, 20);
      const maxActionTypeItems = boundedLimit(request.maxActionTypeItems, 8, 20);
      const maxMcpToolItems = boundedLimit(request.maxMcpToolItems, 10, 30);
      const maxAssetGraphItems = boundedLimit(request.maxAssetGraphItems, 10, 40);
      const maxPipelineItems = boundedLimit(request.maxPipelineItems, 8, 30);
      const maxFoundryConfigItems = boundedLimit(request.maxFoundryConfigItems, 8, 30);
      const maxCodeItems = boundedLimit(request.maxCodeItems, 8, 30);
      const maxLogicFunctionItems = boundedLimit(request.maxLogicFunctionItems, 8, 20);
      const maxDataConnectionItems = boundedLimit(request.maxDataConnectionItems, 8, 20);
      const maxMemoryDatasets = boundedLimit(request.maxMemoryDatasets, 8, 20);
      const maxLineageItems = boundedLimit(request.maxLineageItems, 8, 20);
      const globalIndexLimit = boundedLimit(request.globalIndexLimit, 80, 120);
      const searchLimit = boundedLimit(request.searchLimit, 5, 10);
      const notes: string[] = [];

      let project: PlatformProjectRecord | undefined;
      let resources: PlatformProjectResourceRecord[] = [];
      let visibleProjects: PlatformProjectRecord[] = [];
      let resourceTypeCatalog: PlatformAgentAwarenessResourceTypeSummary[] = [];
      const resourcesByProjectId = new Map<string, PlatformProjectResourceRecord[]>();
      let projectIdsToLoad: string[] = [];

      if (options.projects) {
        const [projectsResult, resourceTypesResult] = await Promise.allSettled([
          options.projects.listProjects({ limit: maxProjects, status: "active", ...access }),
          options.projects.listResourceTypes()
        ]);
        if (projectsResult.status === "fulfilled") {
          visibleProjects = projectsResult.value.items;
        } else {
          notes.push(`Account project inventory unavailable: ${projectsResult.reason instanceof Error ? projectsResult.reason.message : String(projectsResult.reason)}`);
        }
        if (resourceTypesResult.status === "fulfilled") {
          resourceTypeCatalog = resourceTypeCatalogSummary(resourceTypesResult.value.resourceTypes, maxResourceTypes);
        } else {
          notes.push(`Resource type catalog unavailable: ${resourceTypesResult.reason instanceof Error ? resourceTypesResult.reason.message : String(resourceTypesResult.reason)}`);
        }

        projectIdsToLoad = uniqueStrings(projectId
          ? [projectId]
          : visibleProjects.map((visibleProject) => visibleProject.projectId)
        ).slice(0, projectId ? 1 : maxProjects);
        if (projectIdsToLoad.length && options.projects.searchResources) {
          try {
            const response = await options.projects.searchResources({
              limit: Math.min(500, Math.max(200, projectIdsToLoad.length * maxResources)),
              projectIds: projectIdsToLoad,
              status: null,
              ...access
            });
            for (const resource of response.items) {
              const group = resourcesByProjectId.get(resource.projectId) ?? [];
              if (group.length < 200) {
                group.push(resource);
                resourcesByProjectId.set(resource.projectId, group);
              }
            }
          } catch (error) {
            notes.push(`Project resource projection search unavailable: ${error instanceof Error ? error.message : String(error)}`);
          }
        } else if (projectIdsToLoad.length) {
          notes.push("Project resource projection search unavailable: Agent awareness project-resource projection search is not attached");
        }

        if (projectId) {
          const projectResult = await Promise.resolve(options.projects.getProject(projectId, access)).catch((error: unknown) => {
            notes.push(`Project summary unavailable: ${error instanceof Error ? error.message : String(error)}`);
            return null;
          });
          project = projectResult?.project ?? visibleProjects.find((visibleProject) => visibleProject.projectId === projectId);
          resources = resourcesByProjectId.get(projectId) ?? [];
          visibleProjects = project
            ? [project]
            : visibleProjects.filter((visibleProject) => visibleProject.projectId === projectId);
        }
      } else if (!options.projects) {
        notes.push("Project service is not attached to Agent Studio awareness.");
      }

      const query = awarenessSearchQuery(request.input);
      let currentProjectSearchResults: PlatformAgentAwarenessSearchResult[] = [];
      let accountSearchResults: PlatformAgentAwarenessSearchResult[] = [];
      let globalIndexResults: PlatformAgentAwarenessSearchResult[] = [];
      let objectProviders: PlatformAgentAwarenessObjectProviderCatalogSummary | undefined;
      let applications: PlatformAgentAwarenessApplicationCatalogSummary | undefined;
      let workshop: PlatformAgentAwarenessWorkshopCatalogSummary | undefined;
      let analysis: PlatformAgentAwarenessAnalysisCatalogSummary | undefined;
      let sqlStudio: PlatformAgentAwarenessSqlStudioCatalogSummary | undefined;
      let modelStudio: PlatformAgentAwarenessModelStudioCatalogSummary | undefined;
      let modelResources: PlatformAgentAwarenessModelResourceCatalogSummary | undefined;
      let actionTypes: PlatformAgentAwarenessActionTypeCatalogSummary | undefined;
      let mcpTools: PlatformAgentAwarenessMcpToolCatalogSummary | undefined;
      let assetGraph: PlatformAgentAwarenessAssetGraphSummary | undefined;
      let dataConnections: PlatformAgentAwarenessDataConnectionCatalogSummary | undefined;
      let pipelines: PlatformAgentAwarenessPipelineCatalogSummary | undefined;
      let foundryConfig: PlatformAgentAwarenessFoundryConfigCatalogSummary | undefined;
      let code: PlatformAgentAwarenessCodeCatalogSummary | undefined;
      let longTurnMemory: PlatformAgentAwarenessLongTurnMemorySummary | undefined;
      let workflowLineage: PlatformAgentAwarenessWorkflowLineageSummary | undefined;
      let resourceManagement: PlatformAgentAwarenessResourceManagementSummary | undefined;
      let resourceFiles: PlatformAgentAwarenessResourceFilesSummary | undefined;
      let runtimeState: PlatformAgentAwarenessRuntimeStateSummary | undefined;
      let agentCatalog: PlatformAgentAwarenessAgentCatalogSummary | undefined;
      let logicFunctions: PlatformAgentAwarenessLogicFunctionCatalogSummary | undefined;

      if (options.projects?.listResourceFiles && projectIdsToLoad.length) {
        const fileCandidates = resourceFileCandidates(
          resourcesByProjectId,
          projectIdsToLoad,
          projectId,
          currentResourceId,
          maxResourceFileResources
        );
        const fileResults = await settleMapWithConcurrency(
          fileCandidates,
          AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
          async (resource) => {
            const result = await options.projects!.listResourceFiles(resource.projectId, resource.resourceId, {
              limit: maxResourceFilesPerResource,
              ...access
            });
            return {
              resource,
              files: result.items,
              total: typeof result.total === "number" ? result.total : result.items.length
            };
          }
        );
        const fileRows: Array<{
          resource: PlatformProjectResourceRecord;
          files: PlatformProjectResourceFileRecord[];
          total: number;
        }> = [];
        for (const result of fileResults) {
          if (result.status === "fulfilled") {
            fileRows.push(result.value);
          } else {
            notes.push(`Project resource files unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
          }
        }
        if (fileCandidates.length) {
          resourceFiles = resourceFilesSummary(fileRows, fileCandidates.length, maxResourceFilesPerResource);
        }
      }

      if (options.objects?.providers) {
        const visibleProjectIds = uniqueStrings([
          projectId,
          ...visibleProjects.map((visibleProject) => visibleProject.projectId)
        ]).slice(0, maxProjects + (projectId ? 1 : 0));
        const providerScopes: Array<
          { scope: "project"; projectId: string }
          | { scope: "global" }
        > = visibleProjectIds.length
          ? visibleProjectIds.map((visibleProjectId) => ({
              scope: "project" as const,
              projectId: visibleProjectId
            }))
          : [{ scope: "global" as const }];
        const providerResults = await settleMapWithConcurrency(
          providerScopes,
          AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
          (scope) => options.objects!.providers!(scope, objectAccessFromRequest(
            request.request,
            "projectId" in scope ? { projectId: scope.projectId } : {}
          ))
        );
        const registries: PlatformObjectProviderRegistryResponse[] = [];
        for (const result of providerResults) {
          if (result.status === "fulfilled") {
            registries.push(result.value);
          } else {
            notes.push(`Object provider registry unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
          }
        }
        objectProviders = objectProviderCatalogSummary(registries, visibleProjectIds, maxResourceTypes);
      }

      const applicationRegistry = resolveApplicationRegistry(options.applications);
      if (applicationRegistry) {
        const visibleApplicationProjectIds = uniqueStrings([
          projectId,
          ...visibleProjects.map((visibleProject) => visibleProject.projectId)
        ]).slice(0, maxProjects + (projectId ? 1 : 0));
        const applicationTenant = tenantScopeFromAccess(access);
        const applicationScopes = visibleApplicationProjectIds.length
          ? visibleApplicationProjectIds.map((visibleProjectId) => ({ ...applicationTenant, projectId: visibleProjectId }))
          : [{ ...applicationTenant }];
        const applicationResults = await settleMapWithConcurrency(
          applicationScopes,
          AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
          (scope) => applicationRegistry.list({
            limit: maxApplicationItems,
            ...scope
          })
        );
        const responses: PlatformApplicationsResponse[] = [];
        for (const result of applicationResults) {
          if (result.status === "fulfilled") {
            responses.push(result.value);
          } else {
            notes.push(`Application catalog unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
          }
        }
        if (responses.length) {
          applications = applicationCatalogSummary(responses, visibleApplicationProjectIds, maxApplicationItems);
        }
      }

      const workshopService = resolveWorkshop(options.workshop);
      if (workshopService) {
        const visibleWorkshopProjectIds = uniqueStrings([
          projectId,
          ...visibleProjects.map((visibleProject) => visibleProject.projectId)
        ]).slice(0, maxProjects + (projectId ? 1 : 0));
        const workshopScopes = visibleWorkshopProjectIds.map((visibleProjectId) => ({
          ...access,
          projectId: visibleProjectId
        }));
        const [draftResults, publishedResults] = await Promise.all([
          settleMapWithConcurrency(
            workshopScopes,
            AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
            (scope) => workshopService.listDrafts(scope)
          ),
          settleMapWithConcurrency(
            workshopScopes,
            AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
            (scope) => workshopService.listPublishedApps(scope)
          )
        ]);
        const drafts: WorkshopDraftRecord[] = [];
        const published: WorkshopPublishedAppRecord[] = [];
        for (let index = 0; index < draftResults.length; index += 1) {
          const result = draftResults[index];
          if (result?.status === "fulfilled") {
            drafts.push(...result.value);
          } else if (result?.status === "rejected") {
            notes.push(`Workshop drafts unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
          }
        }
        for (let index = 0; index < publishedResults.length; index += 1) {
          const result = publishedResults[index];
          if (result?.status === "fulfilled") {
            published.push(...result.value);
          } else if (result?.status === "rejected") {
            notes.push(`Workshop published apps unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
          }
        }
        if (drafts.length || published.length) {
          workshop = workshopCatalogSummary(drafts, published, visibleWorkshopProjectIds, maxWorkshopItems);
        }
      }

      const analysisService = resolveAnalysis(options.analysis);
      if (analysisService) {
        const visibleAnalysisProjectIds = uniqueStrings([
          projectId,
          ...visibleProjects.map((visibleProject) => visibleProject.projectId)
        ]).slice(0, maxProjects + (projectId ? 1 : 0));
        const analysisScopes = visibleAnalysisProjectIds.length
          ? visibleAnalysisProjectIds.map((visibleProjectId) => ({
              ...objectAccessFromRequest(request.request, { projectId: visibleProjectId }),
              locale: "en-US",
              objectSetLimit: maxAnalysisItems,
              persistObjectSets: false
            }))
          : [{ ...objectAccessFromRequest(request.request, {}), locale: "en-US", objectSetLimit: maxAnalysisItems, persistObjectSets: false }];
        const analysisResults = await settleMapWithConcurrency(
          analysisScopes,
          AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
          (scope) => analysisService.workspace(scope)
        );
        const rows: PlatformAgentAwarenessAnalysisWorkspaceRow[] = [];
        for (let index = 0; index < analysisResults.length; index += 1) {
          const result = analysisResults[index];
          const scope = analysisScopes[index];
          if (result?.status === "fulfilled") {
            rows.push({ projectId: scope && "projectId" in scope ? scope.projectId : undefined, workspace: result.value });
          } else if (result?.status === "rejected") {
            notes.push(`Analysis workspace unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
          }
        }
        if (rows.length) {
          analysis = analysisCatalogSummary(rows, visibleAnalysisProjectIds, maxAnalysisItems);
        }
      }

      const sqlStudioService = resolveSqlStudio(options.sqlStudio);
      if (sqlStudioService) {
        const visibleSqlStudioProjectIds = uniqueStrings([
          projectId,
          ...visibleProjects.map((visibleProject) => visibleProject.projectId)
        ]).slice(0, maxProjects + (projectId ? 1 : 0));
        const sqlStudioResults = await settleMapWithConcurrency(
          visibleSqlStudioProjectIds,
          AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
          (visibleProjectId) => sqlStudioService.workspace({
            ...access,
            projectId: visibleProjectId
          })
        );
        const rows: PlatformAgentAwarenessSqlStudioWorkspaceRow[] = [];
        for (let index = 0; index < sqlStudioResults.length; index += 1) {
          const result = sqlStudioResults[index];
          const visibleProjectId = visibleSqlStudioProjectIds[index];
          if (result?.status === "fulfilled") {
            rows.push({ projectId: visibleProjectId, workspace: result.value });
          } else if (result?.status === "rejected") {
            notes.push(`SQL Studio workspace unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
          }
        }
        if (rows.length) {
          sqlStudio = sqlStudioCatalogSummary(rows, visibleSqlStudioProjectIds, maxSqlStudioItems);
        }
      }

      const modelStudioService = resolveModelStudio(options.modelStudio);
      if (modelStudioService) {
        const visibleModelStudioProjectIds = uniqueStrings([
          projectId,
          ...visibleProjects.map((visibleProject) => visibleProject.projectId)
        ]).slice(0, maxProjects + (projectId ? 1 : 0));
        const modelStudioResults = await settleMapWithConcurrency(
          visibleModelStudioProjectIds,
          AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
          (visibleProjectId) => modelStudioService.workspace({
            ...access,
            projectId: visibleProjectId
          })
        );
        const rows: PlatformAgentAwarenessModelStudioWorkspaceRow[] = [];
        for (let index = 0; index < modelStudioResults.length; index += 1) {
          const result = modelStudioResults[index];
          const visibleProjectId = visibleModelStudioProjectIds[index];
          if (result?.status === "fulfilled") {
            rows.push({ projectId: visibleProjectId, workspace: result.value });
          } else if (result?.status === "rejected") {
            notes.push(`Model Studio workspace unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
          }
        }
        if (rows.length) {
          modelStudio = modelStudioCatalogSummary(rows, visibleModelStudioProjectIds, maxModelStudioItems);
        }
      }

      if (options.dataConnection) {
        const visibleDataConnectionProjectIds = uniqueStrings([
          projectId,
          ...visibleProjects.map((visibleProject) => visibleProject.projectId)
        ]).slice(0, maxProjects + (projectId ? 1 : 0));
        const registryScopes = visibleDataConnectionProjectIds.length
          ? visibleDataConnectionProjectIds.map((visibleProjectId) => ({
              ...access,
              projectId: visibleProjectId
            }))
          : [{ ...access }];
        const dataConnectionResults = await settleMapWithConcurrency(
          registryScopes,
          AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
          (scope) => options.dataConnection!.registry(scope)
        );
        const registries: DataConnectionRegistryResponse[] = [];
        for (const result of dataConnectionResults) {
          if (result.status === "fulfilled") {
            registries.push(result.value);
          } else {
            notes.push(`Data Connection catalog unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
          }
        }
        if (registries.length) {
          dataConnections = dataConnectionCatalogSummary(registries, visibleDataConnectionProjectIds, maxDataConnectionItems);
        }
      }

      if (options.pipeline) {
        const visiblePipelineProjectIds = uniqueStrings([
          projectId,
          ...visibleProjects.map((visibleProject) => visibleProject.projectId)
        ]).slice(0, maxProjects + (projectId ? 1 : 0));
        const graphScopes: Array<PlatformProjectAccessOptions & { projectId?: string }> = visiblePipelineProjectIds.length
          ? visiblePipelineProjectIds.map((visibleProjectId) => ({
              ...access,
              projectId: visibleProjectId
            }))
          : [{ ...access }];
        const pipelineGraphResults = await settleMapWithConcurrency(
          graphScopes,
          AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
          (scope) => options.pipeline!.graph({ limit: maxPipelineItems }, scope)
        );
        const graphs: Array<{ projectId?: string; graph: PipelineGraphResponse }> = [];
        for (let index = 0; index < pipelineGraphResults.length; index += 1) {
          const result = pipelineGraphResults[index];
          const scope = graphScopes[index];
          if (result?.status === "fulfilled") {
            graphs.push({ projectId: scope?.projectId, graph: result.value });
          } else if (result?.status === "rejected") {
            notes.push(`Pipeline graph unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
          }
        }
        if (graphs.length) {
          pipelines = pipelineCatalogSummary(graphs, visiblePipelineProjectIds, maxPipelineItems);
        }
      }

      const foundryConfigService = resolveFoundryConfig(options.foundryConfig);
      if (foundryConfigService) {
        const foundryConfigTenant = tenantScopeFromAccess(access);
        const visibleFoundryConfigProjectIds = uniqueStrings([
          projectId,
          ...visibleProjects.map((visibleProject) => visibleProject.projectId)
        ]).slice(0, maxProjects + (projectId ? 1 : 0));
        const configScopes = visibleFoundryConfigProjectIds.length
          ? visibleFoundryConfigProjectIds.map((visibleProjectId) => ({ ...foundryConfigTenant, projectId: visibleProjectId }))
          : [{ ...foundryConfigTenant }];
        const [workspaceResults, draftResults, approvalResult] = await Promise.all([
          settleMapWithConcurrency(
            configScopes,
            AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
            (scope) => foundryConfigService.workspace(scope)
          ),
          settleMapWithConcurrency(
            configScopes,
            AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
            (scope) => foundryConfigService.listDrafts({
              limit: maxFoundryConfigItems,
              ...scope
            })
          ),
          foundryConfigService.listOntologyOverlayApprovals({
            limit: maxFoundryConfigItems,
            ...foundryConfigTenant
          }).then(
            (approvals) => ({ status: "fulfilled" as const, value: approvals }),
            (reason: unknown) => ({ status: "rejected" as const, reason })
          )
        ]);
        const workspaces: FoundryConfigWorkspaceResponse[] = [];
        const drafts: FoundryConfigDraftRecord[] = [];
        for (const result of workspaceResults) {
          if (result.status === "fulfilled") {
            workspaces.push(result.value);
          } else {
            notes.push(`Foundry Config workspace unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
          }
        }
        for (const result of draftResults) {
          if (result.status === "fulfilled") {
            drafts.push(...result.value);
          } else {
            notes.push(`Foundry Config drafts unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
          }
        }
        const approvals = approvalResult.status === "fulfilled" ? approvalResult.value : [];
        if (approvalResult.status === "rejected") {
          notes.push(`Foundry Config overlay approvals unavailable: ${approvalResult.reason instanceof Error ? approvalResult.reason.message : String(approvalResult.reason)}`);
        }
        if (workspaces.length || drafts.length || approvals.length) {
          foundryConfig = foundryConfigCatalogSummary(workspaces, drafts, approvals, visibleFoundryConfigProjectIds, maxFoundryConfigItems);
        }
      }

      const codeService = resolveCode(options.code, tenantScopeFromAccess(access));
      if (codeService) {
        const visibleCodeProjectIds = uniqueStrings([
          projectId,
          ...visibleProjects.map((visibleProject) => visibleProject.projectId)
        ]).slice(0, maxProjects + (projectId ? 1 : 0));
        const projectById = new Map([
          ...(project ? [[project.projectId, project] as const] : []),
          ...visibleProjects.map((visibleProject) => [visibleProject.projectId, visibleProject] as const)
        ]);
        const repositoryScopes: Array<CodeProjectContext | undefined> = visibleCodeProjectIds.length
          ? visibleCodeProjectIds.map((visibleProjectId) =>
              projectById.has(visibleProjectId)
                ? codeProjectContextFromProject(projectById.get(visibleProjectId)!)
                : fallbackCodeProjectContext(visibleProjectId))
          : [undefined];
        const repositoryResults = await settleMapWithConcurrency(
          repositoryScopes,
          AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
          (scope) => codeService.listRepositories(scope)
        );
        const repositoriesByKey = new Map<string, { repo: CodeRepository; projectContext?: CodeProjectContext }>();
        for (let index = 0; index < repositoryResults.length; index += 1) {
          const result = repositoryResults[index];
          const scope = repositoryScopes[index];
          if (result?.status === "fulfilled") {
            for (const repo of result.value) {
              repositoriesByKey.set(codeRepositoryIdentityKey(repo, scope), { repo, projectContext: scope });
            }
          } else if (result?.status === "rejected") {
            notes.push(`Code repositories unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
          }
        }
        const repositories = Array.from(repositoriesByKey.values())
          .sort((left, right) =>
            right.repo.updatedAt.localeCompare(left.repo.updatedAt) ||
            left.repo.name.localeCompare(right.repo.name) ||
            left.repo.repoId.localeCompare(right.repo.repoId)
          )
          .slice(0, maxCodeItems);
        const codeRows = await mapWithConcurrency(
          repositories,
          AGENT_AWARENESS_CODE_REPOSITORY_READ_CONCURRENCY,
          async ({ repo, projectContext: repoProjectContext }) => {
            const [branchResult, checkResult, buildResult, changeResult, lineageResult] = await Promise.all([
              optionalCodeAwarenessDetail(() => codeService.listBranches(repo.repoId, repoProjectContext), [] as CodeBranch[]),
              optionalCodeAwarenessDetail(() => codeService.listChecks(repo.repoId), [] as CodeCheck[]),
              optionalCodeAwarenessDetail(() => codeService.listBuilds({ repoId: repo.repoId, limit: maxCodeItems }), [] as CodeBuildRecord[]),
              optionalCodeAwarenessDetail<CodeChangeSummary | undefined>(() => codeService.getChanges(repo.repoId, repoProjectContext), undefined),
              optionalCodeAwarenessDetail<CodeLineage | undefined>(() => codeService.getLineage(repo.repoId), undefined)
            ]);
            if (branchResult.status === "rejected") notes.push(`Code branches unavailable for ${repo.repoId}: ${branchResult.reason instanceof Error ? branchResult.reason.message : String(branchResult.reason)}`);
            if (checkResult.status === "rejected") notes.push(`Code checks unavailable for ${repo.repoId}: ${checkResult.reason instanceof Error ? checkResult.reason.message : String(checkResult.reason)}`);
            if (buildResult.status === "rejected") notes.push(`Code builds unavailable for ${repo.repoId}: ${buildResult.reason instanceof Error ? buildResult.reason.message : String(buildResult.reason)}`);
            if (changeResult.status === "rejected") notes.push(`Code changes unavailable for ${repo.repoId}: ${changeResult.reason instanceof Error ? changeResult.reason.message : String(changeResult.reason)}`);
            if (lineageResult.status === "rejected") notes.push(`Code lineage unavailable for ${repo.repoId}: ${lineageResult.reason instanceof Error ? lineageResult.reason.message : String(lineageResult.reason)}`);
            return {
              repo,
              projectContext: repoProjectContext,
              branches: branchResult.status === "fulfilled" ? branchResult.value : [],
              checks: checkResult.status === "fulfilled" ? checkResult.value : [],
              builds: buildResult.status === "fulfilled" ? buildResult.value : [],
              ...(changeResult.status === "fulfilled" && changeResult.value ? { changes: changeResult.value } : {}),
              ...(lineageResult.status === "fulfilled" && lineageResult.value ? { lineage: lineageResult.value } : {})
            } satisfies PlatformAgentAwarenessCodeRepositoryRow;
          }
        );
        if (codeRows.length) {
          code = codeCatalogAwarenessSummary(codeRows, visibleCodeProjectIds, maxCodeItems);
        }
      }

      if (options.modelResources) {
        const registry = await Promise.resolve(options.modelResources.registry(access)).catch((error: unknown) => {
          notes.push(`Model resource catalog unavailable: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        });
        if (registry) {
          modelResources = modelResourceCatalogSummary(registry, maxModelResourceItems);
        }
      }

      if (options.actions) {
        const visibleActionProjectIds = uniqueStrings([
          projectId,
          ...visibleProjects.map((visibleProject) => visibleProject.projectId)
        ]).slice(0, maxProjects + (projectId ? 1 : 0));
        const registryScopes: Array<string | undefined> = visibleActionProjectIds.length
          ? visibleActionProjectIds
          : [undefined];
        const actionRegistryResults = await settleMapWithConcurrency(
          registryScopes,
          AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
          (visibleProjectId) => visibleProjectId
            ? Promise.resolve(options.actions!.registryForScope(
                { projectId: visibleProjectId },
                objectAccessFromRequest(request.request, { projectId: visibleProjectId })
              ))
            : Promise.resolve(options.actions!.registry(objectAccessFromRequest(request.request, {})))
        );
        const registries: ActionTypeRegistryResponse[] = [];
        for (const result of actionRegistryResults) {
          if (result.status === "fulfilled") {
            registries.push(result.value);
          } else {
            notes.push(`Action Type catalog unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
          }
        }
        if (registries.length) {
          actionTypes = actionTypeCatalogSummary(registries, visibleActionProjectIds, maxActionTypeItems);
        }
      }

      if (options.mcp) {
        const visibleMcpProjectIds = uniqueStrings([
          projectId,
          ...visibleProjects.map((visibleProject) => visibleProject.projectId)
        ]).slice(0, maxProjects + (projectId ? 1 : 0));
        const surfaceScopes: PlatformMcpSurfaceOptions[] = visibleMcpProjectIds.length
          ? visibleMcpProjectIds.map((visibleProjectId) => ({
              scope: "project" as const,
              projectId: visibleProjectId,
              includeRuntimeTools: false
            }))
          : [{ scope: "global" as const, includeRuntimeTools: false }];
        const mcpSurfaceResults = await settleMapWithConcurrency(
          surfaceScopes,
          AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
          (scope) => options.mcp!.toolSurface(scope)
        );
        const surfaces: McpToolSurfaceResponse[] = [];
        for (const result of mcpSurfaceResults) {
          if (result.status === "fulfilled") {
            surfaces.push(result.value);
          } else {
            notes.push(`MCP tool surface unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
          }
        }
        if (surfaces.length) {
          mcpTools = mcpToolCatalogSummary(surfaces, visibleMcpProjectIds, maxMcpToolItems);
        }
      }

      if (options.assetGraph) {
        const visibleAssetGraphProjectIds = uniqueStrings([
          projectId,
          ...visibleProjects.map((visibleProject) => visibleProject.projectId)
        ]).slice(0, maxProjects + (projectId ? 1 : 0));
        const graphResult = await Promise.resolve(options.assetGraph.materialize({
          locale: "en-US",
          limit: maxAssetGraphItems,
          projectScope: {
            ...(access.organizationId ? { organizationId: access.organizationId } : {}),
            ...(access.spaceId ? { spaceId: access.spaceId } : {})
          },
          visibility: assetGraphVisibilityRequest(identity)
        })).catch((error: unknown) => {
          notes.push(`Platform asset graph unavailable: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        });
        if (graphResult) {
          assetGraph = assetGraphCatalogSummary(graphResult, visibleAssetGraphProjectIds, maxAssetGraphItems);
        }
      }

      if (options.logic) {
        const visibleLogicProjectIds = uniqueStrings([
          projectId,
          ...visibleProjects.map((visibleProject) => visibleProject.projectId)
        ]).slice(0, maxProjects + (projectId ? 1 : 0));
        const logicRegistry = await Promise.resolve(options.logic.registry(access)).catch((error: unknown) => {
          notes.push(`Logic function catalog unavailable: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        });
        if (logicRegistry) {
          logicFunctions = logicFunctionCatalogSummary(logicRegistry.functions, visibleLogicProjectIds, maxLogicFunctionItems);
        }
      }

      const agentOperations = resolveAgentOperations(options.agentOperations);
      if (agentOperations) {
        const filters = agentFiltersFromRequest(request.request, request.draft);
        const visibleAgentProjectIds = uniqueStrings([
          projectId,
          ...visibleProjects.map((visibleProject) => visibleProject.projectId)
        ]).slice(0, maxProjects + (projectId ? 1 : 0));
        const agentCatalogScopes: PlatformAgentAwarenessAgentFilters[] = visibleAgentProjectIds.length
          ? visibleAgentProjectIds.map((visibleProjectId) => ({
              projectId: visibleProjectId
            }))
          : [filters];
        const actor = {
          ...(identity?.userId ? { userId: identity.userId } : {}),
          ...(identity?.organizationId ? { organizationId: identity.organizationId } : {}),
          ...(identity?.teamId ? { teamId: identity.teamId } : identity?.teamIds?.[0] ? { teamId: identity.teamIds[0] } : {})
        };
        const agentCatalogPromise = settleMapWithConcurrency(
          agentCatalogScopes,
          AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
          (scope) => agentOperations.list(maxAgentCatalogItems, scope)
        ).then((results) => {
          const responses: PlatformAgentListResponse[] = [];
          for (const result of results) {
            if (result.status === "fulfilled") {
              responses.push(result.value);
            } else {
              notes.push(`Agent catalog unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
            }
          }
          return responses;
        });
        const [
          agentCatalogResult,
          runsResult,
          jobsResult,
          harnessRunsResult,
          harnessSuitesResult,
          providerUsageResult,
          runtimeBudgetPolicyResult
        ] = await Promise.allSettled([
          agentCatalogPromise,
          agentOperations.listRuns(request.draft.agentId, maxRuntimeStateItems, filters),
          agentOperations.listJobs(request.draft.agentId, maxRuntimeStateItems, filters),
          agentOperations.listHarnessRuns(request.draft.agentId, maxRuntimeStateItems, filters),
          agentOperations.listHarnessSuites(request.draft.agentId, maxRuntimeStateItems, filters),
          agentOperations.getProviderUsageSnapshot
            ? agentOperations.getProviderUsageSnapshot(request.draft.agentId, filters, actor)
            : Promise.resolve(null),
          agentOperations.getRuntimeBudgetPolicy
            ? agentOperations.getRuntimeBudgetPolicy(request.draft.agentId, filters)
            : Promise.resolve(null)
        ]);
        const noteRejected = (label: string, result: PromiseSettledResult<unknown>) => {
          if (result.status === "rejected") {
            notes.push(`${label} unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
          }
        };
        noteRejected("Agent catalog", agentCatalogResult);
        noteRejected("Agent recent runs", runsResult);
        noteRejected("Agent jobs", jobsResult);
        noteRejected("Agent harness runs", harnessRunsResult);
        noteRejected("Agent harness suites", harnessSuitesResult);
        noteRejected("Agent provider usage", providerUsageResult);
        noteRejected("Agent runtime budget policy", runtimeBudgetPolicyResult);
        if (agentCatalogResult.status === "fulfilled") {
          agentCatalog = agentCatalogSummary(agentCatalogResult.value, visibleAgentProjectIds, maxAgentCatalogItems);
        }
        runtimeState = runtimeStateSummary({
          draft: request.draft,
          runs: runsResult.status === "fulfilled" ? runsResult.value : null,
          jobs: jobsResult.status === "fulfilled" ? jobsResult.value : null,
          harnessRuns: harnessRunsResult.status === "fulfilled" ? harnessRunsResult.value : null,
          harnessSuites: harnessSuitesResult.status === "fulfilled" ? harnessSuitesResult.value : null,
          providerUsage: providerUsageResult.status === "fulfilled" ? providerUsageResult.value : null,
          runtimeBudgetPolicy: runtimeBudgetPolicyResult.status === "fulfilled" ? runtimeBudgetPolicyResult.value : null,
          maxItems: maxRuntimeStateItems
        });
      }

      if (options.system) {
        const currentScope = {
          ...(projectId ? { projectId } : {}),
          ...access
        };
        const [currentProjectSearch, globalIndexSearch] = await Promise.all([
          Promise.resolve(options.system.search(query, searchLimit, undefined, currentScope)),
          Promise.resolve(options.system.search("", globalIndexLimit, undefined, currentScope))
        ].map((searchPromise) => searchPromise.catch((error: unknown) => {
          notes.push(`Platform search unavailable: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        })));
        currentProjectSearchResults = currentProjectSearch?.results.map(searchResultSummary) ?? [];
        accountSearchResults = [];
        globalIndexResults = globalIndexSearch?.results.map(searchResultSummary) ?? [];
      } else {
        notes.push("System search is not attached to Agent Studio awareness.");
      }

      if (options.memory) {
        const visibleMemoryProjectIds = uniqueStrings([
          projectId,
          ...visibleProjects.map((visibleProject) => visibleProject.projectId)
        ]).slice(0, maxProjects + (projectId ? 1 : 0));
        if (visibleMemoryProjectIds.length && access.organizationId && access.spaceId) {
          const memoryResults = await settleMapWithConcurrency(
            visibleMemoryProjectIds,
            AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
            (visibleProjectId) => options.memory!.listLongTurn({
              organizationId: access.organizationId!,
              spaceId: access.spaceId!,
              projectId: visibleProjectId
            }, {modelAccess: request.modelAccess})
          );
          const datasets = memoryResults.flatMap((result) => result.status === "fulfilled" ? result.value.datasets : []);
          for (const result of memoryResults) {
            if (result.status === "rejected") {
              notes.push(`Long-turn memory inventory unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
            }
          }
          if (datasets.length || visibleMemoryProjectIds.length) {
            longTurnMemory = longTurnMemorySummary(datasets, visibleMemoryProjectIds, maxMemoryDatasets);
          }
        } else {
          notes.push("Long-turn memory inventory requires organization, space, and at least one visible project.");
        }
      }

      if (options.workflowLineage) {
        if (projectId && access.organizationId && access.spaceId) {
          const lineageResult = await Promise.resolve(options.workflowLineage.lineage("en-US", {
            organizationId: access.organizationId,
            spaceId: access.spaceId,
            projectId
          })).catch((error: unknown) => {
            notes.push(`Workflow lineage unavailable: ${error instanceof Error ? error.message : String(error)}`);
            return null;
          });
          if (lineageResult) {
            workflowLineage = workflowLineageSummary(lineageResult, maxLineageItems);
          }
        } else {
          notes.push("Workflow lineage inventory requires organization, space, and project scope.");
        }
      }

      if (options.resourceManagement) {
        const tenantScope = tenantScopeFromAccess(access);
        const visibleProjectIds = uniqueStrings([
          projectId,
          ...visibleProjects.map((visibleProject) => visibleProject.projectId)
        ]).slice(0, maxProjects + (projectId ? 1 : 0));
        if (tenantScope && visibleProjectIds.length) {
          const usageResults = await settleMapWithConcurrency(
            visibleProjectIds,
            AGENT_AWARENESS_SCOPE_READ_CONCURRENCY,
            (visibleProjectId) => Promise.resolve(options.resourceManagement?.listAipUsage({
              ...tenantScope,
              projectId: visibleProjectId,
              limit: 100
            }))
          );
          const usageSummaries: ResourceManagementAipUsageSummary[] = [];
          for (const result of usageResults) {
            if (result.status === "fulfilled" && result.value) {
              usageSummaries.push(result.value);
            } else if (result.status === "rejected") {
              notes.push(`Resource Management AIP usage unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
            }
          }
          const queues = await Promise.resolve(options.resourceManagement.listResourceQueues(tenantScope)).catch((error: unknown) => {
            notes.push(`Resource Management queues unavailable: ${error instanceof Error ? error.message : String(error)}`);
            return null;
          });
          resourceManagement = resourceManagementSummary(usageSummaries, queues, visibleProjectIds, maxResourceManagementItems);
        } else {
          notes.push("Resource Management awareness requires organization, space, and at least one visible project.");
        }
      }

      const accountProjects = visibleProjects.map((visibleProject) => projectInventorySummary(
        visibleProject,
        resourcesByProjectId.get(visibleProject.projectId) ?? [],
        visibleProject.projectId === projectId ? currentResourceId : undefined,
        5
      ));
      const searchPreviews = [
        searchPreview(projectId ? "current project" : "visible project", query, "current_project", currentProjectSearchResults)
      ];

      return {
        generatedAt: (options.now?.() ?? new Date()).toISOString(),
        ...(options.runtimeId ? { runtimeId: options.runtimeId } : {}),
        ...(identity ? { identity } : {}),
        scope: {
          permission: "actor_scoped",
          ...(identity?.userId ? { actor: identity.userId } : {}),
          ...(access.actorGroups?.length ? { actorGroups: access.actorGroups } : {}),
          ...(access.organizationId ? { organizationId: access.organizationId } : {}),
          ...(access.spaceId ? { spaceId: access.spaceId } : {}),
          ...(projectId ? { currentProjectId: projectId } : {})
        },
        account: {
          visibleProjectCount: accountProjects.length,
          projects: accountProjects,
          ...(resourceTypeCatalog.length ? { resourceTypeCatalog } : {})
        },
        ...(projectId ? { project: projectSummary(projectId, project, resources, currentResourceId, maxResources) } : {}),
        searchPreview: { query, results: currentProjectSearchResults.length ? currentProjectSearchResults : accountSearchResults },
        searchPreviews,
        globalIndex: globalIndexFromResults(globalIndexResults),
        ...(resourceFiles ? { resourceFiles } : {}),
        ...(longTurnMemory ? { longTurnMemory } : {}),
        ...(objectProviders ? { objectProviders } : {}),
        ...(applications ? { applications } : {}),
        ...(workshop ? { workshop } : {}),
        ...(analysis ? { analysis } : {}),
        ...(sqlStudio ? { sqlStudio } : {}),
        ...(modelStudio ? { modelStudio } : {}),
        ...(modelResources ? { modelResources } : {}),
        ...(actionTypes ? { actionTypes } : {}),
        ...(mcpTools ? { mcpTools } : {}),
        ...(assetGraph ? { assetGraph } : {}),
        ...(dataConnections ? { dataConnections } : {}),
        ...(pipelines ? { pipelines } : {}),
        ...(foundryConfig ? { foundryConfig } : {}),
        ...(code ? { code } : {}),
        ...(workflowLineage ? { workflowLineage } : {}),
        ...(resourceManagement ? { resourceManagement } : {}),
        ...(runtimeState ? { runtimeState } : {}),
        ...(agentCatalog ? { agentCatalog } : {}),
        ...(logicFunctions ? { logicFunctions } : {}),
        ...(notes.length ? { notes } : {})
      };
    }
  };
}
