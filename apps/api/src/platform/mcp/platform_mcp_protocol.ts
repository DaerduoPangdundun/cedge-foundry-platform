import type {
  McpCallToolResult,
  McpInitializeResult,
  McpJsonRpcErrorResponse,
  McpJsonRpcId,
  McpJsonRpcRequest,
  McpJsonRpcResponse,
  McpListToolsResult
} from "#shared/mcp-protocol";
import {
  mcpToolDefinitionFromSurface
} from "#shared/mcp-protocol";
import type {
  McpToolSurfaceRecord,
  McpToolSurfaceResponse
} from "#shared/mcp";
import type {
  PlatformLogicService,
  PlatformMcpService,
  PlatformMcpSurfaceOptions,
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPrincipal
} from "../../core/runtime/platform_runtime_services.js";
import { mcpContentFromLogicOutputs, type PlatformMcpContentOptions } from "./platform_mcp_content.js";

export interface PlatformMcpProtocolActor {
  userId?: string;
  username?: string;
  displayName?: string;
  organizationId?: string;
  spaceId?: string;
}

export interface PlatformMcpProtocolContext {
  mcp: PlatformMcpService;
  logic?: PlatformLogicService;
  objects?: PlatformObjectService;
  surfaceOptions?: PlatformMcpSurfaceOptions;
  contentOptions?: PlatformMcpContentOptions;
  objectAccess?: PlatformObjectSetAccessRequest;
  principal?: PlatformObjectSetPrincipal;
  actor?: PlatformMcpProtocolActor;
}

export interface PlatformMcpProtocolRouteResult {
  status: number;
  body?: McpJsonRpcResponse | McpJsonRpcResponse[];
}

const MAX_MCP_JSON_RPC_BATCH_SIZE = 100;
const MAX_MCP_JSON_RPC_BATCH_CONCURRENCY = 8;

export async function handlePlatformMcpJsonRpc(
  payload: unknown,
  context: PlatformMcpProtocolContext
): Promise<PlatformMcpProtocolRouteResult> {
  if (Array.isArray(payload)) {
    if (!payload.length) return { status: 400, body: errorResponse(null, -32600, "invalid request") };
    if (payload.length > MAX_MCP_JSON_RPC_BATCH_SIZE) {
      return {
        status: 400,
        body: errorResponse(
          null,
          -32600,
          `JSON-RPC batch exceeds the ${MAX_MCP_JSON_RPC_BATCH_SIZE} request limit`
        )
      };
    }
    const responses = (await handleBatchRequests(payload, context))
      .filter((response): response is McpJsonRpcResponse => Boolean(response));
    return responses.length ? { status: 200, body: responses } : { status: 202 };
  }
  const response = await handleSingleRequest(payload, context);
  return response ? { status: 200, body: response } : { status: 202 };
}

async function handleBatchRequests(
  payload: unknown[],
  context: PlatformMcpProtocolContext
): Promise<Array<McpJsonRpcResponse | undefined>> {
  const responses: Array<McpJsonRpcResponse | undefined> = [];
  for (let offset = 0; offset < payload.length; offset += MAX_MCP_JSON_RPC_BATCH_CONCURRENCY) {
    responses.push(...await Promise.all(
      payload
        .slice(offset, offset + MAX_MCP_JSON_RPC_BATCH_CONCURRENCY)
        .map((request) => handleSingleRequest(request, context))
    ));
  }
  return responses;
}

async function handleSingleRequest(
  payload: unknown,
  context: PlatformMcpProtocolContext
): Promise<McpJsonRpcResponse | undefined> {
  if (!isJsonRpcRequest(payload)) {
    return errorResponse(null, -32600, "invalid request");
  }
  const id = payload.id ?? null;
  const notification = payload.id === undefined;
  try {
    const result = await methodResult(payload, context);
    return notification ? undefined : successResponse(id, result);
  } catch (error) {
    return notification ? undefined : errorResponse(id, errorCode(error), errorMessage(error), errorData(error));
  }
}

async function methodResult(
  request: McpJsonRpcRequest,
  context: PlatformMcpProtocolContext
): Promise<unknown> {
  switch (request.method) {
    case "initialize":
      return initializeResult();
    case "ping":
      return {};
    case "notifications/initialized":
      return {};
    case "tools/list":
      return listToolsResult(await context.mcp.toolSurface(context.surfaceOptions), request.params);
    case "tools/call":
      return callToolResult(await context.mcp.toolSurface(context.surfaceOptions), request.params, context);
    default:
      throw protocolError(-32601, `method not found: ${request.method}`);
  }
}

function initializeResult(): McpInitializeResult {
  return {
    protocolVersion: "2025-11-25",
    capabilities: {
      tools: {
        listChanged: false
      }
    },
    serverInfo: {
      name: "foundry-platform-mcp",
      version: "0.1.0"
    },
    instructions: "Exposes governed Foundry Platform ontology, action, Logic, and published Agent Function tools."
  };
}

