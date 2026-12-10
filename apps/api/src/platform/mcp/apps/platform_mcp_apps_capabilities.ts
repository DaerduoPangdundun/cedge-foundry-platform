import { createHash } from "node:crypto";
import type { McpToolSurfaceRecord } from "#shared/mcp";
import { createPlatformOperationCursor } from "../../operations/platform_operation_cursor.js";
import type { PlatformMcpProtocolContext } from "../platform_mcp_protocol.js";
import type { PlatformMcpAppsInput } from "./platform_mcp_apps_contract.js";
import { platformMcpToolIsCallable } from "../platform_mcp_tool_availability.js";

const cursorCodec = createPlatformOperationCursor(), PAGE_SIZE = 50;
const text = (value: McpToolSurfaceRecord["title"]) => typeof value === "string" ? value : value?.default ?? "";
function category(tool: McpToolSurfaceRecord) {
  const terms = [tool.name, ...tool.tags].join(" ");
  if (/jobs\.|\.tasks\.|workflow|automation/.test(terms)) return "tasks";
  if (/connector|data.connection|dataset|pipeline|mirror|storage/.test(terms)) return "data";
  if (/application|free.app|cad|workshop/.test(terms)) return "applications";
  return "platform";
}

/** Search spans the full current authorized catalog; a page token never grants access. */
export function pagePlatformMcpAppsCapabilities(context: PlatformMcpProtocolContext, records: McpToolSurfaceRecord[], input: PlatformMcpAppsInput) {
  const tools = records.filter(tool => tool.kind !== "runtime_tool").sort((a, b) => a.name.localeCompare(b.name));
  const query = input.capabilityQuery?.normalize("NFKC").toLocaleLowerCase() ?? "";
  const categoryFilter = input.capabilityCategory ?? "all";
  const matched = tools.filter(tool => (categoryFilter === "all" || category(tool) === categoryFilter)
    && (!query || [tool.name, text(tool.title), text(tool.description)].some(value => value.normalize("NFKC").toLocaleLowerCase().includes(query))));
  const binding = createHash("sha256").update(JSON.stringify({ purpose: "mcp-apps-capabilities-v1", actor: context.actor, principal: context.principal,
    scope: { projectId: context.surfaceOptions?.projectId, resourceId: context.surfaceOptions?.resourceId, resourceType: context.surfaceOptions?.resourceType },
    query, categoryFilter, tools: tools.map(tool => ({ name: tool.name, source: tool.source, title: tool.title, description: tool.description, governance: tool.governance, input: tool.schema.inputSchema })) })).digest("hex");
  let offset = 0;
  if (input.capabilityCursor) {
    try {
      const decoded = cursorCodec.decode(binding, input.capabilityCursor);
      if (!/^[1-9][0-9]*$/u.test(decoded)) throw new Error();
      offset = Number(decoded);
      if (!Number.isSafeInteger(offset) || offset >= matched.length || offset % PAGE_SIZE !== 0) throw new Error();
    } catch { throw Object.assign(new Error("Capability page expired or the authorized catalog changed; refresh the workspace."), { code: -32602 }); }
  }
  const capabilities = matched.slice(offset, offset + PAGE_SIZE).map(tool => ({ name: tool.name, title: text(tool.title) || tool.name,
    description: text(tool.description), category: category(tool), readOnly: tool.governance.permission === "read",
    callable: platformMcpToolIsCallable(tool, context),
    execution: tool.source.operationExecution ?? "sync", requiresConfirmation: Boolean(tool.governance.approvalRequired),
    requiredInputs: Array.isArray(tool.schema.inputSchema?.required) ? tool.schema.inputSchema.required : [] }));
  const nextCursor = offset + PAGE_SIZE < matched.length ? cursorCodec.encode(binding, String(offset + PAGE_SIZE)) : null;
  return { capabilities, capabilityTotal: tools.length, capabilitiesTruncated: Boolean(nextCursor),
    capabilityPage: { limit: PAGE_SIZE, start: capabilities.length ? offset + 1 : 0, end: offset + capabilities.length, matchedTotal: matched.length, nextCursor } };
}
