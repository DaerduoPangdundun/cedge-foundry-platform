import {createHash,randomUUID} from "node:crypto";
import {BuildingModelError,BUILDING_MODEL_OUTPUT_LIMIT} from "./contract.js";
import type {CadTransientSourceHandler} from "../transient_upload.js";
import {cadModelCanonicalJson,retainCadModelDesign,reviseCadModelInput,inspectCadModelDesign,
 type CadModelDesignInput,type CadRetainedModelDesign,type CadModelInspectInput,type CadModelReviseInput} from "./mcp_design.js";
export const CAD_MCP_LIMITS={requestBytes:1024*1024,toolResultBytes:1024*1024,sourceBytes:5*1024*1024,uploadChunkBytes:256*1024,entityPageBytes:256*1024,modelPageBytes:32*1024,exportChunkBytes:64*1024,inlineResultBytes:64*1024,modelsBytes:64*1024*1024,maxModels:32,maxRevisionReplaysPerCaller:128,uploadsBytes:20*1024*1024,sessionTtlMs:15*60*1000,maxSessions:128};
const digest=(value:Uint8Array|string)=>createHash("sha256").update(value).digest("hex");
const failure=(code:string,message:string,status=400):never=>{throw new BuildingModelError(code,message,status);};
type Upload={token:string;fileName:string;sha256:string;bytes:Buffer;received:number};
type Artifact={bytes:Buffer;sha256:string;mediaType:string};
type ModelReceipt=Record<string,unknown>&{ok:true;modelToken:string;artifactDelivery:"inline"|"references";
 artifacts:Array<{format:string;sha256:string;bytes:number;mediaType:string;encoding:string;readTool:string}>;
 origin:CadRetainedModelDesign["origin"]|undefined;parametersSha256:string|undefined;inspectTool:string;replayed?:boolean};
