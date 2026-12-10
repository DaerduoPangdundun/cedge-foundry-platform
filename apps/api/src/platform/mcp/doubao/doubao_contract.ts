import type { IncomingMessage } from "node:http";
import type { McpOAuthActor } from "../oauth/platform_mcp_oauth_contract.js";

export const DOUBAO_APP_ID = "db_app_ALyS7oA";
export const DOUBAO_PATH = "/api/mcp/doubao";
export interface DoubaoTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token: string;
  refresh_token_expires_in: number;
}
export interface DoubaoService {
  login(input: { app_id: string; login_code: string; username?: string; password?: string; totpCode?: string; consent: true }, request: IncomingMessage): Promise<{ code: string }>;
  exchange(appId: string, code: string): Promise<DoubaoTokenResponse>;
  refresh(appId: string, token: string): Promise<DoubaoTokenResponse>;
  authenticate(openId: string, token: string): Promise<string>;
  deleteUserInfo(input: unknown): Promise<void>;
}
export interface DoubaoFamily {
  id: string;
  appId: string;
  status: "pending" | "active";
  actor: McpOAuthActor;
  openIdHash: string;
  codeHash: string;
  codeExpires: number;
  createdAt: string;
  accessHash?: string;
  accessExpires?: number;
  refreshHash?: string;
  refreshExpires?: number;
  sealedNativeToken?: string;
  sealedRootToken?: string;
  nativeClientId?: string;
}
export const doubaoToolDefinitions = [
  {
    name: "cedge_search_tools", description: "搜索当前账号可调用的项目、文件、CAD、建模与算量工具。需要登录 Cedge。",
    inputSchema: { type: "object", additionalProperties: false, required: ["query"], properties: { query: { type: "string", minLength: 1, maxLength: 256 }, limit: { type: "integer", minimum: 1, maximum: 20, default: 8 } } },
    annotations: { readOnlyHint: true, destructiveHint: false }
  },
  {
    name: "cedge_describe_tool", description: "按搜索返回的工具名称读取完整参数定义，为执行调用准备参数。需要登录 Cedge。",
    inputSchema: { type: "object", additionalProperties: false, required: ["name"], properties: { name: { type: "string", minLength: 1, maxLength: 512 } } },
    annotations: { readOnlyHint: true, destructiveHint: false }
  },
  {
    name: "cedge_execute", description: "执行已查明参数的 Cedge 原生工具。可以读取项目、编辑图纸、建模和算量，写入范围须符合用户请求。当前账号及资源权限会再次校验。",
    inputSchema: { type: "object", additionalProperties: false, required: ["name", "arguments"], properties: { name: { type: "string", minLength: 1, maxLength: 512 }, arguments: { type: "object" } } },
    annotations: { readOnlyHint: false, destructiveHint: true }
  },
  {
    name: "cedge_open_workspace", description: "查看 Cedge CAD 应用的服务入口和操作说明，返回入口卡片。",
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true, destructiveHint: false }
  }
];
