import {cadDrawingProducerScalarMath as math} from './cadDrawingProducerPrecision';

type Point = readonly [number, number];
export type CadDrawingRegionSourceReconstruction = {
  kind: 'source-hatch-boundary-reconstruction';
  snapshot: 'creation-time';
  method: 'analytic-circle-bulge.v1' | 'analytic-source-edge-loops.v2';
  sourceCoordinateUnits: 'drawing-units';
  sourceUnitScaleToMetres: number;
  maxDeviationSourceUnits: number;
  frameAtCreation: {xAxis: Point; yAxis: Point};
  frameNormUpperBound: number;
  maxDeviationMetres: number;
  lineJoins?: readonly {
    sourcePathIndex: number;
    sourceEdgeIndex: number;
    startDisplacementSourceUnits: number;
  }[];
};

function record(value: unknown, fields: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid region reconstruction record');
  if (Reflect.ownKeys(value).some(key => typeof key !== 'string' || !fields.includes(key))) {
    throw Error('Unknown region reconstruction field');
  }
  return value as Record<string, unknown>;
}

function positive(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw Error('Region reconstruction requires finite positive bounds');
  }
  return value;
}

function point(value: unknown): Point {
  if (!Array.isArray(value) || value.length !== 2 || !Object.hasOwn(value, 0) || !Object.hasOwn(value, 1)
      || !value.every(component => typeof component === 'number' && Number.isFinite(component))) {
    throw Error('Region reconstruction frame requires dense finite XY axes');
  }
  return [value[0], value[1]];
}

function sourceIndex(value: unknown, limit: number): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0 || Number(value) >= limit) {
    throw Error('Invalid region reconstruction source index');
  }
  return value as number;
}

/** Import-time provenance is retained after editing. Its axes describe the
 * original source-unit-to-metre placement, independently of the current frame. */
export function cadDrawingValidateRegionSourceReconstruction(
  value: unknown,
  limit: number,
): CadDrawingRegionSourceReconstruction {
  const input = record(value, ['kind', 'snapshot', 'method', 'sourceCoordinateUnits', 'sourceUnitScaleToMetres',
    'maxDeviationSourceUnits', 'frameAtCreation', 'frameNormUpperBound', 'maxDeviationMetres', 'lineJoins']);
  if (input.kind !== 'source-hatch-boundary-reconstruction' || input.snapshot !== 'creation-time'
      || input.sourceCoordinateUnits !== 'drawing-units'
      || typeof input.method !== 'string'
      || !['analytic-circle-bulge.v1', 'analytic-source-edge-loops.v2'].includes(input.method)) {
    throw Error('Invalid region reconstruction contract');
  }
  const frame = record(input.frameAtCreation, ['xAxis', 'yAxis']);
  const xAxis = point(frame.xAxis), yAxis = point(frame.yAxis);
  const sourceUnitScaleToMetres = positive(input.sourceUnitScaleToMetres);
  const maxDeviationSourceUnits = positive(input.maxDeviationSourceUnits);
  const frameNormUpperBound = positive(math.upperSum(...[...xAxis, ...yAxis].map(Math.abs)));
  const maxDeviationMetres = positive(math.upperProduct(maxDeviationSourceUnits, frameNormUpperBound));
  if (input.frameNormUpperBound !== frameNormUpperBound || input.maxDeviationMetres !== maxDeviationMetres) {
    throw Error('Region reconstruction placement bounds contradict their creation-time axes');
  }
  let lineJoins: CadDrawingRegionSourceReconstruction['lineJoins'];
  if (input.method === 'analytic-source-edge-loops.v2') {
    if (!Array.isArray(input.lineJoins) || input.lineJoins.length < 1 || input.lineJoins.length > limit) {
      throw Error('Region reconstruction source joins exceed the drawing budget');
    }
    const seen = new Set<string>();
    lineJoins = Array.from(input.lineJoins, value => {
      const join = record(value, ['sourcePathIndex', 'sourceEdgeIndex', 'startDisplacementSourceUnits']);
      const sourcePathIndex = sourceIndex(join.sourcePathIndex, limit);
      const sourceEdgeIndex = sourceIndex(join.sourceEdgeIndex, limit);
      const startDisplacementSourceUnits = positive(join.startDisplacementSourceUnits);
      const key = `${sourcePathIndex}/${sourceEdgeIndex}`;
      if (seen.has(key) || startDisplacementSourceUnits > maxDeviationSourceUnits) {
        throw Error('Region reconstruction source join contradicts its certificate');
      }
      seen.add(key);
      return {sourcePathIndex, sourceEdgeIndex, startDisplacementSourceUnits};
    });
  } else if (input.lineJoins !== undefined) {
    throw Error('Circular region reconstruction cannot declare line-start changes');
  }
  return {
    kind: 'source-hatch-boundary-reconstruction', snapshot: 'creation-time',
    method: input.method as CadDrawingRegionSourceReconstruction['method'],
    sourceCoordinateUnits: 'drawing-units', sourceUnitScaleToMetres, maxDeviationSourceUnits,
    frameAtCreation: {xAxis, yAxis}, frameNormUpperBound, maxDeviationMetres,
    ...(lineJoins ? {lineJoins} : {}),
  };
}
