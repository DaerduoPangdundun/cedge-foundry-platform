import type {
  PlatformAgentApplicationVariable,
  PlatformAgentDraftRecord,
  PlatformAgentExecutionMode,
  PlatformAgentGovernanceSettings,
  PlatformAgentKnowledgeSourceBinding,
  PlatformAgentOutputContract,
  PlatformAgentListCursor,
  PlatformAgentRetrievalContextBinding,
  PlatformAgentPublishedFunctionSummary,
  PlatformAgentPublishSettings,
  PlatformAgentToolBinding
} from "#shared/agents";
import type {
  ActionTypeRegistryResponse,
  FileExplorerRecord,
  LogicRegistryResponse
} from "../../../shared/types";
import { localizedRuntimeValue, objectSetIdsFromVariables } from "../lib/utils";
import {
  RUNTIME_AGENT_RESOURCE_TYPE,
  type RuntimeAgentResourceBinding
} from "./resourceBinding";
import type {
  ActionTypeToolOption,
  ApplyActionToolConfig,
  CallFunctionToolConfig,
  CommandsToolConfig,
  LogicFunctionToolOption,
  QueryObjectsToolConfig,
  QueryConnectionRecordsToolConfig,
  RuntimeObjectTypeOption,
  UpdateApplicationVariableToolConfig
} from "./types";
import {
  DEFAULT_APPLY_ACTION_TOOL_CONFIG,
  DEFAULT_CALL_FUNCTION_TOOL_CONFIG,
  DEFAULT_COMMANDS_TOOL_CONFIG,
  DEFAULT_QUERY_OBJECTS_TOOL_CONFIG,
  DEFAULT_QUERY_CONNECTION_RECORDS_TOOL_CONFIG,
  DEFAULT_UPDATE_APPLICATION_VARIABLE_TOOL_CONFIG
} from "./types";

export const AGENT_AUTOSAVE_DELAY_MS = 900;
export const APPLY_ACTION_TOOL_NAME = "agent.apply_action";
export const CALL_FUNCTION_TOOL_NAME = "agent.call_function";
export const QUERY_OBJECTS_TOOL_NAME = "agent.query_objects";
export const QUERY_CONNECTION_RECORDS_TOOL_NAME = "agent.query_connection_records";
export const SEARCH_PLATFORM_CONTEXT_TOOL_NAME = "agent.search_platform_context";
export const SEARCH_LONG_TURN_MEMORY_TOOL_NAME = "agent.search_long_turn_memory";
export const UPDATE_APPLICATION_VARIABLE_TOOL_NAME = "agent.update_application_variable";
export const COMMANDS_TOOL_NAME = "agent.commands";
export const AGENT_TOOL_DISPLAY_ORDER = [
  APPLY_ACTION_TOOL_NAME,
  CALL_FUNCTION_TOOL_NAME,
  QUERY_OBJECTS_TOOL_NAME,
  SEARCH_PLATFORM_CONTEXT_TOOL_NAME,
  SEARCH_LONG_TURN_MEMORY_TOOL_NAME,
  UPDATE_APPLICATION_VARIABLE_TOOL_NAME,
  "agent.request_clarification",
  COMMANDS_TOOL_NAME,
  "agent.query_geotemporal_series"
];

export type PersistedAgentEditorState = {
  name: string;
  description: string;
  model: string;
  speechModel: string;
  temperature: number;
  executionMode?: PlatformAgentExecutionMode;
  outputContract?: PlatformAgentOutputContract | null;
  instructions: string;
  toolNames: string[];
  toolBindings: PlatformAgentToolBinding[];
  objectSetIds: string[];
  variables: PlatformAgentApplicationVariable[];
  governance: PlatformAgentGovernanceSettings;
  publishSettings: PlatformAgentPublishSettings;
};

export type AgentPublishSuccessState = {
  agentName: string;
  version: number;
  publishedAt?: string;
  publishedFunction?: PlatformAgentPublishedFunctionSummary;
  knowledgeSources?: PlatformAgentPublishSettings["knowledgeSources"];
  liteUrl?: string;
};

export function defaultQueryObjectsToolConfig(): QueryObjectsToolConfig {
  return {
    ...DEFAULT_QUERY_OBJECTS_TOOL_CONFIG,
    objectTypeIds: [...DEFAULT_QUERY_OBJECTS_TOOL_CONFIG.objectTypeIds],
    allowedObjectTypeIds: [...DEFAULT_QUERY_OBJECTS_TOOL_CONFIG.allowedObjectTypeIds]
  };
}

