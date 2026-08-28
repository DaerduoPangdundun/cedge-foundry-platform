import type {
  ActionExecutionMode,
  ActionParameterDefinition,
  ActionTypeId
} from "./actions.js";
import type {
  LogicExecutionMode,
  LogicParameterDefinition,
  LogicPublicationSurface,
  LogicReviewPolicy
} from "./logic.js";
import type {
  LocalizedText,
  OntologyObjectTypeId,
  OntologyProjectBinding,
  OntologyPropertyDefinition
} from "./ontology.js";

export type McpToolSurfaceKind =
  | "ontology_object_query"
  | "ontology_action"
  | "logic_function"
  | "agent_function"
  | "runtime_tool";

export type McpToolSourceKind =
  | "ontology_registry"
  | "action_registry"
  | "logic_registry"
  | "agent_studio"
  | "runtime_toolbox";

export type McpToolPermission = "read" | "write";

export interface McpToolProjectBinding extends OntologyProjectBinding {
  projectId: string;
}

export interface McpToolSourceReference {
  kind: McpToolSourceKind;
  id: string;
  toolboxId?: string;
  actionTypeId?: ActionTypeId;
  functionId?: string;
  objectTypeId?: OntologyObjectTypeId;
  projectBinding?: McpToolProjectBinding;
}

export interface McpToolSchemaParameter {
  id: string;
  label: LocalizedText;
  type: string;
  required: boolean;
  description?: LocalizedText;
  objectTypeId?: OntologyObjectTypeId;
  enumValues?: string[];
}

export interface McpToolSchema {
  inputs: McpToolSchemaParameter[];
  outputs: McpToolSchemaParameter[];
  inputSchema?: Record<string, unknown>;
  outputHint?: string;
}

export interface McpToolGovernancePolicy {
  permission: McpToolPermission;
  executionMode?: LogicExecutionMode | ActionExecutionMode;
  reviewPolicy?: LogicReviewPolicy;
  readPolicy?: "current_user" | "service";
  auditLevel?: "summary" | "block" | "full";
  approvalRequired: boolean;
  destructive: boolean;
}

export interface McpToolEndpointReference {
  method: "GET" | "POST";
  path: string;
  description?: string;
}

export interface McpToolOntologyReference {
  objectTypeIds: OntologyObjectTypeId[];
  properties?: OntologyPropertyDefinition[];
}

export interface McpToolSurfaceRecord {
  id: string;
  name: string;
  title: LocalizedText;
  description: LocalizedText;
  kind: McpToolSurfaceKind;
  source: McpToolSourceReference;
  schema: McpToolSchema;
  governance: McpToolGovernancePolicy;
  ontology?: McpToolOntologyReference;
  publicationSurfaces?: LogicPublicationSurface[];
  projectBinding?: McpToolProjectBinding;
  endpoints: McpToolEndpointReference[];
  tags: string[];
  updatedAt?: string;
}

export interface McpToolSurfaceSummary {
  total: number;
  ontologyObjectQueries: number;
  ontologyActions: number;
  logicFunctions: number;
  agentFunctions: number;
  runtimeTools: number;
  readOnly: number;
  writeCapable: number;
}

export interface McpToolSurfaceResponse {
  ok: true;
  kind: "mcp_tool_surface";
  generatedAt: string;
  version: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  summary: McpToolSurfaceSummary;
  tools: McpToolSurfaceRecord[];
  gaps: string[];
  nextActions: string[];
}

export function mcpParameterFromLogicParameter(parameter: LogicParameterDefinition): McpToolSchemaParameter {
  return {
    id: parameter.id,
    label: parameter.label,
    type: parameter.type,
    required: parameter.required,
    ...(parameter.description ? { description: parameter.description } : {}),
    ...(parameter.objectTypeId ? { objectTypeId: parameter.objectTypeId } : {})
  };
}

export function mcpParameterFromActionParameter(parameter: ActionParameterDefinition): McpToolSchemaParameter {
  return {
    id: parameter.id,
    label: parameter.label,
    type: parameter.type,
    required: parameter.required,
    ...(parameter.description ? { description: parameter.description } : {}),
    ...(parameter.objectType ? { objectTypeId: parameter.objectType } : {}),
    ...(parameter.enumValues ? { enumValues: parameter.enumValues } : {})
  };
}
