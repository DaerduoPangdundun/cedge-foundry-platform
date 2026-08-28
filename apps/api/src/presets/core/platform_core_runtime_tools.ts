import type {
  RegisteredToolDescriptor,
  ToolCallRecord,
  ToolRunResponse
} from "#shared";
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
  PlatformModelStudioService,
  PlatformModelResourceRegistryService,
  PlatformObjectQueryResponse,
  PlatformMemoryService,
  PlatformObjectSetAccessRequest,
  PlatformObjectService,
  PlatformPipelineService,
  PlatformSqlStudioService,
  PlatformSystemService,
  PlatformToolRun,
  PlatformToolService,
  PlatformWorkshopService,
  PlatformWorkflowLineageService
} from "../../core/runtime/platform_runtime_services.js";
import type {
  AnalysisObjectMetric,
  AnalysisRelationshipMetric,
  AnalysisScenarioMetric,
  AnalysisWorkspaceResponse
} from "#shared/analysis";
import {
  isPlatformObjectFilterExpression,
  validatePlatformObjectFilterExpression,
  validatePlatformObjectPropertyFilters
} from "#shared/objects";
import type {
  SqlStudioBuildRecord,
  SqlStudioHistoryItem,
  SqlStudioTable,
  SqlStudioWorksheet,
  SqlStudioWorkspaceResponse
} from "#shared/sql-studio";
import type { PlatformSearchKind } from "#shared/runtime";
import type { PlatformApplicationProducer, PlatformApplicationSummary } from "#shared/applications";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import type { ActionTypeDefinition, ActionTypeRegistryResponse } from "#shared/actions";
import type {
  PlatformAssetEdgeKind,
  PlatformAssetGraphEdge,
  PlatformAssetGraphNode,
  PlatformAssetGraphQueryResponse,
  PlatformAssetGraphQueryScope,
  PlatformAssetGraphResponse,
  PlatformAssetGraphSource,
  PlatformAssetGraphVisibilityMode,
  PlatformAssetKind
} from "#shared/asset-graph";
import type {
  PipelineGraphEdge,
  PipelineGraphNode,
  PipelineGraphResponse,
  PipelineWorkspaceResponse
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
import type { LogicFunctionDefinition } from "#shared/logic";
import type { McpToolSurfaceRecord, McpToolSurfaceResponse } from "#shared/mcp";
import type { PlatformModelAsset, PlatformModelResourceRegistryResponse } from "#shared/model-resources";
import type {
  ModelStudioModelRecord,
  ModelStudioModelVersionRecord,
  ModelStudioTrainingJobRecord,
  ModelStudioWorkspaceResponse
} from "#shared/models";
import type {
  WorkshopDraftRecord,
  WorkshopWidgetInstance,
  WorkshopPublishedAppRecord
} from "#shared/workshop";
import {
  workshopActionTypeIds,
  workshopLayoutSectionCount,
  workshopObjectSetVariables,
  workshopObjectTypeIds,
  workshopSavedObjectSetIds
} from "#shared/workshop";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import type { PlatformAgentStudioService } from "../../platform/agents/platform_agent_contract.js";
import type { PlatformResourceManagementService } from "../../platform/resource-management/platform_resource_management.js";
import { readToolResult, writeToolResult } from "../../core/persistence/tool_results.js";
import type { PlatformCoreRuntimeServiceOptions } from "./platform_core_runtime_model.js";
import {
  PLATFORM_AGENT_APPLY_ACTION_TOOL,
  PLATFORM_AGENT_CALL_FUNCTION_TOOL,
  PLATFORM_AGENT_CAD_TOOL,
  PLATFORM_AGENT_COMMANDS_TOOL,
  PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL,
  PLATFORM_AGENT_LIST_ANALYSIS_TOOL,
  PLATFORM_AGENT_LIST_APPLICATIONS_TOOL,
  PLATFORM_AGENT_LIST_ACTION_TYPES_TOOL,
  PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL,
  PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL,
  PLATFORM_AGENT_LIST_AGENTS_TOOL,
  PLATFORM_AGENT_LIST_WORKSHOP_TOOL,
  PLATFORM_AGENT_LIST_CODE_TOOL,
  PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL,
  PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL,
  PLATFORM_AGENT_LIST_MCP_TOOLS_TOOL,
  PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL,
  PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL,
  PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL,
  PLATFORM_AGENT_LIST_PIPELINES_TOOL,
  PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL,
  PLATFORM_AGENT_LIST_RESOURCE_MANAGEMENT_TOOL,
  PLATFORM_AGENT_LIST_RUNTIME_STATE_TOOL,
  PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL,
  PLATFORM_AGENT_LIST_WORKFLOW_LINEAGE_TOOL,
  PLATFORM_AGENT_INSPECT_EXCEL_TOOL,
  PLATFORM_AGENT_INSPECT_PDF_TOOL,
  PLATFORM_AGENT_QUERY_GEOTEMPORAL_SERIES_TOOL,
  PLATFORM_AGENT_QUERY_OBJECTS_TOOL,
  PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL,
  PLATFORM_AGENT_REQUEST_CLARIFICATION_TOOL,
  PLATFORM_AGENT_SEARCH_PLATFORM_CONTEXT_TOOL,
  PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL,
  PLATFORM_AGENT_UPDATE_APPLICATION_VARIABLE_TOOL,
  PLATFORM_CORE_ECHO_TOOL,
  PLATFORM_CORE_EVIDENCE_TOOL,
  PLATFORM_RUNTIME_TOOLBOXES,
  PLATFORM_RUNTIME_TOOLS
} from "./platform_core_runtime_seed.js";
import {
  createApplyActionToolRun,
  createListActionTypesToolRun,
  createListMcpToolsToolRun,
  createRequestClarificationToolRun,
  createUpdateApplicationVariableToolRun
} from "./platform_core_runtime_action_tools.js";
import {
  createCallFunctionToolRun,
  createListAssetGraphToolRun,
  createListDataConnectionsToolRun,
  createListLogicFunctionsToolRun,
  createListModelResourcesToolRun,
  createListPipelinesToolRun,
  createListWorkflowLineageToolRun
} from "./platform_core_runtime_catalog_tools.js";
import { createListAnalysisToolRun, createListModelStudioToolRun, createListSqlStudioToolRun } from "./platform_core_runtime_workspace_tools.js";
import { createQueryDataConnectionRecordsToolRun } from "./platform_core_runtime_data_connection_tools.js";
import { createListFoundryConfigToolRun } from "./platform_core_runtime_foundry_config_tools.js";
import { createListCodeToolRun } from "./platform_core_runtime_code_tools.js";
import { createListResourceManagementToolRun, createListRuntimeStateToolRun } from "./platform_core_runtime_state_tools.js";
import { createListProjectResourcesToolRun, createReadResourceFileToolRun } from "./platform_core_runtime_project_resource_tools.js";
import { createLongTurnMemoryToolRun } from "./platform_core_runtime_memory_tools.js";
import { createInspectExcelToolRun, createInspectPdfToolRun } from "./platform_core_runtime_document_tools.js";
import { createCommandsToolRun, createGeotemporalToolRun } from "./platform_core_runtime_commands.js";
import { createCadToolRun } from "./platform_core_runtime_cad_tool.js";
import type {
  PlatformCoreAgentProviderActor,
  PlatformCoreAgentRuntimeFilters,
  PlatformCoreApplicationRegistryOperations,
  PlatformCoreAssetGraphOperations,
  PlatformCoreDataConnectionOperations,
  PlatformCoreFoundryConfigOperations,
  PlatformCoreObjectProviderRegistryResponse,
  PlatformCoreObjectProviderRegistryScope,
  PlatformCoreResourceManagementOperations,
  PlatformCoreToolRunOptions,
  PlatformCoreToolServiceDependencies,
  PlatformCoreWorkflowLineageOperations
} from "./platform_core_runtime_tool_types.js";
import {
  agentIdFromAgentInput,
  agentRuntimeFiltersFromAgentInput,
  agentRuntimeProviderActorFromAgentInput,
  firstStringValue,
  localizedTextValue,
  booleanValue,
  numberLimit,
  numericValue,
  objectAccessFromAgentInput,
  objectProjectIdFromAgentInput,
  objectResourceIdFromAgentInput,
  objectResourceTypeFromAgentInput,
  objectTypeFromAgentInput,
  platformSearchScopeFromAgentInput,
  projectAccessFromAgentInput,
  projectIdFromAgentInput,
  projectIdsFromAgentInput,
  queryFromAgentInput,
  recordArray,
  recordValue,
  resourceTypeFromAgentInput,
  statusFilterValue,
  stringArrayValue,
  stringValue,
  tenantScopeFromAgentInput,
  throwIfAborted,
  toolCall,
  uniqueById
} from "./platform_core_runtime_tool_helpers.js";


function createToolRun(input: unknown, options: PlatformCoreRuntimeServiceOptions): PlatformToolRun {
  const call = toolCall(PLATFORM_CORE_ECHO_TOOL, input, "Returned source-neutral platform echo payload.");
  return {
    tool: PLATFORM_CORE_ECHO_TOOL,
    call,
    result: {
      ok: true,
      runtime: options.runtimeId,
      sourceConnector: options.sourceConnector,
      input
    }
  };
}

function createEvidenceToolRun(input: unknown, options: PlatformCoreRuntimeServiceOptions): PlatformToolRun {
  const record = recordValue(input);
  const query = typeof record.query === "string" && record.query.trim()
    ? record.query.trim()
    : typeof record.message === "string" && record.message.trim()
    ? record.message.trim()
    : typeof input === "string" && input.trim()
    ? input.trim()
    : "source-neutral platform preview";
  const limit = typeof record.limit === "number" && Number.isFinite(record.limit)
    ? Math.max(1, Math.min(Math.floor(record.limit), 20))
    : 8;
  const call = toolCall(PLATFORM_CORE_EVIDENCE_TOOL, input, `Semantic result generated for ${query}.`);
  return {
    tool: PLATFORM_CORE_EVIDENCE_TOOL,
    call,
    result: {
      ok: true,
      runtime: options.runtimeId,
      query,
      limit,
      matches: [
        {
          id: "source-neutral-evidence-1",
          title: "Source-neutral evidence preview",
          score: 0.91,
          snippet: `semantic result for ${query}`
        }
      ],
      gaps: options.sourceConnector === "none"
        ? ["No source connector is required for this preview evidence result."]
        : []
    }
  };
}

function objectProviderSummary(provider: PlatformCoreObjectProviderRegistryResponse["providers"][number]) {
  return {
    providerId: provider.id,
    objectTypeId: provider.objectTypeId,
    dataSourceId: provider.dataSourceId,
    mode: provider.mode,
    primaryKey: provider.primaryKey,
    displayField: provider.displayField,
    linkCount: provider.links.length,
    links: provider.links.map((link) => link.linkTypeId).slice(0, 12),
    ...(provider.fallbackIdPrefix ? { fallbackIdPrefix: provider.fallbackIdPrefix } : {}),
    ...(provider.lineage ? { lineage: provider.lineage } : {})
  };
}

function combineObjectProviderRegistries(
  registries: PlatformCoreObjectProviderRegistryResponse[],
  limit: number
) {
  const providersByKey = new Map<string, PlatformCoreObjectProviderRegistryResponse["providers"][number]>();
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
    status: registries.length ? "connected" : "missing",
    generatedAt: registries[0]?.generatedAt ?? new Date().toISOString(),
    summary: {
      providers: providers.length,
      objectTypes: new Set(providers.map((provider) => provider.objectTypeId)).size,
      dataSources: new Set(providers.map((provider) => provider.dataSourceId)).size,
      links: providers.reduce((total, provider) => total + provider.links.length, 0),
      modes
    },
    providers: providers.slice(0, limit).map(objectProviderSummary)
  };
}