export function defaultQueryConnectionRecordsToolConfig(): QueryConnectionRecordsToolConfig {
  return {
    ...DEFAULT_QUERY_CONNECTION_RECORDS_TOOL_CONFIG,
    previewFields: [...DEFAULT_QUERY_CONNECTION_RECORDS_TOOL_CONFIG.previewFields],
    timestampFields: [...DEFAULT_QUERY_CONNECTION_RECORDS_TOOL_CONFIG.timestampFields]
  };
}

export function defaultCallFunctionToolConfig(): CallFunctionToolConfig {
  return { ...DEFAULT_CALL_FUNCTION_TOOL_CONFIG };
}

export function defaultApplyActionToolConfig(): ApplyActionToolConfig {
  return { ...DEFAULT_APPLY_ACTION_TOOL_CONFIG };
}

export function defaultUpdateApplicationVariableToolConfig(): UpdateApplicationVariableToolConfig {
  return { ...DEFAULT_UPDATE_APPLICATION_VARIABLE_TOOL_CONFIG };
}

export function defaultCommandsToolConfig(): CommandsToolConfig {
  return {
    activeCommandId: DEFAULT_COMMANDS_TOOL_CONFIG.activeCommandId,
    commands: [...DEFAULT_COMMANDS_TOOL_CONFIG.commands]
  };
}

export function normalizeAgentToolNames(toolNames: string[]): string[] {
  const order = new Map(AGENT_TOOL_DISPLAY_ORDER.map((toolName, index) => [toolName, index]));
  return Array.from(new Set(toolNames)).sort((left, right) => {
    const leftOrder = order.get(left) ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = order.get(right) ?? Number.MAX_SAFE_INTEGER;
    return leftOrder - rightOrder || left.localeCompare(right);
  });
}

export function normalizedQueryObjectsMaxRows(value: unknown): number {
  const numericValue = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numericValue)) return DEFAULT_QUERY_OBJECTS_TOOL_CONFIG.maxRows;
  return Math.max(1, Math.floor(numericValue));
}

export function normalizedStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)));
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function agentFunctionApiNameFromName(name: string, fallback = "agentFunction"): string {
  const words = name
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const value = words.map((word, index) => {
    const lower = word.toLowerCase();
    return index === 0 ? lower : `${lower.charAt(0).toUpperCase()}${lower.slice(1)}`;
  }).join("");
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(value) ? value : fallback;
}

export function defaultAgentPublishSettings(
  agentName: string,
  agentId: string | undefined,
  projectId: string | null | undefined,
  description: string
): PlatformAgentPublishSettings {
  const fallbackApiName = agentId
    ? `agentFunction${agentId.replace(/[^A-Za-z0-9]/g, "").slice(0, 8) || "Draft"}`
    : "agentFunction";
  return {
    function: {
      enabled: false,
      ...(projectId ? { ontologyId: projectId } : {}),
      functionName: `${agentName} Function`,
      apiName: agentFunctionApiNameFromName(agentName, fallbackApiName),
      ...(description ? { description } : {})
    }
  };
}

export function normalizeAgentPublishSettings(
  settings: PlatformAgentPublishSettings | undefined,
  fallback: PlatformAgentPublishSettings
): PlatformAgentPublishSettings {
  const source: Partial<PlatformAgentPublishSettings["function"]> = settings?.function ?? {};
  const conversationSource = settings?.conversation === undefined
    ? fallback.conversation
    : settings.conversation;
  const inputPlaceholder = textValue(conversationSource?.inputPlaceholder);
  const suggestedPrompts = normalizeAgentSuggestedPrompts(conversationSource?.suggestedPrompts);
  const knowledgeSources = normalizeAgentKnowledgeSources(settings?.knowledgeSources ?? fallback.knowledgeSources);
  const retrievalContexts = normalizeAgentRetrievalContexts(settings?.retrievalContexts ?? fallback.retrievalContexts);
  return {
    function: {
      enabled: typeof source.enabled === "boolean" ? source.enabled : fallback.function.enabled,
      ontologyId: source.ontologyId?.trim() || fallback.function.ontologyId,
      functionName: source.functionName?.trim() || fallback.function.functionName,
      apiName: source.apiName?.trim() || fallback.function.apiName,
      description: source.description?.trim() || fallback.function.description
    },
    ...(inputPlaceholder || suggestedPrompts.length
      ? {
          conversation: {
            ...(inputPlaceholder ? { inputPlaceholder } : {}),
            ...(suggestedPrompts.length ? { suggestedPrompts } : {})
          }
        }
      : {}),
    ...(knowledgeSources.length ? { knowledgeSources } : {}),
    ...(retrievalContexts.length ? { retrievalContexts } : {})
  };
}

function normalizeAgentSuggestedPrompts(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((prompt): string[] => {
    const normalized = textValue(prompt);
    if (!normalized || seen.has(normalized)) return [];
    seen.add(normalized);
    return [normalized];
  });
}

