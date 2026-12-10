import {cadDrawingEllipseSnapEnvelope,cadDrawingEllipseSnapEnvelopeOutside,cadDrawingEllipseSnapAperture} from './cadDrawingEllipseSnapEnvelope';
import { cadDrawingEllipseBounds, cadDrawingEllipseClosed, cadDrawingEllipsePoint } from './cadDrawingEllipse';
import { cadDrawingEllipseAnchorTargets } from './cadDrawingEllipseSelection';
import { cadDrawingLimits, type CadDrawingEntity, type CadDrawingPoint as Point } from './cadDrawingDocument';
import type { CadDraftSnapPath } from '../drafting/cadDraftSnapTargets';
type Ellipse = Extract<CadDrawingEntity, {
    kind: 'ellipse';
}>;
type Kind = 'vertex' | 'midpoint' | 'center' | 'quadrant' | 'edge' | 'perpendicular' | 'tangent' | 'intersection';
type Operation = 'edge' | 'perpendicular' | 'tangent' | 'intersection';
type Reason = 'budget_exceeded' | 'numeric_range' | 'ambiguous';
export type CadDrawingEllipseSnapIssue = {
    entityId: string;
    operation: Operation;
    reason: Reason;
    message: string;
};
export type CadDrawingEllipseSnapInput = {
    ellipses: readonly Ellipse[];
    paths: readonly CadDraftSnapPath[];
    references?: CadDrawingEllipseSnapReferences;
    pointer: Point;
    tolerance: number;
    origin?: Point;
    axis?: 'x' | 'y' | null;
    kinds?: readonly string[];
    maxWork?: number;
};
export type CadDrawingEllipseSnapResult = {
    targets: {
        point: Point;
        kind: Kind;
        errorBound: number;
    }[];
    complete: boolean;
    issues: CadDrawingEllipseSnapIssue[];
    workUsed: number;
};
type Segment = {
    a: Point;
    b: Point;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
};
type SegmentNode = {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    left?: SegmentNode;
    right?: SegmentNode;
    segments?: readonly Segment[];
};
export type CadDrawingEllipseSnapReferences = {
    readonly root?: SegmentNode;
    readonly complete: boolean;
    readonly inspected: number;
    readonly segmentCount: number;
};
/** Prepared once for the current immutable Canvas paths, in Float64 world
 * coordinates. Preparation has its own document-sized admission budget;
 * every subsequent pointer query retains its separate global work budget. */
