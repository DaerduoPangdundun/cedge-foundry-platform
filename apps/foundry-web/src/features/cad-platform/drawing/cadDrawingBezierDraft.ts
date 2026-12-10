import {cadDrawingValidatePoint, type CadDrawingPoint as Point} from './cadDrawingDocument';
import type {CadDrawingSplineShape} from './cadDrawingGeometry';
import {cadDrawingBezierChainShape, cadDrawingAppendBezierNode} from './cadDrawingBezier';
import {cadDrawingBezierPenShape, type CadDrawingBezierPenDraft, type CadDrawingBezierPenNode} from './cadDrawingBezierPen';

export type CadDrawingBezierDraft = {points: readonly Point[]; extending: boolean; pen?: CadDrawingBezierPenDraft};
type PenDelta = {
  removed: readonly CadDrawingBezierPenNode[];
  added: readonly CadDrawingBezierPenNode[];
  beforeClosed: boolean;
  afterClosed: boolean;
  beforePresent: boolean;
};
type Delta = {removed: readonly Point[]; added: readonly Point[]; beforeExtending: boolean; afterExtending: boolean; pen?: PenDelta};
export type CadDrawingBezierDraftHistory = {past: readonly Delta[]; present: CadDrawingBezierDraft; future: readonly Delta[]};

export const cadDrawingEmptyBezierDraft = (): CadDrawingBezierDraftHistory => ({past: [], present: {points: [], extending: false}, future: []});

export function cadDrawingBezierDraftShape(draft: CadDrawingBezierDraft): CadDrawingSplineShape | null {
  if (draft.pen) return cadDrawingBezierPenShape(draft.pen);
  return draft.points.length >= 4 && (draft.points.length - 1) % 3 === 0 ? cadDrawingBezierChainShape(draft.points) : null;
}

function apply(draft: CadDrawingBezierDraft, delta: Delta, reverse = false): CadDrawingBezierDraft {
  const removed = reverse ? delta.added : delta.removed, added = reverse ? delta.removed : delta.added;
  const result: CadDrawingBezierDraft = {
    points: [...draft.points.slice(0, draft.points.length - removed.length), ...added],
    extending: reverse ? delta.beforeExtending : delta.afterExtending,
  };
  if (delta.pen && (!reverse || delta.pen.beforePresent)) {
    const removedNodes = reverse ? delta.pen.added : delta.pen.removed, addedNodes = reverse ? delta.pen.removed : delta.pen.added;
    const current = draft.pen?.nodes ?? [];
    result.pen = {nodes: [...current.slice(0, current.length - removedNodes.length), ...addedNodes], closed: reverse ? delta.pen.beforeClosed : delta.pen.afterClosed};
  }
  return result;
}

function record(history: CadDrawingBezierDraftHistory, removed: readonly Point[], added: readonly Point[], extending: boolean, pen?: PenDelta): CadDrawingBezierDraftHistory {
  const delta: Delta = {removed, added, beforeExtending: history.present.extending, afterExtending: extending, ...(pen ? {pen} : {})};
  return {past: [...history.past, delta], present: apply(history.present, delta), future: []};
}

export function cadDrawingBezierDraftContinue(history: CadDrawingBezierDraftHistory): CadDrawingBezierDraftHistory {
  if (history.present.extending || !cadDrawingBezierDraftShape(history.present)) throw Error('Complete the current Bezier span first');
  return record(history, [], [], true);
}

export function cadDrawingBezierDraftPoint(history: CadDrawingBezierDraftHistory, input: Point): CadDrawingBezierDraftHistory {
  const point = Object.freeze(cadDrawingValidatePoint(input)) as Point, draft = history.present;
  if (draft.extending) {
    const shape = cadDrawingBezierDraftShape(draft)!;
    const entity = cadDrawingAppendBezierNode({...shape, id: 'bezier-draft', layerId: '0'}, 'end', point);
    return record(history, [], entity.controlPoints.slice(-3).map(point => [point[0], point[1]] as Point), false);
  }
  const removed = draft.points.length >= 4 ? [draft.points.at(-1)!] : [];
  const candidate = [...draft.points.slice(0, draft.points.length - removed.length), point];
  if (candidate.length >= 4) cadDrawingBezierChainShape(candidate);
  return record(history, removed, [point], false);
}

function samePoint(a: Point, b: Point): boolean { return a[0] === b[0] && a[1] === b[1]; }
function sameNode(a: CadDrawingBezierPenNode, b: CadDrawingBezierPenNode): boolean {
  return samePoint(a.anchor, b.anchor) && samePoint(a.left, b.left) && samePoint(a.right, b.right) && a.leftType === b.leftType && a.rightType === b.rightType;
}

/** Pen steps use the same reversible tail deltas as precise control placement. */
export function cadDrawingBezierDraftPen(history: CadDrawingBezierDraftHistory, next: CadDrawingBezierPenDraft): CadDrawingBezierDraftHistory {
  const shape = cadDrawingBezierPenShape(next);
  const points = shape ? shape.controlPoints.map(p => [p[0], p[1]] as Point) : next.nodes.length ? [cadDrawingValidatePoint(next.nodes[0]!.anchor)] : [];
  const before = history.present, nodes = before.pen?.nodes ?? [];
  let pointPrefix = 0, nodePrefix = 0;
  while (pointPrefix < before.points.length && pointPrefix < points.length && samePoint(before.points[pointPrefix]!, points[pointPrefix]!)) pointPrefix++;
  while (nodePrefix < nodes.length && nodePrefix < next.nodes.length && sameNode(nodes[nodePrefix]!, next.nodes[nodePrefix]!)) nodePrefix++;
  if (pointPrefix === before.points.length && pointPrefix === points.length && nodePrefix === nodes.length && nodePrefix === next.nodes.length && before.pen?.closed === next.closed) return history;
  return record(history, before.points.slice(pointPrefix), points.slice(pointPrefix), false, {
    removed: nodes.slice(nodePrefix), added: next.nodes.slice(nodePrefix),
    beforeClosed: before.pen?.closed ?? false, afterClosed: next.closed, beforePresent: before.pen !== undefined,
  });
}

export function cadDrawingBezierDraftHistoryStep(history: CadDrawingBezierDraftHistory, redo = false): CadDrawingBezierDraftHistory {
  const from = redo ? history.future : history.past;
  if (!from.length) return history;
  const delta = from.at(-1)!;
  return redo
    ? {past: [...history.past, delta], present: apply(history.present, delta), future: history.future.slice(0, -1)}
    : {past: history.past.slice(0, -1), present: apply(history.present, delta, true), future: [...history.future, delta]};
}

export function cadDrawingBezierDraftCancelExtension(history: CadDrawingBezierDraftHistory): CadDrawingBezierDraftHistory {
  return history.present.extending ? {...cadDrawingBezierDraftHistoryStep(history), future: []} : cadDrawingEmptyBezierDraft();
}
