import {cadReadDrawingSourceSplineTransportGeometry, type CadDrawingSourceSplineEvidence} from './cadDrawingSourceSplineEvidence';
import type {CadDrawingSourceBlockSplineEvidence} from './cadDrawingPlanarBlockSourceEvidence';
import type {CadDrawingSourceNestedPolylineEvidence} from './cadDrawingNestedPolylineBlockSourceEvidence';
import {cadDrawingLimits} from './cadDrawingDocument';
import {cadReadDrawingSourceEllipseEligibility,type CadDrawingSourceEllipseEvidence} from './cadDrawingSourceEllipseEligibility';
import {cadReadDrawingSourceRegionGeometry,type CadDrawingSourceRegionEvidence} from './cadDrawingSourceRegionEvidence';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import type {CadSourceDisplayBinding} from '../source/cadSourceDisplayContracts';
import {createCadQuantityReader,readCadQuantityPins,type CadQuantityPage} from '../native/cadMcpQuantities';
import {cadReadDrawingSourceHatchGeometry,type CadDrawingSourceHatchEvidence} from './cadDrawingSourceHatchEvidence';

export type CadDrawingSourcePolylineEvidence={
 readonly handle:string;readonly entityId:string;readonly layer:string;
 readonly points:readonly Readonly<{x:number;y:number;bulge:number;startWidth:number;endWidth:number}>[];
 readonly constantWidth?:number;
 readonly closed:boolean;readonly elevation:number;readonly extrusion:readonly[number,number,number];readonly scaleToMetres:number;readonly unitSource:string;
 readonly quantityIds:readonly string[];
};
export type CadDrawingSourceEvidenceUnsupported={readonly reason:'missing-evidence'|'nested'|'instance'|'non-default-ocs'|'width'|'unsupported-geometry'|'reconstruction-required';readonly message:string};
export type CadDrawingSourceEvidenceResult={
 readonly splines?:ReadonlyMap<string,CadDrawingSourceSplineEvidence>;
 readonly splinesUnsupported?:ReadonlyMap<string,CadDrawingSourceEvidenceUnsupported>;
 readonly blockSplines?:ReadonlyMap<string,CadDrawingSourceBlockSplineEvidence>;
 readonly blockSplineUnsupported?:ReadonlyMap<string,CadDrawingSourceEvidenceUnsupported>;
 readonly nestedPolylines?:ReadonlyMap<string,CadDrawingSourceNestedPolylineEvidence>;
 readonly nestedPolylineUnsupported?:ReadonlyMap<string,CadDrawingSourceEvidenceUnsupported>;
 readonly ellipses?:ReadonlyMap<string,CadDrawingSourceEllipseEvidence>;readonly blockEllipses?:ReadonlyMap<string,import('./cadDrawingPlanarBlockSourceEvidence').CadDrawingSourceBlockEllipseEvidence>;readonly blockEllipseUnsupported?:ReadonlyMap<string,CadDrawingSourceEvidenceUnsupported>;readonly regions?:ReadonlyMap<string,CadDrawingSourceRegionEvidence>;readonly blockRegions?:ReadonlyMap<string,import('./cadDrawingPlanarBlockSourceEvidence').CadDrawingSourceBlockRegionEvidence>;readonly blockRegionUnsupported?:ReadonlyMap<string,CadDrawingSourceEvidenceUnsupported>;readonly blockHatches?:ReadonlyMap<string,import('./cadDrawingHatchBlockSourceEvidence').CadDrawingSourceBlockHatchEvidence>;readonly blockHatchUnsupported?:ReadonlyMap<string,CadDrawingSourceEvidenceUnsupported>;readonly hatches?:ReadonlyMap<string,CadDrawingSourceHatchEvidence>;readonly evidenceBytes?:number;readonly blockPolylines?:ReadonlyMap<string,import('./cadDrawingBlockSourceEvidence').CadDrawingSourceBlockPolylineEvidence>;readonly blockUnsupported?:ReadonlyMap<string,CadDrawingSourceEvidenceUnsupported>;readonly polylines:ReadonlyMap<string,CadDrawingSourcePolylineEvidence>;readonly unsupported:ReadonlyMap<string,CadDrawingSourceEvidenceUnsupported>};
