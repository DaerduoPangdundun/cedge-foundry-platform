import type { CadRegionBounds, CadRegionEdge, CadRegionExactSupport, CadRegionFrame, CadRegionGeometry, CadRegionLength, CadRegionLoop, CadRegionPoint } from './cad_region_types.js';
export class CadRegionCurveError extends Error {
    constructor(readonly reason: 'invalid_geometry' | 'numeric_range', message: string) {
        super(message);
    }
}
type Rational = {
    n: bigint;
    d: bigint;
};
const one: Rational = { n: 1n, d: 1n };
const two: Rational = { n: 2n, d: 1n };
const four: Rational = { n: 4n, d: 1n };
const bits = new DataView(new ArrayBuffer(8));
const absolute = (value: bigint) => value < 0n ? -value : value;
function gcd(a: bigint, b: bigint): bigint {
    a = absolute(a);
    b = absolute(b);
    while (b) {
        const next = a % b;
        a = b;
        b = next;
    }
    return a;
}
function rational(n: bigint, d = 1n): Rational {
    if (d === 0n)
        throw new CadRegionCurveError('invalid_geometry', 'A region rational denominator is zero');
    if (n === 0n)
        return { n: 0n, d: 1n };
    if (d < 0n) {
        n = -n;
        d = -d;
    }
    const divisor = gcd(n, d);
    return { n: n / divisor, d: d / divisor };
}
function source(value: number): Rational {
    if (!Number.isFinite(value))
        throw new CadRegionCurveError('invalid_geometry', 'Region coordinates and bulges must be finite');
    bits.setFloat64(0, value, false);
    const high = bits.getUint32(0, false), low = bits.getUint32(4, false), exponent = (high >>> 20) & 2047;
    let mantissa = (BigInt(high & 1048575) << 32n) | BigInt(low);
    if (exponent)
        mantissa |= 1n << 52n;
    if (high >>> 31)
        mantissa = -mantissa;
    const power = exponent ? exponent - 1075 : -1074;
    return power >= 0 ? rational(mantissa << BigInt(power)) : rational(mantissa, 1n << BigInt(-power));
}
const add = (a: Rational, b: Rational) => rational(a.n * b.d + b.n * a.d, a.d * b.d);
const negate = (a: Rational): Rational => ({ n: -a.n, d: a.d });
const subtract = (a: Rational, b: Rational) => add(a, negate(b));
const multiply = (a: Rational, b: Rational) => rational(a.n * b.n, a.d * b.d);
const divide = (a: Rational, b: Rational) => rational(a.n * b.d, a.d * b.n);
const square = (a: Rational) => multiply(a, a);
const sign = (a: Rational) => a.n < 0n ? -1 : a.n > 0n ? 1 : 0;
/** Exact received-double arithmetic reused by source-parameter predicates.
 * Callers own their operation/precision budget. No floating endpoint welding. */
export type CadRegionExactScalar = Rational;
export const cadRegionExactScalarMath = {source, add, subtract, multiply, divide, number, sign} as const;
function number(value: Rational): number {
    if (value.n === 0n)
        return 0;
    const numerator = absolute(value.n), numeratorBits = numerator.toString(2).length, denominatorBits = value.d.toString(2).length;
    const numeratorShift = Math.max(0, numeratorBits - 55), denominatorShift = Math.max(0, denominatorBits - 55);
    const ratio = Number(numerator >> BigInt(numeratorShift)) / Number(value.d >> BigInt(denominatorShift));
    let exponent = numeratorShift - denominatorShift;
    let mantissa = ratio;
    while (mantissa >= 2) {
        mantissa /= 2;
        exponent++;
    }
    while (mantissa < 1) {
        mantissa *= 2;
        exponent--;
    }
    const scaled = exponent > 1023 ? mantissa * 2 ** 1023 * 2 ** (exponent - 1023) : exponent < -1074 ? mantissa * 2 ** (exponent + 1074) * Number.MIN_VALUE : mantissa * 2 ** exponent;
    return value.n < 0n ? -scaled : scaled;
}
function finite(value: number, label: string): number {
    if (!Number.isFinite(value))
        throw new CadRegionCurveError('numeric_range', label + ' cannot be represented');
    return value;
}
function canonical(values: readonly Rational[]): readonly bigint[] {
    let denominator = 1n;
    for (const value of values)
        denominator = denominator / gcd(denominator, value.d) * value.d;
    let integers = values.map(value => value.n * (denominator / value.d));
    const divisor = integers.reduce((value, next) => gcd(value, next), 0n);
    if (divisor === 0n)
        throw new CadRegionCurveError('invalid_geometry', 'A region support is degenerate');
    const first = integers.find(value => value !== 0n)!;
    const signedDivisor = first < 0n ? -divisor : divisor;
    integers = integers.map(value => value / signedDivisor);
    return Object.freeze(integers);
}
function point(value: CadRegionPoint): CadRegionPoint {
    if (!Array.isArray(value) || value.length !== 2 || ![0, 1].every(index => Object.hasOwn(value, index) && typeof value[index] === 'number' && Number.isFinite(value[index])))
        throw new CadRegionCurveError('invalid_geometry', 'A region point requires two finite coordinates');
    return Object.freeze([value[0], value[1]]);
}
function support(start: CadRegionPoint, end: CadRegionPoint, bulge: number): CadRegionExactSupport {
    const ax = source(start[0]), ay = source(start[1]), bx = source(end[0]), by = source(end[1]);
    const dx = subtract(bx, ax), dy = subtract(by, ay);
    if (bulge === 0)
        return Object.freeze({ kind: 'line', coefficients: canonical([negate(dy), dx, subtract(multiply(ax, by), multiply(bx, ay))]) as readonly [
                bigint,
                bigint,
                bigint
            ] });
    const b = source(bulge), difference = subtract(one, square(b)), q = multiply(four, b);
    const cx = subtract(multiply(multiply(two, b), add(ax, bx)), multiply(dy, difference));
    const cy = add(multiply(multiply(two, b), add(ay, by)), multiply(dx, difference));
    const x = negate(multiply(two, cx)), y = negate(multiply(two, cy));
    const constant = negate(add(add(multiply(q, add(square(ax), square(ay))), multiply(x, ax)), multiply(y, ay)));
    return Object.freeze({ kind: 'circle', coefficients: canonical([q, x, y, constant]) as readonly [
            bigint,
            bigint,
            bigint,
            bigint
        ] });
}
function derivedArc(start: CadRegionPoint, end: CadRegionPoint, bulge: number): CadRegionEdge['arc'] {
    const dx = end[0] - start[0], dy = end[1] - start[1], factor = (1 / bulge - bulge) / 4;
    const cx = start[0] + dx / 2 - dy * factor, cy = start[1] + dy / 2 + dx * factor;
    const radius = Math.hypot(dx / 2, dy / 2) * Math.hypot(1, 2 * factor);
    if (![cx, cy, radius].every(Number.isFinite) || radius <= 0)
        return undefined;
    return Object.freeze({ center: Object.freeze([cx, cy]) as CadRegionPoint, radius, startAngle: Math.atan2(start[1] - cy, start[0] - cx), sweepAngle: 4 * Math.atan(bulge) });
}
/** Edges preserve authored local endpoints. A repeated straight vertex is a
 * zero-length edge and contributes nothing. A curved zero chord is ambiguous. */
