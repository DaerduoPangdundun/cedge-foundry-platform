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
    resources?: { subscribe?: boolean; listChanged?: boolean };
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
  _meta?: Record<string, unknown>;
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
  _meta?: Record<string, unknown>;
}

export function mcpToolDefinitionFromSurface(surface: McpToolSurfaceRecord): McpToolDefinition {
  return {
    name: surface.name,
    title: localizedTextDefault(surface.title),
    description: localizedTextDefault(surface.description),
    inputSchema: surface.schema.inputSchema ?? inputSchemaFromSurface(surface),
    outputSchema: outputSchemaFromSurface(surface),
    ...(surface.source.operationResultRetention ? {_meta: {"co.cedge/resultRetention": surface.source.operationResultRetention}} : {}),
    annotations: {
      kind: surface.kind,
      source: surface.source.kind,
      ...(surface.aliases?.length ? { deprecatedNames: surface.aliases } : {}),
      permission: surface.governance.permission,
      readOnlyHint: surface.governance.permission === "read",
      destructiveHint: surface.governance.destructive,
      openWorldHint: surface.source.operationExternalInteraction === true,
      projectId: surface.projectBinding?.projectId,
      resourceId: surface.projectBinding?.resourceId,
      resourceType: surface.projectBinding?.resourceType
    }
  };
}

function inputSchemaFromSurface(surface: McpToolSurfaceRecord): Record<string, unknown> {
  const properties: Record<string, unknown> = Object.create(null);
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
  const error = {
    type: "object",
    properties: { ok: { const: false }, error: { type: "string" } },
    required: ["ok", "error"]
  };
  let result: Record<string, unknown>;
  if (surface.kind === "logic_function" || surface.kind === "agent_function") {
    const outputs = functionOutputsSchema(surface, false);
    result = {
      type: "object",
      properties: {
        outputs,
        runId: { type: "string" },
        status: { enum: ["queued", "running", "completed", "blocked", "failed"] },
        mcp: { type: "object" }
      },
      required: ["outputs", "runId", "status"],
      allOf: [{
        if: { properties: { status: { const: "completed" } }, required: ["status"] },
        then: { properties: { outputs: functionOutputsSchema(surface, true) } }
      }]
    };
  } else if (surface.kind === "ontology_object_query") {
    result = {
      type: "object",
      properties: {
        total: { type: "integer", minimum: 0 },
        objectTypeId: { type: "string" },
        records: { type: "array", items: { type: "object" } },
        rows: { type: "array", items: { type: "object" } }
      },
      required: ["total", "objectTypeId", "records"]
    };
  } else if (surface.kind === "platform_operation") {
    result = {
      type: "object",
      properties: {
        ok: { const: true }, mcp: { type: "object" }, ...(surface.source.operationResultRetention === "ephemeral" ? {resultRetention: {const: "ephemeral"}} : {resultRef: {type: "object"}}),
        result: {
          type: "object", required: ["ok", "kind", "operation", "execution", "data"],
          properties: {
            ok: { const: true }, kind: { const: "platform_operation_result" },
            execution: { type: "object", required: ["actor", "organizationId", "spaceId"],
              properties: { actor: { type: "string" }, organizationId: { type: "string" }, spaceId: { type: "string" },
                scopeAuthority: { type: "object", additionalProperties: false, required: ["provider", "revision"], properties: {
                  provider: { type: "string", pattern: "^[a-z][a-z0-9_.-]{0,127}$" }, revision: { type: "string", minLength: 1, maxLength: 256 }
                } } } },
            operation: { type: "object", required: ["operationId", "apiName", "version", "owner", "generation", "contractDigest"],
              properties: { operationId: { type: "string" }, apiName: { const: surface.source.id },
                version: { const: surface.source.operationVersion }, generation: { type: "string", minLength: 1 },
                contractDigest: { type: "string", pattern: "^[a-f0-9]{64}$" },
                owner: { type: "object" } } },
            data: { ...surface.schema.outputSchema,
              $id: surface.schema.outputSchema?.$id ?? `urn:cedge:operation:${surface.source.id}:${surface.source.operationVersion}` }
          }
        }
      },
      required: ["ok", "result", ...(surface.source.operationResultRetention === "ephemeral" ? ["resultRetention"] : [])],
      ...(surface.source.operationResultRetention === "ephemeral" ? {not: {anyOf: [{required: ["resultRef"]}, {required: ["resultPreview"]}]}} : {})
    };
  } else if (surface.kind === "runtime_tool") {
    result = {
      type: "object",
      properties: { ok: { const: true }, result: {}, resultRef: { type: "object" }, mcp: { type: "object" } },
      required: ["ok"]
    };
  } else {
    // Actions remain discoverable, but the adapter currently returns a governed error.
    return error;
  }
  return { type: "object", anyOf: [result, error] };
}

function functionOutputsSchema(surface: McpToolSurfaceRecord, requireOutputs: boolean): Record<string, unknown> {
  const properties: Record<string, unknown> = Object.create(null);
  const required: string[] = [];
  for (const parameter of surface.schema.outputs) {
    const type = jsonSchemaType(parameter.type);
    properties[parameter.id] = {
      ...(type === "string" ? {
        anyOf: [
          { type },
          {
            type: "object",
            properties: {
              mimeType: { const: MCP_PNG_IMAGE_MIME_TYPE },
              originalByteLength: { type: "integer", minimum: 0 },
              inlined: { type: "boolean" }
            },
            required: ["mimeType", "originalByteLength", "inlined"]
          }
        ]
      } : { type }),
      title: localizedTextDefault(parameter.label),
      ...(parameter.description ? { description: localizedTextDefault(parameter.description) } : {})
    };
    if (requireOutputs && parameter.required) required.push(parameter.id);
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
