import type { CadCameraBounds } from "./CadViewerCamera";
import type { DrawItem } from "./CadViewerScene";

type Box = [number, number, number, number];
type Cell = { x: number; y: number; count: number; bounds: Box; group: number };
type Group = { count: number; bounds: Box };
type ViewItem = Pick<DrawItem, "bounds"> & Partial<Pick<DrawItem, "entity" | "ancestorInstances">>;
type Frame = { bounds: Box; hinted: boolean; logArea: number; count: number };
export type CadInitialDrawingView = {
  bounds: CadCameraBounds;
  focused: boolean;
  /** Counts refer to finite, bounded DrawItems, not engineering objects. */
  coveredItems: number;
  totalItems: number;
  excludedItems: number;
  reason: "full_scene" | "dominant_geometry" | "primary_drawing_region";
};

const MAX_SAMPLES = 4096;
const MAX_CELLS = 4096;
const MIN_ITEMS = 32;
const MIN_FRAMING_GAIN = 16;
const MIN_COVERAGE = .98;
const MAX_FRAMES = 64;

function valid(box: CadCameraBounds | null): box is CadCameraBounds {
  return box !== null && box.length === 4 && box.every(Number.isFinite)
    && box[2] >= box[0] && box[3] >= box[1]
    && Number.isFinite(box[2] - box[0]) && Number.isFinite(box[3] - box[1]);
}
const span = (box: CadCameraBounds) => Math.max(box[2] - box[0], box[3] - box[1]);
const copy = (box: CadCameraBounds): Box => [box[0], box[1], box[2], box[3]];
function include(box: Box, other: CadCameraBounds) {
  box[0] = Math.min(box[0], other[0]); box[1] = Math.min(box[1], other[1]);
  box[2] = Math.max(box[2], other[2]); box[3] = Math.max(box[3], other[3]);
}
const contains = (outer: CadCameraBounds, inner: CadCameraBounds) =>
  inner[0] >= outer[0] && inner[1] >= outer[1] && inner[2] <= outer[2] && inner[3] <= outer[3];
const key = (x: number, y: number) => `${x},${y}`;
const quantile = (values: number[], fraction: number) => values[Math.floor((values.length - 1) * fraction)]!;

function closedRectangle(primitive: unknown[]): boolean {
  const points = primitive[1];
  if (primitive[0] !== "P" || primitive[2] !== true || !Array.isArray(points)
    || (points.length !== 8 && points.length !== 10) || !points.every(Number.isFinite)) return false;
  const xs = [points[0], points[2], points[4], points[6]] as number[];
  const ys = [points[1], points[3], points[5], points[7]] as number[];
  const tolerance = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 1e-8;
  if (tolerance <= 0) return false;
  if (points.length === 10 && (Math.abs(points[8] - points[0]) > tolerance || Math.abs(points[9] - points[1]) > tolerance)) return false;
  let previousVertical: boolean | undefined;
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4, dx = Math.abs(xs[next]! - xs[i]!), dy = Math.abs(ys[next]! - ys[i]!);
    const vertical = dx <= tolerance && dy > tolerance, horizontal = dy <= tolerance && dx > tolerance;
    if ((!vertical && !horizontal) || vertical === previousVertical) return false;
    previousVertical = vertical;
  }
  return true;
}

const width = (box: CadCameraBounds) => box[2] - box[0];
const height = (box: CadCameraBounds) => box[3] - box[1];
const center = (box: CadCameraBounds, axis: 0 | 1) => box[axis] / 2 + box[axis + 2]! / 2;
const similarSize = (a: CadCameraBounds, b: CadCameraBounds) =>
  Math.abs(width(a) - width(b)) <= Math.max(width(a), width(b)) * .02
  && Math.abs(height(a) - height(b)) <= Math.max(height(a), height(b)) * .02;