export function cadRegionLoopEdges(loop: CadRegionLoop): readonly CadRegionEdge[] {
    if (!loop || !Array.isArray(loop.points) || !Array.isArray(loop.bulges) || loop.points.length < 2 || loop.bulges.length !== loop.points.length)
        throw new CadRegionCurveError('invalid_geometry', 'A closed region loop requires matching point and bulge counts');
    const points = Array.from(loop.points, point), result: CadRegionEdge[] = [];
    for (let index = 0; index < points.length; index++) {
        const start = points[index]!, end = points[(index + 1) % points.length]!, bulge = loop.bulges[index]!;
        if (typeof bulge !== 'number' || !Number.isFinite(bulge))
            throw new CadRegionCurveError('invalid_geometry', 'A region bulge must be finite');
        if (start[0] === end[0] && start[1] === end[1]) {
            if (bulge !== 0)
                throw new CadRegionCurveError('invalid_geometry', 'A nonzero region bulge requires a nonzero chord');
            continue;
        }
        const arc = bulge !== 0 ? derivedArc(start, end, bulge) : undefined;
        result.push(Object.freeze({ sourceIndex: index, start, end, bulge, support: support(start, end, bulge), ...(arc ? { arc } : {}) }));
    }
    return Object.freeze(result);
}
class Sum {
    private total = 0;
    private correction = 0;
    add(value: number) {
        const next = this.total + value;
        this.correction += Math.abs(this.total) >= Math.abs(value) ? this.total - next + value : value - next + this.total;
        this.total = next;
    }
    value() {
        return this.total + this.correction;
    }
}
export function cadRegionLoopArea(loop: CadRegionLoop): {
    signedArea: number;
    area: number;
    method: string;
    errorEstimate?: number;
} {
    const edges = cadRegionLoopEdges(loop), origin = edges[0]?.start;
    if (!origin)
        throw new CadRegionCurveError('invalid_geometry', 'A region loop has no usable edges');
    let chords: Rational = { n: 0n, d: 1n };
    let correctionMagnitude: Rational = { n: 0n, d: 1n };
    const curved = new Sum();
    let hasNonzeroCurvature = false;
    for (const edge of edges) {
        const ax = subtract(source(edge.start[0]), source(origin[0])), ay = subtract(source(edge.start[1]), source(origin[1]));
        const bx = subtract(source(edge.end[0]), source(origin[0])), by = subtract(source(edge.end[1]), source(origin[1]));
        chords = add(chords, divide(subtract(multiply(ax, by), multiply(bx, ay)), two));
        if (edge.bulge === 0)
            continue;
        hasNonzeroCurvature = true;
        const dx = subtract(source(edge.end[0]), source(edge.start[0])), dy = subtract(source(edge.end[1]), source(edge.start[1]));
        const chordSquared = add(square(dx), square(dy)), b = edge.bulge;
        let correction: number;
        if (Math.abs(b) < 1e-3) {
            const b2 = b * b;
            correction = number(multiply(multiply(chordSquared, source(b)), source(1 / 3 + b2 / 15 - b2 * b2 / 105 + b2 * b2 * b2 / 315)));
        }
        else {
            const theta = 4 * Math.atan(b), ab = source(Math.abs(b)), ratio = divide(add(ab, divide(one, ab)), four);
            let difference: Rational;
            if (Math.abs(theta) <= 1) {
                const q = theta * theta;
                const series = 1 / 6 + q * (-1 / 120 + q * (1 / 5040 + q * (-1 / 362880 + q * (1 / 39916800 + q * (-1 / 6227020800 + q * (1 / 1307674368000 + q * (-1 / 355687428096000 + q / 121645100408832000)))))));
                difference = multiply(multiply(square(source(theta)), source(theta)), source(series / 2));
            }
            else
                difference = source((theta - Math.sin(theta)) / 2);
            correction = number(multiply(multiply(chordSquared, square(ratio)), difference));
        }
        finite(correction, 'Circular segment area');
        curved.add(correction);
        correctionMagnitude = add(correctionMagnitude, magnitude(source(correction)));
    }
    const curveArea = finite(curved.value(), 'Compensated circular area'), signedArea = finite(number(add(chords, source(curveArea))), 'Loop area');
    if (signedArea === 0 && (chords.n !== 0n || hasNonzeroCurvature))
        throw new CadRegionCurveError('numeric_range', 'Loop area is zero or underflowed after curved accumulation');
    const errorEstimate = number(multiply(add(magnitude(chords), correctionMagnitude), source(Number.EPSILON * 64)));
    return { signedArea, area: Math.abs(signedArea), method: 'analytic-local-green-compensated-v1', errorEstimate };
}
function coordinate(frame: CadRegionFrame, start: CadRegionPoint, axis: 0 | 1): Rational {
    return add(source(frame.anchor[axis]), add(multiply(subtract(source(start[0]), source(frame.origin[0])), source(frame.xAxis[axis])), multiply(subtract(source(start[1]), source(frame.origin[1])), source(frame.yAxis[axis]))));
}
export function cadRegionWorldPoint(frame: CadRegionFrame, local: CadRegionPoint): CadRegionPoint {
    point(local);
    return Object.freeze([finite(number(coordinate(frame, local, 0)), 'World point'), finite(number(coordinate(frame, local, 1)), 'World point')]);
}
export function cadRegionLocalPoint(frame: CadRegionFrame, world: CadRegionPoint): CadRegionPoint {
    point(world);
    const x = frame.xAxis.map(source), y = frame.yAxis.map(source), determinant = subtract(multiply(x[0]!, y[1]!), multiply(x[1]!, y[0]!));
    if (determinant.n === 0n)
        throw new CadRegionCurveError('invalid_geometry', 'A region frame must be nonsingular');
    const dx = subtract(source(world[0]), source(frame.anchor[0])), dy = subtract(source(world[1]), source(frame.anchor[1]));
    const localX = add(source(frame.origin[0]), divide(subtract(multiply(dx, y[1]!), multiply(dy, y[0]!)), determinant));
    const localY = add(source(frame.origin[1]), divide(subtract(multiply(x[0]!, dy), multiply(x[1]!, dx)), determinant));
    return Object.freeze([finite(number(localX), 'Local point'), finite(number(localY), 'Local point')]);
}
function projection(edge: CadRegionEdge, frame: CadRegionFrame, axis: 0 | 1): {
    u: Rational;
    v: Rational;
} {
    const dx = subtract(source(edge.end[0]), source(edge.start[0])), dy = subtract(source(edge.end[1]), source(edge.start[1]));
    const x = source(frame.xAxis[axis]), y = source(frame.yAxis[axis]);
    return { u: add(multiply(dx, x), multiply(dy, y)), v: subtract(multiply(dx, y), multiply(dy, x)) };
}
function coefficients(bulge: number, t: number): {
    along: Rational;
    normal: Rational;
} {
    const parameter = source(t), b = source(bulge), b2 = square(b), remaining = subtract(one, parameter);
    const denominator = add(one, multiply(b2, square(subtract(one, multiply(two, parameter)))));
    return {
        along: divide(add(parameter, multiply(b2, subtract(multiply(two, square(parameter)), parameter))), denominator),
        normal: divide(negate(multiply(multiply(multiply(two, b), parameter), remaining)), denominator),
    };
}
/** Display evaluator only. It preserves authored endpoints and uses anchored
 * chord-relative evaluation, including shallow arcs with unrepresentable centres.
 * Sampling this function never supplies area, length, bounds or topology. */
