import type { RegisteredToolDescriptor } from "#shared";
import { withPlatformObjectSearchDefaultOperator } from "#shared/objects";
import {cadReferenceTargetArguments} from "../../cad/agent-tools/platform_agent_cad_reference_arguments.js";
import {cadCompleteSourceArguments} from "../../cad/agent-tools/platform_agent_cad_complete_source_arguments.js";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentRunRequest,
  PlatformAgentToolBinding,
  PlatformAgentTraceEvent
} from "#shared/agents";
import type { PlatformToolService } from "../../../core/runtime/platform_runtime_services.js";
import type {
  AgentPostQueryCommandResult,
  AgentToolCallPreview,
  PlatformAgentRuntimeHooks,
  PlatformAgentRuntimeProgressEvent
} from "./platform_agent_runtime_types.js";
import { numberValue } from "./platform_agent_runtime_limits.js";
import {
  bindVerifiedAgentObjectAccess,
  verifiedAgentObjectAccess
} from "../access/platform_agent_object_access.js";
import {
  authorizedConversationEvidenceReuse,
  checkpointHash,
  shouldReuseConversationEvidence
} from "../context/platform_agent_conversation_evidence_reuse.js";
import { nowIso, traceEvent } from "./platform_agent_runtime_trace.js";
import { recordArray, recordValue, stringArray, stringValue } from "./platform_agent_runtime_values.js";
import { applyIdentifierQuery, identifierQueryInput } from "../support/platform_agent_identifier_query.js";

export { checkpointHash, shouldReuseConversationEvidence } from "../context/platform_agent_conversation_evidence_reuse.js";
export { nowIso, traceEvent } from "./platform_agent_runtime_trace.js";
export { recordArray, recordValue, stringArray, stringValue } from "./platform_agent_runtime_values.js";

const GOVERNED_AGENT_PROPOSAL_TOOLS = new Set([
  "agent.apply_action",
  "agent.update_application_variable"
]);
export const AGENT_QUERY_OBJECTS_TOOL = "agent.query_objects";
export const PLATFORM_AGENT_QUERY_OBJECTS_TOOL_NAME = "agent.query_objects";
const PLATFORM_AGENT_COMMANDS_TOOL_NAME = "agent.commands";
const PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME = "agent.inspect_excel";
const PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME = "agent.search_long_turn_memory";
const CURRENT_PROJECT_SCOPED_AGENT_TOOLS = new Set([
  "agent.search_platform_context",
  "agent.search_long_turn_memory",
  "agent.list_project_resources",
  "agent.list_applications",
  "agent.list_workshop",
  "agent.list_analysis",
  "agent.list_sql_studio",
  "agent.list_model_studio",
  "agent.list_data_connections",
  "agent.query_connection_records",
  "agent.list_pipelines",
  "agent.list_foundry_config",
  "agent.list_code",
  "agent.list_agents",
  "agent.list_asset_graph",
  "agent.list_model_resources",
  "agent.list_action_types",
  "agent.list_mcp_tools",
  "agent.list_workflow_lineage",
  "agent.list_object_providers",
  "agent.list_runtime_state",
  "agent.list_resource_management"
]);
const VISUALIZE_WITH_VEGA_COMMAND_ID = "visualize_with_vega";
const CHART_INTENT_PATTERN = /vega|visuali[sz]e|chart|plot|graph|bar|line|可视化|图表|绘图|画图/i;

export function agentRequestToolArguments(
  request: Pick<PlatformAgentRunRequest, "actor" | "credentialActor" | "organizationId" | "spaceId">
): Record<string, unknown> {
  const actor = stringValue(request.actor);
  const credentialActor = recordValue(request.credentialActor);
  const organizationId = stringValue(request.organizationId) ?? stringValue(credentialActor.organizationId);
  const spaceId = stringValue(request.spaceId) ?? stringValue(credentialActor.spaceId);
  return bindVerifiedAgentObjectAccess({
    ...(actor ? { actor } : {}),
    ...(organizationId ? { organizationId } : {}),
    ...(spaceId ? { spaceId } : {}),
    ...(Object.keys(credentialActor).length ? { credentialActor: request.credentialActor } : {})
  }, verifiedAgentObjectAccess(request));
}

export async function runtimeCheckpoint(hooks?: PlatformAgentRuntimeHooks): Promise<void> {
  if (hooks?.kernel) {
    await hooks.kernel.checkpoint();
    return;
  }
  if (hooks?.signal?.aborted) {
    const reason = hooks.signal.reason;
    throw reason instanceof Error ? reason : new Error("agent runtime aborted");
  }
  await hooks?.checkpoint?.();
}

export async function runtimeProgress(
  hooks: PlatformAgentRuntimeHooks | undefined,
  event: PlatformAgentRuntimeProgressEvent
): Promise<void> {
  if (hooks?.kernel) {
    await hooks.kernel.progress(event);
    return;
  }
  await hooks?.progress?.(event);
}

function runtimeSignalAbortedForWallClockBudget(hooks: PlatformAgentRuntimeHooks | undefined): boolean {
  const reason = hooks?.signal?.reason;
  return reason instanceof Error && reason.name === "AgentRuntimeBudgetExceededError";
}

