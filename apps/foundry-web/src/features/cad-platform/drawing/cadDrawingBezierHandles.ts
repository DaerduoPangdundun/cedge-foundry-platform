import {CadRegionCurveError, cadRegionWorldPoint, cadRegionExactScalarMath as exact} from '#shared/cad-region';
import {cadDrawingCoordinateUlp} from './cadDrawingArcPrecision';
import type {CadDrawingSplineGeometry} from './cadDrawingSpline';

type Point = readonly [number, number];
export type CadDrawingBezierHandleType = 'auto' | 'vector' | 'aligned' | 'free';
export type CadDrawingBezierHandleTypes = {left: CadDrawingBezierHandleType; right: CadDrawingBezierHandleType; leftPoint?: Point; rightPoint?: Point};
export type CadDrawingBezierNode = {index: number; anchor: number; left?: number; right?: number; duplicateAnchor?: number};
type Bezier = CadDrawingSplineGeometry & {closed: boolean; periodic: boolean; bezierHandles?: CadDrawingBezierHandleTypes[]};
const TYPES = ['auto', 'vector', 'aligned', 'free'] as const;

/** Composite cubic layout retains the source controls and knot intervals. */
export function cadDrawingBezierNodes(entity: Pick<Bezier, 'degree' | 'controlPoints' | 'knots' | 'weights' | 'closed' | 'periodic'>): CadDrawingBezierNode[] | null {
  const count = entity.controlPoints.length, segments = (count - 1) / 3;
  if (entity.degree !== 3 || entity.periodic || count < 4 || !Number.isInteger(segments) || entity.knots.length !== count + 4) return null;
  const weights = entity.weights;
  if (weights?.length && (weights.length !== count || !Number.isFinite(weights[0]) || weights[0]! <= 0 || weights.some(weight => weight !== weights[0]))) return null;
  const knots = entity.knots, start = knots[0]!, end = knots.at(-1)!;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || knots.slice(0, 4).some(value => value !== start) || knots.slice(-4).some(value => value !== end)) return null;
  let previous = start;
  for (let index = 0; index < segments - 1; index++) {
    const offset = 4 + index * 3, value = knots[offset]!;
    if (!Number.isFinite(value) || value <= previous || value >= end || knots[offset + 1] !== value || knots[offset + 2] !== value) return null;
    previous = value;
  }
  if (entity.closed) {
    const first = entity.controlPoints[0]!, last = entity.controlPoints[count - 1]!;
    if (first[0] !== last[0] || first[1] !== last[1]) return null;
    return Array.from({length: segments}, (_, index) => ({index, anchor: index * 3, left: index === 0 ? count - 2 : index * 3 - 1, right: index * 3 + 1, ...(index === 0 ? {duplicateAnchor: count - 1} : {})}));
  }
  return Array.from({length: segments + 1}, (_, index) => ({index, anchor: index * 3, ...(index > 0 ? {left: index * 3 - 1} : {}), ...(index < segments ? {right: index * 3 + 1} : {})}));
}

function modes(value: unknown, count: number): CadDrawingBezierHandleTypes[] {
  if (!Array.isArray(value) || value.length !== count) throw Error('Bezier handle modes must match the curve nodes');
  return Array.from({length: count}, (_, index) => {
    if (!Object.hasOwn(value, index)) throw Error('Bezier handle modes must be dense');
    const item = value[index];
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).some(key => !['left', 'right', 'leftPoint', 'rightPoint'].includes(key))
        || !Object.hasOwn(item, 'left') || !Object.hasOwn(item, 'right') || !TYPES.includes(item.left) || !TYPES.includes(item.right)) throw Error('Invalid Bezier handle type');
    const point = (value: unknown): Point => {
      if (!Array.isArray(value) || value.length !== 2 || ![0, 1].every(index => Object.hasOwn(value, index) && typeof value[index] === 'number' && Number.isFinite(value[index]))) throw Error('Invalid Bezier endpoint handle position');
      return [value[0], value[1]];
    };
    return {left: item.left, right: item.right, ...(item.leftPoint !== undefined ? {leftPoint: point(item.leftPoint)} : {}), ...(item.rightPoint !== undefined ? {rightPoint: point(item.rightPoint)} : {})};
  });
}

