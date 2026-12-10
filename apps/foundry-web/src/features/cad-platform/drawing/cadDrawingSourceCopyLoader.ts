import type {CadRootMetadataReferences} from '../native/cadMcpRootMetadata';
import {loadCadDrawingNestedPolylineBlockSourceEvidence} from './cadDrawingNestedPolylineBlockSourceEvidence';
import {loadCadDrawingCompleteSourceEvidence,cadDrawingSourceQuantityBatchCount,CAD_DRAWING_COMPLETE_QUANTITY_MIN_BATCHES,type CadDrawingQuantityTaskReceipt} from './cadDrawingCompleteSourceEvidence';
import {cadDrawingLimits} from './cadDrawingDocument';
import type {CadDrawingSourceCopyProgress} from './cadDrawingSourceCopyProgress';
import {loadCadDrawingBlockSourceEvidence,cadDrawingBlockSourceKey,type CadDrawingBlockSourceRequest} from './cadDrawingBlockSourceEvidence';
import {loadCadDrawingPlanarBlockSourceEvidence} from './cadDrawingPlanarBlockSourceEvidence';
import type {CadDefinitionInventoryHint,CadMcpEntityGeometryRequest} from '../native/cadMcpEntityGeometryEvidence';
import type {CadDrawingSourceEvidenceResult} from './cadDrawingSourceEvidence';
import {cadAdmitSourceDisplayScene} from '../source/cadAdmitSourceDisplayScene';
import {cadWalkPlacedSpatialScene,type CadPlacedSpatialEntity} from '../../../shared/cad-preview/CadSpatialScene';
import {loadCadDrawingSourceEvidence,cadDrawingSourceEvidenceMap} from './cadDrawingSourceEvidence';
import type {CadPreviewArtifact} from '../../../shared/cad-preview/contracts';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import type {CadSourceDisplayBinding} from '../source/cadSourceDisplayContracts';
import {cadSourceDrawingMatches} from '../source/cadSourceDrawingIdentity';
import {decodeCadSceneArtifactContent} from '../../../shared/cad-preview/CadSceneArtifactContent';
import {cadPrepareDrawingSourceCopy,type CadDrawingSourceCopyOptions,type CadPreparedDrawingSourceCopy} from './cadDrawingSourceCopy';

export type LoadCadDrawingSourceCopyInput={projectId:string;file:CadProjectDrawing;resultId:string;preview:CadPreviewArtifact;binding:CadSourceDisplayBinding;signal?:AbortSignal;options?:CadDrawingSourceCopyOptions;onProgress?:(progress:CadDrawingSourceCopyProgress)=>void;onQuantityTask?:(receipt:CadDrawingQuantityTaskReceipt)=>void};
/** Consumes the bound inline scene and existing authorized MCP source evidence.
 * Large original-polyline selections use one tracked complete quantity export. */