export function normalizeAgentKnowledgeSources(value: unknown): PlatformAgentKnowledgeSourceBinding[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((item): PlatformAgentKnowledgeSourceBinding[] => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    const sourceType = record.sourceType === "notepad" ? "notepad" : record.sourceType === "dataset" ? "dataset" : undefined;
    const sourceId = textValue(record.sourceId);
    const title = textValue(record.title);
    const projectId = textValue(record.projectId);
    const resourceId = textValue(record.resourceId);
    const resourceType = textValue(record.resourceType);
    const description = textValue(record.description);
    const content = textValue(record.content);
    if (!sourceType || !sourceId || !title) return [];
    const key = `${sourceType}:${sourceId}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{
      sourceType,
      sourceId,
      title,
      ...(projectId ? { projectId } : {}),
      ...(resourceId ? { resourceId } : {}),
      ...(resourceType ? { resourceType } : {}),
      ...(description ? { description } : {}),
      ...(content ? { content } : {})
    }];
  });
}

function boundedOptionalNumber(value: unknown, min: number, max: number): number | undefined {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return undefined;
  return Math.max(min, Math.min(max, Math.floor(numeric)));
}

function boundedOptionalFloat(value: unknown, min: number, max: number): number | undefined {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return undefined;
  return Math.max(min, Math.min(max, numeric));
}

export function normalizeAgentRetrievalContexts(value: unknown): PlatformAgentRetrievalContextBinding[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((item): PlatformAgentRetrievalContextBinding[] => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    if (record.sourceType === "function") {
      const contextId = textValue(record.contextId) ?? "function-context";
      const functionId = textValue(record.functionId);
      const key = `function:${contextId}`;
      if (seen.has(key)) return [];
      seen.add(key);
      const applicationVariableIds = Array.isArray(record.applicationVariableIds)
        ? Array.from(new Set(record.applicationVariableIds
          .map(textValue)
          .filter((variableId): variableId is string => Boolean(variableId))))
        : [];
      const projectId = textValue(record.projectId);
      const resourceId = textValue(record.resourceId);
      const resourceType = textValue(record.resourceType);
      const maxContextChars = boundedOptionalNumber(record.maxContextChars, 1000, 20000);
      return [{
        contextId,
        sourceType: "function",
        ...(functionId ? { functionId } : {}),
        title: textValue(record.title) ?? "Function-backed context",
        ...(applicationVariableIds.length ? { applicationVariableIds } : {}),
        ...(projectId ? { projectId } : {}),
        ...(resourceId ? { resourceId } : {}),
        ...(resourceType ? { resourceType } : {}),
        ...(maxContextChars !== undefined ? { maxContextChars } : {})
      }];
    }
    if (record.sourceType === "ontology") {
      const contextId = textValue(record.contextId) ?? "ontology-context";
      const key = `${record.sourceType}:${contextId}`;
      if (seen.has(key)) return [];
      seen.add(key);
      const title = textValue(record.title) ?? textValue(record.objectTypeId) ?? "Ontology context";
      const objectTypeId = textValue(record.objectTypeId);
      const inputVariableId = textValue(record.inputVariableId);
      const propertyIds = Array.isArray(record.propertyIds)
        ? Array.from(new Set(record.propertyIds
          .map(textValue)
          .filter((propertyId): propertyId is string => Boolean(propertyId))))
        : [];
      const projectId = textValue(record.projectId);
      const resourceId = textValue(record.resourceId);
      const resourceType = textValue(record.resourceType);
      const limit = boundedOptionalNumber(record.limit, 1, 20);
      const maxContextChars = boundedOptionalNumber(record.maxContextChars, 1000, 20000);
      return [{
        contextId,
        sourceType: "ontology",
        title,
        ontologyInputMode: record.ontologyInputMode === "variable" ? "variable" : "static",
        ontologyRetrievalMode: record.ontologyRetrievalMode === "semantic" ? "semantic" : "fixed",
        ...(objectTypeId ? { objectTypeId } : {}),
        ...(inputVariableId ? { inputVariableId } : {}),
        ...(propertyIds.length ? { propertyIds } : {}),
        ...(projectId ? { projectId } : {}),
        ...(resourceId ? { resourceId } : {}),
        ...(resourceType ? { resourceType } : {}),
        ...(limit !== undefined ? { limit } : {}),
        ...(maxContextChars !== undefined ? { maxContextChars } : {})
      }];
    }
    if (record.sourceType !== "long_turn_memory") return [];
    const contextId = textValue(record.contextId) ?? "long-turn-memory";
    const title = textValue(record.title) ?? textValue(record.datasetId) ?? "Long-turn memory";
    const mode = record.mode === "full_text" ? "full_text" : "relevant_chunks";
    const key = `${record.sourceType}:${contextId}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const projectId = textValue(record.projectId);
    const resourceId = textValue(record.resourceId);
    const resourceType = textValue(record.resourceType);
    const datasetId = textValue(record.datasetId);
    const collectionName = textValue(record.collectionName);
    const vectorNamespace = textValue(record.vectorNamespace);
    const indexId = textValue(record.indexId);
    const limit = boundedOptionalNumber(record.limit, 1, 12);
    const scoreThreshold = boundedOptionalFloat(record.scoreThreshold, 0, 1);
    const maxContextChars = boundedOptionalNumber(record.maxContextChars, 1000, 20000);
    return [{
      contextId,
      sourceType: "long_turn_memory",
      title,
      mode,
      ...(projectId ? { projectId } : {}),
      ...(resourceId ? { resourceId } : {}),
      ...(resourceType ? { resourceType } : {}),
      ...(datasetId ? { datasetId } : {}),
      ...(collectionName ? { collectionName } : {}),
      ...(vectorNamespace ? { vectorNamespace } : {}),
      ...(indexId ? { indexId } : {}),
      ...(limit !== undefined ? { limit } : {}),
      ...(scoreThreshold !== undefined ? { scoreThreshold } : {}),
      ...(maxContextChars !== undefined ? { maxContextChars } : {})
    }];
  });
}

