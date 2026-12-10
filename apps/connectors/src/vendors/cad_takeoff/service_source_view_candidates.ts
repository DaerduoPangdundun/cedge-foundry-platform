import {createHash} from 'node:crypto';
import type {DataConnectionConnectorPreviewRecordsRequest,DataConnectionConnectorPreviewRecordsResponse} from '#shared/data-connection';
import type {CadBridgeDispatch} from './bridge_contract.js';
import type {CadTakeoffConnectorServiceConfig} from './service_config.js';
import {createCompleteProjectionIdentityReader} from './service_complete_quantity.js';
import type {CadCompleteQuantityIdentity,CadCompleteQuantityIdentityRequest} from './service_complete_quantity.js';
import type {DataConnectionConnectorRuntime} from '../../connector_runtime.js';
import {parseObjectRef,objectRefFor} from './service_sources.js';
import {bridgeRequest} from './service_request.js';
import {cadExecutionContext,cadExecutionRequest,cadExecutionRemainingMs} from './bridge_execution.js';
import {CAD_TAKEOFF_CONNECTOR_ID,CAD_TAKEOFF_SOURCE_TYPE_ID} from './service_manifest.js';
import {BuildingModelError} from './modeling/contract.js';

export interface CadSourceLayoutViewRequest {
 objectRef:string;sourceSha256:string;runtimeSha256:string;unitPolicySha256?:string;
 frameLayer:string;titleLayer:string;layoutName:string;includeLineFrames?:boolean;
}
export type CadSourceLayoutViewRuntimeRequest=CadSourceLayoutViewRequest & {config?:Record<string,unknown>};
export type CadSourceLayoutViewResult=Awaited<ReturnType<ReturnType<typeof createSourceLayoutViewCandidateReader>>>;
export interface CadSourceLayoutViewRuntime extends DataConnectionConnectorRuntime {
 readSourceLayoutViewIdentity(request:CadCompleteQuantityIdentityRequest):Promise<CadCompleteQuantityIdentity>;
 readSourceLayoutViewCandidates(request:CadSourceLayoutViewRuntimeRequest,authorize:()=>Promise<void>):Promise<CadSourceLayoutViewResult>;
}
export function isCadSourceLayoutViewRuntime(runtime:DataConnectionConnectorRuntime):runtime is CadSourceLayoutViewRuntime {
 return 'readSourceLayoutViewIdentity' in runtime && typeof runtime.readSourceLayoutViewIdentity==='function'
  && 'readSourceLayoutViewCandidates' in runtime && typeof runtime.readSourceLayoutViewCandidates==='function';
}
type Row=Record<string,string>;
const fail=():never=>{throw Error('CAD source view candidate evidence or selection changed');};
const object=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=='object'||Array.isArray(v))return fail();return v as Record<string,unknown>;};
const hash=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const sameRow=(a:Record<string,unknown>,b:Record<string,unknown>)=>Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>a[k]===b[k]);
const canonical=(v:unknown):unknown=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,x])=>[k,canonical(x)])):v;
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');

/** Internal selected-layout reader. The caller owns its original principal and
 * source lease; every async phase calls that owner's live authorize callback.
 * No raw coordinates, native command or source path are accepted from a client.
 * This port is not an HTTP route or an approved/whole-drawing view inventory. */
