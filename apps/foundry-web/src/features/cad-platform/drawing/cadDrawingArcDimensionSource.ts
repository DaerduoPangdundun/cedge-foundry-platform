import type {CadDrawingEntity} from './cadDrawingDocument';
import type {CadDrawingArcGeometry} from './cadDrawingArc';
import {cadDrawingPathEdge} from './cadDrawingPath';

/** Resolve the authored feature measured by an arc annotation. Path callers
 * provide an explicit edge identity in the document's drawing coordinates. */
export function cadDrawingArcDimensionSource(entity:CadDrawingEntity,edgeIndex?:number):CadDrawingArcGeometry{
 if(entity.kind==='arc'&&edgeIndex===undefined)return entity;
 if(entity.kind==='path'&&Number.isInteger(edgeIndex)&&edgeIndex!==undefined){
  const edge=cadDrawingPathEdge(entity,edgeIndex);
  if(!edge.arc)throw Error('Arc annotations require a curved path edge');
  return edge.arc;
 }
 throw Error('Arc annotations require a standalone arc or an explicit curved path edge');
}
