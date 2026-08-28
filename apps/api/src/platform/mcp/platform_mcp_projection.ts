import type {
  McpToolGovernancePolicy,
  McpToolProjectBinding,
  McpToolSchemaParameter,
  McpToolSurfaceRecord,
  McpToolSurfaceResponse
} from "#shared/mcp";
import {
  mcpParameterFromActionParameter,
  mcpParameterFromLogicParameter
} from "#shared/mcp";
import type {
  ActionTypeDefinition,
  ActionTypeRegistryResponse
} from "#shared/actions";
import type {
  LogicFunctionDefinition,
  LogicRegistryResponse
} from "#shared/logic";
import { MCP_LOGIC_PUBLICATION_SURFACE } from "#shared/logic";
import type {
  LocalizedText,
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse
} from "#shared/ontology";
import type {
  PlatformActionService,
  PlatformLogicService,
  PlatformMcpService,
  PlatformMcpSurfaceOptions,
  PlatformOntologyService,
  PlatformToolService
} from "../../core/runtime/platform_runtime_services.js";
import {
  projectContextMatches,
  type PlatformProjectContextFilters
} from "../projects/project_context_filtering.js";
import {
  scopeOntologyRegistryForGlobalDefinitions,
  scopeOntologyRegistryForProject
} from "../../ontology/registry/registry_route_model.js";

export interface PlatformMcpProjectionServices {
  ontology?: PlatformOntologyService;
  actions?: PlatformActionService;
  logic?: PlatformLogicService;
  tools?: PlatformToolService;
}

export function createPlatformMcpSurfaceService(services: PlatformMcpProjectionServices): PlatformMcpService {
  return {
    toolSurface: (options = {}) => buildPlatformMcpToolSurface(services, options)
  };
}

export async function buildPlatformMcpToolSurface(
  services: PlatformMcpProjectionServices,
  options: PlatformMcpSurfaceOptions = {}
): Promise<McpToolSurfaceResponse> {
  const tools: McpToolSurfaceRecord[] = [
    ...await ontologyObjectQuerySurfaces(services.ontology, options),
    ...actionSurfaces(services.actions, options),
    ...await logicFunctionSurfaces(services.logic, options),
    ...(options.includeRuntimeTools ? runtimeToolSurfaces(services.tools) : [])
  ];
  const gaps = projectionGaps(services, options);
  return {
    ok: true,
    kind: "mcp_tool_surface",
    generatedAt: new Date().toISOString(),
    version: "mcp-tool-surface-v1",
    ...projectFields(options),
    summary: summarizeSurfaces(tools),
    tools: tools.sort((a, b) => a.name.localeCompare(b.name)),
    gaps,
    nextActions: projectionNextActions(services, options)
  };
}

async function ontologyObjectQuerySurfaces(
  ontology: PlatformOntologyService | undefined,
  options: PlatformMcpSurfaceOptions
): Promise<McpToolSurfaceRecord[]> {
  if (!ontology) return [];
  const registry = scopedOntologyRegistry(ontology.registry(), options);
  return registry.objectTypes.map((objectType) => ontologyObjectQuerySurface(objectType));
}

function scopedOntologyRegistry(
  ontology: OntologyRegistryResponse,
  options: PlatformMcpSurfaceOptions
): OntologyRegistryResponse {
  if (options.projectId) return scopeOntologyRegistryForProject(ontology, options.projectId, options);
  if (options.scope === "all") return ontology;
  return scopeOntologyRegistryForGlobalDefinitions(ontology);
}

