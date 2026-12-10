import type {CadDrawingSourceFitSpline, CadDrawingSourceSplinePoint} from './cadDrawingSourceSplineEvidence';

export type CadDrawingFitSplineReconstructionMethod =
  | 'open_chord_natural_cubic_xyz_samples_v2'
  | 'open_chord_clamped_cubic_xyz_samples_v1'
  | 'open_chord_clamped_cubic_xyz_samples_v2'
  | 'open_chord_mixed_natural_clamped_cubic_xyz_samples_v1';

export type CadDrawingReconstructedFitSpline = Readonly<{
  geometry: Readonly<{
    degree: 3;
    controlPoints: readonly CadDrawingSourceSplinePoint[];
    knots: readonly number[];
    weights: readonly [];
    extrusion: CadDrawingSourceSplinePoint;
    closed: false;
    periodic: false;
  }>;
  reconstruction: Readonly<{
    kind: 'native-fit-point-reconstruction';
    method: CadDrawingFitSplineReconstructionMethod;
    authorControlPoints: false;
    constructionParameterization: 'source-chord-length';
    parameterization: 'piecewise-unit-bezier';
    fitPointCount: number;
    endpointConditions: Readonly<{start: 'natural' | 'clamped'; end: 'natural' | 'clamped'}>;
    chords: readonly number[];
    source: CadDrawingSourceFitSpline;
  }>;
}>;

export type CadDrawingFitSplineReconstructionUnsupported = Readonly<{
  reason: 'unsupported-geometry' | 'numeric_range';
  message: string;
}>;

const METHODS: readonly string[] = Object.freeze([
  'open_chord_natural_cubic_xyz_samples_v2',
  'open_chord_clamped_cubic_xyz_samples_v1',
  'open_chord_clamped_cubic_xyz_samples_v2',
  'open_chord_mixed_natural_clamped_cubic_xyz_samples_v1',
]);
type XYZ = [number, number, number];

class ReconstructionFailure extends Error {
  constructor(readonly reason: 'unsupported-geometry' | 'numeric_range', message: string) { super(message); }
}

function unsupported(message: string): never {
  throw new ReconstructionFailure('unsupported-geometry', message);
}

function numeric(message: string): never {
  throw new ReconstructionFailure('numeric_range', message);
}

function point(value: unknown): CadDrawingSourceSplinePoint {
  if (!Array.isArray(value) || value.length !== 3 || ![0, 1, 2].every(index => Object.hasOwn(value, index)
    && typeof value[index] === 'number' && Number.isFinite(value[index]))) {
    return unsupported('Fit spline points and tangents require dense finite WCS XYZ coordinates.');
  }
  return Object.freeze([value[0], value[1], value[2]]);
}

function tangent(value: CadDrawingSourceSplinePoint | null | undefined): XYZ | undefined {
  if (value === undefined || value === null) return undefined;
  const magnitude = Math.hypot(...value);
  if (!Number.isFinite(magnitude)) return numeric('Native fit tangent normalization exceeds the numeric range.');
  if (magnitude === 0) return undefined;
  return [value[0] / magnitude, value[1] / magnitude, value[2] / magnitude];
}

/** Reader parameters remain original source data. The returned control polygon
 * is a separately identified reconstruction of the declared native fit curve.
 * Per-span cubic Beziers use unit knot intervals, while their construction uses
 * original chord lengths. This changes global parameter speed, preserving each
 * native local-t cubic and avoiding cumulative-knot absorption. */
