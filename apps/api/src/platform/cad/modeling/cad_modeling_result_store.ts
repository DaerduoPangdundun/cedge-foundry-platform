import {createHash,randomUUID} from "node:crypto";
import {cadModelPartComponents} from "#shared/cad-model-preview";
import type {PlatformOperationContext} from "../../operations/platform_operation_registry.js";
import {PlatformOperationError} from "../../operations/platform_operation_registry.js";
import {cadDigest} from "../cad_source.js";
import {assertCadPreviewImage,bindCadPreviewImage,renderCadPreviewImage} from "../cad_preview_image.js";
import {cadModelPreviewTriangles} from "../cad_preview_svg.js";
import {cadModelingPreviewSchema,cadModelingFromSourceSchema,type CadModelingPreviewRequest,type CadModelingFromSourceRequest} from "./cad_modeling_contract.js";
import {inspectModelParameters,sourceComponentDimensions} from "./cad_modeling_revision.js";
import {CAD_MODELING_BUNDLE_SCHEMA,CAD_MODELING_CACHED_MODEL_BYTES,CAD_MODELING_CHUNK_BYTES,CAD_MODELING_EXPORT_FORMATS,CAD_MODELING_OPERATIONS,CAD_MODELING_RESULT_TTL_MS,type CadModelingExportFormat} from "./cad_modeling_operation_contract.js";
import type {CadModelingRuntime} from "./cad_modeling_authority.js";
import type {CadModelingLiveLink} from "./cad_modeling_live.js";
import {createCadModelingExportBundle,type CadModelingExportBundle} from "./cad_modeling_export_bundle.js";
import {compressIndexedViewport,packComponentViewport,STEP_VIEWPORT_DELTA_ENCODING,STEP_VIEWPORT_PAGE_BYTES,type ComponentViewportAsset} from "../../mcp/platform_mcp_step_viewport.js";

const MAX_MODELS=8,MAX_BYTES=64*1024*1024;
const MAX_REPLAY_HISTORY=32;
const sha=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");
const scope=(context:PlatformOperationContext)=>cadDigest({actor:context.actor,organizationId:context.organizationId,spaceId:context.spaceId,
  projectId:context.access.projectId,resourceId:context.access.resourceId,resourceType:context.access.resourceType});
const denied=(message="Modeling preview or its original credential is unavailable.",status=404):never=>{throw new PlatformOperationError("cad_modeling_result_unavailable",message,status);};
const mediaTypes:Record<CadModelingExportFormat,string>={step:"model/step",brep:"application/vnd.opencascade.brep",obj:"model/obj",parameters:"application/json",mesh:"application/json",provenance:"application/json"};
interface StoredExport {bytes:Buffer;sha256:string;mediaType:string}
interface ParentIdentity {modelId:string;requestDigest:string}
interface ModelEntry {scope:string;credential:string;expires:number;source:boolean;receipt:Record<string,unknown>;exports:Map<CadModelingExportFormat,StoredExport>;bundle?:CadModelingExportBundle;viewport?:ComponentViewportAsset;bytes:number;
  parameters:CadModelingPreviewRequest;sourceParameters?:CadModelingFromSourceRequest;runtime:CadModelingRuntime;readPins:Record<string,unknown>;
  parent?:ParentIdentity;live?:CadModelingLiveLink;assertOriginal():Promise<void>;originAuthority():Promise<void>}
interface CommitInput {context:PlatformOperationContext;credential:string;credentialExpiresAt?:string;source:boolean;model:Record<string,unknown>;runtime:CadModelingRuntime;
  requestDigest:string;readPins:Record<string,unknown>;sourceParameters?:Record<string,unknown>;live?:CadModelingLiveLink;focusComponentId?:string;assertOriginal():Promise<void>;originAuthority?:()=>Promise<void>}