function finite(point: readonly number[]): [number, number] {
  if (point.length !== 2 || ![0, 1].every(index => Object.hasOwn(point, index) && Number.isFinite(point[index]))) throw new CadRegionCurveError('numeric_range', 'Bezier handle calculation exceeds the numeric range');
  return [point[0]!, point[1]!];
}

function interpolate(a: Point, b: Point, factor: number): Point {
  return finite(a.map((coordinate, axis) => {
    const difference = b[axis]! - coordinate;
    return Number.isFinite(difference) ? coordinate + difference * factor : coordinate * (1 - factor) + b[axis]! * factor;
  }));
}

type Length = {scale: number; norm: number; power: number};
function direction(from: Point, to: Point): {unit: Point; length: Length} {
  let delta: Point = [to[0] - from[0], to[1] - from[1]], power = 0;
  if (!delta.every(Number.isFinite)) {
    delta = [to[0] * .5 - from[0] * .5, to[1] * .5 - from[1] * .5];
    power = 1;
  }
  const scale = Math.max(...delta.map(Math.abs));
  if (scale === 0) return {unit: [0, 0], length: {scale: 1, norm: 1, power: 0}};
  const normalized: Point = [delta[0] / scale, delta[1] / scale], norm = Math.hypot(...normalized);
  return {unit: [normalized[0] / norm, normalized[1] / norm], length: {scale, norm, power}};
}
function exactLength(length: Length) {
  return exact.multiply(exact.multiply(exact.source(length.scale), exact.source(length.norm)), exact.source(2 ** length.power));
}
function clampLength(length: Length, maximum: Length): Length {
  const actual = length.scale * length.norm * 2 ** length.power;
  const cap = maximum.scale * maximum.norm * 2 ** maximum.power;
  if (Number.isFinite(actual) && Number.isFinite(cap) && actual !== 0 && cap !== 0) return actual <= cap ? length : maximum;
  return exact.sign(exact.subtract(exactLength(length), exactLength(maximum))) <= 0 ? length : maximum;
}
function offsetPoint(anchor: Point, unit: Point, length: Length, factor: number): Point {
  return finite(anchor.map((coordinate, axis) => {
    const coefficient = unit[axis]! * length.norm * factor;
    const offset = coefficient * length.scale * 2 ** length.power, result = coordinate + offset;
    if (Number.isFinite(result) && (offset !== 0 || coefficient === 0)) return result;
    const displacement = exact.multiply(exact.multiply(exact.source(coefficient), exact.source(length.scale)), exact.source(2 ** length.power));
    return exact.number(exact.add(exact.source(coordinate), displacement));
  }));
}
/** Intrinsic distances preserve the object's local metric under frame transforms. */
function autoHandles(previous: Point | undefined, anchor: Point, next: Point | undefined): {left?: Point; right?: Point} {
  const a = previous ? direction(previous, anchor) : direction(anchor, next!);
  const b = next ? direction(anchor, next) : direction(previous!, anchor);
  const tangent: Point = [a.unit[0] + b.unit[0], a.unit[1] + b.unit[1]];
  const norm = Math.hypot(...tangent);
  if (norm === 0) return {};
  const unit: Point = [tangent[0] / norm, tangent[1] / norm];
  const left = clampLength(a.length, {...b.length, norm: 5 * b.length.norm});
  const right = clampLength(b.length, {...left, norm: 5 * left.norm});
  return {left: offsetPoint(anchor, unit, left, -1 / 2.5614), right: offsetPoint(anchor, unit, right, 1 / 2.5614)};
}
function align(anchor: Point, source: Point, previous: Point): Point {
  if (source[0] === anchor[0] && source[1] === anchor[1]) return previous;
  const basis = direction(anchor, source), other = direction(anchor, previous);
  const length = previous[0] === anchor[0] && previous[1] === anchor[1] ? {scale: 0, norm: 0, power: 0} : other.length;
  return offsetPoint(anchor, basis.unit, length, -1);
}

