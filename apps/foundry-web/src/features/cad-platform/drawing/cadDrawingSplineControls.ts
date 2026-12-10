import {cadDrawingBezierModesAfterEdit,cadDrawingBezierSetHandleType,cadDrawingBezierSetEndpointPoint,type CadDrawingBezierHandleType,type CadDrawingBezierHandleTypes} from './cadDrawingBezierHandles';
import {cadDrawingBezierNodes,cadDrawingBezierNodeForControl} from './cadDrawingBezier';
import {CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR} from './cadDrawingArcPrecision';
import { CadRegionCurveError, cadRegionWorldPoint, cadRegionLocalPoint, cadRegionTransformFrameAtOrigin, cadRegionControlFrameTransformCertificate, type CadRegionFrame } from '#shared/cad-region';
import { cadValidateDrawingEntity, type CadDrawingEntity, type CadDrawingPoint as Point } from './cadDrawingDocument';
import type { CadDrawingSplineGeometry } from './cadDrawingSpline';
type Spline = Extract<CadDrawingEntity, {
    kind: 'spline';
}>;
export function cadDrawingSplineControlPoints(entity: CadDrawingSplineGeometry): Point[] {
    return entity.controlPoints.map(point => [...cadRegionWorldPoint(entity.frame, point)]);
}
export function cadDrawingSplineWithWorldControls(entity: Spline, updates: ReadonlyMap<number, Point>, selection?: {indices: readonly number[]; nodes: boolean; hiddenUpdates?: ReadonlyMap<string, Point>}): Spline {
    const original = cadDrawingSplineControlPoints(entity);
    const vectorFrame = { ...entity.frame, origin: [0, 0] as Point, anchor: [0, 0] as Point };
    const controlPoints = entity.controlPoints.map((point, index) => {
        const target = updates.get(index);
        if (!target)
            return point;
        const before = original[index]!, delta = cadRegionLocalPoint(vectorFrame, [target[0] - before[0], target[1] - before[1]]);
        return [point[0] + delta[0], point[1] + delta[1]] as Point;
    });
    const selected = selection?.indices ?? [...updates.keys()];
    if (entity.bezierHandles && !selection?.hiddenUpdates?.size && [...updates].every(([index, target]) => target.every((value, axis) => value === original[index]![axis]))) return entity;
    const hiddenUpdates = new Map<string, Point>();
    if (selection?.hiddenUpdates) {
        for (const control of cadDrawingBezierEndpointControls(entity)) {
            const target = selection.hiddenUpdates.get(`${control.nodeIndex}:${control.side}`);
            if (!target) continue;
            const before = entity.bezierHandles![control.nodeIndex]![control.side + 'Point' as 'leftPoint' | 'rightPoint']!;
            const delta = cadRegionLocalPoint(vectorFrame, [target[0] - control.point[0], target[1] - control.point[1]]);
            hiddenUpdates.set(`${control.nodeIndex}:${control.side}`, [before[0] + delta[0], before[1] + delta[1]]);
        }
    }
    const adjusted = cadDrawingBezierModesAfterEdit(entity, controlPoints, selected, selection?.nodes ?? false, hiddenUpdates);
    const result = cadValidateDrawingEntity(adjusted) as Spline;
    const actual = cadDrawingSplineControlPoints(result);
    const explicit = new Set(selected), layouts = entity.bezierHandles ? cadDrawingBezierNodes(entity) : null;
    for (const [index, target] of updates) {
        if (selection && layouts && !explicit.has(index)) {
            const node = cadDrawingBezierNodeForControl(layouts, index);
            const side = index === node.left ? 'left' : index === node.right ? 'right' : undefined;
            const type = side ? result.bezierHandles![node.index]![side] : undefined;
            if (type === 'auto' || type === 'vector') continue;
        }
        const tolerance = Number.MIN_VALUE + 64 * Number.EPSILON * Math.max(...original[index]!.map(Math.abs), ...target.map(Math.abs));
        if (Math.hypot(actual[index]![0] - target[0], actual[index]![1] - target[1]) > tolerance || target.some((value, axis) => value !== original[index]![axis]) && actual[index]!.every((value, axis) => value === original[index]![axis]))
            throw new CadRegionCurveError('numeric_range', 'Spline control displacement cannot be represented in its intrinsic frame');
    }
    if (selection?.hiddenUpdates) {
        for (const control of cadDrawingBezierEndpointControls(result)) {
            const key = `${control.nodeIndex}:${control.side}`, target = selection.hiddenUpdates.get(key);
            if (!target) continue;
            const type = result.bezierHandles![control.nodeIndex]![control.side];
            if (type === 'auto' || type === 'vector') continue;
            const before = cadDrawingBezierEndpointControls(entity).find(value => value.nodeIndex === control.nodeIndex && value.side === control.side)!.point;
            const tolerance = Number.MIN_VALUE + 64 * Number.EPSILON * Math.max(...before.map(Math.abs), ...target.map(Math.abs));
            if (!control.point.every(Number.isFinite) || Math.hypot(control.point[0] - target[0], control.point[1] - target[1]) > tolerance || target.some((value, axis) => value !== before[axis]) && control.point.every((value, axis) => value === before[axis]))
                throw new CadRegionCurveError('numeric_range', 'Endpoint handle displacement cannot be represented in its intrinsic frame');
        }
    }
    return result;
}
export function cadDrawingSplineTransformFrame(entity: CadDrawingSplineGeometry & {bezierHandles?: CadDrawingBezierHandleTypes[]}, world: CadRegionFrame, point: (point: Point) => Point): CadRegionFrame {
    const controls = [...entity.controlPoints, ...(entity.bezierHandles ?? []).flatMap(types => [types.leftPoint, types.rightPoint].filter((value): value is Point => !!value))];
    const original = controls.map(control => [...cadRegionWorldPoint(entity.frame, control)] as Point), wanted = original.map(point);
    if (wanted.every((target, index) => target.every((value, axis) => value === original[index]![axis])))
        return entity.frame;
    const frame = cadRegionTransformFrameAtOrigin(entity.frame, world, entity.controlPoints[0]!);
    const certificate = cadRegionControlFrameTransformCertificate(entity.frame, controls, world, frame, CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR);
    if (!certificate.acceptable) {
        throw new CadRegionCurveError('numeric_range', 'Spline affine transform cannot preserve control-hull shape precision');
    }
    for (let index = 0; index < original.length; index++) {
        const actual = cadRegionWorldPoint(frame, controls[index]!), target = wanted[index]!;
        const tolerance = Number.MIN_VALUE + 64 * Number.EPSILON * Math.max(...original[index]!.map(Math.abs), ...target.map(Math.abs));
        if (!actual.every(Number.isFinite) || Math.hypot(actual[0] - target[0], actual[1] - target[1]) > tolerance)
            throw new CadRegionCurveError('numeric_range', 'Spline affine transform loses control-hull placement precision');
    }
    return frame;
}

