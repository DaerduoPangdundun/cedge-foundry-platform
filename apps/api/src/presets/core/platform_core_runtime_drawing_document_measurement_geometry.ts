import type {DrawingDocumentVectorRecord as DrawingDocumentIndexVector, DrawingDocumentMeasurementRing, DrawingDocumentMeasurementSegment,
  DrawingDocumentPoint} from "#shared/applications";
import {DrawingDocumentMeasurementError as Failure, PDF_MEASUREMENT_LIMITS as LIMITS} from "./platform_core_runtime_drawing_document_measurement_contract.js";
import {drawingDocumentPathValueSha256, validateDrawingDocumentSourcePathProof, type DrawingDocumentPathProof,
  type DrawingDocumentSealedPathProofExpectation} from "./platform_core_runtime_drawing_document_path_proof_contract.js";

type Point = DrawingDocumentPoint;
type IntegerPoint = [bigint, bigint];
/** Native worker coordinates have six decimal places; exact dyadic subdivision preserves their topology. */
export type MeasurementPrimitive = {shape: "line" | "bezier"; points: Point[]; exact: IntegerPoint[]; exponent: number; depth: number};
export type MeasurementInterval = {value: number; lower: number; upper: number; algorithm: string};
const verifiedSourceClosure = Symbol("server-verified-native-source-close-operator");
/** Internal server evidence; a caller JSON object cannot carry this brand. Native index IDs/counts remain unchanged. */
export type DrawingDocumentVerifiedRingClosure = Readonly<{ringId: string; pathId: string; nativeRecordsSha256: string;
  sourceProofFingerprint: string; endpoints: readonly [Readonly<Point>, Readonly<Point>]; [verifiedSourceClosure]: true}>;

/** Only the admitted source helper calls this after native worker + independently sealed rows/bookends agree. */
export function verifiedDrawingDocumentRingClosure(ringId: string, sourceProof: DrawingDocumentPathProof,
  expected: DrawingDocumentSealedPathProofExpectation): DrawingDocumentVerifiedRingClosure {
  if (!ringId || ringId.length > 120) throw new Failure("source_closure_mismatch", "The source closure needs a valid server-bound ring identity.");
  const proof = validateDrawingDocumentSourcePathProof(sourceProof, expected);
  if (!proof.path.closure.derivedEdgeRequired)
    throw new Failure("source_closure_not_required", "This source path is already explicitly closed by its native geometry.");
  const {resourceUsage: _resourceUsage, ...stableProof} = proof;
  const endpoints = proof.path.closure.points.map(point => Object.freeze([...point] as Point));
  return Object.freeze({ringId, pathId: proof.path.pathId, nativeRecordsSha256: proof.path.nativeRecordsSha256,
    sourceProofFingerprint: drawingDocumentPathValueSha256(stableProof),
    endpoints: Object.freeze(endpoints) as unknown as readonly [Readonly<Point>, Readonly<Point>], [verifiedSourceClosure]: true as const});
}
const SCALE = 1_000_000;
const same = (a: IntegerPoint, b: IntegerPoint) => a[0] === b[0] && a[1] === b[1];
const cross = (a: IntegerPoint, b: IntegerPoint, c: IntegerPoint) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const between = (n: bigint, a: bigint, b: bigint) => n >= (a < b ? a : b) && n <= (a > b ? a : b);
const onSegment = (p: IntegerPoint, a: IntegerPoint, b: IntegerPoint) => cross(a, b, p) === 0n && between(p[0], a[0], b[0]) && between(p[1], a[1], b[1]);
const sign = (n: bigint) => n < 0n ? -1 : n > 0n ? 1 : 0;
const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);

