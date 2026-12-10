import type { McpCallToolResult, McpToolDefinition } from "#shared/mcp-protocol";
import { validateMcpSchema } from "../platform_mcp_schema_validation.js";
import {isCadDeliveryUri,parseCadDelivery,type CadDeliveryLink} from "../platform_mcp_cad_delivery.js";

export const PLATFORM_MCP_APPS_EXTENSION = "io.modelcontextprotocol/ui";
export const PLATFORM_MCP_APPS_TOOL = "foundry_workspace";
export const PLATFORM_MCP_APPS_URI = "ui://cedge/workspace-v42.html";
export const PLATFORM_MCP_APPS_PREVIOUS_URI = "ui://cedge/workspace-v41.html";
export const PLATFORM_MCP_APPS_LEGACY_URIS = ["ui://cedge/workspace-v1.html","ui://cedge/workspace-v2.html","ui://cedge/workspace-v3.html","ui://cedge/workspace-v4.html","ui://cedge/workspace-v5.html","ui://cedge/workspace-v6.html","ui://cedge/workspace-v7.html","ui://cedge/workspace-v8.html","ui://cedge/workspace-v9.html","ui://cedge/workspace-v10.html","ui://cedge/workspace-v11.html","ui://cedge/workspace-v12.html","ui://cedge/workspace-v13.html","ui://cedge/workspace-v14.html","ui://cedge/workspace-v15.html","ui://cedge/workspace-v16.html","ui://cedge/workspace-v17.html","ui://cedge/workspace-v18.html","ui://cedge/workspace-v19.html","ui://cedge/workspace-v20.html","ui://cedge/workspace-v21.html","ui://cedge/workspace-v22.html","ui://cedge/workspace-v23.html","ui://cedge/workspace-v24.html","ui://cedge/workspace-v25.html","ui://cedge/workspace-v26.html","ui://cedge/workspace-v27.html","ui://cedge/workspace-v28.html","ui://cedge/workspace-v29.html","ui://cedge/workspace-v30.html","ui://cedge/workspace-v31.html","ui://cedge/workspace-v32.html","ui://cedge/workspace-v33.html","ui://cedge/workspace-v34.html","ui://cedge/workspace-v35.html","ui://cedge/workspace-v36.html","ui://cedge/workspace-v37.html","ui://cedge/workspace-v38.html","ui://cedge/workspace-v39.html","ui://cedge/workspace-v40.html"];
export const PLATFORM_MCP_APPS_MIME = "text/html;profile=mcp-app";
export interface PlatformMcpDrawingPreviewJob {
  jobId: string;
  expectedCatalogSha256: string;
  expectedUnitPolicySha256: string;
  expectedEngineRevision: string;
}
export interface PlatformMcpDrawingPreviewInput {
  fileId: string;
  sourceSha256: string;
  requestId: string;
  job?: PlatformMcpDrawingPreviewJob;
}
export interface PlatformMcpAppsInput {
  view?: "objects";
  objectTypeId?: string;
  objectCursor?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  query?: string;
  cursor?: string;
  projectCursor?: string;
  fileCursor?: string;
  capabilityCursor?: string;
  capabilityQuery?: string;
  capabilityCategory?: "all" | "applications" | "data" | "tasks" | "platform";
  drawingPreview?: PlatformMcpDrawingPreviewInput;
}
export interface PlatformMcpAppsAccess {
  read(input: PlatformMcpAppsInput, signal?: AbortSignal): Promise<Record<string, unknown>>;
  previewDrawing?(input: PlatformMcpAppsInput & {drawingPreview: PlatformMcpDrawingPreviewInput}, signal?: AbortSignal): Promise<McpCallToolResult>;
}
const identifier = { type: "string", minLength: 1, maxLength: 512, pattern: "^[^\\x00-\\x1f\\x7f]+$" };
const sha256 = { type: "string", pattern: "^[a-f0-9]{64}$" };
export const platformMcpAppsToolDefinition: McpToolDefinition = {
  name: PLATFORM_MCP_APPS_TOOL,
  title: "Open CEDGE workspace",
  description: "Browse authorized Cedge projects, resources and files. The panel can request an inline preview of an exact DWG or DXF version using drawingPreview. It does not modify project files or publish business data.",
  inputSchema: { type: "object", additionalProperties: false, properties: {
    projectId: identifier, resourceId: identifier, resourceType: identifier,
    view: { enum: ["objects"] }, objectTypeId: identifier,
    objectCursor: { type: "string", minLength: 1, maxLength: 8192 },
    query: { type: "string", minLength: 1, maxLength: 256 },
    cursor: { type: "string", minLength: 1, maxLength: 8192 }, projectCursor: { type: "string", minLength: 1, maxLength: 8192 },
    fileCursor: { type: "string", minLength: 1, maxLength: 8192 },
    capabilityCursor: { type: "string", minLength: 1, maxLength: 8192 }, capabilityQuery: { type: "string", minLength: 1, maxLength: 256 },
    capabilityCategory: { enum: ["all", "applications", "data", "tasks", "platform"] },
    drawingPreview: { type: "object", additionalProperties: false, required: ["fileId", "sourceSha256", "requestId"], properties: {
      fileId: identifier, sourceSha256: sha256, requestId: { type: "string", pattern: "^[a-f0-9]{32}$" },
      job: { type: "object", additionalProperties: false, required: ["jobId", "expectedCatalogSha256", "expectedUnitPolicySha256", "expectedEngineRevision"],
        properties: { jobId: sha256, expectedCatalogSha256: sha256, expectedUnitPolicySha256: sha256, expectedEngineRevision: sha256 } }
    } }
  } },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  _meta: { ui: { resourceUri: PLATFORM_MCP_APPS_URI, visibility: ["model", "app"] },
    "openai/outputTemplate": PLATFORM_MCP_APPS_URI, "openai/widgetAccessible": true,
    "openai/toolInvocation/invoking": "正在打开工作区", "openai/toolInvocation/invoked": "工作区已更新" }
};