export function cadRegionWorldPointAtEdge(edge: CadRegionEdge, frame: CadRegionFrame, t: number): CadRegionPoint {
    if (!Number.isFinite(t) || t < 0 || t > 1)
        throw new CadRegionCurveError('invalid_geometry', 'An edge parameter must be between zero and one');
    if (t === 0 || t === 1) {
        const endpoint = t === 0 ? edge.start : edge.end;
        return Object.freeze([finite(number(coordinate(frame, endpoint, 0)), 'World point'), finite(number(coordinate(frame, endpoint, 1)), 'World point')]);
    }
    const local = edge.bulge === 0 ? { along: source(t), normal: { n: 0n, d: 1n } } : coefficients(edge.bulge, t);
    const result: [
        number,
        number
    ] = [0, 0];
    for (const axis of [0, 1] as const) {
        const { u, v } = projection(edge, frame, axis);
        result[axis] = finite(number(add(coordinate(frame, edge.start, axis), add(multiply(u, local.along), multiply(v, local.normal)))), 'World curve point');
    }
    return Object.freeze(result);
}
function extremumOnArc(edge: CadRegionEdge, row: CadRegionPoint, direction: 1 | -1): boolean {
    const dx = subtract(source(edge.end[0]), source(edge.start[0])), dy = subtract(source(edge.end[1]), source(edge.start[1]));
    const x = source(row[0]), y = source(row[1]), b = source(edge.bulge);
    const numerator = multiply(source(direction), subtract(multiply(dx, y), multiply(dy, x)));
    const denominatorSquared = multiply(add(square(dx), square(dy)), add(square(x), square(y)));
    if (denominatorSquared.n === 0n)
        return false;
    const bSign = source(Math.sign(edge.bulge));
    const constant = divide(multiply(bSign, subtract(one, square(b))), add(one, square(b)));
    let side: number;
    if (numerator.n === 0n)
        side = sign(constant);
    else if (constant.n === 0n || sign(numerator) === sign(constant))
        side = sign(numerator);
    else {
        const comparison = sign(subtract(square(numerator), multiply(square(constant), denominatorSquared)));
        side = comparison === 0 ? 0 : comparison > 0 ? sign(numerator) : sign(constant);
    }
    return side * Math.sign(edge.bulge) <= 0;
}
function quarterSum(v: number, h: number, u: number, direction: 1 | -1): Rational {
    const sum = add(source(h), source(Math.abs(v)));
    const magnitude = v === 0 || Math.sign(v) === direction ? divide(sum, four) : divide(square(source(u)), multiply(four, sum));
    return direction === 1 ? magnitude : negate(magnitude);
}
function magnitude(value: Rational): Rational {
    return { n: absolute(value.n), d: value.d };
}
function largest(values: readonly Rational[]): Rational {
    return values.map(magnitude).reduce((left, right) => sign(subtract(left, right)) >= 0 ? left : right, { n: 0n, d: 1n });
}
function edgeBounds(edge: CadRegionEdge, frame: CadRegionFrame): CadRegionBounds {
    const start = cadRegionWorldPointAtEdge(edge, frame, 0), end = cadRegionWorldPointAtEdge(edge, frame, 1);
    const min: [
        number,
        number
    ] = [Math.min(start[0], end[0]), Math.min(start[1], end[1])], max: [
        number,
        number
    ] = [Math.max(start[0], end[0]), Math.max(start[1], end[1])];
    if (edge.bulge !== 0)
        for (const axis of [0, 1] as const) {
            const row: CadRegionPoint = [frame.xAxis[axis], frame.yAxis[axis]], projected = projection(edge, frame, axis);
            const scale = largest([projected.u, projected.v]);
            if (scale.n === 0n)
                continue;
            const u = number(divide(projected.u, scale)), v = number(divide(projected.v, scale)), h = Math.hypot(u, v), b = Math.abs(edge.bulge);
            for (const direction of [-1, 1] as const) {
                if (!extremumOnArc(edge, row, direction))
                    continue;
                const signedV = Math.sign(edge.bulge) * v;
                const a = quarterSum(signedV, h, u, direction), c = quarterSum(-signedV, h, u, direction);
                const delta = add(divide(projected.u, two), multiply(scale, add(divide(a, source(b)), multiply(c, source(b)))));
                const value = finite(number(add(coordinate(frame, edge.start, axis), delta)), 'Curve extremum');
                min[axis] = Math.min(min[axis], value);
                max[axis] = Math.max(max[axis], value);
            }
        }
    return { min: Object.freeze(min), max: Object.freeze(max) };
}
export function cadRegionWorldBounds(geometry: CadRegionGeometry): CadRegionBounds {
    const min: [
        number,
        number
    ] = [Infinity, Infinity], max: [
        number,
        number
    ] = [-Infinity, -Infinity];
    for (const loop of geometry.loops)
        for (const edge of cadRegionLoopEdges(loop)) {
            const bounds = edgeBounds(edge, geometry.frame);
            for (const axis of [0, 1] as const) {
                min[axis] = Math.min(min[axis], bounds.min[axis]);
                max[axis] = Math.max(max[axis], bounds.max[axis]);
            }
        }
    if ([...min, ...max].some(value => !Number.isFinite(value)))
        throw new CadRegionCurveError('invalid_geometry', 'A region requires finite nonempty bounds');
    return { min: Object.freeze(min), max: Object.freeze(max) };
}
export function cadRegionLocalBounds(loops: readonly CadRegionLoop[]): CadRegionBounds {
    return cadRegionWorldBounds({ loops, hatchStyle: 0, frame: { origin: [0, 0], anchor: [0, 0], xAxis: [1, 0], yAxis: [0, 1] } });
}
export type CadRegionLengthOptions = {
    maxEvaluations?: number;
    maxDepth?: number;
    relativeTolerance?: number;
};
function similarity(frame: CadRegionFrame): boolean {
    const x = frame.xAxis.map(source), y = frame.yAxis.map(source);
    return add(multiply(x[0]!, y[0]!), multiply(x[1]!, y[1]!)).n === 0n
        && subtract(add(square(x[0]!), square(x[1]!)), add(square(y[0]!), square(y[1]!))).n === 0n;
}
function angularInterval(bulge: number, from: number, to: number): Rational {
    const b = source(bulge), b2 = square(b);
    const pair = (t: number) => ({ x: add(one, multiply(b2, subtract(one, multiply(two, source(t))))), y: multiply(multiply(two, b), source(t)) });
    const a = pair(from), z = pair(to), cross = subtract(multiply(a.x, z.y), multiply(a.y, z.x)), dot = add(multiply(a.x, z.x), multiply(a.y, z.y));
    if (cross.n === 0n)
        throw new CadRegionCurveError('numeric_range', 'A positive curve interval lost its angle');
    if (dot.n > 0n) {
        const ratio = divide(cross, dot), value = number(ratio);
        if (Math.abs(value) < 1e-4) {
            const q = value * value;
            return multiply(multiply(two, ratio), source(1 - q / 3 + q * q / 5 - q * q * q / 7));
        }
    }
    const scale = largest([cross, dot]);
    return source(2 * Math.atan2(number(divide(cross, scale)), number(divide(dot, scale))));
}
function radialAt(bulge: number, t: number): {
    e: number;
    n: number;
} {
    const { along, normal } = coefficients(bulge, t), b = source(bulge), ab = source(Math.abs(bulge)), b2 = square(b), denominator = add(one, b2);
    return {
        e: number(divide(multiply(multiply(four, ab), subtract(along, divide(one, two))), denominator)),
        n: number(divide(subtract(multiply(multiply(four, ab), normal), multiply(source(Math.sign(bulge)), subtract(one, b2))), denominator)),
    };
}
function integrateNormalizedSpeed(speedValue: (t: number) => number, options: CadRegionLengthOptions): {value:number|null;errorEstimate?:number;reason?:string;evaluations:number} {
    let evaluations = 0;
    const maximum = options.maxEvaluations ?? 65536, depthLimit = options.maxDepth ?? 24, tolerance = options.relativeTolerance ?? 1e-11;
    if (!Number.isSafeInteger(maximum) || maximum < 0 || !Number.isSafeInteger(depthLimit) || depthLimit < 0 || depthLimit > 48 || !Number.isFinite(tolerance) || tolerance <= 0)
        return { value: null, reason: 'invalid_budget', evaluations };
    const speed = (t: number) => {
        if (evaluations >= maximum)
            throw Error('integration_budget');
        evaluations++;
        const value = speedValue(t);
        if (!Number.isFinite(value) || value < 0)
            throw Error('numeric_range');
        return value;
    };
    const estimated = new Sum();
    function integrate(left: number, right: number, fl: number, fm: number, fr: number, coarse: number, tol: number, depth: number): number {
        const middle = (left + right) / 2, ql = speed((left + middle) / 2), qr = speed((middle + right) / 2);
        const l = (middle - left) * (fl + 4 * ql + fm) / 6, r = (right - middle) * (fm + 4 * qr + fr) / 6, delta = l + r - coarse;
        if (Math.abs(delta) <= 15 * tol) {
            estimated.add(Math.abs(delta) / 15);
            return l + r + delta / 15;
        }
        if (depth === 0)
            throw Error('integration_not_converged');
        return integrate(left, middle, fl, ql, fm, l, tol / 2, depth - 1) + integrate(middle, right, fm, qr, fr, r, tol / 2, depth - 1);
    }
    const sum = new Sum();
    try {
        for (let index = 0; index < 16; index++) {
            const left = index / 16, right = (index + 1) / 16, fl = speed(left), fm = speed((left + right) / 2), fr = speed(right), coarse = (right - left) * (fl + 4 * fm + fr) / 6;
            sum.add(integrate(left, right, fl, fm, fr, coarse, tolerance / 16, depthLimit));
        }
    }
    catch (error) {
        return { value: null, reason: error instanceof Error ? error.message : 'integration_failed', evaluations };
    }
    return {value:sum.value(),errorEstimate:estimated.value(),evaluations};
}