function ontologyObjectQuerySurface(objectType: OntologyObjectTypeDefinition): McpToolSurfaceRecord {
  const binding = projectBindingFrom(objectType);
  const objectTypeLabel = localizedTextDefault(objectType.label);
  return {
    id: `mcp.ontology.object-query.${objectType.id}`,
    name: toolName("ontology.query", objectType.id),
    title: { default: `Query ${objectTypeLabel}` },
    description: objectType.description,
    kind: "ontology_object_query",
    source: {
      kind: "ontology_registry",
      id: objectType.id,
      objectTypeId: objectType.id,
      ...(binding ? { projectBinding: binding } : {})
    },
    schema: {
      inputs: [
        { id: "query", label: { default: "Query" }, type: "string", required: false },
        { id: "filters", label: { default: "Filters" }, type: "object", required: false },
        { id: "limit", label: { default: "Limit" }, type: "number", required: false }
      ],
      outputs: [
        { id: "objects", label: { default: "Objects" }, type: "object_set", required: true, objectTypeId: objectType.id }
      ],
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string" },
          filters: { type: "object" },
          limit: { type: "number", minimum: 1, maximum: 500 }
        }
      },
      outputHint: `Objects of type ${objectType.id}`
    },
    ontology: {
      objectTypeIds: [objectType.id],
      properties: objectType.properties
    },
    governance: {
      permission: "read",
      executionMode: "read_only",
      readPolicy: "current_user",
      auditLevel: "summary",
      approvalRequired: false,
      destructive: false
    },
    ...(binding ? { projectBinding: binding } : {}),
    endpoints: [{ method: "POST", path: "/api/objects/query", description: "Query ontology-backed objects." }],
    tags: uniqueStrings(["ontology", "object-query", objectType.category, objectType.id])
  };
}

function actionSurfaces(
  actions: PlatformActionService | undefined,
  options: PlatformMcpSurfaceOptions
): McpToolSurfaceRecord[] {
  if (!actions) return [];
  const registry = actions.registryForScope(actionScope(options));
  return registry.actionTypes.map((action) => actionSurface(action, registry));
}

function actionScope(options: PlatformMcpSurfaceOptions) {
  return {
    ...projectFields(options),
    ...(options.scope ? { scope: options.scope } : {})
  };
}

function actionSurface(action: ActionTypeDefinition, registry: ActionTypeRegistryResponse): McpToolSurfaceRecord {
  const binding = projectBindingFrom(action.projectBinding ?? action);
  const destructive = actionIsDestructive(action);
  const governance: McpToolGovernancePolicy = {
    permission: "write",
    executionMode: action.executionMode,
    reviewPolicy: action.approvalRequired ? "approval_required" : "proposal_required",
    auditLevel: "summary",
    approvalRequired: action.approvalRequired,
    destructive
  };
  return {
    id: `mcp.ontology.action.${action.id}`,
    name: toolName("ontology.action", action.id),
    title: action.title,
    description: action.description,
    kind: "ontology_action",
    source: {
      kind: "action_registry",
      id: action.id,
      actionTypeId: action.id,
      ...(binding ? { projectBinding: binding } : {})
    },
    schema: {
      inputs: action.parameters.map(mcpParameterFromActionParameter),
      outputs: [
        { id: "validation", label: { default: "Validation" }, type: "object", required: true },
        { id: "proposal", label: { default: "Write proposal" }, type: "action_proposal", required: false }
      ],
      outputHint: "Governed action validation or write proposal"
    },
    governance,
    ontology: {
      objectTypeIds: action.objectTypes
    },
    ...(binding ? { projectBinding: binding } : {}),
    endpoints: [{ method: "POST", path: `/api/action-types/${encodeURIComponent(action.id)}/validate`, description: "Validate a governed action request." }],
    tags: uniqueStrings([
      "ontology",
      "action",
      action.operation,
      action.riskLevel,
      action.executionMode,
      registry.version
    ])
  };
}

async function logicFunctionSurfaces(
  logic: PlatformLogicService | undefined,
  options: PlatformMcpSurfaceOptions
): Promise<McpToolSurfaceRecord[]> {
  if (!logic) return [];
  const registry = await logic.registry();
  return registry.functions
    .filter((definition) => logicFunctionVisible(definition, options))
    .filter(logicFunctionPublishedForToolSurface)
    .map((definition) => logicFunctionSurface(definition, registry));
}

