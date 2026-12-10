import type { PlatformOperationIdentity, PlatformOperationTarget } from "./platform_operations.js";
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
  | "platform_operation"
  | "runtime_tool";

export type McpToolSourceKind =
  | "ontology_registry"
  | "action_registry"
  | "logic_registry"
  | "agent_studio"
  | "operation_registry"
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
  /** Stable public contract identity for configuring an SDK operation selection. */
  operationIdentity?: Omit<PlatformOperationIdentity, "generation">;
  operationSdkTarget?: PlatformOperationTarget["kind"];
  operationResultRetention?: "ephemeral";
  operationExternalInteraction?: boolean;
  operationBoundedCompute?: boolean;
  operationVersion?: string;
  registryGeneration?: string;
  operationExecution?: "sync" | "job";
  operationJobAction?: "submit" | "retry" | "cancel";
  operationGovernanceAction?: import("./platform_operations.js").PlatformOperationGovernanceAction;
  operationNativeCommandAction?: string;
  resourceScope?: "system" | "tenant" | "project";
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
  outputSchema?: Record<string, unknown>;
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
  /** Deprecated names accepted only while they resolve to one currently authorized tool. */
  aliases?: string[];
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
  platformOperations?: number;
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
