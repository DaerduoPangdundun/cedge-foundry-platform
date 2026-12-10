import { cadTextBox } from "../../../shared/cad-preview/CadTextPresentation";
import { cadInsertMatrices as insertMatrices, type CadMatrix } from "./CadInsertTransform";
import { cadWalkSpatialScene, type CadSpatialScene, type CadAncestorInstance } from "./CadSpatialScene";
import { createCadSpatialIndex } from "./CadViewerSpatialIndex";
import { cadRenderPrimitiveParts } from "./CadViewerPrimitiveParts";
import type { CadPreviewScene } from "../../../shared/cad-preview/contracts";

export type Scene = CadPreviewScene;
type Entity = Scene["model"][number];
type Bounds = [number, number, number, number];
export type DrawItem = { entity: Entity; matrix: Matrix; ancestorLayers: number[]; ancestorHandles: string[];
  ancestorInstances?: CadAncestorInstance[]; sourceInstanceKey?: string; bounds: Bounds | null };
export type PaintItem = { source: DrawItem; primitive: unknown[]; bounds: Bounds | null };
type Matrix = CadMatrix;
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const defaultDrawItemsCache = new WeakMap<Scene, DrawItem[]>();
const paintItemsCache = new WeakMap<Scene, { items: PaintItem[]; index: ReturnType<typeof createCadSpatialIndex<PaintItem>> }>();

