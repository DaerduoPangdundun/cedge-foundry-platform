import type { LlmToolDefinition } from "#agent";
import type { RegisteredToolDescriptor } from "#shared";
import type { PlatformAgentToolBinding } from "#shared/agents";
import type { PlatformToolService } from "../../../core/runtime/platform_runtime_services.js";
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
} from "../awareness/platform_agent_awareness_tool_names.js";
import type { AgentObjectSchemaContext, AgentToolCallPreview } from "./platform_agent_runtime_types.js";
import { isGovernedAgentProposalTool, recordValue } from "./platform_agent_runtime_tools.js";
import {cadModelToolSchema} from "../../cad/agent-tools/platform_agent_cad_model_schema.js";
import {cadModelSurfaceDefinitions,isCadModelSurface,cadDocumentReadDefinition,cadModelSurfacesForEvidence} from "../../cad/agent-tools/platform_agent_cad_model_surfaces.js";
import {electricalBomToolDefinition,isFocusedElectricalBomRequest} from "../../cad/agent-tools/platform_agent_electrical_bom_tool_stage.js";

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

function hasSourceBomDocumentReference(call:AgentToolCallPreview):boolean {
  const result=recordValue(call.resultPreview);
  if(call.ok!==true||!call.resultRef?.resultId||!/^[a-f0-9]{64}$/u.test(call.resultRef.sha256??"")
    ||!["cad-text-source-parts-list-draft-v1","eplan-source-parts-list-draft-v1"].includes(String(result.schema)))return false;
  return Array.isArray(result.sourceDocumentReferences)&&result.sourceDocumentReferences.some(value=>{
    const reference=recordValue(value);
    const unread=reference.targetResolutionStatus==="not_resolved"
      ||reference.targetReadStatus==="not_attempted"&&reference.targetAvailability==="not_checked";
    return reference.referenceType==="bill_of_materials"&&unread
      &&reference.quantityTransferAllowed===false&&typeof reference.sourceHandle==="string"&&reference.sourceHandle.length>0
      &&Array.isArray(reference.targetDrawingNumbers)&&reference.targetDrawingNumbers.length>0
      &&reference.targetDrawingNumbers.every(target=>typeof target==="string"&&/^[A-Z]{1,4}\d{1,4}[-.]\d{1,4}[A-Z]?$/iu.test(target));
  });
}

function hasQualifiedNonBomDocumentContext(call:AgentToolCallPreview):boolean {
  const result=recordValue(call.resultPreview),context=recordValue(result.sourceDocumentContext);
  if(call.ok!==true||!call.resultRef?.resultId||!/^[a-f0-9]{64}$/u.test(call.resultRef.sha256??"")
    ||result.schema!=="cad-text-source-parts-list-draft-v1"||result.sourceTableReadComplete!==true
    ||!/^[a-f0-9]{64}$/u.test(String(result.sourceSha256??""))
    ||!(result.sourcePartsListStatus==="supported_authored_table_not_detected"||result.recognizedTableCount===0)
    ||context.physicalQuantityEstablished!==false||context.procurementBomEstablished!==false
    ||context.detailsResultPath!=="sourceDocumentEvidence")return false;
  return context.kind==="electrical_product_views"&&context.profile==="source-sm-airset-view-labels-v1"
      &&context.frameTitlesAndLabelsBoundToEquipment===false&&context.dimensionAssociationEstablished===false
      &&Array.isArray(context.viewLabels)&&context.viewLabels.length>0
      &&context.viewLabels.every(label=>typeof label==="string"&&/^(?:FRONT VIEW|SIDE VIEW|FLOOR IMPACT)$/iu.test(label))
    ||context.kind==="configuration_request_form"&&context.profile==="drawout-diagram-and-rated-voltage-fields-v1"
      &&context.configurationSelectionEstablished===false&&Array.isArray(context.formFieldTexts)
      &&[/No\.\s*of\s*diagram/iu,/Based\s*on\s*drawout\s*element/iu,/Rated\s+voltage/iu]
        .every(pattern=>(context.formFieldTexts as unknown[]).some(value=>typeof value==="string"&&pattern.test(value)));
}

