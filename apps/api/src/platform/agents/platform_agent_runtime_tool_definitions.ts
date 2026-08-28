import type { LlmToolDefinition } from "#agent";
import type { RegisteredToolDescriptor } from "#shared";
import type { PlatformAgentToolBinding } from "#shared/agents";
import type { PlatformToolService } from "../../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_PDF_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME,
  PLATFORM_AGENT_LIST_ACTION_TYPES_TOOL_NAME,
  PLATFORM_AGENT_LIST_AGENTS_TOOL_NAME,
  PLATFORM_AGENT_LIST_ANALYSIS_TOOL_NAME,
  PLATFORM_AGENT_LIST_APPLICATIONS_TOOL_NAME,
  PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL_NAME,
  PLATFORM_AGENT_LIST_CODE_TOOL_NAME,
  PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL_NAME,
  PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL_NAME,
  PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL_NAME,
  PLATFORM_AGENT_LIST_MCP_TOOLS_TOOL_NAME,
  PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL_NAME,
  PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL_NAME,
  PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL_NAME,
  PLATFORM_AGENT_LIST_PIPELINES_TOOL_NAME,
  PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME,
  PLATFORM_AGENT_LIST_RESOURCE_MANAGEMENT_TOOL_NAME,
  PLATFORM_AGENT_LIST_RUNTIME_STATE_TOOL_NAME,
  PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME,
  PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL_NAME,
  PLATFORM_AGENT_LIST_WORKFLOW_LINEAGE_TOOL_NAME,
  PLATFORM_AGENT_LIST_WORKSHOP_TOOL_NAME,
  PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME,
  PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME
} from "./platform_agent_awareness_tool_names.js";
import type { AgentObjectSchemaContext, AgentToolCallPreview } from "./platform_agent_runtime_types.js";
import { isGovernedAgentProposalTool, recordValue } from "./platform_agent_runtime_tools.js";

function providerToolName(toolName: string, used: Set<string>): string {
  const base = toolName.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+/, "") || "tool";
  let candidate = base.slice(0, 64);
  let index = 2;
  while (used.has(candidate)) {
    const suffix = `_${index}`;
    candidate = `${base.slice(0, Math.max(1, 64 - suffix.length))}${suffix}`;
    index += 1;
  }
  used.add(candidate);
  return candidate;
}

const STAGED_ENTRY_TOOL_NAMES = new Set([
  PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME,
  PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME,
  PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME,
  PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_PDF_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME,
  PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME,
  PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL_NAME
]);

const STAGED_CATALOG_TOOL_NAMES = new Set([
  PLATFORM_AGENT_LIST_APPLICATIONS_TOOL_NAME,
  PLATFORM_AGENT_LIST_WORKSHOP_TOOL_NAME,
  PLATFORM_AGENT_LIST_ANALYSIS_TOOL_NAME,
  PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL_NAME,
  PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL_NAME,
  PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL_NAME,
  PLATFORM_AGENT_LIST_PIPELINES_TOOL_NAME,
  PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL_NAME,
  PLATFORM_AGENT_LIST_CODE_TOOL_NAME,
  PLATFORM_AGENT_LIST_AGENTS_TOOL_NAME,
  PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL_NAME,
  PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL_NAME,
  PLATFORM_AGENT_LIST_ACTION_TYPES_TOOL_NAME,
  PLATFORM_AGENT_LIST_MCP_TOOLS_TOOL_NAME,
  PLATFORM_AGENT_LIST_WORKFLOW_LINEAGE_TOOL_NAME,
  PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL_NAME,
  PLATFORM_AGENT_LIST_RUNTIME_STATE_TOOL_NAME,
  PLATFORM_AGENT_LIST_RESOURCE_MANAGEMENT_TOOL_NAME
]);

const STAGED_DETAIL_UNLOCKS: Record<string, string[]> = {
  [PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL_NAME]: [PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL_NAME],
  [PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL_NAME]: ["agent.call_function"],
  [PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL_NAME]: ["agent.query_objects"],
  [PLATFORM_AGENT_LIST_ACTION_TYPES_TOOL_NAME]: ["agent.apply_action"],
  [PLATFORM_AGENT_LIST_APPLICATIONS_TOOL_NAME]: ["agent.update_application_variable"],
  [PLATFORM_AGENT_LIST_WORKSHOP_TOOL_NAME]: ["agent.update_application_variable"],
  [PLATFORM_AGENT_LIST_AGENTS_TOOL_NAME]: ["agent.update_application_variable"]
};