/** Adaptive Simpson uses a numerical estimator and explicit work/depth limits.
 * Its estimate is not a rigorous enclosure or a measurement-accuracy claim. */
export function cadRegionFragmentWorldLength(edge: CadRegionEdge, frame: CadRegionFrame, from: number, to: number, options: CadRegionLengthOptions = {}): CadRegionLength {
    let evaluations = 0;
    try {
        if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to > 1 || from > to)
            return { value: null, method: 'unavailable-affine-edge-length-v1', reason: 'invalid_parameter_range' };
        if (from === to)
            return { value: 0, method: 'zero-parameter-interval-v1', evaluations };
        const dx = projection(edge, frame, 0), dy = projection(edge, frame, 1);
        const scale = largest(edge.bulge === 0 ? [dx.u, dy.u] : [dx.u, dy.u, dx.v, dy.v]);
        if (scale.n === 0n)
            throw new CadRegionCurveError('numeric_range', 'World edge has no representable axes');
        const ux = number(divide(dx.u, scale)), uy = number(divide(dy.u, scale)), chord = Math.hypot(ux, uy);
        if (edge.bulge === 0) {
            const value = finite(number(multiply(multiply(scale, source(chord)), subtract(source(to), source(from)))), 'World line length');
            if (value === 0)
                throw new CadRegionCurveError('numeric_range', 'World line length underflowed');
            return { value, method: 'analytic-affine-line-v1', evaluations };
        }
        const angle = angularInterval(edge.bulge, from, to), sweep = number(angle), ab = source(Math.abs(edge.bulge));
        const totalScale = multiply(multiply(scale, divide(add(one, square(ab)), multiply(four, ab))), magnitude(angle));
        if (similarity(frame)) {
            const value = finite(number(multiply(totalScale, source(chord))), 'World circular length');
            if (value <= 0)
                throw new CadRegionCurveError('numeric_range', 'World circular length underflowed');
            return { value, method: 'analytic-similarity-circle-v1', evaluations };
        }
        const vx = number(divide(dx.v, scale)), vy = number(divide(dy.v, scale)), radial = radialAt(edge.bulge, from);
        const radialE = radial.e, radialN = radial.n;
        const integral = integrateNormalizedSpeed(t => {
            const angle = sweep * t, cos = Math.cos(angle), sin = Math.sin(angle), e = -(radialE * sin + radialN * cos), n = radialE * cos - radialN * sin;
            return Math.hypot(ux * e + vx * n, uy * e + vy * n);
        }, options);
        evaluations = integral.evaluations;
        if (integral.value === null)
            return {value:null,method:'adaptive-simpson-affine-ellipse-v1',reason:integral.reason,evaluations};
        const value = finite(number(multiply(source(integral.value), totalScale)), 'World ellipse length');
        if (value <= 0)
            throw new CadRegionCurveError('numeric_range', 'World ellipse length underflowed');
        const errorEstimate = finite(number(multiply(source(integral.errorEstimate!), totalScale)) + value * Number.EPSILON * 64, 'Ellipse error estimate');
        return { value, method: 'adaptive-simpson-affine-ellipse-v1', errorEstimate, evaluations };
    }
    catch (error) {
        return { value: null, method: 'unavailable-affine-edge-length-v1', reason: error instanceof CadRegionCurveError ? error.reason : 'numeric_range', evaluations };
    }
}
export function cadRegionEdgeWorldLength(edge: CadRegionEdge, frame: CadRegionFrame, options: CadRegionLengthOptions = {}): CadRegionLength {
    return cadRegionFragmentWorldLength(edge, frame, 0, 1, options);
}

