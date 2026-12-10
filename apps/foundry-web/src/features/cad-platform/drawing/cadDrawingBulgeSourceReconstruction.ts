import {cadDrawingProducerScalarMath as math} from './cadDrawingProducerPrecision';

type Point = readonly [number, number];
export type CadDrawingBulgeSourceReconstruction = {
  kind: 'source-bulge-reconstruction';
  snapshot: 'creation-time';
  method: 'rational-quadratic-source-bulges.v1';
  authorControlPoints: false;
  parameterization: 'piecewise-unit-bezier';
  sourceCoordinateUnits: 'drawing-units';
  sourceUnitScaleToMetres: number;
  sourceEdgeCount: number;
  bezierSpanCount: number;
  maxDeviationSourceUnits: number;
  frameAtCreation: {xAxis: Point; yAxis: Point};
  frameNormUpperBound: number;
  maxDeviationMetres: number;
};

function record(value: unknown, fields: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || Reflect.ownKeys(value).some(key => typeof key !== 'string' || !fields.includes(key))) {
    throw Error('Invalid source bulge reconstruction record');
  }
  return value as Record<string, unknown>;
}

function positive(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw Error('Source bulge reconstruction requires finite positive bounds');
  }
  return value;
}

function point(value: unknown): Point {
  if (!Array.isArray(value) || value.length !== 2 || !Object.hasOwn(value, 0) || !Object.hasOwn(value, 1)
      || !value.every(component => typeof component === 'number' && Number.isFinite(component))) {
    throw Error('Source bulge reconstruction requires dense finite XY axes');
  }
  return [value[0], value[1]];
}

/** This describes the imported curve at creation. Later control-point and
 * transform edits retain the snapshot independently of the current geometry. */
export function cadDrawingValidateBulgeSourceReconstruction(value: unknown, limit: number): CadDrawingBulgeSourceReconstruction {
  const input = record(value, ['kind', 'snapshot', 'method', 'authorControlPoints', 'parameterization',
    'sourceCoordinateUnits', 'sourceUnitScaleToMetres', 'sourceEdgeCount', 'bezierSpanCount',
    'maxDeviationSourceUnits', 'frameAtCreation', 'frameNormUpperBound', 'maxDeviationMetres']);
  if (input.kind !== 'source-bulge-reconstruction' || input.snapshot !== 'creation-time'
      || input.method !== 'rational-quadratic-source-bulges.v1' || input.authorControlPoints !== false
      || input.parameterization !== 'piecewise-unit-bezier' || input.sourceCoordinateUnits !== 'drawing-units') {
    throw Error('Invalid source bulge reconstruction contract');
  }
  const sourceEdgeCount = input.sourceEdgeCount, bezierSpanCount = input.bezierSpanCount;
  if (typeof sourceEdgeCount !== 'number' || typeof bezierSpanCount !== 'number'
      || !Number.isSafeInteger(sourceEdgeCount) || !Number.isSafeInteger(bezierSpanCount)
      || sourceEdgeCount < 1 || bezierSpanCount < sourceEdgeCount || bezierSpanCount * 2 + 1 > limit) {
    throw Error('Source bulge reconstruction exceeds the control-point budget');
  }
  const frame = record(input.frameAtCreation, ['xAxis', 'yAxis']);
  const xAxis = point(frame.xAxis), yAxis = point(frame.yAxis);
  const sourceUnitScaleToMetres = positive(input.sourceUnitScaleToMetres);
  const maxDeviationSourceUnits = positive(input.maxDeviationSourceUnits);
  const frameNormUpperBound = positive(math.upperSum(...[...xAxis, ...yAxis].map(Math.abs)));
  const maxDeviationMetres = positive(math.upperProduct(maxDeviationSourceUnits, frameNormUpperBound));
  if (input.frameNormUpperBound !== frameNormUpperBound || input.maxDeviationMetres !== maxDeviationMetres) {
    throw Error('Source bulge reconstruction bounds contradict the creation-time axes');
  }
  return {kind: 'source-bulge-reconstruction', snapshot: 'creation-time',
    method: 'rational-quadratic-source-bulges.v1', authorControlPoints: false,
    parameterization: 'piecewise-unit-bezier', sourceCoordinateUnits: 'drawing-units',
    sourceUnitScaleToMetres, sourceEdgeCount, bezierSpanCount, maxDeviationSourceUnits,
    frameAtCreation: {xAxis, yAxis}, frameNormUpperBound, maxDeviationMetres};
}