function logicFunctionVisible(
  definition: LogicFunctionDefinition,
  options: PlatformProjectContextFilters & { scope?: "all" | "global" | "project" }
): boolean {
  if (options.scope === "all") return true;
  if (options.projectId) {
    if (!definition.projectBinding?.projectId) return true;
    return projectContextMatches(definition.projectBinding, options);
  }
  return !definition.projectBinding?.projectId;
}

function logicFunctionPublishedForToolSurface(definition: LogicFunctionDefinition): boolean {
  const surfaces = definition.publication?.surfaces ?? [];
  return surfaces.includes(MCP_LOGIC_PUBLICATION_SURFACE);
}

function logicFunctionSurface(
  definition: LogicFunctionDefinition,
  registry: LogicRegistryResponse
): McpToolSurfaceRecord {
  const binding = projectBindingFrom(definition.projectBinding);
  const agentFunction = isAgentFunction(definition);
  return {
    id: `mcp.${agentFunction ? "agent" : "logic"}.function.${definition.id}`,
    name: logicFunctionToolName(definition, agentFunction),
    title: definition.title,
    description: definition.description,
    kind: agentFunction ? "agent_function" : "logic_function",
    source: {
      kind: agentFunction ? "agent_studio" : "logic_registry",
      id: definition.id,
      functionId: definition.id,
      ...(binding ? { projectBinding: binding } : {})
    },
    schema: {
      inputs: definition.inputs.map(mcpParameterFromLogicParameter),
      outputs: definition.outputs.map(mcpParameterFromLogicParameter),
      outputHint: "Logic function run output"
    },
    governance: {
      permission: definition.execution.defaultMode === "read_only" ? "read" : "write",
      executionMode: definition.execution.defaultMode,
      reviewPolicy: definition.execution.reviewPolicy,
      readPolicy: definition.ontologyBinding.readPolicy,
      auditLevel: definition.execution.auditLevel,
      approvalRequired: definition.execution.reviewPolicy === "approval_required",
      destructive: definition.execution.defaultMode === "auto_execute"
    },
    ontology: {
      objectTypeIds: definition.ontologyBinding.objectTypeIds
    },
    publicationSurfaces: definition.publication?.surfaces,
    ...(binding ? { projectBinding: binding } : {}),
    endpoints: [{ method: "POST", path: "/api/logic/runs", description: "Run the published function." }],
    tags: uniqueStrings(["logic", registry.version, ...definition.tags, ...(agentFunction ? ["agent-studio"] : [])]),
    updatedAt: definition.updatedAt
  };
}

function runtimeToolSurfaces(tools: PlatformToolService | undefined): McpToolSurfaceRecord[] {
  if (!tools) return [];
  return tools.listToolboxes().flatMap((toolbox) =>
    (tools.listByToolbox(toolbox.id)?.tools ?? []).map((tool) => ({
      id: `mcp.runtime-tool.${tool.name}`,
      name: tool.name,
      title: tool.name,
      description: tool.description,
      kind: "runtime_tool" as const,
      source: {
        kind: "runtime_toolbox" as const,
        id: tool.name,
        toolboxId: tool.toolboxId
      },
      schema: {
        inputs: [],
        outputs: [],
        inputSchema: tool.inputSchema,
        outputHint: tool.outputHint
      },
      governance: {
        permission: tool.permission,
        executionMode: tool.permission === "read" ? "read_only" : "proposal",
        auditLevel: "summary",
        approvalRequired: tool.permission === "write",
        destructive: tool.permission === "write"
      },
      endpoints: [{ method: "POST" as const, path: "/api/tools/run", description: "Run an internal runtime tool." }],
      tags: uniqueStrings(["runtime-tool", toolbox.id, tool.category])
    }))
  );
}

function summarizeSurfaces(tools: McpToolSurfaceRecord[]): McpToolSurfaceResponse["summary"] {
  return {
    total: tools.length,
    ontologyObjectQueries: countKind(tools, "ontology_object_query"),
    ontologyActions: countKind(tools, "ontology_action"),
    logicFunctions: countKind(tools, "logic_function"),
    agentFunctions: countKind(tools, "agent_function"),
    runtimeTools: countKind(tools, "runtime_tool"),
    readOnly: tools.filter((tool) => tool.governance.permission === "read").length,
    writeCapable: tools.filter((tool) => tool.governance.permission === "write").length
  };
}

