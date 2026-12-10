import {cadDrawingBezierNodes,cadDrawingRecalculateBezierHandles,cadDrawingBezierTranslatedPoint,type CadDrawingBezierNode,type CadDrawingBezierHandleTypes} from './cadDrawingBezierHandles';
export {cadDrawingBezierNodes,type CadDrawingBezierNode} from './cadDrawingBezierHandles';
import {cadDrawingSplineParameterClosure} from './cadDrawingSplineClosure';
import {cadRegionWorldPoint,cadRegionLocalPoint,CadRegionCurveError} from '#shared/cad-region';
import {cadDrawingCoordinateUlp} from './cadDrawingArcPrecision';
import {cadDrawingLimits,cadValidateDrawingEntity,type CadDrawingEntity,type CadDrawingPoint} from './cadDrawingDocument';
import type {CadDrawingSplineShape} from './cadDrawingGeometry';
import {cadDrawingValidateSplineGeometry} from './cadDrawingSpline';

/** A single authored cubic Bezier is a clamped, nonrational cubic B-spline.
 * Controls remain in drawing metres. It has no source-reconstruction metadata. */
export function cadDrawingBezierShape(points: readonly CadDrawingPoint[]): CadDrawingSplineShape {
    if (points.length !== 4)
        throw Error('A cubic Bezier requires four control points');
    if (points.some(point => !Array.isArray(point) || point.length !== 2 || !point.every(value => Number.isFinite(value) && Math.abs(value) <= cadDrawingLimits.coordinate)))
        throw Error('Bezier control coordinates exceed the drawing range');
    if (points.every(point => point[0] === points[0]![0] && point[1] === points[0]![1]))
        throw Error('Bezier controls must define a nonconstant curve');
    const geometry = cadDrawingValidateSplineGeometry({ frame: { origin: [0, 0], anchor: [0, 0], xAxis: [1, 0], yAxis: [0, 1] }, degree: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], controlPoints: points.map(point => [point[0], point[1]]) });
    return { kind: 'spline', ...geometry, closed: false, periodic: false };
}