/** Curve Auto uses the normalized angle bisector and Blender's 2.5614 scale.
 * Vector handles use thirds of adjacent edges. Selected-side alignment preserves
 * the opposite length. Both sides remain independent when either side is Free. */
export function cadDrawingRecalculateBezierHandles<T extends Bezier>(entity: T, selection: ReadonlySet<number | string> = new Set()): T {
  if (!entity.bezierHandles) return entity;
  const nodes = cadDrawingBezierNodes(entity);
  if (!nodes) throw Error('Bezier handle types require a composite cubic curve');
  const types = modes(entity.bezierHandles, nodes.length), points = entity.controlPoints.map(point => [...point] as Point);
  for (const node of nodes) {
    const anchor = points[node.anchor]!, type = types[node.index]!;
    const beforeNode = nodes[node.index - 1] ?? (entity.closed ? nodes.at(-1) : undefined);
    const afterNode = nodes[node.index + 1] ?? (entity.closed ? nodes[0] : undefined);
    const previous = beforeNode ? points[beforeNode.anchor]! : undefined;
    const next = afterNode ? points[afterNode.anchor]! : undefined;
    const leftPoint = () => node.left === undefined ? type.leftPoint : points[node.left];
    const rightPoint = () => node.right === undefined ? type.rightPoint : points[node.right];
    const write = (side: 'left' | 'right', point: Point) => {
      const index = node[side];
      if (index !== undefined) points[index] = point;
      else if (type[side + 'Point' as 'leftPoint' | 'rightPoint'] !== undefined) type[side + 'Point' as 'leftPoint' | 'rightPoint'] = point;
    };
    if (type.left === 'auto' || type.right === 'auto') {
      const auto = autoHandles(previous, anchor, next);
      if (leftPoint() && type.left === 'auto' && auto.left) write('left', auto.left);
      if (rightPoint() && type.right === 'auto' && auto.right) write('right', auto.right);
    }
    if (leftPoint() && type.left === 'vector') {
      const point = previous ? interpolate(anchor, previous, 1 / 3) : offsetPoint(anchor, direction(next!, anchor).unit, direction(next!, anchor).length, 1 / 3);
      write('left', point);
    }
    if (rightPoint() && type.right === 'vector') {
      const point = next ? interpolate(anchor, next, 1 / 3) : offsetPoint(anchor, direction(previous!, anchor).unit, direction(previous!, anchor).length, 1 / 3);
      write('right', point);
    }
    if (!leftPoint() || !rightPoint() || type.left === 'free' || type.right === 'free') continue;
    const leftSelected = node.left !== undefined && selection.has(node.left) || selection.has(`${node.index}:left`);
    if (leftSelected) {
      if (type.right === 'aligned') write('right', align(anchor, leftPoint()!, rightPoint()!));
      if (type.left === 'aligned') write('left', align(anchor, rightPoint()!, leftPoint()!));
    } else {
      if (type.left === 'aligned') write('left', align(anchor, rightPoint()!, leftPoint()!));
      if (type.right === 'aligned') write('right', align(anchor, leftPoint()!, rightPoint()!));
    }
  }
  return {...entity, controlPoints: points, bezierHandles: types};
}