export function queryObjectsConfigFromBindings(toolBindings?: PlatformAgentToolBinding[]): QueryObjectsToolConfig {
  const binding = toolBindings?.find((candidate) => candidate.toolName === QUERY_OBJECTS_TOOL_NAME);
  const config = binding?.config && typeof binding.config === "object"
    ? binding.config as Record<string, unknown>
    : {};
  const objectTypeIds = normalizedStringArray(config.objectTypeIds);
  const allowedObjectTypeIds = normalizedStringArray(config.allowedObjectTypeIds ?? config.allowedObjectTypes);
  return {
    description: typeof binding?.description === "string" ? binding.description : "",
    maxRows: normalizedQueryObjectsMaxRows(config.maxRows ?? config.limit),
    selectionMode: !objectTypeIds.length && allowedObjectTypeIds.length ? "dynamic" : "fixed",
    objectTypeIds,
    allowedObjectTypeIds,
    objectProjectId: typeof config.objectProjectId === "string"
      ? config.objectProjectId
      : typeof config.dataProjectId === "string"
        ? config.dataProjectId
        : "",
    objectResourceId: typeof config.objectResourceId === "string"
      ? config.objectResourceId
      : typeof config.dataResourceId === "string"
        ? config.dataResourceId
        : typeof config.datasetResourceId === "string"
          ? config.datasetResourceId
          : "",
    objectResourceType: typeof config.objectResourceType === "string"
      ? config.objectResourceType
      : typeof config.dataResourceType === "string"
        ? config.dataResourceType
        : typeof config.datasetResourceType === "string"
          ? config.datasetResourceType
          : ""
  };
}

export function queryConnectionRecordsConfigFromBindings(toolBindings?: PlatformAgentToolBinding[]): QueryConnectionRecordsToolConfig {
  const defaults = defaultQueryConnectionRecordsToolConfig();
  const binding = toolBindings?.find((candidate) => candidate.toolName === QUERY_CONNECTION_RECORDS_TOOL_NAME);
  const config = binding?.config && typeof binding.config === "object"
    ? binding.config as Record<string, unknown>
    : {};
  const previewFields = normalizedStringArray(config.previewFields);
  const timestampFields = normalizedStringArray(config.timestampFields);
  return {
    description: typeof binding?.description === "string" ? binding.description : "",
    sourceId: textValue(config.sourceId) ?? textValue(config.dataConnectionSourceId) ?? "",
    sourceName: textValue(config.sourceName) ?? "",
    targetDatasetId: textValue(config.targetDatasetId) ?? textValue(config.datasetId) ?? "",
    datasetResourceId: textValue(config.datasetResourceId) ?? textValue(config.dataResourceId) ?? "",
    datasetResourceType: textValue(config.datasetResourceType) ?? textValue(config.dataResourceType) ?? "dataset",
    maxRows: normalizedQueryObjectsMaxRows(config.maxRows ?? defaults.maxRows),
    freshnessSeconds: boundedOptionalNumber(config.freshnessSeconds, 30, 2_592_000) ?? defaults.freshnessSeconds,
    previewFields: previewFields.length ? previewFields : defaults.previewFields,
    timestampFields: timestampFields.length ? timestampFields : defaults.timestampFields
  };
}