export function cadDrawingPrepareEllipseSnapReferences(paths: readonly CadDraftSnapPath[]): CadDrawingEllipseSnapReferences {
    const segments: Segment[] = [];
    let inspected = 0, complete = true;
    const maximum = cadDrawingLimits.vertices * 2 + cadDrawingLimits.entities;
    outer: for (const path of paths) {
        if (++inspected > maximum) {
            complete = false;
            break;
        }
        if (path.circle)
            continue;
        for (const boundary of [path, ...(path.openings ?? []).map(opening => ({ outline: opening.outline, closed: true }))]) {
            const outline = boundary.outline;
            for (let index = 0; index < outline.length - (boundary.closed ? 0 : 1); index++) {
                if (++inspected > maximum || segments.length >= cadDrawingLimits.vertices) {
                    complete = false;
                    break outer;
                }
                const a = outline[index]!, b = outline[(index + 1) % outline.length]!;
                if (a[0] === b[0] && a[1] === b[1])
                    continue;
                segments.push({ a: [...a], b: [...b], minX: Math.min(a[0], b[0]), minY: Math.min(a[1], b[1]), maxX: Math.max(a[0], b[0]), maxY: Math.max(a[1], b[1]) });
            }
        }
    }
    segments.sort((a, b) => (a.minX + a.maxX) - (b.minX + b.maxX));
    const node = (start: number, end: number): SegmentNode => {
        if (end - start <= 8) {
            const values = segments.slice(start, end);
            return { minX: Math.min(...values.map(value => value.minX)), minY: Math.min(...values.map(value => value.minY)), maxX: Math.max(...values.map(value => value.maxX)), maxY: Math.max(...values.map(value => value.maxY)), segments: values };
        }
        const middle = Math.floor((start + end) / 2), left = node(start, middle), right = node(middle, end);
        return { minX: Math.min(left.minX, right.minX), minY: Math.min(left.minY, right.minY), maxX: Math.max(left.maxX, right.maxX), maxY: Math.max(left.maxY, right.maxY), left, right };
    };
    return { root: segments.length ? node(0, segments.length) : undefined, complete, inspected: Math.min(inspected, maximum), segmentCount: segments.length };
}
type Dyadic = {
    n: bigint;
    e: number;
};
type Polynomial = bigint[];
type Root = {
    low: number;
    high: number;
};
const bits = new DataView(new ArrayBuffer(8));
const zero: Dyadic = { n: 0n, e: 0 };
const geometryCache = new WeakMap<Ellipse, {
    signature: string;
    bounds?: ReturnType<typeof cadDrawingEllipseBounds>;
    envelope: ReturnType<typeof cadDrawingEllipseSnapEnvelope>;
    charts?: Chart[];
}>();
class SnapFailure extends Error {
    constructor(readonly reason: Reason, message: string) {
        super(message);
    }
}
function dyadic(value: number): Dyadic {
    if (!Number.isFinite(value))
        throw new SnapFailure('numeric_range', 'Ellipse snap operands exceed numeric range');
    if (value === 0)
        return zero;
    bits.setFloat64(0, value, false);
    const raw = bits.getBigUint64(0, false), exponent = Number((raw >> 52n) & 2047n), fraction = raw & ((1n << 52n) - 1n);
    return { n: (raw >> 63n ? -1n : 1n) * (exponent === 0 ? fraction : (1n << 52n) | fraction), e: exponent === 0 ? -1074 : exponent - 1075 };
}
function add(a: Dyadic, b: Dyadic): Dyadic {
    if (a.n === 0n)
        return b;
    if (b.n === 0n)
        return a;
    const e = Math.min(a.e, b.e);
    return { n: (a.n << BigInt(a.e - e)) + (b.n << BigInt(b.e - e)), e };
}
const multiply = (a: Dyadic, b: Dyadic): Dyadic => ({ n: a.n * b.n, e: a.e + b.e });
const negate = (a: Dyadic): Dyadic => ({ n: -a.n, e: a.e });
const absolute = (n: bigint) => n < 0n ? -n : n;
function numeric(value: Dyadic): number {
    if (value.n === 0n)
        return 0;
    const magnitude = absolute(value.n), length = magnitude.toString(2).length, shift = Math.max(0, length - 53), kept = length - shift;
    const mantissa = Number(magnitude >> BigInt(shift)) / 2 ** (kept - 1), exponent = value.e + shift + kept - 1;
    const result = exponent === -1075 ? mantissa * 2 ** (exponent + 1) / 2 : mantissa * 2 ** exponent;
    return (value.n < 0n ? -1 : 1) * result;
}
function gcd(a: bigint, b: bigint) {
    a = absolute(a);
    b = absolute(b);
    while (b) {
        const next = a % b;
        a = b;
        b = next;
    }
    return a;
}
function primitive(values: Polynomial): Polynomial {
    const result = [...values];
    while (result.length > 1 && result.at(-1) === 0n)
        result.pop();
    let content = 0n;
    for (const value of result) {
        if (absolute(value).toString(2).length > 32768)
            throw new SnapFailure('numeric_range', 'Ellipse snap exact polynomial exceeds its arithmetic budget');
        content = gcd(content, value);
    }
    return content > 1n ? result.map(value => value / content) : result;
}
function integerPolynomial(values: Dyadic[]): Polynomial {
    const nonzero = values.filter(value => value.n !== 0n);
    if (!nonzero.length)
        return [0n];
    const exponent = Math.min(...nonzero.map(value => value.e));
    return primitive(values.map(value => value.n === 0n ? 0n : value.n << BigInt(value.e - exponent)));
}
function product(a: Dyadic[], b: Dyadic[]): Dyadic[] {
    const result = Array.from({ length: a.length + b.length - 1 }, () => zero);
    for (let i = 0; i < a.length; i++)
        for (let j = 0; j < b.length; j++)
            result[i + j] = add(result[i + j]!, multiply(a[i]!, b[j]!));
    return result;
}
function derivative(poly: Polynomial) {
    return primitive(poly.slice(1).map((value, index) => value * BigInt(index + 1)));
}
/** Positive pseudo-division preserves remainder signs for Sturm variations.
 * Coefficients are exact dyadics of the received chart operands. */