export async function loadCadDrawingSourceCopy(input:LoadCadDrawingSourceCopyInput):Promise<CadPreparedDrawingSourceCopy>{
 const signal=input.signal;signal?.throwIfAborted();
 if(!cadSourceDrawingMatches(input))throw Error('The current drawing, task and MCP artifact binding do not match.');
 if(input.preview.kind!=='cad_scene'||input.preview.complete!==true)throw Error('A complete source artifact is required for an editable drawing copy.');
 const snapshot=structuredClone({projectId:input.projectId,file:input.file,resultId:input.resultId,preview:input.preview,binding:input.binding,options:input.options});
 const identityOf=(value:Pick<LoadCadDrawingSourceCopyInput,'projectId'|'file'|'resultId'|'preview'|'binding'|'options'>)=>{const {data:_,...metadata}=value.preview;return JSON.stringify({projectId:value.projectId,file:value.file,resultId:value.resultId,preview:metadata,binding:value.binding,options:value.options});};
 const identity=identityOf(snapshot);
 const assertCurrent=()=>{signal?.throwIfAborted();if(!cadSourceDrawingMatches(input)||input.preview.data!==snapshot.preview.data||identityOf(input)!==identity)throw Error('The drawing source changed while its editable copy was being prepared.');};
 const onProgress=input.onProgress,reportProgress=(phase:CadDrawingSourceCopyProgress['phase'],completed:number,total:number)=>{if(!onProgress)return;assertCurrent();onProgress(Object.freeze({phase,completed,total}));assertCurrent();};
 reportProgress('decode',0,1);
 const scene=await decodeCadSceneArtifactContent(snapshot.preview,async()=>{throw Error('Source copy accepts only inline MCP artifacts; URL loading is prohibited.');},signal);
 assertCurrent();
 cadAdmitSourceDisplayScene(scene,snapshot.preview,snapshot.binding);
 reportProgress('decode',1,1);
 const handles=new Set<string>(),directSplines=new Set<string>(),directLW=new Set<string>(),requests=new Map<string,CadDrawingBlockSourceRequest>(),planarRequests=new Map<string,CadMcpEntityGeometryRequest>(),nestedRequests=new Map<string,CadMcpEntityGeometryRequest>(),blocks=new Map(scene.blocks.map(block=>[block[0],block]));
 const blockMembers=new Map<string,Map<string,typeof scene.model>>();
 for(const block of scene.blocks){
  const members=new Map<string,typeof scene.model>();
  for(const member of block[3]){
   const matches=members.get(member[0]);
   if(matches)matches.push(member);else members.set(member[0],[member]);
  }
  blockMembers.set(block[0],members);
 }
 function collectPlanarSource(leaf:Pick<CadPlacedSpatialEntity,'ancestorInstances'|'primitivePath'>&{entity:Pick<CadPlacedSpatialEntity['entity'],0|1|2|3>}){
  if(leaf.primitivePath.length)return;
  const sourceRegionType=leaf.entity[1].toUpperCase();
  if(sourceRegionType!=='HATCH'&&sourceRegionType!=='REGION'&&sourceRegionType!=='ELLIPSE'&&sourceRegionType!=='SPLINE')return;
   if(!leaf.ancestorInstances.length){handles.add(leaf.entity[0]);if(sourceRegionType==='SPLINE')directSplines.add(leaf.entity[0]);return;}
   const root=leaf.ancestorInstances[0]!,owner=leaf.ancestorInstances.at(-1)!;
   if(!['INSERT','MINSERT'].includes(root.entityType.toUpperCase()))return;
   const block=blocks.get(owner.blockName);if(!block)return;
   const members=blockMembers.get(block[0])?.get(leaf.entity[0])??[];
   if(members.length!==1||members[0]![1].toUpperCase()!==sourceRegionType)return;
   const layer=scene.layers[members[0]![2]];if(typeof layer!=='string')throw Error('Source region block layer is unavailable.');
   const request:CadMcpEntityGeometryRequest={rootInsertHandle:root.handle,definitionHandle:leaf.entity[0],definitionBlockName:block[1],definitionLayer:layer,entityType:sourceRegionType};
   planarRequests.set(cadDrawingBlockSourceKey(root.handle,leaf.entity[0],block[1]),request);return;
 }
 cadWalkPlacedSpatialScene(scene,leaf=>{
  const sourceRegionType=leaf.entity[1].toUpperCase(),primitive=leaf.entity[4];
  if(sourceRegionType==='HATCH'||sourceRegionType==='REGION'||sourceRegionType==='ELLIPSE'||sourceRegionType==='SPLINE'){if(sourceRegionType==='REGION'?primitive[0]==='P3'&&primitive[2]===true:sourceRegionType==='ELLIPSE'||sourceRegionType==='SPLINE'?primitive[0]==='P3':primitive[0]==='H3')collectPlanarSource(leaf);return;}
  if(leaf.entity[1].toUpperCase()!=='LWPOLYLINE'||leaf.entity[4][0]!=='G3'||leaf.entity[4][4][0]!=='P'||leaf.primitivePath.length)return;
  if(!leaf.ancestorInstances.length){handles.add(leaf.entity[0]);directLW.add(leaf.entity[0]);return;}
  const root=leaf.ancestorInstances[0]!,owning=leaf.ancestorInstances.at(-1)!;
  if(leaf.ancestorInstances.length>1){
   if(!leaf.ancestorInstances.every(instance=>['INSERT','MINSERT'].includes(instance.entityType.toUpperCase())))return;
   const owner=blocks.get(owning.blockName);if(!owner)return;
   const members=blockMembers.get(owner[0])?.get(leaf.entity[0])??[];if(members.length!==1||members[0]![1].toUpperCase()!=='LWPOLYLINE')return;
   const layer=scene.layers[members[0]![2]];if(typeof layer!=='string')throw Error('Nested source block layer is unavailable.');
   nestedRequests.set(cadDrawingBlockSourceKey(root.handle,leaf.entity[0],owner[1]),{rootInsertHandle:root.handle,definitionHandle:leaf.entity[0],definitionBlockName:owner[1],definitionLayer:layer,entityType:'LWPOLYLINE'});return;
  }if(!['INSERT','MINSERT'].includes(root.entityType.toUpperCase()))return;
  const block=blocks.get(root.blockName);if(!block)return;
  const members=blockMembers.get(block[0])?.get(leaf.entity[0])??[];if(members.length!==1)return;
  const member=members[0]!,layer=scene.layers[member[2]];if(typeof layer!=='string')throw Error('Source block layer is unavailable.');
  const request={rootInsertHandle:root.handle,definitionHandle:leaf.entity[0],definitionBlockName:block[1],definitionLayer:layer};
  requests.set(cadDrawingBlockSourceKey(root.handle,leaf.entity[0],block[1]),request);
 },{onDeferredMesh:mesh=>{if(mesh.header[1].toUpperCase()==='REGION')collectPlanarSource({...mesh,entity:mesh.header});}});
 blockMembers.clear();
 let evidence:CadDrawingSourceEvidenceResult={evidenceBytes:0,polylines:new Map(),unsupported:new Map()};
 let remainingPlanarRequests=[...planarRequests.values()];
 let rootMetadata:CadRootMetadataReferences|undefined;
 let bulkComplete=false,fallback:CadDrawingQuantityTaskReceipt|undefined;
 const blockTotal=requests.size+planarRequests.size+nestedRequests.size;
 if(cadDrawingSourceQuantityBatchCount([...directLW],[...requests.values()])>=CAD_DRAWING_COMPLETE_QUANTITY_MIN_BATCHES){
  if(handles.size)reportProgress('direct-evidence',0,handles.size);else reportProgress('block-evidence',0,blockTotal);
  const complete=await loadCadDrawingCompleteSourceEvidence({projectId:snapshot.projectId,file:snapshot.file,binding:snapshot.binding,handles:Object.freeze([...handles]),requests:Object.freeze([...requests.values()].map(request=>Object.freeze({...request}))),planarRequests:Object.freeze([...planarRequests.values()].map(request=>Object.freeze({...request}))),requestKey:'source-copy-'+crypto.randomUUID(),signal,isCurrentScope:()=>{try{assertCurrent();return true;}catch{return false;}},onTask:receipt=>input.onQuantityTask?.(receipt)});
  assertCurrent();
  if(complete.kind==='complete'){
   bulkComplete=true;rootMetadata=complete.rootMetadata;
   evidence={...complete.direct,blockPolylines:complete.block.polylines,blockUnsupported:complete.block.unsupported,evidenceBytes:(complete.direct.evidenceBytes??0)+complete.block.evidenceBytes};
   if(complete.planar){
    const planar=complete.planar;
    remainingPlanarRequests=[...complete.remainingPlanarRequests];
    evidence={...evidence,blockHatches:planar.hatches,blockRegions:planar.regions,blockEllipses:planar.ellipses,blockSplines:planar.splines,blockSplineUnsupported:planar.splineUnsupported,blockHatchUnsupported:planar.hatchUnsupported,blockRegionUnsupported:planar.regionUnsupported,blockEllipseUnsupported:planar.ellipseUnsupported,evidenceBytes:(evidence.evidenceBytes??0)+planar.evidenceBytes};
   }
  }else fallback=complete.receipt;
 }
 if(!bulkComplete&&handles.size){
  const directEvidence=await loadCadDrawingSourceEvidence({projectId:snapshot.projectId,file:snapshot.file,binding:snapshot.binding,handles:[...handles],signal,...(onProgress?{onProgress:(completed:number,total:number)=>reportProgress('direct-evidence',completed,total)}:{})});
  assertCurrent();
  evidence={...directEvidence,evidenceBytes:(evidence.evidenceBytes??0)+(directEvidence.evidenceBytes??0)};
 }else if(bulkComplete&&handles.size)reportProgress('direct-evidence',handles.size,handles.size);
 assertCurrent();assertSourceEvidenceVertexBudget(evidence);
 if(requests.size&&!bulkComplete){
  const blockEvidence=await loadCadDrawingBlockSourceEvidence({projectId:snapshot.projectId,file:snapshot.file,binding:snapshot.binding,requests:[...requests.values()],maximumEvidenceBytes:32*1024*1024-(evidence.evidenceBytes??0),signal,...(onProgress?{onProgress:(completed:number)=>reportProgress('block-evidence',completed,blockTotal)}:{})});
  assertCurrent();
  evidence={...evidence,blockPolylines:blockEvidence.polylines,blockUnsupported:blockEvidence.unsupported,evidenceBytes:(evidence.evidenceBytes??0)+blockEvidence.evidenceBytes};
  assertSourceEvidenceVertexBudget(evidence);
 }else if(bulkComplete&&requests.size){
  if(handles.size)reportProgress('block-evidence',0,blockTotal);
  reportProgress('block-evidence',requests.size,blockTotal);
 }
 const fastPlanarCount=planarRequests.size-remainingPlanarRequests.length;
 if(fastPlanarCount)reportProgress('block-evidence',requests.size+fastPlanarCount,blockTotal);
 if(remainingPlanarRequests.length){
  const blockEvidence=await loadCadDrawingPlanarBlockSourceEvidence({projectId:snapshot.projectId,file:snapshot.file,binding:snapshot.binding,requests:remainingPlanarRequests,...(rootMetadata?{rootMetadata}:{}),maximumEvidenceBytes:32*1024*1024-(evidence.evidenceBytes??0),signal,...(onProgress?{onProgress:(completed:number)=>reportProgress('block-evidence',requests.size+fastPlanarCount+completed,blockTotal)}:{})});
  assertCurrent();
  evidence={...evidence,blockSplines:orderedPlanarEvidence(planarRequests.keys(),evidence.blockSplines,blockEvidence.splines),blockSplineUnsupported:orderedPlanarEvidence(planarRequests.keys(),evidence.blockSplineUnsupported,blockEvidence.splineUnsupported),blockHatches:orderedPlanarEvidence(planarRequests.keys(),evidence.blockHatches,blockEvidence.hatches),blockHatchUnsupported:orderedPlanarEvidence(planarRequests.keys(),evidence.blockHatchUnsupported,blockEvidence.hatchUnsupported),blockRegions:orderedPlanarEvidence(planarRequests.keys(),evidence.blockRegions,blockEvidence.regions),blockRegionUnsupported:orderedPlanarEvidence(planarRequests.keys(),evidence.blockRegionUnsupported,blockEvidence.regionUnsupported),blockEllipses:orderedPlanarEvidence(planarRequests.keys(),evidence.blockEllipses,blockEvidence.ellipses),blockEllipseUnsupported:orderedPlanarEvidence(planarRequests.keys(),evidence.blockEllipseUnsupported,blockEvidence.ellipseUnsupported),evidenceBytes:(evidence.evidenceBytes??0)+blockEvidence.evidenceBytes};
  assertSourceEvidenceVertexBudget(evidence);
 }
 if(nestedRequests.size){
  const names=new Set<string>();
  for(const request of nestedRequests.values()){names.add(request.definitionBlockName);if(names.size>20)break;}
  let definitionInventory:CadDefinitionInventoryHint|undefined;
  if(names.size<=20){
   const containers=new Map([...names].map(name=>[name,{matches:0,sceneRows:0}]));
   for(const block of scene.blocks){const container=containers.get(block[1]);if(container){container.matches++;container.sceneRows+=block[3].length;}}
   const selected=[...containers].map(([blockName,value])=>({blockName,...value}));
   if(selected.every(container=>container.matches===1)&&selected.reduce((sum,container)=>sum+container.sceneRows,0)<=200)
    definitionInventory=selected.map(({blockName,sceneRows})=>({blockName,sceneRows}));
  }
  const nested=await loadCadDrawingNestedPolylineBlockSourceEvidence({projectId:snapshot.projectId,file:snapshot.file,binding:snapshot.binding,requests:[...nestedRequests.values()],...(rootMetadata?{rootMetadata}:{}),...(definitionInventory?{definitionInventory}:{}),maximumEvidenceBytes:32*1024*1024-(evidence.evidenceBytes??0),signal,...(onProgress?{onProgress:(completed:number)=>reportProgress('block-evidence',requests.size+planarRequests.size+completed,blockTotal)}:{})});
  assertCurrent();
  evidence={...evidence,nestedPolylines:nested.polylines,nestedPolylineUnsupported:nested.unsupported,evidenceBytes:(evidence.evidenceBytes??0)+nested.evidenceBytes};
  assertSourceEvidenceVertexBudget(evidence);
 }
 assertCurrent();
 if(directSplines.size){const unsupported=new Map(evidence.splinesUnsupported);for(const handle of directSplines){const reason=evidence.unsupported.get(handle);if(reason)unsupported.set(handle,reason);}if(unsupported.size)evidence={...evidence,splinesUnsupported:cadDrawingSourceEvidenceMap(unsupported)};}
 reportProgress('conversion',0,1);
 const prepared=cadPrepareDrawingSourceCopy(scene,snapshot.preview,snapshot.binding,snapshot.options,evidence);
 if(fallback)prepared.report.warnings.push('The complete quantity export ended before artifact delivery. Existing bounded source evidence was used. Request key '+fallback.requestKey+(fallback.task?' job '+fallback.task.jobId:'')+(fallback.diagnostic?' ('+fallback.diagnostic+')':''));
 assertCurrent();
 reportProgress('conversion',1,1);
 return prepared;
}