export function cadDrawingValidateBezierHandles(value: unknown, entity: Bezier): CadDrawingBezierHandleTypes[] {
  const nodes = cadDrawingBezierNodes(entity);
  if (!nodes) throw Error('Bezier handle modes require a composite cubic curve');
  const types = modes(value, nodes.length);
  for (const node of nodes) {
    if (node.left !== undefined && types[node.index]!.leftPoint !== undefined || node.right !== undefined && types[node.index]!.rightPoint !== undefined) throw Error('Endpoint handle positions belong to unused open-curve handles');
    for (const point of [types[node.index]!.leftPoint, types[node.index]!.rightPoint]) if (point && !cadRegionWorldPoint(entity.frame, point).every(Number.isFinite)) throw new CadRegionCurveError('numeric_range', 'Endpoint handle world coordinates cannot be represented');
  }
  const expected = cadDrawingRecalculateBezierHandles({...entity, bezierHandles: types});
  for (const node of nodes) {
    for (const side of ['left', 'right'] as const) {
      const index = node[side];
      if (types[node.index]![side] === 'free') continue;
      const field = side + 'Point' as 'leftPoint' | 'rightPoint';
      const actual = index === undefined ? types[node.index]![field] : entity.controlPoints[index];
      const target = index === undefined ? expected.bezierHandles![node.index]![field] : expected.controlPoints[index];
      if (!actual || !target) continue;
      const anchor = entity.controlPoints[node.anchor]!;
      for (const axis of [0, 1] as const) {
        const allowance = 64 * Math.max(cadDrawingCoordinateUlp(actual[axis]), cadDrawingCoordinateUlp(target[axis]), cadDrawingCoordinateUlp(anchor[axis]));
        if (Math.abs(actual[axis] - target[axis]) > allowance) throw Error('Bezier control geometry does not match its handle modes');
      }
    }
  }
  return types;
}

export function cadDrawingBezierModesAfterEdit<T extends Bezier>(entity: T, points: Point[], selectedIndices: readonly number[], nodeSelection: boolean, hiddenUpdates: ReadonlyMap<string, Point> = new Map()): T {
  if (!entity.bezierHandles) return {...entity, controlPoints: points};
  const nodes = cadDrawingBezierNodes(entity);
  if (!nodes) throw Error('Bezier handle modes require a composite cubic curve');
  const types = modes(entity.bezierHandles, nodes.length), selected = new Set(selectedIndices);
  for (const node of nodes) {
    const type = types[node.index]!, selectedAnchor = selected.has(node.anchor) || node.duplicateAnchor !== undefined && selected.has(node.duplicateAnchor);
    const anchorMoved = points[node.anchor]!.some((value, axis) => value !== entity.controlPoints[node.anchor]![axis]);
    const handlesMoved = [node.left, node.right].some(index => index !== undefined && points[index]!.some((value, axis) => value !== entity.controlPoints[index]![axis])) || (['left', 'right'] as const).some(side => {const point = hiddenUpdates.get(`${node.index}:${side}`), before = type[side + 'Point' as 'leftPoint' | 'rightPoint']; return point && before && point.some((value, axis) => value !== before[axis]);});
    for (const side of ['left', 'right'] as const) {
      const field = side + 'Point' as 'leftPoint' | 'rightPoint';
      const override = hiddenUpdates.get(`${node.index}:${side}`), hidden = type[field];
      if (override) type[field] = [...override];
      else if (hidden && nodeSelection && selectedAnchor && anchorMoved) {
        type[field] = cadDrawingBezierTranslatedPoint(hidden, entity.controlPoints[node.anchor]!, points[node.anchor]!);
      }
    }
    const anchorSelected = selectedAnchor && !(nodeSelection && !anchorMoved && handlesMoved);
    const left = node.left !== undefined && selected.has(node.left) || nodeSelection && selectedAnchor;
    const right = node.right !== undefined && selected.has(node.right) || nodeSelection && selectedAnchor;
    if (!left && !anchorSelected && !right || left && anchorSelected && right) continue;
    if (type.left === 'auto') type.left = 'aligned';
    if (type.right === 'auto') type.right = 'aligned';
    if (type.left === 'vector' && left !== anchorSelected) type.left = 'free';
    if (type.right === 'vector' && right !== anchorSelected) type.right = 'free';
  }
  return cadDrawingRecalculateBezierHandles({...entity, controlPoints: points, bezierHandles: types}, selected);
}

