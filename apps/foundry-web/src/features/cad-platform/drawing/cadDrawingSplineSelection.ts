import { CadRegionCurveError } from '#shared/cad-region';
import { cadDrawingSplineDisplayPaths } from './cadDrawingSplineDisplay';
import { cadDrawingSplineBounds, cadDrawingSplineSpans, cadDrawingSplineSpanBezier, cadDrawingSplineSpanPoint, type CadDrawingSplineGeometry } from './cadDrawingSpline';
import type { CadDrawingPoint as Point } from './cadDrawingDocument';
function segmentDistance(p: Point, a: Point, b: Point) {
    const dx = b[0] - a[0], dy = b[1] - a[1], scale = Math.max(Math.abs(dx), Math.abs(dy));
    if (scale === 0)
        return Math.hypot(p[0] - a[0], p[1] - a[1]);
    const x = dx / scale, y = dy / scale, t = Math.max(0, Math.min(1, ((p[0] - a[0]) / scale * x + (p[1] - a[1]) / scale * y) / (x * x + y * y)));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
export function cadDrawingSplineWireDistance(g: CadDrawingSplineGeometry, p: Point, tolerance: number): number {
    const display = cadDrawingSplineDisplayPaths(g, { tolerance, maxSegments: 8192 });
    if (!display.complete)
        throw new CadRegionCurveError('numeric_range', 'Spline selection is unavailable: ' + display.reason);
    let distance = Infinity;
    for (const path of display.paths)
        for (let index = 1; index < path.points.length; index++)
            distance = Math.min(distance, segmentDistance(p, path.points[index - 1]!, path.points[index]!));
    // Upper distance bound prevents the display chord from expanding the selectable wire.
    return distance + tolerance;
}
type WeightedControl = {
    point: Point;
    weight: number;
};
function halfControls(controls: WeightedControl[]): [
    WeightedControl[],
    WeightedControl[]
] {
    let row = controls;
    const left = [row[0]!], right = [row[row.length - 1]!];
    while (row.length > 1) {
        const previous = row;
        row = previous.slice(0, -1).map((control, index) => {
            const other = previous[index + 1]!, scale = Math.max(control.weight, other.weight), first = control.weight / scale, second = other.weight / scale, total = first + second;
            const point: Point = [control.point[0] * (first / total) + other.point[0] * (second / total), control.point[1] * (first / total) + other.point[1] * (second / total)], weight = control.weight / 2 + other.weight / 2;
            if (!point.every(Number.isFinite) || !(weight > 0))
                throw new CadRegionCurveError('numeric_range', 'Spline box subdivision exceeds numeric range');
            return { point, weight };
        });
        left.push(row[0]!);
        right.unshift(row[row.length - 1]!);
    }
    return [left, right];
}
export function cadDrawingSplineBoxIntersects(g: CadDrawingSplineGeometry, a: Point, b: Point): boolean {
    const min: Point = [Math.min(a[0], b[0]), Math.min(a[1], b[1])], max: Point = [Math.max(a[0], b[0]), Math.max(a[1], b[1])], bounds = cadDrawingSplineBounds(g);
    if (bounds.max[0] < min[0] || bounds.min[0] > max[0] || bounds.max[1] < min[1] || bounds.min[1] > max[1])
        return false;
    const inside = (p: Point) => p[0] >= min[0] && p[0] <= max[0] && p[1] >= min[1] && p[1] <= max[1];
    type Node = {
        span: number;
        from: number;
        to: number;
        controls: WeightedControl[];
        depth: number;
    };
    const stack: Node[] = cadDrawingSplineSpans(g).map(span => ({ span: span.index, from: 0, to: 1, controls: cadDrawingSplineSpanBezier(g, span.index), depth: 0 }));
    let work = 0;
    while (stack.length) {
        if (++work > 16384)
            throw new CadRegionCurveError('numeric_range', 'Spline box selection subdivision budget exceeded');
        const node = stack.pop()!, controls = node.controls;
        const error = Number.MIN_VALUE + 64 * (node.depth + 1) * Number.EPSILON * Math.max(...controls.flatMap(control => control.point.map(Math.abs)));
        const low: Point = [Math.min(...controls.map(control => control.point[0])) - error, Math.min(...controls.map(control => control.point[1])) - error], high: Point = [Math.max(...controls.map(control => control.point[0])) + error, Math.max(...controls.map(control => control.point[1])) + error];
        if (high[0] < min[0] || low[0] > max[0] || high[1] < min[1] || low[1] > max[1])
            continue;
        if (inside(cadDrawingSplineSpanPoint(g, node.span, node.from)) || inside(cadDrawingSplineSpanPoint(g, node.span, node.to)))
            return true;
        const middle = (node.from + node.to) / 2;
        if (node.depth >= 48 || middle === node.from || middle === node.to)
            throw new CadRegionCurveError('numeric_range', 'Spline contact with selection boundary is unresolved at current precision');
        const [left, right] = halfControls(controls);
        stack.push({ span: node.span, from: middle, to: node.to, controls: right, depth: node.depth + 1 }, { span: node.span, from: node.from, to: middle, controls: left, depth: node.depth + 1 });
    }
    return false;
}
export function cadDrawingSplineAnchorTargets(g: CadDrawingSplineGeometry & {
    closed: boolean;
}): {
    point: Point;
    kind: 'vertex' | 'midpoint';
}[] {
    const spans = cadDrawingSplineSpans(g), first = spans[0]!, last = spans[spans.length - 1]!;
    const targets: {
        point: Point;
        kind: 'vertex' | 'midpoint';
    }[] = g.closed ? [] : [{ point: cadDrawingSplineSpanPoint(g, first.index, 0), kind: 'vertex' }, { point: cadDrawingSplineSpanPoint(g, last.index, 1), kind: 'vertex' }];
    const middle = first.start / 2 + last.end / 2, span = spans.find(span => middle >= span.start && middle <= span.end)!;
    targets.push({ point: cadDrawingSplineSpanPoint(g, span.index, (middle - span.start) / (span.end - span.start)), kind: 'midpoint' });
    return targets;
}