export function callFunctionConfigFromBindings(toolBindings?: PlatformAgentToolBinding[]): CallFunctionToolConfig {
  const binding = toolBindings?.find((candidate) => candidate.toolName === CALL_FUNCTION_TOOL_NAME);
  const config = binding?.config && typeof binding.config === "object"
    ? binding.config as Record<string, unknown>
    : {};
  return {
    description: typeof binding?.description === "string" ? binding.description : "",
    functionId: typeof config.functionId === "string" ? config.functionId : "",
    functionProjectId: typeof config.functionProjectId === "string" ? config.functionProjectId : "",
    functionResourceId: typeof config.functionResourceId === "string"
      ? config.functionResourceId
      : typeof config.logicResourceId === "string"
        ? config.logicResourceId
        : "",
    functionResourceType: typeof config.functionResourceType === "string" ? config.functionResourceType : ""
  };
}

export function applyActionConfigFromBindings(toolBindings?: PlatformAgentToolBinding[]): ApplyActionToolConfig {
  const binding = toolBindings?.find((candidate) => candidate.toolName === APPLY_ACTION_TOOL_NAME);
  const config = binding?.config && typeof binding.config === "object"
    ? binding.config as Record<string, unknown>
    : {};
  return {
    description: typeof binding?.description === "string" ? binding.description : "",
    actionTypeId: typeof config.actionTypeId === "string" ? config.actionTypeId : "",
    objectTypeId: typeof config.objectTypeId === "string" ? config.objectTypeId : ""
  };
}

export function updateApplicationVariableConfigFromBindings(toolBindings?: PlatformAgentToolBinding[]): UpdateApplicationVariableToolConfig {
  const binding = toolBindings?.find((candidate) => candidate.toolName === UPDATE_APPLICATION_VARIABLE_TOOL_NAME);
  const config = binding?.config && typeof binding.config === "object"
    ? binding.config as Record<string, unknown>
    : {};
  return {
    description: typeof binding?.description === "string" ? binding.description : "",
    variableId: typeof config.variableId === "string" ? config.variableId : ""
  };
}

export function commandsConfigFromBindings(toolBindings?: PlatformAgentToolBinding[]): CommandsToolConfig {
  const binding = toolBindings?.find((candidate) => candidate.toolName === COMMANDS_TOOL_NAME);
  const config = binding?.config && typeof binding.config === "object"
    ? binding.config as Record<string, unknown>
    : {};
  const commands = Array.isArray(config.commands)
    ? config.commands.flatMap((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return [];
      const record = item as Record<string, unknown>;
      const commandId = typeof record.commandId === "string" ? record.commandId : "";
      const title = typeof record.title === "string" ? record.title : commandId;
      if (!commandId || !title) return [];
      return [{
        commandId,
        appId: typeof record.appId === "string" ? record.appId : "local",
        title,
        description: typeof record.description === "string" ? record.description : "",
        additionalDescription: typeof record.additionalDescription === "string" ? record.additionalDescription : "",
        requiresApproval: typeof record.requiresApproval === "boolean" ? record.requiresApproval : true,
        targetApp: typeof record.targetApp === "string" ? record.targetApp : "paired-app",
        parameterOverrides: Array.isArray(record.parameterOverrides)
          ? record.parameterOverrides.flatMap((override) => {
            if (!override || typeof override !== "object" || Array.isArray(override)) return [];
            const overrideRecord = override as Record<string, unknown>;
            const parameterId = typeof overrideRecord.parameterId === "string" ? overrideRecord.parameterId : "";
            const value = typeof overrideRecord.value === "string" ? overrideRecord.value : "";
            return parameterId ? [{ parameterId, value }] : [];
          })
          : []
      }];
    })
    : [];
  const activeCommandId = typeof config.activeCommandId === "string" && commands.some((command) => command.commandId === config.activeCommandId)
    ? config.activeCommandId
    : commands[0]?.commandId ?? "";
  return { activeCommandId, commands };
}

