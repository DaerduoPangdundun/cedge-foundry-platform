import {cadDrawingLimits,cadDrawingValidatePoint,cadValidateDrawingDocument,cadValidateDrawingEntity,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingEditableSelection} from './cadDrawingSelection';

export type CadDrawingExtrudeEndpoint='start'|'end';
/** A preview has no document/layer authority. Callers must gate its use with the
 * live editable selection; the document operation below repeats that check.
 * Existing segments keep their direction, identity and exact vertex values.
 */
export function cadDrawingExtrudedEntity(entity:CadDrawingEntity,endpoint:CadDrawingExtrudeEndpoint,point:CadDrawingPoint):CadDrawingEntity{
 if(endpoint!=='start'&&endpoint!=='end')throw Error('Choose the start or end endpoint to extrude');
 if(entity.kind!=='line'&&((entity.kind!=='polyline'&&entity.kind!=='path')||entity.closed!==false))throw Error('Endpoint extrusion requires a line or open polyline');
 const nextPoint=cadDrawingValidatePoint(point),original=entity.kind==='line'?[entity.start,entity.end]:entity.points;
 if(!Array.isArray(original)||original.length<2)throw Error('Invalid source path vertices');
 if(original.length>=cadDrawingLimits.vertices)throw Error('Extruded path exceeds the drawing vertex budget');
 const active=cadDrawingValidatePoint(original[endpoint==='start'?0:original.length-1]),opposite=cadDrawingValidatePoint(original[endpoint==='start'?original.length-1:0]);
 if(Math.hypot(nextPoint[0]-active[0],nextPoint[1]-active[1])<=1e-9)throw Error('The new segment must exceed 1e-9 metres');
 if(Math.hypot(nextPoint[0]-opposite[0],nextPoint[1]-opposite[1])<=1e-9)throw Error('Use Close contour explicitly to connect the opposite endpoint');
 const points:CadDrawingPoint[]=[];
 if(endpoint==='start')points.push(nextPoint);
 // Avoid function-argument spreading at the full 100000-vertex document limit.
 for(const vertex of original)points.push(vertex);
 if(endpoint==='end')points.push(nextPoint);
 if(entity.kind==='polyline'||entity.kind==='path')return cadValidateDrawingEntity({...entity,points,closed:false,...(entity.kind==='path'?{bulges:endpoint==='start'?[0,...entity.bulges]:[...entity.bulges,0]}:{})});
 const {start:_start,end:_end,kind:_kind,...common}=entity;
 return cadValidateDrawingEntity({...common,kind:'polyline',points,closed:false});
}

/** Commit one same-identity open path with an added endpoint segment. Original
 * edge dimensions are remapped without retirement or a change of normal side.
 * Document validation is the final atomic publication boundary, not a native job.
 */
export function cadDrawingExtrudeEndpoint(input:CadDrawingDocument,id:string,endpoint:CadDrawingExtrudeEndpoint,point:CadDrawingPoint):CadDrawingDocument{
 const document=cadValidateDrawingDocument(input),entity=cadDrawingEditableSelection(document,[id])[0]!;
 const vertices=document.entities.reduce((sum,item)=>sum+((item.kind==='polyline'||item.kind==='path')?item.points.length:item.kind==='line'?2:1),0);
 if(vertices+1>cadDrawingLimits.vertices)throw Error('Extrusion exceeds the total drawing vertex budget');
 const next=cadDrawingExtrudedEntity(entity,endpoint,point);
 const dimensions=document.dimensions.map(dimension=>dimension.entityId===id?dimension.kind==='angle'?{...dimension,vertexIndex:dimension.vertexIndex!+(endpoint==='start'?1:0)}:{...dimension,edgeIndex:(dimension.edgeIndex??0)+(endpoint==='start'?1:0)}:dimension);
 return cadValidateDrawingDocument({...document,entities:document.entities.map(item=>item.id===id?next:item),dimensions});
}