function platformToolNameForDefinition(
  definition: LlmToolDefinition,
  providerNameToToolName: Map<string, string>
): string {
  return providerNameToToolName.get(definition.function.name) ?? definition.function.name;
}

function modelToolStagingEnabled(toolNames: string[]): boolean {
  return toolNames.some((toolName) => STAGED_ENTRY_TOOL_NAMES.has(toolName)) &&
    toolNames.some((toolName) => !STAGED_ENTRY_TOOL_NAMES.has(toolName));
}

export function stagedToolDefinitionsForModel(
  definitions: LlmToolDefinition[],
  providerNameToToolName: Map<string, string>,
  previousToolCalls: AgentToolCallPreview[],
  bindingByToolName: Map<string, PlatformAgentToolBinding> = new Map()
): LlmToolDefinition[] {
  const successfullyCalledToolNames = new Set(previousToolCalls
    .filter((call) => call.ok !== false)
    .map((call) => call.name));
  const availableDefinitions = definitions.filter((definition) => {
    const toolName = platformToolNameForDefinition(definition, providerNameToToolName);
    const config = recordValue(bindingByToolName.get(toolName)?.config);
    const boundFunctionIsSingleUse = toolName === "agent.call_function" && typeof config.functionId === "string" && Boolean(config.functionId.trim());
    return (config.singleUse !== true && !boundFunctionIsSingleUse) || !successfullyCalledToolNames.has(toolName);
  });
  const availableToolNames = availableDefinitions.map((definition) => platformToolNameForDefinition(definition, providerNameToToolName));
  if (!modelToolStagingEnabled(availableToolNames)) return availableDefinitions;

  const successfulToolNames = new Set(previousToolCalls
    .filter((call) => call.ok !== false)
    .map((call) => call.name));
  const allowedToolNames = new Set<string>(STAGED_ENTRY_TOOL_NAMES);
  const availableToolNameSet = new Set(availableToolNames);

  // A configured detail tool remains visible if its normal discovery tool is
  // absent from this draft. Staging may reduce the initial tool surface, but it
  // must never create a capability that the model cannot reach.
  for (const [unlockingToolName, detailToolNames] of Object.entries(STAGED_DETAIL_UNLOCKS)) {
    if (availableToolNameSet.has(unlockingToolName)) continue;
    for (const toolName of detailToolNames) {
      if (availableToolNameSet.has(toolName)) allowedToolNames.add(toolName);
    }
  }

  for (const toolName of successfulToolNames) {
    allowedToolNames.add(toolName);
  }

  if (successfulToolNames.has(PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME)) {
    for (const toolName of STAGED_CATALOG_TOOL_NAMES) {
      allowedToolNames.add(toolName);
    }
  }

  for (const [unlockingToolName, detailToolNames] of Object.entries(STAGED_DETAIL_UNLOCKS)) {
    if (!successfulToolNames.has(unlockingToolName)) continue;
    for (const toolName of detailToolNames) {
      allowedToolNames.add(toolName);
    }
  }

  return availableDefinitions.filter((definition) =>
    allowedToolNames.has(platformToolNameForDefinition(definition, providerNameToToolName))
  );
}

function configuredBindingToolParameters(
  binding: PlatformAgentToolBinding,
  schema: Record<string, unknown> | undefined
): Record<string, unknown> {
  const config = recordValue(binding.config);
  const modelInputSchema = recordValue(config.modelInputSchema);
  if (Object.keys(modelInputSchema).length) return modelInputSchema;
  if (binding.toolName === "agent.call_function" && typeof config.functionId === "string" && config.functionId.trim()) {
    return {
      type: "object",
      additionalProperties: false,
      properties: {
        variables: {
          type: "object",
          description: "Explicit values keyed by the published Logic input ids. The Function is already bound; do not search for or pass functionId.",
          additionalProperties: true
        }
      }
    };
  }
  return currentProjectScopedToolParameters(schema);
}