export class MeasurementGeometryBudget {
  private operations = 0;
  private subdivisions = 0;
  readonly deadline = Date.now() + LIMITS.timeoutMs;
  constructor(readonly signal?: AbortSignal) {}
  check(subdivision = false) {
    this.signal?.throwIfAborted();
    if (++this.operations > LIMITS.geometryOperations || Date.now() > this.deadline
      || subdivision && ++this.subdivisions > LIMITS.subdivisions)
      throw new Failure("requires_capacity", "The bounded geometry proof could not finish within its operation or subdivision budget.");
  }
}
function integer(p: Point): IntegerPoint {
  const n = p.map(v => Math.round(v * SCALE));
  if (p.some((v, i) => !Number.isFinite(v) || !Number.isSafeInteger(n[i]) || Number(n[i]) / SCALE !== v))
    throw new Failure("unsupported_numeric_profile", "Measurement requires the sealed native six-decimal coordinate profile.");
  return [BigInt(n[0]!), BigInt(n[1]!)];
}
const normalized = (p: IntegerPoint, exponent: number): Point => [Number(p[0]) * 2 ** -exponent / SCALE, Number(p[1]) * 2 ** -exponent / SCALE];
function primitive(shape: "line" | "bezier", points: Point[]): MeasurementPrimitive {
  return {shape, points, exact: points.map(integer), exponent: 0, depth: 0};
}
function split(p: MeasurementPrimitive, budget: MeasurementGeometryBudget): [MeasurementPrimitive, MeasurementPrimitive] {
  budget.check(true);
  if (p.shape !== "bezier" || p.depth >= LIMITS.curveDepth)
    throw new Failure("ambiguous_curve_topology", "The curve boundary remains ambiguous at the bounded subdivision depth.");
  const [a, b, c, d] = p.exact;
  const q = (weights: [number, number, number, number]): IntegerPoint => [0, 1].map(axis =>
    BigInt(weights[0]) * a![axis]! + BigInt(weights[1]) * b![axis]! + BigInt(weights[2]) * c![axis]! + BigInt(weights[3]) * d![axis]!) as IntegerPoint;
  const mid = q([1, 3, 3, 1]), left = [q([8, 0, 0, 0]), q([4, 4, 0, 0]), q([2, 4, 2, 0]), mid],
    right = [mid, q([0, 2, 4, 2]), q([0, 0, 4, 4]), q([0, 0, 0, 8])];
  const child = (exact: IntegerPoint[]): MeasurementPrimitive => ({shape: "bezier", exact, exponent: p.exponent + 3,
    depth: p.depth + 1, points: exact.map(v => normalized(v, p.exponent + 3))});
  return [child(left), child(right)];
}
export function measurementPrimitives(row: DrawingDocumentIndexVector, reversed = false): MeasurementPrimitive[] {
  if (row.kind !== "vector") throw new Failure("not_native_vector", "Measurement geometry must reference native painted vector records.");
  if (row.contextIds.length || row.clipLevel !== 0 || row.scissor && row.points.some(p =>
    p[0] < row.scissor![0] || p[0] > row.scissor![2] || p[1] < row.scissor![1] || p[1] > row.scissor![3]))
    throw new Failure("unsupported_clip_or_group", "The selected geometry has clip/group context that this measurement engine cannot certify.");
  if (row.shape === "line" || row.shape === "bezier") return [primitive(row.shape, reversed ? [...row.points].reverse() : row.points)];
  let points = row.points;
  // PyMuPDF +1 is source anti-clockwise. Fixed tl,tr,br,bl corners become
  // clockwise in the canonical y-up frame, so +1 needs reversal; -1 preserves it.
  if (row.shape === "rectangle" && row.rectangleOrientation === 1) points = [points[0]!, ...points.slice(1).reverse()];
  if (reversed) points = [points[0]!, ...points.slice(1).reverse()];
  return points.map((p, i) => primitive("line", [p, points[(i + 1) % points.length]!]));
}
function hull(points: IntegerPoint[]): IntegerPoint[] {
  const sorted = points.slice().sort((a, b) => a[0] === b[0] ? sign(a[1] - b[1]) : sign(a[0] - b[0]));
  const unique = sorted.filter((p, i) => !i || !same(p, sorted[i - 1]!));
  if (unique.length <= 2) return unique;
  const half = (values: IntegerPoint[]) => {
    const out: IntegerPoint[] = [];
    for (const p of values) {while (out.length >= 2 && cross(out[out.length - 2]!, out[out.length - 1]!, p) <= 0n) out.pop(); out.push(p);}
    return out.slice(0, -1);
  };
  return [...half(unique), ...half(unique.slice().reverse())];
}
const edges = (points: IntegerPoint[]): Array<[IntegerPoint, IntegerPoint]> => points.length === 2 ? [[points[0]!, points[1]!]]
  : points.map((p, i) => [p, points[(i + 1) % points.length]!] as [IntegerPoint, IntegerPoint]);