function hasQualifiedSourceTerminalEvidence(call:AgentToolCallPreview):boolean{
  const result=recordValue(call.resultPreview);
  return call.ok===true&&Boolean(call.resultRef?.resultId)&&/^[a-f0-9]{64}$/u.test(call.resultRef?.sha256??"")
    &&result.operation==="boq_candidates"&&result.schema==="cad-electrical-schematic-review-v1"
    &&/^[a-f0-9]{64}$/u.test(String(result.sourceSha256??""))&&result.sourceTableReadComplete===true
    &&Array.isArray(result.blocked)&&result.blocked.some(value=>{
      const row=recordValue(value),properties=Object.entries(recordValue(row.sourceTerminalProperties));
      return row.reason==="symbol_device_identity_not_established"&&properties.length>0&&properties.every(([key,value])=>
        ["pinOrTerminal","level","pointWithDisplayedDt","allPointDesignations","allPointDescriptions"].includes(key)
        &&typeof value==="string"&&value.trim());
    });
}

export function stagedToolDefinitionsForModel(
  definitions: LlmToolDefinition[],
  providerNameToToolName: Map<string, string>,
  previousToolCalls: AgentToolCallPreview[],
  bindingByToolName: Map<string, PlatformAgentToolBinding> = new Map(),
  userInput?: string
): LlmToolDefinition[] {
  const cadSurfaces=definitions.filter(definition=>isCadModelSurface(definition.function.name));
  if(cadSurfaces.length){
    return [...cadModelSurfacesForEvidence(cadSurfaces,previousToolCalls),...stagedToolDefinitionsForModel(definitions.filter(definition=>!isCadModelSurface(definition.function.name)),providerNameToToolName,previousToolCalls,bindingByToolName)];
  }
  const successfullyCalledToolNames = new Set(previousToolCalls
    .filter((call) => call.ok !== false)
    .map((call) => call.name));
  const cadFileOnly = /\.(?:dwg|dxf)\b/iu.test(userInput ?? "") && !/\bpdf\b/iu.test(userInput ?? "");
  const cadDefinition=definitions.find(definition=>platformToolNameForDefinition(definition,providerNameToToolName)==="agent.cad");
  const cadConfig=recordValue(bindingByToolName.get("agent.cad")?.config);
  const cadNeedsRecovery=previousToolCalls.some(call=>call.name==="agent.cad" && (call.ok===false
    || recordValue(call.resultPreview).ok===false || recordValue(call.resultPreview).modelPreviewUnavailable===true
    || (recordValue(call.resultPreview).operation==="boq_candidates" && Array.isArray(recordValue(call.resultPreview).lines)
      && (recordValue(call.resultPreview).lines as unknown[]).length===0&&!hasSourceBomDocumentReference(call)&&!hasQualifiedNonBomDocumentContext(call)
      &&!hasQualifiedSourceTerminalEvidence(call))));
  const focusedCad=cadDefinition && !Object.keys(recordValue(cadConfig.modelInputSchema)).length && !cadNeedsRecovery
    && isFocusedElectricalBomRequest(userInput??"") ? electricalBomToolDefinition(cadDefinition,userInput) : undefined;
  const availableDefinitions = definitions.filter((definition) => {
    const toolName = platformToolNameForDefinition(definition, providerNameToToolName);
    // Native DWG/DXF is read by agent.cad. The PDF document contract is large
    // and unrelated here; mixed PDF tasks and unspecified file tasks retain it.
    if (cadFileOnly && !cadNeedsRecovery && toolName === "agent.inspect_drawing_document"
      && definitions.some(item => platformToolNameForDefinition(item, providerNameToToolName) === "agent.cad")) return false;
    if(focusedCad && ["agent.list_data_connections","agent.inspect_drawing_document","agent.plan_readonly_task",
      "agent.georeference_drawing","agent.ocr_drawing_page"].includes(toolName))return false;
    const config = recordValue(bindingByToolName.get(toolName)?.config);
    const boundFunctionIsSingleUse = toolName === "agent.call_function" && typeof config.functionId === "string" && Boolean(config.functionId.trim());
    return (config.singleUse !== true && !boundFunctionIsSingleUse) || !successfullyCalledToolNames.has(toolName);
  }).map(definition=>focusedCad && definition===cadDefinition ? focusedCad : definition);
  const availableToolNames = availableDefinitions.map((definition) => platformToolNameForDefinition(definition, providerNameToToolName));
  // Small, explicitly configured toolsets do not need staged discovery. Keep
  // authorization and single-use filtering above; never hide a bound capability
  // merely because the task also includes document tools.
  if (availableDefinitions.length <= 20) return availableDefinitions;
  if (!modelToolStagingEnabled(availableToolNames)) return availableDefinitions;

  const successfulToolNames = new Set(previousToolCalls
    .filter((call) => call.ok !== false)
    .map((call) => call.name));
  const allowedToolNames = new Set<string>(STAGED_ENTRY_TOOL_NAMES);
  const availableToolNameSet = new Set(availableToolNames);
  const managedToolNames = new Set([
    ...STAGED_ENTRY_TOOL_NAMES, ...STAGED_CATALOG_TOOL_NAMES,
    ...Object.values(STAGED_DETAIL_UNLOCKS).flat()
  ]);
  for (const toolName of availableToolNames) {
    // Unknown configured tools have no discovery/unlock route in this staging
    // model. Preserve reachability instead of silently dropping them forever.
    if (!managedToolNames.has(toolName)) allowedToolNames.add(toolName);
  }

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
  const scoped = currentProjectScopedToolParameters(schema);
  return binding.toolName === "agent.cad" ? cadModelToolSchema(scoped) : scoped;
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
    binding.toolName === "agent.cad"
      ? "Source-authored electrical BOM/parts list: operation=boq_candidates, candidateSource=electrical_parts_list. Do not substitute all_supported geometry/counts or reconstruct a BOM from raw text. Project upload filename: sourceScope=project_file and exact drawingQuery. Keep sourceItemReference separate from sourceQuantityText; AS REQ. is unresolved. Continue only with expectedSnapshotId=page.snapshotId."
      : "",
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
  const cadEvidenceDomain=new Set(["agent.cad","agent.inspect_drawing_document","agent.list_data_connections","agent.plan_readonly_task","agent.georeference_drawing","agent.ocr_drawing_page"]);
  const cadEvidenceOnly=bindings.some(binding=>binding.toolName==="agent.cad")&&bindings.every(binding=>!binding.required&&cadEvidenceDomain.has(binding.toolName));
  const modelBindings=cadEvidenceOnly?bindings.filter(binding=>binding.toolName==="agent.cad"||binding.toolName==="agent.inspect_drawing_document"):bindings;
  const definitions = modelBindings.flatMap((binding): LlmToolDefinition[] => {
    const descriptor = tools?.describe(binding.toolName);
    if (!descriptor) return [];
    if(cadEvidenceOnly&&binding.toolName==="agent.inspect_drawing_document"&&!Object.keys(recordValue(recordValue(binding.config).modelInputSchema)).length){
      const definition=cadDocumentReadDefinition(descriptor.inputSchema??{},usedProviderNames);
      if(definition){
        providerNameToToolName.set(definition.function.name,binding.toolName);bindingByToolName.set(binding.toolName,binding);descriptorByToolName.set(binding.toolName,descriptor);
        return [definition];
      }
    }
    if(binding.toolName==="agent.cad"&&!Object.keys(recordValue(recordValue(binding.config).modelInputSchema)).length){
      const surfaces=cadModelSurfaceDefinitions(descriptor.inputSchema??{},usedProviderNames);
      if(surfaces){
        bindingByToolName.set(binding.toolName,binding);descriptorByToolName.set(binding.toolName,descriptor);
        for(const definition of surfaces)providerNameToToolName.set(definition.function.name,binding.toolName);
        return surfaces;
      }
    }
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