function point(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}
function include(b: Bounds | null, p: [number, number]): Bounds {
  return b
    ? [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])]
    : [p[0], p[1], p[0], p[1]];
}
function primitivePoints(p: unknown[]): number[] {
  if (p[0] === "L") return p.slice(1, 5) as number[];
  if (p[0] === "S") return (p[1] as number[]) ?? [];
  if (p[0] === "P" || p[0] === "F" || p[0] === "M") return (p[1] as number[]) ?? [];
  if (p[0] === "H") return ((p[1] as number[][]) ?? []).flat();
  if (p[0] === "D") return p.slice(1, 3) as number[];
  if (p[0] === "T") {
    const [left, bottom, right, top] = cadTextBox(p), x = Number(p[1]), y = Number(p[2]);
    const angle = Number(p[5]) || 0, c = Math.cos(angle), s = Math.sin(angle);
    return [[left,bottom],[left,top],[right,bottom],[right,top]].flatMap(([px,py]) =>
      [x+(px!-x)*c-(py!-y)*s,y+(px!-x)*s+(py!-y)*c]);
  }
  if (p[0] === "C" || p[0] === "A" || p[0] === "R") {
    const [x, y, r] = p.slice(1, 4) as number[];
    return [x - r, y - r, x + r, y + r];
  }
  return [];
}
function entityBounds(entity: Entity, matrix: Matrix): Bounds | null {
  const primitive = entity[4];
  if (primitive[0] === "C" || primitive[0] === "A" || primitive[0] === "R") {
    const [x, y, radius] = primitive.slice(1, 4) as number[];
    const center = point(matrix, x!, y!);
    if (primitive[0] === "A") {
      const start = primitive[4] as number, end = primitive[5] as number;
      if (![x, y, radius, start, end, ...matrix].every(Number.isFinite) || radius! < 0) return null;
      const turn = Math.PI * 2, difference = end - start;
      if (Math.abs(difference) < turn) {
        const normalize = (angle: number) => ((angle % turn) + turn) % turn;
        const phase = normalize(start), sweep = normalize(difference);
        const angularSlack = 16 * Number.EPSILON * Math.max(1, Math.abs(start), Math.abs(end), turn);
        const at = (angle: number) => point(matrix, x! + radius! * Math.cos(angle), y! + radius! * Math.sin(angle));
        let bounds: Bounds = [...at(phase), ...at(phase)] as Bounds;
        bounds = include(bounds, at(phase + sweep));
        // Under any affine placement each world axis is a*cos(t)+b*sin(t).
        // Its only interior extrema are atan2(b,a) and that angle plus pi.
        for (const angle of [Math.atan2(matrix[2], matrix[0]), Math.atan2(matrix[3], matrix[1])]) {
          for (const candidate of [angle, angle + Math.PI]) {
            const station = normalize(candidate - phase);
            if (station <= sweep + angularSlack || turn - station <= angularSlack)
              bounds = include(bounds, at(candidate));
          }
        }
        if (bounds[0] !== bounds[2] || bounds[1] !== bounds[3]) {
          // Outward arithmetic allowance is only for camera containment; source
          // coordinates, rendering primitives and measurement values stay intact.
          const pad = 8 * Number.EPSILON * Math.max(1, ...bounds.map(Math.abs));
          return [bounds[0] - pad, bounds[1] - pad, bounds[2] + pad, bounds[3] + pad];
        }
        return bounds;
      }
    }
    // The image of a circle is an ellipse. Opposite local box corners can
    // collapse along a sheared axis and exclude most of the visible curve.
    // A full-circle envelope also conservatively contains every arc sweep.
    const dx = Math.abs(radius!) * Math.hypot(matrix[0], matrix[2]);
    const dy = Math.abs(radius!) * Math.hypot(matrix[1], matrix[3]);
    return [center[0] - dx, center[1] - dy, center[0] + dx, center[1] + dy];
  }
  const values = primitivePoints(entity[4]);
  let bounds: Bounds | null = null;
  for (let i = 0; i + 1 < values.length; i += 2) bounds = include(bounds, point(matrix, values[i]!, values[i + 1]!));
  return bounds;
}
function walk(scene: Scene, visitor: (entity: Entity, matrix: Matrix, ancestorLayers: number[], ancestorHandles: string[],
  ancestorInstances: CadAncestorInstance[], sourceInstanceKey: string) => void) {
  if (scene.version === "cad-scene.v2") { cadWalkSpatialScene(scene as CadSpatialScene, visitor); return; }
  const blocks = new Map(scene.blocks.map((block) => [block[0], block]));
  const visit = (entities: Entity[], matrix: Matrix, stack: Set<string>, ancestorLayers: number[], ancestorHandles: string[],
    ancestorInstances: CadAncestorInstance[], parentKey: string) => {
    for (let index = 0; index < entities.length; index++) {
      const entity = entities[index]!, sourceInstanceKey = `${parentKey}/${index}:${entity[0]}`;
      const primitive = entity[4];
      if (primitive[0] !== "I") {
        visitor(entity, matrix, ancestorLayers, ancestorHandles, ancestorInstances, sourceInstanceKey);
        continue;
      }
      const block = blocks.get(String(primitive[1]));
      if (!block || stack.has(block[0])) continue;
      const next = new Set(stack).add(block[0]);
      const nextLayers = [...ancestorLayers, entity[2]];
      const placements = insertMatrices(primitive, [block[2][0], block[2][1]], matrix);
      const rows = Math.ceil(Math.max(Number(primitive[7]) || 1, 1)), columns = Math.ceil(Math.max(Number(primitive[8]) || 1, 1));
      placements.forEach((child, ordinal) => {
        const key = `${sourceInstanceKey}[${Math.floor(ordinal / columns)},${ordinal % columns}]`;
        const instance = { key, handle: entity[0], entityType: entity[1], blockName: block[0], ordinal, rows, columns };
        visit(block[3], child, next, nextLayers, [...ancestorHandles, entity[0]], [...ancestorInstances, instance], key);
      });
    }
  };
  visit(scene.model, IDENTITY, new Set(), [], [], [], "model");
}
function finiteBounds(bounds: Bounds | null): bounds is Bounds {
  return Boolean(bounds?.every(Number.isFinite));
}
export function sceneBounds(scene: Scene, hidden: Set<number>, onlyLayers?: ReadonlySet<number>): Bounds {
  // Camera framing uses the already prepared draw list, including placed blocks.
  // Fitting only the interquartile centers silently clipped peripheral drawing content.
  let result: Bounds | null = null;
  for (const { entity, ancestorLayers, bounds } of drawItemsFor(scene)) {
    if (onlyLayers && !onlyLayers.has(entity[2]) || hidden.has(entity[2]) || ancestorLayers.some((layer) => hidden.has(layer)) || !finiteBounds(bounds)) continue;
    result = include(result, [bounds[0], bounds[1]]);
    result = include(result, [bounds[2], bounds[3]]);
  }
  return result ?? [0, 0, 1, 1];
}
export function drawItemsFor(scene: Scene): DrawItem[] {
  const cached = defaultDrawItemsCache.get(scene);
  if (cached) return cached;
  const result: DrawItem[] = [];
  walk(scene, (entity, matrix, ancestorLayers, ancestorHandles, ancestorInstances, sourceInstanceKey) =>
    result.push({ entity, matrix, ancestorLayers, ancestorHandles, ancestorInstances, sourceInstanceKey, bounds: entityBounds(entity, matrix) })
  );
  result.sort((left, right) => Number(right.matrix === IDENTITY) - Number(left.matrix === IDENTITY));
  defaultDrawItemsCache.set(scene, result);
  return result;
}
export function paintItemsFor(scene: Scene) {
  const cached = paintItemsCache.get(scene);
  if (cached) return cached;
  const items: PaintItem[] = [];
  for (const source of drawItemsFor(scene)) for (const primitive of cadRenderPrimitiveParts(source.entity[4])) {
    const bounds = primitive === source.entity[4] ? source.bounds
      : entityBounds([source.entity[0], source.entity[1], source.entity[2], source.entity[3], primitive], source.matrix);
    items.push({ source, primitive, bounds });
  }
  const result = { items, index: createCadSpatialIndex(items) };
  paintItemsCache.set(scene, result);
  return result;
}