/** Select a display working region from explicit frames, never a quantity scope. */
function primaryDrawingRegion(items: readonly ViewItem[], full: Box, totalItems: number): CadInitialDrawingView | null {
  const frames: Frame[] = [];
  for (const item of items) {
    const box = item.bounds;
    if (!valid(box) || !item.entity || !closedRectangle(item.entity[4])) continue;
    const w = width(box), h = height(box);
    if (w <= 0 || h <= 0 || span(full) / span(box) < 2) continue;
    const hinted = item.ancestorInstances?.some(instance =>
      /(?:^yct[-_]|图框|圖框|图幅|圖幅|(?:^|[-_ ])(?:drawing|sheet)[-_ ]?(?:frame|border)|(?:^|[-_ ])(?:frame|titleblock)(?:$|[-_ ]))/i.test(instance.blockName)) ?? false;
    const ratio = Math.max(w, h) / Math.min(w, h);
    // Standard sheet proportions alone require a repeated, separately placed peer.
    if (!hinted && Math.abs(ratio / Math.SQRT2 - 1) > .022) continue;
    const duplicate = frames.find(frame => frame.bounds.every((value, i) => Math.abs(value - box[i]!) <= Math.max(span(frame.bounds), span(box)) * .03));
    if (duplicate) {
      include(duplicate.bounds, box); duplicate.hinted ||= hinted;
      duplicate.logArea = Math.log(width(duplicate.bounds)) + Math.log(height(duplicate.bounds));
      continue;
    }
    frames.push({ bounds: copy(box), hinted, logArea: Math.log(w) + Math.log(h), count: 0 });
    // Fixed-size candidates avoid materializing the full source as a spatial tree.
    if (frames.length > MAX_FRAMES) {
      frames.sort((a, b) => b.logArea - a.logArea || Number(b.hinted) - Number(a.hinted));
      frames.pop();
    }
  }
  const eligible = frames.filter(frame => frame.hinted || frames.some(other => other !== frame
    && similarSize(frame.bounds, other.bounds)
    && Math.max(Math.abs(center(frame.bounds, 0) - center(other.bounds, 0)), Math.abs(center(frame.bounds, 1) - center(other.bounds, 1))) > span(frame.bounds) / 2));
  if (!eligible.length) return null;
  for (const item of items) if (valid(item.bounds)) {
    for (const frame of eligible) if (contains(frame.bounds, item.bounds)) frame.count++;
  }
  let primary = eligible[0]!, familyCount = -1;
  for (const frame of eligible) {
    const count = eligible.reduce((sum, other) => sum + (similarSize(frame.bounds, other.bounds) ? other.count : 0), 0);
    // A dense legend on one smaller sheet must not displace the principal
    // repeated drawing family containing the bulk of the source graphics.
    if (count > familyCount || (count === familyCount && frame.count > primary.count)) { primary = frame; familyCount = count; }
  }
  if (primary.count < MIN_ITEMS * 2) return null;

  // A local three-by-three sheet neighbourhood provides readable context. Far
  // independent sheets do not create an enormous empty initial viewport.
  const peers = eligible.filter(frame => similarSize(frame.bounds, primary.bounds));
  const spacing = (axis: 0 | 1): number => {
    const steps: number[] = [], size = axis === 0 ? width(primary.bounds) : height(primary.bounds);
    const perpendicular = axis === 0 ? height(primary.bounds) : width(primary.bounds);
    for (const frame of peers) {
      let nearest = Infinity;
      for (const other of peers) if (other !== frame) {
        const delta = Math.abs(center(frame.bounds, axis) - center(other.bounds, axis));
        const offset = Math.abs(center(frame.bounds, axis === 0 ? 1 : 0) - center(other.bounds, axis === 0 ? 1 : 0));
        if (delta >= size * .8 && delta <= size * 4 && offset <= perpendicular * .25) nearest = Math.min(nearest, delta);
      }
      if (Number.isFinite(nearest)) steps.push(nearest);
    }
    steps.sort((a, b) => a - b);
    return steps.length ? quantile(steps, .5) : 0;
  };
  const gapX = spacing(0), gapY = spacing(1), padding = gapX || gapY ? .1 : .02;
  const halfWidth = (width(primary.bounds) + 2 * gapX) * (.5 + padding);
  const halfHeight = (height(primary.bounds) + 2 * gapY) * (.5 + padding);
  const cx = center(primary.bounds, 0), cy = center(primary.bounds, 1);
  const selected: Box = [cx - halfWidth, cy - halfHeight, cx + halfWidth, cy + halfHeight];
  if (!valid(selected) || span(selected) <= 0 || span(full) / span(selected) < 2) return null;
  let coveredItems = 0;
  for (const item of items) if (valid(item.bounds) && contains(selected, item.bounds)) coveredItems++;
  return { bounds: selected, focused: true, coveredItems, totalItems, excludedItems: totalItems - coveredItems, reason: "primary_drawing_region" };
}

/**
 * Presentation-only initial framing. Source bounds and items are never edited.
 * Quantiles select a grid resolution, never a cropped coordinate interval. Every
 * bounded item participates in the subsequent full-pass cluster accounting.
 * Explicit drawing frames first select a primary working neighbourhood. Other
 * source graphics remain reachable through the separate full-source fit action.
 * Without frame evidence, comparable distant groups remain together and a
 * closer view requires >=16x span gain with >=98% item coverage.
 *
 * O(n + s log s), with fixed caps of 64 frames and 4096 samples/cells/groups.
 */