export function agentToolBindingsFromState(
  toolNames: string[],
  queryObjectsToolConfig: QueryObjectsToolConfig,
  queryConnectionRecordsToolConfig: QueryConnectionRecordsToolConfig,
  callFunctionToolConfig: CallFunctionToolConfig,
  applyActionToolConfig: ApplyActionToolConfig,
  updateApplicationVariableToolConfig: UpdateApplicationVariableToolConfig,
  commandsToolConfig: CommandsToolConfig,
  agentVariables: PlatformAgentApplicationVariable[],
  executionMode: PlatformAgentExecutionMode = "tool_loop",
  existingToolBindings: PlatformAgentToolBinding[] = []
): PlatformAgentToolBinding[] {
  const bindings: PlatformAgentToolBinding[] = Array.from(new Set(toolNames)).map((toolName): PlatformAgentToolBinding => {
    const existingBinding = existingToolBindings.find((candidate) => candidate.toolName === toolName);
    if (toolName === QUERY_CONNECTION_RECORDS_TOOL_NAME) {
      const description = queryConnectionRecordsToolConfig.description.trim();
      return {
        toolName,
        ...(description ? { description } : {}),
        config: {
          capability: "mail.read",
          connectionScope: "current_project",
          ...(queryConnectionRecordsToolConfig.sourceId ? { sourceId: queryConnectionRecordsToolConfig.sourceId } : {}),
          ...(queryConnectionRecordsToolConfig.sourceName ? { sourceName: queryConnectionRecordsToolConfig.sourceName } : {}),
          ...(queryConnectionRecordsToolConfig.targetDatasetId ? { targetDatasetId: queryConnectionRecordsToolConfig.targetDatasetId } : {}),
          ...(queryConnectionRecordsToolConfig.datasetResourceId ? { datasetResourceId: queryConnectionRecordsToolConfig.datasetResourceId } : {}),
          datasetResourceType: queryConnectionRecordsToolConfig.datasetResourceType || "dataset",
          maxRows: normalizedQueryObjectsMaxRows(queryConnectionRecordsToolConfig.maxRows),
          freshnessSeconds: queryConnectionRecordsToolConfig.freshnessSeconds,
          previewFields: normalizedStringArray(queryConnectionRecordsToolConfig.previewFields),
          timestampFields: normalizedStringArray(queryConnectionRecordsToolConfig.timestampFields)
        }
      };
    }
    if (toolName === CALL_FUNCTION_TOOL_NAME) {
      const description = callFunctionToolConfig.description.trim();
      return {
        toolName,
        ...(description ? { description } : {}),
        config: {
          ...(callFunctionToolConfig.functionId ? { functionId: callFunctionToolConfig.functionId } : {}),
          ...(callFunctionToolConfig.functionProjectId ? { functionProjectId: callFunctionToolConfig.functionProjectId } : {}),
          ...(callFunctionToolConfig.functionResourceId
            ? {
                functionResourceId: callFunctionToolConfig.functionResourceId,
                logicResourceId: callFunctionToolConfig.functionResourceId
              }
            : {}),
          ...(callFunctionToolConfig.functionResourceType ? { functionResourceType: callFunctionToolConfig.functionResourceType } : {})
        }
      };
    }
    if (toolName === APPLY_ACTION_TOOL_NAME) {
      const description = applyActionToolConfig.description.trim();
      return {
        toolName,
        ...(description ? { description } : {}),
        config: {
          ...(applyActionToolConfig.actionTypeId ? { actionTypeId: applyActionToolConfig.actionTypeId } : {}),
          ...(applyActionToolConfig.objectTypeId ? { objectTypeId: applyActionToolConfig.objectTypeId } : {})
        }
      };
    }
    if (toolName === UPDATE_APPLICATION_VARIABLE_TOOL_NAME) {
      const description = updateApplicationVariableToolConfig.description.trim();
      const variable = agentVariables.find((candidate) => candidate.variableId === updateApplicationVariableToolConfig.variableId);
      return {
        toolName,
        ...(description ? { description } : {}),
        config: {
          ...(variable ? { variableId: variable.variableId, name: variable.name } : {})
        }
      };
    }
    if (toolName === COMMANDS_TOOL_NAME) {
      return {
        toolName,
        config: {
          activeCommandId: commandsToolConfig.activeCommandId,
          commandIds: commandsToolConfig.commands.map((command) => command.commandId),
          commands: commandsToolConfig.commands
        }
      };
    }
    if (toolName !== QUERY_OBJECTS_TOOL_NAME) return existingBinding ? { ...existingBinding, toolName } : { toolName };
    const description = queryObjectsToolConfig.description.trim();
    const fixedObjectTypeIds = normalizedStringArray(queryObjectsToolConfig.objectTypeIds);
    const allowedObjectTypeIds = normalizedStringArray(queryObjectsToolConfig.allowedObjectTypeIds);
    const dynamicSelection = queryObjectsToolConfig.selectionMode === "dynamic";
    return {
      toolName,
      mode: "sql",
      ...(description ? { description } : {}),
      config: {
        ...(dynamicSelection ? { allowedObjectTypeIds } : { objectTypeIds: fixedObjectTypeIds }),
        maxRows: normalizedQueryObjectsMaxRows(queryObjectsToolConfig.maxRows),
        ...(queryObjectsToolConfig.objectProjectId ? { objectProjectId: queryObjectsToolConfig.objectProjectId } : {}),
        ...(queryObjectsToolConfig.objectResourceId
          ? {
              objectResourceId: queryObjectsToolConfig.objectResourceId,
              dataResourceId: queryObjectsToolConfig.objectResourceId,
              datasetResourceId: queryObjectsToolConfig.objectResourceId
            }
          : {}),
        ...(queryObjectsToolConfig.objectResourceType ? { objectResourceType: queryObjectsToolConfig.objectResourceType } : {})
      }
    };
  });
  return bindings.map((binding): PlatformAgentToolBinding => ({
    ...binding,
    ...(executionMode === "evidence_first"
      ? existingToolBindings.find((candidate) => candidate.toolName === binding.toolName)?.phase
        ? {
            phase: existingToolBindings.find((candidate) => candidate.toolName === binding.toolName)!.phase,
            ...(existingToolBindings.find((candidate) => candidate.toolName === binding.toolName)?.required === undefined
              ? {}
              : { required: existingToolBindings.find((candidate) => candidate.toolName === binding.toolName)!.required })
          }
        : binding.toolName === QUERY_OBJECTS_TOOL_NAME
        ? { phase: "evidence" as const, required: true }
        : { phase: "reasoning" as const }
      : {})
  }));
}