function modelToolCategory(toolName: string): { id: string; title: string; guidance: string } {
  if (toolName === "agent.list_project_resources" || toolName === "agent.read_resource_file") {
    return {
      id: "project_resources",
      title: "Current project files and resources",
      guidance: "Use only when the answer needs current-project resource inventory or file content."
    };
  }
  if (
    toolName === PLATFORM_AGENT_LIST_SESSION_FILES_TOOL_NAME ||
    toolName === PLATFORM_AGENT_READ_SESSION_FILE_TOOL_NAME ||
    toolName === PLATFORM_AGENT_SEARCH_SESSION_KNOWLEDGE_TOOL_NAME ||
    toolName === PLATFORM_AGENT_INSPECT_SESSION_EXCEL_TOOL_NAME ||
    toolName === PLATFORM_AGENT_INSPECT_SESSION_PDF_TOOL_NAME
  ) {
    return {
      id: "lite_session_uploads",
      title: "Agent Lite session uploads",
      guidance: "Use only these tools for Agent Lite temporary uploads. Prefer inspect tools for table/PDF field work, use search as supplemental lookup, and use raw file reads only as fallback."
    };
  }
  if (toolName === PLATFORM_AGENT_INSPECT_EXCEL_TOOL_NAME || toolName === PLATFORM_AGENT_INSPECT_PDF_TOOL_NAME) {
    return {
      id: "document_inspection",
      title: "Lightweight document inspection",
      guidance: "Use only for user-supplied table/PDF/OCR snippets. These resident checkers do not read project files or hidden attachments."
    };
  }
  if (toolName === "agent.search_platform_context" || toolName === "agent.search_long_turn_memory") {
    return {
      id: "project_context",
      title: "Current project context search",
      guidance: "Use focused current-project queries; avoid broad account searches."
    };
  }
  if (toolName === "agent.list_logic_functions" || toolName === "agent.call_function") {
    return {
      id: "logic",
      title: "AIP Logic functions",
      guidance: "List functions before calling one unless a configured function id is already known."
    };
  }
  if (toolName === "agent.query_objects" || toolName === "agent.list_object_providers") {
    return {
      id: "ontology",
      title: "Ontology data",
      guidance: "Use allowed current-project object types and schema ids."
    };
  }
  if (
    toolName === "agent.list_applications" ||
    toolName === "agent.list_workshop" ||
    toolName === "agent.list_analysis" ||
    toolName === "agent.list_sql_studio" ||
    toolName === "agent.list_model_studio"
  ) {
    return {
      id: "application_surfaces",
      title: "Application and analytical surfaces",
      guidance: "Expand only the specific surface needed for the user's question."
    };
  }
  if (
    toolName === "agent.list_data_connections" ||
    toolName === "agent.query_connection_records" ||
    toolName === "agent.list_pipelines" ||
    toolName === "agent.list_foundry_config" ||
    toolName === "agent.list_code" ||
    toolName === "agent.list_asset_graph"
  ) {
    return {
      id: "platform_assets",
      title: "Platform assets and lineage",
      guidance: "Use when the question is about current-project assets, pipelines, configuration, code, or dependencies."
    };
  }
  if (
    toolName === "agent.list_runtime_state" ||
    toolName === "agent.list_resource_management" ||
    toolName === "agent.list_model_resources" ||
    toolName === "agent.list_mcp_tools" ||
    toolName === "agent.list_action_types" ||
    toolName === "agent.list_agents"
  ) {
    return {
      id: "operations",
      title: "Operational catalogs",
      guidance: "Use only for runtime state, model/resource governance, agent catalog, MCP, or action-type questions."
    };
  }
  return {
    id: "other",
    title: "Other tools",
    guidance: "Use only when directly relevant to the user's request."
  };
}

function conciseToolCapability(
  binding: PlatformAgentToolBinding,
  descriptor: RegisteredToolDescriptor
): string {
  const source = binding.description || descriptor.description || descriptor.outputHint || binding.toolName;
  return source.replace(/\s+/g, " ").trim().slice(0, 220);
}

