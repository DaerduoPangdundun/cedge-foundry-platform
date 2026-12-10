import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { sendJson } from "../../http/http.js";
import { readJsonBodyWithLimitAndSchema, routeErrorStatus } from "../../http/route_helpers.js";
import { rejectInvalidPlatformMcpHttpBoundary } from "../../http/platform_mcp_http_security.js";
import { DOUBAO_PATH, doubaoToolDefinitions } from "../../platform/mcp/doubao/doubao_contract.js";
import type { McpOAuthService } from "../../platform/mcp/oauth/platform_mcp_oauth_contract.js";
import { callPlatformMcpTool } from "../../platform/mcp/platform_mcp_protocol.js";
import { bindMcpOAuthRequest } from "../mcp_oauth_access.js";
import { createAuthorizedMcpProtocolContext, type McpRouteContext } from "./mcp_context.js";

export const doubaoPaths = new Set([DOUBAO_PATH, `${DOUBAO_PATH}/login`, `${DOUBAO_PATH}/token`, `${DOUBAO_PATH}/refresh`, `${DOUBAO_PATH}/delete-userinfo`]);
const text = z.string().min(1).max(4096);
const loginSchema = z.object({ app_id: text, login_code: text, username: z.string().min(1).max(256).optional(), password: z.string().max(4096).optional(), totpCode: z.string().max(16).optional(), consent: z.literal(true) }).strict();
const exchangeSchema = z.object({ app_id: text, code: text }).strict();
const refreshSchema = z.object({ app_id: text, refresh_token: text }).strict();
const rpcSchema = z.object({ jsonrpc: z.literal("2.0"), id: z.union([z.string(), z.number()]).optional(), method: text, params: z.record(z.string(), z.unknown()).optional() });
const callSchema = z.object({ name: text, arguments: z.record(z.string(), z.unknown()).optional() });
const executeSchema = z.object({ name: text, arguments: z.record(z.string(), z.unknown()) }).strict();