export function persistedAgentStateSnapshot(state: PersistedAgentEditorState): string {
  return JSON.stringify(state);
}

export function persistedAgentStateFromRecord(agent: PlatformAgentDraftRecord): PersistedAgentEditorState {
  const toolNames = normalizeAgentToolNames(agent.toolNames);
  return {
    name: agent.name,
    description: agent.description,
    model: agent.model,
    speechModel: agent.speechModel ?? "",
    temperature: agent.temperature,
    executionMode: agent.executionMode ?? "tool_loop",
    outputContract: agent.outputContract ?? null,
    instructions: agent.instructions,
    toolNames,
    toolBindings: agentToolBindingsFromState(
      toolNames,
      queryObjectsConfigFromBindings(agent.toolBindings),
      queryConnectionRecordsConfigFromBindings(agent.toolBindings),
      callFunctionConfigFromBindings(agent.toolBindings),
      applyActionConfigFromBindings(agent.toolBindings),
      updateApplicationVariableConfigFromBindings(agent.toolBindings),
      commandsConfigFromBindings(agent.toolBindings),
      agent.variables,
      agent.executionMode ?? "tool_loop",
      agent.toolBindings
    ),
    objectSetIds: objectSetIdsFromVariables(agent.variables),
    variables: agent.variables,
    governance: agent.governance,
    publishSettings: normalizeAgentPublishSettings(
      agent.publishSettings,
      defaultAgentPublishSettings(agent.name, agent.agentId, agent.projectId, agent.description)
    )
  };
}

export function agentProjectQuery(projectId: string, limit: number, binding?: RuntimeAgentResourceBinding | null): string {
  const params = new URLSearchParams({
    limit: String(limit),
    projectId,
    resourceType: RUNTIME_AGENT_RESOURCE_TYPE
  });
  if (binding?.resourceId) params.set("resourceId", binding.resourceId);
  return params.toString();
}

export function agentScopeQuery(projectId: string, binding: RuntimeAgentResourceBinding): string {
  const params = new URLSearchParams({
    projectId,
    resourceId: binding.resourceId,
    resourceType: RUNTIME_AGENT_RESOURCE_TYPE
  });
  return params.toString();
}

export function projectCatalogQuery(projectId: string | null): string {
  const params = new URLSearchParams();
  if (projectId) params.set("projectId", projectId);
  return params.toString();
}

export type QueryObjectsDataBinding = {
  projectId: string;
  resourceId: string;
  resourceType: string;
};

export function safeDecodeDataSourceSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function queryObjectsDataBindingFromSource(sourceId: string, currentProjectId: string | null): QueryObjectsDataBinding | null {
  const match = /^dataset:([^:]+):(.+)$/.exec(sourceId.trim());
  if (!match) return null;
  const projectId = safeDecodeDataSourceSegment(match[1]);
  const resourceId = safeDecodeDataSourceSegment(match[2]);
  if (!projectId || !resourceId) return null;
  if (currentProjectId && projectId !== currentProjectId) return null;
  return { projectId, resourceId, resourceType: "dataset" };
}

export function queryObjectsDataBindingFromObjectType(
  objectType: Pick<RuntimeObjectTypeOption, "dataSources" | "objectProjectId" | "objectResourceId" | "objectResourceType">,
  currentProjectId: string | null
): QueryObjectsDataBinding | null {
  // Ontology data-source declarations are the canonical binding. Runtime
  // application resources (for example runtime-agent) may also contribute
  // project/resource metadata to the editor, but they are not object stores.
  for (const sourceId of objectType.dataSources ?? []) {
    const binding = queryObjectsDataBindingFromSource(sourceId, currentProjectId);
    if (binding) return binding;
  }
  if (
    objectType.objectResourceType === "dataset" &&
    objectType.objectProjectId &&
    objectType.objectResourceId
  ) {
    if (currentProjectId && objectType.objectProjectId !== currentProjectId) return null;
    return {
      projectId: objectType.objectProjectId,
      resourceId: objectType.objectResourceId,
      resourceType: "dataset"
    };
  }
  return null;
}

