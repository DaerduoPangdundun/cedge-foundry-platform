import type { WorkflowDraftDefinition, WorkflowNode, WorkflowScalar, WorkflowValueRef } from "#shared/workflow-orchestration";
export const workflowKinds = ["operation", "agent", "logic", "condition", "approval", "end"] as const;
export type WorkflowKind = typeof workflowKinds[number];
export const workflowObject = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
export const workflowText = (value: unknown): string => typeof value === "string" ? value : "";
// Incomplete numeric text belongs to an invalid draft, never to an executable scalar.
// A JSON-safe marker preserves edits across node selection, save and draft recovery.
export type WorkflowNumberDraft = { $workflowNumberInput: string };
export type WorkflowEditableScalar = WorkflowScalar | WorkflowNumberDraft;
export type WorkflowEditableValueRef = Exclude<WorkflowValueRef, { source: "literal" }> | { source: "literal"; value: WorkflowEditableScalar };
export const workflowNumberDraft = (value: unknown): value is WorkflowNumberDraft => {
  const row = workflowObject(value);
  return Object.keys(row).length === 1 && typeof row.$workflowNumberInput === "string";
};
export const workflowScalar = (value: unknown): WorkflowEditableScalar => workflowNumberDraft(value) || typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value)) ? value : null;
export function workflowNumberFromText(text: string): number | WorkflowNumberDraft {
  const number = Number(text);
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) && Number.isFinite(number) ? number : { $workflowNumberInput: text };
}
export function workflowKind(value: unknown): WorkflowKind | null {
  const kind = workflowObject(value).kind;
  return workflowKinds.includes(kind as WorkflowKind) ? kind as WorkflowKind : null;
}
export function createWorkflowNode(kind: WorkflowKind, label: string, id: string): WorkflowNode {
  const base = { id, label };
  if (kind === "agent" || kind === "logic") return { ...base, kind, resourceId: "", version: "", inputs: {} };
  if (kind === "operation") return { ...base, kind, operation: { operationId: "", apiName: "", version: "", owner: { kind: "platform", id: "", version: "" }, contractDigest: "" },
    target: { kind: "project_resource", resourceId: "", resourceType: "upload-files" }, requestPins: {}, inputs: {}, output: { kind: "png_window", offset: 0, limit: 131072 } };
  if (kind === "condition") return { ...base, kind, left: { source: "input", path: [] }, operator: "eq", right: true };
  if (kind === "approval") return { ...base, kind, reviewerRoleIds: [], allowRequesterReview: false };
  return { ...base, kind, outcome: "completed" };
}
export function workflowUniqueNodeLabel(draft: WorkflowDraftDefinition, label: string): string {
  const labels = new Set(draft.nodes.map(node => workflowText(workflowObject(node).label).trim().toLocaleLowerCase()));
  const base = label.trim().slice(0, 200);
  let candidate = base, number = 2;
  while (labels.has(candidate.toLocaleLowerCase())) {
    const suffix = ` ${number++}`;
    candidate = `${base.slice(0, 200 - suffix.length)}${suffix}`;
  }
  return candidate;
}
export function workflowOutcomes(kind: WorkflowKind | null): string[] {
  return kind === "condition" ? ["true", "false"] : kind === "approval" ? ["approved", "rejected"] : kind === "end" || !kind ? [] : ["success", "failure"];
}
/** A target that already reaches this source would close a cycle. */
export function workflowBlockedDestinations(draft: WorkflowDraftDefinition, source: string): Set<string> {
  const parents = new Map(draft.nodes.map(raw => [workflowText(workflowObject(raw).id), new Set<string>()]));
  for (const raw of draft.edges) {
    const edge = workflowObject(raw), from = workflowText(edge.from), to = workflowText(edge.to);
    if (parents.has(from) && parents.has(to)) parents.get(to)!.add(from);
  }
  const blocked = new Set<string>(), pending = [source];
  while (pending.length) {
    const id = pending.pop()!;
    if (blocked.has(id)) continue;
    blocked.add(id); pending.push(...(parents.get(id) ?? []));
  }
  return blocked;
}
export function setWorkflowDestination(draft: WorkflowDraftDefinition, from: string, outcome: string, to: string): WorkflowDraftDefinition {
  if (to && workflowBlockedDestinations(draft, from).has(to)) return draft;
  const edges = draft.edges.filter(edge => { const row = workflowObject(edge); return row.from !== from || row.outcome !== outcome; });
  return { ...draft, edges: to ? [...edges, { from, outcome, to }] : edges };
}
/** Insert on one explicit branch, preserving its existing continuation. */
export function insertWorkflowNode(draft: WorkflowDraftDefinition, from: string, outcome: string, node: WorkflowNode): WorkflowDraftDefinition {
  const sources = draft.nodes.map(workflowObject).filter(row => row.id === from);
  if (sources.length !== 1 || !workflowOutcomes(workflowKind(sources[0])).includes(outcome) || draft.nodes.length >= 200 || draft.edges.length >= 400 || !node.id || draft.nodes.some(raw => workflowObject(raw).id === node.id)) return draft;
  const existing = draft.edges.map(workflowObject).filter(edge => edge.from === from && edge.outcome === outcome);
  if (existing.length > 1) return draft;
  const target = workflowText(existing[0]?.to);
  if (existing.length && (!target || draft.nodes.filter(raw => workflowObject(raw).id === target).length !== 1 || node.kind === "end")) return draft;
  const next = setWorkflowDestination({ ...draft, nodes: [...draft.nodes, structuredClone(node)] }, from, outcome, node.id);
  if (!target) return next;
  const continuation = node.kind === "condition" ? "true" : node.kind === "approval" ? "approved" : "success";
  const connected = setWorkflowDestination(next, node.id, continuation, target);
  return connected === next ? draft : connected;
}
export function removeWorkflowNode(draft: WorkflowDraftDefinition, index: number): WorkflowDraftDefinition {
  const id = workflowText(workflowObject(draft.nodes[index]).id);
  return { ...draft, entryNodeId: draft.entryNodeId === id ? "" : draft.entryNodeId, nodes: draft.nodes.filter((_, current) => current !== index), edges: id ? draft.edges.filter(edge => { const row = workflowObject(edge); return row.from !== id && row.to !== id; }) : draft.edges };
}
export function workflowRef(value: unknown): WorkflowEditableValueRef {
  const ref = workflowObject(value);
  if (ref.source === "literal") return { source: "literal", value: workflowScalar(ref.value) };
  const path = Array.isArray(ref.path) ? ref.path.filter(part => typeof part === "string") : [];
  return ref.source === "step" ? { source: "step", nodeId: workflowText(ref.nodeId), path } : { source: "input", path };
}

