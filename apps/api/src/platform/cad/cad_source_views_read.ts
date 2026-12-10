import type {PlatformOperationContext} from '../operations/platform_operation_registry.js';
import type {CadSourceViewReadRequest} from './cad_contract.js';
import type {CadSourceViewResult} from './cad_source_views_contract.js';
import {projectCadSourceLineFrames,validateCadSourceViewIdentity} from './cad_source_views_contract.js';
import {CadError,cadDenied,cadDigest,cadSourceAuthority,withCadSourceBytes,type CadSourceServices} from './cad_source.js';
import {fitsCadResultBudget} from './cad_result_budget.js';
import {parseCadViewAreaFramePage,readCadViewAreaFramePage} from './cad_view_area_frame_page.js';

const hash=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const name=(v:unknown):v is string=>typeof v==='string'&&!!v&&v===v.trim()&&v.length<=256&&!/[\u0000-\u001f]/u.test(v);
const anchor=(v:unknown):v is number[]=>Array.isArray(v)&&v.length===3&&v.every(n=>typeof n==='number'&&Number.isFinite(n));
const text=(v:unknown,max=256):v is string=>typeof v==='string'&&Buffer.byteLength(v)<=max;
const entity=(v:unknown):v is string=>typeof v==='string'&&/^cad-entity:[a-f0-9]{32}$/u.test(v);
const count=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>=0&&Number(v)<=5000;
const invalid=():never=>cadDenied('CAD source view result does not match its source evidence.',502);

// Only validated view projections are retained. Every page still reads its source bytes and native area rows.
const viewPageHints=new WeakMap<CadSourceServices,Map<string,{serialized:string;expires:number}>>();
const maximumHintBytes=128*1024,maximumHints=32,hintLifetimeMs=60_000;