export function runtimeShouldRethrow(hooks: PlatformAgentRuntimeHooks | undefined, error: unknown): boolean {
  if (runtimeSignalAbortedForWallClockBudget(hooks)) return false;
  const governanceBudgetError = error instanceof Error && (
    error.name === "AgentRuntimeProviderBudgetExceededError" ||
    error.name === "AgentRuntimeProviderRateLimitExceededError" ||
    error.name === "AgentRuntimeTokenBudgetExceededError" ||
    error.name === "AgentRuntimeCostBudgetExceededError"
  );
  if (governanceBudgetError && hooks?.governanceBudgetFailureMode === "result") return false;
  return hooks?.isCancellationError?.(error) === true ||
    hooks?.signal?.aborted === true ||
    governanceBudgetError;
}

export function isGovernedAgentProposalTool(
  toolName: string,
  descriptor: RegisteredToolDescriptor | null | undefined
): boolean {
  return descriptor?.permission === "write" && GOVERNED_AGENT_PROPOSAL_TOOLS.has(toolName);
}

export function agentToolExecutionTitle(toolName: string, descriptor: RegisteredToolDescriptor): string {
  return isGovernedAgentProposalTool(toolName, descriptor)
    ? `Preparing governed proposal with ${toolName}`
    : `Executing ${toolName}`;
}

export function agentToolBindings(draft: PlatformAgentDraftRecord): PlatformAgentToolBinding[] {
  const seen = new Set<string>();
  const bindings: PlatformAgentToolBinding[] = [];
  for (const binding of draft.toolBindings ?? []) {
    if (!binding.toolName || seen.has(binding.toolName)) continue;
    seen.add(binding.toolName);
    bindings.push(binding);
  }
  for (const toolName of draft.toolNames) {
    if (!toolName || seen.has(toolName)) continue;
    seen.add(toolName);
    bindings.push({ toolName });
  }
  return bindings;
}

export function bindingAllowedObjectTypeIds(binding?: PlatformAgentToolBinding): string[] {
  const config = recordValue(binding?.config);
  return Array.from(new Set([
    ...stringArray(config.allowedObjectTypeIds),
    ...stringArray(config.allowedObjectTypes)
  ].filter((value): value is string => Boolean(value))));
}

function routedEvidenceObjectTypeIds(
  config: Record<string, unknown>,
  input: string,
  configuredObjectTypeIds: string[]
): string[] | undefined {
  if (!Array.isArray(config.evidenceRoutes) || !configuredObjectTypeIds.length) return undefined;
  const normalizedInput = input.toLocaleLowerCase();
  const configured = new Set(configuredObjectTypeIds);
  for (const value of config.evidenceRoutes) {
    const route = recordValue(value);
    const matchAny = stringArray(route.matchAny).map((keyword) => keyword.toLocaleLowerCase());
    if (!matchAny.length || !matchAny.some((keyword) => normalizedInput.includes(keyword))) continue;
    const selected = stringArray(route.objectTypeIds).filter((objectTypeId) => configured.has(objectTypeId));
    if (selected.length) return Array.from(new Set(selected));
  }
  return undefined;
}

