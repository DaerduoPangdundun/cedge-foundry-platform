import type {CadDrawingDimension, CadDrawingEntity} from './cadDrawingDocument';
import {cadDrawingArcDimensionRange, cadDrawingPathDimensionEdgeIndices} from './cadDrawingArcDimensionRange';

type Path = Extract<CadDrawingEntity, {kind: 'path'}>;
type Source = Path | Extract<CadDrawingEntity, {kind: 'arc'}>;

/** The caller certifies coverage of any many-to-one edge mapping. A mapped
 * merged edge must not extend the original measured interval. Explicit reverse
 * orientation resolves closed-cycle cases whose index order is ambiguous. */
export function cadDrawingRemapArcDimensionRange(
  dimension: CadDrawingDimension,
  source: Source,
  target: Path,
  mapEdge: (oldIndex: number) => readonly number[] | undefined,
  options: {reversed?: boolean} = {},
): CadDrawingDimension | undefined {
  if (dimension.kind !== 'arc-length' && dimension.kind !== 'arc-sweep') return undefined;
  const indices = source.kind === 'arc' ? [0] : cadDrawingPathDimensionEdgeIndices(source, dimension.edgeIndex, dimension.edgeCount);
  const mapped: number[] = [];
  for (const index of indices) {
    const pieces = mapEdge(index);
    if (!pieces?.length) return undefined;
    for (const piece of pieces) mapped.push(piece);
  }
  if (options.reversed) mapped.reverse();
  const unique: number[] = [];
  for (const index of mapped) {
    if (!Number.isInteger(index) || index < 0 || index >= target.bulges.length) return undefined;
    if (unique[unique.length - 1] !== index) unique.push(index);
  }
  if (source.kind === 'path' && source.closed && target.closed
    && indices.length === source.bulges.length && unique.length > 1
    && unique[0] === unique[unique.length - 1]) unique.pop();
  if (!unique.length || unique.length > target.bulges.length) return undefined;
  const seen = new Set<number>();
  for (let position = 0; position < unique.length; position++) {
    const index = unique[position]!;
    if (seen.has(index)) return undefined;
    seen.add(index);
    if (position && index !== (unique[position - 1]! + 1) % target.bulges.length) return undefined;
    if (position && !target.closed && index === 0) return undefined;
  }
  try {
    const geometry = cadDrawingArcDimensionRange(target, unique[0], unique.length);
    if (dimension.kind === 'arc-sweep' && (!geometry.uniformDirection || geometry.signedRadians === 0)) return undefined;
  } catch {
    return undefined;
  }
  const {edgeCount: oldCount, ...rest} = dimension;
  return {...rest, entityId: target.id, edgeIndex: unique[0]!, ...(unique.length > 1 || oldCount !== undefined ? {edgeCount: unique.length} : {})};
}