/** Domain validates trusted-port output too; raw provider extras never cross the operation boundary. */
function projectResult(raw:CadSourceViewResult,source:Awaited<ReturnType<typeof cadSourceAuthority>>,request:CadSourceViewReadRequest):CadSourceViewResult {
 const r=structuredClone(raw),identity=validateCadSourceViewIdentity(r.identity),selection={frameLayer:request.frameLayer,titleLayer:request.titleLayer,layoutName:request.layoutName,...(request.includeLineFrames===true?{includeLineFrames:true}:{})};
 if(r.kind!=='cad.source-view-candidates.v1'||identity.sourceSha256!==source.file!.sha256||identity.unitPolicySha256!==source.units.identity
  ||Object.entries(selection).some(([k,v])=>r.selection?.[k as keyof typeof selection]!==v)
  ||!hash(r.sourceSnapshots?.outlines)||!hash(r.sourceSnapshots?.texts)||!hash(r.contextInputSha256)
  ||!count(r.sourceRows?.outlines)||!count(r.sourceRows?.texts)||r.coverage?.scope!=='selected_source_layout_and_layers'||r.coverage.sourceSelectionComplete!==true
  ||r.coverage.wholeDrawingViewInventoryComplete!==false||r.coverage.blockDefinitionsExpanded!==false
  ||r.viewBoundaryConfirmed!==false||r.quantityEligible!==false||r.scopeAdditive!==false||r.professionalBoqComplete!==false
  ||!Array.isArray(r.titles)||r.titles.length>r.sourceRows.texts||!Array.isArray(r.rectangles)||r.rectangles.length>r.sourceRows.outlines)return invalid();
 const titles=r.titles.map(t=>{
  if(!entity(t.entityId)||!text(t.handle)||!text(t.text,1024*1024)||!text(t.plainText,1024*1024)||t.layer!==selection.titleLayer||t.layoutName!==selection.layoutName
   ||!anchor(t.nativeAnchor)||t.viewKindConfirmed!==false||!['plan','elevation','section','detail','system','schematic'].includes(t.viewKindCandidate))return invalid();
  return {entityId:t.entityId,handle:t.handle,text:t.text,plainText:t.plainText,layer:t.layer,layoutName:t.layoutName,nativeAnchor:t.nativeAnchor,viewKindCandidate:t.viewKindCandidate,viewKindConfirmed:false as const};
 });
 const titleIds=new Set(titles.map(t=>t.entityId));if(titleIds.size!==titles.length)return invalid();
 const rectangles=r.rectangles.map(rect=>{
  if(!entity(rect.entityId)||!text(rect.handle)||!text(rect.geometryJson,1024*1024)||!Array.isArray(rect.nativeCorners)||rect.nativeCorners.length!==4||!rect.nativeCorners.every(anchor)
   ||!Array.isArray(rect.titleEntityIds)||rect.titleEntityIds.some(id=>!titleIds.has(id))||new Set(rect.titleEntityIds).size!==rect.titleEntityIds.length||rect.viewBoundaryConfirmed!==false)return invalid();
  return {entityId:rect.entityId,handle:rect.handle,geometryJson:rect.geometryJson,nativeCorners:rect.nativeCorners,titleEntityIds:rect.titleEntityIds,viewBoundaryConfirmed:false as const};
 });
 if(new Set(rectangles.map(r=>r.entityId)).size!==rectangles.length||r.titleContainingRectangleCount!==rectangles.filter(r=>r.titleEntityIds.length).length)return invalid();
 let lineFrames;
 try{lineFrames=projectCadSourceLineFrames(r.lineFrames,selection,titleIds,r.sourceRows.outlines);}catch{return invalid();}
 return {kind:r.kind,identity,selection,sourceSnapshots:{outlines:r.sourceSnapshots.outlines,texts:r.sourceSnapshots.texts},sourceRows:{outlines:r.sourceRows.outlines,texts:r.sourceRows.texts},contextInputSha256:r.contextInputSha256,
  titles,rectangles,titleContainingRectangleCount:r.titleContainingRectangleCount,...(lineFrames?{lineFrames}:{}),
  coverage:{scope:'selected_source_layout_and_layers',sourceSelectionComplete:true,wholeDrawingViewInventoryComplete:false,blockDefinitionsExpanded:false},
  viewBoundaryConfirmed:false,quantityEligible:false,scopeAdditive:false,professionalBoqComplete:false};
}
export async function readCadSourceViews(services:CadSourceServices,context:PlatformOperationContext,request:CadSourceViewReadRequest,
 continuationAuthority?:{credential:string;scope:string}){
 const keys=['action','fileId','sourceSha256','expectedCatalogSha256','expectedUnitPolicySha256','expectedEngineRevision','frameLayer','titleLayer','layoutName','includeLineFrames','areaFramePage'];
 if(Object.keys(request).some(k=>!keys.includes(k))||!name(request.fileId)||!hash(request.sourceSha256)||!hash(request.expectedCatalogSha256)||!hash(request.expectedUnitPolicySha256)||!hash(request.expectedEngineRevision)
  ||request.includeLineFrames!==undefined&&typeof request.includeLineFrames!=='boolean'
  ||![request.frameLayer,request.titleLayer,request.layoutName].every(name))return cadDenied('CAD views require exact source pins and literal layout/layer selection.',400);
 if(request.areaFramePage!==undefined&&request.includeLineFrames!==true)return cadDenied('CAD area frame review requires includeLineFrames.',400);
 const areaRequest=request.areaFramePage===undefined?undefined:parseCadViewAreaFramePage(request.areaFramePage);
 const source=await cadSourceAuthority(services,context,request,request);
 if(/\.pdf$/iu.test(source.file!.fileName))return cadDenied('View candidates require an original DWG or DXF source.',422);
 const port=services.engine.sourceViews;if(!port)return cadDenied('Native source view reading is unavailable.',503);
 const hintOwner=areaRequest&&continuationAuthority?cadDigest({credential:continuationAuthority.credential,scope:continuationAuthority.scope,fingerprint:source.fingerprint,file:source.pin,
  selection:[request.layoutName,request.frameLayer,request.titleLayer]}):undefined;
 const requestedHint=hintOwner&&areaRequest?.expectedSnapshotId?cadDigest([hintOwner,areaRequest.expectedSnapshotId]):undefined;
 let hints=hintOwner?viewPageHints.get(services):undefined;
 const hint=requestedHint?hints?.get(requestedHint):undefined;
 const cached=hint&&hint.expires>Date.now()?JSON.parse(hint.serialized) as CadSourceViewResult:undefined;
 if(requestedHint&&hint&&!cached)hints?.delete(requestedHint);
 let retainedProjection:CadSourceViewResult|undefined;
 const value=await withCadSourceBytes(source,context.signal,async content=>{
  await source.assertCurrent();
  let projected=cached;
  if(!projected){
   const result=await port.read({fileName:source.file!.fileName,content,projectUnitPolicy:source.units.policy,frameLayer:request.frameLayer,titleLayer:request.titleLayer,layoutName:request.layoutName,...(request.includeLineFrames===true?{includeLineFrames:true}:{}),authorize:()=>source.assertCurrent()},context.signal??new AbortController().signal);
   await source.assertCurrent();projected=projectResult(result,source,request);
   if(hintOwner)retainedProjection=projected;
  }
  const areaFrameReview=areaRequest?await readCadViewAreaFramePage(projected,areaRequest,async query=>{
   await source.assertCurrent();context.signal?.throwIfAborted();
   const page=await services.engine.query({fileName:source.file!.fileName,content,projectUnitPolicy:source.units.policy,query,authorize:()=>source.assertCurrent()},context.signal);
   await source.assertCurrent();context.signal?.throwIfAborted();
   return page;
  }).catch(error=>{if(requestedHint)hints?.delete(requestedHint);throw error;}):undefined;
  const value={source:source.pin!,...projected,...(areaFrameReview?{areaFrameReview}:{}),candidateOnly:true as const};
  if(!fitsCadResultBudget(value)){
   const message='Source view evidence exceeds the response budget; select narrower source layers.';
   if(areaRequest)throw new CadError('cad_view_area_page_budget',message,413);
   return cadDenied(message,413);
  }
  return value;
 });
 await source.assertCurrent();
 if(hintOwner&&retainedProjection&&value.areaFrameReview){
  const serialized=JSON.stringify(retainedProjection);
  if(Buffer.byteLength(serialized)<=maximumHintBytes){
   const key=cadDigest([hintOwner,value.areaFrameReview.page.snapshotId]);
   if(!hints){hints=new Map();viewPageHints.set(services,hints);}
   const now=Date.now();
   for(const [id,entry] of hints)if(entry.expires<=now)hints.delete(id);
   hints.delete(key);hints.set(key,{serialized,expires:now+hintLifetimeMs});
   while(hints.size>maximumHints)hints.delete(hints.keys().next().value!);
  }
 }
 return {source,value};
}
