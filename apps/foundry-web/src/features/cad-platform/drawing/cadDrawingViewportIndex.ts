import type {CadDrawingEntity, CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingBounds} from './cadDrawingGeometry';

type Bounds = {minX: number; minY: number; maxX: number; maxY: number};
type Entry = {entity: CadDrawingEntity; order: number};
type BoundedEntry = Entry & Bounds;
type Node = Bounds & ({entries: BoundedEntry[]} | {left: Node; right: Node});

const overlaps = (a: Bounds, b: Bounds) => a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
const contains = (outer: Bounds, inner: Bounds) => outer.minX <= inner.minX && outer.minY <= inner.minY && outer.maxX >= inner.maxX && outer.maxY >= inner.maxY;

function boundsBetween(a: CadDrawingPoint, b: CadDrawingPoint): Bounds {
  // Retain contact near the boundaries of floating-point arc and stroke tests.
  const pad = 128 * Number.EPSILON * Math.max(1, Math.abs(a[0]), Math.abs(a[1]), Math.abs(b[0]), Math.abs(b[1]));
  return {minX: Math.min(a[0], b[0]) - pad, minY: Math.min(a[1], b[1]) - pad,
    maxX: Math.max(a[0], b[0]) + pad, maxY: Math.max(a[1], b[1]) + pad};
}

function entityBounds(entity: CadDrawingEntity): Bounds | undefined {
  // The browser's font can paint beyond the CAD text quad.
  if (entity.kind === 'text') return;
  if (entity.kind === 'line') return boundsBetween(entity.start, entity.end);
  if (entity.kind === 'point') return boundsBetween(entity.position, entity.position);
  if (entity.kind === 'arc' || entity.kind === 'circle') {
    const {center: [x, y], radius} = entity;
    return boundsBetween([x - radius, y - radius], [x + radius, y + radius]);
  }
  const bounds = cadDrawingBounds([entity]);
  if (bounds) return boundsBetween(bounds.min, bounds.max);
}

function build(entries: BoundedEntry[]): Node {
  const bounds: Bounds = {minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity};
  for (const entry of entries) {
    bounds.minX = Math.min(bounds.minX, entry.minX);
    bounds.minY = Math.min(bounds.minY, entry.minY);
    bounds.maxX = Math.max(bounds.maxX, entry.maxX);
    bounds.maxY = Math.max(bounds.maxY, entry.maxY);
  }
  if (entries.length <= 16) return {...bounds, entries};
  const alongX = bounds.maxX - bounds.minX >= bounds.maxY - bounds.minY;
  entries.sort(alongX
    ? (a, b) => a.minX / 2 + a.maxX / 2 - (b.minX / 2 + b.maxX / 2)
    : (a, b) => a.minY / 2 + a.maxY / 2 - (b.minY / 2 + b.maxY / 2));
  const middle = Math.floor(entries.length / 2);
  return {...bounds, left: build(entries.slice(0, middle)), right: build(entries.slice(middle))};
}

function collect(node: Node, query: Bounds, matches: Entry[]) {
  if (!overlaps(node, query)) return;
  if ('entries' in node) {
    for (const entry of node.entries) if (overlaps(entry, query)) matches.push(entry);
    return;
  }
  collect(node.left, query, matches);
  collect(node.right, query, matches);
}

/** Conservative candidates in document order. Selection still runs exact geometry tests. */
export function createCadDrawingViewportIndex(entities: readonly CadDrawingEntity[]) {
  const byId = new Map<string, Entry>();
  const unbounded: Entry[] = [], bounded: BoundedEntry[] = [];
  entities.forEach((entity, order) => {
    const entry = {entity, order};
    byId.set(entity.id, entry);
    let bounds: Bounds | undefined;
    try { bounds = entityBounds(entity); } catch { /* Keep unsupported bounds in the candidate set. */ }
    if (bounds && Object.values(bounds).every(Number.isFinite)) bounded.push({...entry, ...bounds});
    else unbounded.push(entry);
  });
  const root = bounded.length ? build(bounded) : undefined;

  return {
    query(a: CadDrawingPoint, b: CadDrawingPoint, retainIds?: Iterable<string>): readonly CadDrawingEntity[] {
      const query = boundsBetween(a, b);
      if (!root || !Object.values(query).every(Number.isFinite) || contains(query, root)) return entities;
      const matches = [...unbounded];
      collect(root, query, matches);
      if (retainIds) {
        const included = new Set(matches.map(entry => entry.order));
        for (const id of retainIds) {
          const entry = byId.get(id);
          if (entry && !included.has(entry.order)) {
            matches.push(entry);
            included.add(entry.order);
          }
        }
      }
      return matches.sort((a, b) => a.order - b.order).map(entry => entry.entity);
    },
  };
}
