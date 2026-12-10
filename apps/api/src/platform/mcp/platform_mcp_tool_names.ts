import { createHash } from "node:crypto";
import type { McpToolSurfaceRecord } from "#shared/mcp";

const MAX_TOOL_NAME_LENGTH = 128;

/** Public names depend only on source identity, never titles or the current catalog's members. */
export function uniqueMcpToolNames(tools: McpToolSurfaceRecord[]): McpToolSurfaceRecord[] {
  const identities = new Set<string>();
  const names = new Set<string>();
  return tools.map((tool) => {
    const binding = tool.projectBinding ?? tool.source.projectBinding;
    const identity = JSON.stringify([
      tool.kind, tool.source.kind, tool.source.id,
      binding?.projectId ?? null, binding?.resourceId ?? null, binding?.resourceType ?? null
    ]);
    if (identities.has(identity)) throw new Error(`Duplicate MCP tool source: ${tool.id}`);
    identities.add(identity);
    const suffix = createHash("sha256").update(identity).digest("hex").slice(0, 24);
    const prefix = {
      ontology_object_query: "ontology.query", ontology_action: "ontology.action",
      logic_function: "logic.function", agent_function: "agent.function", runtime_tool: "runtime.tool", platform_operation: "operation"
    }[tool.kind];
    const base = `${prefix}.${tool.source.id.replace(/[^A-Za-z0-9_.-]+/g, "_") || "tool"}`;
    const name = ((tool.kind === "runtime_tool" && !binding) || tool.kind === "platform_operation") && validName(tool.source.id)
      ? tool.source.id
      : `${base.slice(0, MAX_TOOL_NAME_LENGTH - suffix.length - 1)}.${suffix}`;
    if (names.has(name)) throw new Error(`Duplicate MCP tool name: ${name}`);
    names.add(name);
    const oldIdentity = JSON.stringify([tool.kind, tool.source.kind, tool.source.id, binding?.projectId ?? null]);
    const oldSuffix = createHash("sha256").update(oldIdentity).digest("hex").slice(0, 24);
    const oldBase = tool.name.replace(/[^A-Za-z0-9_.-]+/g, "_") || "tool";
    const oldCollisionName = `${oldBase.slice(0, MAX_TOOL_NAME_LENGTH - oldSuffix.length - 1)}.${oldSuffix}`;
    const aliases = [...new Set([...(tool.aliases ?? []), ...(tool.name !== name ? [tool.name, oldCollisionName] : [])])]
      .filter((alias) => alias !== name && validName(alias));
    return { ...tool, name, ...(aliases.length ? { aliases } : {}) };
  });
}

function validName(name: string): boolean {
  return name.length > 0 && name.length <= MAX_TOOL_NAME_LENGTH && /^[A-Za-z0-9_.-]+$/.test(name);
}
