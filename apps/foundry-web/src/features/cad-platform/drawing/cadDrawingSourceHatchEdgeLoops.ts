import type {CadRegionLoop, CadRegionPoint} from '#shared/cad-region';
import {cadDrawingProducerScalarMath as math, type CadDrawingProducerScalar} from './cadDrawingProducerPrecision';
import {CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR, cadDrawingCoordinateUlp} from './cadDrawingArcPrecision';
import {cadDrawingReconstructSourceHatchArc} from './cadDrawingSourceHatchArcReconstruction';

type Point = CadRegionPoint;
type RecordValue = Record<string, unknown>;
export type CadDrawingSourceHatchReconstruction = {
  method: 'analytic-circle-bulge.v1' | 'analytic-source-edge-loops.v2';
  maxDeviationSourceUnits: number;
  lineJoins?: readonly {loopIndex: number; sourceEdgeIndex: number; startDisplacementSourceUnits: number}[];
};
type Reconstruction = CadDrawingSourceHatchReconstruction;
type Edge = {kind: 'line'; start: Point; end: Point} | {
  kind: 'circle'; start: Point; end: Point; center: Point; radius: number;
  startRadians: CadDrawingProducerScalar; sweepRadians: CadDrawingProducerScalar;
  fullTurn: boolean; counterClockwise: boolean;
  sourceStartRadians: number; sourceSweepRadians: number;
};
type Result = {
  loops: readonly CadRegionLoop[];
  sourceCoordinateTranslation?: Point;
  sourceReconstruction?: Reconstruction;
} | {reason: 'unsupported-geometry'; message: string};

class UnsupportedRepresentation extends Error {}

function invalid(message: string): never {
  throw Error(`Invalid source HATCH edge evidence: ${message}`);
}
function record(value: unknown): RecordValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid('expected an object');
  return value as RecordValue;
}
function finite(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return invalid('expected a finite parameter');
  return value;
}
function point(value: unknown): Point {
  if (!Array.isArray(value) || value.length !== 2 || !Object.hasOwn(value, 0) || !Object.hasOwn(value, 1)) return invalid('expected a dense source XY point');
  return Object.freeze([finite(value[0]), finite(value[1])]);
}
const equal = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];
const unsupported = (message: string): Result => ({reason: 'unsupported-geometry', message});

/** Error-free TwoSum detects whether changing the common source gauge would
 * discard an authored coordinate. A floating roundtrip alone cannot do this. */
function translated(value: number, origin: number): number {
  const delta = value - origin;
  const virtual = delta - value;
  const residual = (value - (delta - virtual)) + (-origin - virtual);
  if (!Number.isFinite(delta) || residual !== 0) throw new UnsupportedRepresentation('The common source gauge cannot retain an authored coordinate exactly.');
  return delta;
}
function translate(value: Point, origin: Point): Point {
  return Object.freeze([translated(value[0], origin[0]), translated(value[1], origin[1])]);
}
function agrees(value: unknown, expected: CadDrawingProducerScalar): boolean {
  const number = finite(value);
  return math.good(expected) && Math.abs(number - expected.value) <= math.upperSum(expected.error, math.round(number));
}
function reduced(value: CadDrawingProducerScalar, period: CadDrawingProducerScalar, nearest: boolean): CadDrawingProducerScalar {
  const turns = nearest ? Math.round(value.value / period.value) : Math.floor(value.value / period.value);
  return math.sub(value, math.mul(period, math.base(turns)));
}