export function cadInitialDrawingView(items: readonly ViewItem[], sceneBounds: CadCameraBounds): CadInitialDrawingView {
  let totalItems = 0, observed: Box | null = null;
  for (const item of items) if (valid(item.bounds)) {
    totalItems++;
    if (observed) include(observed, item.bounds); else observed = copy(item.bounds);
  }
  const full = valid(sceneBounds) ? copy(sceneBounds) : observed ?? [0, 0, 1, 1] as Box;
  const fallback = (): CadInitialDrawingView => ({ bounds: full, focused: false, coveredItems: totalItems,
    totalItems, excludedItems: 0, reason: "full_scene" });
  if (totalItems < MIN_ITEMS || !observed || !contains(full, observed) || span(full) <= 0) return fallback();
  const primaryRegion = primaryDrawingRegion(items, full, totalItems);
  if (primaryRegion) return primaryRegion;

  const xs: number[] = [], ys: number[] = [], extents: number[] = [];
  const sampleCount = Math.min(MAX_SAMPLES, totalItems);
  let ordinal = 0, nextSample = 0;
  for (const item of items) if (valid(item.bounds)) {
    if (ordinal === Math.floor(nextSample * totalItems / sampleCount)) {
      const box = item.bounds;
      xs.push(box[0] / 2 + box[2] / 2); ys.push(box[1] / 2 + box[3] / 2); extents.push(span(box)); nextSample++;
    }
    ordinal++;
  }
  xs.sort((a, b) => a - b); ys.sort((a, b) => a - b); extents.sort((a, b) => a - b);
  const originX = quantile(xs, .01), originY = quantile(ys, .01);
  const coreSpan = Math.max(quantile(xs, .99) - originX, quantile(ys, .99) - originY, quantile(extents, .9));
  const cellSize = coreSpan / 16, oversizedSpan = coreSpan * 64;
  if (!Number.isFinite(cellSize) || cellSize <= 0 || !Number.isFinite(oversizedSpan)) return fallback();

  const cells = new Map<string, Cell>();
  for (const item of items) if (valid(item.bounds) && span(item.bounds) <= oversizedSpan) {
    const box = item.bounds;
    const x = Math.floor((box[0] / 2 + box[2] / 2 - originX) / cellSize);
    const y = Math.floor((box[1] / 2 + box[3] / 2 - originY) / cellSize);
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) return fallback();
    const id = key(x, y), cell = cells.get(id);
    if (cell) { cell.count++; include(cell.bounds, box); }
    else {
      if (cells.size === MAX_CELLS) return fallback();
      cells.set(id, { x, y, count: 1, bounds: copy(box), group: -1 });
    }
  }
  if (!cells.size) return fallback();

  const groups: Group[] = [], queue: Cell[] = [];
  for (const first of cells.values()) if (first.group === -1) {
    const group: Group = { count: 0, bounds: copy(first.bounds) }, index = groups.length;
    groups.push(group); first.group = index; queue.length = 0; queue.push(first);
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const cell = queue[cursor]!; group.count += cell.count; include(group.bounds, cell.bounds);
      // Two-cell neighbours avoid splitting ordinary sparse line grids at cell edges.
      for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
        const neighbour = cells.get(key(cell.x + dx, cell.y + dy));
        if (neighbour && neighbour.group === -1) { neighbour.group = index; queue.push(neighbour); }
      }
    }
  }
  let dominant = groups[0]!;
  for (const group of groups) if (group.count > dominant.count) dominant = group;
  if (dominant.count < MIN_ITEMS || span(dominant.bounds) <= 0) return fallback();
  const selected = copy(dominant.bounds), meaningfulCount = Math.max(3, Math.ceil(totalItems * .01));
  for (const group of groups) {
    // Preserve a second building even if it has few symbols but comparable extent.
    if (group.count >= meaningfulCount || span(group.bounds) >= span(dominant.bounds) / 4) include(selected, group.bounds);
  }
  // Small nearby details belong in the work view too. Only remote remnants may
  // be excluded; this is not a percentile trim of the building perimeter.
  const nearby = span(selected) * 4;
  for (const group of groups) {
    const dx = Math.max(selected[0] - group.bounds[2], group.bounds[0] - selected[2], 0);
    const dy = Math.max(selected[1] - group.bounds[3], group.bounds[1] - selected[3], 0);
    if (Math.max(dx, dy) <= nearby) include(selected, group.bounds);
  }
  if (span(selected) <= 0 || span(full) / span(selected) < MIN_FRAMING_GAIN) return fallback();
  let coveredItems = 0;
  for (const item of items) if (valid(item.bounds) && contains(selected, item.bounds)) coveredItems++;
  if (coveredItems / totalItems < MIN_COVERAGE) return fallback();
  return { bounds: selected, focused: true, coveredItems, totalItems, excludedItems: totalItems - coveredItems, reason: "dominant_geometry" };
}
