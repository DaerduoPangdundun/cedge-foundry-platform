import {cadDrawingLimits} from './cadDrawingDocument';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import type {CadSourceDisplayBinding} from '../source/cadSourceDisplayContracts';
import {createCadQuantityReader,readCadQuantityPins,type CadQuantityPage} from '../native/cadMcpQuantities';
import {cadReadDrawingSourcePolylineGeometry,type CadDrawingSourcePolylineEvidence} from './cadDrawingSourceEvidence';

export type CadDrawingBlockSourceRequest={readonly rootInsertHandle:string;readonly definitionHandle:string;readonly definitionBlockName:string;readonly definitionLayer:string};
export type CadDrawingSourceBlockPolylineEvidence=CadDrawingSourcePolylineEvidence&{readonly rootInsertHandle:string;readonly definitionBlockName:string;readonly sourceInstanceEntityId:string;readonly definitionEntityId:string};
export type CadDrawingBlockSourceEvidenceUnsupported={readonly reason:'missing-evidence'|'nested'|'unsupported-geometry'|'width';readonly message:string};
export type CadDrawingBlockSourceEvidenceResult={readonly evidenceBytes:number;readonly polylines:ReadonlyMap<string,CadDrawingSourceBlockPolylineEvidence>;readonly unsupported:ReadonlyMap<string,CadDrawingBlockSourceEvidenceUnsupported>};
export type LoadCadDrawingBlockSourceEvidenceInput={projectId:string;file:CadProjectDrawing;binding:CadSourceDisplayBinding;requests:readonly CadDrawingBlockSourceRequest[];maximumEvidenceBytes?:number;signal?:AbortSignal;onProgress?:(completed:number,total:number)=>void};
export function cadDrawingBlockSourceKey(rootInsertHandle:string,definitionHandle:string,definitionBlockName:string):string{return JSON.stringify([rootInsertHandle,definitionHandle,definitionBlockName]);}
function fail(message:string):never{throw Error(`Invalid block source evidence: ${message}`);}
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))return fail('expected an evidence object');return value as Record<string,unknown>;}
function text(value:unknown){return typeof value==='string'&&value.length>0&&value.length<=256&&!/[\x00-\x1f\x7f]/u.test(value);}
function id(value:unknown,prefix:string){return typeof value==='string'&&new RegExp(`^${prefix}:[a-f0-9]{32}$`,'u').test(value);}
function view<K,V>(source:Map<K,V>):ReadonlyMap<K,V>{const map=new Map(source);let result:ReadonlyMap<K,V>;result=Object.freeze({get size(){return map.size;},get:(key:K)=>map.get(key),has:(key:K)=>map.has(key),entries:()=>map.entries(),keys:()=>map.keys(),values:()=>map.values(),[Symbol.iterator]:()=>map[Symbol.iterator](),forEach:(callback:(value:V,key:K,map:ReadonlyMap<K,V>)=>void,thisArg?:unknown)=>map.forEach((value,key)=>callback.call(thisArg,value,key,result))});return result;}
function sourceMatches(page:CadQuantityPage,input:LoadCadDrawingBlockSourceEvidenceInput){const s=page.source,b=input.binding,p=readCadQuantityPins(s);if(page.table!=='quantity_primitives'||s.projectId!==input.projectId||s.resourceId!==input.file.resourceId||s.resourceType!=='upload-files'||s.fileId!==input.file.fileId||s.fileName!==input.file.name||s.sourceSha256!==input.file.sha256||p.expectedCatalogSha256!==b.catalogSha256||p.expectedUnitPolicySha256!==b.unitPolicySha256||p.expectedEngineRevision!==b.engineRevision)fail('source identity or authority pins changed');}
export type CadDrawingBlockSourceIdentity={readonly definitionEntityId:string;readonly rootEntityId:string;readonly geometryJson?:string};
/** Common source, definition, units and visibility certificate for individual first-level members. */
export function cadReadDrawingBlockSourceIdentity(row:Record<string,string>,request:CadDrawingBlockSourceRequest,b:CadSourceDisplayBinding,allowMissingGeometry=false):CadDrawingBlockSourceIdentity|CadDrawingBlockSourceEvidenceUnsupported{
 const unsupported=(reason:CadDrawingBlockSourceEvidenceUnsupported['reason'],message:string)=>Object.freeze({reason,message});
 if(row.quantityScope!=='inserted_block_definition_geometry')return unsupported('nested','Only first-level, non-rollup definition geometry has an exact member certificate.');
 let e:Record<string,unknown>;try{e=object(JSON.parse(row.evidenceJson!));}catch{return fail('missing or malformed evidence JSON');}
 if(e.nestingDepth!==0)return unsupported('nested','Native depth zero denotes a first-level member; nested and aggregated rows are unsupported.');
 if(row.handle!==request.definitionHandle||row.definitionName!==request.definitionBlockName||row.containerType!=='layout'||row.containerName?.toLowerCase()!=='model'||row.geometrySource!=='native_recursive_insert_definition_geometry'||row.methodVersion!=='recursive-insert-affine-geometry-v4'||!['insert_definition_length','insert_definition_area'].includes(row.calculation??'')||!id(row.entityId,'cad-expanded-entity')||!id(row.sourceInstanceEntityId,'cad-entity')||!id(row.quantityId,'cad-quantity'))fail('row is not the requested first-level block member');
 if(e.methodVersion!==row.methodVersion||e.sourceDrawingSha256!==b.sourceSha256||e.unitScaleToMeters!==b.scaleToMetres||e.unitSource!==b.unitSource||row.sourceUnitCode!==String(b.unitsCode)||e.nativeRecursiveProjection!==true||!Number.isSafeInteger(e.nativeEntityOrdinal)||Number(e.nativeEntityOrdinal)<0||!Number.isSafeInteger(e.nativeRootInsertOrdinal)||Number(e.nativeRootInsertOrdinal)<0)fail('method, source, ordinal or unit certificate mismatch');
 const geometryFields=['definitionContainerName','definitionContainerType','definitionHandle','definitionEntityType','definitionLayer','geometryJson','geometryCoordinateSpace','geometryPlacementSource'];
 if(e.definitionName!==request.definitionBlockName||e.sourceInstanceEntityId!==row.sourceInstanceEntityId||!id(e.definitionEntityId,'cad-entity')||e.resolvedLayer!==row.layer)fail('definition identity mismatch');
 if(geometryFields.every(field=>!Object.hasOwn(e,field))){if(allowMissingGeometry)return Object.freeze({definitionEntityId:e.definitionEntityId as string,rootEntityId:row.sourceInstanceEntityId!});return unsupported('unsupported-geometry','Original definition geometry evidence is unavailable from this source provider.');}
 if(e.definitionName!==request.definitionBlockName||e.definitionContainerName!==request.definitionBlockName||e.definitionContainerType!=='block'||e.definitionHandle!==request.definitionHandle||e.definitionEntityType!==row.entityType||e.definitionLayer!==request.definitionLayer||e.sourceInstanceEntityId!==row.sourceInstanceEntityId||!id(e.definitionEntityId,'cad-entity')||e.resolvedLayer!==row.layer||e.geometryCoordinateSpace!=='definition_local'||e.geometryPlacementSource!=='scene_insert_hierarchy')fail('definition identity or local coordinate certificate mismatch');
 const visibility=object(e.sourceVisibility);if(visibility.schemaVersion!=='cad-source-visibility-quantity.v2'||!['source_visible','source_hidden','mixed'].includes(String(visibility.status))||visibility.sourcePrimitiveCount!=='1'||typeof visibility.arrayMultiplicity!=='string'||! /^[1-9][0-9]{0,19}$/u.test(visibility.arrayMultiplicity))fail('invalid member visibility certificate');
 if(typeof e.geometryJson!=='string'){if(allowMissingGeometry)return Object.freeze({definitionEntityId:e.definitionEntityId as string,rootEntityId:row.sourceInstanceEntityId!});fail('missing original definition geometry');}
 return Object.freeze({definitionEntityId:e.definitionEntityId as string,rootEntityId:row.sourceInstanceEntityId!,geometryJson:e.geometryJson});
}
export function cadReadDrawingBlockSourceEntry(row:Record<string,string>,request:CadDrawingBlockSourceRequest,b:CadSourceDisplayBinding):CadDrawingSourceBlockPolylineEvidence|CadDrawingBlockSourceEvidenceUnsupported{
 if(row.quantityScope!=='inserted_block_definition_geometry')return Object.freeze({reason:'nested',message:'Only first-level, non-rollup definition geometry has an exact member certificate.'});
 if(row.entityType!=='LWPOLYLINE')return Object.freeze({reason:'unsupported-geometry',message:'Exact block source import supports original LWPOLYLINE members only.'});
 const identity=cadReadDrawingBlockSourceIdentity(row,request,b);if('reason' in identity)return identity;
 const geometry=cadReadDrawingSourcePolylineGeometry(identity.geometryJson);if('reason' in geometry)return geometry;
 return Object.freeze({...geometry,handle:request.definitionHandle,entityId:row.entityId!,layer:request.definitionLayer,scaleToMetres:b.scaleToMetres,unitSource:b.unitSource,quantityIds:Object.freeze([row.quantityId!]),rootInsertHandle:request.rootInsertHandle,definitionBlockName:request.definitionBlockName,sourceInstanceEntityId:identity.rootEntityId,definitionEntityId:identity.definitionEntityId});
}
/** Exact definition-local geometry only. Existing reader proves the Model INSERT
 * root handle and scoped sourceInstanceEntityId; authenticated scene hierarchy,
 * not quantity values or this provider, owns occurrence/array placement. */