function remainder(a: Polynomial, b: Polynomial, spend: () => void): Polynomial {
    let result = [...a];
    const leading = b.at(-1)!;
    while (result.length >= b.length && result.some(value => value !== 0n)) {
        spend();
        const shift = result.length - b.length, factor = result.at(-1)! * (leading < 0n ? -1n : 1n), scale = absolute(leading);
        result = result.map(value => value * scale);
        for (let index = 0; index < b.length; index++)
            result[index + shift] -= factor * b[index]!;
        result = primitive(result);
    }
    return result;
}
function quotient(a: Polynomial, b: Polynomial, spend: () => void): Polynomial {
    let rest = [...a], result = Array.from({ length: Math.max(1, a.length - b.length + 1) }, () => 0n);
    const leading = b.at(-1)!;
    while (rest.length >= b.length && rest.some(value => value !== 0n)) {
        spend();
        const shift = rest.length - b.length, factor = rest.at(-1)!;
        result = result.map(value => value * leading);
        result[shift] += factor;
        rest = rest.map(value => value * leading);
        for (let index = 0; index < b.length; index++)
            rest[index + shift] -= factor * b[index]!;
        while (rest.length > 1 && rest.at(-1) === 0n)
            rest.pop();
    }
    if (rest.some(value => value !== 0n))
        throw new SnapFailure('numeric_range', 'Ellipse snap repeated-root factorization failed');
    return primitive(result);
}
function signAt(poly: Polynomial, value: number): number {
    const x = dyadic(value);
    let result: Dyadic = { n: poly.at(-1)!, e: 0 };
    for (let index = poly.length - 2; index >= 0; index--)
        result = add(multiply(result, x), { n: poly[index]!, e: 0 });
    return result.n === 0n ? 0 : result.n < 0n ? -1 : 1;
}
/** Square-free reduction retains true repeated roots. Exact Sturm counts
 * exclude near misses without using a world-distance zero tolerance. */