function circle(rawEdge: RecordValue, basis: unknown): Edge | null {
  const raw = record(rawEdge.rawParameters);
  if (raw.basis !== basis || raw.angleInterpretation !== 'hatch_polar' || !['radian', 'degree'].includes(String(raw.angleUnits))) return invalid('circle parameter basis mismatch');
  if (raw.angleUnits !== (basis === 'original_dwg_catalog' ? 'radian' : 'degree')) return invalid('circle angular units contradict the native parameter basis');
  if (typeof raw.counterClockwise !== 'boolean' || typeof raw.rawIntervalZero !== 'boolean' || typeof raw.explicitFullTurn !== 'boolean' || typeof rawEdge.canonicalFullTurn !== 'boolean') return invalid('circle turn evidence is missing');
  const center = point(raw.centerOcs), radius = finite(raw.radiusRaw);
  if (!(radius > 0) || !equal(center, point(rawEdge.centerOcs)) || !equal(point(rawEdge.majorAxisOcs), [radius, 0]) || !equal(point(rawEdge.minorAxisOcs), [0, radius])) return invalid('circle support contradicts original parameters');
  if (rawEdge.endpointBasis !== 'evaluated_conic_parameters') return invalid('circle endpoint basis mismatch');
  const start = finite(raw.startAngle), end = finite(raw.endAngle);
  if (raw.rawIntervalZero !== (start === end)) return invalid('raw circle interval flag contradicts original angles');
  const period = raw.angleUnits === 'degree' ? 360 : 2 * Math.PI;
  // This is the provider's v1 original-turn classification. It operates on
  // source angular resolution and does not introduce a coordinate weld.
  const span = Math.abs(end - start);
  const resolution = 16 * Number.EPSILON * (period + Math.abs(start) + Math.abs(end));
  const explicit = span > 0 && resolution <= period * 1e-8 && Math.abs(span - period) <= resolution;
  if (raw.explicitFullTurn !== explicit) return invalid('explicit full-turn flag contradicts original angular resolution');
  const pi = math.base(Math.PI, cadDrawingCoordinateUlp(Math.PI));
  const tau = math.mul(pi, math.base(2));
  const scale = raw.angleUnits === 'degree' ? math.div(pi, math.base(180)) : math.base(1);
  const direction = raw.counterClockwise ? 1 : -1;
  let startRadians = math.mul(math.mul(math.base(start), scale), math.base(direction));
  if (!agrees(rawEdge.startParameterRadians, startRadians)) return invalid('canonical start contradicts original parameters');
  const interval = math.sub(math.base(end), math.base(start));
  let sweep = math.mul(interval, scale);
  const fullTurn = raw.explicitFullTurn;
  if (fullTurn) {
    if (raw.rawIntervalZero || rawEdge.canonicalFullTurn !== true) return invalid('full circle lacks an explicit original turn');
    sweep = tau;
  } else {
    if (raw.rawIntervalZero || rawEdge.canonicalFullTurn) return null;
    // Reduction carries accumulated arithmetic uncertainty into the arc
    // certificate. Unrepresentable phases fail its existing relative bound.
    startRadians = reduced(startRadians, tau, true);
    sweep = reduced(sweep, tau, false);
    if (!(sweep.value > sweep.error) || !(sweep.value + sweep.error < tau.value - tau.error)) return null;
  }
  const sweepRadians = math.mul(sweep, math.base(direction));
  // Canonical data is checked against the raw parameters, including the
  // clockwise HATCH complement convention. It never replaces those parameters.
  if (!agrees(rawEdge.sweepRadians, sweepRadians)) return invalid('canonical sweep contradicts original parameters');
  return {kind: 'circle', center, radius, start: point(rawEdge.startOcs), end: point(rawEdge.endOcs), startRadians, sweepRadians, fullTurn, counterClockwise: raw.counterClockwise, sourceStartRadians: finite(rawEdge.startParameterRadians), sourceSweepRadians: finite(rawEdge.sweepRadians)};
}

/** Mirrors hatch_source_edge_area.ipp source-local endpoint admission.
 * This gate precedes coordinate-gauge changes and bounded bulge reconstruction.
 * The reconstruction deviation is not a source-continuity tolerance. */