export function agentToolRunInput(
  draft: PlatformAgentDraftRecord,
  input: string,
  variables: Record<string, unknown> | undefined,
  source: "agent_studio_preview" | "agent_studio_run" = "agent_studio_preview",
  binding?: PlatformAgentToolBinding,
  toolArguments: Record<string, unknown> = {},
  previousToolCalls: AgentToolCallPreview[] = []
): Record<string, unknown> {
  const config = recordValue(binding?.config);
  if(binding?.toolName==="agent.cad")toolArguments=cadReferenceTargetArguments(toolArguments,previousToolCalls,input,config);
  if(binding?.toolName==="agent.cad")toolArguments=cadCompleteSourceArguments(toolArguments,previousToolCalls,input,config);
  const argumentObjectTypeIds = Array.from(new Set([
    stringValue(toolArguments.objectTypeId),
    ...stringArray(toolArguments.objectTypeIds)
  ].filter((value): value is string => Boolean(value))));
  const boundObjectTypeIds = stringArray(config.objectTypeIds);
  const configuredObjectTypeIds = routedEvidenceObjectTypeIds(config, input, boundObjectTypeIds) ?? boundObjectTypeIds;
  const objectTypeIds = configuredObjectTypeIds.length ? configuredObjectTypeIds : argumentObjectTypeIds;
  const allowedObjectTypeIds = bindingAllowedObjectTypeIds(binding);
  const configuredMaxRows = numberValue(config.maxRows);
  const configuredLimit = configuredMaxRows ?? numberValue(config.limit);
  const requestedLimit = numberValue(toolArguments.limit) ?? numberValue(toolArguments.maxRows);
  const limit = configuredMaxRows!==undefined&&requestedLimit!==undefined?Math.min(configuredMaxRows,requestedLimit):configuredLimit??requestedLimit;
  const isStructuredObjectQuery = binding?.toolName === AGENT_QUERY_OBJECTS_TOOL;
  const query = stringValue(toolArguments.query) ?? stringValue(toolArguments.message) ?? input;
  const configuredFunctionId = stringValue(config.functionId);
  const configuredFunctionResourceId = stringValue(config.functionResourceId) ?? stringValue(config.logicResourceId);
  const configuredFunctionResourceType = stringValue(config.functionResourceType);
  const configuredObjectProjectId = stringValue(config.objectProjectId) ?? stringValue(config.dataProjectId);
  const configuredObjectResourceId = stringValue(config.objectResourceId) ??
    stringValue(config.dataResourceId) ??
    stringValue(config.datasetResourceId);
  const configuredObjectResourceType = stringValue(config.objectResourceType) ??
    stringValue(config.dataResourceType) ??
    stringValue(config.datasetResourceType);
  const configuredMemoryDatasetId = stringValue(config.memoryDatasetId) ?? stringValue(config.datasetId);
  const configuredMemoryIndexId = stringValue(config.memoryIndexId) ?? stringValue(config.indexId);
  const configuredMemoryOrganizationId = stringValue(config.memoryOrganizationId) ?? stringValue(config.organizationId);
  const configuredMemorySpaceId = stringValue(config.memorySpaceId) ?? stringValue(config.spaceId);
  const configuredActionTypeId = stringValue(config.actionTypeId);
  const configuredObjectTypeId = stringValue(config.objectTypeId);
  const configuredVariableId = stringValue(config.variableId);
  const configuredVariableName = stringValue(config.name);
  const argumentVariableId = stringValue(toolArguments.variableId);
  const argumentVariableName = stringValue(toolArguments.name);
  const variableId = configuredVariableId ?? argumentVariableId;
  const variableName = configuredVariableName ?? argumentVariableName;
  const requestedObjectTypeId = stringValue(toolArguments.objectTypeId);
  const primaryObjectTypeId = configuredObjectTypeId
    ?? (requestedObjectTypeId && (!configuredObjectTypeIds.length || configuredObjectTypeIds.includes(requestedObjectTypeId))
      ? requestedObjectTypeId
      : objectTypeIds.length === 1
        ? objectTypeIds[0]
        : undefined);
  const allowArgumentResourceScope = binding?.toolName === "agent.read_resource_file";
  const scopedProjectId = allowArgumentResourceScope
    ? stringValue(toolArguments.projectId) ?? draft.projectId
    : draft.projectId;
  const scopedResourceId = allowArgumentResourceScope
    ? stringValue(toolArguments.resourceId) ?? draft.resourceId
    : draft.resourceId;
  const scopedResourceType = allowArgumentResourceScope
    ? stringValue(toolArguments.resourceType) ??
      (stringValue(toolArguments.resourceId) && stringValue(toolArguments.resourceId) !== draft.resourceId
        ? undefined
        : draft.resourceType)
    : draft.resourceType;
  const forceCurrentProjectScope = CURRENT_PROJECT_SCOPED_AGENT_TOOLS.has(binding?.toolName ?? "");
  const searchText = stringValue(toolArguments.searchText);
  const searchOperator = primaryObjectTypeId
    ? recordValue(config.searchDefaultOperators)[primaryObjectTypeId]
    : undefined;
  return applyIdentifierQuery({
    source,
    ...toolArguments,
    ...(isStructuredObjectQuery && searchText && (searchOperator === "and" || searchOperator === "or")
      ? { searchText: withPlatformObjectSearchDefaultOperator(searchText, searchOperator) }
      : {}),
    agentId: draft.agentId,
    agentName: draft.name,
    projectId: scopedProjectId,
    resourceId: scopedResourceId,
    resourceType: scopedResourceType,
    projectBinding: draft.projectBinding,
    ...(forceCurrentProjectScope ? {
      scope: "current_project",
      projectIds: [scopedProjectId]
    } : {}),
    ...(!isStructuredObjectQuery ? { query, message: query } : {}),
    ...(binding ? { toolBinding: binding } : {}),
    ...(Object.keys(config).length ? { toolConfig: config } : {}),
    ...(binding?.mode ? { mode: binding.mode } : {}),
    ...(configuredFunctionId ? { functionId: configuredFunctionId } : {}),
    ...(configuredFunctionResourceId
      ? {
          functionResourceId: configuredFunctionResourceId,
          logicResourceId: configuredFunctionResourceId
        }
      : {}),
    ...(configuredFunctionResourceType ? { functionResourceType: configuredFunctionResourceType } : {}),
    ...(configuredActionTypeId ? { actionTypeId: configuredActionTypeId } : {}),
    ...(variableId ? { variableId } : {}),
    ...(variableName ? { name: variableName } : {}),
    ...(objectTypeIds.length ? { objectTypeIds } : {}),
    ...(primaryObjectTypeId ? { objectTypeId: primaryObjectTypeId } : {}),
    ...(allowedObjectTypeIds.length ? { allowedObjectTypeIds } : {}),
    ...(configuredObjectProjectId ? { objectProjectId: configuredObjectProjectId } : {}),
    ...(configuredObjectResourceId
      ? {
          objectResourceId: configuredObjectResourceId,
          dataResourceId: configuredObjectResourceId,
          datasetResourceId: configuredObjectResourceId
        }
      : {}),
    ...(configuredObjectResourceType ? { objectResourceType: configuredObjectResourceType } : {}),
    ...(configuredMemoryDatasetId ? { datasetId: configuredMemoryDatasetId, memoryDatasetId: configuredMemoryDatasetId } : {}),
    ...(configuredMemoryIndexId ? { indexId: configuredMemoryIndexId, memoryIndexId: configuredMemoryIndexId } : {}),
    ...(configuredMemoryOrganizationId ? { organizationId: configuredMemoryOrganizationId, memoryOrganizationId: configuredMemoryOrganizationId } : {}),
    ...(configuredMemorySpaceId ? { spaceId: configuredMemorySpaceId, memorySpaceId: configuredMemorySpaceId } : {}),
    ...(limit ? { limit } : {}),
    variables: {
      ...recordValue(toolArguments.variables),
      ...recordValue(variables)
    },
    ...(previousToolCalls.length ? {
      previousToolCalls: previousToolCalls.map((call) => ({
        name: call.name,
        permission: call.permission,
        ok: call.ok ?? true,
        resultSummary: call.resultSummary,
        resultPreview: call.resultPreview,
        resultRef: call.resultRef,
        error: call.error
      }))
    } : {}),
    applicationVariables: draft.variables.map((variable) => ({
      variableId: variable.variableId,
      kind: variable.kind,
      name: variable.name,
      llmVisible: variable.llmVisible ?? false,
      accessMode: variable.accessMode === "READ_WRITE" ? "READ_WRITE" : "READ_ONLY",
      ...(variable.objectTypeId ? { objectTypeId: variable.objectTypeId } : {}),
      ...(variable.savedObjectSetId ? { savedObjectSetId: variable.savedObjectSetId } : {}),
      ...(variable.defaultValue !== undefined ? { defaultValue: variable.defaultValue } : {})
    }))
  }, input, isStructuredObjectQuery ? config.identifierFilter : undefined);
}

