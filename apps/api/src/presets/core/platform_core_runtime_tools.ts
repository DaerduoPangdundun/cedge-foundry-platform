import {withPlatformLiveOutputInvocation} from "../../platform/operations/platform_operation_live_output.js";
import {toolRunResultOk, toolRunResultError, agentFacingToolResultPreview,
  agentToolResultSerializationPolicy} from "./platform_core_runtime_tool_result_policy.js";
export {agentToolResultSerializationPolicy, compactAgentDataConnectionRecordsResult} from "./platform_core_runtime_tool_result_policy.js";
import {createHash} from "node:crypto";
import { createPlatformOperationRegistry } from "../../platform/operations/platform_operation_registry.js";
import { operationToolboxes, operationToolDescriptor, runOperationTool } from "../../platform/operations/platform_operation_tool_adapter.js";
import { verifiedPlatformObjectAccess } from "../../platform/identity/access/platform_verified_object_access.js";
import {readPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";
import {authorizeStoredMemoryToolResult} from "../../memory/retrieval/memory_tool_result_authority.js";
import type { PlatformOperationResult } from "#shared/platform-operations";
import type {
  RegisteredToolDescriptor,
  ToolCallRecord,
  ToolRunResponse
} from "#shared";
import type {
  PlatformAnalysisService,
  PlatformActionService,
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
import { createListApplicationsToolRun } from "./platform_core_runtime_application_catalog_tool.js";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import { applyCadResultPreviewPolicy } from "../../platform/cad/agent-tools/platform_agent_cad_preview_policy.js";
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
import { createPlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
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
  PLATFORM_AGENT_SEARCH_PLACES_TOOL,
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
import {searchAgentMapLocations} from "../../platform/maps/platform_agent_geocoding.js";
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
import { createPriceCalculationToolRun } from "./platform_core_runtime_price_tool.js";
import { PLATFORM_AGENT_CALCULATE_PRICE_TOOL } from "./platform_core_runtime_price_tool_descriptor.js";
import { PLATFORM_AGENT_INSPECT_DRAWING_DOCUMENT_TOOL } from "./platform_core_runtime_drawing_document_descriptor.js";
import { createDrawingDocumentToolRun } from "./platform_core_runtime_drawing_document_tool.js";
import {createFoundryPooledIndexPolicyLoader} from "./drawing_document_pooled_index_producer.js";
import {OPTIONAL_PROTECTED_TOOL_NAMES} from "../../platform/applications/capabilities/optional_tool_result_source_authority.js";
import type {PlatformRuntimeToolProvider} from "../../core/runtime/platform_runtime_tool_provider.js";
import {withDrawingHeavyWorker} from "./drawing_heavy_worker_admission.js";
import { PLATFORM_AGENT_PLAN_READONLY_TASK_TOOL } from "./platform_core_runtime_readonly_task_descriptor.js";
import {PLATFORM_AGENT_GEOREFERENCE_DRAWING_TOOL} from "./platform_core_runtime_drawing_georeference_descriptor.js";
import { createCadToolRun } from "./platform_core_runtime_cad_tool.js";
import {withCadSourceSession} from "../../platform/cad/transport/platform_cad_source_session.js";
import {createCadVisualAnalyzer} from "../../platform/cad/cad_visual_analysis.js";
import type {
  PlatformCoreAgentProviderActor,
  PlatformCoreAgentRuntimeFilters,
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
  // `limit` is applied independently to every object-type query above. Keep
  // that contract when combining responses so later object types are not
  // silently starved by the first type's records. The aggregate cap keeps the
  // Agent evidence pack bounded even when many object types are configured.
  // Do not also return `rows`: object query rows duplicate the same property
  // values already carried by `items`, which can double a sealed evidence pack
  // and exhaust its reasoning-context budget without adding evidence.
  const combinedLimit = Math.min(100, limit * Math.max(1, responses.length));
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
    items: records.slice(0, combinedLimit),
    page: { limit: combinedLimit, nextCursor: responses.find((response) => response.page.nextCursor !== null)?.page.nextCursor ?? null },
    ...(firstWithColumns?.columns ? { columns: firstWithColumns.columns } : {})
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
  const runtimeObjectTypeIds = stringArrayValue(record.objectTypeIds);
  const toolConfiguredObjectTypeIds = stringArrayValue(recordValue(record.toolConfig).objectTypeIds);
  // Agent runtime may narrow a trusted bound evidence scope for the current
  // request. Do not union that selection back together with the broader
  // binding, or theme routing becomes a no-op and unrelated evidence leaks
  // into the model context. Authorization remains enforced independently by
  // allowedObjectTypeIds below.
  const boundObjectTypeIds = Array.from(new Set(
    runtimeObjectTypeIds.length ? runtimeObjectTypeIds : toolConfiguredObjectTypeIds
  ));
  const allowedObjectTypeIds = Array.from(new Set([
    ...stringArrayValue(record.allowedObjectTypeIds),
    ...stringArrayValue(recordValue(record.toolConfig).allowedObjectTypeIds)
  ]));
  const configuredObjectTypeIds = Array.from(new Set([
    ...boundObjectTypeIds,
    ...allowedObjectTypeIds
  ]));
  const requestedObjectTypeId = stringValue(record.objectTypeId);
  const objectTypeIds = requestedObjectTypeId
    ? [requestedObjectTypeId]
    : boundObjectTypeIds.length ? boundObjectTypeIds : allowedObjectTypeIds;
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
  const returned = response.items.length;
  if (!returned) {
    return response.total
      ? `Returned no${target} objects on this page; matching objects exist outside this page.`
      : `No${target} objects matched${query ? ` "${query}"` : ""}.`;
  }
  const matches = response.totalMode === "lower_bound" ? `at least ${response.total}` : `${response.total}`;
  return `Queried ${returned}${target} object(s)${query ? ` matching "${query}"` : ""}.`
    + (response.totalMode === "lower_bound" || response.total !== returned
      ? ` Returned ${returned} of ${matches} matches; this page is not exhaustive.` : "");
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
  let identityResolver=dependencies.auth;
  const providers = new Map<string, PlatformRuntimeToolProvider>();
  for (const provider of options.toolProviders ?? []) {
    const {name, toolboxId} = provider.descriptor;
    if (providers.has(name) || PLATFORM_RUNTIME_TOOLS.some(tool => tool.name === name)
      || !PLATFORM_RUNTIME_TOOLBOXES.some(toolbox => toolbox.id === toolboxId)) {
      throw new Error(`Invalid runtime tool provider registration: ${name}`);
    }
    if (OPTIONAL_PROTECTED_TOOL_NAMES.some(protectedName => protectedName === name) && !provider.resultSourceAuthority) {
      throw new Error(`Runtime tool provider is missing required source authority: ${name}`);
    }
    providers.set(name, provider);
  }
  const tools = [...PLATFORM_RUNTIME_TOOLS, ...Array.from(providers.values(), provider => provider.descriptor)];
  const toolByName = new Map(tools.map((tool) => [tool.name, tool]));
  const operations = createPlatformOperationRegistry(new Set([...toolByName.keys(), ...OPTIONAL_PROTECTED_TOOL_NAMES]));
  function registeredToolCatalog() {
    const definitions = operations.snapshot().definitions.filter((definition) => operations.describe(definition.apiName));
    const registered = [...tools, ...definitions.map(operationToolDescriptor)];
    const toolboxes = [...PLATFORM_RUNTIME_TOOLBOXES, ...operationToolboxes(definitions)].map((toolbox) => {
      const toolNames = registered.filter((tool) => tool.toolboxId === toolbox.id).map((tool) => tool.name);
      return { ...toolbox, toolNames, toolCount: toolNames.length };
    });
    return { tools: registered, toolboxes };
  }
  const toolResultArtifactBlobStore = createPlatformBlobStore(appRoot, storage);
  // Operator-only opt-in is captured at service composition, before any queued
  // call. Undefined/undefined keeps v1. The loader verifies Root-pinned receipt
  // bytes, exact published App/Agent tuple and the actual public engine bundle.
  const pooledIndexProducerPolicy = dependencies.drawingDocumentPooledIndexPolicy ?? createFoundryPooledIndexPolicyLoader({
    filePath: process.env.FOUNDRY_PDF_POOLED_INDEX_QUALIFICATION_FILE,
    sha256: process.env.FOUNDRY_PDF_POOLED_INDEX_QUALIFICATION_SHA256,
    pythonExecutable: process.env.FOUNDRY_DRAWING_DOCUMENT_PYTHON,
    memoryLimitMiB: process.env.FOUNDRY_DRAWING_DOCUMENT_MAX_MEMORY_MIB});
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
    if (operations.describe(toolName)) {
      return runOperationTool(operations, toolName, input, {
        surface: runOptions.operation?.surface ?? "agent",
        ...(runOptions.operation?.expected ? { expected: runOptions.operation.expected } : {}),
        signal: runOptions.signal
      });
    }
    if (toolName === PLATFORM_CORE_ECHO_TOOL.name) return createToolRun(input, options);
    if (toolName === PLATFORM_CORE_EVIDENCE_TOOL.name) return createEvidenceToolRun(input, options);
    if (toolName === PLATFORM_AGENT_QUERY_OBJECTS_TOOL.name) return createQueryObjectsToolRun(input, dependencies, runOptions);
    if (toolName === PLATFORM_AGENT_SEARCH_PLACES_TOOL.name) {
      const result=await searchAgentMapLocations(input);
      const summary=`Found ${result.results.length} place candidate(s) from ${result.provider}. No route was computed.`;
      return {tool:PLATFORM_AGENT_SEARCH_PLACES_TOOL,call:toolCall(PLATFORM_AGENT_SEARCH_PLACES_TOOL,input,summary),result};
    }
    if (toolName === PLATFORM_AGENT_CALCULATE_PRICE_TOOL.name) return createPriceCalculationToolRun(input);
    if (toolName === PLATFORM_AGENT_INSPECT_DRAWING_DOCUMENT_TOOL.name) {
      const run = () => createDrawingDocumentToolRun(input, {
        projects: dependencies.projects, blobStore: toolResultArtifactBlobStore,
        agents: dependencies.agents, auth: () => identityResolver?.(),
        pooledIndexProducerPolicy,
        blobNamespace: storage.namespace,
        getResult: (id, filters) => readToolResult(appRoot, id, storage, persistence, filters)
      }, runOptions);
      // Measurement owns one lease covering its direct index guard and geometry calculation.
      return recordValue(input).operation === "measure" ? run() : withDrawingHeavyWorker(run, runOptions.signal);
    }
    const provider = providers.get(toolName);
    if (provider) {
      return provider.run(input, {
        projects: dependencies.projects ?? (() => undefined), agents: dependencies.agents ?? (() => undefined),
        auth: () => identityResolver?.(), getResult: (id, filters) => readToolResult(appRoot, id, storage, persistence, filters),
        blobStore: () => toolResultArtifactBlobStore, blobNamespace: storage.namespace
      },runOptions);
    }
    if (toolName === PLATFORM_AGENT_PLAN_READONLY_TASK_TOOL.name) {
      const { createPlanReadonlyTaskToolRun } = await import("./platform_core_runtime_readonly_task_tool.js");
      return createPlanReadonlyTaskToolRun(input, {
        appRoot, storage, persistence,
        projects: dependencies.projects ?? (() => undefined),
        agents: dependencies.agents ?? (() => undefined),
        auth: () => identityResolver?.(),
        modelResources: dependencies.modelResources ?? (() => undefined),
        describeTool: (name) => toolByName.get(name) ?? null
      }, runOptions);
    }
    if(toolName===PLATFORM_AGENT_GEOREFERENCE_DRAWING_TOOL.name){
      const {createDrawingGeoreferenceToolRun}=await import("./platform_core_runtime_drawing_georeference_tool.js");
      return createDrawingGeoreferenceToolRun(input,{
        projects:dependencies.projects??(()=>undefined),agents:dependencies.agents??(()=>undefined),auth:()=>identityResolver?.(),
        getResult:(id,filters)=>readToolResult(appRoot,id,storage,persistence,filters)
      },runOptions);
    }
    if (toolName === PLATFORM_AGENT_CAD_TOOL.name) return withCadSourceSession(()=>createCadToolRun(input, {
      ...dependencies,
      cadVisualAnalyze: dependencies.cadVisualAnalyze ?? createCadVisualAnalyzer({appRoot,storage,persistence,modelResources:dependencies.modelResources}),
      toolResults: () => ({ getResult: (id, filters) => readToolResult(appRoot, id, storage, persistence, filters) })
    }, runOptions));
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
    operations,
    attachIdentityResolver:(resolver)=>{identityResolver=resolver;},
    listToolboxes: () => registeredToolCatalog().toolboxes,
    listByToolbox: (toolboxId) => {
      const catalog = registeredToolCatalog();
      const toolbox = catalog.toolboxes.find((item) => item.id === toolboxId);
      return toolbox
        ? { toolbox, tools: catalog.tools.filter((tool) => tool.toolboxId === toolboxId) }
        : null;
    },
    describe: (toolName) => {
      const operation = operations.describe(toolName);
      return toolByName.get(toolName) ?? (operation ? operationToolDescriptor(operation) : null);
    },
    resultSourceAuthority: toolName => providers.get(toolName)?.resultSourceAuthority,
    getResult: (resultId, filters) => readToolResult(appRoot, resultId, storage, persistence, filters),
    getResultArtifact: async (resultId, artifactIndex, filters) => {
      const record = await readToolResult(appRoot, resultId, storage, persistence, filters);
      const result = recordValue(record?.result);
      const artifact = Array.isArray(result.artifacts) ? recordValue(result.artifacts[artifactIndex]) : {};
      const payload = recordValue(artifact.payload);
      const toolName = record?.tool.name ?? "";
      if (payload.kind !== "tool_result_artifact"
        || typeof payload.blobRef !== "string"
        || typeof payload.sha256 !== "string"
        || typeof payload.sizeBytes !== "number"
        || !payload.blobRef.endsWith(payload.sha256)) return null;
      let validateContent: ((content: Buffer) => void) | undefined;
      if (toolName !== PLATFORM_AGENT_CAD_TOOL.name && toolName !== PLATFORM_AGENT_INSPECT_DRAWING_DOCUMENT_TOOL.name) {
        const admitted = providers.get(toolName)?.admitArtifact?.({artifact, artifactIndex, result,
          payload: {mediaType: payload.mediaType, sha256: payload.sha256, sizeBytes: payload.sizeBytes}});
        if (!admitted) return null;
        validateContent = admitted;
      }
      const content = await toolResultArtifactBlobStore.read(payload.blobRef);
      if (content.byteLength !== payload.sizeBytes) throw new Error("Tool result artifact size mismatch");
      validateContent?.(content);
      if (record?.tool.name === PLATFORM_AGENT_INSPECT_DRAWING_DOCUMENT_TOOL.name) {
        const page = artifact.kind === "drawing_document_page" && payload.mediaType === "image/png" && content.byteLength <= 6 * 1024 * 1024;
        const index = artifact.kind === "drawing_document_index" && payload.mediaType === "application/json" && content.byteLength <= 2 * 1024 * 1024;
        const pathProof=artifact.kind==="drawing_document_path_proof"&&payload.mediaType==="application/json"&&content.byteLength<=256*1024;
        const visual = result.ok === true && result.operation === "compare_visual"
          && artifact.kind === "drawing_document_visual_comparison"
          && ["primary", "secondary_aligned", "difference"][artifactIndex] === artifact.role
          && artifact.comparisonSha256 === recordValue(result.comparison).comparisonSha256
          && /^[a-f0-9]{64}$/u.test(String(artifact.comparisonSha256))
          && payload.mediaType === "image/png" && content.byteLength >= 33 && content.byteLength <= 6 * 1024 * 1024
          && createHash("sha256").update(content).digest("hex") === payload.sha256;
        if (!page && !index && !pathProof && !visual) return null;
      }
      return {
        content,
        mediaType: stringValue(payload.mediaType) ?? "application/octet-stream",
        sha256: payload.sha256,
        sizeBytes: payload.sizeBytes
      };
    },
    run: (toolName, input) => runRegisteredTool(toolName, input),
    runAndStore: async (toolName, input, runOptions = {}): Promise<ToolRunResponse> => withPlatformLiveOutputInvocation<ToolRunResponse>(async()=>{
      const run = await runRegisteredTool(toolName, input, runOptions);
      if (!run) {
        return { ok: false, compact: true, error: "unknown tool" };
      }
      throwIfAborted(runOptions.signal);
      const governedResult = toolName === PLATFORM_AGENT_CAD_TOOL.name
        ? applyCadResultPreviewPolicy(run.result, input)
        : run.result;
      const ok = toolRunResultOk(governedResult);
      const operationResult = recordValue(governedResult).kind === "platform_operation_result";
      const operationOutcome = operationResult ? governedResult as PlatformOperationResult : undefined;
      const failure = operationOutcome?.ok === false ? operationOutcome.failure : undefined;
      const surface = runOptions.operation?.surface ?? "agent";
      const authorizeOperationDelivery = operationOutcome ? async () => {
        const access = verifiedPlatformObjectAccess(input)!;
        const {actor: _actor, ...argumentsValue} = recordValue(run.call.input);
        await operations.authorizeResult(toolName, argumentsValue, operationOutcome, access, {delivery: true, surface, signal: runOptions.signal});
        operations.assertCurrent(operationOutcome.operation, access, surface);
        throwIfAborted(runOptions.signal);
      } : undefined;
      if (operationOutcome && operations.deliversWithoutStorage(toolName, operationOutcome, surface, runOptions.preserveResultReference)) {
        const result = operationOutcome;
        await authorizeOperationDelivery?.();
        // The owning operation controls its durable state. Deliver this invocation without a Tool Result row.
        return {ok, tool: run.tool, resultRetention: "ephemeral", result, compact: true,
          ...(failure ? { failure } : {}),
          ...(!ok ? {error: result.ok ? "Operation execution failed." : result.error.message} : {})};
      }
      const authorizeBeforeCommit = operationOutcome?.ok && run.tool.permission === "read" ? authorizeOperationDelivery : undefined;
      const written = await writeToolResult(
          appRoot,
          run.tool,
          run.call,
          operationResult ? run.call.input : input,
          governedResult,
          undefined,
          storage,
          persistence,
          toolResultScopeFromInput(input, operationResult
            ? { ...runOptions.scope, ...verifiedPlatformObjectAccess(input) }
            : runOptions.scope),
          {
            ...agentToolResultSerializationPolicy(toolName, governedResult),
            ...(authorizeBeforeCommit ? {authorizeBeforeCommit} : {}),
            ...(toolName === PLATFORM_AGENT_CAD_TOOL.name ? { artifactBlobStore: toolResultArtifactBlobStore } : {})
          }
        );
      // Commit and response delivery can observe different grants.
      await authorizeOperationDelivery?.();
      const memoryAccess = verifiedPlatformObjectAccess(input);
      await authorizeStoredMemoryToolResult(dependencies.memory?.(), toolName, governedResult, input,
        memoryAccess ? readPlatformModelAccessContext(memoryAccess) : undefined, runOptions.signal);
      const resultPreview = agentFacingToolResultPreview(toolName,
        toolName === PLATFORM_AGENT_CAD_TOOL.name ? written.record.result : governedResult);
      return {
        ok,
        tool: run.tool,
        toolCall: run.call,
        resultRef: written.ref,
        resultPreview,
        compact: true,
        ...(failure ? { failure } : {}),
        ...(!ok ? { error: toolRunResultError(governedResult) ?? run.call.resultSummary } : {})
      };
    })
  };
}