export type LoadCadDrawingSourceEvidenceInput={projectId:string;file:CadProjectDrawing;binding:CadSourceDisplayBinding;handles:readonly string[];maximumEvidenceBytes?:number;signal?:AbortSignal;onProgress?:(completed:number,total:number)=>void};
const METHOD='recursive-insert-affine-geometry-v4';
function fail(message:string):never{throw Error(`Invalid exact source evidence: ${message}`);}
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))return fail('expected an object');return value as Record<string,unknown>;}
function parse(value:unknown):Record<string,unknown>{if(typeof value!=='string')return fail('missing geometry/evidence JSON');try{return object(JSON.parse(value));}catch{return fail('malformed geometry/evidence JSON');}}
function finite(value:unknown):number{if(typeof value!=='number'||!Number.isFinite(value))return fail('non-finite coordinate or width');return value;}
function text(value:unknown):string{if(typeof value!=='string'||!value.length||value.length>256||/[\x00-\x1f\x7f]/u.test(value))return fail('invalid identity text');return value;}
/** A detached read-only facade: Object.freeze(Map) alone would still expose mutable set/delete methods. */
export function cadDrawingSourceEvidenceMap<K,V>(source:Map<K,V>):ReadonlyMap<K,V>{
 const map=new Map(source);let result:ReadonlyMap<K,V>;
 result=Object.freeze({get size(){return map.size;},get:(key:K)=>map.get(key),has:(key:K)=>map.has(key),entries:()=>map.entries(),keys:()=>map.keys(),values:()=>map.values(),[Symbol.iterator]:()=>map[Symbol.iterator](),forEach:(callback:(value:V,key:K,map:ReadonlyMap<K,V>)=>void,thisArg?:unknown)=>map.forEach((value,key)=>callback.call(thisArg,value,key,result))});return result;
}
function sourceMatches(page:CadQuantityPage,input:LoadCadDrawingSourceEvidenceInput){
 const s=page.source,b=input.binding,p=readCadQuantityPins(s);
 if(page.table!=='quantity_primitives'||s.projectId!==input.projectId||s.resourceId!==input.file.resourceId||s.resourceType!=='upload-files'||s.fileId!==input.file.fileId||s.fileName!==input.file.name||s.sourceSha256!==input.file.sha256||p.expectedCatalogSha256!==b.catalogSha256||p.expectedUnitPolicySha256!==b.unitPolicySha256||p.expectedEngineRevision!==b.engineRevision)fail('source or authority pins changed');
}
export type CadDrawingSourcePolylineGeometry=Pick<CadDrawingSourcePolylineEvidence,'points'|'closed'|'elevation'|'extrusion'|'constantWidth'>;
/** Parse original native OCS geometry; no source identity or placement authority. */
export function cadReadDrawingSourcePolylineGeometry(geometryJson:unknown):CadDrawingSourcePolylineGeometry|{readonly reason:'width'|'unsupported-geometry';readonly message:string}{
 const unsupported=(reason:'width'|'unsupported-geometry',message:string)=>Object.freeze({reason,message});
 const g=parse(geometryJson);
 if(g.type!=='LWPOLYLINE'||typeof g.closed!=='boolean'||!Array.isArray(g.points)||g.points.length<2||g.points.length>cadDrawingLimits.vertices)fail('invalid original polyline geometry');
 const elevation=finite(g.elevation);
 const extrusion:readonly[number,number,number]=g.extrusion===undefined?Object.freeze([0,0,1]):(()=>{
  const raw=g.extrusion;
  if(!Array.isArray(raw)||raw.length!==3||![0,1,2].every(i=>Object.hasOwn(raw,i)))return fail('invalid source extrusion vector');
  const vector=raw.map(finite) as [number,number,number];
  if(vector.every(value=>value===0))return fail('source extrusion must be non-zero');
  return Object.freeze(vector);
 })();
 // boundaryWcs is an auxiliary display sampling. Keep original UV/bulges as
 // authority and validate the sample payload without importing its geometry.
 if(g.boundaryWcs!==undefined&&(!Array.isArray(g.boundaryWcs)||g.boundaryWcs.length>1000000||g.boundaryWcs.some(p=>!Array.isArray(p)||p.length!==3||![0,1,2].every(i=>Object.hasOwn(p,i)&&typeof p[i]==='number'&&Number.isFinite(p[i])))))fail('invalid auxiliary WCS sampling');
 if(g.discretized===true)return unsupported('unsupported-geometry','Sampled source geometry is not an exact UV boundary.');
 if(g.widthsValid!==true)return unsupported('width','Source width validity is unconfirmed.');
 const constantWidth=g.constantWidth===undefined?0:finite(g.constantWidth);
 if(constantWidth<0)fail('negative source width');
 const points=g.points.map(value=>{const point=object(value);const result={x:finite(point.x),y:finite(point.y),bulge:finite(point.bulge),startWidth:finite(point.startWidth),endWidth:finite(point.endWidth)};if(result.startWidth<0||result.endWidth<0)fail('negative source width');return Object.freeze(result);});
 const closure=object(g.closureEvidence),first=points[0]!,last=points[points.length-1]!;
 if(closure.methodVersion!=='lwpolyline-source-closure-v1'||closure.sourceClosedFlag!==g.closed||closure.sourceVertexCount!==points.length||closure.sourceEndpointsExactlyCoincident!==(first.x===last.x&&first.y===last.y)||closure.comparisonSpace!=='source_ocs_xy_common_elevation'||closure.areaCertified!==false||closure.installationQuantityAuthorized!==false)fail('source closure certificate mismatch');
 if(points.some(p=>p.startWidth!==0||p.endWidth!==0))return unsupported('width','Variable source widths require per-segment width support.');

 return Object.freeze({points:Object.freeze(points),closed:g.closed,elevation,extrusion,...(constantWidth>0?{constantWidth}:{})});
}
export function cadReadDrawingSourceEntityEvidence(row:Record<string,string>,binding:CadSourceDisplayBinding):CadDrawingSourcePolylineEvidence|CadDrawingSourceHatchEvidence|CadDrawingSourceRegionEvidence|CadDrawingSourceEllipseEvidence|CadDrawingSourceSplineEvidence|CadDrawingSourceEvidenceUnsupported|undefined{
 const unsupported=(reason:CadDrawingSourceEvidenceUnsupported['reason'],message:string)=>Object.freeze({reason,message});
 if(row.quantityScope!=='placed_entity'||row.sourceInstanceEntityId!==''||row.containerType!=='layout'||row.containerName?.toLowerCase()!=='model'||row.definitionName!=='')return unsupported('instance','Only directly placed Model-space source entities are supported.');
 if(row.entityType!=='LWPOLYLINE'&&row.entityType!=='HATCH'&&row.entityType!=='REGION'&&row.entityType!=='ELLIPSE'&&row.entityType!=='SPLINE')return unsupported('unsupported-geometry','Native source eligibility supports polyline, HATCH, REGION, ELLIPSE and SPLINE evidence.');
 const e=parse(row.evidenceJson);
 for(const key of ['handle','entityId','entityType','layer','containerName','containerType','definitionName','quantityScope','calculation','methodVersion'])if(e[key]!==row[key])fail(`row/evidence ${key} mismatch`);
 if(row.methodVersion!==METHOD||row.geometrySource!=='placed_cad_entity_geometry'||!['entity_length','entity_area','symbol_candidate_count'].includes(row.calculation??'')||!/^cad-entity:[a-f0-9]{32}$/u.test(row.entityId??'')||!/^cad-quantity:[a-f0-9]{32}$/u.test(row.quantityId??'')||e.sourceDrawingSha256!==binding.sourceSha256||e.unitScaleToMeters!==binding.scaleToMetres||e.unitSource!==binding.unitSource||row.sourceUnitCode!==String(binding.unitsCode))fail('method, identity or units mismatch');
 const visibility=object(e.sourceVisibility);
 if(visibility.schemaVersion!=='cad-source-visibility-quantity.v2'||!['source_visible','source_hidden'].includes(String(visibility.status))||visibility.sourcePrimitiveCount!=='1'||visibility.arrayMultiplicity!=='1')fail('unsupported source visibility certificate');
 text(row.layer);
 // A symbol count is independently emitted for this source handle. It carries
 // no path authority: validate its shared identity, then ignore only this kind.
 if(row.calculation==='symbol_candidate_count'){
  if(row.quantityKind!=='count'||row.normalizedUnit!=='count'||Number(row.sourceValue)!==1||Number(row.normalizedValue)!==1)fail('invalid non-geometric symbol candidate count');
  return undefined;
 }
 const geometry=row.entityType==='SPLINE'?cadReadDrawingSourceSplineTransportGeometry(e.geometryJson as string):row.entityType==='ELLIPSE'?cadReadDrawingSourceEllipseEligibility(e.geometryJson):row.entityType==='REGION'?cadReadDrawingSourceRegionGeometry(e.geometryJson,{handle:row.handle!,layer:row.layer!}):row.entityType==='HATCH'?cadReadDrawingSourceHatchGeometry(e.geometryJson):cadReadDrawingSourcePolylineGeometry(e.geometryJson);if('reason' in geometry)return geometry;
 return Object.freeze({handle:row.handle!,entityId:row.entityId!,layer:row.layer!,...geometry,scaleToMetres:binding.scaleToMetres,unitSource:binding.unitSource,quantityIds:Object.freeze([row.quantityId!])});
}
/** Uses existing authorized MCP quantity evidence transport. No parser task, raw-URL fetch or sampled-curve fitting. */
export async function loadCadDrawingSourceEvidence(input:LoadCadDrawingSourceEvidenceInput):Promise<CadDrawingSourceEvidenceResult>{
 input.signal?.throwIfAborted();
 const captured=structuredClone({projectId:input.projectId,file:input.file,binding:input.binding,handles:input.handles,maximumEvidenceBytes:input.maximumEvidenceBytes});
 const identity=JSON.stringify(captured),current=()=>{input.signal?.throwIfAborted();if(JSON.stringify({projectId:input.projectId,file:input.file,binding:input.binding,handles:input.handles,maximumEvidenceBytes:input.maximumEvidenceBytes})!==identity)fail('source request changed while evidence was loading');};
 const {binding:b,file,projectId}=captured;
 const maximumEvidenceBytes=captured.maximumEvidenceBytes??32*1024*1024;
 if(!Number.isSafeInteger(maximumEvidenceBytes)||maximumEvidenceBytes<0||maximumEvidenceBytes>32*1024*1024)fail('invalid operation byte budget');
 if(b.kind!=='cad-source-display-binding.v1'||b.projectId!==projectId||b.resourceId!==file.resourceId||b.resourceType!=='upload-files'||b.fileId!==file.fileId||b.fileName!==file.name||b.sourceSha256!==file.sha256||!Number.isFinite(b.scaleToMetres)||b.scaleToMetres<=0||!Number.isInteger(b.unitsCode)||b.unitsCode<=0||!b.unitSource||b.unitSource==='unknown'||[b.sourceSha256,b.catalogSha256,b.unitPolicySha256,b.engineRevision].some(s=>!/^[a-f0-9]{64}$/u.test(s)))fail('invalid source binding');
 if(!Array.isArray(captured.handles)||captured.handles.length>cadDrawingLimits.entities||captured.handles.some(h=>typeof h!=='string'||!/^[A-F0-9]{1,16}$/u.test(h)))fail('invalid requested handles');
 const handles=[...new Set(captured.handles)],polylines=new Map<string,CadDrawingSourcePolylineEvidence>(),hatches=new Map<string,CadDrawingSourceHatchEvidence>(),regions=new Map<string,CadDrawingSourceRegionEvidence>(),ellipses=new Map<string,CadDrawingSourceEllipseEvidence>(),splines=new Map<string,CadDrawingSourceSplineEvidence>(),splinesUnsupported=new Map<string,CadDrawingSourceEvidenceUnsupported>(),unsupported=new Map<string,CadDrawingSourceEvidenceUnsupported>();
 if(!handles.length)return Object.freeze({evidenceBytes:0,polylines:cadDrawingSourceEvidenceMap(polylines),hatches:cadDrawingSourceEvidenceMap(hatches),...(regions.size?{regions:cadDrawingSourceEvidenceMap(regions)}:{}),...(ellipses.size?{ellipses:cadDrawingSourceEvidenceMap(ellipses)}:{}),...(splines.size?{splines:cadDrawingSourceEvidenceMap(splines)}:{}),...(splinesUnsupported.size?{splinesUnsupported:cadDrawingSourceEvidenceMap(splinesUnsupported)}:{}),unsupported:cadDrawingSourceEvidenceMap(unsupported)});
 const onProgress=input.onProgress,reportProgress=(completed:number)=>{if(!onProgress)return;current();onProgress(completed,handles.length);current();};
 reportProgress(0);
 const reader=createCadQuantityReader(projectId,file,b);let rowCount=0,totalPoints=0,totalBytes=0;
 try{
  for(let start=0;start<handles.length;start+=20){const batch=handles.slice(start,start+20);let offset=0,snapshot:string|undefined;
   for(;;){current();const page=await reader.read('quantity_primitives',offset,snapshot,input.signal,{handle:batch});current();sourceMatches(page,{...captured,signal:input.signal});
    if((rowCount+=page.records.length)>100000)fail('source evidence row budget exceeded');
    const hydrated=await reader.hydrateExport(page,input.signal);current();sourceMatches(hydrated.page,{...captured,signal:input.signal});
    if(hydrated.evidenceDelivery.complete!==true||hydrated.evidenceDelivery.scope!=='current_page')fail('incomplete evidence delivery');
    const bytes=hydrated.evidenceDelivery.totalBytes;if(!Number.isSafeInteger(bytes)||Number(bytes)<0||(totalBytes+=Number(bytes))>maximumEvidenceBytes)fail('source evidence byte budget exceeded');
    for(const row of hydrated.page.records){if(!batch.includes(row.handle??''))fail('unrequested source handle');const entry=cadReadDrawingSourceEntityEvidence(row,b),previous=polylines.get(row.handle!)??hatches.get(row.handle!)??regions.get(row.handle!)??ellipses.get(row.handle!)??splines.get(row.handle!);
     if(entry===undefined)continue;
     if('reason' in entry){if(previous)fail('conflicting source geometry eligibility');const old=unsupported.get(row.handle!);if(old&&old.reason!==entry.reason)fail('ambiguous source handle');unsupported.set(row.handle!,entry);if(row.entityType==='SPLINE')splinesUnsupported.set(row.handle!,entry);continue;}
     if(unsupported.has(entry.handle))fail('conflicting source geometry eligibility');
     const merged=previous?(()=>{const {quantityIds:_,...a}=previous,{quantityIds:__,...c}=entry;if(JSON.stringify(a)!==JSON.stringify(c))fail('conflicting source geometry for one handle');if(previous.quantityIds.includes(row.quantityId!))fail('duplicate source quantity identity');return Object.freeze({...entry,quantityIds:Object.freeze([...previous.quantityIds,row.quantityId!])});})():entry;
     if(!previous){totalPoints+='sourceSpline' in entry?entry.sourceSpline.controlPoints.length:'sourceFitSpline' in entry?entry.sourceFitSpline.fitPoints.length:'loops' in entry?entry.loops.reduce((sum,loop)=>sum+loop.points.length,0):'points' in entry?entry.points.length:0;if(totalPoints>cadDrawingLimits.vertices)fail('source vertex budget exceeded');}
     if('sourceSpline' in merged||'sourceFitSpline' in merged)splines.set(entry.handle,merged);else if('sourceEllipse' in merged)ellipses.set(entry.handle,merged);else if('loops' in merged){if('sourceDxf' in merged)regions.set(entry.handle,merged);else hatches.set(entry.handle,merged);}else polylines.set(entry.handle,merged);
    }
    if(page.page.nextOffset===null)break;offset=page.page.nextOffset;snapshot=page.page.snapshotId;
   }
   reportProgress(Math.min(start+batch.length,handles.length));
  }
  for(const handle of handles)if(!polylines.has(handle)&&!hatches.has(handle)&&!regions.has(handle)&&!ellipses.has(handle)&&!splines.has(handle)&&!unsupported.has(handle))unsupported.set(handle,Object.freeze({reason:'missing-evidence',message:'No exact direct source evidence was returned for this handle.'}));
  current();return Object.freeze({evidenceBytes:totalBytes,polylines:cadDrawingSourceEvidenceMap(polylines),hatches:cadDrawingSourceEvidenceMap(hatches),...(regions.size?{regions:cadDrawingSourceEvidenceMap(regions)}:{}),...(ellipses.size?{ellipses:cadDrawingSourceEvidenceMap(ellipses)}:{}),...(splines.size?{splines:cadDrawingSourceEvidenceMap(splines)}:{}),...(splinesUnsupported.size?{splinesUnsupported:cadDrawingSourceEvidenceMap(splinesUnsupported)}:{}),unsupported:cadDrawingSourceEvidenceMap(unsupported)});
 }finally{reader.dispose();}
}