export async function loadCadDrawingBlockSourceEvidence(input:LoadCadDrawingBlockSourceEvidenceInput):Promise<CadDrawingBlockSourceEvidenceResult>{
 const signal=input.signal;signal?.throwIfAborted();const captured=structuredClone({projectId:input.projectId,file:input.file,binding:input.binding,requests:input.requests,maximumEvidenceBytes:input.maximumEvidenceBytes}),identity=JSON.stringify(captured),current=()=>{signal?.throwIfAborted();if(JSON.stringify({projectId:input.projectId,file:input.file,binding:input.binding,requests:input.requests,maximumEvidenceBytes:input.maximumEvidenceBytes})!==identity)fail('source request changed while evidence was loading');},b=captured.binding,file=captured.file;
 if(b.kind!=='cad-source-display-binding.v1'||b.projectId!==captured.projectId||b.resourceId!==file.resourceId||b.resourceType!=='upload-files'||b.fileId!==file.fileId||b.fileName!==file.name||b.sourceSha256!==file.sha256||!Number.isFinite(b.scaleToMetres)||b.scaleToMetres<=0||!Number.isInteger(b.unitsCode)||b.unitsCode<1||b.unitsCode>24||!['insunits','project_default','project_source_override'].includes(b.unitSource)||[b.sourceSha256,b.catalogSha256,b.unitPolicySha256,b.engineRevision].some(s=>!/^[a-f0-9]{64}$/u.test(s)))fail('invalid source binding');
 const maximumEvidenceBytes=captured.maximumEvidenceBytes??32*1024*1024;if(!Number.isSafeInteger(maximumEvidenceBytes)||maximumEvidenceBytes<0||maximumEvidenceBytes>32*1024*1024)fail('invalid operation byte budget');
 if(!Array.isArray(captured.requests)||captured.requests.length>cadDrawingLimits.entities)return fail('request budget exceeded');
 const requests=new Map<string,CadDrawingBlockSourceRequest>();
 for(const r of captured.requests){if(!r||Object.keys(r).some(k=>!['rootInsertHandle','definitionHandle','definitionBlockName','definitionLayer'].includes(k))||![r.rootInsertHandle,r.definitionHandle].every(h=>typeof h==='string'&&/^[A-F0-9]{1,16}$/u.test(h))||r.rootInsertHandle===r.definitionHandle||!text(r.definitionBlockName)||!text(r.definitionLayer))fail('invalid member request');const key=cadDrawingBlockSourceKey(r.rootInsertHandle,r.definitionHandle,r.definitionBlockName),old=requests.get(key);if(old&&old.definitionLayer!==r.definitionLayer)fail('conflicting definition layer');requests.set(key,r);}
 const polylines=new Map<string,CadDrawingSourceBlockPolylineEvidence>(),unsupported=new Map<string,CadDrawingBlockSourceEvidenceUnsupported>();if(!requests.size)return Object.freeze({evidenceBytes:0,polylines:view(polylines),unsupported:view(unsupported)});
 let completedRequests=0;const onProgress=input.onProgress,reportProgress=()=>{if(!onProgress)return;current();onProgress(completedRequests,requests.size);current();};
 reportProgress();
 const roots=new Map<string,Array<[string,CadDrawingBlockSourceRequest]>>();
 for(const entry of requests){
  const root=entry[1].rootInsertHandle,group=roots.get(root);
  if(group)group.push(entry);else roots.set(root,[entry]);
 }
 const reader=createCadQuantityReader(captured.projectId,file,b),seenQuantityIds=new Set<string>();let totalBytes=0,totalPoints=0,totalRows=0;
 try{
  for(const [rootInsertHandle,members] of roots){
   for(let start=0;start<members.length;start+=20){
    const batch=members.slice(start,start+20),byHandle=new Map<string,Array<[string,CadDrawingBlockSourceRequest]>>();
    for(const entry of batch){
     const handle=entry[1].definitionHandle,matches=byHandle.get(handle);
     if(matches)matches.push(entry);else byHandle.set(handle,[entry]);
    }
    const handles=[...byHandle.keys()],scope={handle:handles.length===1?handles[0]!:handles,rootInsertHandle};
    let offset=0,snapshot:string|undefined;
    for(;;){
     current();
     const page=await reader.read('quantity_primitives',offset,snapshot,signal,scope);
     current();sourceMatches(page,{...captured,signal});
     if((totalRows+=page.records.length)>100000)fail('evidence row budget exceeded');
     const hydrated=await reader.hydrateExport(page,signal);
     current();sourceMatches(hydrated.page,{...captured,signal});
     const delivery=hydrated.evidenceDelivery,bytes=delivery.totalBytes;
     if(delivery.complete!==true||delivery.scope!=='current_page'||!Number.isSafeInteger(bytes)||Number(bytes)<0||(totalBytes+=Number(bytes))>maximumEvidenceBytes)fail('incomplete evidence or operation byte budget exceeded');
     for(const row of hydrated.page.records){
      const matches=byHandle.get(row.handle??'');
      if(!matches)fail('unexpected source handle');
      for(const [key,request] of matches){
       if(!id(row.quantityId,'cad-quantity')||seenQuantityIds.has(row.quantityId!))fail('invalid or duplicate quantity identity');
       seenQuantityIds.add(row.quantityId!);
       const entry=cadReadDrawingBlockSourceEntry(row,request,b),old=polylines.get(key);
       if('reason' in entry){
        if(old)fail('conflicting member eligibility');
        const previous=unsupported.get(key);
        if(previous&&previous.reason!==entry.reason)fail('ambiguous member identity');
        unsupported.set(key,entry);continue;
       }
       if(unsupported.has(key))fail('conflicting member eligibility');
       if(old){
        const {quantityIds:_,...a}=old,{quantityIds:__,...c}=entry;
        if(JSON.stringify(a)!==JSON.stringify(c))fail('conflicting original geometry for a block member');
        if(old.quantityIds.includes(row.quantityId!))fail('duplicate quantity identity');
        polylines.set(key,Object.freeze({...old,quantityIds:Object.freeze([...old.quantityIds,row.quantityId!])}));
       }else{
        totalPoints+=entry.points.length;
        if(totalPoints>cadDrawingLimits.vertices)fail('source vertex budget exceeded');
        polylines.set(key,entry);
       }
      }
     }
     if(page.page.nextOffset===null)break;
     offset=page.page.nextOffset;snapshot=page.page.snapshotId;
    }
    for(const [key] of batch){
     if(!polylines.has(key)&&!unsupported.has(key))unsupported.set(key,Object.freeze({reason:'missing-evidence',message:'No exact original member evidence was returned for this Model INSERT root.'}));
     completedRequests++;reportProgress();
    }
   }
  }
  // Root grouping changes read order only. Preserve the caller's logical request
  // order in both immutable output maps, independently of native row ordering.
  const orderedPolylines=new Map<string,CadDrawingSourceBlockPolylineEvidence>(),orderedUnsupported=new Map<string,CadDrawingBlockSourceEvidenceUnsupported>();
  for(const key of requests.keys()){
   const polyline=polylines.get(key),reason=unsupported.get(key);
   if(polyline)orderedPolylines.set(key,polyline);
   if(reason)orderedUnsupported.set(key,reason);
  }
  current();return Object.freeze({evidenceBytes:totalBytes,polylines:view(orderedPolylines),unsupported:view(orderedUnsupported)});
 }finally{reader.dispose();}
}
