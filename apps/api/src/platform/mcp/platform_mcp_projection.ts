import type {
  McpToolGovernancePolicy,
  McpToolProjectBinding,
  McpToolSchemaParameter,
  McpToolSurfaceRecord,
  McpToolSurfaceResponse
} from "#shared/mcp";
import { isReadOnlyPlatformOperation, isSupportedPlatformMcpComputeOperation, platformOperationPermission } from "#shared/platform-operations";
import type {PlatformOperationDefinition,PlatformOperationIdentity} from "#shared/platform-operations";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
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
import { uniqueMcpToolNames } from "./platform_mcp_tool_names.js";
import { logicFunctionResourceScope } from "../logic/access/platform_logic_project_binding_model.js";
import { isCoreMcpOperation } from "./platform_mcp_catalog_priority.js";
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
  PlatformObjectService,
  PlatformToolService
} from "../../core/runtime/platform_runtime_services.js";
import {
  projectContextMatches,
  type PlatformProjectContextFilters
} from "../projects/access/project_context_filtering.js";
import {
  scopeOntologyRegistryForGlobalDefinitions,
  scopeOntologyRegistryForProject
} from "../../ontology/registry/registry_route_model.js";
import type {PlatformProjectService} from "../projects/platform_project_contract.js";
import {resolveOntologyReadMetadata} from "../../ontology/sources/ontology_read_metadata.js";
import {OntologySourceAuthorityError} from "../../ontology/sources/ontology_source_errors.js";

export interface PlatformMcpProjectionServices {
  ontology?: PlatformOntologyService;
  actions?: PlatformActionService;
  logic?: PlatformLogicService;
  tools?: PlatformToolService;
  objects?: PlatformObjectService;
  projects?: PlatformProjectService;
}

export function createPlatformMcpSurfaceService(services: PlatformMcpProjectionServices): PlatformMcpService {
  return {
    toolSurface: (options = {}) => buildPlatformMcpToolSurface(services, options),
    toolSurfaceForCall: (name, options = {}) => buildPlatformMcpCallToolSurface(services, name, options)
  };
}

/** Canonical platform.* operations cannot overlap generated Ontology/Logic/Agent names.
 * Runtime tools can use native names, so their explicit mode retains the complete projection. */
export async function buildPlatformMcpCallToolSurface(
  services: PlatformMcpProjectionServices,
  name: string,
  options: PlatformMcpSurfaceOptions = {}
): Promise<McpToolSurfaceResponse> {
  const native = !options.includeRuntimeTools && name.length <= 128 && /^platform\.[a-z0-9_.-]+$/u.test(name);
  const full = native ? surfaceResponse(services, options, uniqueMcpToolNames(operationSurfaces(services.tools, options)))
    : await buildPlatformMcpToolSurface(services, options);
  const tools = full.tools.filter(tool => tool.name === name || tool.aliases?.includes(name));
  return {...full, tools, summary: summarizeMcpToolSurfaces(tools)};
}

export async function buildPlatformMcpToolSurface(
  services: PlatformMcpProjectionServices,
  options: PlatformMcpSurfaceOptions = {}
): Promise<McpToolSurfaceResponse> {
  const tools = uniqueMcpToolNames([
    ...await ontologyObjectQuerySurfaces(services, options),
    ...actionSurfaces(services.actions, options),
    ...(options.coreToolsOnly ? [] : await logicFunctionSurfaces(services.logic, options)),
    ...operationSurfaces(services.tools, options),
    ...(options.includeRuntimeTools && !options.coreToolsOnly ? runtimeToolSurfaces(services.tools) : [])
  ]);
  return surfaceResponse(services, options, tools);
}

function surfaceResponse(services: PlatformMcpProjectionServices, options: PlatformMcpSurfaceOptions, tools: McpToolSurfaceRecord[]): McpToolSurfaceResponse {
  const gaps = projectionGaps(services, options);
  return {
    ok: true,
    kind: "mcp_tool_surface",
    generatedAt: new Date().toISOString(),
    version: "mcp-tool-surface-v2",
    ...projectFields(options),
    summary: summarizeMcpToolSurfaces(tools),
    tools: tools.sort((a, b) => a.name.localeCompare(b.name)),
    gaps,
    nextActions: projectionNextActions(services, options)
  };
}

