import type { WorkflowDraftDefinition } from "./workflow_definition.js";

/** Bound JSON and editor envelope without requiring a completed executable graph. */
export function normalizeWorkflowDraft(value: unknown): WorkflowDraftDefinition | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  const allowed = ["schemaVersion", "id", "projectId", "title", "entryNodeId", "nodes", "edges"];
  if (Object.keys(candidate).some(key => !allowed.includes(key)) || candidate.schemaVersion !== 1) return null;
  if (typeof candidate.id !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(candidate.id)) return null;
  for (const [key, max] of [["projectId", 512], ["title", 200]] as const) {
    const text = candidate[key];
    if (typeof text !== "string" || !text.trim() || text !== text.trim() || text.length > max) return null;
  }
  if (typeof candidate.entryNodeId !== "string" || candidate.entryNodeId.length > 128) return null;
  if (!Array.isArray(candidate.nodes) || candidate.nodes.length > 200 || !Array.isArray(candidate.edges) || candidate.edges.length > 400) return null;
  let visited = 0, bytes = 0;
  const ancestors = new Set<object>();
  function json(item: unknown, depth: number): boolean {
    if (++visited > 50_000 || depth > 32) return false;
    if (typeof item === "string") { bytes += Buffer.byteLength(item, "utf8"); return bytes <= 2_000_000; }
    if (item === null || typeof item === "boolean") return true;
    if (typeof item === "number") return Number.isFinite(item);
    if (!item || typeof item !== "object" || ancestors.has(item)) return false;
    if (!Array.isArray(item) && Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null) return false;
    ancestors.add(item);
    const valid = Array.isArray(item)
      ? [...item].every(child => json(child, depth + 1))
      : Object.entries(item).every(([key, child]) => json(key, depth + 1) && json(child, depth + 1));
    ancestors.delete(item);
    return valid;
  }
  if (!json(value, 0)) return null;
  const serialized = JSON.stringify(value);
  if (Buffer.byteLength(serialized, "utf8") > 2_000_000) return null;
  return JSON.parse(serialized) as WorkflowDraftDefinition;
}