export function cadDrawingBezierWithWorldControls(entity: Spline, updates: ReadonlyMap<number, Point>): Spline {
    const nodes = cadDrawingBezierNodes(entity);
    if (!nodes)
        return cadDrawingSplineWithWorldControls(entity, updates);
    const original = cadDrawingSplineControlPoints(entity), expanded = new Map(updates);
    for (const [index, target] of updates) {
        const node = cadDrawingBezierNodeForControl(nodes, index);
        if (index !== node.anchor && index !== node.duplicateAnchor)
            continue;
        const before = original[index]!, delta: Point = [target[0] - before[0], target[1] - before[1]];
        for (const handle of [node.anchor,node.duplicateAnchor,node.left, node.right])
            if (handle !== undefined && !updates.has(handle))
                expanded.set(handle, [original[handle]![0] + delta[0], original[handle]![1] + delta[1]]);
    }
    return cadDrawingSplineWithWorldControls(entity, expanded, {indices: [...updates.keys()], nodes: true});
}
export function cadDrawingBezierOppositeHandle(entity: Spline, index: number, command: 'align-opposite' | 'mirror-opposite'): Spline {
    if (command !== 'align-opposite' && command !== 'mirror-opposite') throw Error('Invalid handle command');
    const nodes = cadDrawingBezierNodes(entity);
    if (!nodes)
        throw Error('Handle commands require a composite cubic Bezier');
    const node = cadDrawingBezierNodeForControl(nodes, index), opposite = index === node.left ? node.right : index === node.right ? node.left : undefined;
    if (opposite === undefined)
        throw Error('Select a handle with an opposite handle');
    const points = cadDrawingSplineControlPoints(entity), anchor = points[node.anchor]!, source = points[index]!, other = points[opposite]!, direction: Point = [source[0] - anchor[0], source[1] - anchor[1]], length = Math.hypot(...direction);
    if (!length)
        throw Error('A zero-length handle cannot define an opposite direction');
    const scale = command === 'mirror-opposite' ? 1 : Math.hypot(other[0] - anchor[0], other[1] - anchor[1]) / length;
    return cadDrawingSplineWithWorldControls(entity, new Map([[opposite, [anchor[0] - direction[0] * scale, anchor[1] - direction[1] * scale]]]));
}