/** Preserve center/frame anchoring until the final world-coordinate rounding.
 * The trigonometric values carry ordinary binary64 evaluation precision. */
export function cadRegionCircleWorldPoint(frame: CadRegionFrame, center: CadRegionPoint, radius: number, angle: number, deltaAngle = 0): CadRegionPoint {
    if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(angle) || !Number.isFinite(deltaAngle))
        throw new CadRegionCurveError('invalid_geometry', 'Circular point parameters must be finite with a positive radius');
    point(center);
    const r = source(radius), c = source(Math.cos(angle)), s = source(Math.sin(angle));
    const dc = source(Math.cos(deltaAngle)), ds = source(Math.sin(deltaAngle));
    const u = multiply(r, subtract(multiply(c, dc), multiply(s, ds)));
    const v = multiply(r, add(multiply(s, dc), multiply(c, ds)));
    const component = (axis: 0 | 1) => finite(number(add(coordinate(frame, center, axis), add(multiply(source(frame.xAxis[axis]), u), multiply(source(frame.yAxis[axis]), v)))), 'World circular point');
    return Object.freeze([component(0), component(1)]);
}

/** Original circle parameters under an arbitrary affine frame. Numerical
 * ellipse length uses the same bounded estimator as region circular edges. */
export function cadRegionCircleWorldLength(frame: CadRegionFrame, radius: number, startAngle: number, sweepAngle: number, options: CadRegionLengthOptions = {}): CadRegionLength {
    let evaluations = 0;
    try {
        if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(startAngle) || !Number.isFinite(sweepAngle) || sweepAngle === 0 || Math.abs(sweepAngle) > Math.PI * 2)
            return {value:null,method:'unavailable-affine-circle-length-v1',reason:'invalid_geometry',evaluations};
        const x = frame.xAxis.map(source), y = frame.yAxis.map(source);
        const scale = largest([...x, ...y]);
        if (scale.n === 0n)
            throw new CadRegionCurveError('numeric_range', 'World circle has no representable axes');
        const ux = number(divide(x[0]!, scale)), uy = number(divide(x[1]!, scale));
        const vx = number(divide(y[0]!, scale)), vy = number(divide(y[1]!, scale));
        const totalScale = multiply(multiply(scale, source(radius)), source(Math.abs(sweepAngle)));
        if (similarity(frame)) {
            const value = finite(number(multiply(totalScale, source(Math.hypot(ux, uy)))), 'World circular length');
            if (value <= 0)
                throw new CadRegionCurveError('numeric_range', 'World circular length underflowed');
            return {value,method:'analytic-similarity-circle-v1',evaluations};
        }
        const startCos = Math.cos(startAngle), startSin = Math.sin(startAngle);
        const integral = integrateNormalizedSpeed(t => {
            const phase = sweepAngle * t, c = Math.cos(phase), s = Math.sin(phase);
            const sin = startSin * c + startCos * s, cos = startCos * c - startSin * s;
            return Math.hypot(-ux * sin + vx * cos, -uy * sin + vy * cos);
        }, options);
        evaluations = integral.evaluations;
        if (integral.value === null)
            return {value:null,method:'adaptive-simpson-affine-ellipse-v1',reason:integral.reason,evaluations};
        const value = finite(number(multiply(totalScale, source(integral.value))), 'World ellipse length');
        if (value <= 0)
            throw new CadRegionCurveError('numeric_range', 'World ellipse length underflowed');
        const errorEstimate = finite(number(multiply(totalScale, source(integral.errorEstimate!))) + value * Number.EPSILON * 64, 'Ellipse error estimate');
        return {value,method:'adaptive-simpson-affine-ellipse-v1',errorEstimate,evaluations};
    } catch (error) {
        return {value:null,method:'unavailable-affine-circle-length-v1',reason:error instanceof CadRegionCurveError ? error.reason : 'numeric_range',evaluations};
    }
}