function combineObjectQueryResponses(
  responses: Array<Awaited<ReturnType<PlatformObjectService["query"]>>>,
  query: string,
  objectTypeId: string | undefined,
  limit: number
): PlatformObjectQueryResponse {
  const records = responses.flatMap((response) => response.items ?? []);
  const rows = responses.flatMap((response) => response.rows ?? []);
  const firstWithColumns = responses.find((response) => response.columns?.length);
  const queryModes = Array.from(new Set(responses.map((response) => response.queryMode).filter(Boolean)));
  return {
    ok: true,
    kind: "object_query",
    generatedAt: responses[0]?.generatedAt ?? new Date().toISOString(),
    ...(objectTypeId ? { objectTypeId } : {}),
    query,
    ...(queryModes.length === 1 ? { queryMode: queryModes[0] } : {}),
    total: responses.reduce((total, response) => total + response.total, 0),
    items: records.slice(0, limit),
    page: { limit, nextCursor: responses.find((response) => response.page.nextCursor !== null)?.page.nextCursor ?? null },
    ...(firstWithColumns?.columns ? { columns: firstWithColumns.columns } : {}),
    ...(rows.length ? { rows: rows.slice(0, limit) } : {})
  };
}

async function createListObjectProvidersToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const objects = dependencies.objects;
  const requestedScope = stringValue(record.scope);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project";
  const projectIds = accountScope ? projectIdsFromAgentInput(input) : projectIdsFromAgentInput(input).slice(0, 1);
  const resourceId = objectResourceIdFromAgentInput(input) ?? firstStringValue(record.resourceId, recordValue(record.projectBinding).resourceId);
  const resourceType = objectResourceTypeFromAgentInput(input) ?? resourceTypeFromAgentInput(input);
  const limit = numberLimit(record.limit, 20, 100);
  if (!objects?.providers) {
    return {
      tool: PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL, input, "Object provider registry is unavailable for this runtime."),
      result: {
        ok: false,
        scope: accountScope ? "account" : "current_project",
        projectIds,
        error: "core.objects.providers unavailable"
      }
    };
  }

  const scopes: PlatformCoreObjectProviderRegistryScope[] = projectIds.length
    ? projectIds.map((projectId) => ({
        scope: "project",
        projectId,
        ...(!accountScope && resourceId ? { resourceId } : {}),
        ...(!accountScope && resourceType ? { resourceType } : {})
      }))
    : [{ scope: "global" }];
  const notes: string[] = [];
  if (accountScope && !projectIds.length) {
    notes.push("Account object provider discovery did not receive projectIds, so only global providers were inspected.");
  }
  try {
    const registryResults = await Promise.allSettled(scopes.map((scope) =>
      objects.providers!(scope, objectAccessFromAgentInput(input, scope.projectId, scope.resourceId, scope.resourceType))
    ));
    throwIfAborted(runOptions.signal);
    const registries: PlatformCoreObjectProviderRegistryResponse[] = [];
    for (const result of registryResults) {
      if (result.status === "fulfilled") {
        registries.push(result.value);
      } else {
        notes.push(`Object provider registry unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
      }
    }
    const catalog = combineObjectProviderRegistries(registries, limit);
    return {
      tool: PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL,
        input,
        `Listed ${catalog.summary.providers} object provider(s) across ${catalog.summary.objectTypes} object type(s).`
      ),
      result: {
        ok: true,
        scope: accountScope ? "account" : "current_project",
        projectIds,
        ...(resourceId && !accountScope ? { resourceId } : {}),
        ...(resourceType && !accountScope ? { resourceType } : {}),
        ...catalog,
        ...(notes.length ? { notes } : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL, input, `Object provider registry failed: ${message}`),
      result: {
        ok: false,
        scope: accountScope ? "account" : "current_project",
        projectIds,
        error: message
      }
    };
  }
}

async function createQueryObjectsToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const searchText = stringValue(record.searchText);
  const legacyQuery = stringValue(record.query);
  const filters = record.filters === undefined ? undefined : recordValue(record.filters);
  const filterExpression = record.filterExpression;
  const configuredObjectTypeIds = Array.from(new Set([
    ...stringArrayValue(record.objectTypeIds),
    ...stringArrayValue(record.allowedObjectTypeIds),
    ...stringArrayValue(recordValue(record.toolConfig).objectTypeIds),
    ...stringArrayValue(recordValue(record.toolConfig).allowedObjectTypeIds)
  ]));
  const requestedObjectTypeId = stringValue(record.objectTypeId);
  const objectTypeIds = requestedObjectTypeId
    ? [requestedObjectTypeId]
    : configuredObjectTypeIds;
  const objectTypeId = objectTypeIds.length === 1 ? objectTypeIds[0] : undefined;
  const limit = numberLimit(record.limit, 5, 10);
  const invalidReason = queryObjectsInputError({
    searchText,
    legacyQuery,
    filters,
    filterExpression,
    objectTypeId,
    objectTypeIds,
    configuredObjectTypeIds
  });
  if (invalidReason) {
    return {
      tool: PLATFORM_AGENT_QUERY_OBJECTS_TOOL,
      call: toolCall(PLATFORM_AGENT_QUERY_OBJECTS_TOOL, input, `Object query rejected: ${invalidReason}`),
      result: {
        ok: false,
        objectTypeId,
        records: [],
        total: 0,
        error: invalidReason,
        code: "invalid_object_query_contract"
      }
    };
  }
  const validatedFilterExpression = isPlatformObjectFilterExpression(filterExpression)
    ? filterExpression
    : undefined;
  const query = searchText ?? "";
  if (!dependencies.objects) {
    return {
      tool: PLATFORM_AGENT_QUERY_OBJECTS_TOOL,
      call: toolCall(PLATFORM_AGENT_QUERY_OBJECTS_TOOL, input, "Object query service is unavailable for this runtime."),
      result: {
        ok: false,
        query,
        objectTypeId,
        records: [],
        total: 0,
        error: "core.objects unavailable"
      }
    };
  }

  const objectResourceId = objectResourceIdFromAgentInput(input);
  const objectResourceType = objectResourceTypeFromAgentInput(input);
  const objectProjectId = objectProjectIdFromAgentInput(input);
  const requestedScope = stringValue(record.scope);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project";
  const projectIds = accountScope ? projectIdsFromAgentInput(input) : [];
  const targets = accountScope && projectIds.length
    ? projectIds.flatMap((projectId) => objectTypeIds.map((targetObjectTypeId) => ({
        projectId,
        objectTypeId: targetObjectTypeId
      })))
    : objectTypeIds.map((targetObjectTypeId) => ({
        projectId: objectProjectId,
        objectTypeId: targetObjectTypeId
      }));
  const responses = await Promise.all(targets.map((target) => dependencies.objects!.query({
        objectTypeId: target.objectTypeId,
        ...(query ? { query } : {}),
        ...(filters ? { filters } : {}),
        ...(validatedFilterExpression ? { filterExpression: validatedFilterExpression } : {}),
        limit,
        projectId: target.projectId,
        ...(objectResourceId && !accountScope ? { resourceId: objectResourceId } : {}),
        ...(objectResourceType && !accountScope ? { resourceType: objectResourceType } : {})
      }, objectAccessFromAgentInput(
        input,
        target.projectId,
        accountScope ? undefined : objectResourceId,
        accountScope ? undefined : objectResourceType
      ))));
  const response = responses.length === 1
    ? responses[0]
    : {
        ...combineObjectQueryResponses(responses, query, objectTypeId, limit),
        objectTypeIds,
        objectTypeSummaries: objectTypeIds.map((targetObjectTypeId) => ({
          objectTypeId: targetObjectTypeId,
          total: responses
            .filter((candidate) => candidate.objectTypeId === targetObjectTypeId)
            .reduce((total, candidate) => total + candidate.total, 0)
        })),
        ...(accountScope ? { scope: "account", projectIds } : { scope: "current_project" })
      };
  throwIfAborted(runOptions.signal);
  return {
    tool: PLATFORM_AGENT_QUERY_OBJECTS_TOOL,
    call: toolCall(
      PLATFORM_AGENT_QUERY_OBJECTS_TOOL,
      input,
      queryObjectsResultSummary(response, query, objectTypeIds)
    ),
    result: response
  };
}

function queryObjectsResultSummary(
  response: Awaited<ReturnType<NonNullable<PlatformCoreToolServiceDependencies["objects"]>["query"]>>,
  query: string,
  objectTypeIds: string[]
): string {
  const target = objectTypeIds.length === 1
    ? ` ${objectTypeIds[0]}`
    : objectTypeIds.length > 1 ? ` across ${objectTypeIds.join(", ")}` : "";
  return response.total
    ? `Queried ${response.total}${target} object(s)${query ? ` matching "${query}"` : ""}.`
    : `No${target} objects matched${query ? ` "${query}"` : ""}.`;
}

function queryObjectsInputError(input: {
  searchText: string | undefined;
  legacyQuery: string | undefined;
  filters: Record<string, unknown> | undefined;
  filterExpression: unknown;
  objectTypeId: string | undefined;
  objectTypeIds: string[];
  configuredObjectTypeIds: string[];
}): string | null {
  if (input.legacyQuery) {
    return "use searchText or structured filters; query/SQL input is not supported";
  }
  if (!input.objectTypeIds.length) {
    return "objectTypeId is required";
  }
  if (
    input.objectTypeId
    &&
    input.configuredObjectTypeIds.length
    && !input.configuredObjectTypeIds.includes(input.objectTypeId)
  ) {
    return `objectTypeId ${input.objectTypeId} is not bound to this agent tool`;
  }
  const modes = [
    Boolean(input.searchText),
    Boolean(input.filters),
    input.filterExpression !== undefined && input.filterExpression !== null
  ].filter(Boolean).length;
  if (modes > 1) {
    return "use exactly one query mode: searchText, filters, or filterExpression";
  }
  if (input.searchText) {
    if (input.searchText.length > 120) return "searchText must be at most 120 characters";
    if (/^\s*(select|with|insert|update|delete|merge|drop|alter|create)\b/i.test(input.searchText)) {
      return "SQL is not accepted; use structured filters";
    }
    if (/[\r\n;]/.test(input.searchText)) {
      return "searchText must be one short plain-text term";
    }
  }
  const filtersError = validatePlatformObjectPropertyFilters(input.filters);
  if (filtersError) return filtersError;
  return validatePlatformObjectFilterExpression(input.filterExpression);
}

async function createSearchPlatformContextToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const query = queryFromAgentInput(input);
  const limit = numberLimit(record.limit, 8, 25);
  const requestedScope = stringValue(record.scope);
  const scopeLabel = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project"
    ? "account"
    : "current_project";
  const system = dependencies.system?.();
  if (!system) {
    return {
      tool: PLATFORM_AGENT_SEARCH_PLATFORM_CONTEXT_TOOL,
      call: toolCall(PLATFORM_AGENT_SEARCH_PLATFORM_CONTEXT_TOOL, input, "Platform context search is unavailable for this runtime."),
      result: {
        ok: false,
        query,
        limit,
        results: [],
        rows: [],
        error: "core.system unavailable"
      }
    };
  }
  const response = await system.search(
    query,
    limit,
    stringValue(record.kind) as PlatformSearchKind | undefined,
    platformSearchScopeFromAgentInput(input)
  );
  throwIfAborted(runOptions.signal);
  const rows = response.results.map((result, index) => ({
    rank: index + 1,
    id: result.id,
    kind: result.kind,
    title: result.title,
    context: result.context,
    score: result.score,
    text: result.text
  }));
  return {
    tool: PLATFORM_AGENT_SEARCH_PLATFORM_CONTEXT_TOOL,
    call: toolCall(
      PLATFORM_AGENT_SEARCH_PLATFORM_CONTEXT_TOOL,
      input,
      rows.length
        ? `Found ${rows.length} platform context item(s) for ${query}.`
        : `No platform context items matched ${query}.`
    ),
    result: {
      ok: true,
      query: response.query,
      limit: response.limit ?? limit,
      kind: response.kind,
      scope: scopeLabel,
      ...(scopeLabel === "current_project" ? { projectId: projectIdFromAgentInput(input) } : {}),
      columns: ["rank", "kind", "title", "context", "score", "id"],
      rows,
      results: response.results
    }
  };
}

function agentCatalogRecordSummary(agent: PlatformAgentDraftRecord) {
  return {
    agentId: agent.agentId,
    name: agent.name,
    description: agent.description,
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
    toolNames: agent.toolNames.slice(0, 20),
    toolBindingCount: agent.toolBindings?.length ?? 0,
    variableCount: agent.variables.length,
    objectSetCount: agent.objectSetIds.length,
    knowledgeSourceCount: agent.publishSettings?.knowledgeSources?.length ?? 0,
    ...(agent.publishedAt ? { publishedAt: agent.publishedAt } : {}),
    ...(agent.publishedBy ? { publishedBy: agent.publishedBy } : {}),
    ...(agent.publishedFunction?.functionId ? { publishedFunctionId: agent.publishedFunction.functionId } : {})
  };
}

async function createListAgentsToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const agents = dependencies.agents?.();
  const projects = dependencies.projects?.();
  const requestedScope = stringValue(record.scope);
  const requestedProjectId = projectIdFromAgentInput(input);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project" || !requestedProjectId;
  const scopeLabel = accountScope ? "account" : "current_project";
  const resourceId = firstStringValue(record.resourceId, recordValue(record.projectBinding).resourceId);
  const resourceType = resourceTypeFromAgentInput(input);
  const limit = numberLimit(record.limit, 20, 100);
  const projectLimit = numberLimit(record.projectLimit, accountScope ? 8 : 1, 20);
  const status = statusFilterValue(record.status, "all");
  const requestedProjectIds = projectIdsFromAgentInput(input);
  const access = projectAccessFromAgentInput(input);
  const filters = {
    ...access,
    ...(!accountScope && requestedProjectId ? { projectId: requestedProjectId } : {}),
    ...(!accountScope && resourceId ? { resourceId } : {}),
    ...(!accountScope && resourceType ? { resourceType } : {})
  } satisfies PlatformCoreAgentRuntimeFilters;

  if (!agents) {
    return {
      tool: PLATFORM_AGENT_LIST_AGENTS_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_AGENTS_TOOL, input, "Agent Studio catalog is unavailable for this runtime."),
      result: {
        ok: false,
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: "core.agents unavailable"
      }
    };
  }

  try {
    let projectIds = requestedProjectIds;
    if (accountScope && !projectIds.length && projects) {
      const visibleProjects = await projects.listProjects({ limit: projectLimit, status: "active", ...access });
      projectIds = visibleProjects.items.map((project) => project.projectId).slice(0, projectLimit);
    }
    const responses = accountScope && projectIds.length
      ? await Promise.all(projectIds.map((projectId) => agents.list(limit, { ...access, projectId })))
      : [await agents.list(limit, filters)];
    throwIfAborted(runOptions.signal);
    const agentsById = new Map<string, PlatformAgentDraftRecord>();
    for (const response of responses) {
      for (const agent of response.items) {
        if (!agentsById.has(agent.agentId)) agentsById.set(agent.agentId, agent);
      }
    }
    const rows = Array.from(agentsById.values())
      .filter((agent) => !status || status === "all" || agent.status === status)
      .sort((left, right) =>
        right.updatedAt.localeCompare(left.updatedAt) ||
        left.name.localeCompare(right.name) ||
        left.agentId.localeCompare(right.agentId)
      )
      .slice(0, limit);
    const summaries = rows.map(agentCatalogRecordSummary);
    const publishedCount = summaries.filter((agent) => agent.status === "published").length;
    return {
      tool: PLATFORM_AGENT_LIST_AGENTS_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_AGENTS_TOOL,
        input,
        `Listed ${summaries.length} visible Agent Studio agent(s), ${publishedCount} published.`
      ),
      result: {
        ok: true,
        kind: "agent_catalog",
        scope: scopeLabel,
        ...(requestedProjectId ? { projectId: requestedProjectId } : {}),
        ...(accountScope && projectIds.length ? { projectIds } : {}),
        ...(resourceId && !accountScope ? { resourceId } : {}),
        ...(resourceType && !accountScope ? { resourceType } : {}),
        total: responses.reduce((total, response) => total + response.total, 0),
        agentCount: summaries.length,
        publishedCount,
        draftCount: summaries.length - publishedCount,
        ...(status && status !== "all" ? { status } : {}),
        agents: summaries
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_AGENTS_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_AGENTS_TOOL, input, `Agent Studio catalog failed: ${message}`),
      result: {
        ok: false,
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: message
      }
    };
  }
}

function applicationProducerValue(value: unknown): PlatformApplicationProducer | undefined {
  const producer = stringValue(value);
  return producer === "workshop" || producer === "agent" || producer === "workbench" ? producer : undefined;
}

function applicationCatalogRecordSummary(app: PlatformApplicationSummary) {
  return {
    applicationId: app.applicationId,
    title: app.title,
    description: app.description,
    producer: app.producer,
    producerAppId: app.producerAppId,
    projectId: app.projectId,
    ...(app.resourceId ? { resourceId: app.resourceId } : {}),
    ...(app.resourceType ? { resourceType: app.resourceType } : {}),
    ...(app.projectBinding ? { projectBinding: app.projectBinding } : {}),
    status: app.status,
    version: app.version,
    publishedAt: app.publishedAt,
    publishedBy: app.publishedBy,
    ...(app.updatedAt ? { updatedAt: app.updatedAt } : {}),
    ...(app.updatedBy ? { updatedBy: app.updatedBy } : {}),
    source: app.source,
    counts: app.counts,
    references: app.references,
    assetReferences: app.assetReferences.slice(0, 20),
    ...(app.access ? {
      access: {
        mode: app.access.mode,
        inheritedProjectAccess: app.access.inheritedProjectAccess,
        memberCount: app.access.members.length
      }
    } : {}),
    ...(app.audit ? { audit: app.audit } : {})
  };
}

function applicationCatalogSummary(
  responses: Array<Awaited<ReturnType<PlatformCoreApplicationRegistryOperations["list"]>>>,
  projectIds: string[],
  maxItems: number
) {
  const apps = uniqueById(responses.flatMap((response) => response.apps ?? []), (app) => app.applicationId)
    .sort((left, right) =>
      right.publishedAt.localeCompare(left.publishedAt) ||
      left.title.localeCompare(right.title) ||
      left.applicationId.localeCompare(right.applicationId)
    )
    .slice(0, maxItems);
  const producers = Array.from(new Set([
    ...responses.flatMap((response) => response.provenance.producers),
    ...apps.map((app) => app.producer)
  ]));
  const diagnostics = Array.from(new Set(responses.flatMap((response) => response.provenance.diagnostics)));
  const uniqueReferenceCount = (selector: (app: PlatformApplicationSummary) => string[]) =>
    new Set(apps.flatMap(selector)).size;
  return {
    ok: true,
    kind: "application_catalog",
    projectIds,
    total: responses.reduce((total, response) => total + response.total, 0),
    applicationCount: apps.length,
    summary: {
      applications: apps.length,
      workshop: apps.filter((app) => app.producer === "workshop").length,
      agents: apps.filter((app) => app.producer === "agent").length,
      workbench: apps.filter((app) => app.producer === "workbench").length,
      objectTypes: uniqueReferenceCount((app) => app.references.ontologyObjectTypes),
      savedObjectSets: uniqueReferenceCount((app) => app.references.savedObjectSets),
      actionTypes: uniqueReferenceCount((app) => app.references.actionTypes),
      tools: uniqueReferenceCount((app) => app.references.tools),
      variables: apps.reduce((total, app) => total + app.counts.variables, 0),
      widgets: apps.reduce((total, app) => total + app.counts.widgets, 0),
      assetReferences: apps.reduce((total, app) => total + app.assetReferences.length, 0)
    },
    provenance: {
      source: "platform.application-registry",
      producers,
      diagnostics
    },
    applications: apps.map(applicationCatalogRecordSummary)
  };
}

async function createListApplicationsToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const applications = dependencies.applications?.();
  const projects = dependencies.projects?.();
  const requestedScope = stringValue(record.scope);
  const requestedProjectId = projectIdFromAgentInput(input);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project" || !requestedProjectId;
  const scopeLabel = accountScope ? "account" : "current_project";
  const resourceId = firstStringValue(record.resourceId, recordValue(record.projectBinding).resourceId);
  const resourceType = resourceTypeFromAgentInput(input);
  const producer = applicationProducerValue(record.producer);
  const limit = numberLimit(record.limit, 20, 100);
  const projectLimit = numberLimit(record.projectLimit, accountScope ? 8 : 1, 20);
  const access = projectAccessFromAgentInput(input);
  let projectIds = accountScope ? projectIdsFromAgentInput(input) : [requestedProjectId].filter((value): value is string => Boolean(value));

  if (!applications) {
    return {
      tool: PLATFORM_AGENT_LIST_APPLICATIONS_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_APPLICATIONS_TOOL, input, "Platform application catalog is unavailable for this runtime."),
      result: {
        ok: false,
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: "core.applications unavailable"
      }
    };
  }

  try {
    if (accountScope && !projectIds.length && projects) {
      const visibleProjects = await projects.listProjects({
        limit: projectLimit,
        status: "active",
        ...access
      });
      projectIds = visibleProjects.items.map((project) => project.projectId).slice(0, projectLimit);
    }
    const responses = accountScope && projectIds.length
      ? await Promise.all(projectIds.map((projectId) => applications.list({
          limit,
          ...(producer ? { producer } : {}),
          projectId,
          organizationId: access.organizationId,
          spaceId: access.spaceId
        })))
      : [await applications.list({
          limit,
          ...(producer ? { producer } : {}),
          ...(!accountScope && requestedProjectId ? { projectId: requestedProjectId } : {}),
          ...(!accountScope && resourceId ? { resourceId } : {}),
          ...(!accountScope && resourceType ? { resourceType } : {}),
          organizationId: access.organizationId,
          spaceId: access.spaceId
        })];
    throwIfAborted(runOptions.signal);
    const summary = applicationCatalogSummary(responses, projectIds, limit);
    return {
      tool: PLATFORM_AGENT_LIST_APPLICATIONS_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_APPLICATIONS_TOOL,
        input,
        `Listed ${summary.applicationCount} visible platform application(s) from ${summary.provenance.producers.length} producer(s).`
      ),
      result: {
        ...summary,
        scope: scopeLabel,
        ...(requestedProjectId ? { projectId: requestedProjectId } : {}),
        ...(accountScope && projectIds.length ? { projectIds } : {}),
        ...(resourceId && !accountScope ? { resourceId } : {}),
        ...(resourceType && !accountScope ? { resourceType } : {}),
        ...(producer ? { producer } : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_APPLICATIONS_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_APPLICATIONS_TOOL, input, `Platform application catalog failed: ${message}`),
      result: {
        ok: false,
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: message
      }
    };
  }
}

function workshopWidgetKindCounts(widgets: WorkshopWidgetInstance[]): Record<string, number> {
  return widgets.reduce<Record<string, number>>((counts, widget) => {
    counts[widget.kind] = (counts[widget.kind] ?? 0) + 1;
    return counts;
  }, {});
}

function workshopDraftSummary(draft: WorkshopDraftRecord) {
  return {
    draftId: draft.draftId,
    appId: draft.appId,
    projectId: draft.projectId,
    ...(draft.resourceId ? { resourceId: draft.resourceId } : {}),
    ...(draft.resourceType ? { resourceType: draft.resourceType } : {}),
    ...(draft.projectBinding ? { projectBinding: draft.projectBinding } : {}),
    title: draft.title,
    purpose: draft.purpose,
    version: draft.version,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
    savedBy: draft.savedBy,
    canvasSectionCount: workshopLayoutSectionCount(draft.payload),
    objectVariableCount: workshopObjectSetVariables(draft.payload).length,
    dataSourceCount: 0,
    widgetCount: draft.payload.widgets.length,
    widgetKinds: workshopWidgetKindCounts(draft.payload.widgets),
    objectTypeIds: workshopObjectTypeIds(draft.payload).slice(0, 20),
    savedObjectSetIds: workshopSavedObjectSetIds(draft.payload).slice(0, 20),
    actionIds: workshopActionTypeIds(draft.payload).slice(0, 20)
  };
}

function workshopPublishedSummary(app: WorkshopPublishedAppRecord) {
  const validationErrors = app.validation?.issues.filter((issue) => issue.severity === "error").length ?? 0;
  const validationWarnings = app.validation?.issues.filter((issue) => issue.severity === "warning").length ?? 0;
  return {
    draftId: app.draftId,
    appId: app.appId,
    projectId: app.projectId,
    ...(app.resourceId ? { resourceId: app.resourceId } : {}),
    ...(app.resourceType ? { resourceType: app.resourceType } : {}),
    ...(app.projectBinding ? { projectBinding: app.projectBinding } : {}),
    title: app.title,
    purpose: app.purpose,
    publishedAt: app.publishedAt,
    publishedBy: app.publishedBy,
    draftVersion: app.draftVersion,
    version: app.version,
    notes: app.notes,
    ...(app.approvalId ? { approvalId: app.approvalId } : {}),
    ...(app.sharePolicy ? {
      sharePolicy: {
        mode: app.sharePolicy.mode,
        inheritedProjectAccess: app.sharePolicy.inheritedProjectAccess,
        memberCount: app.sharePolicy.members.length,
        updatedAt: app.sharePolicy.updatedAt,
        updatedBy: app.sharePolicy.updatedBy
      }
    } : {}),
    auditEventCount: app.auditTrail?.length ?? 0,
    ...(app.auditTrail?.length ? { lastAuditEvent: app.auditTrail[app.auditTrail.length - 1] } : {}),
    versionHistoryCount: app.versionHistory?.length ?? 0,
    validationOk: app.validation?.ok,
    validationErrorCount: validationErrors,
    validationWarningCount: validationWarnings,
    canvasSectionCount: workshopLayoutSectionCount(app.payload),
    objectVariableCount: workshopObjectSetVariables(app.payload).length,
    dataSourceCount: 0,
    widgetCount: app.payload.widgets.length,
    widgetKinds: workshopWidgetKindCounts(app.payload.widgets),
    objectTypeIds: workshopObjectTypeIds(app.payload).slice(0, 20),
    savedObjectSetIds: workshopSavedObjectSetIds(app.payload).slice(0, 20),
    actionIds: workshopActionTypeIds(app.payload).slice(0, 20)
  };
}

function workshopCatalogSummary(
  draftRows: WorkshopDraftRecord[],
  publishedRows: WorkshopPublishedAppRecord[],
  projectIds: string[],
  limit: number
) {
  const drafts = uniqueById(draftRows, (draft) => draft.draftId)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.title.localeCompare(right.title))
    .slice(0, limit)
    .map(workshopDraftSummary);
  const published = uniqueById(publishedRows, (app) => app.draftId)
    .sort((left, right) => right.publishedAt.localeCompare(left.publishedAt) || left.title.localeCompare(right.title))
    .slice(0, limit)
    .map(workshopPublishedSummary);
  const allApps = [...drafts, ...published];
  const widgetKinds = allApps.reduce<Record<string, number>>((counts, app) => {
    for (const [kind, count] of Object.entries(app.widgetKinds)) {
      counts[kind] = (counts[kind] ?? 0) + count;
    }
    return counts;
  }, {});
  return {
    ok: true,
    kind: "workshop_catalog",
    projectIds,
    draftCount: drafts.length,
    publishedCount: published.length,
    appCount: allApps.length,
    validationErrorCount: published.reduce((total, app) => total + app.validationErrorCount, 0),
    validationWarningCount: published.reduce((total, app) => total + app.validationWarningCount, 0),
    widgetCount: allApps.reduce((total, app) => total + app.widgetCount, 0),
    objectVariableCount: allApps.reduce((total, app) => total + app.objectVariableCount, 0),
    dataSourceCount: allApps.reduce((total, app) => total + app.dataSourceCount, 0),
    actionCount: new Set(allApps.flatMap((app) => app.actionIds)).size,
    savedObjectSetCount: new Set(allApps.flatMap((app) => app.savedObjectSetIds)).size,
    widgetKinds,
    drafts,
    published
  };
}

async function createListWorkshopToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const workshop = dependencies.workshop?.();
  const projects = dependencies.projects?.();
  const requestedScope = stringValue(record.scope);
  const requestedProjectId = projectIdFromAgentInput(input);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project" || !requestedProjectId;
  const scopeLabel = accountScope ? "account" : "current_project";
  const resourceId = firstStringValue(record.resourceId, recordValue(record.projectBinding).resourceId);
  const resourceType = resourceTypeFromAgentInput(input);
  const includeDrafts = booleanValue(record.includeDrafts, true);
  const includePublished = booleanValue(record.includePublished, true);
  const limit = numberLimit(record.limit, 12, 60);
  const projectLimit = numberLimit(record.projectLimit, accountScope ? 8 : 1, 20);
  let projectIds = accountScope ? projectIdsFromAgentInput(input) : [requestedProjectId].filter((value): value is string => Boolean(value));

  if (!workshop) {
    return {
      tool: PLATFORM_AGENT_LIST_WORKSHOP_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_WORKSHOP_TOOL, input, "Workshop service is unavailable for this runtime."),
      result: {
        ok: false,
        kind: "workshop_catalog",
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: "core.workshop unavailable"
      }
    };
  }

  try {
    if (accountScope && !projectIds.length && projects) {
      const visibleProjects = await projects.listProjects({
        limit: projectLimit,
        status: "active",
        ...projectAccessFromAgentInput(input)
      });
      projectIds = visibleProjects.items.map((project) => project.projectId).slice(0, projectLimit);
    }
    if (!projectIds.length && requestedProjectId) {
      projectIds = [requestedProjectId];
    }
    if (!projectIds.length) {
      return {
        tool: PLATFORM_AGENT_LIST_WORKSHOP_TOOL,
        call: toolCall(PLATFORM_AGENT_LIST_WORKSHOP_TOOL, input, "Workshop listing requires a visible project scope."),
        result: {
          ok: false,
          kind: "workshop_catalog",
          scope: scopeLabel,
          error: "projectId required"
        }
      };
    }

    const access = projectAccessFromAgentInput(input);
    const filters = projectIds.map((projectId) => ({
      ...access,
      projectId,
      ...(!accountScope && resourceId ? { resourceId } : {}),
      ...(!accountScope && resourceType ? { resourceType } : {})
    }));
    const [draftResults, publishedResults] = await Promise.all([
      includeDrafts
        ? Promise.allSettled(filters.map((filter) => workshop.listDrafts(filter)))
        : Promise.resolve([] as Array<PromiseSettledResult<WorkshopDraftRecord[]>>),
      includePublished
        ? Promise.allSettled(filters.map((filter) => workshop.listPublishedApps(filter)))
        : Promise.resolve([] as Array<PromiseSettledResult<WorkshopPublishedAppRecord[]>>)
    ]);
    throwIfAborted(runOptions.signal);
    const drafts: WorkshopDraftRecord[] = [];
    const published: WorkshopPublishedAppRecord[] = [];
    const errors: string[] = [];
    for (let index = 0; index < draftResults.length; index += 1) {
      const result = draftResults[index];
      const projectId = projectIds[index];
      if (result?.status === "fulfilled") {
        drafts.push(...result.value);
      } else if (result?.status === "rejected") {
        errors.push(`drafts ${projectId}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
      }
    }
    for (let index = 0; index < publishedResults.length; index += 1) {
      const result = publishedResults[index];
      const projectId = projectIds[index];
      if (result?.status === "fulfilled") {
        published.push(...result.value);
      } else if (result?.status === "rejected") {
        errors.push(`published ${projectId}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
      }
    }
    const summary = workshopCatalogSummary(drafts, published, projectIds, limit);
    return {
      tool: PLATFORM_AGENT_LIST_WORKSHOP_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_WORKSHOP_TOOL,
        input,
        `Listed ${summary.draftCount} Workshop draft(s), ${summary.publishedCount} published app(s), and ${summary.widgetCount} widget(s).`
      ),
      result: {
        ...summary,
        ok: errors.length === 0,
        scope: scopeLabel,
        ...(requestedProjectId ? { projectId: requestedProjectId } : {}),
        ...(accountScope && projectIds.length ? { projectIds } : {}),
        ...(!accountScope && resourceId ? { resourceId } : {}),
        ...(!accountScope && resourceType ? { resourceType } : {}),
        includeDrafts,
        includePublished,
        ...(errors.length ? { errors } : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_WORKSHOP_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_WORKSHOP_TOOL, input, `Workshop catalog failed: ${message}`),
      result: {
        ok: false,
        kind: "workshop_catalog",
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: message
      }
    };
  }
}

export function createPlatformCoreToolService(
  appRoot: string,
  options: PlatformCoreRuntimeServiceOptions,
  storage: PlatformStorageOptions,
  persistence?: PlatformPersistenceService,
  dependencies: PlatformCoreToolServiceDependencies = {}
): PlatformToolService {
  const tools = [...PLATFORM_RUNTIME_TOOLS];
  const toolByName = new Map(tools.map((tool) => [tool.name, tool]));
  const toolResultScopeFromInput = (
    input: unknown,
    verifiedScope: Parameters<PlatformToolService["getResult"]>[1] = {}
  ) => {
    const record = recordValue(input);
    const credentialActor = recordValue(record.credentialActor);
    return {
      ...(firstStringValue(record.organizationId, credentialActor.organizationId)
        ? { organizationId: firstStringValue(record.organizationId, credentialActor.organizationId) }
        : {}),
      ...(firstStringValue(record.spaceId, credentialActor.spaceId)
        ? { spaceId: firstStringValue(record.spaceId, credentialActor.spaceId) }
        : {}),
      ...verifiedScope
    };
  };
  async function hydrateExcelInspectionInput(input: unknown): Promise<unknown> {
    const record = recordValue(input);
    const previousToolCalls = recordArray(record.previousToolCalls);
    for (let index = previousToolCalls.length - 1; index >= 0; index -= 1) {
      const previousCall = previousToolCalls[index];
      if (
        stringValue(previousCall.name) !== PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL.name ||
        previousCall.ok === false
      ) {
        continue;
      }

      const resultPreview = recordValue(previousCall.resultPreview);
      const previewFile = recordValue(resultPreview.file);
      const resultRef = recordValue(previousCall.resultRef);
      const resultId = stringValue(resultRef.resultId);
      let resourceResult = resultPreview;

      if (resultId) {
        const projectBinding = recordValue(record.projectBinding);
        const scope = toolResultScopeFromInput(input, {
          projectId: firstStringValue(record.projectId, projectBinding.projectId),
          resourceId: firstStringValue(record.resourceId, projectBinding.resourceId),
          resourceType: firstStringValue(record.resourceType, projectBinding.resourceType)
        });
        try {
          const stored = await readToolResult(appRoot, resultId, storage, persistence, scope);
          if (stored?.tool.name === PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL.name) {
            resourceResult = recordValue(stored.result);
          }
        } catch {
          // Fall back to the bounded preview when persisted tool results are unavailable.
        }
      }

      const resourceFile = recordValue(resourceResult.file);
      const fileName = firstStringValue(
        resourceFile.fileName,
        previewFile.fileName,
        record.workbookName,
        record.fileName
      );
      const extraction = recordValue(resourceResult.extraction);
      const format = stringValue(extraction.format)?.toLowerCase();
      const spreadsheetLike = format === "xlsx" || format === "xls" || format === "csv" || format === "tsv" ||
        Boolean(fileName && /\.(?:xlsx?|csv|tsv)$/iu.test(fileName));
      const textPreview = stringValue(resourceResult.textPreview) ?? stringValue(resultPreview.textPreview);
      if (!spreadsheetLike || !textPreview) continue;

      return {
        ...record,
        sheets: undefined,
        csvText: undefined,
        tableText: undefined,
        workbookName: firstStringValue(record.workbookName, record.fileName, fileName),
        text: textPreview
      };
    }
    return input;
  }
  async function runRegisteredTool(
    toolName: string,
    input: unknown,
    runOptions: PlatformCoreToolRunOptions = {}
  ): Promise<PlatformToolRun | null> {
    throwIfAborted(runOptions.signal);
    if (toolName === PLATFORM_CORE_ECHO_TOOL.name) return createToolRun(input, options);
    if (toolName === PLATFORM_CORE_EVIDENCE_TOOL.name) return createEvidenceToolRun(input, options);
    if (toolName === PLATFORM_AGENT_QUERY_OBJECTS_TOOL.name) return createQueryObjectsToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_CAD_TOOL.name) return createCadToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_AGENTS_TOOL.name) return createListAgentsToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_APPLICATIONS_TOOL.name) return createListApplicationsToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_WORKSHOP_TOOL.name) return createListWorkshopToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_ANALYSIS_TOOL.name) return createListAnalysisToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL.name) return createListSqlStudioToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL.name) return createListDataConnectionsToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL.name) return createQueryDataConnectionRecordsToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL.name) return createListLogicFunctionsToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_MCP_TOOLS_TOOL.name) return createListMcpToolsToolRun(input, dependencies);
    if (toolName === PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL.name) return createListModelStudioToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL.name) return createListModelResourcesToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL.name) return createListObjectProvidersToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_PIPELINES_TOOL.name) return createListPipelinesToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL.name) return createListFoundryConfigToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_CODE_TOOL.name) return createListCodeToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL.name) return createListProjectResourcesToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_RESOURCE_MANAGEMENT_TOOL.name) return createListResourceManagementToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_RUNTIME_STATE_TOOL.name) return createListRuntimeStateToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL.name) return createListAssetGraphToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_WORKFLOW_LINEAGE_TOOL.name) return createListWorkflowLineageToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_SEARCH_PLATFORM_CONTEXT_TOOL.name) return createSearchPlatformContextToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL.name) return createReadResourceFileToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_INSPECT_EXCEL_TOOL.name) {
      return createInspectExcelToolRun(await hydrateExcelInspectionInput(input));
    }
    if (toolName === PLATFORM_AGENT_INSPECT_PDF_TOOL.name) return createInspectPdfToolRun(input);
    if (toolName === PLATFORM_AGENT_CALL_FUNCTION_TOOL.name) return createCallFunctionToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL.name) return createLongTurnMemoryToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_LIST_ACTION_TYPES_TOOL.name) return createListActionTypesToolRun(input, dependencies);
    if (toolName === PLATFORM_AGENT_APPLY_ACTION_TOOL.name) return createApplyActionToolRun(input, dependencies);
    if (toolName === PLATFORM_AGENT_UPDATE_APPLICATION_VARIABLE_TOOL.name) return createUpdateApplicationVariableToolRun(input);
    if (toolName === PLATFORM_AGENT_REQUEST_CLARIFICATION_TOOL.name) return createRequestClarificationToolRun(input);
    if (toolName === PLATFORM_AGENT_COMMANDS_TOOL.name) return createCommandsToolRun(input);
    if (toolName === PLATFORM_AGENT_QUERY_GEOTEMPORAL_SERIES_TOOL.name) return createGeotemporalToolRun(input);
    return null;
  }

  return {
    listToolboxes: () => [...PLATFORM_RUNTIME_TOOLBOXES],
    listByToolbox: (toolboxId) => {
      const toolbox = PLATFORM_RUNTIME_TOOLBOXES.find((item) => item.id === toolboxId);
      return toolbox
        ? { toolbox, tools: tools.filter((tool) => tool.toolboxId === toolboxId) }
        : null;
    },
    describe: (toolName) => toolByName.get(toolName) ?? null,
    getResult: (resultId, filters) => readToolResult(appRoot, resultId, storage, persistence, filters),
    run: (toolName, input) => runRegisteredTool(toolName, input),
    runAndStore: async (toolName, input, runOptions = {}): Promise<ToolRunResponse> => {
      const run = await runRegisteredTool(toolName, input, runOptions);
      if (!run) {
        return { ok: false, compact: true, error: "unknown tool" };
      }
      throwIfAborted(runOptions.signal);
      const ok = toolRunResultOk(run.result);
      const resultPreview = agentFacingToolResultPreview(toolName, run.result);
      return {
        ok,
        tool: run.tool,
        toolCall: run.call,
        resultRef: (await writeToolResult(
          appRoot,
          run.tool,
          run.call,
          input,
          run.result,
          undefined,
          storage,
          persistence,
          toolResultScopeFromInput(input, runOptions.scope)
        )).ref,
        resultPreview,
        compact: true,
        ...(!ok ? { error: toolRunResultError(run.result) ?? run.call.resultSummary } : {})
      };
    }
  };
}

function toolRunResultOk(result: unknown): boolean {
  const record = recordValue(result);
  return record.ok !== false;
}

function toolRunResultError(result: unknown): string | undefined {
  const record = recordValue(result);
  return stringValue(record.error);
}

function agentFacingToolResultPreview(toolName: string, result: unknown): unknown {
  if (toolName === PLATFORM_AGENT_CALL_FUNCTION_TOOL.name) return compactAgentLogicFunctionResult(result);
  if (toolName === PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL.name) return compactAgentResourceFileResult(result);
  if (toolName === PLATFORM_AGENT_QUERY_DATA_CONNECTION_RECORDS_TOOL.name) return compactAgentDataConnectionRecordsResult(result);
  return result;
}

const AGENT_DATA_CONNECTION_PREVIEW_MAX_CHARS = 18_000;

export function compactAgentDataConnectionRecordsResult(value: unknown): Record<string, unknown> {
  const result = recordValue(value);
  const governance = recordValue(result.governance);
  const health = recordValue(governance.health);
  const previewFields = stringArrayValue(result.previewFields);
  const rawRows = recordArray(result.rows);
  const compactRows: unknown[] = [];
  let valueTruncated = false;
  for (const row of rawRows) {
    const compactPayload = compactAgentDataConnectionPayload(row.payload, previewFields);
    valueTruncated = valueTruncated || compactPayload.truncated;
    const compactRow = {
      rowId: row.rowId,
      sourcePrimaryKey: row.sourcePrimaryKey,
      payload: compactPayload.value,
      updatedAt: row.updatedAt
    };
    if (compactRows.length && jsonCharCount([...compactRows, compactRow]) > AGENT_DATA_CONNECTION_PREVIEW_MAX_CHARS) break;
    compactRows.push(compactRow);
  }
  const omittedRows = rawRows.length - compactRows.length;
  const modelContextTruncated = valueTruncated || omittedRows > 0;
  return {
    ok: result.ok,
    kind: result.kind,
    projectId: result.projectId,
    connectionId: result.connectionId,
    sourceId: result.sourceId,
    targetDatasetId: result.targetDatasetId,
    resourceId: result.resourceId,
    mode: result.mode,
    query: result.query,
    matched: result.matched,
    returnedRows: compactRows.length,
    omittedRows,
    previewFields,
    rows: compactRows,
    governance: {
      health: {
        status: health.status,
        staleAfterSeconds: health.staleAfterSeconds,
        reasons: health.reasons
      }
    },
    agentFacingPreview: true,
    rawResultStored: true,
    modelContextTruncated,
    guidance: modelContextTruncated
      ? "Use the returned rows directly. Some fields or rows were bounded for model context; state that limit and request a narrower search if more detail is needed. Do not repeat the identical query."
      : "The complete governed result rows are present in this preview. Use them directly and do not repeat the identical query.",
    ...(result.error ? { error: result.error } : {})
  };
}

function compactAgentDataConnectionPayload(
  value: unknown,
  previewFields: string[]
): { value: Record<string, unknown>; truncated: boolean } {
  const payload = recordValue(value);
  const selected = previewFields.length ? Object.fromEntries(previewFields
    .filter((field) => Object.prototype.hasOwnProperty.call(payload, field))
    .map((field) => [field, payload[field]])) : payload;
  const compacted = compactAgentDataConnectionValue(selected, 0);
  return {
    value: recordValue(compacted),
    truncated: jsonCharCount(compacted) < jsonCharCount(selected)
  };
}

function compactAgentDataConnectionValue(value: unknown, depth: number): unknown {
  if (typeof value === "string") return value.length <= 800 ? value : `${value.slice(0, 800)}\n[field truncated]`;
  if (value === null || typeof value === "number" || typeof value === "boolean") return value;
  if (depth >= 3) return "[nested value omitted]";
  if (Array.isArray(value)) {
    const items = value.slice(0, 8).map((item) => compactAgentDataConnectionValue(item, depth + 1));
    if (value.length > 8) items.push(`[${value.length - 8} more items omitted]`);
    return items;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    const compacted = Object.fromEntries(entries.slice(0, 24)
      .map(([key, item]) => [key, compactAgentDataConnectionValue(item, depth + 1)]));
    if (entries.length > 24) compacted.__omittedKeys = entries.length - 24;
    return compacted;
  }
  return value;
}

function jsonCharCount(value: unknown): number {
  try {
    return JSON.stringify(value).length;
  } catch {
    return String(value).length;
  }
}

function truncateAgentLogicString(value: string, limit: number): string {
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}\n[truncated ${value.length - limit} chars from Logic output preview]`;
}

function truncateAgentResourceFileString(value: string, limit: number): string {
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}\n[truncated ${value.length - limit} chars from file evidence preview]`;
}

function compactAgentResourceFileExtraction(value: unknown): Record<string, unknown> {
  const extraction = recordValue(value);
  return {
    format: extraction.format,
    quality: extraction.quality,
    parser: extraction.parser,
    pages: extraction.pages,
    itemCount: extraction.itemCount,
    tableCount: extraction.tableCount,
    tableRowCount: extraction.tableRowCount,
    derivedTableCount: extraction.derivedTableCount,
    derivedColumnCount: extraction.derivedColumnCount,
    sourceEncoding: extraction.sourceEncoding,
    rawPreviewBytes: extraction.rawPreviewBytes,
    ...(Array.isArray(extraction.notes)
      ? { notes: extraction.notes.slice(0, 3).map((note) => typeof note === "string" ? truncateAgentResourceFileString(note, 300) : note) }
      : {})
  };
}

function compactAgentResourceFileResult(result: unknown): Record<string, unknown> {
  const record = recordValue(result);
  const file = recordValue(record.file);
  const textPreview = stringValue(record.textPreview);
  const compactTextPreview = textPreview === undefined ? undefined : truncateAgentResourceFileString(textPreview, 600);
  const fileReaderTruncated = record.truncated === true;
  const modelContextTruncated = fileReaderTruncated || compactTextPreview !== textPreview;
  return {
    ok: record.ok !== false,
    projectId: record.projectId,
    resourceId: record.resourceId,
    resourceType: record.resourceType,
    file: {
      projectId: file.projectId,
      resourceId: file.resourceId,
      fileId: file.fileId,
      fileName: file.fileName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes
    },
    sizeBytes: record.sizeBytes,
    previewBytes: record.previewBytes,
    encoding: record.encoding,
    fileReaderTruncated,
    ...(record.extraction ? { extraction: compactAgentResourceFileExtraction(record.extraction) } : {}),
    ...(compactTextPreview !== undefined
      ? {
          textPreview: compactTextPreview,
          rawTextPreviewChars: textPreview?.length,
          textPreviewChars: compactTextPreview.length
        }
      : {}),
    ...(Array.isArray(record.notes)
      ? { notes: record.notes.slice(0, 3).map((note) => typeof note === "string" ? truncateAgentResourceFileString(note, 300) : note) }
      : {}),
    agentFacingPreview: true,
    rawResultStored: true,
    modelContextTruncated,
    guidance: modelContextTruncated
      ? "Bounded file evidence preview only. Use AIP Logic or structured extraction for row-level comparison; do not infer omitted values. The full raw file result is stored for audit and manual inspection."
      : "Bounded file evidence packet supplied to the agent. The raw file result is stored for audit and manual inspection."
  };
}

function logicPreviewShape(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) return { kind: "array", itemCount: value.length, rawChars: jsonCharCount(value) };
  if (value && typeof value === "object") {
    return {
      kind: "object",
      keyCount: Object.keys(value as Record<string, unknown>).length,
      rawChars: jsonCharCount(value)
    };
  }
  if (typeof value === "string") return { kind: "string", rawChars: value.length };
  if (value === null) return { kind: "null", rawChars: 4 };
  return { kind: typeof value, rawChars: jsonCharCount(value) };
}

function compactAgentLogicValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return truncateAgentLogicString(value, 900);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth >= 3) return "[nested Logic output preview truncated]";
  if (Array.isArray(value)) {
    const items = value.slice(0, 6).map((item) => compactAgentLogicValue(item, depth + 1));
    if (value.length > 6) items.push(`[${value.length - 6} more item(s) omitted from Logic output preview]`);
    return items;
  }
  if (typeof value === "object") {
    const compacted: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>);
    for (const [key, entryValue] of entries.slice(0, 12)) {
      compacted[key] = compactAgentLogicValue(entryValue, depth + 1);
    }
    if (entries.length > 12) compacted.__omittedKeys = entries.length - 12;
    return compacted;
  }
  return String(value);
}

function compactAgentLogicOutput(value: unknown): Record<string, unknown> {
  const preview = compactAgentLogicValue(value);
  const rawChars = jsonCharCount(value);
  const previewChars = jsonCharCount(preview);
  return {
    ...logicPreviewShape(value),
    preview,
    previewChars,
    ...(previewChars < rawChars || rawChars > 1_200
      ? {
          truncated: true,
          guidance: "Bounded Logic output preview only. Use the stored raw tool result for audit; do not infer omitted values."
        }
      : {})
  };
}

function compactAgentLogicOutputs(outputs: unknown): unknown {
  const outputRecord = recordValue(outputs);
  if (!Object.keys(outputRecord).length) return compactAgentLogicOutput(outputs);
  const entries = Object.entries(outputRecord);
  const compacted: Record<string, unknown> = {};
  for (const [key, value] of entries.slice(0, 8)) {
    compacted[key] = compactAgentLogicOutput(value);
  }
  if (entries.length > 8) compacted.__omittedOutputs = entries.length - 8;
  return compacted;
}

function compactAgentLogicProblem(value: unknown): Record<string, unknown> {
  const problem = recordValue(value);
  return {
    code: problem.code,
    message: typeof problem.message === "string" ? truncateAgentLogicString(problem.message, 500) : problem.message,
    blockId: problem.blockId,
    severity: problem.severity
  };
}

function compactAgentLogicBlock(value: unknown): Record<string, unknown> {
  const block = recordValue(value);
  return {
    blockId: block.blockId,
    kind: block.kind,
    status: block.status,
    label: block.label,
    outputKey: block.outputKey,
    durationMs: block.durationMs,
    summary: typeof block.summary === "string" ? truncateAgentLogicString(block.summary, 500) : block.summary,
    ...(block.tokenUsage ? { tokenUsage: block.tokenUsage } : {}),
    ...(Array.isArray(block.diagnostics)
      ? { diagnostics: block.diagnostics.slice(0, 3).map(compactAgentLogicProblem) }
      : {}),
    ...(block.outputPreview !== undefined
      ? { outputPreviewShape: logicPreviewShape(block.outputPreview) }
      : {})
  };
}

function compactAgentLogicFunctionResult(result: unknown): unknown {
  const record = recordValue(result);
  const preview = recordValue(record.preview);
  const run = recordValue(preview.run);
  const functionMeta = recordValue(record.function);
  const outputs = run.outputs !== undefined
    ? run.outputs
    : preview.outputs !== undefined
      ? preview.outputs
      : preview.output;
  const blocks = Array.isArray(run.blocks) ? run.blocks : [];
  const previewProblems = Array.isArray(preview.problems) ? preview.problems : [];
  const runProblems = Array.isArray(run.problems) ? run.problems : [];
  return {
    ok: record.ok,
    functionId: record.functionId,
    function: {
      id: functionMeta.id,
      title: functionMeta.title,
      status: functionMeta.status,
      version: functionMeta.version,
      inputCount: functionMeta.inputCount,
      outputCount: functionMeta.outputCount,
      objectTypeIds: Array.isArray(functionMeta.objectTypeIds)
        ? functionMeta.objectTypeIds.slice(0, 8)
        : functionMeta.objectTypeIds
    },
    preview: {
      kind: preview.kind,
      generatedAt: preview.generatedAt,
      status: run.status ?? preview.status,
      ...(run.runId ? { runId: run.runId } : {}),
      ...(run.mode ? { mode: run.mode } : {}),
      ...(run.startedAt ? { startedAt: run.startedAt } : {}),
      ...(run.completedAt ? { completedAt: run.completedAt } : {}),
      ...(outputs !== undefined ? { outputs: compactAgentLogicOutputs(outputs) } : {}),
      ...(blocks.length
        ? {
            blockCount: blocks.length,
            blocks: blocks.slice(0, 8).map(compactAgentLogicBlock),
            ...(blocks.length > 8 ? { omittedBlocks: blocks.length - 8 } : {})
          }
        : {}),
      problems: [...previewProblems, ...runProblems].slice(0, 6).map(compactAgentLogicProblem),
      ...(preview.metrics ? { metrics: compactAgentLogicValue(preview.metrics) } : {}),
      ...(run.audit ? { audit: run.audit } : {}),
      ...(Array.isArray(run.trace) ? { traceEventCount: run.trace.length } : {})
    },
    agentFacingPreview: true,
    rawResultStored: true,
    guidance: "AIP Logic returned a bounded preview to the agent. The full raw Logic result is stored as the tool result for audit and manual inspection."
  };
}