interface RevisionParent {identity:ParentIdentity;entry:ModelEntry;replaceOriginal:boolean;replayKey:string;replayCredit?:string}
interface RevisionReplay {parentId:string;modelId:string;expires:number}

function followUp(source:boolean,modelId:string,requestDigest:string,pins:Record<string,unknown>,live?:CadModelingLiveLink,replaceOriginal=false){
  const args={...pins,modelId,expectedRequestDigest:requestDigest};
  return {inspect:{operation:source?CAD_MODELING_OPERATIONS.sourceInspect:CAD_MODELING_OPERATIONS.inspect,arguments:{...args,offset:0,limit:20}},
    revise:{operation:source?CAD_MODELING_OPERATIONS.sourceRevise:CAD_MODELING_OPERATIONS.revise,arguments:{...args,replaceOriginal,...(live?{liveSessionId:live.liveSessionId}:{})}}};
}

/** Bounded private parameters support real design iteration. No mesh is reverse-engineered into parameters. */
export function createCadModelingResultStore(options:{now?:()=>number}={}){
  const now=options.now??Date.now,entries=new Map<string,ModelEntry>();
  const released=new Map<string,{scope:string;credential:string;source:boolean;expires:number;assertOriginal():Promise<void>}>();
  const replayLedger=new Map<string,RevisionReplay>();
  const pendingEntries=new Map<string,{entry:ModelEntry;scope:object;assertCurrent():Promise<void>;abort():void}>();
  const pendingReleases=new Map<string,{entry:ModelEntry;scope:object;receipt:Record<string,unknown>;abort():void}>();
  const reservations=new Map<symbol,RevisionParent|undefined>(),revising=new Set<ModelEntry>();let bytes=0,stagedBytes=0;
  function expire(){
    for(const pending of pendingEntries.values())if(pending.entry.expires<=now())pending.abort();
    for(const pending of pendingReleases.values())if(pending.entry.expires<=now())pending.abort();
    for(const [id,item]of entries)if(item.expires<=now()&&!revising.has(item)){entries.delete(id);bytes-=item.bytes;}
    for(const [key,item]of replayLedger)if(item.expires<=now())replayLedger.delete(key);
  }
  const revisionKey=(input:Readonly<Record<string,unknown>>,context:PlatformOperationContext,credential:string,source:boolean)=>cadDigest({scope:scope(context),credential,source,
    parent:input.modelId,expectedRequestDigest:input.expectedRequestDigest,replaceOriginal:input.replaceOriginal===true,...(typeof input.liveSessionId==="string"?{liveSessionId:input.liveSessionId}:{}),
    ...(source?{componentId:input.componentId,changes:input.changes}:{commands:input.commands})});
  async function lookup(id:string,context:PlatformOperationContext,credential:string,source:boolean){
    expire();const entry=entries.get(id);
    if(!entry||entry.expires<=now()||entry.scope!==scope(context)||entry.credential!==credential||entry.source!==source)return denied();
    await entry.assertOriginal();context.signal?.throwIfAborted();
    if(entries.get(id)!==entry||entry.expires<=now())return denied();return entry;
  }
  function expected(entry:ModelEntry,value:unknown){if(typeof value!=="string"||value!==entry.receipt.requestDigest)return denied("The parent request digest changed or does not match this model.",409);}
  async function visualSource(input:Readonly<Record<string,unknown>>,context:PlatformOperationContext,credential:string,source:boolean){
    const modelId=String(input.modelId);
    const entry=await lookup(modelId,context,credential,source);
    const mesh=entry.exports.get("mesh");
    if(!mesh||mesh.sha256!==input.expectedArtifactSha256)return denied("The modeling mesh SHA does not match its receipt.",409);
    return {entry,mesh,pin:{modelId,meshSha256:mesh.sha256,requestDigest:String(entry.receipt.requestDigest)}};
  }
  function imageSource(input:Readonly<Record<string,unknown>>,context:PlatformOperationContext,credential:string,source:boolean){
    if(input.offset!==undefined||input.limit!==undefined||input.viewportSha256!==undefined)return denied("A model image requires a complete preview request.",400);
    return visualSource(input,context,credential,source);
  }
  function reserveReplay(parent:RevisionParent):RevisionParent{
    const credits=new Set<string>();let pending=0;
    for(const reservation of reservations.values()){
      if(!reservation)continue;
      if(reservation.replayCredit&&replayLedger.has(reservation.replayCredit))credits.add(reservation.replayCredit);
      else pending++;
    }
    const retired=(replay:RevisionReplay,replacedId?:string)=>(replay.parentId===replacedId||!entries.has(replay.parentId))
      &&(replay.modelId===replacedId||!entries.has(replay.modelId));
    if(replayLedger.size+pending>=MAX_REPLAY_HISTORY){
      // Neither endpoint can execute an old revision after both previews retire.
      for(const [key,replay] of replayLedger){
        if(!credits.has(key)&&retired(replay))replayLedger.delete(key);
        if(replayLedger.size+pending<MAX_REPLAY_HISTORY)break;
      }
    }
    if(replayLedger.size+pending<MAX_REPLAY_HISTORY)return parent;
    if(parent.replaceOriginal){
      for(const [key,replay] of replayLedger){
        if(!credits.has(key)&&retired(replay,parent.identity.modelId))return {...parent,replayCredit:key};
      }
    }
    throw new PlatformOperationError("cad_modeling_capacity","The revision history for live previews is full. Save a version and replace the current preview, or release an unneeded preview.",429);
  }
  function reserve(parent?:RevisionParent){
    expire();
    if(parent&&(entries.get(parent.identity.modelId)!==parent.entry||parent.entry.expires<=now()))
      return denied("The parent preview is unavailable.",409);
    if(parent&&revising.has(parent.entry))
      throw new PlatformOperationError("cad_modeling_revision_pending","A revision or release is already running for this preview.",409);
    const replacedBytes=parent?.replaceOriginal?parent.entry.bytes:0;
    const availableBytes=()=>MAX_BYTES-bytes-stagedBytes+replacedBytes;
    const capacity=()=>new PlatformOperationError("cad_modeling_capacity","The bounded preview cache is full; release a preview or explicitly replace this parent.",429);
    let slots=entries.size;
    for(const pending of reservations.values())slots+=pending?.replaceOriginal?0:1;
    if(slots+(parent?.replaceOriginal?0:1)>MAX_MODELS||availableBytes()<=0)throw capacity();
    if(parent)parent=reserveReplay(parent);
    const token=Symbol("cad-model-reservation");reservations.set(token,parent);if(parent)revising.add(parent.entry);let active=true,preparedId:string|undefined;
    let preparedCost=0;
    const release=()=>{if(active){active=false;stagedBytes-=preparedCost;reservations.delete(token);if(parent)revising.delete(parent.entry);if(preparedId)pendingEntries.delete(preparedId);}};
    const stage=(input:CommitInput,pendingScope?:object)=>{
      expire();
      if(!active)return denied("Modeling preview reservation is unavailable.",409);
      if(preparedId)return denied("Modeling preview reservation is already prepared.",409);
      input.context.signal?.throwIfAborted();
      if(parent&&(entries.get(parent.identity.modelId)!==parent.entry||parent.entry.expires<=now()||parent.entry.scope!==scope(input.context)
        ||parent.entry.credential!==input.credential||parent.entry.source!==input.source||parent.entry.receipt.requestDigest!==parent.identity.requestDigest))
        return denied("The selected parent preview changed before the revision could commit.",409);
      const parsed=cadModelingPreviewSchema.safeParse(input.model.parameters);
      const sourceParsed=input.source?cadModelingFromSourceSchema.safeParse(input.sourceParameters):undefined;
      if(!parsed.success||sourceParsed&&!sourceParsed.success)return denied("Native model parameters or original source request are unavailable.",502);
      const parameters=parsed.data,sourceParameters=sourceParsed?.success?sourceParsed.data:undefined,model=input.model;
      const componentIds=cadModelPartComponents(parameters).map(item=>item.id);
      const focusComponentId=parent&&input.focusComponentId&&componentIds.includes(input.focusComponentId)?input.focusComponentId:undefined;
      const parametersSha256=cadDigest(parameters),formats=new Map<CadModelingExportFormat,StoredExport>();
      for(const format of CAD_MODELING_EXPORT_FORMATS){
        const text=format==="parameters"?JSON.stringify(parameters):format==="mesh"?JSON.stringify({units:"m",axis:"Z_UP",parts:model.parts,componentMeshes:model.componentMeshes})
          :format==="provenance"?JSON.stringify({backend:model.backend,version:model.version,modelDigest:model.modelDigest,components:model.components,
            runtime:input.runtime,geometry:model.geometry,stepInspection:model.stepInspection,requestDigest:input.requestDigest,parametersSha256,
            ...(!input.source&&parameters.composition==="assembly"&&focusComponentId?{focusComponentId}:{}),
            ...(parent?{parent:parent.identity,replacedOriginal:parent.replaceOriginal}:{}),source:model.source??null,sourceParameters:sourceParameters??null,engineeringValidated:false}):model[format];
        if(typeof text!=="string"||!text.length)return denied("Native modeling export is missing.",502);
        const data=Buffer.from(text);formats.set(format,{bytes:data,sha256:sha(data),mediaType:mediaTypes[format]});
      }
      const size=[...formats.values()].reduce((total,item)=>total+item.bytes.length,0);
      if(size>CAD_MODELING_CACHED_MODEL_BYTES)return denied("Native modeling exports exceed their aggregate byte budget.",413);
      const available=Math.min(CAD_MODELING_CACHED_MODEL_BYTES,availableBytes());
      if(size>available)throw capacity();
      const expiry=Math.min(now()+CAD_MODELING_RESULT_TTL_MS,input.credentialExpiresAt?Date.parse(input.credentialExpiresAt):Infinity);
      if(!Number.isFinite(expiry)||expiry<=now())return denied("The modeling credential expired before preview delivery.",403);
      const modelId=randomUUID(),expiresAt=new Date(expiry).toISOString(),operation=input.source?CAD_MODELING_OPERATIONS.sourceResult:CAD_MODELING_OPERATIONS.result;
      const exports=[...formats].map(([format,item])=>({format,mediaType:item.mediaType,sha256:item.sha256,sizeBytes:item.bytes.length,operation,
        ...(["step","brep"].includes(format)?{units:"mm"}:format==="obj"?{units:"m"}:{}),
        arguments:{...input.readPins,modelId,format,expectedArtifactSha256:item.sha256,offset:0,limit:CAD_MODELING_CHUNK_BYTES}}));
      const source=model.source as Record<string,unknown>|undefined,snapshots=Array.isArray(source?.snapshots)?source.snapshots:[];
      const sourceSummary=source?{...source,snapshots:snapshots.slice(0,8),selectedEntityCount:snapshots.length,snapshotsTruncated:snapshots.length>8}:undefined;
      const sourceSummaryParameters=sourceParameters?{...sourceParameters,selections:sourceParameters.selections.slice(0,8),
        selectedEntityCount:sourceParameters.selections.length,selectionsTruncated:sourceParameters.selections.length>8}:undefined;
      const visualArgs={...input.readPins,modelId,expectedArtifactSha256:formats.get("mesh")!.sha256};
      const receipt={kind:"cad_modeling_preview_receipt",modelId,expiresAt,requestDigest:input.requestDigest,parametersSha256,runtime:input.runtime,
        geometry:model.geometry,parameters:{units:"m",componentCount:componentIds.length,exportFormat:"parameters",
          ...(parameters.composition?{composition:parameters.composition}:{})},stepInspection:model.stepInspection,exports,engineeringValidated:false,
        ...(model.previewSimplified===true?{previewSimplified:true}:{}),
        previewImage:{operation,arguments:{...visualArgs,format:"png"}},
        ...followUp(input.source,modelId,input.requestDigest,input.readPins,input.live,!input.source&&parameters.composition==="assembly"),
        ...input.live,...(parent?{parent:parent.identity,...(parent.replaceOriginal?{replacedModelId:parent.identity.modelId}:{})}:{}),
        release:{operation:input.source?CAD_MODELING_OPERATIONS.sourceRelease:CAD_MODELING_OPERATIONS.release,
          arguments:{...Object.fromEntries(Object.entries(input.readPins).filter(([key])=>key!=="expectedModelingRuntimeSha256")),modelId}},
        ...(input.source?{source:sourceSummary,sourceParameters:sourceSummaryParameters}:{})};
      if(Buffer.byteLength(JSON.stringify(receipt))>32*1024)return denied("Native modeling summary exceeds its response budget.",413);
      const sourceEditable=sourceParameters&&sourceComponentDimensions(parameters,sourceParameters)!==undefined;
      const viewportReceipt={...receipt,componentViewport:{operation,arguments:{...visualArgs,format:"viewport"},
        ...(focusComponentId?{focusComponentId}:{}),...(sourceEditable?{sourceEditable:true}:{})}};
      const viewportEnabled=Buffer.byteLength(JSON.stringify(viewportReceipt))<=32*1024;
      const card: typeof receipt & {componentViewport?: typeof viewportReceipt.componentViewport} = viewportEnabled?viewportReceipt:receipt;
      const viewport=viewportEnabled?packComponentViewport(model.componentMeshes,componentIds,available-size):undefined;
      const viewportBytes=viewport?.bytes.length??0;
      let bundle=createCadModelingExportBundle(formats,available-viewportBytes);
      const bundleDescriptor=bundle?{format:"bundle",schema:CAD_MODELING_BUNDLE_SCHEMA,encoding:"gzip",mediaType:bundle.mediaType,sha256:bundle.sha256,sizeBytes:bundle.bytes.length,
        uncompressedSha256:bundle.uncompressedSha256,uncompressedBytes:bundle.uncompressedBytes,operation,
        arguments:{...input.readPins,modelId,format:"bundle",expectedArtifactSha256:bundle.sha256,offset:0,limit:CAD_MODELING_CHUNK_BYTES}}:undefined;
      if(bundleDescriptor&&Buffer.byteLength(JSON.stringify({...card,bundle:bundleDescriptor}))>32*1024)bundle=undefined;
      const snapshot=structuredClone({...card,...(bundle?{bundle:bundleDescriptor}:{})}),entry:ModelEntry={scope:scope(input.context),credential:input.credential,expires:expiry,source:input.source,receipt:snapshot,exports:formats,...(bundle?{bundle}:{}),...(viewport?{viewport}:{}),bytes:size+viewportBytes+(bundle?.bytes.length??0),
        parameters:structuredClone(parameters),...(sourceParameters?{sourceParameters:structuredClone(sourceParameters)}:{}),runtime:structuredClone(input.runtime),readPins:structuredClone(input.readPins),
        ...(parent?{parent:structuredClone(parent.identity)}:{}),...(input.live?{live:structuredClone(input.live)}:{}),assertOriginal:input.assertOriginal,originAuthority:input.originAuthority??input.assertOriginal};
      // Reserve only the measured export footprint. A pending replacement may
      // reclaim its own parent bytes, but other requests cannot rely on that swap.
      preparedCost=Math.max(0,entry.bytes-replacedBytes);
      stagedBytes+=preparedCost;
      preparedId=modelId;let committed=false;
      const assertCurrent=async()=>{
        if(!active)return denied("Prepared modeling revision is no longer available.",409);
        await entry.assertOriginal();input.context.signal?.throwIfAborted();
        if(parent){const current=await lookup(parent.identity.modelId,input.context,input.credential,input.source);
          if(current!==parent.entry)return denied("The selected parent changed during final authorization.",409);expected(current,parent.identity.requestDigest);}
      };
      const prepareCommit=()=>{
        if(committed)return ()=>{};if(!active||entry.expires<=now())return denied("Prepared modeling revision expired before commit.",409);
        input.context.signal?.throwIfAborted();
        if(parent&&(entries.get(parent.identity.modelId)!==parent.entry||parent.entry.expires<=now()))return denied("The parent expired before the revision could commit.",409);
        // The outer transport finalizer invokes this only after schema and all
        // credential/operation/delivery checks succeed. No await splits the swap.
        return ()=>{if(committed)return;if(parent?.replaceOriginal){entries.delete(parent.identity.modelId);bytes-=parent.entry.bytes;}
          entries.set(modelId,entry);bytes+=entry.bytes;
          if(parent){
            if(parent.replayCredit)replayLedger.delete(parent.replayCredit);
            replayLedger.set(parent.replayKey,{parentId:parent.identity.modelId,modelId,expires:expiry});
          }
          committed=true;release();};
      };
      const transaction={receipt:structuredClone(snapshot),abort:()=>{if(!committed)release();},prepareCommit,commit:()=>prepareCommit()()};
      if(pendingScope)pendingEntries.set(modelId,{entry,scope:pendingScope,assertCurrent,abort:transaction.abort});
      return transaction;
    };
    return {release,stage,commit(input:CommitInput){const transaction=stage(input);transaction.commit();return transaction.receipt;}};
  }
  async function stageRelease(id:string,context:PlatformOperationContext,credential:string,source:boolean,opaqueScope:object){
    const entry=await lookup(id,context,credential,source);if(revising.has(entry))return denied("A modeling transaction is in progress for this preview.",409);
    revising.add(entry);let active=true,committed=false;
    const receipt={kind:"cad_modeling_release_receipt",modelId:id,released:true};
    const abort=()=>{if(active){active=false;revising.delete(entry);pendingReleases.delete(id);}};
    pendingReleases.set(id,{entry,scope:opaqueScope,receipt,abort});
    const prepareCommit=()=>{
      if(committed)return ()=>{};
      if(!active||entries.get(id)!==entry||entry.expires<=now())return denied("The preview expired before release could commit.",409);
      context.signal?.throwIfAborted();return ()=>{if(committed)return;entries.delete(id);bytes-=entry.bytes;
        released.set(id,{scope:entry.scope,credential:entry.credential,source:entry.source,expires:entry.expires,assertOriginal:entry.assertOriginal});
        while(released.size>32)released.delete(released.keys().next().value!);committed=true;abort();};
    };
    return {receipt,abort,prepareCommit,commit:()=>prepareCommit()()};
  }
  return {
    reserve:()=>reserve(),
    async replayRevision(input:Readonly<Record<string,unknown>>,context:PlatformOperationContext,credential:string,source:boolean){
      const key=revisionKey(input,context,credential,source),replay=replayLedger.get(key);if(!replay)return undefined;
      if(replay.expires<=now()||!entries.has(replay.modelId))return denied("This exact revision was already committed, but its child preview is no longer available.",410);
      const entry=await lookup(replay.modelId,context,credential,source);return structuredClone(entry.receipt);
    },
    async beginRevision(input:Readonly<Record<string,unknown>>,context:PlatformOperationContext,credential:string,source:boolean){
      const modelId=String(input.modelId),entry=await lookup(modelId,context,credential,source);expected(entry,input.expectedRequestDigest);
      const replayKey=revisionKey(input,context,credential,source);
      if(replayLedger.has(replayKey))return denied("This exact revision was committed while authorizing the parent preview.",409);
      const identity={modelId,requestDigest:String(entry.receipt.requestDigest)},reservation=reserve({identity,entry,replaceOriginal:input.replaceOriginal===true,replayKey});
      return {identity,parameters:structuredClone(entry.parameters),sourceParameters:entry.sourceParameters?structuredClone(entry.sourceParameters):undefined,
        runtime:structuredClone(entry.runtime),live:entry.live?structuredClone(entry.live):undefined,originAuthority:entry.originAuthority,reservation,
        assertCurrent:async()=>{const current=await lookup(modelId,context,credential,source);if(current!==entry)return denied("The selected parent preview changed.",409);expected(current,identity.requestDigest);}};
    },
    async inspect(input:Readonly<Record<string,unknown>>,context:PlatformOperationContext,credential:string,source:boolean){
      const modelId=String(input.modelId),entry=await lookup(modelId,context,credential,source);expected(entry,input.expectedRequestDigest);
      return inspectModelParameters({modelId,requestDigest:String(entry.receipt.requestDigest),parent:entry.parent,expiresAt:String(entry.receipt.expiresAt),parameters:entry.parameters,
        sourceParameters:entry.sourceParameters,links:followUp(source,modelId,String(entry.receipt.requestDigest),entry.readPins,entry.live,
          !source&&entry.parameters.composition==="assembly")},input.offset as number|undefined,input.limit as number|undefined,
        {componentId:input.componentId as string|undefined,partId:input.partId as string|undefined});
    },
    async authorizeReceipt(value:Readonly<Record<string,unknown>>,context:PlatformOperationContext,credential:string,source:boolean,pendingScope?:object){
      if(typeof value.modelId!=="string")return denied();const pending=pendingEntries.get(value.modelId);
      if(pending&&pending.scope!==pendingScope)return denied();
      if(pending){if(pending.entry.scope!==scope(context)||pending.entry.credential!==credential||pending.entry.source!==source)return denied();await pending.assertCurrent();}
      const entry=pending?.entry??await lookup(value.modelId,context,credential,source);
      if(cadDigest(entry.receipt)!==cadDigest(value))return denied("The modeling preview receipt changed.",409);
    },
    async release(id:string,context:PlatformOperationContext,credential:string,source:boolean){
      const transaction=await stageRelease(id,context,credential,source,{});transaction.commit();return transaction.receipt;
    },
    stageRelease,
    async readImage(input:Readonly<Record<string,unknown>>,context:PlatformOperationContext,credential:string,source:boolean){
      const {entry,mesh,pin}=await imageSource(input,context,credential,source);
      const image=await renderCadPreviewImage(()=>cadModelPreviewTriangles(JSON.parse(mesh.bytes.toString("utf8"))),context.signal,"mesh");
      if(await lookup(pin.modelId,context,credential,source)!==entry)return denied();
      return bindCadPreviewImage({kind:"cad_modeling_image",format:"png",view:"isometric",...pin,image},pin);
    },
    async authorizeImage(input:Readonly<Record<string,unknown>>,output:unknown,context:PlatformOperationContext,credential:string,source:boolean){
      assertCadPreviewImage(output,(await imageSource(input,context,credential,source)).pin);
    },
    async readViewport(input:Readonly<Record<string,unknown>>,context:PlatformOperationContext,credential:string,source:boolean){
      if(input.limit!==undefined)return denied("The component viewport uses fixed-size pages.",400);
      const {entry,pin}=await visualSource(input,context,credential,source);
      const asset=entry.viewport,offset=input.offset,common={...pin,format:"viewport"};
      if(offset===undefined){
        if(input.viewportSha256!==undefined)return denied("Open the component viewport before reading its pages.",400);
        const sourceComponents=entry.sourceParameters&&sourceComponentDimensions(entry.parameters,entry.sourceParameters);
        const descriptor={kind:"cad_modeling_viewport",...common,componentIds:cadModelPartComponents(entry.parameters).map(item=>item.id),pageBytes:STEP_VIEWPORT_PAGE_BYTES,
          ...(sourceComponents?{sourceComponents}:{})};
        if(!asset)return descriptor;
        const packed=input.viewportEncoding===STEP_VIEWPORT_DELTA_ENCODING&&asset.bytes.length>STEP_VIEWPORT_PAGE_BYTES
          ?compressIndexedViewport(asset):undefined;
        if(packed){
          const {data,...compressed}=packed;
          return {...descriptor,mesh:asset.mesh,compressed,content:data};
        }
        return {...descriptor,mesh:asset.mesh,content:asset.bytes.subarray(0,STEP_VIEWPORT_PAGE_BYTES).toString("base64")};
      }
      if(!asset||input.viewportSha256!==asset.mesh.sha256)return denied("The component viewport has changed or expired.",409);
      if(typeof offset!=="number"||!Number.isSafeInteger(offset)||offset<0||offset%STEP_VIEWPORT_PAGE_BYTES!==0||offset>=asset.bytes.length)
        return denied("Invalid component viewport page offset.",400);
      return {kind:"cad_modeling_viewport_chunk",...common,viewportSha256:asset.mesh.sha256,sizeBytes:asset.bytes.length,offset,
        content:asset.bytes.subarray(offset,offset+STEP_VIEWPORT_PAGE_BYTES).toString("base64")};
    },
    async authorizeRelease(value:Readonly<Record<string,unknown>>,context:PlatformOperationContext,credential:string,source:boolean,pendingScope?:object){
      const pending=pendingReleases.get(String(value.modelId));
      if(pending){if(pending.scope!==pendingScope||pending.entry.scope!==scope(context)||pending.entry.credential!==credential||pending.entry.source!==source||cadDigest(value)!==cadDigest(pending.receipt))return denied();
        await pending.entry.assertOriginal();context.signal?.throwIfAborted();if(entries.get(String(value.modelId))!==pending.entry||pending.entry.expires<=now())return denied();return;}
      const entry=released.get(String(value.modelId));
      if(!entry||entry.expires<=now()||entry.scope!==scope(context)||entry.credential!==credential||entry.source!==source||value.kind!=="cad_modeling_release_receipt"||value.released!==true)return denied();
      await entry.assertOriginal();context.signal?.throwIfAborted();
    },
    async read(input:Readonly<Record<string,unknown>>,context:PlatformOperationContext,credential:string,source:boolean){
      if(input.viewportSha256!==undefined)return denied("Viewport pins apply only to viewport pages.",400);
      const entry=await lookup(String(input.modelId),context,credential,source),format=input.format as CadModelingExportFormat|"bundle",item=format==="bundle"?entry.bundle:entry.exports.get(format);
      if(!item)return denied("The selected modeling export is unavailable.");
      if(input.expectedArtifactSha256!==item.sha256)return denied("The modeling export SHA does not match its receipt.",409);
      const offset=input.offset??0,limit=input.limit??CAD_MODELING_CHUNK_BYTES;
      if(!Number.isSafeInteger(offset)||typeof offset!=="number"||offset<0||offset>item.bytes.length
        ||!Number.isSafeInteger(limit)||typeof limit!=="number"||limit<1||limit>CAD_MODELING_CHUNK_BYTES)return denied("Invalid modeling export byte window.",400);
      const chunk=item.bytes.subarray(offset,offset+limit),nextOffset=offset+chunk.length<item.bytes.length?offset+chunk.length:null;
      return {kind:"cad_modeling_export_chunk",modelId:String(input.modelId),format,mediaType:item.mediaType,sha256:item.sha256,
        chunkSha256:sha(chunk),encoding:"base64",content:chunk.toString("base64"),offset,returnedBytes:chunk.length,totalBytes:item.bytes.length,nextOffset,eof:nextOffset===null,expiresAt:new Date(entry.expires).toISOString()};
    },
  };
}
