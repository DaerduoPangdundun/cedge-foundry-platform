import type {Transport} from "@modelcontextprotocol/client";
import {McpOutboundError, outboundBoundedJson} from "./mcp_outbound_contract.js";

type Walk = {pages: number; cursors: Set<string>; names: Set<string>; tools: unknown[]};
type Pending = {walk: Walk; cursor?: string};
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const deny = (code = "mcp_outbound_catalog_cursor", status = 502): never => {throw new McpOutboundError(code, "Remote MCP catalog is incomplete or exceeds its bound.", status);};

/** Install after SDK connect: inspect public transport messages before listTools auto-aggregation can erase a cursor.
 * The SDK still owns protocol validation, header metadata filtering, cache population and output validation. */
export function guardMcpOutboundCatalog(transport: Transport, onRejected: (error: McpOutboundError) => void): void {
  const send = transport.send.bind(transport), receive = transport.onmessage;
  const pending = new Map<string | number, Pending>();
  let active: Walk | undefined, rejected = false;
  transport.send = async (message, options) => {
    if (rejected) return deny();
    let id: string | number | undefined;
    if ("method" in message && message.method === "tools/list" && "id" in message) {
      const cursor = record(message.params) ? message.params.cursor : undefined;
      if (cursor !== undefined && typeof cursor !== "string") return deny();
      if (cursor === undefined) active = {pages: 0, cursors: new Set(), names: new Set(), tools: []};
      if (!active) return deny();
      id = message.id;
      pending.set(id, {walk: active, ...(cursor !== undefined ? {cursor} : {})});
    }
    try {await send(message, options);} catch (error) {if (id !== undefined) pending.delete(id); throw error;}
  };
  transport.onmessage = (message, extra) => {
    if (rejected) return;
    // Peer requests have their own ID namespace and must not consume a pending client response.
    const id = ("result" in message || "error" in message) && "id" in message ? message.id : undefined;
    const request = id !== undefined && id !== null ? pending.get(id) : undefined;
    if (request) {
      pending.delete(id!);
      if ("result" in message) {
        try {
          const page = outboundBoundedJson(message.result, 512 * 1024), walk = request.walk;
          if (!record(page) || !Array.isArray(page.tools)) return deny("mcp_outbound_catalog_invalid");
          const next = page.nextCursor;
          if (next !== undefined && (typeof next !== "string" || next === request.cursor || walk.cursors.has(next))) return deny();
          walk.pages++;
          if (walk.pages > 64 || walk.pages === 64 && next !== undefined) return deny("mcp_outbound_catalog_limit", 413);
          for (const tool of page.tools) {
            if (!record(tool) || typeof tool.name !== "string") return deny("mcp_outbound_catalog_invalid");
            if (walk.names.has(tool.name) || walk.tools.length >= 200) return deny("mcp_outbound_catalog_limit", 413);
            walk.names.add(tool.name); walk.tools.push(tool);
          }
          outboundBoundedJson(walk.tools, 512 * 1024);
          if (typeof next === "string") walk.cursors.add(next);
        } catch (error) {
          rejected = true; pending.clear();
          // Abort the owned exchange; throwing from this async transport callback would escape the caller's catch.
          onRejected(error instanceof McpOutboundError ? error : new McpOutboundError("mcp_outbound_catalog_invalid", undefined, 502));
          return;
        }
      }
    }
    receive?.(message, extra);
  };
}