export async function runBoundAgentTools(
  draft: PlatformAgentDraftRecord,
  input: string,
  variables: Record<string, unknown> | undefined,
  tools: PlatformToolService | undefined,
  source: "agent_studio_preview" | "agent_studio_run" = "agent_studio_preview",
  options: { signal?: AbortSignal } = {}
): Promise<AgentToolCallPreview[]> {
  const bindings = agentToolBindings(draft);
  if (!bindings.length) return [];
  if (!tools) {
    return bindings.map((binding) => ({
      name: binding.toolName,
      permission: "read",
      ok: false,
      resultSummary: "Tool service is unavailable for this runtime.",
      error: "tool service unavailable"
    }));
  }

  const calls: AgentToolCallPreview[] = [];
  for (const binding of bindings) {
    if (options.signal?.aborted) {
      const reason = options.signal.reason;
      throw reason instanceof Error ? reason : new Error("agent tool run aborted");
    }
    const name = binding.toolName;
    const descriptor = tools.describe(name);
    if (!descriptor) {
      calls.push({
        name,
        permission: "read",
        ok: false,
        resultSummary: "Tool is not registered in the active runtime.",
        error: "unknown tool"
      });
      continue;
    }
    if (descriptor.permission === "write" && !isGovernedAgentProposalTool(name, descriptor)) {
      calls.push({
        name,
        permission: descriptor.permission,
        ok: false,
        resultSummary: source === "agent_studio_run"
          ? "Write-capable tool was blocked by Agent Studio runtime."
          : "Write-capable tool was blocked by Agent Studio preview.",
        error: draft.governance.approvalRequiredForWrites
          ? "write tool requires approval"
          : "write tools are not executed in preview"
      });
      continue;
    }
    try {
      const toolInput = agentToolRunInput(draft, input, variables, source, binding, {}, calls);
      const result = await tools.runAndStore(name, toolInput, {
        scope: agentToolResultScope(draft),
        signal: options.signal
      });
      if (options.signal?.aborted) {
        const reason = options.signal.reason;
        throw reason instanceof Error ? reason : new Error("agent tool run aborted");
      }
      calls.push({
        name,
        permission: descriptor.permission,
        ok: result.ok,
        resultSummary: result.toolCall?.resultSummary ?? result.error ?? "Tool run completed.",
        ...(result.resultRef ? { resultRef: result.resultRef } : {}),
        ...(result.resultPreview !== undefined ? { resultPreview: result.resultPreview } : {}),
        ...(result.error ? { error: result.error } : {})
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      calls.push({
        name,
        permission: descriptor.permission,
        ok: false,
        resultSummary: error instanceof Error ? error.message : String(error),
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
  return calls;
}

function configuredCommandRecords(binding: PlatformAgentToolBinding): Record<string, unknown>[] {
  return recordArray(recordValue(binding.config).commands);
}

function commandRecordId(command: Record<string, unknown>): string | undefined {
  return stringValue(command.commandId)
    ?? stringValue(command.id)
    ?? stringValue(command.name)
    ?? stringValue(command.command);
}

export function toolCallHasVegaArtifact(call: AgentToolCallPreview): boolean {
  const artifact = recordValue(recordValue(call.resultPreview).artifact);
  return artifact.kind === "vega_chart";
}

export function toolCallRanVegaCommand(call: AgentToolCallPreview): boolean {
  return call.name === PLATFORM_AGENT_COMMANDS_TOOL_NAME
    && stringValue(recordValue(call.resultPreview).commandId) === VISUALIZE_WITH_VEGA_COMMAND_ID;
}

function numericCellValue(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/[$,%\s,]/g, "");
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

export function queryToolPreviewRows(preview: Record<string, unknown>): Record<string, unknown>[] {
  const rows = recordArray(preview.rows);
  if (rows.length) return rows;
  const records = recordArray(preview.records).map((record) => {
    const properties = recordValue(record.properties);
    return Object.keys(properties).length ? properties : record;
  });
  if (records.length) return records;
  for (const sheet of recordArray(preview.sheets)) {
    const sheetRows = recordArray(sheet.rows);
    if (sheetRows.length) return sheetRows;
    const windowRows = recordArray(recordValue(sheet.rowWindow).rows);
    if (windowRows.length) return windowRows;
  }
  return [];
}

export function queryToolPreviewColumns(preview: Record<string, unknown>, rows: Record<string, unknown>[]): string[] {
  const seen = new Set<string>();
  const columns: string[] = [];
  for (const column of stringArray(preview.columns)) {
    if (seen.has(column)) continue;
    seen.add(column);
    columns.push(column);
  }
  for (const row of rows) {
    for (const column of Object.keys(row)) {
      if (seen.has(column)) continue;
      seen.add(column);
      columns.push(column);
    }
  }
  return columns;
}

function hasPresentValue(rows: Record<string, unknown>[], column: string): boolean {
  return rows.some((row) => {
    const value = row[column];
    return value !== null && value !== undefined && String(value).trim() !== "";
  });
}

function queryToolCallIsChartable(call: AgentToolCallPreview): boolean {
  if (![PLATFORM_AGENT_QUERY_OBJECTS_TOOL_NAME, PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME].includes(call.name) || call.ok === false) return false;
  const preview = recordValue(call.resultPreview);
  const rows = queryToolPreviewRows(preview);
  if (!rows.length) return false;
  const columns = queryToolPreviewColumns(preview, rows);
  if (!columns.length) return false;
  const numericColumns = columns.filter((column) => rows.some((row) => numericCellValue(row[column]) !== null));
  if (!numericColumns.length) return false;
  const dimensionColumns = columns.filter((column) =>
    !numericColumns.includes(column) && hasPresentValue(rows, column)
  );
  if (rows.length === 1) {
    return dimensionColumns.length > 0 || numericColumns.length > 1;
  }
  return true;
}

function shouldRunConfiguredVegaCommand(
  input: string,
  binding: PlatformAgentToolBinding,
  previousToolCalls: AgentToolCallPreview[]
): boolean {
  if (!previousToolCalls.some(queryToolCallIsChartable)) return false;
  if (previousToolCalls.some(toolCallRanVegaCommand)) return false;
  if (previousToolCalls.some(toolCallHasVegaArtifact)) return false;
  const config = recordValue(binding.config);
  const commands = configuredCommandRecords(binding);
  const activeVega = stringValue(config.activeCommandId) === VISUALIZE_WITH_VEGA_COMMAND_ID;
  const hasVegaCommand = activeVega
    || commands.some((command) => commandRecordId(command) === VISUALIZE_WITH_VEGA_COMMAND_ID);
  if (!hasVegaCommand) return false;
  const onlyVega = commands.length === 1;
  const explicitChartIntent = CHART_INTENT_PATTERN.test(input);
  return activeVega || onlyVega || explicitChartIntent;
}

export async function runConfiguredPostQueryCommandTools(
  draft: PlatformAgentDraftRecord,
  input: string,
  variables: Record<string, unknown> | undefined,
  tools: PlatformToolService | undefined,
  bindings: PlatformAgentToolBinding[],
  previousToolCalls: AgentToolCallPreview[],
  trace: PlatformAgentTraceEvent[] = [],
  hooks?: PlatformAgentRuntimeHooks
): Promise<AgentToolCallPreview[]> {
  const binding = bindings.find((candidate) => candidate.toolName === PLATFORM_AGENT_COMMANDS_TOOL_NAME);
  if (!binding || !shouldRunConfiguredVegaCommand(input, binding, previousToolCalls)) return [];
  await runtimeCheckpoint(hooks);
  await runtimeProgress(hooks, {
    phase: "post_query_command",
    status: "running",
    toolName: PLATFORM_AGENT_COMMANDS_TOOL_NAME,
    message: "Running configured post-query command."
  });
  const descriptor = tools?.describe(PLATFORM_AGENT_COMMANDS_TOOL_NAME);
  if (!tools || !descriptor) {
    await runtimeProgress(hooks, {
      phase: "post_query_command",
      status: "failed",
      toolName: PLATFORM_AGENT_COMMANDS_TOOL_NAME,
      message: "Configured post-query command tool is unavailable.",
      error: "command tool unavailable"
    });
    return [{
      name: PLATFORM_AGENT_COMMANDS_TOOL_NAME,
      permission: "read",
      ok: false,
      resultSummary: "Command tool is not registered in the active runtime.",
      error: "command tool unavailable"
    }];
  }
  if (descriptor.permission === "write" && !isGovernedAgentProposalTool(PLATFORM_AGENT_COMMANDS_TOOL_NAME, descriptor)) {
    await runtimeProgress(hooks, {
      phase: "post_query_command",
      status: "skipped",
      toolName: PLATFORM_AGENT_COMMANDS_TOOL_NAME,
      message: "Configured post-query command was blocked.",
      error: "write command tool blocked"
    });
    return [{
      name: PLATFORM_AGENT_COMMANDS_TOOL_NAME,
      permission: descriptor.permission,
      ok: false,
      resultSummary: "Write-capable command tool was blocked by Agent Studio runtime.",
      error: "write command tool blocked"
    }];
  }
  const toolArguments = {
    commandId: VISUALIZE_WITH_VEGA_COMMAND_ID,
    command: "Visualize with Vega"
  };
  const toolInput = agentToolRunInput(
    draft,
    input,
    variables,
    "agent_studio_run",
    binding,
    toolArguments,
    previousToolCalls
  );
  const startedAt = Date.now();
  trace.push(traceEvent("tool_execution", "Executing configured Vega command", {
    status: "pending",
    toolName: PLATFORM_AGENT_COMMANDS_TOOL_NAME,
    input: toolInput
  }));
  try {
    await runtimeCheckpoint(hooks);
    const result = await tools.runAndStore(PLATFORM_AGENT_COMMANDS_TOOL_NAME, toolInput, {
      scope: agentToolResultScope(draft),
      signal: hooks?.signal
    });
    const preview: AgentToolCallPreview = {
      name: PLATFORM_AGENT_COMMANDS_TOOL_NAME,
      permission: descriptor.permission,
      ok: result.ok,
      resultSummary: result.toolCall?.resultSummary ?? result.error ?? "Command run completed.",
      ...(result.resultRef ? { resultRef: result.resultRef } : {}),
      ...(result.resultPreview !== undefined ? { resultPreview: result.resultPreview } : {}),
      ...(result.error ? { error: result.error } : {})
    };
    trace.push(traceEvent("tool_result", preview.resultSummary, {
      status: preview.ok === false ? "failed" : "completed",
      toolName: PLATFORM_AGENT_COMMANDS_TOOL_NAME,
      input: toolInput,
      output: preview.resultPreview,
      resultRef: preview.resultRef,
      durationMs: Date.now() - startedAt,
      error: preview.error
    }));
    await runtimeProgress(hooks, {
      phase: "post_query_command",
      status: preview.ok === false ? "failed" : "completed",
      toolName: PLATFORM_AGENT_COMMANDS_TOOL_NAME,
      message: preview.resultSummary,
      ...(preview.error ? { error: preview.error } : {})
    });
    return [preview];
  } catch (error) {
    if (runtimeShouldRethrow(hooks, error)) throw error;
    const message = error instanceof Error ? error.message : String(error);
    trace.push(traceEvent("tool_result", "Configured Vega command failed", {
      status: "failed",
      toolName: PLATFORM_AGENT_COMMANDS_TOOL_NAME,
      input: toolInput,
      durationMs: Date.now() - startedAt,
      error: message
    }));
    await runtimeProgress(hooks, {
      phase: "post_query_command",
      status: "failed",
      toolName: PLATFORM_AGENT_COMMANDS_TOOL_NAME,
      message,
      error: message
    });
    return [{
      name: PLATFORM_AGENT_COMMANDS_TOOL_NAME,
      permission: descriptor.permission,
      ok: false,
      resultSummary: message,
      error: message
    }];
  }
}

export async function runAgentPostQueryCommands(input: {
  draft: PlatformAgentDraftRecord;
  userInput: string;
  variables: Record<string, unknown> | undefined;
  tools: PlatformToolService | undefined;
  bindings: PlatformAgentToolBinding[];
  toolCalls: AgentToolCallPreview[];
  trace: PlatformAgentTraceEvent[];
  hooks?: PlatformAgentRuntimeHooks;
}): Promise<AgentPostQueryCommandResult> {
  const postQueryToolCalls = await runConfiguredPostQueryCommandTools(
    input.draft,
    input.userInput,
    input.variables,
    input.tools,
    input.bindings,
    input.toolCalls,
    input.trace,
    input.hooks
  );
  input.toolCalls.push(...postQueryToolCalls);
  return {
    toolCalls: postQueryToolCalls
  };
}

export async function runConfiguredLongTurnMemoryTools(
  draft: PlatformAgentDraftRecord,
  input: string,
  variables: Record<string, unknown> | undefined,
  tools: PlatformToolService | undefined,
  bindings: PlatformAgentToolBinding[],
  previousToolCalls: AgentToolCallPreview[] = [],
  trace: PlatformAgentTraceEvent[] = [],
  hooks?: PlatformAgentRuntimeHooks
): Promise<AgentToolCallPreview[]> {
  const pendingBindings = bindings.filter((binding) =>
    binding.toolName === PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME &&
    !previousToolCalls.some((call) => call.name === PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME && call.ok !== false)
  );
  if (!pendingBindings.length) return [];
  if (hooks?.resumeLongTurnMemoryToolCalls?.length) {
    await runtimeProgress(hooks, {
      phase: "long_turn_memory",
      status: "skipped",
      toolName: PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME,
      message: `Reused ${hooks.resumeLongTurnMemoryToolCalls.length} long-turn memory checkpoint result(s).`
    });
    trace.push(traceEvent("tool_result", "Reused long-turn memory checkpoint results", {
      status: "skipped",
      toolName: PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME,
      output: hooks.resumeLongTurnMemoryToolCalls.map((call) => ({
        resultSummary: call.resultSummary,
        resultRef: call.resultRef,
        ok: call.ok ?? true
      }))
    }));
    return hooks.resumeLongTurnMemoryToolCalls;
  }
  const descriptor = tools?.describe(PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME);
  if (!tools || !descriptor) {
    return pendingBindings.map(() => ({
      name: PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME,
      permission: "read",
      ok: false,
      resultSummary: "Long-turn memory search tool is not registered in the active runtime.",
      error: "long-turn memory tool unavailable"
    }));
  }
  const calls: AgentToolCallPreview[] = [];
  for (const binding of pendingBindings) {
    await runtimeCheckpoint(hooks);
    await runtimeProgress(hooks, {
      phase: "long_turn_memory",
      status: "running",
      toolName: PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME,
      message: "Retrieving configured long-turn memory context."
    });
    const toolInput = agentToolRunInput(
      draft,
      input,
      variables,
      "agent_studio_run",
      binding,
      { query: input },
      previousToolCalls.concat(calls)
    );
    const startedAt = Date.now();
    trace.push(traceEvent("tool_execution", "Retrieving configured long-turn memory context", {
      status: "pending",
      toolName: PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME,
      input: toolInput
    }));
    try {
      await runtimeCheckpoint(hooks);
      const result = await tools.runAndStore(PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME, toolInput, {
        scope: agentToolResultScope(draft),
        signal: hooks?.signal
      });
      const preview: AgentToolCallPreview = {
        name: PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME,
        permission: descriptor.permission,
        ok: result.ok,
        resultSummary: result.toolCall?.resultSummary ?? result.error ?? "Long-turn memory search completed.",
        ...(result.resultRef ? { resultRef: result.resultRef } : {}),
        ...(result.resultPreview !== undefined ? { resultPreview: result.resultPreview } : {}),
        ...(result.error ? { error: result.error } : {})
      };
      trace.push(traceEvent("tool_result", preview.resultSummary, {
        status: preview.ok === false ? "failed" : "completed",
        toolName: PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME,
        input: toolInput,
        output: preview.resultPreview,
        resultRef: preview.resultRef,
        durationMs: Date.now() - startedAt,
        error: preview.error
      }));
      await runtimeProgress(hooks, {
        phase: "long_turn_memory",
        status: preview.ok === false ? "failed" : "completed",
        toolName: PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME,
        message: preview.resultSummary,
        ...(preview.error ? { error: preview.error } : {})
      });
      calls.push(preview);
    } catch (error) {
      if (runtimeShouldRethrow(hooks, error)) throw error;
      const message = error instanceof Error ? error.message : String(error);
      trace.push(traceEvent("tool_result", "Configured long-turn memory search failed", {
        status: "failed",
        toolName: PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME,
        input: toolInput,
        durationMs: Date.now() - startedAt,
        error: message
      }));
      await runtimeProgress(hooks, {
        phase: "long_turn_memory",
        status: "failed",
        toolName: PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME,
        message,
        error: message
      });
      calls.push({
        name: PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME,
        permission: descriptor.permission,
        ok: false,
        resultSummary: message,
        error: message
      });
    }
  }
  if (calls.length) {
    await hooks?.longTurnMemoryToolCalls?.(calls);
  }
  return calls;
}

export async function runConfiguredEvidenceTools(
  draft: PlatformAgentDraftRecord,
  input: string,
  variables: Record<string, unknown> | undefined,
  tools: PlatformToolService | undefined,
  bindings: PlatformAgentToolBinding[],
  previousToolCalls: AgentToolCallPreview[] = [],
  trace: PlatformAgentTraceEvent[] = [],
  hooks?: PlatformAgentRuntimeHooks,
  request?: Pick<PlatformAgentRunRequest, "actor" | "credentialActor" | "organizationId" | "spaceId" | "conversationId" | "conversationHistory">
): Promise<AgentToolCallPreview[]> {
  if (draft.executionMode !== "evidence_first") return [];
  const evidenceBindings = bindings.filter((binding) => binding.phase === "evidence");
  const calls: AgentToolCallPreview[] = [];
  const conversationEvidenceCheckpoints = hooks?.conversationEvidenceCheckpoints ?? [];
  const reuseConversationEvidence = shouldReuseConversationEvidence(input, conversationEvidenceCheckpoints);
  let reusedCount = 0;

  await runtimeProgress(hooks, {
    phase: "evidence",
    status: "running",
    message: reuseConversationEvidence
      ? `Resolving ${evidenceBindings.length} deterministic evidence read(s), including authorized conversation evidence.`
      : `Executing ${evidenceBindings.length} deterministic evidence read(s).`
  });

  for (const binding of evidenceBindings) {
    await runtimeCheckpoint(hooks);
    const descriptor = tools?.describe(binding.toolName);
    const config = recordValue(binding.config);
    const configuredInput = {
      ...recordValue(config.evidenceInput),
      ...recordValue(config.input),
      ...(request ? agentRequestToolArguments(request) : {})
    };
    const toolInput = agentToolRunInput(
      draft,
      identifierQueryInput(input, config.identifierFilter, request),
      variables,
      "agent_studio_run",
      binding,
      configuredInput,
      previousToolCalls.concat(calls)
    );
    // Identifier-bound reads must revalidate the selected case. General
    // conversation checkpoints are matched by binding, not by query filters,
    // and may contain another payment (or an earlier empty clarification).
    const conversationReuse = reuseConversationEvidence && config.identifierFilter === undefined
      ? authorizedConversationEvidenceReuse(binding, toolInput, conversationEvidenceCheckpoints)
      : { calls: [], trace: [] };
    if (conversationReuse.calls.length) {
      calls.push(...conversationReuse.calls);
      trace.push(...conversationReuse.trace);
      reusedCount += conversationReuse.calls.length;
      continue;
    }
    const startedAt = Date.now();
    trace.push(traceEvent("tool_execution", `Reading evidence with ${binding.toolName}`, {
      status: "pending",
      toolName: binding.toolName,
      input: toolInput,
      metadata: { phase: "evidence", required: binding.required !== false }
    }));

    if (!tools || !descriptor) {
      const preview: AgentToolCallPreview = {
        name: binding.toolName,
        permission: "read",
        ok: false,
        resultSummary: "Evidence tool is not registered in the active runtime.",
        error: "evidence tool unavailable"
      };
      calls.push(preview);
      trace.push(traceEvent("tool_result", preview.resultSummary, {
        status: "failed",
        toolName: binding.toolName,
        input: toolInput,
        error: preview.error,
        metadata: { phase: "evidence", required: binding.required !== false }
      }));
      continue;
    }

    if (descriptor.permission !== "read") {
      const preview: AgentToolCallPreview = {
        name: binding.toolName,
        permission: descriptor.permission,
        ok: false,
        resultSummary: "Evidence stage blocked a write-capable tool.",
        error: "evidence tools must be read-only"
      };
      calls.push(preview);
      trace.push(traceEvent("tool_result", preview.resultSummary, {
        status: "failed",
        toolName: binding.toolName,
        input: toolInput,
        error: preview.error,
        metadata: { phase: "evidence", required: binding.required !== false }
      }));
      continue;
    }

    try {
      const result = await tools.runAndStore(binding.toolName, toolInput, {
        scope: agentToolResultScope(draft, request),
        signal: hooks?.signal
      });
      const preview: AgentToolCallPreview = {
        name: binding.toolName,
        permission: descriptor.permission,
        ok: result.ok,
        resultSummary: result.toolCall?.resultSummary ?? result.error ?? "Evidence read completed.",
        ...(result.resultRef ? { resultRef: result.resultRef } : {}),
        ...(result.resultPreview !== undefined ? { resultPreview: result.resultPreview } : {}),
        ...(result.error ? { error: result.error } : {})
      };
      calls.push(preview);
      trace.push(traceEvent("tool_result", preview.resultSummary, {
        status: preview.ok === false ? "failed" : "completed",
        toolName: binding.toolName,
        input: toolInput,
        output: preview.resultPreview,
        resultRef: preview.resultRef,
        durationMs: Date.now() - startedAt,
        error: preview.error,
        metadata: { phase: "evidence", required: binding.required !== false }
      }));
    } catch (error) {
      if (runtimeShouldRethrow(hooks, error)) throw error;
      const message = error instanceof Error ? error.message : String(error);
      calls.push({
        name: binding.toolName,
        permission: descriptor.permission,
        ok: false,
        resultSummary: "Evidence read failed.",
        error: message
      });
      trace.push(traceEvent("tool_result", "Evidence read failed", {
        status: "failed",
        toolName: binding.toolName,
        input: toolInput,
        durationMs: Date.now() - startedAt,
        error: message,
        metadata: { phase: "evidence", required: binding.required !== false }
      }));
    }
  }

  const failedRequired = calls.filter((call, index) =>
    evidenceBindings[index]?.required !== false && call.ok === false
  ).length;
  const evidencePackId = checkpointHash(calls.map((call) => ({
    name: call.name,
    ok: call.ok ?? true,
    resultRef: call.resultRef,
    resultSummary: call.resultSummary
  })));
  trace.push(traceEvent("evidence_pack", failedRequired ? "Evidence pack rejected" : "Evidence pack sealed", {
    status: failedRequired ? "failed" : "completed",
    output: calls.map((call) => ({
      toolName: call.name,
      ok: call.ok ?? true,
      resultSummary: call.resultSummary,
      resultRef: call.resultRef
    })),
    metadata: {
      evidencePackId,
      bindingCount: evidenceBindings.length,
      failedRequired,
      reusedCount,
      executionMode: "evidence_first"
    }
  }));
  await runtimeProgress(hooks, {
    phase: "evidence",
    status: failedRequired ? "failed" : "completed",
    message: failedRequired
      ? `Evidence stage rejected ${failedRequired} required read(s).`
      : `Evidence pack ${evidencePackId.slice(0, 12)} sealed with ${calls.length} read(s).`,
    metadata: { evidencePackId, bindingCount: evidenceBindings.length, failedRequired, reusedCount }
  });
  return calls;
}

export function agentToolResultScope(
  draft: PlatformAgentDraftRecord,
  request?: Pick<PlatformAgentRunRequest, "actor" | "credentialActor" | "organizationId" | "spaceId">
): {
  projectId: string;
  resourceId: string;
  resourceType: string;
  organizationId?: string;
  spaceId?: string;
} {
  const requestScope = request ? agentRequestToolArguments(request) : {};
  const organizationId = stringValue(requestScope.organizationId);
  const spaceId = stringValue(requestScope.spaceId);
  return {
    projectId: draft.projectId,
    resourceId: draft.resourceId,
    resourceType: draft.resourceType,
    ...(organizationId ? { organizationId } : {}),
    ...(spaceId ? { spaceId } : {})
  };
}