function sourceEdgesConnected(edges: readonly Edge[]): boolean {
  if (!edges.some(edge => edge.kind === 'circle')) return true;
  if (edges.length === 1 && edges[0]!.kind === 'circle' && edges[0]!.fullTurn) return true;
  const origin = edges[0]!.start;
  const local = (value: Point): Point => [value[0] - origin[0], value[1] - origin[1]];
  const close = (a: Point, b: Point, scale: number): boolean =>
    Math.hypot(a[0] - b[0], a[1] - b[1]) <= 64 * Number.EPSILON * scale;
  let scale = 0;
  let first: Point | undefined, previous: Point | undefined;
  for (const edge of edges) {
    let start: Point, end: Point;
    if (edge.kind === 'line') {
      start = local(edge.start);
      end = local(edge.end);
    } else {
      const center = local(edge.center);
      const pointAt = (angle: number): Point => [
        center[0] + edge.radius * Math.cos(angle),
        center[1] + edge.radius * Math.sin(angle),
      ];
      start = pointAt(edge.sourceStartRadians);
      end = pointAt(edge.sourceStartRadians + edge.sourceSweepRadians);
      scale = Math.max(scale, edge.radius);
    }
    scale = Math.max(scale, Math.hypot(...start), Math.hypot(...end));
    if (![...start, ...end, scale].every(Number.isFinite)) return false;
    if (previous && !close(previous, start, scale)) return false;
    first ??= start;
    previous = end;
  }
  return !!first && !!previous && close(previous, first, scale);
}


function boundedLineStart(original: Point, joined: Point, end: Point): number | undefined {
  if (equal(original, joined)) return 0;
  const difference = original.map((value, axis) => math.sub(math.base(value), math.base(joined[axis]!)));
  const displacement = math.hypot(difference[0]!, difference[1]!);
  const length = math.hypot(math.sub(math.base(end[0]), math.base(original[0])), math.sub(math.base(end[1]), math.base(original[1])));
  if (!math.good(displacement) || !math.good(length)) return undefined;
  const upper = math.upperSum(displacement.value, displacement.error);
  const lower = length.value - length.error - cadDrawingCoordinateUlp(length.value - length.error);
  if (!(lower > 0)) return undefined;
  const budget = math.mul(math.base(CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR), math.base(lower));
  const budgetLower = budget.value - budget.error - cadDrawingCoordinateUlp(budget.value - budget.error);
  if (!math.good(budget) || upper > budgetLower) return undefined;
  for (let axis = 0; axis < 2; axis++) {
    if (original[axis] === joined[axis]) continue;
    const delta = difference[axis]!;
    const limit = 4 * Math.max(cadDrawingCoordinateUlp(original[axis]!), cadDrawingCoordinateUlp(joined[axis]!));
    if (math.upperSum(Math.abs(delta.value), delta.error) > limit) return undefined;
  }
  return upper;
}

/** Converts fully inventoried LINE/circular HATCH boundaries into analytic
 * bulge loops. The caller validates root and per-path inventory certificates. */