/** Every evidence family shares the existing source-copy vertex allowance. */
function assertSourceEvidenceVertexBudget(evidence:CadDrawingSourceEvidenceResult){
 const polylines=[...evidence.polylines.values(),...evidence.blockPolylines?.values()??[],...evidence.nestedPolylines?.values()??[]];
 const regions=[...evidence.hatches?.values()??[],...evidence.blockHatches?.values()??[],...evidence.regions?.values()??[],...evidence.blockRegions?.values()??[]];
 const splines=[...evidence.splines?.values()??[],...evidence.blockSplines?.values()??[]];
 const vertices=splines.reduce((sum,entry)=>sum+('sourceSpline' in entry?entry.sourceSpline.controlPoints.length:entry.sourceFitSpline.fitPoints.length),0)+polylines.reduce((sum,entry)=>sum+entry.points.length,0)+regions.reduce((sum,entry)=>sum+entry.loops.reduce((count,loop)=>count+loop.points.length,0),0);
 if(vertices>cadDrawingLimits.vertices)throw Error('Combined source evidence exceeds the drawing vertex budget.');
}

function orderedPlanarEvidence<V>(keys:Iterable<string>,first:ReadonlyMap<string,V>|undefined,second:ReadonlyMap<string,V>|undefined):ReadonlyMap<string,V>{
 const merged=new Map([...first??[],...second??[]]);
 return cadDrawingSourceEvidenceMap(new Map([...keys].flatMap(key=>{const value=merged.get(key);return value===undefined?[]:[[key,value] as const];})));
}