export function agentLibraryQuery(projectId: string, limit: number, cursor?: PlatformAgentListCursor): string {
  const params = new URLSearchParams({
    limit: String(limit),
    projectId,
    resourceType: RUNTIME_AGENT_RESOURCE_TYPE
  });
  if (cursor) {
    params.set("cursorUpdatedAt", cursor.updatedAt);
    params.set("cursorAgentId", cursor.agentId);
  }
  return params.toString();
}

export function commonQueryObjectsDataBinding(
  objectTypeIds: string[],
  objectTypes: RuntimeObjectTypeOption[],
  currentProjectId: string | null
): QueryObjectsDataBinding | null {
  if (!objectTypeIds.length) return null;
  const byId = new Map(objectTypes.map((objectType) => [objectType.id, objectType]));
  let common: QueryObjectsDataBinding | null = null;
  for (const objectTypeId of objectTypeIds) {
    const objectType = byId.get(objectTypeId);
    if (!objectType) return null;
    const binding = queryObjectsDataBindingFromObjectType(objectType, currentProjectId);
    if (!binding) return null;
    if (!common) {
      common = binding;
      continue;
    }
    if (
      common.projectId !== binding.projectId ||
      common.resourceId !== binding.resourceId ||
      common.resourceType !== binding.resourceType
    ) {
      return null;
    }
  }
  return common;
}

export function agentLocationPath(project: FileExplorerRecord | null, binding: RuntimeAgentResourceBinding): string {
  if (!project) return "";
  return `/${project.portfolio || "Projects"}/${project.name}/Agents/${binding.resourceId}`;
}

export function logicFunctionToolOptions(registry: LogicRegistryResponse, locale: string): LogicFunctionToolOption[] {
  return registry.functions.map((definition) => ({
    id: definition.id,
    label: localizedRuntimeValue(definition.title, locale) ?? definition.id,
    description: localizedRuntimeValue(definition.description, locale) ?? "",
    ...(definition.functionInterface?.decorator
      ? { functionInterfaceDecorator: definition.functionInterface.decorator }
      : {}),
    status: definition.status,
    version: definition.version,
    projectId: definition.projectBinding?.projectId,
    resourceId: definition.projectBinding?.resourceId,
    resourceType: definition.projectBinding?.resourceType,
    inputCount: definition.inputs.length,
    outputCount: definition.outputs.length,
    objectTypeIds: definition.publication?.objectTypeIds ?? definition.ontologyBinding.objectTypeIds ?? []
  })).sort((left, right) => left.label.localeCompare(right.label));
}

export function logicFunctionOptionForConfig(
  options: LogicFunctionToolOption[],
  config: Pick<CallFunctionToolConfig, "functionId" | "functionResourceId">
): LogicFunctionToolOption | null {
  if (!config.functionId) return null;
  return options.find((option) =>
    option.id === config.functionId &&
    (!config.functionResourceId || option.resourceId === config.functionResourceId)
  ) ?? options.find((option) => option.id === config.functionId) ?? null;
}

export function callFunctionConfigForOption(option: LogicFunctionToolOption | null | undefined): Partial<CallFunctionToolConfig> {
  return {
    functionId: option?.id ?? "",
    functionProjectId: option?.projectId ?? "",
    functionResourceId: option?.resourceId ?? "",
    functionResourceType: option?.resourceType ?? ""
  };
}

export function actionTypeToolOptions(registry: ActionTypeRegistryResponse): ActionTypeToolOption[] {
  return registry.actionTypes.map((actionType) => ({
    id: actionType.id,
    label: actionType.title || actionType.id,
    description: actionType.description,
    riskLevel: actionType.riskLevel,
    approvalRequired: actionType.approvalRequired,
    objectTypeIds: Array.from(new Set([
      ...(actionType.objectTypes ?? []),
      actionType.ontology.primaryObjectType,
      ...actionType.ontology.affectedObjectTypes,
      ...actionType.ontology.effectObjectTypes
    ].filter(Boolean))),
    parameterCount: (actionType.parameters ?? []).length
  })).sort((left, right) => left.label.localeCompare(right.label));
}

export function uniqueNonEmptyStrings(values: Array<string | undefined | null>): string[] {
  return [...new Set(values
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value))
  )];
}