async function ontologyObjectQuerySurfaces(
  services: PlatformMcpProjectionServices,
  options: PlatformMcpSurfaceOptions
): Promise<McpToolSurfaceRecord[]> {
  const ontology = services.ontology;
  if (!ontology) return [];
  // Dynamic ontology queries depend on an exact project/source authority.
  // Account discovery keeps workspace and native scope-selecting operations;
  // selecting a project exposes only that project's verified query sources.
  if (services.objects && !options.projectId) return [];
  const scope = {
    ...projectFields(options), ...(options.scope ? { scope: options.scope } : !options.projectId ? {scope: "global" as const} : {}),
    ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options.spaceId ? { spaceId: options.spaceId } : {})
  };
  const registry = scopedOntologyRegistry(ontology.readRegistry ? await ontology.readRegistry(scope) : ontology.registry(scope), options);
  if (!services.objects) return registry.objectTypes.map(ontologyObjectQuerySurface);
  // Authoring schemas are not evidence of a currently usable data source.
  // Keep the original reader and the native source-authority checks; metadata
  // discovery neither acquires records nor substitutes a privileged identity.
  const access = options.objectAccess;
  if (!access?.principal?.id) return [];
  if (!services.projects) throw new OntologySourceAuthorityError("ontology_projects_unavailable", "Object source resource authority is unavailable.", 503);
  const principal = access.principal;
  const metadata = await resolveOntologyReadMetadata(services.objects,
    {...ontology, registry: () => registry, readRegistry: async () => registry}, access, {
      projects: services.projects, includeLinks: false,
      projectAccess: {actor: principal.id, organizationId: access.organizationId, spaceId: access.spaceId,
        actorGroups: principal.groups, actorPermissions: principal.permissions, actorMarkingIds: principal.markingIds}
    });
  return [...metadata.types.values()].map(ontologyObjectQuerySurface);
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
  const binding = projectBindingFrom(objectType.projectBinding ?? objectType);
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
          limit: { type: "integer", minimum: 1, maximum: 100 }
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
  const registry = actions.registryForScope(actionScope(options), options.objectAccess);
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
  const principal = options.objectAccess?.principal;
  const registry = await logic.registry({
    ...projectFields(options),
    ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options.spaceId ? { spaceId: options.spaceId } : {}),
    ...(principal ? {
      actor: principal.id,
      actorGroups: principal.groups,
      actorPermissions: principal.permissions,
      actorMarkingIds: principal.markingIds
    } : {})
  });
  return registry.functions
    .filter((definition) => logicFunctionVisible(definition, options))
    .filter(logicFunctionPublishedForToolSurface)
    .map((definition) => logicFunctionSurface(definition, registry));
}

function logicFunctionVisible(
  definition: LogicFunctionDefinition,
  options: PlatformProjectContextFilters & { scope?: "all" | "global" | "project" }
): boolean {
  const resourceScope = logicFunctionResourceScope(definition);
  if (!resourceScope) return false;
  if (resourceScope === "project" && (!definition.projectBinding?.projectId || !definition.projectBinding.resourceId)) return false;
  if (options.projectId) {
    if (resourceScope === "system" || resourceScope === "tenant") return true;
    return Boolean(definition.projectBinding && projectContextMatches(definition.projectBinding, options));
  }
  if (options.scope === "all") return true;
  return resourceScope === "system" || resourceScope === "tenant";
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
      resourceScope: logicFunctionResourceScope(definition),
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
  const operations = new Set(tools.operations?.snapshot().definitions.map((definition) => definition.apiName));
  return tools.listToolboxes().flatMap((toolbox) =>
    (tools.listByToolbox(toolbox.id)?.tools ?? []).filter((tool) => !operations.has(tool.name)).map((tool) => ({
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
      endpoints: [{ method: "POST" as const, path: "/api/tools/run", description: "Run a governed runtime tool." }],
      tags: uniqueStrings(["runtime-tool", toolbox.id, tool.category])
    }))
  );
}

