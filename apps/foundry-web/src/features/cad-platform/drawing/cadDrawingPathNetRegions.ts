import type {CadDrawingDocument,CadDrawingEntity} from './cadDrawingDocument';
import type {CadDrawingNetRegionsOptions,CadDrawingNetRegionsReport} from './cadDrawingNetRegions';
import {cadDrawingBoundaryReportTask} from './cadDrawingBoundaryReport';

/** Closed-entity report semantics, with analytic mixed paths routed through the curve engine. */
export function* cadDrawingPathNetRegionsTask(document:CadDrawingDocument,options:CadDrawingNetRegionsOptions):Generator<void,CadDrawingNetRegionsReport,unknown>{
 const includeHidden=options.includeHidden??false,entities=new Map(document.entities.map(e=>[e.id,e])),layers=new Map(document.layers.map(l=>[l.id,l]));
 const closed=(entity:CadDrawingEntity)=>entity.kind==='circle'||(entity.kind==='polyline'||entity.kind==='path')&&entity.closed;
 const candidates:CadDrawingEntity[]=[];let excludedHiddenCount=0,excludedOpenCount=0;
 if(options.scope==='selection'){
  if(!Array.isArray(options.selectedIds)||!options.selectedIds.length)throw Error('Net regions require selected closed contours');const seen=new Set<string>();
  for(const id of options.selectedIds){const entity=entities.get(id);if(typeof id!=='string'||seen.has(id)||!entity)throw Error('Selected contour identities must be distinct and exist');seen.add(id);if(!includeHidden&&!layers.get(entity.layerId)!.visible)throw Error('Explicitly include hidden selection');if(!closed(entity))throw Error('Every selected entity must be a closed contour');candidates.push(entity);yield;}
 }else for(const entity of document.entities){if(entity.kind==='point'||entity.kind==='text'||entity.kind==='region')continue;if(!includeHidden&&!layers.get(entity.layerId)!.visible)excludedHiddenCount++;else if(!closed(entity))excludedOpenCount++;else candidates.push(entity);yield;}
 const report=yield* cadDrawingBoundaryReportTask({...document,entities:candidates,dimensions:[]},{scope:'all',includeHidden:true});
 const boundaryToEntity=new Map(report.contours.map(c=>[c.id,c.entityIds[0]!]));
 const contours:CadDrawingNetRegionsReport['contours']=report.contours.map(c=>{
  const entity=entities.get(c.entityIds[0]!)!,layer=layers.get(entity.layerId)!;
  if(entity.kind!=='circle'&&entity.kind!=='polyline'&&entity.kind!=='path')throw Error('Expected a closed analytic entity');
  return{entityId:entity.id,layerId:entity.layerId,layerName:layer.name,kind:entity.kind,...(entity.name!==undefined?{name:entity.name}:{}),parentId:c.parentId===null?null:boundaryToEntity.get(c.parentId)!,depth:c.depth,role:c.role,area:c.area,perimeter:c.perimeter,sign:c.sign,...(entity.sourceRef?{sourceRef:entity.sourceRef}:{}),...(entity.sourceRefs?{sourceRefs:entity.sourceRefs}:{})};
 });
 return{scope:options.scope,includeHidden,contours,netArea:report.netArea,positiveArea:report.positiveArea,holeArea:report.holeArea,boundaryLength:report.boundaryLength,rootCount:report.rootCount,holeCount:report.holeCount,islandCount:report.islandCount,excludedOpenCount,excludedHiddenCount,originMetres:report.originMetres,...(report.sourceCopy?{sourceCopy:report.sourceCopy}:{})};
}