type Model={token:string;value:Record<string,unknown>;artifacts:Map<string,Artifact>;bytes:number;response:ModelReceipt;design?:CadRetainedModelDesign;revision?:symbol};
export type CadMcpCaller={id:string;expiresAt:number;requests:Map<string,AbortController>;uploads:Map<string,Upload>;models:Map<string,Model>;revisionReplays:Map<string,{childToken:string}>};
export function cadMcpRequestKey(id:unknown):string|undefined{return typeof id==="string"&&id.length<=200||typeof id==="number"&&Number.isFinite(id)?JSON.stringify([typeof id,id]):undefined;}
export function createCadMcpState(sources:CadTransientSourceHandler,validateModelResult?:(value:Record<string,unknown>)=>void){
 const callers=new Map<string,CadMcpCaller>();let closed=false;
 async function remove(caller:CadMcpCaller){callers.delete(caller.id);for(const request of caller.requests.values())request.abort();caller.uploads.clear();caller.models.clear();caller.revisionReplays.clear();await sources.releaseOwner(caller.id);}
 async function sweep(){await Promise.all([...callers.values()].filter(caller=>caller.expiresAt<=Date.now()&&!caller.requests.size).map(remove));}
 const timer=setInterval(()=>{void sweep().catch(()=>undefined);},60000);timer.unref();
 function take(id:string|undefined){if(closed)return failure("cad_mcp_closed","CAD MCP is closed.",503);const caller=id?callers.get(id):undefined;if(!caller||caller.expiresAt<=Date.now()&&!caller.requests.size)return failure("cad_mcp_session_expired","Initialize a new CAD MCP caller session.",404);caller.expiresAt=Date.now()+CAD_MCP_LIMITS.sessionTtlMs;return caller;}
 async function open(){await sweep();if(closed)return failure("cad_mcp_closed","CAD MCP is closed.",503);if(callers.size>=CAD_MCP_LIMITS.maxSessions)return failure("cad_mcp_capacity","CAD MCP caller capacity is busy.",429);const caller:CadMcpCaller={id:randomUUID(),expiresAt:Date.now()+CAD_MCP_LIMITS.sessionTtlMs,requests:new Map(),uploads:new Map(),models:new Map(),revisionReplays:new Map()};callers.set(caller.id,caller);return caller;}
 const allUploads=()=>[...callers.values()].flatMap(caller=>[...caller.uploads.values()]);
 async function upload(caller:CadMcpCaller,input:Record<string,unknown>,signal:AbortSignal){
  signal.throwIfAborted();
  if(input.action==="begin"){
   if(typeof input.fileName!=="string"||input.fileName.length>240||/[\\/\u0000-\u001f]/u.test(input.fileName)||!/^.+\.(?:dwg|dxf)$/iu.test(input.fileName)||typeof input.sourceSha256!=="string"||!/^[a-f0-9]{64}$/u.test(input.sourceSha256)||!Number.isSafeInteger(input.totalBytes)||Number(input.totalBytes)<1||Number(input.totalBytes)>CAD_MCP_LIMITS.sourceBytes)return failure("cad_source_upload_invalid","Declare a DWG/DXF name, exact SHA and a positive byte count up to 5 MiB.");
   const all=allUploads();if(all.length>=4||all.reduce((sum,item)=>sum+item.bytes.length,0)+Number(input.totalBytes)>CAD_MCP_LIMITS.uploadsBytes)return failure("cad_source_upload_busy","CAD upload capacity is busy.",429);
   const token=randomUUID();caller.uploads.set(token,{token,fileName:input.fileName,sha256:input.sourceSha256,bytes:Buffer.alloc(Number(input.totalBytes)),received:0});return {ok:true,uploadToken:token,nextOffset:0,totalBytes:input.totalBytes,maxChunkBytes:CAD_MCP_LIMITS.uploadChunkBytes};
  }
  const pending=typeof input.uploadToken==="string"?caller.uploads.get(input.uploadToken):undefined;if(!pending)return failure("cad_source_upload_expired","Upload reference expired or is unknown.",410);
  if(input.action==="abort"){caller.uploads.delete(pending.token);return {ok:true,aborted:true};}
  if(input.action==="chunk"){
   if(typeof input.contentBase64!=="string"||input.contentBase64.length>Math.ceil(CAD_MCP_LIMITS.uploadChunkBytes/3)*4||!Number.isSafeInteger(input.offset)||Number(input.offset)<0)return failure("cad_source_upload_invalid","Use a bounded base64 chunk and an exact byte offset.");
   const bytes=Buffer.from(input.contentBase64,"base64"),offset=Number(input.offset);if(!bytes.length||bytes.length>CAD_MCP_LIMITS.uploadChunkBytes||bytes.toString("base64")!==input.contentBase64||offset+bytes.length>pending.bytes.length)return failure("cad_source_upload_invalid","Invalid base64 or chunk size.");
   if(offset!==pending.received){if(offset+bytes.length<=pending.received&&pending.bytes.subarray(offset,offset+bytes.length).equals(bytes))return {ok:true,uploadToken:pending.token,nextOffset:pending.received,reused:true};return failure("cad_source_upload_offset","Upload chunks must be contiguous and immutable.",409);}
   bytes.copy(pending.bytes,offset);pending.received+=bytes.length;return {ok:true,uploadToken:pending.token,nextOffset:pending.received,totalBytes:pending.bytes.length};
  }
  if(input.action!=="commit")return failure("cad_source_upload_invalid","Unknown upload action.");if(pending.received!==pending.bytes.length)return failure("cad_source_upload_incomplete","Upload has not reached its declared EOF.",409);
  try{if(digest(pending.bytes)!==pending.sha256)return failure("cad_source_upload_changed","Upload SHA does not match its declared bytes.",409);return await sources.registerSource({fileName:pending.fileName,content:pending.bytes,sourceSha256:pending.sha256},signal,{ownerId:caller.id,maxSourceBytes:CAD_MCP_LIMITS.sourceBytes});}finally{caller.uploads.delete(pending.token);}
 }
 function admit(value:Record<string,unknown>){
  validateModelResult?.(value);
  if(Buffer.byteLength(JSON.stringify({content:[{type:"text",text:JSON.stringify(value)}],structuredContent:value}))>CAD_MCP_LIMITS.toolResultBytes)
   return failure("cad_mcp_result_budget","The retained model exceeds the final MCP envelope budget.",413);
 }
 function retain(caller:CadMcpCaller,value:Record<string,unknown>,designInput?:CadModelDesignInput,revisionCommit?:{parent:Model;lock:symbol;replaceOriginal:boolean;requestKey:string}):ModelReceipt{
  if(closed||callers.get(caller.id)!==caller)return failure("cad_mcp_session_expired","This CAD MCP caller is no longer active.",410);
  if(revisionCommit&&(caller.models.get(revisionCommit.parent.token)!==revisionCommit.parent||revisionCommit.parent.revision!==revisionCommit.lock))return failure("cad_model_revision_changed","The revision parent is no longer available.",409);
  const bytes=Buffer.byteLength(JSON.stringify(value));if(bytes>BUILDING_MODEL_OUTPUT_LIMIT)return failure("cad_model_budget","Model exceeds its artifact byte budget.",413);
  const design=designInput?retainCadModelDesign(value,designInput):undefined;
  const all=[...callers.values()].flatMap(item=>[...item.models.values()]).filter(item=>item!==(revisionCommit?.replaceOriginal?revisionCommit.parent:undefined));
  const artifacts=new Map<string,Artifact>();for(const [format,key,mediaType] of [["step","step","model/step"],["brep","brep","application/vnd.opencascade.brep"],["obj","obj","text/plain"],["parameters","parameters","application/json"],["provenance","source","application/json"]]){if(value[key]===undefined)continue;const data=Buffer.from(key==="parameters"&&design?cadModelCanonicalJson(design.parameters):typeof value[key]==="string"?value[key] as string:JSON.stringify(value[key]));artifacts.set(format,{bytes:data,sha256:digest(data),mediaType});}
  const retainedBaseBytes=bytes+[...artifacts.values()].reduce((sum,artifact)=>sum+artifact.bytes.length,0)+(design?Buffer.byteLength(JSON.stringify(design)):0);
  const token=randomUUID(),manifest=[...artifacts].map(([format,item])=>({format,sha256:item.sha256,bytes:item.bytes.length,mediaType:item.mediaType,encoding:"utf8",readTool:"cad_model_export"}));
  const identity={origin:design?.origin,parametersSha256:design?.parametersSha256,inspectTool:"cad_model_inspect",...(revisionCommit?{revision:{parentModelToken:revisionCommit.parent.token,parentParametersSha256:revisionCommit.parent.design!.parametersSha256,replacedOriginal:revisionCommit.replaceOriginal}}:{})};
  const inline={...value,ok:true as const,modelToken:token,artifactDelivery:"inline" as const,artifacts:manifest,...identity};
  const result:ModelReceipt=Buffer.byteLength(JSON.stringify(inline))<=CAD_MCP_LIMITS.inlineResultBytes?inline:
   {ok:true,modelToken:token,artifactDelivery:"references",artifacts:manifest,...identity,kind:value.kind,version:value.version,representation:value.representation,backend:value.backend,geometry:value.geometry,units:value.units,axis:value.axis,exportUnitsByFormat:value.exportUnitsByFormat,engineeringValidated:false,nativeCompilerSha256:value.nativeCompilerSha256,nativeRuntimeSha256:value.nativeRuntimeSha256,stepInspection:value.stepInspection,componentCount:Array.isArray(value.components)?value.components.length:undefined,sourceSha256:(value.source as Record<string,unknown>|undefined)?.sourceSha256};
  admit(result);
  const retainedBytes=retainedBaseBytes+Buffer.byteLength(JSON.stringify(result));
  if(all.length>=CAD_MCP_LIMITS.maxModels||all.reduce((sum,item)=>sum+item.bytes,0)+retainedBytes>CAD_MCP_LIMITS.modelsBytes)return failure("cad_model_capacity","CAD artifact capacity is busy; release unused models or explicitly replace the revision parent.",429);
  // All validation, serialization and admission precede this synchronous commit.
  if(revisionCommit?.replaceOriginal)caller.models.delete(revisionCommit.parent.token);
  caller.models.set(token,{token,value,artifacts,bytes:retainedBytes,response:result,design});
  if(revisionCommit){caller.revisionReplays.set(revisionCommit.requestKey,{childToken:token});while(caller.revisionReplays.size>CAD_MCP_LIMITS.maxRevisionReplaysPerCaller)caller.revisionReplays.delete(caller.revisionReplays.keys().next().value!);}
  return result;
 }
 function model(caller:CadMcpCaller,token:string){const result=caller.models.get(token);if(!result)return failure("cad_model_expired","Model reference expired or is unknown.",410);return result;}
 function release(caller:CadMcpCaller,token:string){const parent=caller.models.get(token);if(parent?.revision)return failure("cad_model_revision_busy","This model has an in-flight revision.",409);return caller.models.delete(token);}
 function inspect(caller:CadMcpCaller,input:CadModelInspectInput){const selected=model(caller,input.modelToken);if(!selected.design)return failure("cad_model_design_unavailable","This model has no retained editable input.",422);return inspectCadModelDesign(selected.token,selected.design,input,CAD_MCP_LIMITS.modelPageBytes);}
 async function revise(caller:CadMcpCaller,input:CadModelReviseInput,compile:(next:CadModelDesignInput)=>Promise<Record<string,unknown>>,signal:AbortSignal):Promise<ModelReceipt>{
  signal.throwIfAborted();
  if(closed||callers.get(caller.id)!==caller)return failure("cad_mcp_session_expired","This CAD MCP caller is no longer active.",410);
  const requestKey=digest(cadModelCanonicalJson({...input,replaceOriginal:input.replaceOriginal===true})),prior=caller.revisionReplays.get(requestKey);
  if(prior){const child=caller.models.get(prior.childToken);if(!child)return failure("cad_model_revision_replay_expired","The exact revision completed, but its child model is no longer retained.",410);const result={...child.response,replayed:true};admit(result);return result;}
  const parent=model(caller,input.modelToken);
  if(parent.revision)return failure("cad_model_revision_busy","This model has an in-flight revision.",409);
  if(!parent.design)return failure("cad_model_design_unavailable","This model has no retained editable input.",422);
  if(parent.design.parametersSha256!==input.expectedParametersSha256)return failure("cad_model_parameters_changed","Parameters SHA does not match this immutable model.",409);
  const lock=Symbol("cad-model-revision");parent.revision=lock;
  try{
   const next=reviseCadModelInput(parent.design,input);
   if(!input.replaceOriginal&&[...callers.values()].reduce((sum,item)=>sum+item.models.size,0)>=CAD_MCP_LIMITS.maxModels)return failure("cad_model_capacity","CAD artifact capacity is busy; release unused models or explicitly replace the revision parent.",429);
   const value=await compile(next);signal.throwIfAborted();
   if(caller.models.get(parent.token)!==parent)return failure("cad_model_revision_changed","The revision parent is no longer available.",409);
   return retain(caller,value,next,{parent,lock,replaceOriginal:input.replaceOriginal===true,requestKey});
  }finally{if(parent.revision===lock)delete parent.revision;}
 }
 function exported(caller:CadMcpCaller,input:{modelToken:string;format:string;sha256:string;offset?:number;length?:number}){
  const selected=model(caller,input.modelToken),artifact=selected.artifacts.get(input.format);if(!artifact)return failure("cad_model_export_invalid","Requested model export is unavailable.",404);if(input.sha256!==artifact.sha256)return failure("cad_model_export_changed","Export SHA does not match this immutable model.",409);
  const offset=input.offset??0,length=input.length??CAD_MCP_LIMITS.exportChunkBytes;if(!Number.isSafeInteger(offset)||offset<0||offset>artifact.bytes.length||!Number.isInteger(length)||length<1||length>CAD_MCP_LIMITS.exportChunkBytes)return failure("cad_model_export_invalid","Use a bounded byte window within the export.");
  const chunk=artifact.bytes.subarray(offset,offset+length),nextOffset=offset+chunk.length<artifact.bytes.length?offset+chunk.length:null;return {ok:true,modelToken:selected.token,format:input.format,sha256:artifact.sha256,bytes:artifact.bytes.length,offset,returnedBytes:chunk.length,nextOffset,encoding:"base64",contentBase64:chunk.toString("base64"),complete:nextOffset===null};
 }
 return {open,take,upload,retain,model,release,inspect,revise,exported,remove,sweep,async close(){closed=true;clearInterval(timer);await Promise.all([...callers.values()].map(remove));}};
}
