import type { CadView } from "./CadViewerRenderPolicy";

export type CadIndexedBounds = [number, number, number, number];
type Entry<T> = { value: T; order: number; bounds: CadIndexedBounds };
type Node<T> = { bounds: CadIndexedBounds; entries?: Entry<T>[]; children?: Node<T>[] };
export type CadSpatialQuery<T> = { items: T[]; testedEntries: number; visitedNodes: number };

function valid(bounds: CadIndexedBounds | null): bounds is CadIndexedBounds {
  return Boolean(bounds?.every(Number.isFinite) && bounds[0] <= bounds[2] && bounds[1] <= bounds[3]);
}
function overlaps(a: CadIndexedBounds, b: CadIndexedBounds): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}
function envelope(items: { bounds: CadIndexedBounds }[]): CadIndexedBounds {
  const result: CadIndexedBounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { bounds } of items) {
    result[0] = Math.min(result[0], bounds[0]); result[1] = Math.min(result[1], bounds[1]);
    result[2] = Math.max(result[2], bounds[2]); result[3] = Math.max(result[3], bounds[3]);
  }
  return result;
}

/** Pack spatially adjacent entries once; camera changes query the cached tree. */
function pack<T extends { bounds: CadIndexedBounds }>(items: T[], capacity: number): T[][] {
  const sliceSize = Math.ceil(Math.sqrt(Math.ceil(items.length / capacity))) * capacity;
  items.sort((a, b) => (a.bounds[0] / 2 + a.bounds[2] / 2) - (b.bounds[0] / 2 + b.bounds[2] / 2));
  const groups: T[][] = [];
  for (let start = 0; start < items.length; start += sliceSize) {
    const slice = items.slice(start, start + sliceSize);
    slice.sort((a, b) => (a.bounds[1] / 2 + a.bounds[3] / 2) - (b.bounds[1] / 2 + b.bounds[3] / 2));
    for (let index = 0; index < slice.length; index += capacity) groups.push(slice.slice(index, index + capacity));
  }
  return groups;
}

export function createCadSpatialIndex<T extends { bounds: CadIndexedBounds | null }>(items: readonly T[]) {
  const entries: Entry<T>[] = [];
  items.forEach((value, order) => { if (valid(value.bounds)) entries.push({ value, order, bounds: value.bounds }); });
  const ordered = entries.map(entry => entry.value);
  let nodes: Node<T>[] = pack(entries, 16).map(group => ({ bounds: envelope(group), entries: group }));
  while (nodes.length > 1) nodes = pack(nodes, 8).map(children => ({ bounds: envelope(children), children }));
  const root = nodes[0];
  return {
    size: entries.length,
    query(bounds: CadIndexedBounds): CadSpatialQuery<T> {
      const matches: Entry<T>[] = [];
      let testedEntries = 0, visitedNodes = 0;
      if (!valid(bounds) || !root) return { items: [], testedEntries, visitedNodes };
      if (bounds[0] <= root.bounds[0] && bounds[1] <= root.bounds[1] && bounds[2] >= root.bounds[2] && bounds[3] >= root.bounds[3])
        return { items: ordered, testedEntries: 0, visitedNodes: 1 };
      const pending = [root];
      while (pending.length) {
        const node = pending.pop()!; visitedNodes += 1;
        if (!overlaps(node.bounds, bounds)) continue;
        if (node.children) pending.push(...node.children);
        else for (const entry of node.entries!) {
          testedEntries += 1;
          if (overlaps(entry.bounds, bounds)) matches.push(entry);
        }
      }
      // Spatial traversal must not change painter order or the source instance selected on a click.
      matches.sort((a, b) => a.order - b.order);
      return { items: matches.map(entry => entry.value), testedEntries, visitedNodes };
    }
  };
}

export function cadViewportWorldBounds(view: CadView, width: number, height: number, padding = 0): CadIndexedBounds {
  return [(-padding - view.x) / view.scale, (view.y - height - padding) / view.scale,
    (width + padding - view.x) / view.scale, (view.y + padding) / view.scale];
}

/** Keep camera movement within a modest cached margin without allocating an unbounded bitmap. */
export function cadViewportPadding(width: number, height: number, enabled: boolean) {
  return enabled ? { x: Math.min(256, Math.ceil(width / 3)), y: Math.min(256, Math.ceil(height / 3)) } : { x: 0, y: 0 };
}
