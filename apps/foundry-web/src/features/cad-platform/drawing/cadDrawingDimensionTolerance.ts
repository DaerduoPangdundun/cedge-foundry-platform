import type {CadDrawingDimension} from './cadDrawingDocument';

/** Magnitudes in drawing metres, including the lower (negative) deviation. */
export type CadDrawingDimensionTolerance = {plus: number; minus: number};

export function cadDrawingSupportsTolerance(kind: unknown): boolean {
  return kind === 'aligned' || kind === 'diameter' || kind === 'radius';
}

export function cadDrawingValidateDimensionTolerance(value: unknown, kind: CadDrawingDimension['kind'], limit: number): CadDrawingDimensionTolerance | undefined {
  if (value === undefined) return undefined;
  if (!cadDrawingSupportsTolerance(kind) || value === null || typeof value !== 'object'
    || Object.keys(value).some(key => key !== 'plus' && key !== 'minus')
    || !Object.hasOwn(value, 'plus') || !Object.hasOwn(value, 'minus')) {
    throw Error('Tolerance requires upper and lower deviations on a linear or radial dimension');
  }
  const {plus, minus} = value as Record<'plus' | 'minus', unknown>;
  if (typeof plus !== 'number' || typeof minus !== 'number' || !Number.isFinite(plus) || !Number.isFinite(minus)
    || plus < 0 || minus < 0 || plus > limit || minus > limit) {
    throw Error('Tolerance magnitudes must be finite and nonnegative');
  }
  return plus || minus ? {plus: plus || 0, minus: minus || 0} : undefined;
}

export function cadDrawingToleranceSuffix(tolerance: CadDrawingDimensionTolerance | undefined, format: (metres: number) => string): string {
  if (!tolerance) return '';
  const {plus, minus} = tolerance;
  return plus === minus ? ' \u00b1' + format(plus) : ' +' + format(plus) + '/-' + format(minus);
}