/** Dyadic determinant and squared radius are combined before conversion.
 * π contributes the usual binary64 mathematical-constant precision. */
export function cadRegionCircleWorldArea(frame: CadRegionFrame, radius: number): {value:number|null;method:string;reason?:string} {
    const method = 'analytic-affine-circle-area-v1';
    try {
        if (!Number.isFinite(radius) || radius <= 0)
            return {value:null,method,reason:'invalid_geometry'};
        const determinant = subtract(multiply(source(frame.xAxis[0]), source(frame.yAxis[1])), multiply(source(frame.xAxis[1]), source(frame.yAxis[0])));
        if (determinant.n === 0n)
            return {value:null,method,reason:'invalid_geometry'};
        const value = number(multiply(multiply(magnitude(determinant), square(source(radius))), source(Math.PI)));
        if (!Number.isFinite(value) || value <= 0)
            return {value:null,method,reason:'numeric_range'};
        return {value,method};
    } catch (error) {
        return {value:null,method,reason:error instanceof CadRegionCurveError ? error.reason : 'numeric_range'};
    }
}

/** Exact implicit world conic. The normalized rational key also matches the
 * existing canonical two-semicircle region support for the same geometry. */
export function cadRegionCircleWorldSupport(frame: CadRegionFrame, center: CadRegionPoint, radius: number): string {
    point(center);
    if (!Number.isFinite(radius) || radius <= 0)
        throw new CadRegionCurveError('invalid_geometry', 'A circular support requires a positive finite radius');
    const ax = source(frame.xAxis[0]), ay = source(frame.xAxis[1]);
    const bx = source(frame.yAxis[0]), by = source(frame.yAxis[1]);
    const determinant = subtract(multiply(ax, by), multiply(ay, bx));
    if (determinant.n === 0n)
        throw new CadRegionCurveError('invalid_geometry', 'A circular support frame must be invertible');
    const r2 = square(source(radius));
    const qxx = multiply(r2, add(square(ax), square(bx)));
    const qxy = multiply(r2, add(multiply(ax, ay), multiply(bx, by)));
    const qyy = multiply(r2, add(square(ay), square(by)));
    const cx = coordinate(frame, center, 0), cy = coordinate(frame, center, 1);
    const a = qyy, b = negate(multiply(two, qxy)), c = qxx;
    const d = add(negate(multiply(multiply(two, qyy), cx)), multiply(multiply(two, qxy), cy));
    const e = subtract(multiply(multiply(two, qxy), cx), multiply(multiply(two, qxx), cy));
    const f = subtract(add(add(multiply(qyy, square(cx)), multiply(b, multiply(cx, cy))), multiply(qxx, square(cy))), subtract(multiply(qxx, qyy), square(qxy)));
    const integers = canonical([a, b, c, d, e, f]);
    return integers.map(value => {
        const normalized = rational(value, integers[0]!);
        return `${normalized.n}/${normalized.d}`;
    }).join('|');
}

