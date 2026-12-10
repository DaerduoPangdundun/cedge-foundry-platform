import {createHash} from "node:crypto";
import { PLATFORM_MCP_APPS_LEGACY_URIS, PLATFORM_MCP_APPS_MIME, PLATFORM_MCP_APPS_PREVIOUS_URI, PLATFORM_MCP_APPS_URI, type PlatformMcpAppsAccess } from "./platform_mcp_apps_contract.js";
import { platformMcpAppsStyles } from "./platform_mcp_apps_styles.js";
import { platformMcpAppsView } from "./platform_mcp_apps_view.js";
import { objectViewStyles } from "./platform_mcp_apps_objects_view.js";
import { CAD_DELIVERY_LEGACY_URIS, CAD_DELIVERY_URI } from "../platform_mcp_cad_delivery.js";

export function platformMcpAppsHtml(view: "workspace" | "cad-file" = "workspace"): string {
  return `<!doctype html><html lang="zh-CN" data-view="${view}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"><title>${view==="cad-file"?"CEDGE CAD 文件":"CEDGE 工作区"}</title><style>${platformMcpAppsStyles}${objectViewStyles}</style></head><body>
  <main class="app" id="root" aria-busy="false"><header class="topbar"><div class="brand"><span class="brand-mark">C</span><span>CEDGE</span></div><div class="project-inline" id="project-context"><span class="project-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 6h6l2 2h10v11H3z"/><path d="M3 6V4h6l2 2"/></svg></span><label class="project-picker"><span class="project-label-row"><span class="eyebrow">当前项目</span><span class="project-scope" id="lock">当前授权范围</span></span><span class="project-select-wrap"><span class="project-name" id="project-name" aria-hidden="true">正在读取项目…</span><select id="project" aria-label="当前项目" aria-describedby="lock" disabled><option value="">正在读取项目…</option></select><svg class="project-chevron" aria-hidden="true" viewBox="0 0 24 24"><path d="m7 10 5 5 5-5"/></svg></span></label><button class="quiet-button" id="project-more" title="加载更多授权项目" hidden>更多</button></div><span class="connected" id="connection" title="客户端连接状态">等待连接</span><button class="icon-button" id="refresh" title="刷新数据" aria-label="刷新工作区" disabled>↻</button><button class="icon-button" id="expand" title="切换放大视图" aria-label="切换放大视图" hidden>⤢</button><button class="icon-button" id="modal" title="在弹窗中打开" aria-label="在弹窗中打开" hidden>▣</button></header>
  <nav class="navigation" role="tablist" aria-label="项目工作台视图"><button class="tab" role="tab" id="resources-tab" aria-selected="true">项目与资源</button><button class="tab" role="tab" id="objects-tab" aria-selected="false" hidden>对象</button></nav><div class="notice" id="notice" role="status" aria-live="polite" hidden></div><section class="body content" id="content" aria-live="polite"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></section>
  <footer class="footer"><span class="footer-left"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 2 3 6v6c0 6 9 10 9 10s9-4 9-10V6z"/><path d="m8 12 3 3 5-6"/></svg>按当前项目权限展示 · 业务操作通过对话执行</span><span id="observed">等待客户端返回数据</span></footer></main>
  <script>${platformMcpAppsView}</script></body></html>`;
}

const workbenchScriptHash=createHash("sha256").update(platformMcpAppsView).digest("base64");
export const cadStepWorkbenchShell={
  html:platformMcpAppsHtml("cad-file").replace('data-view="cad-file"','data-view="cad-file" data-step-workbench="true"'),
  policy:`default-src 'none'; script-src 'sha256-${workbenchScriptHash}'; style-src 'unsafe-inline'; img-src data:; `
    +"connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts",
};

export function listPlatformMcpAppsResources(access?: PlatformMcpAppsAccess) {
  return access ? [{ uri: PLATFORM_MCP_APPS_URI, name: "CEDGE workspace", title: "CEDGE 工作区", mimeType: PLATFORM_MCP_APPS_MIME,
    description: "Interactive authorized project/resource browser. No credentials, business data or network requests are embedded in this template." },
    {uri:CAD_DELIVERY_URI,name:"CEDGE CAD file",title:"CAD 文件",mimeType:PLATFORM_MCP_APPS_MIME,
      description:"Preview or save the exact file from an authorized CAD result."}] : [];
}

export function readPlatformMcpAppsResource(access: PlatformMcpAppsAccess | undefined, params?: { uri?: unknown }) {
  const uri = params?.uri;
  if (!access || typeof uri !== "string") return undefined;
  const cadFile = uri === CAD_DELIVERY_URI || CAD_DELIVERY_LEGACY_URIS.includes(uri);
  if (!cadFile && uri !== PLATFORM_MCP_APPS_URI && uri !== PLATFORM_MCP_APPS_PREVIOUS_URI && !PLATFORM_MCP_APPS_LEGACY_URIS.includes(uri)) return undefined;
  return { contents: [{ uri, mimeType: PLATFORM_MCP_APPS_MIME, text: platformMcpAppsHtml(cadFile?"cad-file":"workspace"),
    _meta: { ui: { prefersBorder: false, csp: { connectDomains: [], resourceDomains: [], frameDomains: [] } },
      "openai/widgetDescription": cadFile ? "Preview, edit, save or download the exact CEDGE CAD revision." : "Browse authorized CEDGE projects and resources, and open CAD files in chat.",
      "openai/widgetPrefersBorder": false, "openai/widgetCSP": { connect_domains: [], resource_domains: [], frame_domains: [] } }
  }] };
}
