import type {Cad3dCursorPosition, Cad3dCursorRotation} from './cad3dCursor';
import {cadValid3dCursorPosition, cadValid3dCursorRotation} from './cad3dCursor';
import {cadCopyTransform, cadIdentityTransform, cadTransformConstraintOrientation, cadValidTransform, type CadTransformAxis, type CadTransformConstraint} from './cadObjectTransform';
import {CAD_OBJECT_GROUP_PIVOT_MODES, type CadObjectGroupMember, type CadObjectGroupPivotMode} from './cadObjectGroupTransform';
import {cadResolveTransformReferences,cadSnapshotTransformReferences,type CadTransformReferences} from './cadTransformReferences';

type XYZ = readonly [number, number, number];
export type CadTransformGuideContext = Readonly<{
  members: readonly CadObjectGroupMember[];
  activeId: string;
  pivotMode: CadObjectGroupPivotMode;
  cursorPosition?: Cad3dCursorPosition;
  cursorRotation?: Cad3dCursorRotation;
  references?: CadTransformReferences;
}>;
export type CadTransformGuideLine = Readonly<{
  origin: XYZ;
  direction: XYZ;
  axis: CadTransformAxis;
  active: boolean;
}>;

export function cadSnapshotTransformGuideContext(context: CadTransformGuideContext): CadTransformGuideContext {
  const members = context.members.map(member => {
    const transform = cadCopyTransform(member.transform);
    Object.freeze(transform.location); Object.freeze(transform.rotation); Object.freeze(transform.scale);
    return Object.freeze({id: member.id, transform: Object.freeze(transform)});
  });
  return Object.freeze({members: Object.freeze(members), activeId: context.activeId, pivotMode: context.pivotMode,
    ...(context.references!==undefined?{references:cadSnapshotTransformReferences(context.references)}:{}),
    ...(context.cursorPosition ? {cursorPosition: Object.freeze([...context.cursorPosition]) as Cad3dCursorPosition} : {}),
    ...(context.cursorRotation ? {cursorRotation: Object.freeze([...context.cursorRotation]) as Cad3dCursorRotation} : {})});
}

function direction(axis: CadTransformAxis, rotation: readonly number[]): XYZ {
  const [x, y, z] = rotation.map(value => value * Math.PI / 180);
  const cx = Math.cos(x!), sx = Math.sin(x!), cy = Math.cos(y!), sy = Math.sin(y!), cz = Math.cos(z!), sz = Math.sin(z!);
  if (axis === 'x') return [cz*cy, sz*cy, -sy];
  if (axis === 'y') return [cz*sy*sx-sz*cx, sz*sy*sx+cz*cx, cy*sx];
  return [cz*sy*cx+sz*sx, sz*sy*cx-cz*sx, cy*cx];
}

/** Original native frames define the constraint guides throughout a gesture. */
export function cadTransformGuideLines(context: CadTransformGuideContext, constraint: CadTransformConstraint): readonly CadTransformGuideLine[] {
  if (!constraint || !context || !['x', 'y', 'z'].includes(constraint.axis)
      || typeof constraint.plane !== 'boolean' || typeof constraint.local !== 'boolean'
      || (constraint.orientation !== undefined && !['global', 'local', 'cursor'].includes(constraint.orientation))) return [];
  if (!Array.isArray(context.members) || context.members.length === 0
    || !CAD_OBJECT_GROUP_PIVOT_MODES.includes(context.pivotMode)) return [];
  const seen = new Set<string>(), identity = cadIdentityTransform();
  for (let index = 0; index < context.members.length; index++) {
    const member = context.members[index];
    if (!Object.hasOwn(context.members, index) || !member || typeof member.id !== 'string' || !member.id || seen.has(member.id)) return [];
    seen.add(member.id);
    if (member.transform !== undefined && (!member.transform || ![member.transform.location, member.transform.rotation, member.transform.scale]
      .every(vector => Array.isArray(vector) && vector.length === 3
        && [0, 1, 2].every(axis => Object.hasOwn(vector, axis) && Number.isFinite(vector[axis]))))) return [];
    if (!cadValidTransform(member.transform ?? identity)) return [];
  }
  const resolved=cadResolveTransformReferences(context.members,context.activeId,context.references);
  if (!resolved || (context.pivotMode === 'cursor' && !cadValid3dCursorPosition(context.cursorPosition))) return [];
  // Guide visibility has no native batch-submission size limit.
  let pivot: XYZ = cadCopyTransform(resolved.active?.transform).location;
  if (context.pivotMode === 'cursor') pivot = context.cursorPosition!;
  if (context.pivotMode === 'median'||context.pivotMode==='active'&&!resolved.active||context.pivotMode==='individual'&&context.references!==undefined) {
    const sum = [0, 0, 0];
    for (const member of context.members) for (let axis = 0; axis < 3; axis++) sum[axis]! += (member.transform ?? identity).location[axis]!;
    pivot = sum.map(value => value/context.members.length) as [number, number, number];
  }
  if (context.pivotMode === 'bounds') {
    const minimum = [Infinity, Infinity, Infinity], maximum = [-Infinity, -Infinity, -Infinity];
    for (const member of context.members) for (let axis = 0; axis < 3; axis++) {
      const value = (member.transform ?? identity).location[axis]!;
      minimum[axis] = Math.min(minimum[axis]!, value); maximum[axis] = Math.max(maximum[axis]!, value);
    }
    pivot = minimum.map((value, axis) => (value+maximum[axis]!)/2) as [number, number, number];
  }
  const orientation = cadTransformConstraintOrientation(constraint);
  if (orientation === 'cursor' && !cadValid3dCursorRotation(context.cursorRotation)) return [];
  const axes = (['x', 'y', 'z'] as const).filter(axis => constraint.plane ? axis !== constraint.axis : axis === constraint.axis);
  if (orientation === 'local' && context.members.length > 1) {
    const highlighted=context.members.some(member=>member.id===context.activeId)?context.activeId
      :context.references!==undefined?context.members[0]!.id:'';
    return context.members.flatMap(member => {
      const original = cadCopyTransform(member.transform);
      return axes.map(axis => ({origin: [...original.location] as XYZ,
        direction: direction(axis, original.rotation), axis, active: member.id === highlighted}));
    });
  }
  const rotation = orientation === 'cursor' ? context.cursorRotation!
    : orientation === 'local' ? cadCopyTransform(resolved.orientation?.transform).rotation : [0, 0, 0];
  return axes.map(axis => ({origin: [...pivot] as XYZ, direction: direction(axis, rotation), axis, active: true}));
}