function operationSurfaces(tools: PlatformToolService | undefined, options: PlatformMcpSurfaceOptions): McpToolSurfaceRecord[] {
  if (!options.objectAccess || (options.projectId && options.objectAccess.projectId !== options.projectId)
    || (options.organizationId && options.objectAccess.organizationId !== options.organizationId)
    || (options.spaceId && options.objectAccess.spaceId !== options.spaceId)) return [];
  const entries = tools?.operations?.list(options.objectAccess, "mcp") ?? [];
  return (options.coreToolsOnly ? entries.filter(entry => isCoreMcpOperation(entry.definition.apiName)) : entries)
    .map(entry => platformMcpOperationSurface(entry, options.objectAccess!));
}

/** Same wire contract for ordinary discovery and a trusted native Task recovery catalog. */
export function platformMcpOperationSurface({definition,identity}: {definition:PlatformOperationDefinition;identity:PlatformOperationIdentity},
  access:PlatformObjectSetAccessRequest):McpToolSurfaceRecord {
  return {
    id: `mcp.operation.${definition.operationId}`, name: definition.apiName, title: definition.title, description: definition.description,
    kind: "platform_operation", source: {
      kind: "operation_registry", id: definition.apiName,
      operationIdentity: { operationId: identity.operationId, apiName: identity.apiName, version: identity.version,
        owner: { kind: identity.owner.kind, id: identity.owner.id, ...(identity.owner.version ? { version: identity.owner.version } : {}) },
        contractDigest: identity.contractDigest },
      ...(definition.sdk ? { operationSdkTarget: definition.sdk.target } : {}),
      ...(definition.resultRetention ? {operationResultRetention: definition.resultRetention} : {}),
      ...(definition.externalInteraction !== undefined ? {operationExternalInteraction: definition.externalInteraction} : {}),
      ...(isSupportedPlatformMcpComputeOperation(definition) ? {operationBoundedCompute: true} : {}),
      operationVersion: identity.version, registryGeneration: identity.generation,
      operationExecution: definition.execution, ...(definition.job ? { operationJobAction: definition.job.action } : {}),
      ...(definition.governance ? { operationGovernanceAction: definition.governance.action } : {}),
      ...(definition.nativeCommand ? { operationNativeCommandAction: definition.nativeCommand.action } : {})
    },
    ...(definition.scope === "project" ? { projectBinding: {
      projectId: access.projectId!,
      ...(access.resourceId ? { resourceId: access.resourceId } : {}),
      ...(access.resourceType ? { resourceType: access.resourceType } : {})
    } } : {}),
    schema: { inputs: [], outputs: [], inputSchema: definition.inputSchema, outputSchema: definition.outputSchema },
    governance: { permission: platformOperationPermission(definition), ...(isReadOnlyPlatformOperation(definition) ? { executionMode: "read_only" as const } : {}),
      readPolicy: "current_user", auditLevel: "summary", approvalRequired: definition.governance?.action === "execute",
      destructive: definition.governance?.action === "execute" || Boolean(definition.nativeCommand) },
    endpoints: [{ method: "POST", path: "/api/tools/run", description: "Run a registered business operation." }],
    tags: ["business-operation", definition.owner.kind, definition.owner.id, definition.effect, `version:${definition.version}`]
  };
}

export function summarizeMcpToolSurfaces(tools: McpToolSurfaceRecord[]): McpToolSurfaceResponse["summary"] {
  return {
    total: tools.length,
    ontologyObjectQueries: countKind(tools, "ontology_object_query"),
    ontologyActions: countKind(tools, "ontology_action"),
    logicFunctions: countKind(tools, "logic_function"),
    agentFunctions: countKind(tools, "agent_function"),
    runtimeTools: countKind(tools, "runtime_tool"),
    ...(tools.some((tool) => tool.kind === "platform_operation") ? { platformOperations: countKind(tools, "platform_operation") } : {}),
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
      ? ["Read-only runtime tools can be called by platform administrators through the shared authorized tool runner; write-capable runtime tools remain unavailable through MCP."]
      : ["Platform administrators can opt in to internal read-only runtime tools with includeRuntimeTools=true."]),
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
