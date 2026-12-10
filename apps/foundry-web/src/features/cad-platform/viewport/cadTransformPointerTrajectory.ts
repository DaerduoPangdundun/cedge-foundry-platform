export type CadTransformPointerPosition = readonly [number, number];
export interface CadTransformVirtualPointer {
  readonly previous: CadTransformPointerPosition;
  readonly accumulated: CadTransformPointerPosition;
}
export interface CadTransformAnglePointer {
  readonly launch: CadTransformPointerPosition;
  readonly center: CadTransformPointerPosition;
  readonly current: CadTransformPointerPosition;
  readonly factor: number;
  readonly anglePrevious: CadTransformPointerPosition;
  readonly angleRadians: number;
  readonly regionHeight?: number;
}
export interface CadTransformSpringPointer {
  readonly launch: CadTransformPointerPosition;
  readonly center: CadTransformPointerPosition;
  readonly current: CadTransformPointerPosition;
  readonly factor: number;
  readonly virtualPrevious: CadTransformPointerPosition;
  readonly virtualAccumulated: CadTransformPointerPosition;
  readonly regionHeight: number;
}
function pair(value: unknown): value is CadTransformPointerPosition {
  return Array.isArray(value) && value.length === 2 && [0, 1].every(index => Object.hasOwn(value, index)
    && typeof value[index] === 'number' && Number.isFinite(value[index]));
}
/** Source stores launch and pivot in region-space float2. Reflect before
 * rounding so fractional region heights preserve the source Y-up coordinate. */
function floatPosition(value: CadTransformPointerPosition, height: number): CadTransformPointerPosition | null {
  if (!pair(value) || !Number.isFinite(height) || height < 0) return null;
  const x = Math.fround(value[0]), y = Math.fround(height - value[1]);
  const result: CadTransformPointerPosition = [x, height - y];
  return pair(result) ? result : null;
}
function validAngle(pointer: CadTransformAnglePointer): boolean {
  return !!pointer && [pointer.launch, pointer.center, pointer.current, pointer.anglePrevious].every(pair)
    && Number.isFinite(pointer.factor) && Number.isFinite(pointer.angleRadians)
    && (pointer.regionHeight === undefined || Number.isFinite(pointer.regionHeight) && pointer.regionHeight >= 0);
}
function validSpring(pointer: CadTransformSpringPointer): boolean {
  return !!pointer && [pointer.launch, pointer.center, pointer.current, pointer.virtualPrevious, pointer.virtualAccumulated].every(pair)
    && Number.isFinite(pointer.factor) && pointer.factor > 0 && Number.isFinite(pointer.regionHeight) && pointer.regionHeight > 0;
}

/** Shared source virtual input. Only active G/S/RR advances this state. Ordinary
 * Angle is nonvirtual and leaves it untouched. Weight is 1, .1, or 1/30. */
export function cadMoveTransformVirtualPointer(pointer: CadTransformVirtualPointer, physicalOffset: CadTransformPointerPosition, weight = 1): CadTransformVirtualPointer | null {
  if (!pointer || !pair(pointer.previous) || !pair(pointer.accumulated) || !pair(physicalOffset)
    || !Number.isFinite(weight) || weight <= 0) return null;
  const accumulated = physicalOffset.map((value, axis) => pointer.accumulated[axis]!
    + (value - pointer.previous[axis]!) * weight) as [number, number];
  return pair(accumulated) ? {previous: [...physicalOffset], accumulated} : null;
}

export function cadCreateTransformAnglePointer(launch: CadTransformPointerPosition, center: CadTransformPointerPosition, regionHeight = 0): CadTransformAnglePointer | null {
  const initial = floatPosition(launch, regionHeight), pivot = floatPosition(center, regionHeight);
  return initial && pivot ? {launch: initial, center: pivot, current: [...initial], factor: 0,
    anglePrevious: [...initial], angleRadians: 0, regionHeight} : null;
}
/** Raw source angle is positive clockwise in CSS. Source free rotation uses
 * the negative VIEW backward axis for both pointer and typed angles. Constraint
 * rotation uses its positive basis axis and its source view-dependent sign.
 * Numeric input and snapping are resolved by the caller after this raw input. */
