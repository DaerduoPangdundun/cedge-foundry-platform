import {createHash,randomUUID} from "node:crypto";
import {promisify} from "node:util";
import {gzip,gunzip} from "node:zlib";
import {cadDrawingRepairByteLimit} from "#shared/cad-drawing-repair-limits";
import {cadDrawingRepairFormat,drawingFileKindForName,drawingRepairDwgFormat,
  type CadDrawingFileKind,type CadDrawingMutation,type CadDrawingRepairAction,type CadDrawingRepairFormat,type NativeDrawingInspection} from "../../platform/cad/cad_drawing_repair_contract.js";
import {cadDigest} from "../../platform/cad/cad_source.js";
import type {CadSavedDrawingRevision} from "../../platform/cad/cad_saved_revision.js";
import {cadTimingSpan} from "../../platform/cad/cad_timing.js";
import {renderCadDrawingVector,renderCadSceneImage} from "../../platform/cad/cad_drawing_image.js";
import type {CadPreviewRegion} from "../../platform/cad/cad_preview_svg.js";
import {CadModelingGatewayError} from "../../platform/cad/modeling/cad_modeling_contract.js";
import {importedDrawingRepairFormats,requestCadDrawingRepair} from "../../platform/cad/transport/platform_cad_drawing_repair_transport.js";
import {createConfiguredCadEngine} from "../../platform/cad/transport/platform_cad_engine.js";
import {cadDeliveryUnavailable,cadRepairFileName,parseCadDelivery,projectCadDelivery,repairCadDelivery,type CadDrawingRepair,type CadProjectFile} from "../../platform/mcp/platform_mcp_cad_delivery.js";
import type {CadImportedDrawingPending,CadImportedDrawingPicture,CadImportedDrawingPreviewStatus,CadImportedDrawingReceipt} from "../../platform/mcp/platform_mcp_cad_imported_drawing.js";
import {McpCadQueueBusyError,withMcpCadDrawingPreviewQueue,withMcpCadQueue} from "../../platform/mcp/platform_mcp_cad_queue.js";
import {createCadRevisionStore,type CadFileRevision} from "./mcp_cad_revision_store.js";

type Credential={owner:string;expiresAt:number;previewScope?:string;revisionCacheScope?:string};
type Presentation="app-vector"|undefined;
interface DrawingRepairAccess {
  authorizeProject(projectId:string,signal?:AbortSignal):Promise<Credential>;
  authorizeFile(reference:CadProjectFile,signal?:AbortSignal):Promise<void>;
  readFile(reference:CadProjectFile,signal?:AbortSignal):Promise<Buffer>;
}
type PreviewTask={state:"pending"|"failed";expiresAt:number};
type RepairArtifact={kind:"dwg";value:CadFileRevision}|{kind:"dxf";bytes:Buffer;compressed:boolean};
type Repair={key:string;owner:string;expiresAt:number;source:CadProjectFile;reference:CadDrawingRepair;artifact:RepairArtifact;receipt:CadImportedDrawingReceipt;
  previewTasks:Map<string,PreviewTask>};
type DrawingJob=CadImportedDrawingPending&{key:string;owner:string;previewScope?:string;source:CadProjectFile;sourceDigest:string;expiresAt:number;
  outcome?:{reference:CadDrawingRepair}|{code:string}};

const engine=createConfiguredCadEngine();
const previews=new Map<string,CadImportedDrawingPicture&{expiresAt:number}>();
const sourcePreviews=new Map<string,PreviewTask>();
const revisions=new Map<string,Repair>();
const dwgRevisions=createCadRevisionStore("dwg");
const drawingJobs=new Map<string,DrawingJob>();
const ttl=10*60_000;
const drawingWorkMs=150_000;
const drawingResultMs=180_000;
const capacity=64*1024*1024;
const pack=promisify(gzip),unpack=promisify(gunzip);
const busy=()=>new CadModelingGatewayError("cad_drawing_busy","The drawing repair cache is full.",429);