type CircleFrameGeometry = {frame:CadRegionFrame;center:CadRegionPoint;radius:number;startAngle:number;sweepAngle:number};
export type CadRegionCircleStartInterval = {cosValue:number;cosError:number;sinValue:number;sinError:number};
export type CadRegionCircleFrameCertificate = {
    acceptable:boolean; targetIdentity:boolean; unchanged:boolean;
    maximumPositionError:number; maximumAllowedError:number;
    method:'exact-affine-stored-interval-v1';
};
function composedFrame(frame:CadRegionFrame, transform:CadRegionFrame) {
    const column=(axis:CadRegionPoint)=>[0,1].map(index=>add(multiply(source(transform.xAxis[index]!),source(axis[0])),multiply(source(transform.yAxis[index]!),source(axis[1]))));
    const at=(local:CadRegionPoint,axis:0|1)=>add(source(transform.anchor[axis]),add(
        multiply(source(transform.xAxis[axis]),subtract(coordinate(frame,local,0),source(transform.origin[0]))),
        multiply(source(transform.yAxis[axis]),subtract(coordinate(frame,local,1),source(transform.origin[1])))));
    return {x:column(frame.xAxis),y:column(frame.yAxis),at};
}
/** Compose received dyadic affine maps before rounding their stored fields. */
export function cadRegionTransformFrameAtOrigin(frame:CadRegionFrame, transform:CadRegionFrame, origin:CadRegionPoint):CadRegionFrame {
    point(origin);
    const composed=composedFrame(frame,transform);
    return Object.freeze({origin:Object.freeze([...origin]) as CadRegionPoint,
        anchor:Object.freeze([finite(number(composed.at(origin,0)),'Transformed frame anchor'),finite(number(composed.at(origin,1)),'Transformed frame anchor')]) as CadRegionPoint,
        xAxis:Object.freeze(composed.x.map(value=>finite(number(value),'Transformed frame axis'))) as unknown as CadRegionPoint,
        yAxis:Object.freeze(composed.y.map(value=>finite(number(value),'Transformed frame axis'))) as unknown as CadRegionPoint});
}
/** Positive-weight control curves inherit their maximum affine control-point
 * discrepancy by partition of unity. Exact dyadic differences retain thin
 * control hulls which rounded world-coordinate comparisons can conceal. */
export function cadRegionControlFrameTransformCertificate(
    frame:CadRegionFrame,controls:readonly CadRegionPoint[],transform:CadRegionFrame,
    candidate:CadRegionFrame,relativeLimit:number,
):{acceptable:boolean;maximumPositionError:number;maximumAllowedError:number;feature:number;method:string} {
    if(!controls.length||!Number.isFinite(relativeLimit)||relativeLimit<=0)
        throw new CadRegionCurveError('invalid_geometry','Invalid control-frame certificate parameters');
    point(candidate.origin);point(candidate.anchor);point(candidate.xAxis);point(candidate.yAxis);
    const target=composedFrame(frame,transform),first=controls[0]!;
    point(first);
    const vectors:ReadonlyArray<readonly [Rational,Rational]>=controls.map(control=>{
        point(control);
        const du=subtract(source(control[0]),source(first[0])),dv=subtract(source(control[1]),source(first[1]));
        return [add(multiply(target.x[0]!,du),multiply(target.y[0]!,dv)),
            add(multiply(target.x[1]!,du),multiply(target.y[1]!,dv))] as const;
    });
    let major:readonly [Rational,Rational]=[{n:0n,d:1n},{n:0n,d:1n}],majorNorm={n:0n,d:1n};
    for(const vector of vectors){
        const norm=add(magnitude(vector[0]),magnitude(vector[1]));
        if(subtract(norm,majorNorm).n>0n){major=vector;majorNorm=norm;}
    }
    let cross={n:0n,d:1n},error={n:0n,d:1n},worldMagnitude={n:0n,d:1n};
    for(let index=0;index<controls.length;index++){
        const vector=vectors[index]!,control=controls[index]!;
        const height=magnitude(subtract(multiply(major[0],vector[1]),multiply(major[1],vector[0])));
        if(subtract(height,cross).n>0n)cross=height;
        let positionError={n:0n,d:1n};
        for(const axis of [0,1] as const){
            const wanted=target.at(control,axis),actual=coordinate(candidate,control,axis);
            positionError=add(positionError,magnitude(subtract(actual,wanted)));
            const size=magnitude(wanted);
            if(subtract(size,worldMagnitude).n>0n)worldMagnitude=size;
        }
        if(subtract(positionError,error).n>0n)error=positionError;
    }
    const feature=cross.n!==0n?divide(cross,majorNorm):majorNorm.n!==0n?majorNorm:worldMagnitude;
    const worldScale=upperNumber(worldMagnitude);
    if(!Number.isFinite(worldScale))throw new CadRegionCurveError('numeric_range','Transformed control hull exceeds the numeric range');
    const relativeAllowed=multiply(feature,source(relativeLimit));
    const roundingAllowed=multiply(source(coordinateSpacing(worldScale)),source(64));
    const allowed=subtract(relativeAllowed,roundingAllowed).n<0n?relativeAllowed:roundingAllowed;
    const maximumPositionError=upperNumber(error),maximumAllowedError=lowerNumber(allowed);
    return {acceptable:subtract(error,allowed).n<=0n&&maximumPositionError<=maximumAllowedError,
        maximumPositionError,maximumAllowedError,feature:lowerNumber(feature),method:'exact-affine-control-hull-v1'};
}
function upperNumber(value:Rational):number {
    if(value.n===0n)return 0;
    let rounded=number(value);
    if(!Number.isFinite(rounded))return Infinity;
    if(rounded===0)rounded=Number.MIN_VALUE;
    while(subtract(source(rounded),value).n<0n){
        bits.setFloat64(0,rounded,false);
        bits.setBigUint64(0,bits.getBigUint64(0,false)+1n,false);
        rounded=bits.getFloat64(0,false);
        if(!Number.isFinite(rounded))return Infinity;
    }
    return rounded;
}
function lowerNumber(value:Rational):number {
    let rounded=number(value);
    if(!Number.isFinite(rounded))rounded=Number.MAX_VALUE;
    while(subtract(source(rounded),value).n>0n){
        bits.setFloat64(0,rounded,false);
        bits.setBigUint64(0,bits.getBigUint64(0,false)-1n,false);
        rounded=bits.getFloat64(0,false);
    }
    return rounded;
}
function coordinateSpacing(value:number):number {
    bits.setFloat64(0,Math.abs(value),false);
    const exponent=(bits.getUint32(0,false)>>>20)&2047;
    return exponent===0?Number.MIN_VALUE:2**(exponent-1075);
}
/** The coefficient residual is bounded over the complete stored angular
 * interval. Start sin/cos enclosures plus their unit Lipschitz bounds retain
 * short intervals without replacing their geometry with samples. */
