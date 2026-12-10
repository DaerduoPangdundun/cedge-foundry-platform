import type { WorkflowDefinition, WorkflowValueRef } from "#shared/workflow-orchestration";
import { workflowNumberFromText } from "./WorkflowEditorModel";

export interface WorkflowRunInputField { name: string; type: "number" | "boolean" | "string"; required?: boolean }
export interface WorkflowPendingInput { value: string; raw: Record<string, string>; preservedEmptyText: string[] }
/** Object field order is insignificant to the execution API; array order and scalar types are significant. */
export function workflowRunRequestFingerprint(projectId: string, workflowId: string, version: number, input: unknown): string {
  return JSON.stringify([projectId, workflowId, version, input], (_key, value: unknown) => value !== null && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)) : value);
}
export function parseWorkflowRunInput(json: string): unknown {
  const value: unknown = JSON.parse(json), pending = [value];
  while (pending.length) {
    const current = pending.pop();
    if (typeof current === "number" && !Number.isFinite(current)) throw new Error("non_finite_input");
    if (current !== null && typeof current === "object") for (const child of Object.values(current)) pending.push(child);
  }
  return value;
}
/** Only use a simple form when every input reference has an unambiguous scalar type. */
export function workflowRunInputFields(definition: WorkflowDefinition, input?: unknown): WorkflowRunInputField[] | null {
  const reads: WorkflowValueRef[] = [], types = new Map<string, WorkflowRunInputField["type"]>();
  let ambiguous = false;
  const key = (ref: WorkflowValueRef) => ref.source === "input" && ref.path.length === 1 && !["__proto__", "constructor", "prototype"].includes(ref.path[0]) ? ref.path[0] : null;
  function register(name: string, type: WorkflowRunInputField["type"]) {
    if (types.has(name) && types.get(name) !== type) ambiguous = true;
    types.set(name, type);
  }
  for (const node of definition.nodes) {
    if (node.kind === "agent" || node.kind === "logic" || node.kind === "operation") reads.push(...Object.values(node.inputs));
    if (node.kind === "agent") for (const ref of Object.values(node.inputs)) {
      if (ref.source !== "input") continue;
      const name = key(ref);
      if (!name) ambiguous = true; else register(name, "string");
    }
    if (node.kind !== "condition") continue;
    reads.push(node.left);
    if (node.left.source !== "input") continue;
    const name = key(node.left), type = typeof node.right;
    if (!name || (type !== "number" && type !== "boolean" && type !== "string")) { ambiguous = true; continue; }
    register(name, type);
  }
  if (ambiguous || types.size > 50 || reads.some(ref => ref.source === "input" && (!key(ref) || !types.has(key(ref)!)))) return null;
  const required = workflowRequiredInputNames(definition, [...types.keys()], input);
  return [...types].map(([name, type]) => ({ name, type, ...(required.has(name) ? { required: true } : {}) }));
}

function knownConditionOutcome(node: Extract<WorkflowDefinition["nodes"][number], { kind: "condition" }>, input: unknown): string | null {
  if (node.left.source === "step") return null;
  let left: unknown = node.left.source === "literal" ? node.left.value : input;
  if (node.left.source === "input") for (const key of node.left.path) {
    if (["__proto__", "prototype", "constructor"].includes(key) || !left || typeof left !== "object" || !Object.hasOwn(left, key)) return null;
    left = (left as Record<string, unknown>)[key];
  }
  if (left === undefined || left !== null && typeof left === "object" || typeof left === "number" && !Number.isFinite(left)) return null;
  // Match the runtime's strict scalar comparisons; unavailable step outputs remain unknown.
  if (node.operator === "eq") return String(left === node.right);
  if (node.operator === "neq") return String(left !== node.right);
  if (typeof left !== "number" || typeof node.right !== "number") return null;
  return String(node.operator === "gt" ? left > node.right : node.operator === "gte" ? left >= node.right : node.operator === "lt" ? left < node.right : left <= node.right);
}

/** A field is mandatory when every still-possible execution path reads it before finishing. */
function workflowRequiredInputNames(definition: WorkflowDefinition, names: string[], input: unknown): Set<string> {
  const nodes = new Map(definition.nodes.map(node => [node.id, node]));
  if (!nodes.has(definition.entryNodeId)) return new Set();
  const children = new Map(definition.nodes.map(node => [node.id, new Set<string>()]));
  for (const edge of Array.isArray(definition.edges) ? definition.edges : []) if (nodes.has(edge.from) && nodes.has(edge.to)) {
    const source = nodes.get(edge.from)!, outcome = source.kind === "condition" ? knownConditionOutcome(source, input) : null;
    if (outcome === null || outcome === edge.outcome) children.get(edge.from)!.add(edge.to);
  }
  const reads = new Map(definition.nodes.map(node => {
    const refs = node.kind === "agent" || node.kind === "logic" || node.kind === "operation" ? Object.values(node.inputs) : node.kind === "condition" ? [node.left] : [];
    return [node.id, new Set(refs.flatMap(ref => ref.source === "input" && ref.path.length === 1 ? [ref.path[0]] : []))];
  }));
  return new Set(names.filter(name => {
    const pending = [definition.entryNodeId], seen = new Set<string>();
    while (pending.length) {
      const id = pending.pop()!;
      if (seen.has(id) || reads.get(id)?.has(name)) continue;
      seen.add(id);
      const node = nodes.get(id), next = children.get(id);
      if (!node || node.kind === "end" || !next?.size) return false;
      pending.push(...next);
    }
    return true;
  }));
}

export function workflowGuidedInputCompatible(json: string, fields: WorkflowRunInputField[]): boolean {
  try {
    const value = parseWorkflowRunInput(json) as Record<string, unknown> | null;
    return value !== null && typeof value === "object" && !Array.isArray(value) && Object.keys(value).every(name => {
      const field = fields.find(field => field.name === name);
      return field && typeof value[name] === field.type && (field.type !== "number" || Number.isFinite(value[name]));
    });
  } catch { return false; }
}

export function workflowGuidedInput(fields: WorkflowRunInputField[], raw: Record<string, string>, preservedEmptyText: ReadonlySet<string> = new Set()) {
  const entries: Array<[string, number | boolean | string]> = [], invalid: string[] = [];
  for (const field of fields) {
    const text = raw[field.name] ?? "";
    if (text === "" && !(field.type === "string" && preservedEmptyText.has(field.name))) continue; // Preserve explicit JSON empty strings; untouched empty fields remain omitted.
    const value = field.type === "string" ? text : field.type === "number" ? workflowNumberFromText(text) : text === "true" ? true : text === "false" ? false : null;
    if (typeof value !== field.type) invalid.push(field.name); else entries.push([field.name, value as number | boolean | string]);
  }
  return { value: Object.fromEntries(entries), invalid };
}