async function repairBytes(repair:Repair){
  const artifact=repair.artifact;
  if(artifact.kind==="dwg")return artifact.value.read();
  return artifact.compressed?unpack(artifact.bytes,{maxOutputLength:repair.reference.sizeBytes}):artifact.bytes;
}

function expire(){
  const now=Date.now();
  for(const [key,item] of previews)if(item.expiresAt<=now)previews.delete(key);
  for(const [key,item] of sourcePreviews)if(item.expiresAt<=now)sourcePreviews.delete(key);
  for(const [key,item] of revisions)if(item.expiresAt<=now){
    revisions.delete(key);
    if(item.artifact.kind==="dwg")item.artifact.value.release();
  }
  for(const [key,item] of drawingJobs)if(item.expiresAt<=now)drawingJobs.delete(key);
}
setInterval(expire,60_000).unref();

export function createMcpOriginalDrawingRepair(access:DrawingRepairAccess) {
  async function authorize(source:CadProjectFile,signal?:AbortSignal){
    const [credential]=await cadTimingSpan("source.authority",()=>Promise.all([
      access.authorizeProject(source.scope.projectId,signal),access.authorizeFile(source,signal)]));
    signal?.throwIfAborted();
    return credential;
  }
  async function requireRepair(reference:CadDrawingRepair,signal?:AbortSignal){
    expire();
    const repair=revisions.get(reference.repairId);
    if(!repair||cadDigest(reference)!==cadDigest(repair.reference))throw cadDeliveryUnavailable();
    const credential=await authorize(repair.source,signal);
    verifyRepair(repair,credential);
    return {repair,credential};
  }
  function verifyRepair(repair:Repair,credential:Credential){
    if(credential.owner!==repair.owner||revisions.get(repair.reference.repairId)!==repair||repair.expiresAt<=Date.now())throw cadDeliveryUnavailable();
  }
  async function drawingSource(reference:CadProjectFile|CadDrawingRepair,sourceSha256:string,signal?:AbortSignal){
    const kind=drawingFileKindForName(reference.name);
    if(!kind||reference.sha256!==sourceSha256)throw cadDeliveryUnavailable();
    if(reference.sizeBytes>cadDrawingRepairByteLimit(kind))throw new CadModelingGatewayError("cad_drawing_budget","The drawing exceeds its repair limit.",413);
    const resolved=reference.kind==="drawing-repair"?await requireRepair(reference,signal):undefined;
    const parent=resolved?.repair;
    const source=parent?.source??reference as CadProjectFile;
    const credential=resolved?.credential??await authorize(source,signal);
    if(credential.expiresAt<=Date.now())throw cadDeliveryUnavailable();
    return {kind,parent,source,credential};
  }
  function projectLink(source:CadProjectFile){
    const file=projectCadDelivery({fileId:source.fileId,fileName:source.name,sha256:source.sha256,sizeBytes:source.sizeBytes,mimeType:source.mimeType},source.scope);
    if(!file)throw cadDeliveryUnavailable();
    return file;
  }
  function previewKey(source:CadProjectFile,credential:Credential,kind:CadDrawingFileKind,sha256:string,presentation:Presentation,region?:CadPreviewRegion){
    return cadDigest([credential.previewScope??credential.owner,source.scope.projectId,kind,sha256,presentation??"png",region??null]);
  }
  function rememberPreview(key:string,picture:CadImportedDrawingPicture,credential:Credential){
    if(previews.get(key)===picture)return;
    if(previews.size>=16&&!previews.has(key))previews.delete(previews.keys().next().value!);
    previews.set(key,{...picture,expiresAt:Math.min(Date.now()+ttl,credential.expiresAt)});
  }
  async function preview(source:CadProjectFile,name:string,kind:CadDrawingFileKind,bytes:Buffer,sha256:string,credential:Credential,
    presentation:Presentation,signal?:AbortSignal,region?:CadPreviewRegion):Promise<CadImportedDrawingPicture>{
    expire();
    const key=previewKey(source,credential,kind,sha256,presentation,region);
    const previous=previews.get(key);
    if(previous)return previous;
    const assertCurrent=async()=>{if((await authorize(source,signal)).owner!==credential.owner)throw cadDeliveryUnavailable();};
    const allowPartialDisplay=kind==="dwg";
    const scene=await engine.scene({fileName:name,content:bytes,projectUnitPolicy:null,authorize:assertCurrent,allowPartialDisplay},signal);
    if((!scene.complete&&!allowPartialDisplay)||scene.drawingSourceSha256!==sha256)throw cadDeliveryUnavailable();
    const image=presentation==="app-vector"?await renderCadDrawingVector(scene.payloadBytes,scene,sha256,signal,region)
      :await renderCadSceneImage(scene.payloadBytes,scene,sha256,signal,true,undefined,region);
    return {image,sceneSha256:createHash("sha256").update(scene.payloadBytes).digest("hex"),previewComplete:scene.complete};
  }
  async function inspect(format:CadDrawingRepairFormat,bytes:Buffer,action:CadDrawingRepairAction,signal?:AbortSignal,background=false){
    const {receipt}=await cadTimingSpan("mcp.cad.drawing.inspect",()=>requestCadDrawingRepair(bytes,format,action,signal,background));
    if(!("entities" in receipt))throw cadDeliveryUnavailable();
    return receipt;
  }
  async function selectedView(source:CadProjectFile,name:string,format:CadDrawingRepairFormat,bytes:Buffer,action:CadDrawingRepairAction,
    credential:Credential,presentation:Presentation,signal?:AbortSignal,selected?:NativeDrawingInspection){
    const sibling=new AbortController(),together=signal?AbortSignal.any([signal,sibling.signal]):sibling.signal;
    const kind=format==="ascii-dxf"?"dxf":"dwg";
    const picture=cadTimingSpan("mcp.cad.drawing.preview",()=>preview(source,name,kind,bytes,action.sourceSha256,credential,presentation,together))
      .then(value=>({value}),error=>({error}));
    try {
      const receipt=selected??await inspect(format,bytes,action,together);
      const rendered=await picture;
      if("error" in rendered)throw rendered.error;
      return [receipt,rendered.value] as const;
    }finally{sibling.abort();}
  }
  function withPicture(hit:Repair,picture:CadImportedDrawingPicture){
    const {file,draft,selection,edit,resumeTargets}=hit.receipt;
    const {image,sceneSha256,previewComplete}=picture;
    return {file,draft,selection,edit,resumeTargets,image,sceneSha256,previewComplete};
  }
  async function currentRepair(hit:Repair,credential:Credential,signal?:AbortSignal){
    const latest=await authorize(hit.source,signal);
    if(latest.previewScope!==credential.previewScope)throw cadDeliveryUnavailable();
    verifyRepair(hit,latest);
    return latest;
  }
  async function replayRepair(hit:Repair,kind:CadDrawingFileKind,presentation:Presentation,signal?:AbortSignal,deferPreview?:true){
    const {credential}=await requireRepair(hit.reference,signal);
    if(deferPreview||hit.receipt.image&&(presentation==="app-vector"||"image" in hit.receipt.image))return hit.receipt;
    const {source,reference}=hit;
    const bytes=await repairBytes(hit);
    const picture=await preview(source,reference.name,kind,bytes,reference.sha256,credential,presentation,signal);
    const latest=await currentRepair(hit,credential,signal);
    rememberPreview(previewKey(source,latest,kind,reference.sha256,presentation),picture,latest);
    return withPicture(hit,picture);
  }
  function startPreview<Key>(tasks:Map<Key,PreviewTask>,key:Key,expiresAt:number,render:(signal:AbortSignal)=>Promise<void>){
    const task:PreviewTask={state:"pending",expiresAt};
    tasks.set(key,task);
    const deadline=AbortSignal.timeout(Math.max(1,Math.min(150_000,expiresAt-Date.now())));
    // A timed-out status call does not cancel the background preview for this grant.
    void withMcpCadDrawingPreviewQueue(()=>withMcpCadQueue(()=>render(deadline),deadline),deadline).then(()=>{
      if(tasks.get(key)===task)tasks.delete(key);
    },()=>{task.state="failed";});
    return task;
  }
  function startRepairPreview(hit:Repair,key:string,kind:CadDrawingFileKind,presentation:Presentation,credential:Credential,region?:CadPreviewRegion){
    const {source,reference}=hit;
    return startPreview(hit.previewTasks,key,hit.expiresAt,async deadline=>{
      await currentRepair(hit,credential,deadline);
      const picture=await preview(source,reference.name,kind,await repairBytes(hit),reference.sha256,credential,presentation,deadline,region);
      const latest=await currentRepair(hit,credential,deadline);
      rememberPreview(previewKey(source,latest,kind,reference.sha256,presentation,region),picture,latest);
    });
  }
  async function projectFilePreview(source:CadProjectFile,kind:CadDrawingFileKind,signal?:AbortSignal,
    presentation?:Presentation,retry?:true,region?:CadPreviewRegion):Promise<CadImportedDrawingPreviewStatus>{
    const credential=await authorize(source,signal);
    expire();
    const key=previewKey(source,credential,kind,source.sha256,presentation,region);
    const picture=previews.get(key);
    if(picture)return {state:"ready",picture};
    const taskKey=cadDigest([credential.owner,source,presentation??"png",region??null]);
    const existing=sourcePreviews.get(taskKey);
    if(existing&&(existing.state==="pending"||!retry))return {state:existing.state};
    if(!existing&&sourcePreviews.size>=32){
      const failed=[...sourcePreviews].find(([,task])=>task.state==="failed");
      if(failed)sourcePreviews.delete(failed[0]);else throw busy();
    }
    const assertCurrent=async(deadline:AbortSignal)=>{
      const current=await authorize(source,deadline);
      if(current.owner!==credential.owner||current.previewScope!==credential.previewScope)throw cadDeliveryUnavailable();
      return current;
    };
    const task=startPreview(sourcePreviews,taskKey,Math.min(credential.expiresAt,Date.now()+ttl),async deadline=>{
      await assertCurrent(deadline);
      const bytes=await access.readFile(source,deadline);
      const rendered=await preview(source,source.name,kind,bytes,source.sha256,credential,presentation,deadline,region);
      const latest=await assertCurrent(deadline);
      rememberPreview(key,rendered,latest);
    });
    return {state:task.state};
  }
  const drawing={
    async importedDrawingFormats(projectId:string,signal?:AbortSignal):Promise<CadDrawingRepairFormat[]>{
      try {await access.authorizeProject(projectId,signal);}
      catch {signal?.throwIfAborted();return [];}
      const deadline=AbortSignal.timeout(2500);
      try{
        return await importedDrawingRepairFormats(signal?AbortSignal.any([signal,deadline]):deadline);
      }catch{
        signal?.throwIfAborted();
        // Keep the entry visible during a slow probe. Opening it checks the exact source and native format.
        return deadline.aborted?[...cadDrawingRepairFormat.options]:[];
      }
    },
    async importedDrawing(reference:CadProjectFile|CadDrawingRepair,action:CadDrawingRepairAction,signal?:AbortSignal,
      presentation?:Presentation,deferPreview?:true,background=false):Promise<CadImportedDrawingReceipt>{
      const {kind,parent,source,credential}=await drawingSource(reference,action.sourceSha256,signal);
      const key=action.operation==="inspect"?undefined:cadDigest([credential.owner,reference,action]);
      expire();
      const cached=()=>key?[...revisions.values()].find(item=>item.key===key&&item.expiresAt>Date.now()):undefined;
      const hit=cached();
      if(hit)return replayRepair(hit,kind,presentation,signal,deferPreview);
      const input=parent?await repairBytes(parent):await cadTimingSpan("source.bytes",()=>access.readFile(source,signal));
      const format=kind==="dxf"?"ascii-dxf":drawingRepairDwgFormat(input.toString("ascii",0,6));
      if(!format)throw new CadModelingGatewayError("cad_drawing_format_unsupported","Native repair is unavailable for this DWG version.",422);
      if(action.operation==="inspect"){
        const inspectDeferred=async()=>{
          const read=()=>inspect(format,input,action,signal);
          try{return await read();}
          catch(error){
            signal?.throwIfAborted();
            if(kind!=="dwg"||!(error instanceof CadModelingGatewayError)||error.code!=="cad_drawing_timeout")throw error;
            return read();
          }
        };
        const [inspection,rendered]=deferPreview?[await inspectDeferred(),undefined]
          :await selectedView(source,reference.name,format,input,action,credential,presentation,signal);
        const latest=await authorize(source,signal);
        if(latest.owner!==credential.owner||latest.previewScope!==credential.previewScope)throw cadDeliveryUnavailable();
        if(parent)verifyRepair(parent,latest);
        expire();
        const sceneKey=previewKey(source,latest,kind,reference.sha256,presentation);
        const picture=rendered??previews.get(sceneKey);
        if(picture)rememberPreview(sceneKey,picture,latest);
        const display=picture?{image:picture.image,sceneSha256:picture.sceneSha256,previewComplete:picture.previewComplete}:{previewPending:true as const};
        return {file:parent?.receipt.file??projectLink(source),draft:Boolean(parent),selection:inspection,...display};
      }
      const native=await cadTimingSpan("mcp.cad.drawing.repair",()=>requestCadDrawingRepair(input,format,action,signal,background));
      if(!native.artifact||!("changed" in native.receipt)||!key)throw cadDeliveryUnavailable();
      const artifact=native.artifact,edit=native.receipt,sha256=edit.artifactSha256;
      const repaired:CadDrawingRepair={kind:"drawing-repair",scope:{projectId:source.scope.projectId},repairId:randomUUID(),
        name:cadRepairFileName(source,sha256,kind),
        mimeType:kind==="dwg"?"image/vnd.dwg":"image/vnd.dxf",sha256,sizeBytes:artifact.length};
      const focus=edit.changed.length===1?{handle:edit.changed[0]!.handle}:{};
      // Reuse the worker's verified selection of the actual output bytes.
      // Workers without an edit inspection still use the pinned lookup.
      const lookup={operation:"inspect" as const,sourceSha256:sha256,...focus};
      const selected=native.editInspection;
      const [view,rendered]=deferPreview?[selected??await inspect(format,artifact,lookup,signal,background),undefined]
        :await selectedView(source,repaired.name,format,artifact,lookup,credential,presentation,signal,selected);
      if(focus.handle&&!view.entities.some(entity=>entity.handle===focus.handle&&entity.fingerprint===edit.changed[0]?.fingerprint))
        throw cadDeliveryUnavailable();
      const packed=kind==="dxf"?await pack(artifact,{level:1}):artifact;
      const compressed=packed.length<artifact.length;
      const latest=await authorize(source,signal);
      if(latest.owner!==credential.owner||latest.previewScope!==credential.previewScope)throw cadDeliveryUnavailable();
      if(parent)verifyRepair(parent,latest);
      expire();
      const concurrent=cached();if(concurrent)return replayRepair(concurrent,kind,presentation,signal,deferPreview);
      const previewBytes=(item:CadImportedDrawingReceipt["image"])=>item?("image" in item?item.image.data.length:item.vector.data.length):0;
      const used=[...revisions.values()].reduce((total,item)=>total+previewBytes(item.receipt.image)
        +(item.artifact.kind==="dxf"?item.artifact.bytes.length:0),dwgRevisions.retainedBytes);
      const remaining=capacity-used-previewBytes(rendered?.image);
      if(revisions.size>=256||remaining<0)throw busy();
      const file=repairCadDelivery(repaired),canonical=parseCadDelivery(file.uri);
      if(canonical.kind!=="drawing-repair")throw cadDeliveryUnavailable();
      const movedVertices=new Map<bigint,number>();
      if(action.operation==="repair")for(const command of action.commands){
        if(command.operation==="move-vertex")movedVertices.set(BigInt(`0x${command.handle}`),command.vertexIndex);
      }
      const resumeTargets=edit.changed.map(({handle,fingerprint})=>{
        const vertexIndex=movedVertices.get(BigInt(`0x${handle}`));
        return vertexIndex===undefined?{handle,fingerprint}:{handle,fingerprint,vertexIndex};
      });
      const receipt:CadImportedDrawingReceipt={file,draft:true,selection:view,edit,resumeTargets,...(rendered??{previewPending:true})};
      let stored:RepairArtifact;
      if(kind==="dwg"){
        // Project copies reopened under a new grant can share identical bytes.
        // Each revision still checks its own grant and source file on every read.
        const family=cadDigest([latest.revisionCacheScope??latest.owner,latest.previewScope,source.scope.projectId]);
        const value=dwgRevisions.store(family,artifact,remaining);
        if(!value)throw busy();
        stored={kind:"dwg",value};
      }else{
        const bytes=compressed?packed:artifact;
        if(bytes.length>remaining)throw busy();
        stored={kind:"dxf",bytes,compressed};
      }
      if(rendered)rememberPreview(previewKey(source,latest,kind,sha256,presentation),rendered,latest);
      revisions.set(repaired.repairId,{key,owner:latest.owner,expiresAt:Math.min(latest.expiresAt,Date.now()+ttl),
        reference:canonical,source,artifact:stored,receipt,previewTasks:new Map()});
      return receipt;
    },
    async startImportedDrawingJob(reference:CadProjectFile|CadDrawingRepair,action:CadDrawingMutation,signal?:AbortSignal,
      presentation?:Presentation):Promise<CadImportedDrawingPending>{
      const {source,credential}=await drawingSource(reference,action.sourceSha256,signal);
      expire();
      const {owner,previewScope}=credential,snapshot=structuredClone(action);
      const sourceDigest=cadDigest(reference),key=cadDigest([owner,previewScope,sourceDigest,snapshot]);
      const jobs=[...drawingJobs.values()];
      const previous=jobs.find(item=>item.key===key&&(!item.outcome||"reference" in item.outcome));
      if(previous)return {jobId:previous.jobId,editOperation:previous.editOperation};
      if(jobs.filter(item=>item.owner===owner&&!item.outcome).length>=2)throw busy();
      if(drawingJobs.size>=48){
        const settled=jobs.find(item=>item.outcome&&"code" in item.outcome)??jobs.find(item=>item.outcome);
        if(!settled)throw busy();
        drawingJobs.delete(settled.jobId);
      }
      const job:DrawingJob={jobId:randomUUID(),editOperation:snapshot.operation,key,sourceDigest,source,owner,previewScope,
        expiresAt:Math.min(credential.expiresAt,Date.now()+drawingWorkMs)};
      drawingJobs.set(job.jobId,job);
      const deadline=AbortSignal.timeout(Math.max(1,job.expiresAt-Date.now()));
      // A client's admission or status request can end while the verified edit continues.
      setImmediate(()=>{
        void withMcpCadQueue(async()=>{
          const receipt=await drawing.importedDrawing(reference,snapshot,deadline,presentation,true,true);
          deadline.throwIfAborted();
          const revised=parseCadDelivery(receipt.file.uri);
          if(revised.kind!=="drawing-repair"||!receipt.edit)throw cadDeliveryUnavailable();
          job.outcome={reference:revised};
        },deadline).catch(error=>{
          const code=deadline.aborted?"cad_drawing_timeout":error instanceof McpCadQueueBusyError?"cad_drawing_busy"
            :error instanceof CadModelingGatewayError?error.code:"cad_drawing_unavailable";
          job.outcome={code};
        }).finally(()=>{
          job.expiresAt=Math.min(credential.expiresAt,Date.now()+drawingResultMs);
          setTimeout(()=>{if(drawingJobs.get(job.jobId)===job)drawingJobs.delete(job.jobId);},
            Math.max(1,job.expiresAt-Date.now())).unref();
        });
      });
      return {jobId:job.jobId,editOperation:job.editOperation};
    },
    async readImportedDrawingJob(reference:CadProjectFile|CadDrawingRepair,jobId:string,signal?:AbortSignal)
      :Promise<CadImportedDrawingPending|CadImportedDrawingReceipt>{
      expire();
      const job=drawingJobs.get(jobId);
      if(!job||job.sourceDigest!==cadDigest(reference))throw cadDeliveryUnavailable();
      const credential=await authorize(job.source,signal);
      if(credential.owner!==job.owner||credential.previewScope!==job.previewScope||drawingJobs.get(jobId)!==job||job.expiresAt<=Date.now())
        throw cadDeliveryUnavailable();
      if(!job.outcome)return {jobId:job.jobId,editOperation:job.editOperation};
      if("code" in job.outcome)throw new CadModelingGatewayError(job.outcome.code,"Drawing edit failed.",422);
      const revision=revisions.get(job.outcome.reference.repairId);
      if(!revision)throw cadDeliveryUnavailable();
      verifyRepair(revision,credential);
      return revision.receipt;
    },
    async importedDrawingPreview(reference:CadProjectFile|CadDrawingRepair,signal?:AbortSignal,presentation?:Presentation,retry?:true,
      region?:CadPreviewRegion):Promise<CadImportedDrawingPreviewStatus>{
      const kind=drawingFileKindForName(reference.name);
      if(!kind)throw cadDeliveryUnavailable();
      if(reference.sizeBytes>cadDrawingRepairByteLimit(kind))throw new CadModelingGatewayError("cad_drawing_budget","The drawing exceeds its repair limit.",413);
      if(reference.kind==="project-file")return projectFilePreview(reference,kind,signal,presentation,retry,region);
      const {repair,credential}=await requireRepair(reference,signal);
      const key=previewKey(repair.source,credential,kind,reference.sha256,presentation,region);
      const picture=previews.get(key);
      if(picture)return {state:"ready",receipt:withPicture(repair,picture)};
      const present=repair.previewTasks.get(key);
      if(!present&&repair.previewTasks.size>=4){
        const failed=[...repair.previewTasks].find(([,task])=>task.state==="failed");
        if(failed)repair.previewTasks.delete(failed[0]);else throw busy();
      }
      const task=!present||present.state==="failed"&&retry?startRepairPreview(repair,key,kind,presentation,credential,region):present;
      return {state:task.state};
    },
    async repairedDrawingFile(reference:CadDrawingRepair,signal?:AbortSignal){
      const {repair,credential}=await requireRepair(reference,signal);
      const bytes=await repairBytes(repair);
      await currentRepair(repair,credential,signal);
      return bytes;
    },
    async repairedDrawingRevision(reference:CadDrawingRepair,signal?:AbortSignal):Promise<CadSavedDrawingRevision>{
      const {repair}=await requireRepair(reference,signal);
      const {edit,resumeTargets}=repair.receipt;
      if(!edit||!resumeTargets||edit.artifactSha256!==reference.sha256)throw cadDeliveryUnavailable();
      return {kind:"drawing-repair",version:1,fileSha256:reference.sha256,parentSourceSha256:edit.sourceSha256,targets:resumeTargets};
    }
  };
  return drawing;
}