export function cadRegionCircleFrameTransformCertificate(
    geometry:CircleFrameGeometry,transform:CadRegionFrame,candidate:CadRegionFrame,
    start:CadRegionCircleStartInterval,relativeLimit:number,precisionOrigin:CadRegionPoint=candidate.origin,
):CadRegionCircleFrameCertificate {
    if(!Number.isFinite(relativeLimit)||relativeLimit<=0||!Number.isFinite(geometry.radius)||geometry.radius<=0
        ||!Number.isFinite(geometry.sweepAngle)||geometry.sweepAngle===0
        ||![start.cosValue,start.sinValue,start.cosError,start.sinError].every(Number.isFinite)||start.cosError<0||start.sinError<0)
        throw new CadRegionCurveError('invalid_geometry','Invalid circle frame certificate parameters');
    point(candidate.origin);point(candidate.anchor);point(candidate.xAxis);point(candidate.yAxis);
    const target=composedFrame(geometry.frame,transform);
    const determinant=subtract(multiply(target.x[0]!,target.y[1]!),multiply(target.x[1]!,target.y[0]!));
    if(determinant.n===0n)throw new CadRegionCurveError('invalid_geometry','A transformed circle frame must be invertible');
    const radius=source(geometry.radius),span=source(Math.min(Math.abs(geometry.sweepAngle),2));
    const boundsAt=(origin:CadRegionPoint)=>[start.cosValue,start.sinValue].map((value,index)=>add(add(
        magnitude(add(subtract(source(geometry.center[index]!),source(origin[index]!)),multiply(radius,source(value)))),
        multiply(radius,source(index===0?start.cosError:start.sinError))),multiply(radius,span)));
    const localBounds=boundsAt(candidate.origin);
    let error={n:0n,d:1n},unchanged=true,targetIdentity=true;
    for(const axis of [0,1] as const){
        const dx=subtract(source(candidate.xAxis[axis]),target.x[axis]!);
        const dy=subtract(source(candidate.yAxis[axis]),target.y[axis]!);
        const constant=subtract(source(candidate.anchor[axis]),target.at(candidate.origin,axis));
        error=add(error,add(magnitude(constant),add(multiply(magnitude(dx),localBounds[0]!),multiply(magnitude(dy),localBounds[1]!))));
        unchanged&&=subtract(source(candidate.xAxis[axis]),source(geometry.frame.xAxis[axis])).n===0n
            &&subtract(source(candidate.yAxis[axis]),source(geometry.frame.yAxis[axis])).n===0n
            &&subtract(source(candidate.anchor[axis]),coordinate(geometry.frame,candidate.origin,axis)).n===0n;
        targetIdentity&&=subtract(target.x[axis]!,source(geometry.frame.xAxis[axis])).n===0n
            &&subtract(target.y[axis]!,source(geometry.frame.yAxis[axis])).n===0n
            &&subtract(target.at(geometry.frame.origin,axis),source(geometry.frame.anchor[axis])).n===0n;
    }
    const norm=[...target.x,...target.y].reduce((sum,value)=>add(sum,magnitude(value)),{n:0n,d:1n});
    const feature=multiply(divide(multiply(radius,magnitude(determinant)),norm),source(Math.min(Math.abs(geometry.sweepAngle),1)));
    point(precisionOrigin);
    const precisionBounds=boundsAt(precisionOrigin);
    let worldMagnitude={n:0n,d:1n};
    for(const axis of [0,1] as const){
        const upper=add(magnitude(target.at(precisionOrigin,axis)),add(multiply(magnitude(target.x[axis]!),precisionBounds[0]!),multiply(magnitude(target.y[axis]!),precisionBounds[1]!)));
        if(subtract(upper,worldMagnitude).n>0n)worldMagnitude=upper;
    }
    const worldScale=upperNumber(worldMagnitude);
    if(!Number.isFinite(worldScale))throw new CadRegionCurveError('numeric_range','Target curve world scale cannot be represented');
    const relativeAllowed=multiply(feature,source(relativeLimit));
    const roundingAllowed=multiply(source(coordinateSpacing(worldScale)),source(64));
    const allowed=subtract(relativeAllowed,roundingAllowed).n<0n?relativeAllowed:roundingAllowed;
    const maximumPositionError=upperNumber(error),maximumAllowedError=lowerNumber(allowed);
    return {acceptable:subtract(error,allowed).n<=0n&&maximumPositionError<=maximumAllowedError&&(!unchanged||targetIdentity),unchanged,targetIdentity,
        maximumPositionError,maximumAllowedError,method:'exact-affine-stored-interval-v1'};
}