export function cadMoveTransformAnglePointer(pointer: CadTransformAnglePointer, current: CadTransformPointerPosition, precise = false): CadTransformAnglePointer | null {
  if (!validAngle(pointer) || !pair(current)) return null;
  const height = pointer.regionHeight ?? 0;
  const pivot = floatPosition(pointer.center, height), launch = floatPosition(pointer.launch, height);
  const point = floatPosition(current, height), prior = floatPosition(pointer.anglePrevious, height);
  if (!pivot || !launch || !point || !prior) return null;
  const previous = prior.map((value, axis) => Math.fround(value - pivot[axis]!)) as [number, number];
  const next = point.map((value, axis) => Math.fround(value - pivot[axis]!)) as [number, number];
  if (!pair(previous) || !pair(next)) return null;
  const previousLength = Math.hypot(...previous), nextLength = Math.hypot(...next);
  if (!Number.isFinite(previousLength) || !Number.isFinite(nextLength)) return null;
  // Fixed source normalize_v2 uses squared length > 1e-35. At zero direction
  // it preserves the old angle and previous point, including later recovery.
  const previousSquare = Math.fround(Math.fround(previous[0] ** 2) + Math.fround(previous[1] ** 2));
  const nextSquare = Math.fround(Math.fround(next[0] ** 2) + Math.fround(next[1] ** 2));
  if (!Number.isFinite(previousSquare) || !Number.isFinite(nextSquare)) return null;
  if (previousSquare <= Math.fround(1e-35) || nextSquare <= Math.fround(1e-35)) return {...pointer, center: pivot, launch, current: point};
  const a = previous.map(value => value / previousLength), b = next.map(value => value / nextLength);
  const dot = a[0]! * b[0]! + a[1]! * b[1]!;
  const distance = dot >= 0 ? Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!) : Math.hypot(a[0]! + b[0]!, a[1]! + b[1]!);
  const smallAngle = 2 * Math.asin(Math.min(1, distance / 2));
  let angle = dot >= 0 ? smallAngle : Math.PI - smallAngle;
  if (a[0]! * b[1]! - a[1]! * b[0]! < 0) angle = -angle;
  const angleRadians = pointer.angleRadians + angle * (precise ? 1 / 30 : 1);
  return Number.isFinite(angleRadians) ? {...pointer, center: pivot, launch, current: point, anglePrevious: point, angleRadians} : null;
}
export function cadReadTransformAnglePointer(pointer: CadTransformAnglePointer): number | null {
  return validAngle(pointer) ? pointer.angleRadians : null;
}

/** New S mode recalculates its launch radius but keeps the common virtual state.
 * Region height converts CSS Y into source region Y-up for integer flip tests. */
export function cadCreateTransformSpringPointer(launch: CadTransformPointerPosition, center: CadTransformPointerPosition, regionHeight: number,
  virtual: CadTransformVirtualPointer = {previous: [0, 0], accumulated: [0, 0]}): CadTransformSpringPointer | null {
  if (!pair(launch) || !pair(center) || !Number.isFinite(regionHeight) || regionHeight <= 0
    || !virtual || !pair(virtual.previous) || !pair(virtual.accumulated)) return null;
  const initial = floatPosition(launch, regionHeight), pivot = floatPosition(center, regionHeight);
  if (!initial || !pivot) return null;
  const radius = Math.hypot(Math.fround(pivot[0] - initial[0]), Math.fround(pivot[1] - initial[1]));
  return Number.isFinite(radius) ? {launch: initial, center: pivot, current: [...initial], factor: radius || 1,
    virtualPrevious: [...virtual.previous], virtualAccumulated: [...virtual.accumulated], regionHeight} : null;
}
export function cadMoveTransformSpringPointer(pointer: CadTransformSpringPointer, current: CadTransformPointerPosition, precise = false): CadTransformSpringPointer | null {
  if (!validSpring(pointer) || !pair(current)) return null;
  const launch = floatPosition(pointer.launch, pointer.regionHeight), center = floatPosition(pointer.center, pointer.regionHeight);
  const point = floatPosition(current, pointer.regionHeight);
  if (!launch || !center || !point) return null;
  const offset = point.map((value, axis) => Math.fround(value - launch[axis]!)) as [number, number];
  const virtual = cadMoveTransformVirtualPointer({previous: pointer.virtualPrevious, accumulated: pointer.virtualAccumulated}, offset, precise ? .1 : 1);
  return virtual ? {...pointer, launch, center, current: point, virtualPrevious: virtual.previous, virtualAccumulated: virtual.accumulated} : null;
}
export function cadReadTransformSpringPointer(pointer: CadTransformSpringPointer): number | null {
  if (!validSpring(pointer)) return null;
  const center = floatPosition(pointer.center, pointer.regionHeight), launch = floatPosition(pointer.launch, pointer.regionHeight);
  if (!center || !launch) return null;
  const point = launch.map((value, axis) => value + pointer.virtualAccumulated[axis]!) as [number, number];
  const sourceCenter = [center[0], pointer.regionHeight - center[1]];
  const sourceLaunch = [launch[0], pointer.regionHeight - launch[1]];
  const sourcePoint = [point[0], pointer.regionHeight - point[1]];
  const radius = Math.hypot(center[0] - point[0], center[1] - point[1]);
  const value = radius / pointer.factor;
  if (!pair(point) || !sourceCenter.every(Number.isFinite) || !sourceLaunch.every(Number.isFinite)
    || !sourcePoint.every(Number.isFinite) || !Number.isFinite(value)) return null;
  // Source casts the center first, then casts each difference to int64. BigInt
  // keeps the sign exact without overflowing the integer dot product in JS.
  const initialDifferences = sourceCenter.map((center, axis) => Math.trunc(Math.trunc(center) - sourceLaunch[axis]!));
  const currentDifferences = sourceCenter.map((center, axis) => Math.trunc(Math.trunc(center) - sourcePoint[axis]!));
  if (![...initialDifferences, ...currentDifferences].every(Number.isFinite)) return null;
  const initial = initialDifferences.map(value => BigInt(value));
  const current = currentDifferences.map(value => BigInt(value));
  return initial[0]! * current[0]! + initial[1]! * current[1]! < 0n ? -value : value;
}