export function cadReconstructDrawingSourceFitSpline(
  input: CadDrawingSourceFitSpline,
): CadDrawingReconstructedFitSpline | CadDrawingFitSplineReconstructionUnsupported {
  try {
    if (!input || input.basis !== 'fit-points' || input.degree !== 3 || input.closed !== false || input.periodic !== false
      || input.fitPointOnly !== undefined && input.fitPointOnly !== true) {
      return unsupported('Native fit reconstruction requires an open, nonperiodic, fit-only cubic source.');
    }
    if (!Number.isSafeInteger(input.flags) || input.flags < 0 || input.flags % 2 !== 0 || Math.floor(input.flags / 2) % 2 !== 0) {
      return unsupported('Native fit source flags contradict open nonperiodic reconstruction.');
    }
    if (typeof input.fitReconstructionMethod !== 'string' || !METHODS.includes(input.fitReconstructionMethod)) {
      return unsupported('An explicitly supported native fitReconstructionMethod is required.');
    }
    if (input.sourceCoordinateSpace !== undefined && !['wcs_control_points', 'wcs_fit_points'].includes(input.sourceCoordinateSpace)) {
      return unsupported('Native fit reconstruction requires original WCS fit parameters.');
    }
    if (!Array.isArray(input.fitPoints) || input.fitPoints.length < 2) return unsupported('At least two original fit points are required.');
    const fitPoints: CadDrawingSourceSplinePoint[] = [];
    for (let index = 0; index < input.fitPoints.length; index += 1) {
      if (!Object.hasOwn(input.fitPoints, index)) return unsupported('Original fit points must be dense.');
      fitPoints.push(point(input.fitPoints[index]));
    }
    const startTangent = input.startTangent == null ? input.startTangent : point(input.startTangent);
    const endTangent = input.endTangent == null ? input.endTangent : point(input.endTangent);
    const source: CadDrawingSourceFitSpline = Object.freeze({
      ...input, fitPoints: Object.freeze(fitPoints), extrusion: point(input.extrusion),
      ...(startTangent === undefined ? {} : {startTangent}),
      ...(endTangent === undefined ? {} : {endTangent}),
    });
    const start = tangent(startTangent), end = tangent(endTangent);
    const count = fitPoints.length, chords: number[] = [], upper = Array<number>(count).fill(0);
    const rhs: XYZ[] = Array.from({length: count}, () => [0, 0, 0]);
    const second: XYZ[] = Array.from({length: count}, () => [0, 0, 0]);
    for (let index = 0; index + 1 < count; index += 1) {
      const a = fitPoints[index]!, b = fitPoints[index + 1]!;
      const chord = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      if (!Number.isFinite(chord)) return numeric('Native fit chord exceeds the numeric range.');
      if (chord === 0) return unsupported('Consecutive original fit points must be distinct.');
      chords.push(chord);
    }
    if (start) {
      upper[0] = .5;
      for (const axis of [0, 1, 2] as const) {
        rhs[0]![axis] = 3 * ((fitPoints[1]![axis] - fitPoints[0]![axis]) / chords[0]! - start[axis]) / chords[0]!;
      }
    }
    for (let index = 1; index + 1 < count; index += 1) {
      const left = chords[index - 1]!, right = chords[index]!;
      const diagonal = 2 * (left + right) - left * upper[index - 1]!;
      if (!Number.isFinite(diagonal) || diagonal <= 0) return numeric('Native fit tridiagonal system exceeds the numeric range.');
      upper[index] = right / diagonal;
      for (const axis of [0, 1, 2] as const) {
        const value = 6 * ((fitPoints[index + 1]![axis] - fitPoints[index]![axis]) / right
          - (fitPoints[index]![axis] - fitPoints[index - 1]![axis]) / left);
        rhs[index]![axis] = (value - left * rhs[index - 1]![axis]) / diagonal;
        if (!Number.isFinite(rhs[index]![axis])) return numeric('Native fit second-derivative solve exceeds the numeric range.');
      }
    }
    if (end) {
      const last = count - 1, span = chords[last - 1]!, diagonal = 2 * span - span * upper[last - 1]!;
      if (!Number.isFinite(diagonal) || diagonal <= 0) return numeric('Native fit endpoint system exceeds the numeric range.');
      for (const axis of [0, 1, 2] as const) {
        second[last]![axis] = (6 * (end[axis] - (fitPoints[last]![axis] - fitPoints[last - 1]![axis]) / span)
          - span * rhs[last - 1]![axis]) / diagonal;
      }
    }
    for (let index = count - 2; index >= 0; index -= 1) {
      for (const axis of [0, 1, 2] as const) second[index]![axis] = rhs[index]![axis] - upper[index]! * second[index + 1]![axis];
    }
    if (second.some(value => value.some(component => !Number.isFinite(component)))) return numeric('Native fit derivatives exceed the numeric range.');
    const controls: CadDrawingSourceSplinePoint[] = [fitPoints[0]!];
    const knots: number[] = [0, 0, 0, 0];
    for (let index = 0; index + 1 < count; index += 1) {
      const a = fitPoints[index]!, b = fitPoints[index + 1]!, h = chords[index]!;
      const first: XYZ = [0, 0, 0], last: XYZ = [0, 0, 0];
      for (const axis of [0, 1, 2] as const) {
        const delta = b[axis] - a[axis], m0 = second[index]![axis], m1 = second[index + 1]![axis];
        // Preserve the native length producer's chord-relative Bezier formula.
        const offset1 = delta / 3 - h * (h * m0 * 2 + h * m1) / 18;
        const offset2 = delta * 2 / 3 - h * (h * m0 + h * m1 * 2) / 18;
        first[axis] = a[axis] + offset1;
        last[axis] = a[axis] + offset2;
        if (![offset1, offset2, first[axis], last[axis]].every(Number.isFinite)) return numeric('Native fit Bezier controls exceed the numeric range.');
      }
      controls.push(Object.freeze(first), Object.freeze(last), b);
      const next = index + 1;
      if (next + 1 < count) knots.push(next, next, next);
    }
    const final = count - 1;
    knots.push(final, final, final, final);
    return Object.freeze({
      geometry: Object.freeze({degree: 3 as const, controlPoints: Object.freeze(controls), knots: Object.freeze(knots),
        weights: Object.freeze([]) as readonly [], extrusion: source.extrusion, closed: false as const, periodic: false as const}),
      reconstruction: Object.freeze({kind: 'native-fit-point-reconstruction' as const,
        method: input.fitReconstructionMethod as CadDrawingFitSplineReconstructionMethod, authorControlPoints: false as const,
        constructionParameterization: 'source-chord-length' as const, parameterization: 'piecewise-unit-bezier' as const,
        fitPointCount: count,
        endpointConditions: Object.freeze({start: start ? 'clamped' as const : 'natural' as const, end: end ? 'clamped' as const : 'natural' as const}),
        chords: Object.freeze(chords), source}),
    });
  } catch (error) {
    if (!(error instanceof ReconstructionFailure)) throw error;
    return Object.freeze({reason: error.reason, message: error.message});
  }
}
