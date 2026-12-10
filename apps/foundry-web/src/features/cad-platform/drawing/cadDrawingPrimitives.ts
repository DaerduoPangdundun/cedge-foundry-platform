import type {CadDrawingEntity} from './cadDrawingDocument';
import {cadDrawingPathEdges} from './cadDrawingPath';

/** Transient analytic cutting primitives; never persisted or assigned new identities. */
export function* cadDrawingPrimitives(entity:CadDrawingEntity):Generator<Exclude<CadDrawingEntity,{kind:'point'|'path'|'text'|'region'}>,void,unknown>{
 if(entity.kind==='point'||entity.kind==='text'||entity.kind==='region')return;
 if(entity.kind!=='path'){yield entity;return;}
 const identity={id:entity.id,layerId:entity.layerId,...(entity.name!==undefined?{name:entity.name}:{}),...(entity.sourceRef?{sourceRef:entity.sourceRef}:{}),...(entity.sourceRefs?{sourceRefs:entity.sourceRefs}:{})};
 for(const edge of cadDrawingPathEdges(entity))yield edge.arc?{...identity,kind:'arc',...edge.arc}:{...identity,kind:'line',start:edge.start,end:edge.end};
}
