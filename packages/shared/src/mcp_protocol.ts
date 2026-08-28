import type { McpToolSurfaceRecord } from "./mcp.js";

export type McpJsonRpcId = string | number | null;
export type McpProtocolVersion = "2025-11-25";
export const MCP_INLINE_IMAGE_MAX_BYTES = 384 * 1024;
export const MCP_PNG_IMAGE_MIME_TYPE = "image/png";

export interface McpJsonRpcRequest {
  jsonrpc: "2.0";
  id?: McpJsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}

export interface McpJsonRpcErrorObject {
  code: number;
  message: string;
  data?: unknown;
}

export interface McpJsonRpcSuccessResponse {
  jsonrpc: "2.0";
  id: McpJsonRpcId;
  result: unknown;
}

export interface McpJsonRpcErrorResponse {
  jsonrpc: "2.0";
  id: McpJsonRpcId;
  error: McpJsonRpcErrorObject;
}

export type McpJsonRpcResponse = McpJsonRpcSuccessResponse | McpJsonRpcErrorResponse;

export interface McpImplementation {
  name: string;
  version: string;
}

export interface McpInitializeResult {
  protocolVersion: McpProtocolVersion;
  capabilities: {
    tools: {
      listChanged: boolean;
    };
  };
  serverInfo: McpImplementation;
  instructions?: string;
}

export interface McpToolDefinition {
  name: string;
  title?: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations?: Record<string, unknown>;
}

export interface McpListToolsResult {
  tools: McpToolDefinition[];
  nextCursor?: string;
}

export interface McpCallToolTextContent {
  type: "text";
  text: string;
}

export interface McpCallToolImageContent {
  type: "image";
  data: string;
  mimeType: typeof MCP_PNG_IMAGE_MIME_TYPE;
}

export interface McpCallToolResourceLinkContent {
  type: "resource_link";
  uri: string;
  name?: string;
  description?: string;
  mimeType?: string;
}

export type McpCallToolContent =
  | McpCallToolTextContent
  | McpCallToolImageContent
  | McpCallToolResourceLinkContent;

export interface McpCallToolResult {
  content: McpCallToolContent[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export function mcpToolDefinitionFromSurface(surface: McpToolSurfaceRecord): McpToolDefinition {
  return {
    name: surface.name,
    title: localizedTextDefault(surface.title),
    description: localizedTextDefault(surface.description),
    inputSchema: surface.schema.inputSchema ?? inputSchemaFromSurface(surface),
    outputSchema: outputSchemaFromSurface(surface),
    annotations: {
      kind: surface.kind,
      source: surface.source.kind,
      permission: surface.governance.permission,
      readOnlyHint: surface.governance.permission === "read",
      destructiveHint: surface.governance.destructive,
      openWorldHint: false,
      projectId: surface.projectBinding?.projectId,
      resourceId: surface.projectBinding?.resourceId,
      resourceType: surface.projectBinding?.resourceType
    }
  };
}

function inputSchemaFromSurface(surface: McpToolSurfaceRecord): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const parameter of surface.schema.inputs) {
    properties[parameter.id] = {
      type: jsonSchemaType(parameter.type),
      title: localizedTextDefault(parameter.label),
      ...(parameter.description ? { description: localizedTextDefault(parameter.description) } : {}),
      ...(parameter.enumValues?.length ? { enum: parameter.enumValues } : {})
    };
    if (parameter.required) required.push(parameter.id);
  }
  return {
    type: "object",
    properties,
    ...(required.length ? { required } : {}),
    additionalProperties: true
  };
}

function outputSchemaFromSurface(surface: McpToolSurfaceRecord): Record<string, unknown> | undefined {
  if (!surface.schema.outputs.length) return undefined;
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const parameter of surface.schema.outputs) {
    properties[parameter.id] = {
      type: jsonSchemaType(parameter.type),
      title: localizedTextDefault(parameter.label),
      ...(parameter.description ? { description: localizedTextDefault(parameter.description) } : {})
    };
    if (parameter.required) required.push(parameter.id);
  }
  return {
    type: "object",
    properties,
    ...(required.length ? { required } : {}),
    additionalProperties: true
  };
}

function jsonSchemaType(type: string): string {
  if (type === "number") return "number";
  if (type === "boolean") return "boolean";
  if (type === "array") return "array";
  if (type === "void") return "null";
  if (type === "object" || type === "object_set" || type === "action_proposal") return "object";
  return "string";
}

function localizedTextDefault(text: string | { default: string; translations?: Record<string, string> }): string {
  return typeof text === "string" ? text : text.default;
}