function listToolsResult(surface: McpToolSurfaceResponse, params: Record<string, unknown> | undefined): McpListToolsResult {
  const cursor = typeof params?.cursor === "string" ? Number(params.cursor) : 0;
  const offset = Number.isInteger(cursor) && cursor > 0 ? cursor : 0;
  const pageSize = 100;
  const tools = surface.tools.slice(offset, offset + pageSize).map(mcpToolDefinitionFromSurface);
  const nextOffset = offset + pageSize;
  return {
    tools,
    ...(nextOffset < surface.tools.length ? { nextCursor: String(nextOffset) } : {})
  };
}

async function callToolResult(
  surface: McpToolSurfaceResponse,
  params: Record<string, unknown> | undefined,
  context: PlatformMcpProtocolContext
): Promise<McpCallToolResult> {
  const name = typeof params?.name === "string" ? params.name.trim() : "";
  if (!name) throw protocolError(-32602, "tools/call requires params.name");
  const tool = surface.tools.find((candidate) => candidate.name === name);
  if (!tool) throw protocolError(-32602, `unknown tool: ${name}`);
  const input = objectParams(params?.arguments);
  if (tool.governance.permission !== "read" || tool.governance.destructive) {
    return toolError(`${tool.name} is governed write-capable and is not callable through the external MCP protocol adapter yet.`);
  }
  if (tool.kind === "agent_function" || tool.kind === "logic_function") {
    return callLogicFunction(tool, input, context);
  }
  if (tool.kind === "ontology_object_query") {
    return callObjectQuery(tool, input, context);
  }
  return toolError(`${tool.kind} is discoverable but not callable through the external MCP protocol adapter yet.`);
}

async function callLogicFunction(
  tool: McpToolSurfaceRecord,
  input: Record<string, unknown>,
  context: PlatformMcpProtocolContext
): Promise<McpCallToolResult> {
  if (!context.logic) return toolError("Logic service is unavailable.");
  const functionId = tool.source.functionId;
  if (!functionId) return toolError("MCP function surface is missing source.functionId.");
  const result = await context.logic.runFunction({
    functionId,
    input,
    mode: "read_only",
    actor: context.actor?.userId,
    credentialActor: context.actor,
    organizationId: context.actor?.organizationId,
    spaceId: context.actor?.spaceId
  }, {
    principal: context.principal,
    objectAccess: context.objectAccess
  });
  const projected = mcpContentFromLogicOutputs(result.run.outputs, context.contentOptions);
  return {
    content: projected.content,
    structuredContent: {
      outputs: projected.structuredOutputs,
      runId: result.run.runId,
      status: result.run.status,
      ...(projected.images.length ? { mcp: { images: projected.images } } : {})
    }
  };
}

async function callObjectQuery(
  tool: McpToolSurfaceRecord,
  input: Record<string, unknown>,
  context: PlatformMcpProtocolContext
): Promise<McpCallToolResult> {
  if (!context.objects) return toolError("Object query service is unavailable.");
  const objectTypeId = tool.source.objectTypeId;
  if (!objectTypeId) return toolError("MCP object query surface is missing source.objectTypeId.");
  const result = await context.objects.query({
    objectTypeId,
    query: stringField(input.query),
    filters: recordField(input.filters),
    limit: positiveInteger(input.limit, 25),
    ...projectScopeFromTool(tool)
  }, context.objectAccess);
  return {
    content: [{
      type: "text",
      text: `Returned ${result.total} ${objectTypeId} object(s).`
    }],
    structuredContent: {
      total: result.total,
      objectTypeId: result.objectTypeId,
      records: result.items,
      rows: result.rows
    }
  };
}

function projectScopeFromTool(tool: McpToolSurfaceRecord): Pick<PlatformMcpSurfaceOptions, "projectId" | "resourceId" | "resourceType"> {
  return {
    ...(tool.projectBinding?.projectId ? { projectId: tool.projectBinding.projectId } : {}),
    ...(tool.projectBinding?.resourceId ? { resourceId: tool.projectBinding.resourceId } : {}),
    ...(tool.projectBinding?.resourceType ? { resourceType: tool.projectBinding.resourceType } : {})
  };
}

function toolError(text: string): McpCallToolResult {
  return {
    content: [{ type: "text", text }],
    isError: true
  };
}

function objectParams(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function recordField(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function positiveInteger(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, 100) : fallback;
}

function isJsonRpcRequest(payload: unknown): payload is McpJsonRpcRequest {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  const request = payload as Partial<McpJsonRpcRequest>;
  return request.jsonrpc === "2.0" && typeof request.method === "string";
}

function successResponse(id: McpJsonRpcId, result: unknown): McpJsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

function errorResponse(id: McpJsonRpcId, code: number, message: string, data?: unknown): McpJsonRpcErrorResponse {
  return {
    jsonrpc: "2.0",
    id,
    error: {
      code,
      message,
      ...(data !== undefined ? { data } : {})
    }
  };
}

function protocolError(code: number, message: string, data?: unknown): Error & { code: number; data?: unknown } {
  const error = new Error(message) as Error & { code: number; data?: unknown };
  error.code = code;
  if (data !== undefined) error.data = data;
  return error;
}

function errorCode(error: unknown): number {
  const code = error && typeof error === "object" && "code" in error
    ? (error as { code?: unknown }).code
    : undefined;
  return typeof code === "number" ? code : -32603;
}

function errorData(error: unknown): unknown {
  return error && typeof error === "object" && "data" in error
    ? (error as { data?: unknown }).data
    : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "internal error";
}