function inHull(p: IntegerPoint, h: IntegerPoint[]) {
  if (h.length === 1) return same(p, h[0]!);
  if (h.length === 2) return onSegment(p, h[0]!, h[1]!);
  return edges(h).every(([a, b]) => cross(a, b, p) >= 0n);
}
function intersection(a: IntegerPoint, b: IntegerPoint, c: IntegerPoint, d: IntegerPoint, allowed: IntegerPoint[] = []) {
  const abC = cross(a, b, c), abD = cross(a, b, d), cdA = cross(c, d, a), cdB = cross(c, d, b);
  if (sign(abC) * sign(abD) < 0 && sign(cdA) * sign(cdB) < 0) return true;
  const touching = [c, d].filter(p => onSegment(p, a, b)).concat([a, b].filter(p => onSegment(p, c, d)));
  return touching.some(p => !allowed.some(q => same(p, q)));
}
function aligned(points: IntegerPoint[], sourceExponent: number, targetExponent: number): IntegerPoint[] {
  const shift = BigInt(targetExponent - sourceExponent);
  return points.map(p => [p[0] << shift, p[1] << shift]);
}
function hullConflict(a: MeasurementPrimitive, b: MeasurementPrimitive, allowed?: {points: IntegerPoint[]; exponent: number}) {
  const exponent = Math.max(a.exponent, b.exponent, allowed?.exponent ?? 0);
  const ah = hull(aligned(a.exact, a.exponent, exponent)), bh = hull(aligned(b.exact, b.exponent, exponent));
  const ap = allowed ? aligned(allowed.points, allowed.exponent, exponent) : [];
  const min = (h: IntegerPoint[], axis: number) => h.reduce((n, p) => p[axis]! < n ? p[axis]! : n, h[0]![axis]!);
  const max = (h: IntegerPoint[], axis: number) => h.reduce((n, p) => p[axis]! > n ? p[axis]! : n, h[0]![axis]!);
  if ([0, 1].some(axis => max(ah, axis) < min(bh, axis) || max(bh, axis) < min(ah, axis))) return false;
  if (ah.some(p => !ap.some(q => same(p, q)) && inHull(p, bh)) || bh.some(p => !ap.some(q => same(p, q)) && inHull(p, ah))) return true;
  return edges(ah).some(([a0, a1]) => edges(bh).some(([b0, b1]) => intersection(a0, a1, b0, b1, ap)));
}
function separation(a: MeasurementPrimitive, b: MeasurementPrimitive, allowed: {points: IntegerPoint[]; exponent: number} | undefined,
  budget: MeasurementGeometryBudget): void {
  budget.check();
  if (!hullConflict(a, b, allowed)) return;
  if (a.shape === "line" && b.shape === "line") throw new Failure("self_intersection", "The selected boundaries intersect, overlap or touch outside a declared contour join.");
  const extent = (p: MeasurementPrimitive) => Math.max(...[0, 1].map(axis => Math.max(...p.points.map(v => v[axis]!)) - Math.min(...p.points.map(v => v[axis]!))));
  if (a.shape === "bezier" && (b.shape === "line" || extent(a) >= extent(b))) {
    for (const child of split(a, budget)) separation(child, b, allowed, budget);
  } else for (const child of split(b, budget)) separation(a, child, allowed, budget);
}
function monotone(p: MeasurementPrimitive, axis: number) {
  const values = p.exact.map(point => point[axis]!);
  const direction = sign(values[values.length - 1]! - values[0]!);
  return direction !== 0 && values.slice(1).every((value, i) => sign(value - values[i]!) * direction >= 0);
}
function simplePieces(p: MeasurementPrimitive, budget: MeasurementGeometryBudget): MeasurementPrimitive[] {
  budget.check();
  if (same(p.exact[0]!, p.exact[p.exact.length - 1]!)) throw new Failure("ambiguous_curve_topology", "A zero-chord or cusp-like primitive cannot establish a simple contour.");
  if (p.shape === "line") return [p];
  if (same(p.exact[0]!, p.exact[1]!) || same(p.exact[2]!, p.exact[3]!))
    throw new Failure("ambiguous_curve_topology", "A stationary curve endpoint requires a separate cusp/topology proof.");
  if (monotone(p, 0) || monotone(p, 1)) return [p];
  return split(p, budget).flatMap(child => simplePieces(child, budget));
}
function exactPointInPolygon(p: IntegerPoint, polygon: IntegerPoint[]): "inside" | "boundary" | "outside" {
  let winding = 0;
  for (const [a, b] of edges(polygon)) {
    if (onSegment(p, a, b)) return "boundary";
    if (a[1] <= p[1] && b[1] > p[1] && cross(a, b, p) > 0n) winding++;
    if (a[1] > p[1] && b[1] <= p[1] && cross(a, b, p) < 0n) winding--;
  }
  return winding ? "inside" : "outside";
}
export function validateMeasurementRoi(points: Point[], frame: {width: number; height: number}, budget: MeasurementGeometryBudget) {
  if (points.some(p => p[0] < 0 || p[1] < 0 || p[0] > frame.width || p[1] > frame.height))
    throw new Failure("roi_outside_frame", "The scale context lies outside the sealed canonical page.");
  const polygon = points.map(integer), segments = edges(polygon);
  if (polygon.length < 3 || polygon.some((p, i) => same(p, polygon[(i + 1) % polygon.length]!)))
    throw new Failure("invalid_roi", "The scale context needs distinct polygon vertices.");
  for (let i = 0; i < segments.length; i++) for (let j = i + 1; j < segments.length; j++) {
    budget.check();
    const allowed = j === i + 1 ? segments[i]![1] : i === 0 && j === segments.length - 1 ? segments[0]![0] : undefined;
    if (intersection(...segments[i]!, ...segments[j]!, allowed ? [allowed] : [])) throw new Failure("invalid_roi", "The scale context polygon is self-intersecting or overlaps itself.");
  }
  const doubledArea = polygon.reduce((sum, p, i) => sum + cross([0n, 0n], p, polygon[(i + 1) % polygon.length]!), 0n);
  if (!doubledArea) throw new Failure("invalid_roi", "The scale context polygon has no area.");
}
function segmentInside(a: IntegerPoint, b: IntegerPoint, polygon: IntegerPoint[]): boolean {
  if ([a, b].some(p => exactPointInPolygon(p, polygon) === "outside")) return false;
  if (edges(polygon).some(([c, d]) => sign(cross(a, b, c)) * sign(cross(a, b, d)) < 0
    && sign(cross(c, d, a)) * sign(cross(c, d, b)) < 0)) return false;
  const stops = [a, b, ...polygon.filter(p => onSegment(p, a, b))].sort((p, q) => a[0] !== b[0] ? sign(p[0] - q[0]) : sign(p[1] - q[1]));
  const doubled = polygon.map(p => [p[0] * 2n, p[1] * 2n] as IntegerPoint);
  return stops.slice(1).every((p, i) => exactPointInPolygon([p[0] + stops[i]![0], p[1] + stops[i]![1]], doubled) !== "outside");
}
export function primitiveInsideRoi(p: MeasurementPrimitive, roi: Point[], budget: MeasurementGeometryBudget): boolean {
  budget.check();
  const polygon = aligned(roi.map(integer), 0, p.exponent), h = hull(p.exact);
  if (h.every(point => exactPointInPolygon(point, polygon) !== "outside") && edges(h).every(([a, b]) => segmentInside(a, b, polygon))) return true;
  if (p.shape === "line" || p.depth >= LIMITS.curveDepth) return false;
  return split(p, budget).every(child => primitiveInsideRoi(child, roi, budget));
}
/** Conservative overlap is deliberate: unknown crossing of different scale regions blocks measurement. */
export function primitiveIntersectsRoi(p: MeasurementPrimitive, roi: Point[]): boolean {
  const polygon = aligned(roi.map(integer), 0, p.exponent), h = hull(p.exact);
  return h.some(point => exactPointInPolygon(point, polygon) !== "outside") || polygon.some(point => inHull(point, h))
    || edges(h).some(([a, b]) => edges(polygon).some(([c, d]) => intersection(a, b, c, d)));
}
export function pointInsideRoi(point: Point, roi: Point[]): boolean {return exactPointInPolygon(integer(point), roi.map(integer)) !== "outside";}