export async function callPlatformMcpAppsTool(access: PlatformMcpAppsAccess, argumentsValue: unknown, signal?: AbortSignal): Promise<McpCallToolResult> {
  const input = argumentsValue === undefined ? {} : argumentsValue;
  const validation = validateMcpSchema(platformMcpAppsToolDefinition.inputSchema, input);
  if (!validation.valid) return { isError: true, content: [{ type: "text", text: `Invalid workspace arguments. ${validation.message}` }] };
  signal?.throwIfAborted();
  try {
    const request = input as PlatformMcpAppsInput;
    if (request.drawingPreview) {
      if (!access.previewDrawing || !request.projectId || !request.resourceId || request.resourceType !== "upload-files") return {
        isError: true, content: [{ type: "text", text: "请在已授权的项目文件中选择要查看的图纸。" }]
      };
      return await access.previewDrawing({...request, drawingPreview: request.drawingPreview}, signal);
    }
    const workspace = await access.read(request, signal);
    signal?.throwIfAborted();
    const projects = workspace.projects as { items?: Array<{ name: string; projectId: string }> } | undefined;
    const resources = workspace.resources as { items?: Array<{ name: string; resourceType: string }> } | undefined;
    const scope = workspace.scope as { projectId?: string; resourceId?: string } | undefined;
    const selection = workspace.selection as { resource?: { name: string }; files?: { items?: Array<{ fileName: string; sizeBytes: number; download?: CadDeliveryLink }> } } | undefined;
    const lines = ["CEDGE 工作区（当前身份有权访问的数据）", scope?.projectId ? `项目：${scope.projectId}` : "请选择项目。",
      ...(projects?.items ?? []).map(item => `项目 · ${item.name} (${item.projectId})`),
      ...(resources?.items ?? []).map(item => `资源 · ${item.name} (${item.resourceType})`),
      ...(selection ? [`已选择：${selection.resource?.name ?? scope?.resourceId}`, ...(selection.files?.items ?? []).map(file => `文件 · ${file.fileName} (${file.sizeBytes} bytes)`)] : []),
      "支持 MCP Apps 的客户端可直接在面板中选择项目和查看文件。"];
    const downloads=(selection?.files?.items??[]).flatMap(file=>{
      const uri=file.download?.uri;
      if (!isCadDeliveryUri(uri)) return [];
      const reference=parseCadDelivery(uri);
      return [{type:"resource_link" as const,uri,name:reference.name,mimeType:reference.mimeType,size:reference.sizeBytes}];
    });
    return { content: [{ type: "text", text: lines.join("\n") },...downloads], structuredContent: workspace };
  } catch (error) {
    signal?.throwIfAborted();
    const code = (error as { code?: unknown })?.code;
    if (code === -32602) throw error;
    return { isError: true, content: [{ type: "text", text: "工作区暂时不可用，或当前连接无权访问所选项目与资源。请重新选择或检查连接授权。" }] };
  }
}