function readEdgeLoops(paths: readonly RecordValue[], originOverride?: Point): Result {
  const parsed: (readonly Edge[] | null)[] = [];
  let translation: Point | undefined;
  for (const path of paths) {
    if (path.source === 'polyline') { parsed.push(null); continue; }
    if (path.source !== 'edges' || !Array.isArray(path.sourceEdges) || path.sourceEdges.length === 0 || path.sourceEdges.length !== path.sourceEdgeCount) return unsupported('Complete native edge parameters are unavailable.');
    const edges: Edge[] = [];
    for (let index = 0; index < path.sourceEdges.length; index++) {
      if (!Object.hasOwn(path.sourceEdges, index)) return invalid('sparse source edge inventory');
      const edge = record(path.sourceEdges[index]);
      if (edge.sourceEdgeIndex !== index || edge.basis !== path.parameterBasis) return invalid('source edge identity or parameter basis mismatch');
      if (edge.edgeType === 1) {
        if (edge.endpointBasis !== 'source_line_parameters') return invalid('line endpoint basis mismatch');
        edges.push({kind: 'line', start: point(edge.startOcs), end: point(edge.endOcs)});
      } else if (edge.edgeType === 2) {
        const arc = circle(edge, path.parameterBasis);
        if (!arc) return unsupported('Original circle turn cannot be certified in the supported angle domain.');
        edges.push(arc);
        translation ??= arc.kind === 'circle' ? arc.center : undefined;
      } else return unsupported('This source HATCH contains an unsupported analytic edge type.');
    }
    if (!sourceEdgesConnected(edges)) return unsupported('Original source boundary endpoints exceed the source continuity bound.');
    parsed.push(edges);
  }
  const origin: Point = originOverride ?? translation ?? [0, 0];
  const loops: CadRegionLoop[] = [];
  let maximumDeviation = 0;
  const lineJoins: {loopIndex: number; sourceEdgeIndex: number; startDisplacementSourceUnits: number}[] = [];
  for (let index = 0; index < paths.length; index++) {
    const path = paths[index]!, edges = parsed[index];
    let points: readonly Point[], bulges: readonly number[];
    if (!edges) {
      points = (path.sourcePoints as unknown[]).map(value => translate(point(value), origin));
      bulges = (path.sourceBulges as unknown[]).map(finite);
    } else if (edges.length === 1 && edges[0]!.kind === 'circle' && edges[0]!.fullTurn) {
      const edge = edges[0]!, center = translate(edge.center, origin), radius = edge.radius;
      // Requiring exact coordinate sums keeps the full-circle support exact.
      const positive = translated(center[0], -radius);
      const negative = translated(center[0], radius);
      points = [[positive, center[1]], [negative, center[1]]];
      const direction = edge.counterClockwise ? 1 : -1;
      bulges = [direction, direction];
    } else {
      if (edges.some(edge => edge.kind === 'circle' && edge.fullTurn)) return unsupported('A complete circle cannot be joined to additional source edges.');
      points = edges.map((edge, at) => {
        const previous = edges[(at + edges.length - 1) % edges.length]!;
        return translate(previous.kind === 'line' ? previous.end : edge.start, origin);
      });
      const values: number[] = [];
      for (let at = 0; at < edges.length; at++) {
        const edge = edges[at]!, start = points[at]!, end = points[(at + 1) % points.length]!;
        if (edge.kind === 'line') {
          if (!equal(end, translate(edge.end, origin))) return unsupported('Original line boundary end changed.');
          const previous = edges[(at + edges.length - 1) % edges.length]!;
          const joined = previous.kind === 'line' ? previous.end : edge.start;
          const deviation = boundedLineStart(edge.start, joined, edge.end);
          if (deviation === undefined) return unsupported('Original line boundary is open or disconnected.');
          if (deviation > 0) {
            maximumDeviation = Math.max(maximumDeviation, deviation);
            lineJoins.push({loopIndex: index, sourceEdgeIndex: at, startDisplacementSourceUnits: deviation});
          }
          values.push(0);
        } else {
          const parameters = {sourceCenter: translate(edge.center, origin), radius: edge.radius, startRadians: edge.startRadians, sweepRadians: edge.sweepRadians};
          const evaluated = cadDrawingReconstructSourceHatchArc({...parameters, start: translate(edge.start, origin), end: translate(edge.end, origin)});
          if (!evaluated.ok) return unsupported('Evaluated circular endpoints contradict the original source parameters.');
          const receipt = cadDrawingReconstructSourceHatchArc({...parameters, start, end});
          if (!receipt.ok) return unsupported(receipt.message);
          maximumDeviation = Math.max(maximumDeviation, receipt.maxDeviationSourceUnits);
          values.push(receipt.bulge);
        }
      }
      bulges = values;
    }
    loops.push(Object.freeze({id: `source-loop-${index}`, points: Object.freeze(points.map(value => Object.freeze(value))), bulges: Object.freeze(bulges)}));
  }
  if (loops.reduce((sum, loop) => sum + loop.points.length, 0) > 100000) return invalid('source HATCH vertex budget exceeded');
  return Object.freeze({loops: Object.freeze(loops), ...(translation ? {sourceCoordinateTranslation: origin} : {}), ...(maximumDeviation ? {sourceReconstruction: Object.freeze({method: lineJoins.length ? 'analytic-source-edge-loops.v2' as const : 'analytic-circle-bulge.v1' as const, maxDeviationSourceUnits: maximumDeviation, ...(lineJoins.length ? {lineJoins: Object.freeze(lineJoins)} : {})})} : {})});
}

export function cadReadDrawingSourceHatchEdgeLoops(paths: readonly RecordValue[]): Result {
  try {
    return readEdgeLoops(paths);
  } catch (error) {
    if (!(error instanceof UnsupportedRepresentation)) throw error;
    try {
      return readEdgeLoops(paths, Object.freeze([0, 0] as const));
    } catch (retryError) {
      if (retryError instanceof UnsupportedRepresentation) return unsupported(retryError.message);
      throw retryError;
    }
  }
}