function lengthBounds(p: MeasurementPrimitive): [number, number] {
  const chord = distance(p.points[0]!, p.points[p.points.length - 1]!), polygon = p.points.slice(1).reduce((sum, v, i) => sum + distance(p.points[i]!, v), 0);
  const magnitude = Math.max(1, ...p.points.flat().map(Math.abs));
  const roundoff = 64 * Number.EPSILON * magnitude * (p.depth + 1);
  return [Math.max(0, chord - roundoff), polygon + roundoff];
}
export function measureNativeLength(primitives: MeasurementPrimitive[], tolerance: number, budget: MeasurementGeometryBudget): MeasurementInterval {
  const stack = primitives.map(p => ({primitive: p, tolerance: tolerance / primitives.length}));
  let lower = 0, upper = 0;
  while (stack.length) {
    budget.check();
    const item = stack.pop()!, [lo, hi] = lengthBounds(item.primitive);
    if (item.primitive.shape === "line" || hi - lo <= item.tolerance) {lower += lo; upper += hi; continue;}
    if (item.primitive.depth >= LIMITS.curveDepth) throw new Failure("requires_capacity", "The curve length interval did not reach its declared tolerance.");
    stack.push(...split(item.primitive, budget).map(child => ({primitive: child, tolerance: item.tolerance / 2})));
  }
  const numericalGuard = 64 * Number.EPSILON * Math.max(1, upper) * primitives.length;
  lower = Math.max(0, lower - numericalGuard); upper += numericalGuard;
  if (!Number.isFinite(upper) || upper <= 0) throw new Failure("degenerate_geometry", "The selected source geometry has no finite positive length.");
  return {value: (lower + upper) / 2, lower, upper, algorithm: "native-line-and-cubic-chord-control-polygon-interval"};
}
function areaNumerator(p: MeasurementPrimitive, origin: IntegerPoint): bigint {
  // Original (exponent=0) source coordinates only. Denominator = 120 * 10^12.
  const points = p.exact.map(v => [v[0] - origin[0], v[1] - origin[1]] as IntegerPoint);
  if (p.shape === "line") return 60n * cross([0n, 0n], points[0]!, points[1]!);
  const coefficients = [0, 1].map(axis => {
    const [a, b, c, d] = points.map(point => point[axis]!);
    return [a!, 3n * (b! - a!), 3n * (a! - 2n * b! + c!), -a! + 3n * b! - 3n * c! + d!];
  });
  let sum = 0n;
  for (let i = 0; i < 4; i++) for (let j = 1; j < 4; j++) sum +=
    (coefficients[0]![i]! * BigInt(j) * coefficients[1]![j]! - coefficients[1]![i]! * BigInt(j) * coefficients[0]![j]!) * (60n / BigInt(i + j));
  return sum;
}
function rayCrossing(p: MeasurementPrimitive, point: IntegerPoint, budget: MeasurementGeometryBudget): number {
  budget.check();
  const q = aligned([point], 0, p.exponent)[0]!;
  const xs = p.exact.map(v => v[0]), ys = p.exact.map(v => v[1]);
  if (ys.every(y => y <= q[1]) || ys.every(y => y > q[1]) || xs.every(x => x < q[0])) return 0;
  const a = p.exact[0]!, b = p.exact[p.exact.length - 1]!;
  if (p.shape === "line") return a[1] <= q[1] && b[1] > q[1] && cross(a, b, q) > 0n ? 1
    : a[1] > q[1] && b[1] <= q[1] && cross(a, b, q) < 0n ? -1 : 0;
  if (monotone(p, 1) && xs.every(x => x > q[0])) return a[1] <= q[1] && b[1] > q[1] ? 1 : a[1] > q[1] && b[1] <= q[1] ? -1 : 0;
  return split(p, budget).reduce((sum, child) => sum + rayCrossing(child, point, budget), 0);
}
type Ring = {definition: DrawingDocumentMeasurementRing; primitives: MeasurementPrimitive[]; pieces: MeasurementPrimitive[]; area: bigint};
export function measureNativeArea(definitions: DrawingDocumentMeasurementRing[], rows: Map<string, DrawingDocumentIndexVector>,
  fillRule: "evenodd" | "nonzero", budget: MeasurementGeometryBudget,
  certifiedClosures?: ReadonlyMap<string, DrawingDocumentVerifiedRingClosure>): {interval: MeasurementInterval;
    primitives: MeasurementPrimitive[]; usedSourceClosures: DrawingDocumentVerifiedRingClosure[]} {
  const ringIds = new Set<string>(), selected = new Set<string>();
  const usedSourceClosures: DrawingDocumentVerifiedRingClosure[] = [];
  if (certifiedClosures && [...certifiedClosures.keys()].some(id => !definitions.some(ring => ring.id === id)))
    throw new Failure("source_closure_mismatch", "A source closure is bound to an absent measurement ring.");
  const rings: Ring[] = definitions.map(definition => {
    if (ringIds.has(definition.id)) throw new Failure("duplicate_boundary", "Area ring IDs must be distinct."); ringIds.add(definition.id);
    const sourceRows: DrawingDocumentIndexVector[] = [];
    const primitives = definition.segments.flatMap((segment: DrawingDocumentMeasurementSegment) => {
      budget.check();
      if (selected.has(segment.record.id)) throw new Failure("duplicate_boundary", "The same native record cannot be used in multiple area boundaries."); selected.add(segment.record.id);
      const row = rows.get(segment.record.id); if (!row) throw new Failure("missing_record", "An area boundary source record is unavailable.");
      sourceRows.push(row);
      return measurementPrimitives(row, segment.reversed);
    });
    const closure = certifiedClosures?.get(definition.id);
    if (closure) {
      const first = sourceRows[0], last = sourceRows[sourceRows.length - 1];
      if (!first || !last || closure[verifiedSourceClosure] !== true || closure.ringId !== definition.id
        || closure.pathId !== first.pathId || definition.segments.some(segment => segment.reversed)
        || sourceRows.some((row, i) => row.pathId !== first.pathId || row.segmentIndex !== i || row.ordinal !== first.ordinal + i
          || definition.segments[i]!.record.ordinal !== row.ordinal)
        || drawingDocumentPathValueSha256(sourceRows) !== closure.nativeRecordsSha256
        || closure.endpoints[0].some((v, axis) => v !== last.points[last.points.length - 1]![axis])
        || closure.endpoints[1].some((v, axis) => v !== first.points[0]![axis]))
        throw new Failure("source_closure_mismatch", "The certified closing operator differs from this complete ordered native source ring.");
      const edge = primitive("line", closure.endpoints.map(point => [...point] as Point));
      if (!primitives.length || same(edge.exact[0]!, edge.exact[1]!)
        || !same(primitives[primitives.length - 1]!.exact.at(-1)!, edge.exact[0]!) || !same(edge.exact[1]!, primitives[0]!.exact[0]!))
        throw new Failure("source_closure_mismatch", "The source closing operator must join the exact current last and first native endpoints.");
      // This is a proven PDF source operator, not a new native record or a snapped viewer polygon.
      primitives.push(edge); usedSourceClosures.push(closure);
    }
    for (let i = 0; i < primitives.length; i++) if (!same(primitives[i]!.exact[primitives[i]!.exact.length - 1]!, primitives[(i + 1) % primitives.length]!.exact[0]!))
      throw new Failure("open_contour", "Every source contour must be explicitly closed and continuous; no endpoint snapping or invented edge is allowed.");
    const pieces = primitives.flatMap(p => simplePieces(p, budget));
    const origin = primitives[0]!.exact[0]!, area = primitives.reduce((sum, p) => sum + areaNumerator(p, origin), 0n);
    if (!area) throw new Failure("degenerate_geometry", "A selected contour has zero signed area.");
    return {definition, primitives, pieces, area};
  });
  for (let r = 0; r < rings.length; r++) for (let s = r; s < rings.length; s++) {
    const a = rings[r]!, b = rings[s]!;
    for (let i = 0; i < a.pieces.length; i++) for (let j = r === s ? i + 1 : 0; j < b.pieces.length; j++) {
      const current = a.pieces[i]!, other = b.pieces[j]!;
      const end = current.exact[current.exact.length - 1]!;
      const allowed = r === s && j === i + 1 ? {points: a.pieces.length === 2 ? [current.exact[0]!, end] : [end], exponent: current.exponent}
        : r === s && i === 0 && j === a.pieces.length - 1 ? {points: [current.exact[0]!], exponent: current.exponent} : undefined;
      separation(current, other, allowed, budget);
    }
  }
  const contains = (outer: Ring, inner: Ring) => outer.primitives.reduce((sum, p) => sum + rayCrossing(p, inner.primitives[0]!.exact[0]!, budget), 0) !== 0;
  const outers = rings.filter(r => r.definition.role === "outer"), holes = rings.filter(r => r.definition.role === "hole");
  if (!outers.length) throw new Failure("invalid_holes", "Area needs at least one explicit outer contour.");
  for (let i = 0; i < outers.length; i++) for (let j = i + 1; j < outers.length; j++)
    if (contains(outers[i]!, outers[j]!) || contains(outers[j]!, outers[i]!)) throw new Failure("overlapping_outer_contours", "Nested outer contours require a different explicit boundary model.");
  for (const hole of holes) {
    const owners = outers.filter(outer => contains(outer, hole));
    if (owners.length !== 1) throw new Failure("invalid_holes", "Every hole must lie strictly inside exactly one outer contour.");
    if (fillRule === "nonzero" && sign(hole.area) === sign(owners[0]!.area))
      throw new Failure("fill_rule_mismatch", "A nonzero-rule hole needs opposite winding to its enclosing outer contour.");
  }
  for (let i = 0; i < holes.length; i++) for (let j = i + 1; j < holes.length; j++)
    if (contains(holes[i]!, holes[j]!) || contains(holes[j]!, holes[i]!)) throw new Failure("invalid_holes", "Nested holes cannot be inferred from manual outer/hole roles.");
  const abs = (n: bigint) => n < 0n ? -n : n;
  const numerator = outers.reduce((sum, r) => sum + abs(r.area), 0n) - holes.reduce((sum, r) => sum + abs(r.area), 0n);
  if (numerator <= 0n) throw new Failure("degenerate_geometry", "The selected filled boundary has no positive area.");
  const value = Number(numerator) / 120 / SCALE ** 2, guard = Math.max(Number.MIN_VALUE, 16 * Number.EPSILON * value);
  return {interval: {value, lower: Math.max(0, value - guard), upper: value + guard,
    algorithm: "exact-six-decimal-line-cubic-green-integral-and-dyadic-control-hull-topology"}, primitives: rings.flatMap(r => r.primitives), usedSourceClosures};
}