type Spline=Extract<CadDrawingEntity,{kind:'spline'}>;
export function cadDrawingBezierNodeForControl(nodes: readonly CadDrawingBezierNode[], index: number): CadDrawingBezierNode {
    const first = nodes[0];
    const node = first?.duplicateAnchor !== undefined && (index === first.duplicateAnchor || index === first.left) ? first : nodes[Math.floor((index + 1) / 3)];
    if (!node || index !== node.anchor && index !== node.left && index !== node.right && index !== node.duplicateAnchor)
        throw Error('Invalid Bezier control index');
    return node;
}
export function cadDrawingBezierDependentControls(entity: Spline, indices: readonly number[]): number[] {
    const nodes = cadDrawingBezierNodes(entity);
    if (!nodes)
        return [...indices];
    const result = new Set(indices);
    for (const index of indices) {
        const node = cadDrawingBezierNodeForControl(nodes, index);
        if (index === node.anchor || index === node.duplicateAnchor) {
            result.add(node.anchor);
            if (node.duplicateAnchor !== undefined)
                result.add(node.duplicateAnchor);
            if (node.left !== undefined)
                result.add(node.left);
            if (node.right !== undefined)
                result.add(node.right);
        }
    }
    return [...result];
}
export function cadDrawingBezierChainShape(points: readonly CadDrawingPoint[]): CadDrawingSplineShape {
    if (points.length < 4 || (points.length - 1) % 3 !== 0)
        throw Error('A complete Bezier chain requires 3n+1 controls');
    if (points.length > cadDrawingLimits.vertices)
        throw Error('Bezier controls exceed the drawing budget');
    const segments = (points.length - 1) / 3, knots = [0, 0, 0, 0];
    for (let index = 1; index < segments; index++)
        knots.push(index, index, index);
    knots.push(segments, segments, segments, segments);
    const geometry = cadDrawingValidateSplineGeometry({ frame: { origin: [0, 0], anchor: [0, 0], xAxis: [1, 0], yAxis: [0, 1] }, degree: 3, knots, controlPoints: points.map(point => [...point]) });
    return { kind: 'spline', ...geometry, closed: false, periodic: false };
}
export function cadDrawingAppendBezierNode(entity: Spline, endpoint: 'start' | 'end', target: CadDrawingPoint): Spline {
    if (endpoint !== 'start' && endpoint !== 'end') throw Error('Invalid Bezier endpoint');
    const nodes = cadDrawingBezierNodes(entity);
    if (!nodes||entity.closed)
        throw Error('Endpoint continuation requires an open composite cubic Bezier');
    if (entity.controlPoints.length + 3 > cadDrawingLimits.vertices)
        throw Error('Bezier continuation exceeds the control budget');
    const active = endpoint === 'end' ? nodes.at(-1)! : nodes[0]!, anchor = entity.controlPoints[active.anchor]!, handle = entity.controlPoints[(endpoint === 'end' ? active.left : active.right)!]!;
    const world = cadRegionWorldPoint(entity.frame, anchor), vector = { ...entity.frame, origin: [0, 0] as CadDrawingPoint, anchor: [0, 0] as CadDrawingPoint };
    const delta = cadRegionLocalPoint(vector, [target[0] - world[0], target[1] - world[1]]), next: CadDrawingPoint = [anchor[0] + delta[0], anchor[1] + delta[1]];
    const endpointMode = entity.bezierHandles?.[active.index], hidden = endpoint === 'end' ? endpointMode?.rightPoint : endpointMode?.leftPoint;
    const out: CadDrawingPoint = hidden ? [...hidden] : [anchor[0] + (anchor[0] - handle[0]), anchor[1] + (anchor[1] - handle[1])];
    const incoming: CadDrawingPoint = entity.bezierHandles ? cadDrawingBezierTranslatedPoint(handle, anchor, next) : [next[0] + (anchor[0] - next[0]) / 3, next[1] + (anchor[1] - next[1]) / 3];
    if (target[0] === world[0] && target[1] === world[1])
        throw Error('Choose a distinct next Bezier node');
    const points = endpoint === 'end' ? [...entity.controlPoints, out, incoming, next] : [next, incoming, out, ...entity.controlPoints];
    const boundary = endpoint === 'end' ? entity.knots.at(-1)! : entity.knots[0]!, interval = endpoint === 'end' ? boundary - entity.knots[entity.knots.length - 5]! : entity.knots[4]! - boundary, nextKnot = endpoint === 'end' ? boundary + interval : boundary - interval;
    if (!Number.isFinite(nextKnot) || !(endpoint === 'end' ? nextKnot > boundary : nextKnot < boundary))
        throw new CadRegionCurveError('numeric_range', 'Bezier parameter extension cannot be represented');
    const knots = endpoint === 'end' ? [...entity.knots.slice(0, -1), nextKnot, nextKnot, nextKnot, nextKnot] : [nextKnot, nextKnot, nextKnot, nextKnot, ...entity.knots.slice(1)];
    const weights = entity.weights?.length ? (endpoint === 'end' ? [...entity.weights, entity.weights[0]!, entity.weights[0]!, entity.weights[0]!] : [entity.weights[0]!, entity.weights[0]!, entity.weights[0]!, ...entity.weights]) : entity.weights;
    let extended = {...entity, controlPoints: points, knots, ...(weights ? {weights} : {})};
    if (entity.bezierHandles) {
        const types = entity.bezierHandles.map(type => ({...type}));
        const inherited = {...types[active.index]!};
        const field = endpoint === 'end' ? 'rightPoint' : 'leftPoint';
        delete types[active.index]![field];
        inherited[field] = cadDrawingBezierTranslatedPoint(out, anchor, next);
        extended = {...extended, bezierHandles: endpoint === 'end' ? [...types, inherited] : [inherited, ...types]};
        extended = cadDrawingRecalculateBezierHandles(extended);
    }
    const result = cadValidateDrawingEntity(extended) as Spline;
    const actual = cadRegionWorldPoint(result.frame, result.controlPoints[endpoint === 'end' ? result.controlPoints.length - 1 : 0]!);
    for (const axis of [0, 1] as const) {
        const tolerance = 64 * Math.max(cadDrawingCoordinateUlp(target[axis]), cadDrawingCoordinateUlp(world[axis]), Number.MIN_VALUE);
        if (!Number.isFinite(actual[axis]) || Math.abs(actual[axis] - target[axis]) > tolerance)
            throw new CadRegionCurveError('numeric_range', 'Bezier endpoint cannot retain its world placement');
    }
    if (actual[0] === world[0] && actual[1] === world[1])
        throw new CadRegionCurveError('numeric_range', 'Bezier endpoint motion was lost');
    return result;
}

