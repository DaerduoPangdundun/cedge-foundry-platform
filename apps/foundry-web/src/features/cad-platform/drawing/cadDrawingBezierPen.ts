import {cadDrawingLimits, cadDrawingValidatePoint, type CadDrawingPoint as Point} from './cadDrawingDocument';
import {cadDrawingBezierChainShape} from './cadDrawingBezier';
import {cadDrawingRecalculateBezierHandles, type CadDrawingBezierHandleType, type CadDrawingBezierHandleTypes} from './cadDrawingBezierHandles';
import type {CadDrawingSplineShape} from './cadDrawingGeometry';

export type CadDrawingBezierPenNode = {
  anchor: Point;
  left: Point;
  right: Point;
  leftType: CadDrawingBezierHandleType;
  rightType: CadDrawingBezierHandleType;
};
export type CadDrawingBezierPenDraft = {nodes: readonly CadDrawingBezierPenNode[]; closed: boolean};
export type CadDrawingBezierPenModifiers = {free: boolean; adjacent: boolean; entire: boolean; lock: boolean};
export type CadDrawingBezierPenGesture = {
  kind: 'append' | 'move' | 'close' | 'handle';
  side: 'left' | 'right';
  before: CadDrawingBezierPenDraft;
  draft: CadDrawingBezierPenDraft;
  index: number;
  press: Point;
  previous: Point;
  dragging: boolean;
  linked: boolean;
  modifiers: CadDrawingBezierPenModifiers;
  lockedDirection?: Point;
};

export const cadDrawingEmptyBezierPen = (): CadDrawingBezierPenDraft => ({nodes: [], closed: false});

function point(value: Point): Point {
  return Object.freeze(cadDrawingValidatePoint(value)) as Point;
}

function node(value: CadDrawingBezierPenNode): CadDrawingBezierPenNode {
  return Object.freeze({...value, anchor: point(value.anchor), left: point(value.left), right: point(value.right)});
}

function shifted(value: Point, delta: Point): Point {
  return point([value[0] + delta[0], value[1] + delta[1]]);
}

function opposite(anchor: Point, source: Point, previous: Point, mirror: boolean): Point {
  const dx = source[0] - anchor[0], dy = source[1] - anchor[1];
  if (mirror) return point([anchor[0] - dx, anchor[1] - dy]);
  const length = Math.hypot(dx, dy);
  if (length === 0) return previous;
  const retainedLength = Math.hypot(previous[0] - anchor[0], previous[1] - anchor[1]);
  return point([anchor[0] - dx / length * retainedLength, anchor[1] - dy / length * retainedLength]);
}

function replace(draft: CadDrawingBezierPenDraft, index: number, value: CadDrawingBezierPenNode): CadDrawingBezierPenDraft {
  const nodes = [...draft.nodes];
  nodes[index] = node(value);
  return {nodes: Object.freeze(nodes), closed: draft.closed};
}

/** Draft nodes retain both endpoint handles while their visible spans are assembled. */
export function cadDrawingBezierPenShape(draft: CadDrawingBezierPenDraft): CadDrawingSplineShape | null {
  if (draft.nodes.length < 2) return null;
  const segments = draft.closed ? draft.nodes.length : draft.nodes.length - 1;
  if (segments * 3 + 1 > cadDrawingLimits.vertices) throw Error('Bezier pen exceeds the control budget');
  const controls: Point[] = [[...draft.nodes[0]!.anchor]];
  for (let index = 0; index < segments; index++) {
    const before = draft.nodes[index]!, after = draft.nodes[(index + 1) % draft.nodes.length]!;
    controls.push([...before.right], [...after.left], [...after.anchor]);
  }
  const bezierHandles: CadDrawingBezierHandleTypes[] = draft.nodes.map((value, index) => ({
    left: value.leftType, right: value.rightType,
    ...(!draft.closed && index === 0 ? {leftPoint: [...value.left] as Point} : {}),
    ...(!draft.closed && index === draft.nodes.length - 1 ? {rightPoint: [...value.right] as Point} : {}),
  }));
  const shape = {...cadDrawingBezierChainShape(controls), closed: draft.closed, bezierHandles};
  return cadDrawingRecalculateBezierHandles(shape);
}

function resolved(draft: CadDrawingBezierPenDraft): CadDrawingBezierPenDraft {
  const shape = cadDrawingBezierPenShape(draft);
  if (!shape) return draft;
  const nodes = draft.nodes.map((value, index) => {
    const anchor = point([...shape.controlPoints[index * 3]!]);
    const leftIndex = index > 0 ? index * 3 - 1 : draft.closed ? shape.controlPoints.length - 2 : undefined;
    const rightIndex = index * 3 + 1 < shape.controlPoints.length ? index * 3 + 1 : undefined;
    let left = leftIndex === undefined ? value.left : point([...shape.controlPoints[leftIndex]!]);
    let right = rightIndex === undefined ? value.right : point([...shape.controlPoints[rightIndex]!]);
    if (leftIndex === undefined && (value.leftType === 'vector' || value.leftType === 'auto')) left = opposite(anchor, right, left, true);
    if (rightIndex === undefined && (value.rightType === 'vector' || value.rightType === 'auto')) right = opposite(anchor, left, right, true);
    return node({...value, anchor, left, right});
  });
  return {...draft, nodes: Object.freeze(nodes)};
}

export function cadDrawingBezierPenAppend(draft: CadDrawingBezierPenDraft, anchor: Point): CadDrawingBezierPenDraft {
  if (draft.closed) throw Error('Finish the closed Bezier curve before adding another node');
  const position = point(anchor);
  const next = {...draft, nodes: Object.freeze([...draft.nodes, node({anchor: position, left: position, right: position, leftType: 'vector', rightType: 'vector'})])};
  return resolved(next);
}