function rootsInUnitInterval(input: Polynomial, width: number, spend: () => void): Root[] {
    let poly = primitive(input);
    if (poly.length === 1) {
        if (poly[0] === 0n)
            throw new SnapFailure('ambiguous', 'Ellipse snap equation has a continuous family of solutions');
        return [];
    }
    let a = poly, b = derivative(poly);
    while (b.some(value => value !== 0n)) {
        const next = remainder(a, b, spend);
        a = b;
        b = next;
    }
    if (a.length > 1)
        poly = quotient(poly, a, spend);
    const result: Root[] = [];
    if (signAt(poly, 0) === 0) {
        result.push({ low: 0, high: 0 });
        poly = primitive(poly.slice(1));
    }
    if (poly.length > 1 && signAt(poly, 1) === 0) {
        result.push({ low: 1, high: 1 });
        poly = quotient(poly, [-1n, 1n], spend);
    }
    if (poly.length === 1)
        return result;
    const sturm = [poly, derivative(poly)];
    while (sturm.at(-1)!.length > 1) {
        const next = remainder(sturm.at(-2)!, sturm.at(-1)!, spend);
        if (next.every(value => value === 0n))
            break;
        sturm.push(next.map(value => -value));
    }
    const variations = (value: number) => {
        spend();
        let previous = 0, count = 0;
        for (const item of sturm) {
            const sign = signAt(item, value);
            if (sign) {
                if (previous && sign !== previous)
                    count++;
                previous = sign;
            }
        }
        return count;
    };
    type Interval = {
        low: number;
        high: number;
        left: number;
        right: number;
    };
    const stack: Interval[] = [{ low: 0, high: 1, left: variations(0), right: variations(1) }];
    while (stack.length) {
        const interval = stack.pop()!, count = interval.left - interval.right;
        if (count === 0)
            continue;
        if (count === 1 && signAt(poly, interval.high) === 0) {
            result.push({ low: interval.high, high: interval.high });
            continue;
        }
        if (count === 1 && interval.high - interval.low <= width) {
            result.push({ low: interval.low, high: interval.high });
            continue;
        }
        const middle = (interval.low + interval.high) / 2;
        if (middle === interval.low || middle === interval.high)
            throw new SnapFailure('ambiguous', 'Distinct ellipse snap roots cannot be separated at current precision');
        const center = variations(middle);
        stack.push({ low: middle, high: interval.high, left: center, right: interval.right }, { low: interval.low, high: middle, left: interval.left, right: center });
    }
    return result.sort((x, y) => x.low - y.low);
}
type Chart = {
    ellipse: Ellipse;
    from: number;
    to: number;
    tangent: number;
    d: number;
    dExact: Dyadic;
    start: Point;
    startExact: Dyadic[];
    w: Dyadic[];
    z: Dyadic[];
    speed: number;
    arithmetic: number;
};
type Candidate = {
    point: Point;
    ratio: number;
    error: number;
};
function charts(ellipse: Ellipse): Chart[] {
    const count = Math.ceil(Math.abs(ellipse.sweepAngle) / (Math.PI / 2)), result: Chart[] = [];
    const x = ellipse.frame.xAxis.map(value => multiply(dyadic(ellipse.radius), dyadic(value))), y = ellipse.frame.yAxis.map(value => multiply(dyadic(ellipse.radius), dyadic(value)));
    const sin = dyadic(Math.sin(ellipse.startAngle)), cos = dyadic(Math.cos(ellipse.startAngle)), base = cadDrawingEllipsePoint(ellipse, 0).map(dyadic);
    const u = x.map((value, axis) => add(multiply(value, cos), multiply(y[axis]!, sin))), v = x.map((value, axis) => add(negate(multiply(value, sin)), multiply(y[axis]!, cos)));
    for (let index = 0; index < count; index++) {
        const direction = Math.sign(ellipse.sweepAngle), delta = direction * index * (Math.PI / 2), endDelta = direction * Math.min(Math.abs(ellipse.sweepAngle), (index + 1) * (Math.PI / 2));
        const from = delta / ellipse.sweepAngle, to = index === count - 1 ? 1 : endDelta / ellipse.sweepAngle, span = endDelta - delta, tangent = Math.tan(span / 2);
        const quarterCos = [1, 0, -1, 0][index]!, quarterSin = direction * [0, 1, 0, -1][index]!;
        const start = cadDrawingEllipsePoint(ellipse, from), w: Dyadic[] = [], z: Dyadic[] = [], t = dyadic(tangent), dExact = multiply(t, t);
        const startExact: Dyadic[] = [];
        for (const axis of [0, 1] as const) {
            const rotatedU = add(multiply(u[axis]!, dyadic(quarterCos)), multiply(v[axis]!, dyadic(quarterSin))), rotatedV = add(negate(multiply(u[axis]!, dyadic(quarterSin))), multiply(v[axis]!, dyadic(quarterCos)));
            startExact.push(add(base[axis]!, add(multiply(u[axis]!, dyadic(quarterCos - 1)), multiply(v[axis]!, dyadic(quarterSin)))));
            w.push(multiply(multiply(rotatedU, dExact), dyadic(-2)));
            z.push(multiply(multiply(rotatedV, t), dyadic(2)));
        }
        const wn = w.map(numeric), zn = z.map(numeric);
        const d = tangent * tangent, speed = ((1 + d) * Math.hypot(...zn) + 2 * Math.hypot(...wn)) * (1 + 64 * Number.EPSILON), end = cadDrawingEllipsePoint(ellipse, to);
        const arithmetic = Number.MIN_VALUE + 64 * Number.EPSILON * Math.max(...start.map(Math.abs), ...end.map(Math.abs), ...wn.map(Math.abs), ...zn.map(Math.abs));
        if (![tangent, d, speed, arithmetic, ...wn, ...zn].every(Number.isFinite))
            throw new SnapFailure('numeric_range', 'Ellipse snap chart exceeds numeric range');
        result.push({ ellipse, from, to, tangent, d, dExact, start, startExact, w, z, speed, arithmetic });
    }
    return result;
}
function numerator(chart: Chart, origin: Point): Dyadic[][] {
    return [0, 1].map(axis => {
        const a = add(chart.startExact[axis]!, negate(dyadic(origin[axis]!)));
        return [a, chart.z[axis]!, add(multiply(a, chart.dExact), chart.w[axis]!)];
    });
}
function stationary(chart: Chart, origin: Point, tangent: boolean): Polynomial {
    const n = numerator(chart, origin), direction = [0, 1].map(axis => [chart.z[axis]!, multiply(chart.w[axis]!, dyadic(2)), negate(multiply(chart.dExact, chart.z[axis]!))]);
    const first = product(n[0]!, direction[tangent ? 1 : 0]!), second = product(n[1]!, direction[tangent ? 0 : 1]!);
    return integerPolynomial(first.map((value, index) => add(value, tangent ? negate(second[index]!) : second[index]!)));
}
function linePolynomial(chart: Chart, origin: Point, direction: readonly Dyadic[]): Polynomial {
    const n = numerator(chart, origin);
    return integerPolynomial(n[0]!.map((value, index) => add(multiply(value, direction[1]!), negate(multiply(n[1]![index]!, direction[0]!)))));
}
function candidate(chart: Chart, root: Root): Candidate {
    const v = (root.low + root.high) / 2, delta = 2 * Math.atan(chart.tangent * v);
    const ratio = v === 0 ? chart.from : v === 1 ? chart.to : chart.from + delta / chart.ellipse.sweepAngle;
    return { point: cadDrawingEllipsePoint(chart.ellipse, ratio), ratio, error: chart.speed * (root.high - root.low) / 2 + chart.arithmetic };
}
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const finitePoint = (value: unknown): value is Point => Array.isArray(value) && value.length === 2 && [0, 1].every(index => Object.hasOwn(value, index) && typeof value[index] === 'number' && Number.isFinite(value[index]));
export function cadDrawingEllipseSnapTargets(input: CadDrawingEllipseSnapInput): CadDrawingEllipseSnapResult {
    if (!input || !Array.isArray(input.ellipses) || !Array.isArray(input.paths) || !finitePoint(input.pointer) || !Number.isFinite(input.tolerance) || input.tolerance < 0 || input.origin !== undefined && !finitePoint(input.origin) || input.maxWork !== undefined && (!Number.isSafeInteger(input.maxWork) || input.maxWork < 0) || input.kinds !== undefined && !Array.isArray(input.kinds) || input.axis !== undefined && input.axis !== null && input.axis !== 'x' && input.axis !== 'y')
        return { targets: [], complete: false, workUsed: 0, issues: [{ entityId: '', operation: 'edge', reason: 'numeric_range', message: 'Ellipse snap query requires finite points, a nonnegative aperture and a safe work budget' }] };
    const targets: CadDrawingEllipseSnapResult['targets'] = [], issues: CadDrawingEllipseSnapIssue[] = [], enabled = new Set(input.kinds ?? ['vertex', 'midpoint', 'center', 'quadrant', 'edge', 'perpendicular', 'tangent', 'intersection']);
    const aperture = cadDrawingEllipseSnapAperture(input.pointer, input.tolerance);
    const maximum = input.maxWork ?? 16384;
    let work = 0;
    const defaultOperation = (['edge', 'perpendicular', 'tangent', 'intersection'] as const).find(kind => enabled.has(kind)) ?? 'edge';
    const spend = () => {
        if (++work > maximum)
            throw new SnapFailure('budget_exceeded', 'Ellipse snap work budget exceeded');
    };
    const issue = (ellipse: Ellipse, operation: Operation, error: unknown) => {
        const failure = error instanceof SnapFailure ? error : new SnapFailure('numeric_range', error instanceof Error ? error.message : String(error));
        if (!issues.some(item => item.entityId === ellipse.id && item.operation === operation && item.reason === failure.reason))
            issues.push({ entityId: ellipse.id, operation, reason: failure.reason, message: failure.message });
    };
    const addTarget = (ellipse: Ellipse, value: Candidate, kind: Kind) => {
        if (!enabled.has(kind))
            return;
        const operation: Operation = kind === 'perpendicular' || kind === 'tangent' || kind === 'intersection' ? kind : 'edge';
        const gap = distance(value.point, input.pointer);
        if (['edge', 'perpendicular', 'tangent', 'intersection'].includes(kind)) {
            if (gap - value.error > input.tolerance)
                return;
            if (gap + value.error > input.tolerance) {
                issue(ellipse, operation, new SnapFailure('ambiguous', 'Ellipse snap root overlaps the aperture boundary at current precision'));
                return;
            }
        }
        else if (gap > input.tolerance)
            return;
        if (input.axis && input.origin && ['edge', 'intersection', 'perpendicular', 'tangent'].includes(kind)) {
            const fixed = input.axis === 'x' ? 1 : 0;
            if (Math.abs(value.point[fixed] - input.origin[fixed]) > value.error) {
                if (kind === 'edge')
                    issue(ellipse, 'edge', new SnapFailure('numeric_range', 'Ellipse axis root could not be certified'));
                return;
            }
        }
        if (input.origin && (kind === 'perpendicular' || kind === 'tangent') && value.point[0] === input.origin[0] && value.point[1] === input.origin[1])
            return;
        if (!targets.some(item => item.kind === kind && item.point[0] === value.point[0] && item.point[1] === value.point[1]))
            targets.push({ point: value.point, kind, errorBound: value.error });
    };
    let segments: {
        a: Point;
        b: Point;
    }[] | undefined;
    const nearbySegments = () => {
        if (segments)
            return segments;
        const found: {
            a: Point;
            b: Point;
        }[] = [], p = input.pointer, t = input.tolerance;
        if (input.references) {
            if (!input.references.complete)
                throw new SnapFailure('budget_exceeded', 'Ellipse straight-reference preparation was limited');
            const stack = input.references.root ? [input.references.root] : [];
            while (stack.length) {
                spend();
                const node = stack.pop()!;
                if (node.maxX < p[0] - t || node.minX > p[0] + t || node.maxY < p[1] - t || node.minY > p[1] + t)
                    continue;
                if (node.segments) {
                    for (const segment of node.segments) {
                        spend();
                        if (segment.maxX >= p[0] - t && segment.minX <= p[0] + t && segment.maxY >= p[1] - t && segment.minY <= p[1] + t)
                            found.push(segment);
                    }
                }
                else {
                    if (node.right)
                        stack.push(node.right);
                    if (node.left)
                        stack.push(node.left);
                }
            }
            segments = found;
            return found;
        }
        for (const path of input.paths) {
            if (path.circle)
                continue;
            for (const boundary of [path, ...(path.openings ?? []).map(opening => ({ outline: opening.outline, closed: true }))]) {
                const outline = boundary.outline;
                for (let index = 0; index < outline.length - (boundary.closed ? 0 : 1); index++) {
                    spend();
                    const a = outline[index]!, b = outline[(index + 1) % outline.length]!;
                    if (a[0] === b[0] && a[1] === b[1] || Math.max(a[0], b[0]) < p[0] - t || Math.min(a[0], b[0]) > p[0] + t || Math.max(a[1], b[1]) < p[1] - t || Math.min(a[1], b[1]) > p[1] + t)
                        continue;
                    found.push({ a, b });
                }
            }
        }
        segments = found;
        return found;
    };
    for (const ellipse of input.ellipses) {
        if (work > maximum)
            break;
        try {
            if (['vertex', 'midpoint', 'center', 'quadrant'].some(kind => enabled.has(kind)))
                for (const anchor of cadDrawingEllipseAnchorTargets(ellipse))
                    addTarget(ellipse, { point: anchor.point, ratio: 0, error: Number.MIN_VALUE + 64 * Number.EPSILON * Math.max(...anchor.point.map(Math.abs), ...input.pointer.map(Math.abs)) }, anchor.kind);
            if (!['edge', 'perpendicular', 'tangent', 'intersection'].some(kind => enabled.has(kind)))
                continue;
            spend();
            const signature = JSON.stringify([ellipse.center, ellipse.radius, ellipse.startAngle, ellipse.sweepAngle, ellipse.frame.origin, ellipse.frame.anchor, ellipse.frame.xAxis, ellipse.frame.yAxis]);
            let geometry = geometryCache.get(ellipse);
            if (!geometry || geometry.signature !== signature) {
                geometry = { signature, envelope: cadDrawingEllipseSnapEnvelope(ellipse) };
                geometryCache.set(ellipse, geometry);
            }
            if (cadDrawingEllipseSnapEnvelopeOutside(geometry.envelope, aperture)) continue;
            const bounds = geometry.bounds ?? (geometry.bounds = cadDrawingEllipseBounds(ellipse)), p = input.pointer, t = input.tolerance;
            if (p[0] + t < bounds.min[0] || p[0] - t > bounds.max[0] || p[1] + t < bounds.min[1] || p[1] - t > bounds.max[1])
                continue;
            const pieces = geometry.charts ?? (geometry.charts = charts(ellipse));
            const solve = (produce: (chart: Chart) => Polynomial) => {
                const found: Candidate[] = [];
                for (const chart of pieces) {
                    const goal = Math.max(chart.arithmetic * 8, input.tolerance * 1e-7, Number.MIN_VALUE), width = Math.min(1, goal / Math.max(chart.speed, Number.MIN_VALUE));
                    for (const root of rootsInUnitInterval(produce(chart), width, spend))
                        found.push(candidate(chart, root));
                }
                return found;
            };
            if (input.axis && input.origin && enabled.has('edge')) {
                try {
                    const direction = input.axis === 'x' ? [dyadic(1), zero] : [zero, dyadic(1)];
                    for (const hit of solve(chart => linePolynomial(chart, input.origin!, direction)))
                        addTarget(ellipse, hit, 'edge');
                }
                catch (error) {
                    issue(ellipse, 'edge', error);
                }
            }
            else if (enabled.has('edge')) {
                try {
                    const found = solve(chart => stationary(chart, input.pointer, false));
                    found.push({ point: cadDrawingEllipsePoint(ellipse, 0), ratio: 0, error: pieces[0]!.arithmetic });
                    if (!cadDrawingEllipseClosed(ellipse))
                        found.push({ point: cadDrawingEllipsePoint(ellipse, 1), ratio: 1, error: pieces.at(-1)!.arithmetic });
                    found.sort((a, b) => distance(a.point, input.pointer) - distance(b.point, input.pointer));
                    const first = found[0]!;
                    const tied = found.find(value => Math.abs(distance(value.point, input.pointer) - distance(first.point, input.pointer)) <= value.error + first.error && distance(value.point, first.point) > value.error + first.error);
                    if (tied && distance(first.point, input.pointer) <= input.tolerance)
                        throw new SnapFailure('ambiguous', 'Ellipse has multiple indistinguishable nearest snap points');
                    addTarget(ellipse, first, 'edge');
                }
                catch (error) {
                    issue(ellipse, 'edge', error);
                }
            }
            if (input.origin)
                for (const operation of ['perpendicular', 'tangent'] as const)
                    if (enabled.has(operation)) {
                        try {
                            for (const hit of solve(chart => stationary(chart, input.origin!, operation === 'tangent')))
                                addTarget(ellipse, hit, operation);
                        }
                        catch (error) {
                            issue(ellipse, operation, error);
                        }
                    }
            if (enabled.has('intersection')) {
                try {
                    for (const { a, b } of nearbySegments()) {
                        spend();
                        const direction = [add(dyadic(b[0]), negate(dyadic(a[0]))), add(dyadic(b[1]), negate(dyadic(a[1])))];
                        for (const hit of solve(chart => linePolynomial(chart, a, direction))) {
                            const delta = [add(dyadic(hit.point[0]), negate(dyadic(a[0]))), add(dyadic(hit.point[1]), negate(dyadic(a[1])))];
                            const cross = add(multiply(delta[0]!, direction[1]!), negate(multiply(delta[1]!, direction[0]!))), norm = add(multiply(direction[0]!, direction[0]!), multiply(direction[1]!, direction[1]!));
                            const allowed = multiply(multiply(dyadic(hit.error), dyadic(hit.error)), norm);
                            if (add(multiply(cross, cross), negate(allowed)).n > 0n) {
                                issue(ellipse, 'intersection', new SnapFailure('numeric_range', 'Ellipse line root could not be certified'));
                                continue;
                            }
                            const along = add(multiply(delta[0]!, direction[0]!), multiply(delta[1]!, direction[1]!));
                            if (along.n >= 0n && add(along, negate(norm)).n <= 0n)
                                addTarget(ellipse, hit, 'intersection');
                        }
                    }
                }
                catch (error) {
                    issue(ellipse, 'intersection', error);
                }
            }
        }
        catch (error) {
            issue(ellipse, defaultOperation, error);
        }
    }
    return { targets, complete: issues.length === 0, issues, workUsed: Math.min(work, maximum) };
}
