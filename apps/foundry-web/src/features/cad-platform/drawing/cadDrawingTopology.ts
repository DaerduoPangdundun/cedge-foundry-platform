import {cadDrawingRemapArcDimensionRange} from './cadDrawingDimensionRangeRemap';
import {cadDrawingTopologyArcInsertion} from './cadDrawingTopologyInsertPrecision';
import {
  cadDrawingValidatePoint, cadValidateDrawingDocument,
  type CadDrawingDocument, type CadDrawingEntity, type CadDrawingPoint,
} from './cadDrawingDocument';

export type CadDrawingTopologyResult = { document: CadDrawingDocument; retiredDimensionIds: string[]; entityId:string; vertexMappings:(number|null)[]; insertedVertexIndices:number[] };
type EditablePath = Extract<CadDrawingEntity, { kind: 'line' | 'polyline' | 'path' }>;
function target(input: CadDrawingDocument, entityId: string): { document: CadDrawingDocument; entity: EditablePath; points: CadDrawingPoint[]; closed: boolean } {
  const document = cadValidateDrawingDocument(input), entity = document.entities.find(entity => entity.id === entityId);
  if (!entity || entity.kind !== 'line' && entity.kind !== 'polyline' && entity.kind !== 'path') throw Error('Topology editing requires a line or polyline');
  const layer = document.layers.find(layer => layer.id === entity.layerId)!;
  if (!layer.visible || layer.locked) throw Error('Topology editing requires a visible unlocked layer');
  return { document, entity, points: entity.kind === 'line' ? [entity.start, entity.end] : entity.points, closed: entity.kind !== 'line' && entity.closed };
}
function indexInRange(index: number, count: number) {
  if (!Number.isInteger(index) || index < 0 || index >= count) throw Error('Invalid drawing vertex or edge index');
}

/** Preserve dimensions only on unchanged directed edges. A new adjacency is a new edge,
 * even if its length happens to match a removed edge; no dimension silently changes meaning.
 * vertexOrigins maps each resulting vertex to its old vertex index, or null for an insertion.
 */
function commitTopology(document: CadDrawingDocument, old: EditablePath, next: EditablePath, vertexOrigins: readonly (number | null)[], splitEdgeIndex?: number): CadDrawingTopologyResult {
  const oldCount = old.kind === 'line' ? 2 : old.points.length;
  const oldClosed = old.kind !== 'line' && old.closed;
  const nextCount = next.kind === 'line' ? 2 : next.points.length;
  const nextClosed = next.kind !== 'line' && next.closed;
  const oldEdges = new Map<string, number>();
  for (let edge = 0; edge < oldCount - (oldClosed ? 0 : 1); edge++) oldEdges.set(`${edge}:${(edge + 1) % oldCount}`, edge);
  const edgeMap = new Map<number, number>();
  for (let edge = 0; edge < nextCount - (nextClosed ? 0 : 1); edge++) {
    const start = vertexOrigins[edge], end = vertexOrigins[(edge + 1) % nextCount];
    if (start === null || end === null) continue;
    const oldIndex = oldEdges.get(`${start}:${end}`);
    if (oldIndex !== undefined) edgeMap.set(oldIndex, edge);
  }
  const vertexMap = new Map<number, number>(); vertexOrigins.forEach((origin, index) => { if (origin !== null) vertexMap.set(origin, index); });
  const retiredDimensionIds: string[] = [];
  const dimensions = document.dimensions.flatMap(dimension => {
    if (dimension.entityId !== old.id) return [dimension];
    if (dimension.kind === 'angle') {
      const nextVertex = vertexMap.get(dimension.vertexIndex!) ?? -1;
      if (next.kind === 'line' || nextVertex < 0 || !nextClosed && (nextVertex === 0 || nextVertex === nextCount - 1)) { retiredDimensionIds.push(dimension.id); return []; }
      return [{ ...dimension, vertexIndex: nextVertex }];
    }
    if ((dimension.kind === 'arc-length' || dimension.kind === 'arc-sweep') && old.kind === 'path' && next.kind === 'path') {
      const mapped = cadDrawingRemapArcDimensionRange(dimension, old, next, index => {
        if (index === splitEdgeIndex) return [index, index + 1];
        const edge = edgeMap.get(index);
        return edge === undefined ? undefined : [edge];
      });
      if (mapped) return [mapped];
      retiredDimensionIds.push(dimension.id);
      return [];
    }
    const nextEdge = edgeMap.get(dimension.edgeIndex ?? 0);
    if (nextEdge === undefined) { retiredDimensionIds.push(dimension.id); return []; }
    return [{ ...dimension, ...(dimension.edgeIndex !== undefined || nextEdge !== 0 ? { edgeIndex: nextEdge } : {}) }];
  });
  return {
    document: cadValidateDrawingDocument({ ...document, entities: document.entities.map(entity => entity.id === old.id ? next : entity), dimensions }),
    retiredDimensionIds, entityId:old.id,vertexMappings:Array.from({length:oldCount},(_,i)=>vertexMap.get(i)??null),insertedVertexIndices:vertexOrigins.flatMap((origin,i)=>origin===null?[i]:[]),
  };
}

