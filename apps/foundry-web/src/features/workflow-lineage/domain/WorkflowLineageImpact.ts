import type { WorkflowLineageEdge, WorkflowLineageNode } from "#shared/workflow-lineage";
import { isRelationshipOverlayEdge } from "./WorkflowLineageCoreModel";

/** Traverse dependency contracts, not manually drawn relationships or canvas visibility. */
export function workflowLineageImpact(
  nodes: readonly WorkflowLineageNode[],
  edges: readonly WorkflowLineageEdge[],
  seeds: readonly string[],
  direction: "upstream" | "downstream"
): Array<{ node: WorkflowLineageNode; distance: number }> {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const adjacent = new Map<string, Set<string>>();
  for (const edge of edges) {
    if (isRelationshipOverlayEdge(edge) || !byId.has(edge.from) || !byId.has(edge.to)) continue;
    const [from, to] = direction === "upstream" ? [edge.to, edge.from] : [edge.from, edge.to];
    const neighbors = adjacent.get(from) ?? new Set<string>();
    neighbors.add(to);
    adjacent.set(from, neighbors);
  }
  const distances = new Map(seeds.filter(id => byId.has(id)).map(id => [id, 0]));
  const queue = [...distances.keys()];
  for (let index = 0; index < queue.length; index += 1) {
    const id = queue[index];
    for (const next of adjacent.get(id) ?? []) {
      if (distances.has(next)) continue;
      distances.set(next, distances.get(id)! + 1);
      queue.push(next);
    }
  }
  return [...distances].filter(([, distance]) => distance > 0)
    .map(([id, distance]) => ({ node: byId.get(id)!, distance }))
    .sort((a, b) => a.distance - b.distance || a.node.label.localeCompare(b.node.label) || a.node.id.localeCompare(b.node.id));
}

export function workflowLineageResourceContext(nodes: readonly WorkflowLineageNode[], edges: readonly WorkflowLineageEdge[], id: string): Set<string> {
  if (!nodes.some(node => node.id === id)) return new Set();
  return new Set([id, ...["upstream", "downstream"].flatMap(direction =>
    workflowLineageImpact(nodes, edges, [id], direction as "upstream" | "downstream").map(item => item.node.id))]);
}

export function workflowLineageFlowEdgeIds(edges: readonly WorkflowLineageEdge[], seedIds: readonly string[]): Set<string> {
  const traced = new Set<string>();
  if (!seedIds.length) return traced;

  const dependencies = edges.filter(edge => !edge.objectLink && !isRelationshipOverlayEdge(edge));
  for (const direction of ["from", "to"] as const) {
    const nextNode = direction === "from" ? "to" : "from";
    const byNode = new Map<string, WorkflowLineageEdge[]>();
    for (const edge of dependencies) {
      const neighbors = byNode.get(edge[direction]);
      if (neighbors) neighbors.push(edge);
      else byNode.set(edge[direction], [edge]);
    }

    const visited = new Set(seedIds);
    const queue = [...visited];
    for (let index = 0; index < queue.length; index += 1) {
      for (const edge of byNode.get(queue[index]!) ?? []) {
        traced.add(edge.id);
        const next = edge[nextNode];
        if (visited.has(next)) continue;
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return traced;
}