/** Only outputs guaranteed to exist on every incoming path can be bound. */
export function workflowAvailableOutputSteps(draft: WorkflowDraftDefinition, targetId: string): Array<{ id: string; label: string }> {
  const nodes = draft.nodes.map(workflowObject);
  const ids = nodes.map(node => workflowText(node.id));
  if (ids.some(id => !id) || new Set(ids).size !== ids.length || !ids.includes(draft.entryNodeId)) return [];
  const parents = new Map(ids.map(id => [id, new Set<string>()]));
  const children = new Map(ids.map(id => [id, new Set<string>()]));
  for (const raw of draft.edges) {
    const edge = workflowObject(raw), from = workflowText(edge.from), to = workflowText(edge.to);
    if (!children.has(from) || !parents.has(to)) continue;
    children.get(from)!.add(to); parents.get(to)!.add(from);
  }
  const reached = new Set<string>(), pending = [draft.entryNodeId];
  while (pending.length) {
    const id = pending.pop()!;
    if (reached.has(id)) continue;
    reached.add(id); pending.push(...children.get(id)!);
  }
  if (!reached.has(targetId)) return [];
  const degree = new Map([...parents].map(([id, incoming]) => [id, incoming.size]));
  const queue = ids.filter(id => degree.get(id) === 0), dominators = new Map<string, Set<string>>();
  while (queue.length) {
    const id = queue.shift()!;
    const incoming = [...parents.get(id)!].map(parent => dominators.get(parent)!);
    const common = incoming.length ? new Set([...incoming[0]].filter(candidate => incoming.every(set => set.has(candidate)))) : new Set<string>();
    common.add(id); dominators.set(id, common);
    for (const child of children.get(id)!) {
      degree.set(child, degree.get(child)! - 1);
      if (degree.get(child) === 0) queue.push(child);
    }
  }
  if (dominators.size !== nodes.length) return [];
  return nodes.filter(node => node.id !== targetId && reached.has(String(node.id)) && dominators.get(targetId)?.has(String(node.id)) && (node.kind === "agent" || node.kind === "logic" || node.kind === "operation"))
    .map(node => ({ id: String(node.id), label: workflowText(node.label) || String(node.id) }));
}