export function cadDrawingBezierSetHandleType<T extends Bezier>(entity: T, selectedIndices: readonly (number | string)[], type: CadDrawingBezierHandleType): T {
  if (!TYPES.includes(type)) throw Error('Invalid Bezier handle type');
  const nodes = cadDrawingBezierNodes(entity);
  if (!nodes) throw Error('Handle types require a composite cubic Bezier');
  const types: CadDrawingBezierHandleTypes[] = entity.bezierHandles ? modes(entity.bezierHandles, nodes.length) : nodes.map(() => ({left: 'free', right: 'free'}));
  const selected = new Set(selectedIndices);
  if (!selected.size || selected.size !== selectedIndices.length) throw Error('Select distinct Bezier controls');
  for (let index = 0; index < selectedIndices.length; index++) {
    if (!Object.hasOwn(selectedIndices, index)) throw Error('Bezier control selections must be dense');
    const selectedIndex = selectedIndices[index]!;
    if (typeof selectedIndex === 'number') {
      if (!Number.isSafeInteger(selectedIndex) || selectedIndex < 0 || selectedIndex >= entity.controlPoints.length) throw Error('Invalid Bezier control index');
    } else {
      const parts = /^(\d+):(left|right)$/.exec(selectedIndex);
      const node = parts ? nodes[Number(parts[1])] : undefined;
      if (!parts || !node || node[parts[2] as 'left' | 'right'] !== undefined) throw Error('Invalid endpoint handle selection');
    }
  }
  for (const node of nodes) {
    const anchor = selected.has(node.anchor) || node.duplicateAnchor !== undefined && selected.has(node.duplicateAnchor);
    const left = anchor || node.left !== undefined && selected.has(node.left) || selected.has(`${node.index}:left`), right = anchor || node.right !== undefined && selected.has(node.right) || selected.has(`${node.index}:right`);
    if (anchor) {
      if (node.left !== undefined) selected.add(node.left);
      if (node.right !== undefined) selected.add(node.right);
      if (types[node.index]!.leftPoint) selected.add(`${node.index}:left`);
      if (types[node.index]!.rightPoint) selected.add(`${node.index}:right`);
    }
    if (left) types[node.index]!.left = type;
    if (right) types[node.index]!.right = type;
    if ((type === 'auto' || type === 'vector') && types[node.index]!.left !== types[node.index]!.right) {
      if (types[node.index]!.left === 'aligned' || types[node.index]!.left === 'auto') types[node.index]!.left = 'free';
      if (types[node.index]!.right === 'aligned' || types[node.index]!.right === 'auto') types[node.index]!.right = 'free';
    }
  }
  return cadDrawingRecalculateBezierHandles({...entity, bezierHandles: types}, selected);
}

/** Intrinsic auxiliary endpoint controls use the same mode transitions as visible handles. */
export function cadDrawingBezierSetEndpointPoint<T extends Bezier>(entity: T, nodeIndex: number, side: 'left' | 'right', point: Point): T {
  const nodes = cadDrawingBezierNodes(entity);
  if (!nodes || !nodes[nodeIndex] || nodes[nodeIndex]![side] !== undefined) throw Error('Select an unused endpoint handle');
  const types: CadDrawingBezierHandleTypes[] = entity.bezierHandles ? modes(entity.bezierHandles, nodes.length) : nodes.map(() => ({left: 'free', right: 'free'}));
  const type = types[nodeIndex]!;
  if (type.left === 'auto') type.left = 'aligned';
  if (type.right === 'auto') type.right = 'aligned';
  if (type[side] === 'vector') type[side] = 'free';
  type[side + 'Point' as 'leftPoint' | 'rightPoint'] = finite([...point]);
  return cadDrawingRecalculateBezierHandles({...entity, bezierHandles: types}, new Set([`${nodeIndex}:${side}`]));
}

export function cadDrawingBezierTranslatedPoint(point: Point, before: Point, after: Point): [number, number] {
  return finite(point.map((coordinate, axis) => {
    const value = coordinate + (after[axis]! - before[axis]!);
    if (Number.isFinite(value)) return value;
    return exact.number(exact.add(exact.source(coordinate), exact.subtract(exact.source(after[axis]!), exact.source(before[axis]!))));
  }));
}