/** Move one endpoint/vertex without changing edge identity or linked dimension IDs. */
export function cadDrawingMoveVertex(input: CadDrawingDocument, entityId: string, index: number, point: CadDrawingPoint): CadDrawingTopologyResult {
  const { document, entity, points } = target(input, entityId); indexInRange(index, points.length);
  const position = cadDrawingValidatePoint(point);
  const changed = points.map((point, i) => i === index ? position : point);
  const next: EditablePath = entity.kind === 'line' ? { ...entity, start: changed[0]!, end: changed[1]! } : { ...entity, points: changed };
  return { document: cadValidateDrawingDocument({ ...document, entities: document.entities.map(item => item.id === entityId ? next : item) }), retiredDimensionIds: [],entityId,vertexMappings:points.map((_,i)=>i),insertedVertexIndices:[] };
}

/** Split an edge at a supplied point (or its midpoint). Splitting a line creates an open polyline. */
export function cadDrawingInsertVertex(input: CadDrawingDocument, entityId: string, edgeIndex: number, point?: CadDrawingPoint): CadDrawingTopologyResult {
  const { document, entity, points, closed } = target(input, entityId);
  indexInRange(edgeIndex, points.length - (closed ? 0 : 1));
  const start = points[edgeIndex]!, end = points[(edgeIndex + 1) % points.length]!;
  let splitBulges:number[]|undefined,position:CadDrawingPoint;
  if(entity.kind==='path'&&entity.bulges[edgeIndex]!==0){
    const insertion=cadDrawingTopologyArcInsertion(start,end,entity.bulges[edgeIndex]!,point===undefined?undefined:cadDrawingValidatePoint(point));position=cadDrawingValidatePoint(insertion.point);splitBulges=insertion.bulges;
  }else{position=cadDrawingValidatePoint(point??[start[0]+(end[0]-start[0])/2,start[1]+(end[1]-start[1])/2]);if(entity.kind==='path')splitBulges=[0,0];}
  const changed = [...points.slice(0, edgeIndex + 1), position, ...points.slice(edgeIndex + 1)];
  const origins: (number | null)[] = points.map((_, index) => index); origins.splice(edgeIndex + 1, 0, null);
  return commitTopology(document, entity, { id: entity.id, layerId: entity.layerId, ...(entity.name !== undefined ? { name: entity.name } : {}), ...(entity.sourceRef ? { sourceRef: entity.sourceRef } : {}), ...(entity.sourceRefs ? { sourceRefs: entity.sourceRefs } : {}), kind: entity.kind==='path'?'path':'polyline', closed, points: changed,...(entity.kind==='path'?{bulges:[...entity.bulges.slice(0,edgeIndex),...splitBulges!,...entity.bulges.slice(edgeIndex+1)],...(entity.constantWidth!==undefined?{constantWidth:entity.constantWidth}:{})}:{}) } as EditablePath, origins, entity.kind === 'path' ? edgeIndex : undefined);
}

/** Remove a polyline vertex and retire both incident old edges' dimensions. */
export function cadDrawingRemoveVertex(input: CadDrawingDocument, entityId: string, index: number): CadDrawingTopologyResult {
  const { document, entity, points } = target(input, entityId);
  if (entity.kind !== 'polyline'&&entity.kind !== 'path') throw Error('Removing a vertex requires a polyline');
  indexInRange(index, points.length);
  const origins=points.map((_,i)=>i).filter(i=>i!==index),changed=points.filter((_,i)=>i!==index);
  const bulges=entity.kind==='path'?Array.from({length:changed.length-(entity.closed?0:1)},(_,i)=>{const a=origins[i]!,b=origins[(i+1)%origins.length]!;return b===(a+1)%points.length?entity.bulges[a]!:0;}):undefined;
  return commitTopology(document, entity, { ...entity, points: changed,...(entity.kind==='path'?{bulges:bulges!}:{}) },origins);
}

/** Opening retires only the closing edge's dimensions. Explicitly closing an
 * open chain with an exact repeated endpoint restores that existing final edge
 * as the closing edge, keeping every dimension index and measurement intact.
 */
export function cadDrawingSetClosed(input: CadDrawingDocument, entityId: string, closed: boolean): CadDrawingTopologyResult {
  const { document, entity, points } = target(input, entityId);
  if (entity.kind !== 'polyline'&&entity.kind !== 'path' || typeof closed !== 'boolean') throw Error('Opening or closing requires a polyline and boolean state');
  if (closed && !entity.closed && points[0]![0] === points[points.length - 1]![0] && points[0]![1] === points[points.length - 1]![1]) {
    const next = { ...entity, closed: true, points: points.slice(0, -1) };
    return { document: cadValidateDrawingDocument({ ...document, entities: document.entities.map(item => item.id === entityId ? next : item) }), retiredDimensionIds: [],entityId,vertexMappings:points.map((_,i)=>i===points.length-1?0:i),insertedVertexIndices:[] };
  }
  return commitTopology(document, entity, { ...entity, closed,...(entity.kind==='path'?{bulges:closed===entity.closed?entity.bulges:closed?[...entity.bulges,0]:entity.bulges.slice(0,-1)}:{}) }, points.map((_, index) => index));
}