/** Deterministic, non-overlapping columns; invalid cyclic drafts remain editable. */
export function workflowDiagramLayout(draft: WorkflowDraftDefinition) {
  const nodeWidth = 240, nodeHeight = 104, columnWidth = 440, rowHeight = 176;
  const nodes = draft.nodes.map(workflowObject);
  const ids = new Map(nodes.map((node, index) => [workflowText(node.id), index]));
  const rank = nodes.map(() => 0), degree = nodes.map(() => 0);
  const outgoing = nodes.map(() => new Set<number>());
  const parents: Array<Array<{ from: number; offset: number }>> = nodes.map(() => []);
  for (const raw of draft.edges) {
    const edge = workflowObject(raw), from = ids.get(workflowText(edge.from)), to = ids.get(workflowText(edge.to));
    if (from === undefined || to === undefined) continue;
    const outcomes = workflowOutcomes(workflowKind(nodes[from]));
    parents[to].push({ from, offset: (Math.max(0, outcomes.indexOf(workflowText(edge.outcome))) + 1) / (Math.max(1, outcomes.length) + 1) });
    if (outgoing[from].has(to)) continue;
    outgoing[from].add(to); degree[to]++;
  }
  const queue = degree.flatMap((count, index) => count === 0 ? [index] : []);
  while (queue.length) {
    const current = queue.shift()!;
    for (const next of outgoing[current]) { rank[next] = Math.max(rank[next], rank[current] + 1); if (--degree[next] === 0) queue.push(next); }
  }
  const columns = new Map<number, number[]>(), rowIndex = nodes.map(() => 0);
  nodes.forEach((_, index) => {
    const column = degree[index] ? 0 : rank[index];
    if (!columns.has(column)) columns.set(column, []);
    columns.get(column)!.push(index);
  });
  for (const column of [...columns.keys()].sort((a, b) => a - b)) {
    const indices = columns.get(column)!;
    // Preserve root order, then order each layer around its incoming branch positions.
    // Definition/node-array order stays untouched, including invalid cyclic drafts.
    if (column > 0) {
      const score = (index: number) => {
        const incoming = parents[index].filter(parent => !degree[parent.from] && rank[parent.from] < column);
        return incoming.length ? incoming.reduce((sum, parent) => sum + rowIndex[parent.from] + parent.offset, 0) / incoming.length : Number.POSITIVE_INFINITY;
      };
      indices.sort((a, b) => score(a) - score(b) || a - b);
    }
    indices.forEach((index, row) => { rowIndex[index] = row; });
  }
  const positions = nodes.map((_, index) => {
    const column = degree[index] ? 0 : rank[index];
    return { x: 40 + column * columnWidth, y: 48 + rowIndex[index] * rowHeight };
  });
  const edges = draft.edges.flatMap((raw, index) => {
    const edge = workflowObject(raw), from = ids.get(workflowText(edge.from)), to = ids.get(workflowText(edge.to));
    if (from === undefined || to === undefined) return [];
    const outcome = workflowText(edge.outcome);
    const target = positions[to], siblings = positions.filter(position => position.x === target.x);
    const above = siblings.filter(position => position.y < target.y).length, below = siblings.filter(position => position.y > target.y).length;
    const useLowerLane = below === above ? ["false", "rejected", "failure"].includes(outcome) : below < above;
    return [{ index, outcome, from, to, detour: target.x - positions[from].x !== columnWidth, below: useLowerLane }];
  });
  const topLanes = edges.filter(edge => edge.detour && !edge.below).length;
  for (const position of positions) position.y += topLanes * 34;
  const bottom = Math.max(0, ...positions.map(position => position.y + nodeHeight));
  const band = (edge: (typeof edges)[number]) => edge.detour ? edge.below ? 2 : 0 : 1;
  const incoming = nodes.map((_, index) => edges.filter(edge => edge.to === index).sort((a, b) => {
    return band(a) - band(b) || positions[a.from].y - positions[b.from].y || a.index - b.index;
  }));
  const departures = nodes.map((node, index) => edges.filter(edge => edge.from === index).sort((a, b) => {
    const outcomes = workflowOutcomes(workflowKind(node));
    return band(a) - band(b) || outcomes.indexOf(a.outcome) - outcomes.indexOf(b.outcome) || a.index - b.index;
  }));
  let topLane = 0, bottomLane = 0;
  const routes = edges.map(edge => {
    const start = positions[edge.from], end = positions[edge.to];
    const sourceEdges = departures[edge.from], slot = sourceEdges.indexOf(edge);
    const x1 = start.x + nodeWidth, y1 = start.y + nodeHeight * (slot + 1) / (sourceEdges.length + 1), x2 = end.x;
    const targetEdges = incoming[edge.to], targetSlot = targetEdges.indexOf(edge);
    const y2 = end.y + (targetEdges.length === 1 ? nodeHeight / 2 : 24 + targetSlot * (nodeHeight - 48) / (targetEdges.length - 1));
    const ports = { startX: x1, startY: y1, endX: x2, endY: y2 };
    if (!edge.detour) return { ...edge, ...ports, path: `M${x1},${y1} L${x1 + 140},${y1} C${x1 + 164},${y1} ${x2 - 36},${y2} ${x2},${y2}`, labelX: x1 + 72, labelY: y1 - 12 };
    // Use the nearest outer lane and matching ports at both ends of a skip/back edge.
    const lane = edge.below ? bottom + 44 + bottomLane++ * 34 : 26 + topLane++ * 34;
    const points = [[x1, y1], [x1 + 28, y1], [x1 + 28, lane], [x2 - 28, lane], [x2 - 28, y2], [x2, y2]];
    let path = `M${x1},${y1}`;
    for (let index = 1; index < points.length - 1; index++) {
      const [px, py] = points[index - 1], [x, y] = points[index], [nx, ny] = points[index + 1];
      const before = Math.hypot(x - px, y - py), after = Math.hypot(nx - x, ny - y), radius = Math.min(10, before / 2, after / 2);
      if (!before || !after) continue;
      path += ` L${x - (x - px) / before * radius},${y - (y - py) / before * radius} Q${x},${y} ${x + (nx - x) / after * radius},${y + (ny - y) / after * radius}`;
    }
    return { ...edge, ...ports, path: `${path} L${x2},${y2}`, labelX: (x1 + x2) / 2, labelY: lane - 12 };
  });
  return { positions, routes, nodeWidth, nodeHeight, width: Math.max(620, ...positions.map(position => position.x + nodeWidth + 48)), height: Math.max(360, bottom + 48 + bottomLane * 34), ids };
}
