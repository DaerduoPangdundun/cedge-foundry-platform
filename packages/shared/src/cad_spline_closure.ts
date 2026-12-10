import { CadRegionCurveError, cadRegionExactScalarMath as exact, type CadRegionExactScalar } from './cad_region.js';
import { cadDrawingValidateSplineGeometry, cadDrawingSplineSpans, type CadDrawingSplineGeometry, type CadDrawingSplineSpan } from './cad_spline_geometry.js';
type Rational = CadRegionExactScalar;
type ExactPoint = readonly [
    Rational,
    Rational
];
export class CadDrawingSplineClosureError extends Error {
    constructor(readonly reason: string) { super(reason); }
}
/** Internal exact endpoint evaluator and continuity proof, shared with area integration. */
export function cadDrawingSplineExactClosure(input: CadDrawingSplineGeometry, checked: (value: Rational) => Rational) {
    const source = (value: number) => checked(exact.source(value));
    const add = (a: Rational, b: Rational) => checked(exact.add(a, b));
    const subtract = (a: Rational, b: Rational) => checked(exact.subtract(a, b));
    const multiply = (a: Rational, b: Rational) => checked(exact.multiply(a, b));
    const divide = (a: Rational, b: Rational) => checked(exact.divide(a, b));
    const equal = (a: Rational, b: Rational) => a.n === b.n && a.d === b.d;
    const equalPoint = (a: ExactPoint, b: ExactPoint) => equal(a[0], b[0]) && equal(a[1], b[1]);
    const geometry = cadDrawingValidateSplineGeometry(input), spans = cadDrawingSplineSpans(geometry);
    if (!spans.length)
        throw new CadDrawingSplineClosureError('invalid_geometry');
    const zero = source(0), one = source(1);
    const endpoint = (span: CadDrawingSplineSpan, end: boolean): ExactPoint => {
        const value = end ? span.end : span.start;
        const clampStart = end ? span.index + 1 : span.index - geometry.degree;
        if (geometry.degree === 1 || Array.from({ length: geometry.degree + 1 }, (_, index) => geometry.knots[clampStart + index]).every(knot => knot === value)) {
            const control = geometry.controlPoints[end ? span.index : span.index - geometry.degree]!;
            return [source(control[0]), source(control[1])];
        }
        const parameter = source(end ? span.end : span.start);
        const values = Array.from({ length: geometry.degree + 1 }, (_, ordinal) => {
            const index = span.index - geometry.degree + ordinal, point = geometry.controlPoints[index]!;
            const weight = source(geometry.weights?.length ? geometry.weights[index]! : 1);
            return [multiply(source(point[0]), weight), multiply(source(point[1]), weight), weight];
        });
        for (let level = 1; level <= geometry.degree; level++) {
            for (let ordinal = geometry.degree; ordinal >= level; ordinal--) {
                const index = span.index - geometry.degree + ordinal;
                const left = source(geometry.knots[index]!), right = source(geometry.knots[index + geometry.degree - level + 1]!);
                const denominator = subtract(right, left);
                const alpha = denominator.n === 0n ? zero : divide(subtract(parameter, left), denominator);
                const before = values[ordinal - 1]!, after = values[ordinal]!, complement = subtract(one, alpha);
                for (const axis of [0, 1, 2])
                    after[axis] = add(multiply(complement, before[axis]!), multiply(alpha, after[axis]!));
            }
        }
        const homogeneous = values[geometry.degree]!;
        return [divide(homogeneous[0]!, homogeneous[2]!), divide(homogeneous[1]!, homogeneous[2]!)];
    };
    const first = endpoint(spans[0]!, false), last = endpoint(spans.at(-1)!, true);
    if (!equalPoint(first, last))
        throw new CadDrawingSplineClosureError('open_curve');
    // Knot multiplicity <=degree gives a structurally continuous rational
    // curve. Higher multiplicities need equality of the actual one-sided limits.
    const multiplicities = new Map<number, number>();
    for (const knot of geometry.knots)
        multiplicities.set(knot, (multiplicities.get(knot) ?? 0) + 1);
    for (let index = 1; index < spans.length; index++) {
        const before = spans[index - 1]!, after = spans[index]!;
        if ((multiplicities.get(after.start) ?? 0) > geometry.degree
            && !equalPoint(endpoint(before, true), endpoint(after, false)))
            throw new CadDrawingSplineClosureError('discontinuous_spans');
    }
    return { geometry, spans, first, endpoint, zero };
}
/** Parameter closure is independent of quadrature budgets and area availability. */
export function cadDrawingSplineParameterClosure(input: CadDrawingSplineGeometry, options: {
    maxProofOperations?: number;
} = {}): {
    closed: boolean;
    reason?: string;
    operations: number;
} {
    let operations = 0;
    const maximum = options.maxProofOperations ?? 1000000;
    if (!Number.isSafeInteger(maximum) || maximum < 0)
        return { closed: false, reason: 'invalid_options', operations };
    const checked = (value: Rational) => {
        if (++operations > maximum) {
            throw new CadDrawingSplineClosureError('work_budget');
        }
        if (value.n.toString(2).length > 65536 || value.d.toString(2).length > 65536) {
            throw new CadDrawingSplineClosureError('numeric_range');
        }
        return value;
    };
    try {
        cadDrawingSplineExactClosure(input, checked);
        return { closed: true, operations };
    }
    catch (error) {
        if (error instanceof CadDrawingSplineClosureError || error instanceof CadRegionCurveError)
            return { closed: false, reason: error.reason, operations };
        throw error;
    }
}
