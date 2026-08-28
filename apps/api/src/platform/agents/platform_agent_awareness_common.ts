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

import {
  PLATFORM_AGENT_LIST_AGENTS_TOOL_NAME,
  PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL_NAME,
  PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME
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

export function cleanString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function localizedTextValue(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    return cleanString(record.default) ?? cleanString(record.en) ?? cleanString(record["en-US"]);
  }
  return undefined;
}

export function cleanStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).map((item) => item.trim())
    : [];
}

export function boundedLimit(value: unknown, fallback: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(1, Math.min(Math.floor(value), max))
    : fallback;
}

export function uniqueStrings(values: Array<string | undefined>): string[] {
  return Array.from(new Set(values.filter((value): value is string => Boolean(value))));
}

export function uniqueRecordsById<T>(items: T[], id: (item: T) => string | undefined): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    const key = id(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

export function identityFromRequest(request: PlatformAgentRunRequest): PlatformAgentAwarenessIdentity | undefined {
  const credentialActor = request.credentialActor;
  const identity: PlatformAgentAwarenessIdentity = {
    ...(cleanString(credentialActor?.userId) ?? cleanString(request.actor)
      ? { userId: cleanString(credentialActor?.userId) ?? cleanString(request.actor) }
      : {}),
    ...(cleanString(credentialActor?.username) ? { username: cleanString(credentialActor?.username) } : {}),
    ...(cleanString(credentialActor?.displayName) ? { displayName: cleanString(credentialActor?.displayName) } : {}),
    ...(cleanString(credentialActor?.organizationId) ? { organizationId: cleanString(credentialActor?.organizationId) } : {}),
    ...(cleanString(credentialActor?.spaceId) ? { spaceId: cleanString(credentialActor?.spaceId) } : {}),
    ...(cleanString(credentialActor?.teamId) ? { teamId: cleanString(credentialActor?.teamId) } : {}),
    ...(cleanStringArray(credentialActor?.teamIds).length ? { teamIds: cleanStringArray(credentialActor?.teamIds) } : {})
  };
  return Object.keys(identity).length ? identity : undefined;
}

export function projectAccessFromRequest(request: PlatformAgentRunRequest): PlatformProjectAccessOptions {
  const identity = identityFromRequest(request);
  return {
    ...(identity?.userId ? { actor: identity.userId } : {}),
    ...(identity?.teamIds?.length ? { actorGroups: identity.teamIds } : identity?.teamId ? { actorGroups: [identity.teamId] } : {}),
    ...(identity?.organizationId ? { organizationId: identity.organizationId } : {}),
    ...(identity?.spaceId ? { spaceId: identity.spaceId } : {})
  };
}

export function tenantScopeFromAccess(access: PlatformProjectAccessOptions): PlatformTenantScope | undefined {
  return access.organizationId && access.spaceId
    ? {
        organizationId: access.organizationId,
        spaceId: access.spaceId
      }
    : undefined;
}

export function objectAccessFromRequest(
  request: PlatformAgentRunRequest,
  scope: Pick<PlatformObjectSetAccessRequest, "projectId" | "resourceId" | "resourceType">
): PlatformObjectSetAccessRequest | undefined {
  const identity = identityFromRequest(request);
  const projectId = cleanString(scope.projectId);
  const resourceId = cleanString(scope.resourceId);
  const resourceType = cleanString(scope.resourceType);
  if (!identity?.userId && !projectId && !resourceId && !resourceType) return undefined;
  return {
    mode: "read",
    ...(identity?.userId
      ? {
          principal: {
            id: identity.userId,
            displayName: identity.displayName ?? identity.username ?? identity.userId,
            roles: [],
            groups: identity.teamIds ?? (identity.teamId ? [identity.teamId] : []),
            permissions: [],
            source: "verified_session" as const
          }
        }
      : {}),
    ...(identity?.organizationId ? { organizationId: identity.organizationId } : {}),
    ...(identity?.spaceId ? { spaceId: identity.spaceId } : {}),
    ...(projectId ? { projectId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {})
  };
}

export function resourceSummary(resource: PlatformProjectResourceRecord): PlatformAgentAwarenessResourceSummary {
  return {
    resourceId: resource.resourceId,
    name: resource.name,
    kind: resource.kind,
    resourceType: resource.resourceType,
    status: resource.status,
    ...(resource.section ? { section: resource.section } : {}),
    ...(resource.tags.length ? { tags: resource.tags.slice(0, 6) } : {}),
    ...(typeof resource.fileCount === "number" ? { fileCount: resource.fileCount } : {}),
    ...(resource.fileNames?.length ? { fileNames: resource.fileNames.slice(0, 5) } : {})
  };
}

export function resourceFileSummary(file: PlatformProjectResourceFileRecord): PlatformAgentAwarenessResourceFileRecordSummary {
  return {
    fileId: file.fileId,
    fileName: file.fileName,
    sizeBytes: file.sizeBytes,
    sha256: file.sha256,
    createdAt: file.createdAt,
    createdBy: file.createdBy,
    ...(file.mimeType ? { mimeType: file.mimeType } : {})
  };
}

export function resourceFileCandidateScore(
  resource: PlatformProjectResourceRecord,
  currentProjectId: string | undefined,
  currentResourceId: string | undefined
): number {
  let score = 0;
  if (resource.projectId === currentProjectId) score += 1000;
  if (resource.resourceId === currentResourceId) score += 500;
  if (typeof resource.fileCount === "number" && resource.fileCount > 0) score += 100 + Math.min(resource.fileCount, 50);
  if (resource.files?.length) score += 80 + Math.min(resource.files.length, 50);
  if (resource.fileNames?.length) score += 60 + Math.min(resource.fileNames.length, 50);
  if (resource.resourceType === "upload-files") score += 40;
  if (resource.resourceType === "runtime-notepad") score += 30;
  return score;
}

export function resourceFileCandidates(
  resourcesByProjectId: Map<string, PlatformProjectResourceRecord[]>,
  projectIds: string[],
  currentProjectId: string | undefined,
  currentResourceId: string | undefined,
  maxResources: number
): PlatformProjectResourceRecord[] {
  const resources = projectIds.flatMap((candidateProjectId) => resourcesByProjectId.get(candidateProjectId) ?? []);
  return resources
    .sort((left, right) =>
      resourceFileCandidateScore(right, currentProjectId, currentResourceId) -
        resourceFileCandidateScore(left, currentProjectId, currentResourceId) ||
      left.projectId.localeCompare(right.projectId) ||
      left.name.localeCompare(right.name) ||
      left.resourceId.localeCompare(right.resourceId)
    )
    .slice(0, maxResources);
}

export function resourceFilesSummary(
  rows: Array<{
    resource: PlatformProjectResourceRecord;
    files: PlatformProjectResourceFileRecord[];
    total: number;
  }>,
  scannedResourceCount: number,
  maxFilesPerResource: number
): PlatformAgentAwarenessResourceFilesSummary {
  const resources = rows
    .filter((row) => row.total > 0 || row.files.length)
    .map((row) => ({
      projectId: row.resource.projectId,
      resourceId: row.resource.resourceId,
      resourceName: row.resource.name,
      resourceType: row.resource.resourceType,
      totalFiles: row.total,
      files: row.files.slice(0, maxFilesPerResource).map(resourceFileSummary)
    }));
  return {
    scope: "visible_resources",
    scannedResourceCount,
    resourceCount: resources.length,
    totalFileCount: rows.reduce((total, row) => total + row.total, 0),
    resources
  };
}

export function resolveAgentOperations(
  operations: PlatformAgentAwarenessProviderOptions["agentOperations"]
): PlatformAgentAwarenessAgentOperations | undefined {
  return typeof operations === "function" ? operations() : operations;
}

export function resolveApplicationRegistry(
  applications: PlatformAgentAwarenessProviderOptions["applications"]
): Pick<PlatformApplicationRegistryService, "list"> | undefined {
  return typeof applications === "function" ? applications() : applications;
}

export function resolveWorkshop(
  workshop: PlatformAgentAwarenessProviderOptions["workshop"]
): Pick<PlatformWorkshopService, "listDrafts" | "listPublishedApps"> | undefined {
  return typeof workshop === "function" ? workshop() : workshop;
}

export function resolveAnalysis(
  analysis: PlatformAgentAwarenessProviderOptions["analysis"]
): Pick<PlatformAnalysisService, "workspace"> | undefined {
  return typeof analysis === "function" ? analysis() : analysis;
}

export function resolveSqlStudio(
  sqlStudio: PlatformAgentAwarenessProviderOptions["sqlStudio"]
): Pick<PlatformSqlStudioService, "workspace"> | undefined {
  return typeof sqlStudio === "function" ? sqlStudio() : sqlStudio;
}

export function resolveModelStudio(
  modelStudio: PlatformAgentAwarenessProviderOptions["modelStudio"]
): Pick<PlatformModelStudioService, "workspace"> | undefined {
  return typeof modelStudio === "function" ? modelStudio() : modelStudio;
}

export function resolveFoundryConfig(
  foundryConfig: PlatformAgentAwarenessProviderOptions["foundryConfig"]
): Pick<PlatformFoundryConfigService, "workspace" | "listDrafts" | "listOntologyOverlayApprovals"> | undefined {
  return typeof foundryConfig === "function" ? foundryConfig() : foundryConfig;
}

export function resolveCode(
  code: PlatformAgentAwarenessProviderOptions["code"],
  tenant?: PlatformTenantScope
): Pick<PlatformFoundryCodeService, "listRepositories" | "listBranches" | "listChecks" | "listBuilds" | "getChanges" | "getLineage"> | undefined {
  return typeof code === "function" ? code(tenant) : code;
}

export function agentFiltersFromRequest(
  request: PlatformAgentRunRequest,
  draft: PlatformAgentDraftRecord
): PlatformAgentAwarenessAgentFilters {
  return {
    projectId: cleanString(request.projectId) ?? cleanString(draft.projectId),
    resourceId: cleanString(request.resourceId) ?? cleanString(draft.resourceId),
    resourceType: cleanString(request.resourceType) ?? cleanString(draft.resourceType)
  };
}

export function runtimeRunSummary(run: PlatformAgentRunRecord): PlatformAgentAwarenessRuntimeRunSummary {
  return {
    runId: run.runId,
    status: run.status,
    createdAt: run.createdAt,
    model: run.llm.model,
    ...(run.llm.provider ? { provider: run.llm.provider } : {}),
    ...(typeof run.llm.providerCalls === "number" ? { providerCalls: run.llm.providerCalls } : {}),
    ...(typeof run.llm.usage?.totalTokens === "number" ? { totalTokens: run.llm.usage.totalTokens } : {}),
    ...(typeof run.llm.cost?.estimatedUsd === "number" ? { estimatedCostUsd: run.llm.cost.estimatedUsd } : {}),
    toolCallCount: run.toolCalls.length
  };
}

export function agentCatalogAgentSummary(agent: PlatformAgentDraftRecord): PlatformAgentAwarenessAgentCatalogAgentSummary {
  return {
    agentId: agent.agentId,
    name: agent.name,
    ...(agent.description ? { description: agent.description } : {}),
    agentType: agent.agentType,
    status: agent.status,
    projectId: agent.projectId,
    resourceId: agent.resourceId,
    resourceType: agent.resourceType,
    locationPath: agent.locationPath,
    model: agent.model,
    version: agent.version,
    updatedAt: agent.updatedAt,
    updatedBy: agent.updatedBy,
    toolCount: agent.toolNames.length,
    toolNames: agent.toolNames.slice(0, 12),
    variableCount: agent.variables.length,
    objectSetCount: agent.objectSetIds.length,
    knowledgeSourceCount: agent.publishSettings?.knowledgeSources?.length ?? 0,
    ...(agent.publishedAt ? { publishedAt: agent.publishedAt } : {}),
    ...(agent.publishedBy ? { publishedBy: agent.publishedBy } : {}),
    ...(agent.publishedFunction?.functionId ? { publishedFunctionId: agent.publishedFunction.functionId } : {})
  };
}

export function agentCatalogSummary(
  responses: PlatformAgentListResponse[],
  projectIds: string[],
  maxItems: number
): PlatformAgentAwarenessAgentCatalogSummary {
  const agentsById = new Map<string, PlatformAgentDraftRecord>();
  for (const response of responses) {
    for (const agent of response.items) {
      if (!agentsById.has(agent.agentId)) agentsById.set(agent.agentId, agent);
    }
  }
  const agents = Array.from(agentsById.values())
    .sort((left, right) =>
      right.updatedAt.localeCompare(left.updatedAt) ||
      left.name.localeCompare(right.name) ||
      left.agentId.localeCompare(right.agentId)
    );
  const previews = agents.slice(0, maxItems).map(agentCatalogAgentSummary);
  const publishedCount = agents.filter((agent) => agent.status === "published").length;
  return {
    source: PLATFORM_AGENT_LIST_AGENTS_TOOL_NAME,
    scope: "visible_projects",
    projectIds,
    totalAgents: responses.reduce((total, response) => total + response.total, 0),
    agentCount: agents.length,
    publishedCount,
    draftCount: agents.length - publishedCount,
    agents: previews
  };
}

export function logicParameterSummary(parameter: LogicFunctionDefinition["inputs"][number]): PlatformAgentAwarenessLogicParameterSummary {
  return {
    id: parameter.id,
    label: localizedTextValue(parameter.label) ?? parameter.id,
    type: parameter.type,
    required: parameter.required,
    ...(parameter.objectTypeId ? { objectTypeId: parameter.objectTypeId } : {})
  };
}

export function logicFunctionProjectId(functionDefinition: LogicFunctionDefinition): string | undefined {
  return functionDefinition.projectBinding?.projectId;
}

export function logicFunctionSummary(functionDefinition: LogicFunctionDefinition): PlatformAgentAwarenessLogicFunctionSummary {
  return {
    functionId: functionDefinition.id,
    title: localizedTextValue(functionDefinition.title) ?? functionDefinition.id,
    ...(localizedTextValue(functionDefinition.description) ? { description: localizedTextValue(functionDefinition.description) } : {}),
    status: functionDefinition.status,
    version: functionDefinition.version,
    ...(functionDefinition.projectBinding?.projectId ? { projectId: functionDefinition.projectBinding.projectId } : {}),
    ...(functionDefinition.projectBinding?.resourceId ? { resourceId: functionDefinition.projectBinding.resourceId } : {}),
    ...(functionDefinition.projectBinding?.resourceType ? { resourceType: functionDefinition.projectBinding.resourceType } : {}),
    inputCount: functionDefinition.inputs.length,
    outputCount: functionDefinition.outputs.length,
    inputs: functionDefinition.inputs.slice(0, 8).map(logicParameterSummary),
    outputs: functionDefinition.outputs.slice(0, 8).map(logicParameterSummary),
    objectTypeIds: functionDefinition.publication?.objectTypeIds ?? functionDefinition.ontologyBinding.objectTypeIds ?? [],
    publicationSurfaces: functionDefinition.publication?.surfaces ?? [],
    executionMode: functionDefinition.execution.defaultMode,
    reviewPolicy: functionDefinition.execution.reviewPolicy,
    toolNames: functionDefinition.toolBindings.map((binding) => binding.toolName).slice(0, 8),
    actionTypeIds: functionDefinition.actionBindings.map((binding) => binding.actionTypeId).slice(0, 8),
    tags: functionDefinition.tags.slice(0, 8),
    updatedAt: functionDefinition.updatedAt
  };
}

export function logicFunctionCatalogSummary(
  functions: LogicFunctionDefinition[],
  projectIds: string[],
  maxItems: number
): PlatformAgentAwarenessLogicFunctionCatalogSummary {
  const visibleProjectIds = new Set(projectIds);
  const visibleFunctions = functions
    .filter((functionDefinition) => {
      const functionProjectId = logicFunctionProjectId(functionDefinition);
      return !visibleProjectIds.size || !functionProjectId || visibleProjectIds.has(functionProjectId);
    })
    .sort((left, right) =>
      right.updatedAt.localeCompare(left.updatedAt) ||
      (localizedTextValue(left.title) ?? left.id).localeCompare(localizedTextValue(right.title) ?? right.id) ||
      left.id.localeCompare(right.id)
    );
  return {
    source: PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL_NAME,
    scope: "visible_projects",
    projectIds,
    totalFunctions: functions.length,
    functionCount: visibleFunctions.length,
    functions: visibleFunctions.slice(0, maxItems).map(logicFunctionSummary)
  };
}

export function runtimeJobSummary(job: PlatformAgentJobRecord): PlatformAgentAwarenessRuntimeJobSummary {
  return {
    jobId: job.jobId,
    jobType: job.jobType,
    status: job.status,
    queuedAt: job.queuedAt,
    updatedAt: job.updatedAt,
    priority: job.priority,
    attempts: job.attempts,
    maxAttempts: job.maxAttempts,
    ...(job.trigger ? { trigger: job.trigger } : {}),
    ...(job.progress?.stage ? { stage: job.progress.stage } : {}),
    ...(job.progress?.currentStepId ? { currentStepId: job.progress.currentStepId } : {}),
    ...(job.harnessRunId ? { harnessRunId: job.harnessRunId } : {}),
    ...(job.result?.runId ? { runId: job.result.runId } : {}),
    ...(job.error ? { error: job.error } : {})
  };
}

export function runtimeHarnessSuiteSummary(
  suite: PlatformAgentHarnessSuiteRecord
): PlatformAgentAwarenessRuntimeHarnessSuiteSummary {
  return {
    suiteId: suite.suiteId,
    name: suite.name,
    status: suite.status,
    updatedAt: suite.updatedAt,
    caseCount: suite.cases.length,
    scheduled: suite.schedule?.enabled === true,
    ...(suite.schedule?.nextRunAt ? { nextRunAt: suite.schedule.nextRunAt } : {}),
    ...(suite.schedule?.lastJobId ? { lastJobId: suite.schedule.lastJobId } : {}),
    ...(suite.schedule?.lastResult?.harnessStatus ? { lastHarnessStatus: suite.schedule.lastResult.harnessStatus } : {})
  };
}

export function runtimeHarnessRunSummary(
  run: PlatformAgentHarnessRunRecord
): PlatformAgentAwarenessRuntimeHarnessRunSummary {
  return {
    harnessRunId: run.harnessRunId,
    status: run.status,
    createdAt: run.createdAt,
    total: run.total,
    passed: run.passed,
    failed: run.failed,
    ...(typeof run.aggregate?.providerCalls === "number" ? { providerCalls: run.aggregate.providerCalls } : {}),
    ...(typeof run.aggregate?.totalTokens === "number" ? { totalTokens: run.aggregate.totalTokens } : {}),
    ...(typeof run.aggregate?.estimatedCostUsd === "number" ? { estimatedCostUsd: run.aggregate.estimatedCostUsd } : {})
  };
}

export function runtimeStateSummary({
  draft,
  runs,
  jobs,
  harnessRuns,
  harnessSuites,
  providerUsage,
  runtimeBudgetPolicy,
  maxItems
}: {
  draft: PlatformAgentDraftRecord;
  runs: { total: number; runs: PlatformAgentRunRecord[] } | null;
  jobs: { total: number; jobs: PlatformAgentJobRecord[] } | null;
  harnessRuns: { total: number; runs: PlatformAgentHarnessRunRecord[] } | null;
  harnessSuites: { total: number; suites: PlatformAgentHarnessSuiteRecord[] } | null;
  providerUsage?: PlatformAgentProviderUsageSnapshotResponse | null;
  runtimeBudgetPolicy?: PlatformAgentRuntimeBudgetPolicyResponse | null;
  maxItems: number;
}): PlatformAgentAwarenessRuntimeStateSummary {
  const jobRows = jobs?.jobs ?? [];
  const countJobs = (status: PlatformAgentJobStatus) => jobRows.filter((job) => job.status === status).length;
  return {
    scope: "current_agent",
    agentId: draft.agentId,
    status: draft.status,
    version: draft.version,
    model: draft.model,
    ...(draft.publishedAt ? { publishedAt: draft.publishedAt } : {}),
    ...(draft.publishedBy ? { publishedBy: draft.publishedBy } : {}),
    ...(draft.publishedFunction?.functionId ? { publishedFunctionId: draft.publishedFunction.functionId } : {}),
    toolCount: (draft.toolBindings ?? []).length || draft.toolNames.length,
    knowledgeSourceCount: draft.publishSettings?.knowledgeSources?.length ?? 0,
    objectSetCount: draft.objectSetIds.length,
    recentRuns: {
      total: runs?.total ?? 0,
      runs: (runs?.runs ?? []).slice(0, maxItems).map(runtimeRunSummary)
    },
    jobs: {
      total: jobs?.total ?? 0,
      queued: countJobs("queued"),
      running: countJobs("running"),
      completed: countJobs("completed"),
      failed: countJobs("failed"),
      canceled: countJobs("canceled"),
      jobs: jobRows.slice(0, maxItems).map(runtimeJobSummary)
    },
    harness: {
      suiteTotal: harnessSuites?.total ?? 0,
      activeSuites: (harnessSuites?.suites ?? []).filter((suite) => suite.status === "active").length,
      scheduledSuites: (harnessSuites?.suites ?? []).filter((suite) => suite.schedule?.enabled === true).length,
      suites: (harnessSuites?.suites ?? []).slice(0, maxItems).map(runtimeHarnessSuiteSummary),
      runTotal: harnessRuns?.total ?? 0,
      recentRuns: (harnessRuns?.runs ?? []).slice(0, maxItems).map(runtimeHarnessRunSummary)
    },
    ...(providerUsage ? {
      providerUsage: {
        status: providerUsage.pressure?.status ?? "idle",
        provider: providerUsage.provider,
        model: providerUsage.model,
        windowCount: providerUsage.windows.length,
        maxUsageRatio: providerUsage.pressure?.maxUsageRatio ?? 0,
        ...(providerUsage.pressure?.limitingReason ? { limitingReason: providerUsage.pressure.limitingReason } : {})
      }
    } : {}),
    ...(runtimeBudgetPolicy ? {
      runtimeBudgetPolicy: {
        configured: Boolean(runtimeBudgetPolicy.record),
        hasDefaultBudget: Boolean(runtimeBudgetPolicy.policy.defaultBudget),
        hasMaximumBudget: Boolean(runtimeBudgetPolicy.policy.maximumBudget),
        ...(runtimeBudgetPolicy.record?.updatedAt ? { updatedAt: runtimeBudgetPolicy.record.updatedAt } : {}),
        ...(runtimeBudgetPolicy.record?.updatedBy ? { updatedBy: runtimeBudgetPolicy.record.updatedBy } : {})
      }
    } : {})
  };
}

export function resourceTypeCounts(resources: PlatformProjectResourceRecord[]): PlatformAgentAwarenessResourceTypeCount[] {
  const countByType = new Map<string, { count: number; sections: Set<string>; statuses: Set<string> }>();
  for (const resource of resources) {
    const current = countByType.get(resource.resourceType) ?? {
      count: 0,
      sections: new Set<string>(),
      statuses: new Set<string>()
    };
    current.count += 1;
    if (resource.section) current.sections.add(resource.section);
    current.statuses.add(resource.status);
    countByType.set(resource.resourceType, current);
  }
  return [...countByType.entries()]
    .map(([resourceType, value]) => ({
      resourceType,
      count: value.count,
      ...(value.sections.size ? { sections: [...value.sections].sort() } : {}),
      ...(value.statuses.size ? { statuses: [...value.statuses].sort() } : {})
    }))
    .sort((left, right) => right.count - left.count || left.resourceType.localeCompare(right.resourceType))
    .slice(0, 20);
}

export function projectSummary(
  projectId: string,
  project: PlatformProjectRecord | undefined,
  resources: PlatformProjectResourceRecord[],
  currentAgentResourceId: string | undefined,
  maxResources: number
): PlatformAgentAwarenessProjectSummary {
  const currentAgentResource = currentAgentResourceId
    ? resources.find((resource) => resource.resourceId === currentAgentResourceId)
    : undefined;
  return {
    projectId,
    ...(project?.name ? { name: project.name } : {}),
    ...(project?.description ? { description: project.description } : {}),
    ...(project?.portfolio ? { portfolio: project.portfolio } : {}),
    ...(project?.effectiveAccess?.role ? { role: project.effectiveAccess.role } : {}),
    ...(project?.status ? { status: project.status } : {}),
    ...(project?.tags?.length ? { tags: project.tags.slice(0, 8) } : {}),
    ...(currentAgentResourceId ? { currentAgentResourceId } : {}),
    ...(currentAgentResource?.name ? { currentAgentResourceName: currentAgentResource.name } : {}),
    totalResources: resources.length,
    resourceTypes: resourceTypeCounts(resources),
    resources: resources.slice(0, maxResources).map(resourceSummary)
  };
}

export function projectInventorySummary(
  project: PlatformProjectRecord,
  resources: PlatformProjectResourceRecord[],
  currentAgentResourceId: string | undefined,
  maxResources: number
): PlatformAgentAwarenessProjectSummary {
  return projectSummary(project.projectId, project, resources, currentAgentResourceId, maxResources);
}

export function resourceTypeCatalogSummary(
  resourceTypes: PlatformProjectResourceTypeDescriptor[],
  maxResourceTypes: number
): PlatformAgentAwarenessResourceTypeSummary[] {
  return resourceTypes.slice(0, maxResourceTypes).map((resourceType) => ({
    id: resourceType.id,
    category: resourceType.category,
    createMode: resourceType.createMode,
    ...(resourceType.resourceKind ? { resourceKind: resourceType.resourceKind } : {}),
    ...(resourceType.section ? { section: resourceType.section } : {}),
    ...(resourceType.keywords?.length ? { keywords: resourceType.keywords.slice(0, 8) } : {})
  }));
}

export function objectProviderSummary(
  provider: PlatformObjectProviderRegistryResponse["providers"][number]
): PlatformAgentAwarenessObjectProviderSummary {
  return {
    providerId: provider.id,
    objectTypeId: provider.objectTypeId,
    dataSourceId: provider.dataSourceId,
    mode: provider.mode,
    primaryKey: provider.primaryKey,
    displayField: provider.displayField,
    linkCount: provider.links.length
  };
}

export function objectProviderCatalogSummary(
  registries: PlatformObjectProviderRegistryResponse[],
  projectIds: string[],
  maxProviders: number
): PlatformAgentAwarenessObjectProviderCatalogSummary {
  const providersByKey = new Map<string, PlatformObjectProviderRegistryResponse["providers"][number]>();
  for (const registry of registries) {
    for (const provider of registry.providers) {
      const key = JSON.stringify([provider.id, provider.objectTypeId, provider.dataSourceId]);
      if (!providersByKey.has(key)) providersByKey.set(key, provider);
    }
  }
  const providers = Array.from(providersByKey.values())
    .sort((left, right) => left.objectTypeId.localeCompare(right.objectTypeId) || left.id.localeCompare(right.id));
  const modes: Record<string, number> = {};
  for (const provider of providers) {
    modes[provider.mode] = (modes[provider.mode] ?? 0) + 1;
  }
  return {
    source: PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL_NAME,
    scope: "visible_projects",
    projectIds,
    providerCount: providers.length,
    objectTypeCount: new Set(providers.map((provider) => provider.objectTypeId)).size,
    dataSourceCount: new Set(providers.map((provider) => provider.dataSourceId)).size,
    linkCount: providers.reduce((total, provider) => total + provider.links.length, 0),
    modes,
    providers: providers.slice(0, maxProviders).map(objectProviderSummary)
  };
}

export function searchResultSummary(result: SearchResult): PlatformAgentAwarenessSearchResult {
  return {
    id: result.id,
    kind: result.kind,
    title: result.title,
    ...(result.context ? { context: result.context } : {}),
    ...(typeof result.score === "number" ? { score: result.score } : {}),
    ...(result.text ? { text: result.text.slice(0, 300) } : {})
  };
}

export function awarenessSearchQuery(input: string): string {
  const query = input.trim();
  return query.length ? query.slice(0, 200) : "current project resources";
}

export function searchPreview(
  label: string,
  query: string,
  scope: PlatformAgentAwarenessSearchPreview["scope"],
  results: PlatformAgentAwarenessSearchResult[]
): PlatformAgentAwarenessSearchPreview {
  return { label, query, scope, results };
}

export function globalIndexFromResults(results: PlatformAgentAwarenessSearchResult[]): PlatformAgentAwarenessGlobalIndex {
  const byKind = new Map<string, PlatformAgentAwarenessSearchResult[]>();
  for (const result of results) {
    const group = byKind.get(result.kind) ?? [];
    group.push(result);
    byKind.set(result.kind, group);
  }
  return {
    source: PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME,
    scope: "account",
    resultCount: results.length,
    groups: [...byKind.entries()]
      .map(([kind, group]) => ({
        kind,
        count: group.length,
        results: group.slice(0, 6)
      }))
      .sort((left, right) => right.count - left.count || left.kind.localeCompare(right.kind))
  };
}