export function createSourceLayoutViewCandidateReader(config:CadTakeoffConnectorServiceConfig,
 readRecords:(request:DataConnectionConnectorPreviewRecordsRequest)=>Promise<DataConnectionConnectorPreviewRecordsResponse>,bridge:CadBridgeDispatch){
 const identity=createCompleteProjectionIdentityReader(config,'entities');
 return async(request:CadSourceLayoutViewRequest,authorize:()=>Promise<void>)=>{
  const keys=['objectRef','sourceSha256','runtimeSha256','unitPolicySha256','frameLayer','titleLayer','layoutName','includeLineFrames'];
  if(Object.keys(request).some(k=>!keys.includes(k))||!hash(request.sourceSha256)||!hash(request.runtimeSha256)
   ||request.unitPolicySha256!==undefined&&!hash(request.unitPolicySha256)
   ||request.includeLineFrames!==undefined&&typeof request.includeLineFrames!=='boolean'
   ||['frameLayer','titleLayer','layoutName'].some(k=>{const v=request[k as keyof CadSourceLayoutViewRequest];return typeof v!=='string'||!v||v!==v.trim()||v.length>256;}))return fail();
  const selected=structuredClone(request),drawing=parseObjectRef(selected.objectRef);if(drawing.table!=='entities')return fail();
  const execution=cadExecutionRequest(bridgeRequest(config,{operation:'context_evidence'}),config.timeoutMs);
  const gate=async()=>{cadExecutionRemainingMs(execution);await authorize();cadExecutionRemainingMs(execution);};
  await gate();const first=await cadExecutionContext.run(execution,()=>identity(selected));if(first.runtimeSha256!==selected.runtimeSha256)return fail();await gate();
  let bytes=0;
  const read=async(layer:string,textOnly:boolean)=>{
   const rows:Row[]=[],ids=new Set<string>();let offset=0,snapshot:string|undefined,total:number|undefined,schema:string|undefined;
   for(;;){
    await gate();
    const response=structuredClone(await cadExecutionContext.run(execution,()=>readRecords({operation:'previewRecords',connectorId:CAD_TAKEOFF_CONNECTOR_ID,sourceTypeId:CAD_TAKEOFF_SOURCE_TYPE_ID,
     objectRef:objectRefFor(drawing.relativePath,'entities'),limit:200,offset,...(snapshot?{expectedSnapshotId:snapshot}:{}),
     filters:{layer,containerType:'layout',containerName:selected.layoutName,...(textOnly?{entityType:['TEXT','MTEXT']}: {})}})));
    await gate();const page=response.page,metadata=object(response.cadNativeMetadata);
    if(!response.ok||metadata.schemaVersion!=='cad-native-preview-metadata.v1'||metadata.table!=='entities'||metadata.sourceSha256!==selected.sourceSha256||metadata.kernelSha256!==first.kernelSha256
     ||metadata.snapshotId!==page?.snapshotId||!page||page.sourceSha256!==selected.sourceSha256
     ||page.offset!==offset||page.returnedRows!==response.rows.length||response.rows.length>200||!hash(page.snapshotId)
     ||!Number.isSafeInteger(page.totalRows)||page.totalRows<offset+response.rows.length||page.totalRows>5000||response.rowCount!==page.totalRows
     ||page.nextOffset!==(offset+response.rows.length<page.totalRows?offset+response.rows.length:null)||!response.rows.length&&page.nextOffset!==null
     ||snapshot&&snapshot!==page.snapshotId||total!==undefined&&total!==page.totalRows)return fail();
    const fields=response.fields.map(f=>f.name);if(fields.length>256||new Set(fields).size!==fields.length)return fail();
    if(schema!==undefined&&schema!==JSON.stringify(fields))return fail();schema=JSON.stringify(fields);snapshot=page.snapshotId;total=page.totalRows;
    for(const cells of response.rows){
     if(cells.length!==fields.length||cells.some(c=>typeof c!=='string'||Buffer.byteLength(c)>1024*1024))return fail();
     const row=Object.fromEntries(fields.map((f,i)=>[f,cells[i]!])) as Row;
     if(row.drawingId!=='cad-drawing:'+selected.sourceSha256.slice(0,32)||!/^cad-entity:[a-f0-9]{32}$/.test(row.entityId??'')
      ||ids.has(row.entityId!)||row.layer!==layer||row.containerType!=='layout'||row.containerName!==selected.layoutName
      ||typeof row.geometryJson!=='string'||textOnly&&!['TEXT','MTEXT'].includes(row.entityType??''))return fail();
     bytes+=Buffer.byteLength(JSON.stringify(row));if(bytes>16*1024*1024)throw Error('CAD selected view source evidence exceeds 16 MiB');
     ids.add(row.entityId!);rows.push(row);
    }
    if(page.nextOffset===null)break;offset=page.nextOffset;
   }
   return {rows,snapshotId:snapshot!,rowCount:rows.length};
  };
  // Sequential reads isolate adapters that reuse mutable result objects.
  const outlines=await read(selected.frameLayer,false),texts=await read(selected.titleLayer,true);
  const current=async()=>{await gate();if(digest(await cadExecutionContext.run(execution,()=>identity(selected)))!==digest(first))return fail();await gate();};
  await current();
  const context=async(command:'inspect_floor_title_candidates'|'inspect_view_frame_candidates',input:unknown,args:string[]=[])=>{
   await gate();const result=structuredClone(await bridge({...execution,contextCommand:command,contextInput:input,contextArguments:args}));await gate();
   if(!result.ok||result.operation!=='context_evidence'||result.contextCommand!==command||result.evidenceAuthority!=='candidate_only_not_source_verified_or_approved'
    ||typeof result.contextOutput!=='string'||Buffer.byteLength(result.contextOutput)>16*1024*1024)return fail();
   return result.contextOutput;
  };
  const titles=(await context('inspect_floor_title_candidates',texts.rows.map(r=>JSON.stringify(r)).join('\n'),['--entities','--view-context'])).split('\n').filter(Boolean).map(line=>object(JSON.parse(line)));
  const textIds=new Map(texts.rows.map(r=>[r.entityId,r])),titleIds=new Set<string>();
  for(const title of titles){const row=textIds.get(String(title.entityId));if(!row||titleIds.has(row.entityId!))return fail();titleIds.add(row.entityId!);
   const geometry=object(JSON.parse(row.geometryJson!));
   if(title.drawingId!==row.drawingId||title.containerName!==row.containerName||title.coordinateSpace!=='layout_native'||title.plainText!==row.text
    ||JSON.stringify(title.nativeAnchor)!==JSON.stringify(geometry.insert)||title.viewKindConfirmed!==false||title.viewAssociationConfirmed!==false||title.installationMultiplier!==null)return fail();
  }
  // The layer receipt includes all entities, while the geometry command receives only supported edge types.
  const includeLineFrames=selected.includeLineFrames===true;
  const frameEntities=outlines.rows.filter(row=>row.entityType==='LWPOLYLINE'||includeLineFrames&&row.entityType==='LINE');
  const input={drawingId:'cad-drawing:'+selected.sourceSha256.slice(0,32),entities:frameEntities,titles,includeLineFrames,includeRectangleInventory:true};
  if(includeLineFrames&&Buffer.byteLength(JSON.stringify(input))>900*1024)
   throw new BuildingModelError('cad_source_view_budget','The selected frame layer exceeds the native line frame input budget.',413);
  const output=object(JSON.parse(await context('inspect_view_frame_candidates',input)));
  if(output.schemaVersion!=='native-view-frame-candidates-v1'||output.drawingId!==input.drawingId||output.viewBoundaryConfirmed!==false
   ||!Array.isArray(output.rectangleInventory)||!Array.isArray(output.candidates)||output.rectangleCount!==output.rectangleInventory.length
   ||output.titleContainingRectangleCount!==output.candidates.length||output.rectangleInventory.length>5000)return fail();
  const sourceIds=new Map(frameEntities.map(r=>[r.entityId,r]));
  const verifiedSourceKey=(source:Record<string,unknown>)=>{
   if(source.entityType==='LINE_FRAME_CANDIDATE'){
    if(!includeLineFrames||source.drawingId!==input.drawingId||source.layer!==selected.frameLayer||source.containerType!=='layout'||source.containerName!==selected.layoutName
     ||!Array.isArray(source.sourceLines)||source.sourceLines.length<4||source.sourceLines.length>frameEntities.length)return fail();
    const ids=source.sourceLines.map(value=>{
     const line=object(value),original=sourceIds.get(String(line.entityId));
     if(!original||original.entityType!=='LINE'||!sameRow(line,original))return fail();
     return original.entityId!;
    });
    if(new Set(ids).size!==ids.length)return fail();
    return 'lines:'+ids.sort().join(',');
   }
   const row=sourceIds.get(String(source.entityId));
   if(!row||row.entityType!=='LWPOLYLINE'||!sameRow(source,row))return fail();
   return row.entityId!;
  };
  for(const value of [...output.rectangleInventory,...output.candidates]){const item=object(value);
   if(item.viewBoundaryConfirmed!==false||item.installationMultiplier!==null||!Array.isArray(item.nativeCorners)||item.nativeCorners.length!==4
    ||item.nativeCorners.some(p=>!Array.isArray(p)||p.length!==3||p.some(n=>typeof n!=='number'||!Number.isFinite(n)))||!Array.isArray(item.containedTitles)
    ||item.containedTitles.some(t=>!titles.some(source=>digest(t)===digest(source))))return fail();
  }
  const inventory=output.rectangleInventory.map(value=>{
   const {longestEdgeDrawingUnits,...shared}=object(value);
   if(typeof longestEdgeDrawingUnits!=='number'||!Number.isFinite(longestEdgeDrawingUnits)||longestEdgeDrawingUnits<=0)return fail();
   return shared;
  }),candidates=output.candidates.map(object);
  const inventoryById=new Map(inventory.map(item=>[verifiedSourceKey(object(item.sourceRectangle)),item]));
  const candidateIds=new Set(candidates.map(item=>verifiedSourceKey(object(item.sourceRectangle))));
  const lineCount=inventory.filter(item=>object(item.sourceRectangle).entityType==='LINE_FRAME_CANDIDATE').length;
  if(inventoryById.size!==inventory.length||candidateIds.size!==candidates.length||inventory.length-lineCount>outlines.rowCount
   ||includeLineFrames&&(output.lineJoinContract!=='exact_xyz_endpoints_same_domain_container_layer'||output.lineRectangleCount!==lineCount||output.polylineRectangleCount!==inventory.length-lineCount)
   ||candidates.some(item=>!(item.containedTitles as unknown[]).length||digest(inventoryById.get(verifiedSourceKey(object(item.sourceRectangle)))??null)!==digest(item))
   ||[...inventoryById].some(([id,item])=>(item.containedTitles as unknown[]).length>0&&!candidateIds.has(id)))return fail();
  await current();
  return {kind:'cad.source-layout-view-candidates.v1' as const,identity:structuredClone(first),selection:{frameLayer:selected.frameLayer,titleLayer:selected.titleLayer,layoutName:selected.layoutName,...(includeLineFrames?{includeLineFrames:true}:{})},
   sourceSnapshots:{outlines:outlines.snapshotId,texts:texts.snapshotId},sourceRows:{outlines:outlines.rowCount,texts:texts.rowCount},
   contextInputSha256:digest(input),titles:structuredClone(titles),nativeCandidates:structuredClone(output),
   coverage:{scope:'selected_source_layout_and_layers',sourceSelectionComplete:true,wholeDrawingViewInventoryComplete:false,blockDefinitionsExpanded:false},
   viewBoundaryConfirmed:false as const,scopeAdditive:false as const,quantityEligible:false as const,professionalBoqComplete:false as const};
 };
}