function governedConnectionAliasGuidance(binding: PlatformAgentToolBinding): string {
  if (binding.toolName !== "agent.query_connection_records") return "";
  const config = recordValue(binding.config);
  const connections = Array.isArray(config.connections)
    ? config.connections.map(recordValue).filter((item) => Object.keys(item).length)
    : [];
  if (!connections.length) return "";
  const aliases = connections.flatMap((connection) => {
    const id = typeof connection.id === "string" ? connection.id.trim() : "";
    if (!id) return [];
    const label = typeof connection.label === "string" ? connection.label.trim() : "";
    return [`${id}${label ? ` (${label})` : ""}`];
  });
  return aliases.length
    ? `Configured connectionId aliases: ${aliases.join(", ")}. Select the matching alias for every call; omitted connectionId uses the configured default.`
    : "";
}

function toolDefinitionDescription(
  binding: PlatformAgentToolBinding,
  descriptor: RegisteredToolDescriptor,
  _objectSchemas: AgentObjectSchemaContext[]
): string {
  const category = modelToolCategory(binding.toolName);
  return [
    `Category: ${category.title}.`,
    conciseToolCapability(binding, descriptor),
    governedConnectionAliasGuidance(binding),
    category.guidance,
    binding.toolName === "agent.search_platform_context" || binding.toolName === "agent.list_project_resources"
      ? "Default scope is current_project. Do not use account or cross_project scope unless an explicit admin workflow grants it."
      : "",
    binding.toolName === "agent.query_objects"
      ? "For requests to list, show all, compare, or enumerate objects, query the requested rows rather than a one-row sample and return every row supplied by the tool. Use a one-row limit only when the user explicitly asks for one object, one example, or a count-only answer."
      : "",
    binding.toolName === "agent.call_function" && typeof recordValue(binding.config).functionId === "string"
      ? "This Logic Function is already bound. Call it at most once, put explicit input values in variables keyed by the published Logic input ids, and answer immediately after a successful result. Never search for or pass functionId."
      : "",
    isGovernedAgentProposalTool(binding.toolName, descriptor)
      ? "This tool returns a governed proposal or host application patch only; it does not directly mutate ontology objects."
      : ""
  ].filter(Boolean).join(" ");
}

function currentProjectScopedToolParameters(
  schema: Record<string, unknown> | undefined
): Record<string, unknown> {
  const parameters = recordValue(schema);
  const properties = recordValue(parameters.properties);
  const scope = recordValue(properties.scope);
  const scopeEnum = Array.isArray(scope.enum) ? scope.enum : [];
  if (!scopeEnum.includes("current_project")) {
    return schema ?? {
      type: "object",
      properties: {
        query: { type: "string" }
      }
    };
  }
  return {
    ...parameters,
    properties: {
      ...properties,
      scope: {
        ...scope,
        enum: ["current_project"],
        description: "Current project only. Cross-project/account scope is not available in this Agent Studio run."
      }
    }
  };
}

export function toolDefinitionsForBindings(
  bindings: PlatformAgentToolBinding[],
  tools: PlatformToolService | undefined,
  objectSchemas: AgentObjectSchemaContext[] = []
): {
  definitions: LlmToolDefinition[];
  providerNameToToolName: Map<string, string>;
  bindingByToolName: Map<string, PlatformAgentToolBinding>;
  descriptorByToolName: Map<string, RegisteredToolDescriptor>;
} {
  const usedProviderNames = new Set<string>();
  const providerNameToToolName = new Map<string, string>();
  const bindingByToolName = new Map<string, PlatformAgentToolBinding>();
  const descriptorByToolName = new Map<string, RegisteredToolDescriptor>();
  const definitions = bindings.flatMap((binding): LlmToolDefinition[] => {
    const descriptor = tools?.describe(binding.toolName);
    if (!descriptor) return [];
    const name = providerToolName(binding.toolName, usedProviderNames);
    providerNameToToolName.set(name, binding.toolName);
    bindingByToolName.set(binding.toolName, binding);
    descriptorByToolName.set(binding.toolName, descriptor);
    const description = toolDefinitionDescription(binding, descriptor, objectSchemas);
    return [{
      type: "function",
      function: {
        name,
        description,
        parameters: configuredBindingToolParameters(binding, descriptor.inputSchema)
      }
    }];
  });
  return {
    definitions,
    providerNameToToolName,
    bindingByToolName,
    descriptorByToolName
  };
}