/** Closing adds an actual cubic span. Existing controls and parameter intervals remain intact. */
export function cadDrawingSetSplineClosed(entity: Spline, closed: boolean): Spline {
    if (typeof closed !== 'boolean')
        throw Error('Spline closure must be explicit');
    if (entity.closed === closed)
        return entity;
    if (!closed) {
        let opened = {...entity, closed: false, periodic: false};
        if (entity.bezierHandles) {
            const first = entity.bezierHandles[0]!;
            const editable = (type: CadDrawingBezierHandleTypes['left']) => type === 'auto' || type === 'vector' ? 'free' : type;
            const modes = entity.bezierHandles.map(type => ({...type}));
            const layout = cadDrawingBezierNodes(entity)![0]!;
            const endpoint = {left: editable(first.left), right: editable(first.right)};
            modes[0] = {...endpoint, leftPoint: [...entity.controlPoints[layout.left!]!]};
            modes.push({...endpoint, rightPoint: [...entity.controlPoints[layout.right!]!]});
            opened = {...opened, bezierHandles: modes};
        }
        return cadValidateDrawingEntity(opened) as Spline;
    }
    const candidate = { ...entity, closed: true };
    const nodes = cadDrawingBezierNodes(entity), first = entity.controlPoints[0]!, last = entity.controlPoints.at(-1)!;
    let replacement: Spline;
    if (nodes && (first[0] !== last[0] || first[1] !== last[1])) {
        if (entity.controlPoints.length + 3 > cadDrawingLimits.vertices)
            throw Error('Bezier closure exceeds the control budget');
        const before = entity.controlPoints.at(-2)!, after = entity.controlPoints[1]!;
        const savedOutward = entity.bezierHandles?.at(-1)?.rightPoint;
        const outward: CadDrawingPoint = savedOutward ? [savedOutward[0], savedOutward[1]] : [last[0] + (last[0] - before[0]), last[1] + (last[1] - before[1])];
        const savedInward = entity.bezierHandles?.[0]?.leftPoint;
        const inward: CadDrawingPoint = savedInward ? [savedInward[0], savedInward[1]] : [first[0] + (first[0] - after[0]), first[1] + (first[1] - after[1])];
        if (![...outward, ...inward].every(Number.isFinite))
            throw new CadRegionCurveError('numeric_range', 'Bezier closing handles cannot be represented');
        const end = entity.knots.at(-1)!, interval = end - entity.knots[entity.knots.length - 5]!, next = end + interval;
        if (!Number.isFinite(next) || next <= end)
            throw new CadRegionCurveError('numeric_range', 'Bezier closing parameter cannot be represented');
        const weights = entity.weights?.length ? [...entity.weights, entity.weights[0]!, entity.weights[0]!, entity.weights[0]!] : entity.weights;
        replacement = { ...candidate, controlPoints: [...entity.controlPoints, outward, inward, [first[0], first[1]]], knots: [...entity.knots.slice(0, -1), next, next, next, next], ...(weights ? { weights } : {}) } as Spline;
    }
    else
        replacement = candidate;
    if (entity.bezierHandles) {
        const modes = entity.bezierHandles.map(({left, right}) => ({left, right}));
        if (replacement.controlPoints.length === entity.controlPoints.length) {
            const lastMode = modes.pop()!;
            modes[0] = {...modes[0]!, left: lastMode.left};
        }
        replacement = cadDrawingRecalculateBezierHandles({...replacement, bezierHandles: modes});
    }
    replacement = cadValidateDrawingEntity(replacement) as Spline;
    const proof = cadDrawingSplineParameterClosure(replacement);
    if (!proof.closed) {
        throw Error('Spline closure could not be certified: ' + proof.reason);
    }
    return replacement;
}
export function cadDrawingSplineClosureReplacement(source: Spline, replacement: Spline): boolean {
    if (source.closed === replacement.closed)
        return false;
    try {
        return JSON.stringify(cadDrawingSetSplineClosed(source, replacement.closed)) === JSON.stringify(replacement);
    }
    catch {
        return false;
    }
}
