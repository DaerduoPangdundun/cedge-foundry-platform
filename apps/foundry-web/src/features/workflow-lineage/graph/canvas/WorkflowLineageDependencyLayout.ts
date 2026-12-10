import type { WorkflowLineageEdge, WorkflowLineageNode } from "#shared/workflow-lineage";

/** Lay out the displayed relationships; the result does not imply execution order. */
export function workflowLineageDependencyPositions(
  nodes: readonly WorkflowLineageNode[],
  edges: readonly Pick<WorkflowLineageEdge, "from" | "to">[],
  dimensions: { width: number; height: number },
  clusterStatus = false
): Record<string, { x: number; y: number }> | null {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const ids = [...byId.keys()].sort();
  const outgoing = new Map(ids.map(id => [id, new Set<string>()]));
  const incoming = new Map(ids.map(id => [id, new Set<string>()]));
  let count = 0;
  for (const { from, to } of edges) {
    if (from === to || !byId.has(from) || !byId.has(to) || outgoing.get(from)!.has(to)) continue;
    outgoing.get(from)!.add(to);
    incoming.get(to)!.add(from);
    count++;
  }
  if (!count) return null;

  // Condense strongly connected components before assigning ranks. Cycles
  // stay together instead of pushing every connected node indefinitely right.
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: string[][] = [];
  function visit(id: string) {
    index.set(id, index.size);
    low.set(id, index.get(id)!);
    stack.push(id);
    onStack.add(id);
    for (const next of [...outgoing.get(id)!].sort()) {
      if (!index.has(next)) {
        visit(next);
        low.set(id, Math.min(low.get(id)!, low.get(next)!));
      } else if (onStack.has(next)) low.set(id, Math.min(low.get(id)!, index.get(next)!));
    }
    if (low.get(id) !== index.get(id)) return;
    const component: string[] = [];
    let member: string;
    do {
      member = stack.pop()!;
      onStack.delete(member);
      component.push(member);
    } while (member !== id);
    components.push(component.sort());
  }
  for (const id of ids) if (!index.has(id)) visit(id);
  const componentById = new Map(components.flatMap((group, component) => group.map(id => [id, component] as const)));
  const nextComponents = components.map(() => new Set<number>());
  const indegree = components.map(() => 0);
  for (const id of ids) for (const next of outgoing.get(id)!) {
    const from = componentById.get(id)!;
    const to = componentById.get(next)!;
    if (from === to || nextComponents[from].has(to)) continue;
    nextComponents[from].add(to);
    indegree[to]++;
  }
  const rank = components.map(() => 0);
  const queue = components.flatMap((_, component) => indegree[component] === 0 ? [component] : []);
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const from = queue[cursor];
    for (const to of nextComponents[from]) {
      rank[to] = Math.max(rank[to], rank[from] + 1);
      if (--indegree[to] === 0) queue.push(to);
    }
  }
  const columns: string[][] = Array.from({ length: Math.max(...rank) + 1 }, () => []);
  for (const id of ids) columns[rank[componentById.get(id)!]].push(id);
  const order = new Map<string, number>();
  function remember(column: string[]) {
    column.forEach((id, position) => order.set(id, (position + 0.5) / column.length));
  }
  columns.forEach(remember);
  const statusOrder = { ready: 0, partial: 1, blocked: 2, draft: 3 };
  function sweep(forward: boolean) {
    const indices = columns.map((_, column) => column);
    if (!forward) indices.reverse();
    for (const column of indices) {
      const neighbors = forward ? incoming : outgoing;
      const scores = new Map(columns[column].map(id => {
        const adjacent = [...neighbors.get(id)!].filter(next => rank[componentById.get(next)!] !== column).sort();
        return [id, adjacent.length ? adjacent.reduce((sum, next) => sum + order.get(next)!, 0) / adjacent.length : order.get(id)!];
      }));
      columns[column].sort((a, b) => (
        (clusterStatus ? statusOrder[byId.get(a)!.status] - statusOrder[byId.get(b)!.status] : 0)
        || scores.get(a)! - scores.get(b)!
        || a.localeCompare(b)
      ));
      remember(columns[column]);
    }
  }
  for (let pass = 0; pass < 3; pass++) { sweep(true); sweep(false); }
  const rowHeight = dimensions.height + 40;
  const largestColumn = Math.max(...columns.map(column => column.length));
  return Object.fromEntries(columns.flatMap((column, level) => column.map((id, row) => [id, {
    x: 54 + level * (dimensions.width + 112),
    y: 54 + ((largestColumn - column.length) / 2 + row) * rowHeight
  }])));
}