export async function handleDoubaoRoutes(request: IncomingMessage, response: ServerResponse, url: URL, context: McpRouteContext & { oauth?: McpOAuthService }): Promise<boolean> {
  if (!doubaoPaths.has(url.pathname)) return false;
  if (rejectInvalidPlatformMcpHttpBoundary(request, response)) return true;
  response.setHeader("Cache-Control", "no-store");
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    sendJson(response, { error: "method_not_allowed" }, 405);
    return true;
  }
  const traceId = randomUUID(), started = Date.now();
  let rpcId: string | number | undefined;
  try {
    const oauth = context.oauth;
    const service = oauth?.doubao;
    if (!oauth || !service) {
      sendJson(response, { code: 50301, msg: "Doubao application integration is unavailable", data: null }, 503);
      return true;
    }
    if (request.headers["content-type"]?.split(";")[0] !== "application/json") {
      sendJson(response, { code: 40001, msg: "JSON request body is required", data: null }, 415);
      return true;
    }
    if (url.pathname === `${DOUBAO_PATH}/login`) {
      sendJson(response, await service.login(await readJsonBodyWithLimitAndSchema(request, 16384, loginSchema), request));
    } else if (url.pathname === `${DOUBAO_PATH}/token`) {
      const input = await readJsonBodyWithLimitAndSchema(request, 8192, exchangeSchema);
      sendJson(response, { code: 0, msg: "success", data: await service.exchange(input.app_id, input.code) });
    } else if (url.pathname === `${DOUBAO_PATH}/refresh`) {
      const input = await readJsonBodyWithLimitAndSchema(request, 8192, refreshSchema);
      sendJson(response, { code: 0, msg: "success", data: await service.refresh(input.app_id, input.refresh_token) });
    } else if (url.pathname === `${DOUBAO_PATH}/delete-userinfo`) {
      await service.deleteUserInfo(await readJsonBodyWithLimitAndSchema(request, 16384, z.unknown()));
      sendJson(response, { success: true, error_code: 0, error_message: "" });
    } else {
      const rpc = await readJsonBodyWithLimitAndSchema(request, 1024 * 1024, rpcSchema);
      rpcId = rpc.id;
      if (rpc.id === undefined) {
        response.writeHead(202); response.end(); return true;
      }
      let result: unknown;
      if (rpc.method === "initialize") {
        const requested = rpc.params?.protocolVersion;
        result = { protocolVersion: ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"].includes(String(requested)) ? requested : "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "cedge-doubao", version: "0.1.11" }, instructions: "Use cedge_search_tools, inspect with cedge_describe_tool, and execute the native definition with cedge_execute. Private tools require Cedge account authorization." };
      } else if (rpc.method === "ping") result = {};
      else if (rpc.method === "tools/list") result = { tools: doubaoToolDefinitions };
      else if (rpc.method === "tools/call") {
        const call = callSchema.parse(rpc.params);
        if (!doubaoToolDefinitions.some(tool => tool.name === call.name)) {
          sendJson(response, { jsonrpc: "2.0", id: rpc.id, error: { code: -32602, message: "Unknown Doubao application tool" } }); return true;
        }
        if (call.name === "cedge_open_workspace") {
          z.object({}).strict().parse(call.arguments ?? {});
          result = { content: [{ type: "text", text: "CedgeCAD绘制与管理服务入口。登录后可按项目权限处理图纸、模型和工程量。" }], structuredContent: { entities: [{ entity_type: "cedge_workspace", workspace_id: "cedge-domestic", title: "CedgeCAD绘制与管理", summary: "查询项目与图纸，进行二维绘制、三维建模和工程算量。", url: oauth.issuer }] }, isError: false };
        } else {
          const openId = request.headers["x-db-openid"], token = request.headers["x-db-access-token"];
          if (typeof openId !== "string" || typeof token !== "string" || request.headers.authorization || request.headers.cookie) {
            sendJson(response, { jsonrpc: "2.0", id: rpc.id, error: { code: -32001, message: "Cedge account authorization is required" } }, 401); return true;
          }
          const nativeToken = await service.authenticate(openId, token);
          request.headers.authorization = `Bearer ${nativeToken}`;
          const nativeUrl = new URL("/api/mcp", oauth.issuer);
          await bindMcpOAuthRequest(request, nativeUrl, { oauth, auth: context.auth });
          const native = call.name === "cedge_execute" ? executeSchema.parse(call.arguments) : { name: call.name, arguments: call.arguments ?? {} };
          if (native.name === "cedge_execute" || native.name === "cedge_open_workspace") {
            sendJson(response, { jsonrpc: "2.0", id: rpc.id, error: { code: -32602, message: "Execute requires an authorized native tool name" } }); return true;
          }
          const protocol = await createAuthorizedMcpProtocolContext(request, nativeUrl, context);
          const output = await callPlatformMcpTool(protocol, native);
          await service.authenticate(openId, token);
          const structuredContent = output.structuredContent ?? { error: { code: "TOOL_FAILED", message: "The native tool returned no structured result", retryable: false } };
          if (call.name === "cedge_search_tools" || call.name === "cedge_describe_tool") structuredContent.nextStep = "Read the selected native input schema, then call cedge_execute with its exact name and arguments.";
          result = { content: output.content, structuredContent, isError: output.isError === true || !output.structuredContent };
        }
      } else {
        sendJson(response, { jsonrpc: "2.0", id: rpc.id, error: { code: -32601, message: "Method not found" } }); return true;
      }
      sendJson(response, { jsonrpc: "2.0", id: rpc.id, result });
    }
    console.info(JSON.stringify({ event: "doubao.request", traceId, endpoint: url.pathname, status: "success", durationMs: Date.now() - started }));
  } catch (error) {
    const status = error instanceof z.ZodError ? 400 : routeErrorStatus(error);
    const message = error instanceof Error && status < 500 ? error.message : "Doubao request could not be completed";
    console.info(JSON.stringify({ event: "doubao.request", traceId, endpoint: url.pathname, status, durationMs: Date.now() - started }));
    if (rpcId !== undefined) sendJson(response, { jsonrpc: "2.0", id: rpcId, error: { code: status === 401 ? -32001 : -32602, message } }, status === 401 ? 401 : 200);
    else sendJson(response, { code: status === 401 ? 40004 : 40001, msg: message, data: null }, status);
  }
  return true;
}