export function cadDrawingSetBezierHandleType(entity: Spline, indices: readonly number[], type: CadDrawingBezierHandleType): Spline {
    return cadValidateDrawingEntity(cadDrawingBezierSetHandleType(entity, indices, type)) as Spline;
}

export function cadDrawingBezierEndpointControls(entity: Spline): {nodeIndex: number; side: 'left' | 'right'; point: Point}[] {
    const nodes = entity.bezierHandles ? cadDrawingBezierNodes(entity) : null;
    if (!nodes) return [];
    const controls: {nodeIndex: number; side: 'left' | 'right'; point: Point}[] = [];
    for (const node of nodes) {
        for (const side of ['left', 'right'] as const) {
            const point = entity.bezierHandles![node.index]![side + 'Point' as 'leftPoint' | 'rightPoint'];
            if (point) controls.push({nodeIndex: node.index, side, point: [...cadRegionWorldPoint(entity.frame, point)]});
        }
    }
    return controls;
}
export function cadDrawingSetBezierEndpointWorldPoint(entity: Spline, nodeIndex: number, side: 'left' | 'right', target: Point): Spline {
    const previous = cadDrawingBezierEndpointControls(entity).find(control => control.nodeIndex === nodeIndex && control.side === side);
    if (!previous) throw Error('Select an existing unused endpoint handle');
    const original = entity.bezierHandles![nodeIndex]![side + 'Point' as 'leftPoint' | 'rightPoint']!;
    const vector = {...entity.frame, origin: [0, 0] as Point, anchor: [0, 0] as Point};
    const delta = cadRegionLocalPoint(vector, [target[0] - previous.point[0], target[1] - previous.point[1]]);
    const local: Point = [original[0] + delta[0], original[1] + delta[1]];
    const result = cadValidateDrawingEntity(cadDrawingBezierSetEndpointPoint(entity, nodeIndex, side, local)) as Spline;
    const actual = cadDrawingBezierEndpointControls(result).find(control => control.nodeIndex === nodeIndex && control.side === side)!.point;
    const tolerance = Number.MIN_VALUE + 64 * Number.EPSILON * Math.max(...previous.point.map(Math.abs), ...target.map(Math.abs));
    if (!actual.every(Number.isFinite) || Math.hypot(actual[0] - target[0], actual[1] - target[1]) > tolerance) throw new CadRegionCurveError('numeric_range', 'Endpoint handle displacement cannot be represented');
    return result;
}

export function cadDrawingSetBezierEndpointHandleType(entity: Spline, nodeIndex: number, side: 'left' | 'right', type: CadDrawingBezierHandleType): Spline {
    const nodes = cadDrawingBezierNodes(entity);
    if (!nodes || !nodes[nodeIndex] || nodes[nodeIndex]![side] !== undefined) throw Error('Select an unused endpoint handle');
    return cadValidateDrawingEntity(cadDrawingBezierSetHandleType(entity, [`${nodeIndex}:${side}`], type)) as Spline;
}