function projectionGaps(
  services: PlatformMcpProjectionServices,
  options: PlatformMcpSurfaceOptions
): string[] {
  return [
    ...(!services.ontology ? ["Ontology registry is unavailable; object query MCP surfaces are skipped."] : []),
    ...(!services.actions ? ["Action registry is unavailable; governed action MCP surfaces are skipped."] : []),
    ...(!services.logic ? ["Logic registry is unavailable; Logic and Agent Function MCP surfaces are skipped."] : []),
    ...(options.includeRuntimeTools && !services.tools ? ["Runtime tool registry is unavailable; runtime tool surfaces are skipped."] : [])
  ];
}

function projectionNextActions(
  services: PlatformMcpProjectionServices,
  options: PlatformMcpSurfaceOptions
): string[] {
  return [
    "Use this catalog as the single discovery source for MCP/Agent-tool UI instead of reading runtime toolboxes directly.",
    ...(options.includeRuntimeTools
      ? ["Runtime tools are included only for diagnostics; keep user-facing MCP tooling on ontology/action/function surfaces."]
      : ["Pass includeRuntimeTools=true only when debugging internal runtime tool availability."]),
    ...(!services.tools ? ["Attach runtime tools only behind an explicit internal-tools flag."] : [])
  ];
}

function countKind(tools: McpToolSurfaceRecord[], kind: McpToolSurfaceRecord["kind"]): number {
  return tools.filter((tool) => tool.kind === kind).length;
}

function projectFields(options: PlatformProjectContextFilters): PlatformProjectContextFilters {
  return {
    ...(options.projectId ? { projectId: options.projectId } : {}),
    ...(options.resourceId ? { resourceId: options.resourceId } : {}),
    ...(options.resourceType ? { resourceType: options.resourceType } : {})
  };
}

function projectBindingFrom(
  value?: {
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    resourceName?: string;
    source?: string;
  }
): McpToolProjectBinding | undefined {
  if (!value?.projectId) return undefined;
  return {
    projectId: value.projectId,
    ...(value.resourceId ? { resourceId: value.resourceId } : {}),
    ...(value.resourceType ? { resourceType: value.resourceType } : {}),
    ...(value.resourceName ? { resourceName: value.resourceName } : {}),
    ...(value.source ? { source: value.source } : {})
  };
}

function actionIsDestructive(action: ActionTypeDefinition): boolean {
  const operation = String(action.operation).toLowerCase();
  return operation.includes("delete") ||
    operation.includes("remove") ||
    action.effects.some((effect) => effect.kind === "delete");
}

function isAgentFunction(definition: LogicFunctionDefinition): boolean {
  return definition.tags.includes("agent-published-function") ||
    definition.projectBinding?.resourceType === "runtime-agent";
}

function logicFunctionToolName(definition: LogicFunctionDefinition, agentFunction: boolean): string {
  const prefix = agentFunction ? "agent.function" : "logic.function";
  const apiName = apiNameFromTags(definition.tags);
  if (agentFunction && apiName) return toolName(prefix, apiName);
  const titleName = toolName(prefix, localizedTextDefault(definition.title));
  if (!titleName.endsWith(".function") && !titleName.endsWith(".tool")) return titleName;
  return toolName(prefix, apiName || definition.id);
}

function apiNameFromTags(tags: string[]): string | undefined {
  const tag = tags.find((value) => value.startsWith("api:"));
  return tag?.slice("api:".length).trim() || undefined;
}

function localizedTextDefault(text: LocalizedText): string {
  return typeof text === "string" ? text : text.default;
}

function toolName(prefix: string, value: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_{2,}/g, "_");
  return `${prefix}.${normalized || "tool"}`;
}

function uniqueStrings(values: Array<string | undefined>): string[] {
  return Array.from(new Set(values.map((value) => value?.trim()).filter((value): value is string => Boolean(value))));
}