export function cadDrawingBezierPenClose(draft: CadDrawingBezierPenDraft): CadDrawingBezierPenDraft {
  if (draft.nodes.length < 2) throw Error('A Bezier curve needs two nodes before it can close');
  const next = {...draft, closed: true};
  return resolved(next);
}

export function cadDrawingBezierPenBegin(
  draft: CadDrawingBezierPenDraft,
  anchor: Point,
  kind: CadDrawingBezierPenGesture['kind'],
  modifiers: CadDrawingBezierPenModifiers,
  side: 'left' | 'right' = 'right',
): CadDrawingBezierPenGesture {
  const position = point(anchor);
  const next = kind === 'append' ? cadDrawingBezierPenAppend(draft, position) : draft;
  const index = kind === 'close' ? 0 : next.nodes.length - 1;
  if (!next.nodes[index]) throw Error('Select a Bezier pen node');
  return {kind, side, before: draft, draft: next, index, press: position, previous: position, dragging: false, linked: kind === 'append', modifiers};
}

export function cadDrawingBezierPenModifiers(
  gesture: CadDrawingBezierPenGesture,
  modifiers: CadDrawingBezierPenModifiers,
): CadDrawingBezierPenGesture {
  const current = gesture.draft.nodes[gesture.index]!;
  const side = gesture.side, other = side === 'left' ? 'right' : 'left';
  let draft = gesture.draft;
  if (gesture.dragging && (gesture.kind === 'append' || gesture.kind === 'handle') && gesture.modifiers.free !== modifiers.free) {
    draft = replace(draft, gesture.index, {...current,
      [other]: modifiers.free ? current[other] : opposite(current.anchor, current[side], current[other], false),
      leftType: modifiers.free ? 'free' : 'aligned', rightType: modifiers.free ? 'free' : 'aligned'});
  }
  const dx = current[side][0] - current.anchor[0], dy = current[side][1] - current.anchor[1];
  const lockedDirection = modifiers.lock && !gesture.modifiers.lock && Math.hypot(dx, dy) > 0
    ? [dx / Math.hypot(dx, dy), dy / Math.hypot(dx, dy)] as Point
    : modifiers.lock ? gesture.lockedDirection : undefined;
  return {...gesture, draft, modifiers, lockedDirection};
}

export function cadDrawingBezierPenMove(
  gesture: CadDrawingBezierPenGesture,
  pointer: Point,
  dragging: boolean,
): CadDrawingBezierPenGesture {
  const position = point(pointer);
  if (!gesture.dragging && !dragging) return {...gesture, previous: position};
  let draft = gesture.draft;
  let current = draft.nodes[gesture.index]!;
  const starting = !gesture.dragging;
  if (starting && gesture.kind === 'append') {
    current = {...current, left: current.anchor, right: current.anchor,
      leftType: gesture.modifiers.free ? 'free' : 'aligned', rightType: gesture.modifiers.free ? 'free' : 'aligned'};
    draft = replace(draft, gesture.index, current);
  }
  if (starting && gesture.kind === 'handle') {
    const mode = gesture.side === 'left' ? 'leftType' : 'rightType';
    current = {...current, [mode]: current[mode] === 'vector' ? 'free' : current[mode] === 'auto' ? 'aligned' : current[mode]};
    draft = replace(draft, gesture.index, current);
  }
  const previous = starting ? gesture.press : gesture.previous;
  const delta: Point = [position[0] - previous[0], position[1] - previous[1]];
  let lockedDirection = gesture.lockedDirection;
  if (gesture.modifiers.adjacent && gesture.index > 0) {
    const index = gesture.index - 1, adjacent = draft.nodes[index]!, right = shifted(adjacent.right, delta);
    draft = replace(draft, index, {...adjacent, right, rightType: adjacent.rightType === 'auto' ? 'aligned' : adjacent.rightType === 'vector' ? 'free' : adjacent.rightType,
      left: adjacent.leftType === 'aligned' ? opposite(adjacent.anchor, right, adjacent.left, false) : adjacent.left});
  } else if (gesture.modifiers.entire || gesture.kind === 'move' || gesture.kind === 'close') {
    draft = replace(draft, gesture.index, {...current, anchor: shifted(current.anchor, delta), left: shifted(current.left, delta), right: shifted(current.right, delta)});
  } else if (!gesture.modifiers.adjacent) {
    const side = gesture.side, other = side === 'left' ? 'right' : 'left';
    let handle = shifted(current[side], delta);
    if (gesture.modifiers.lock) {
      const dx = handle[0] - current.anchor[0], dy = handle[1] - current.anchor[1], length = Math.hypot(dx, dy);
      if (!lockedDirection && length > 0) lockedDirection = [dx / length, dy / length];
      if (lockedDirection) handle = point([current.anchor[0] + lockedDirection[0] * length, current.anchor[1] + lockedDirection[1] * length]);
    }
    const alignOther = !gesture.modifiers.free && (gesture.linked || current[other === 'left' ? 'leftType' : 'rightType'] === 'aligned');
    draft = replace(draft, gesture.index, {...current, [side]: handle,
      [other]: alignOther ? opposite(current.anchor, handle, current[other], gesture.linked) : current[other]});
  }
  return {...gesture, draft: resolved(draft), previous: position, dragging: true, lockedDirection};
}

export function cadDrawingBezierPenFinish(gesture: CadDrawingBezierPenGesture): CadDrawingBezierPenDraft {
  return gesture.kind === 'close' && !gesture.dragging ? cadDrawingBezierPenClose(gesture.draft) : gesture.draft;
}
