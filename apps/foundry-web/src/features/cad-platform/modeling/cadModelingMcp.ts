import {CAD_ASSEMBLY_INPUT_LIMIT,cadModelComponentLimit,cadModelMesh} from "#shared/cad-model-preview";
import {ApiError} from "../../../shared/api";
import {sha256CadArtifact} from "../../../shared/cad-preview/cadArtifactDigest";
import {decodeCadSceneBase64} from "../../../shared/cad-preview/cadSceneBase64";
import { createPlatformMcpClient,PlatformMcpError } from "../../../shared/platform-mcp";
import {decodeCadModelingBundle} from "./cadModelingBundle";
import type { CadModelCapabilities, CadModelParameters, CadModelResult, CadProjectDrawing, CadSourceLines, CadSourceModelInput,CadSourceReadScope } from "./cadModelingContracts";

export class CadModelInputBudgetError extends Error {
  constructor(readonly limitBytes: number) {
    super(`Model parameters exceed the ${limitBytes / 1024} KB request limit. Reduce the number or complexity of components.`);
  }
}

export class CadModelingUnknownOutcomeError extends Error { readonly outcome="unknown";readonly previewTtlMs=600000;readonly maxCachedPreviews=8; constructor(cause:unknown){super("MCP modeling did not deliver a confirmed compute receipt; no automatic compute retry was made. Unacknowledged previews may occupy one of 8 slots until their 10 minute TTL.",{cause});this.name="CadModelingUnknownOutcomeError";} }
const PREFIX="platform.cad.modeling.", MAX=8*1024*1024, CHUNK=48*1024;
const formats={parameters:"application/json",mesh:"application/json",provenance:"application/json",step:"model/step",brep:"application/vnd.opencascade.brep",obj:"model/obj"} as const;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
// Only current synchronous MCP dispatch errors prove the modeling operation did
// not run. Tool/output-delivery errors may arrive after native work completed.
function rejectedBeforeCompute(error:unknown){
 if(error instanceof PlatformMcpError)return error.kind==="rpc"&&object(error.details)&&Number.isSafeInteger(error.details.code)&&(error.details.code===-32601||error.details.code===-32602);
 return error instanceof ApiError&&[400,401,403,404,413].includes(error.status);
}
// A returned business failure is distinct from pre-dispatch rejection. Neither
// classification authorizes a retry or proves the native process never ran.
function confirmedComputeFailure(error:unknown,operation:string,projectId:string,file?:CadProjectDrawing){
 if(!(error instanceof PlatformMcpError)||error.kind!=="tool"||!object(error.details))return false;
 const payload=error.details,content=payload.structuredContent;
 if(payload.isError!==true||!object(content)||content.ok!==false||content.resultRetention!=="ephemeral"||content.delivery!==undefined)return false;
 const result=content.result;
 if(!object(result)||result.kind!=="platform_operation_result"||result.ok!==false||result.data!==undefined||!object(result.operation)||!object(result.execution)||!object(result.error))return false;
 const identity=result.operation,execution=result.execution,owner=identity.owner,reason=result.error;
 if(identity.apiName!==operation||identity.operationId!==operation.replace(/\.v1$/u,"")||identity.version!=="1.0.0"||!object(owner)||owner.kind!=="platform"||owner.id!=="cad"||owner.version!=="1.0.0"||typeof identity.generation!=="string"||!identity.generation||!sha(identity.contractDigest))return false;
 if(execution.projectId!==projectId||![execution.actor,execution.organizationId,execution.spaceId].every(v=>typeof v==="string"&&v.length>0)||execution.resourceId!==file?.resourceId||execution.resourceType!==(file?"upload-files":undefined))return false;
 if(typeof reason.code!=="string"||typeof reason.message!=="string"||!reason.message||content.error!==reason.message)return false;
 // Generic cancellation/output/delivery/internal errors may follow completed
 // native work and remain an unknown compute outcome.
 return ["cad_model_invalid","cad_model_busy","cad_capacity","cad_modeling_capacity","cad_modeling_authority_unavailable","cad_model_source_changed","cad_model_source_unsupported","operation_forbidden"].includes(reason.code);
}
const sha=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
function invalid(message:string):never{throw Error(`Invalid MCP modeling ${message}.`);}
function equal(a:unknown,b:unknown){return canonical(a)===canonical(b);}
function canonical(v:unknown):string{const sort=(x:unknown):unknown=>Array.isArray(x)?x.map(sort):object(x)?Object.fromEntries(Object.entries(x).filter(([,value])=>value!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=>[key,sort(value)])):x;return JSON.stringify(sort(v));}
const jsonDigest=(v:unknown)=>sha256CadArtifact(new TextEncoder().encode(canonical(v)));
function runtime(value:unknown){if(!object(value)||!sha(value.nativeRuntimeSha256)||!sha(value.nativeCompilerSha256)||!object(value.backend)||value.backend.name!=="occt"||value.backend.version!=="8.0.1")return invalid("runtime pins");return {nativeRuntimeSha256:value.nativeRuntimeSha256,nativeCompilerSha256:value.nativeCompilerSha256,backend:{name:value.backend.name,version:value.backend.version}};}
async function capabilities(client:ReturnType<typeof createPlatformMcpClient>,signal?:AbortSignal){
 const result=await client.call<Record<string,unknown>>(PREFIX+"capabilities.v1",{}, {signal});
 if(!object(result)||typeof result.ready!=="boolean"||!object(result.capabilities)||!object(result.limits))return invalid("capabilities");
 const value=result.capabilities;
 if(result.ready){if(value.ok!==true||value.ready!==true)invalid("ready state");runtime(value);}
 return {result,value};
}
export async function mcpModelCapabilities(projectId:string,signal?:AbortSignal):Promise<CadModelCapabilities>{const client=createPlatformMcpClient(projectId);try{const {result,value}=await capabilities(client,signal);return {...value,ok:value.ok===true,ready:result.ready===true} as CadModelCapabilities;}finally{await client.dispose();}}
async function sourcePins(client:ReturnType<typeof createPlatformMcpClient>,file:CadProjectDrawing,signal?:AbortSignal){
 const catalog=await client.call<Record<string,unknown>>("platform.cad.files.list.v1",{limit:100},{signal});
 if(!object(catalog)||!sha(catalog.catalogSha256)||!sha(catalog.unitPolicySha256)||!object(catalog.engine)||!sha(catalog.engine.revision)||!object(catalog.value)||!Array.isArray(catalog.value.files))invalid("source catalog");
 const files=catalog.value.files.filter(object),selected=files.find(item=>item.fileId===file.fileId);
 if(selected?selected.sha256!==file.sha256:catalog.value.truncated!==true)invalid("selected file SHA");
 return {expectedCatalogSha256:catalog.catalogSha256,expectedUnitPolicySha256:catalog.unitPolicySha256,expectedEngineRevision:catalog.engine.revision};
}
function sourceMatches(source:unknown,file:CadProjectDrawing){if(!object(source)||source.fileId!==file.fileId||source.sourceSha256!==file.sha256||source.fileName!==file.name)invalid("source receipt");}
export async function mcpSourceLines(projectId:string,file:CadProjectDrawing,offset:number,expectedSnapshotId?:string,signal?:AbortSignal,kind:CadSourceModelInput['kind']='wall',scope?:CadSourceReadScope):Promise<CadSourceLines>{
 if(!['wall','profile_extrusion','circle_extrusion'].includes(kind))invalid('source model kind');
 if(!Number.isSafeInteger(offset)||offset<0||offset>1000000||offset>0&&!sha(expectedSnapshotId))invalid("source page request");
 if(scope!==undefined&&(!object(scope)||Object.keys(scope).some(key=>!['layer','handle'].includes(key))
  ||scope.layer!==undefined&&(typeof scope.layer!=='string'||scope.layer.length>256)
  ||scope.handle!==undefined&&(typeof scope.handle!=='string'||scope.handle.trim()!==''&&!/^[0-9a-f]{1,32}$/iu.test(scope.handle.trim()))))invalid('source read scope');
 const readScope={...(scope?.layer?{layer:scope.layer}:{}),...(scope?.handle?.trim()?{handle:scope.handle.trim().toUpperCase()}: {})};
 const project=createPlatformMcpClient(projectId),client=createPlatformMcpClient(projectId,{resourceId:file.resourceId,resourceType:"upload-files"});
 try{const caps=await capabilities(project,signal);
 const supportedScopes=caps.value.sourceReadScopes;
 if(Object.keys(readScope).length&&(!Array.isArray(supportedScopes)||Object.keys(readScope).some(key=>!supportedScopes.includes(key))))invalid('source read scope unsupported by this service');
 const pins={expectedModelingRuntimeSha256:runtime(caps.value).nativeRuntimeSha256,...await sourcePins(client,file,signal)};
 const result=await client.call<Record<string,unknown>>(PREFIX+"source.entities.v1",{...pins,fileId:file.fileId,sourceSha256:file.sha256,limit:100,offset,...readScope,...(kind!=='wall'?{kind}:{}),...(expectedSnapshotId?{expectedSnapshotId}:{})},{signal});
 sourceMatches(result.source,file);if(result.ok!==true||!equal(result.runtime,runtime(caps.value))||!Array.isArray(result.entities)||result.entities.length>100||!object(result.page))invalid("source entities");
 if((Object.keys(readScope).length||result.readScope!==undefined)&&!equal(result.readScope,readScope))invalid('source read scope continuity');
 const page=result.page;if(page.nextOffset!==null&&result.entities.length===0||!sha(page.snapshotId)||expectedSnapshotId!==undefined&&page.snapshotId!==expectedSnapshotId||page.offset!==offset||page.returnedRows!==result.entities.length||!Number.isSafeInteger(page.totalRows)||Number(page.totalRows)>1000000||Number(page.totalRows)<offset+result.entities.length||page.sourceSha256!==file.sha256||page.nextOffset!==(offset+result.entities.length<Number(page.totalRows)?offset+result.entities.length:null))invalid("source pagination");
 if(result.entities.some(item=>!object(item)||typeof item.entityId!=="string"||!item.entityId||typeof item.handle!=="string"||!item.handle||!sha(item.fingerprint)||item.entityType!==(kind==='wall'?'LINE':kind==='circle_extrusion'?'CIRCLE':'LWPOLYLINE')||item.containerType!=="layout"||item.containerName!=="Model"||typeof item.layer!=="string")||new Set(result.entities.map(item=>(item as Record<string,unknown>).entityId)).size!==result.entities.length)invalid("entity identities");
 for(const item of result.entities){
  if(readScope.layer!==undefined&&(item as Record<string,unknown>).layer!==readScope.layer||readScope.handle!==undefined&&String((item as Record<string,unknown>).handle).toUpperCase()!==readScope.handle)invalid('source entity read scope');
  const profile=(item as Record<string,unknown>).sourceProfile;
  const circle=(item as Record<string,unknown>).sourceCircle;
  if(circle!==undefined&&((item as Record<string,unknown>).entityType!=='CIRCLE'||!object(circle)||typeof circle.horizontal!=='boolean'))invalid('source circle summary');
  if(profile!==undefined&&((item as Record<string,unknown>).entityType!=='LWPOLYLINE'||!object(profile)||!Number.isSafeInteger(profile.vertexCount)||Number(profile.vertexCount)<0||['closed','curved','hasWidth','horizontal'].some(field=>typeof profile[field]!=='boolean')))invalid('source profile summary');
  const geometry=(item as Record<string,unknown>).sourceGeometry;if(geometry===undefined)continue;
  const finitePoint=(point:unknown,size:number)=>Array.isArray(point)&&point.length===size&&point.every(value=>typeof value==='number'&&Number.isFinite(value));
  if(kind==='wall'){
   if(!object(geometry)||geometry.type!=='LINE'||geometry.coordinateSpace!=='source_xyz'||![geometry.start,geometry.end].every(point=>finitePoint(point,3)))invalid('source LINE preview coordinates');
  }else if(kind==='circle_extrusion'){
   if(!object(geometry)||geometry.type!=='CIRCLE'||geometry.coordinateSpace!=='source_ocs'||!finitePoint(geometry.center,3)||typeof geometry.radius!=='number'||!Number.isFinite(geometry.radius)||geometry.radius<=0||!finitePoint(geometry.extrusion,3)||!object(circle))invalid('source circle preview coordinates');
  }else if(!object(geometry)||geometry.type!=='LWPOLYLINE'||geometry.coordinateSpace!=='source_ocs'||!Array.isArray(geometry.points)||geometry.points.length<2||geometry.points.length>257||!geometry.points.every(point=>finitePoint(point,2))
   ||typeof geometry.closed!=='boolean'||typeof geometry.elevation!=='number'||!Number.isFinite(geometry.elevation)||!finitePoint(geometry.extrusion,3)||(geometry.extrusion as number[])[0]!==0||(geometry.extrusion as number[])[1]!==0||(geometry.extrusion as number[])[2]===0
   ||!object(profile)||profile.horizontal!==true||profile.curved!==false)invalid('source profile preview coordinates');
  if(object(geometry)&&geometry.type==='LWPOLYLINE'&&object(profile)&&Array.isArray(geometry.points)&&(geometry.closed!==profile.closed||geometry.points.length!==profile.vertexCount))invalid('source profile summary continuity');
  if(object(geometry)&&geometry.type==='CIRCLE'&&object(circle)&&Array.isArray(geometry.extrusion)&&circle.horizontal!==(geometry.extrusion[0]===0&&geometry.extrusion[1]===0&&geometry.extrusion[2]!==0))invalid('source circle summary continuity');
 }
 return result as unknown as CadSourceLines;
 }finally{await Promise.allSettled([project.dispose(),client.dispose()]);}
}

/** Native computation is never retried. A known preview is always released before closing its original session. */
export async function mcpBuildModel(projectId:string,parameters:CadModelParameters|CadSourceModelInput,signal?:AbortSignal):Promise<CadModelResult>{
 signal?.throwIfAborted();
 const file="file" in parameters?parameters.file:undefined,project=createPlatformMcpClient(projectId),client=file?createPlatformMcpClient(projectId,{resourceId:file.resourceId,resourceType:"upload-files"}):project;
 let modelId:string|undefined,releasePins:Record<string,unknown>={},failure:unknown,output:CadModelResult|undefined;
 try{
  const caps=await capabilities(project,signal),native=runtime(caps.value),source=file?await sourcePins(client,file,signal):{};
  if(file&&'kind' in parameters&&parameters.kind!=='wall'&&(!Array.isArray(caps.value.sourceKinds)||!caps.value.sourceKinds.includes(parameters.kind)))
   throw Error(parameters.kind==='circle_extrusion'?'The current modeling service does not support source circles.':'The current modeling service does not support closed source outlines.');
  const pins={expectedModelingRuntimeSha256:native.nativeRuntimeSha256,...source};releasePins=source;
  const input=file?{...parameters,file:undefined,fileId:file.fileId,sourceSha256:file.sha256}:parameters;
  const clean=Object.fromEntries(Object.entries(input).filter(([,value])=>value!==undefined));
  const request={...clean,...pins};
  const assemblyBudget=!file&&clean.composition==='assembly'&&object(caps.result.limits)&&caps.result.limits.assemblyInputBytes===CAD_ASSEMBLY_INPUT_LIMIT;
  const limitBytes=assemblyBudget?CAD_ASSEMBLY_INPUT_LIMIT:64*1024;
  if(new TextEncoder().encode(JSON.stringify(assemblyBudget?request:clean)).length>limitBytes)throw new CadModelInputBudgetError(limitBytes);
  let receipt:Record<string,unknown>;
  try{receipt=await client.call<Record<string,unknown>>(PREFIX+(file?"from-source":"preview")+".v1",request,{signal});}catch(error){if(rejectedBeforeCompute(error)||confirmedComputeFailure(error,PREFIX+(file?"from-source":"preview")+".v1",projectId,file))throw error;throw new CadModelingUnknownOutcomeError(error); }
  if(object(receipt)&&typeof receipt.modelId==="string"&&receipt.modelId.length>0&&receipt.modelId.length<=320)modelId=receipt.modelId;
  if(!modelId)throw new CadModelingUnknownOutcomeError(Error("Compute receipt model identity is missing."));
  if(receipt.kind!=="cad_modeling_preview_receipt"||!sha(receipt.requestDigest)||receipt.requestDigest!==await jsonDigest(request)||!sha(receipt.parametersSha256)||!equal(receipt.runtime,native)||receipt.engineeringValidated!==false||!Array.isArray(receipt.exports)||receipt.exports.length!==6||typeof receipt.expiresAt!=="string"||!Number.isFinite(Date.parse(receipt.expiresAt))||Date.parse(receipt.expiresAt)<=Date.now()||Date.parse(receipt.expiresAt)>Date.now()+10*60*1000+5000)invalid("preview receipt");
  if(file)sourceMatches(receipt.source,file);
  const operation=PREFIX+(file?"source.result.read":"result.read")+".v1";let texts:Record<string,string>={},aggregate=0;
  const seen=new Set<string>();
  for(const descriptor of receipt.exports){
   if(!object(descriptor)||typeof descriptor.format!=="string"||!Object.hasOwn(formats,descriptor.format)||seen.has(descriptor.format)||!sha(descriptor.sha256)||!Number.isSafeInteger(descriptor.sizeBytes)||Number(descriptor.sizeBytes)<1||descriptor.operation!==operation||descriptor.mediaType!==formats[descriptor.format as keyof typeof formats])invalid("export descriptor");
   seen.add(descriptor.format);aggregate+=Number(descriptor.sizeBytes);if(aggregate>MAX)invalid("aggregate export budget");
   const args={...pins,modelId,format:descriptor.format,expectedArtifactSha256:descriptor.sha256,offset:0,limit:CHUNK};
   if(!equal(descriptor.arguments,args))invalid("descriptor arguments or scope");
  }
  async function readArtifactWindows(descriptor:Record<string,unknown>){
   const bytes=new Uint8Array(Number(descriptor.sizeBytes)),lifetime=new AbortController();
   const readSignal=signal?AbortSignal.any([signal,lifetime.signal]):lifetime.signal;
   const expiresAt=Date.parse(receipt.expiresAt as string);
   async function readRange(start:number,end:number){
    try{
     for(let offset=start;offset<end;){
      readSignal.throwIfAborted();
      if(expiresAt<=Date.now())invalid("expired preview");
      const limit=end===bytes.length?CHUNK:Math.min(CHUNK,end-offset);
      const chunk=await client.call<Record<string,unknown>>(operation,{...pins,modelId,format:descriptor.format,
        expectedArtifactSha256:descriptor.sha256,offset,limit},{signal:readSignal});
      if(chunk.kind!=="cad_modeling_export_chunk"||chunk.modelId!==modelId||chunk.format!==descriptor.format
        ||chunk.mediaType!==descriptor.mediaType||chunk.sha256!==descriptor.sha256||chunk.totalBytes!==bytes.length
        ||chunk.offset!==offset||chunk.encoding!=="base64"||chunk.expiresAt!==receipt.expiresAt||typeof chunk.content!=="string"
        ||chunk.content.length>65536||! /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(chunk.content))invalid("export chunk identity");
      const decoded=decodeCadSceneBase64(chunk.content);
      if(decoded.length!==chunk.returnedBytes||!decoded.length||decoded.length>limit||offset+decoded.length>end
        ||!sha(chunk.chunkSha256)||await sha256CadArtifact(decoded)!==chunk.chunkSha256)invalid("chunk SHA or bounds");
      const next=offset+decoded.length;
      if(chunk.nextOffset!==(next<bytes.length?next:null)||chunk.eof!==(next===bytes.length))invalid("chunk pagination");
      bytes.set(decoded,offset);offset=next;
     }
    }catch(cause){lifetime.abort(cause);throw cause;}
   }
   if(assemblyBudget&&bytes.length>=CHUNK*4){
    // Each lane owns a disjoint range of this immutable artifact. Wait for all
    // reads to settle before release, including on cancellation or verification failure.
    const span=Math.ceil(bytes.length/(3*CHUNK))*CHUNK;
    await Promise.allSettled([0,span,2*span].filter(start=>start<bytes.length).map(start=>readRange(start,Math.min(start+span,bytes.length))));
    readSignal.throwIfAborted();
   }else await readRange(0,bytes.length);
   return bytes;
  }
  // An absent optional bundle (or an older browser without gzip streams) keeps
  // the exact original six-read path. A corrupt advertised bundle never falls
  // back to hide a failed verification and never triggers another compute.
  if(receipt.bundle!==undefined&&typeof DecompressionStream!=="undefined"){
   const bundle=receipt.bundle;
   if(!object(bundle)||bundle.schema!=="cad-modeling-export-bundle.v1"||bundle.encoding!=="gzip"||bundle.format!=="bundle"||bundle.mediaType!=="application/gzip"||!sha(bundle.sha256)||!sha(bundle.uncompressedSha256)||!Number.isSafeInteger(bundle.sizeBytes)||Number(bundle.sizeBytes)<1||aggregate+Number(bundle.sizeBytes)>MAX||bundle.operation!==operation||!equal(bundle.arguments,{...pins,modelId,format:"bundle",expectedArtifactSha256:bundle.sha256,offset:0,limit:CHUNK}))invalid("bundle descriptor arguments or budget");
   texts=await decodeCadModelingBundle(await readArtifactWindows(bundle),bundle,receipt.exports as Record<string,unknown>[],signal);
  }else{
   for(const descriptor of receipt.exports as Record<string,unknown>[]){
    const bytes=await readArtifactWindows(descriptor);
    if(await sha256CadArtifact(bytes)!==descriptor.sha256)invalid("whole export SHA");
    texts[String(descriptor.format)]=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
   }
  }
  const model=JSON.parse(texts.parameters!),mesh=JSON.parse(texts.mesh!),provenance=JSON.parse(texts.provenance!);
  if(!object(model)||model.units!=="m"||!Array.isArray(model.components)||model.components.length<1||model.components.length>cadModelComponentLimit(model.composition)||await jsonDigest(model)!==receipt.parametersSha256||!file&&!equal(model,parameters)||!object(mesh)||mesh.units!=="m"||mesh.axis!=="Z_UP"||!Array.isArray(mesh.parts)||!Array.isArray(mesh.componentMeshes))invalid("parameter or mesh payload");
  if(!object(provenance)||!equal(provenance.runtime,native)||!equal(provenance.geometry,receipt.geometry)||provenance.requestDigest!==receipt.requestDigest||provenance.parametersSha256!==receipt.parametersSha256||!equal(provenance.stepInspection,receipt.stepInspection)||provenance.engineeringValidated!==false)invalid("provenance continuity");
  if(!object(receipt.parameters)||receipt.parameters.units!=="m"||receipt.parameters.exportFormat!=="parameters"||receipt.parameters.componentCount!==model.components.length)invalid("parameter summary");
  if(file){
   sourceMatches(provenance.source,file);if(!equal(provenance.sourceParameters,clean))invalid("source parameter continuity");
   const full=provenance.source as Record<string,unknown>,snapshots=Array.isArray(full.snapshots)?full.snapshots:[],selections=clean.selections as unknown[];
   // Native boolean union may fuse several complete walls into one solid. Count
   // source parameters and component metadata, never union solids, against axes.
   if(!['wall','profile_extrusion','circle_extrusion'].includes(String(clean.kind))||!Array.isArray(selections)||selections.length<1||selections.length>100||snapshots.length!==selections.length||model.components.length!==selections.length||new Set(model.components.map(item=>object(item)?item.id:undefined)).size!==selections.length||model.components.some(item=>!object(item)||(clean.kind==='circle_extrusion'?(item.kind!=='primitive'||item.primitive!=='cylinder'):item.kind!==clean.kind)||typeof item.id!=="string"||!item.id))invalid("source selection or component count");
   if(snapshots.some((snapshot,index)=>{const selected=selections[index];return !object(snapshot)||!object(selected)||snapshot.entityId!==selected.entityId||snapshot.handle!==selected.handle||snapshot.fingerprint!==selected.fingerprint||!sha(snapshot.snapshotId)||selected.expectedSnapshotId!==undefined&&snapshot.snapshotId!==selected.expectedSnapshotId;})||new Set(snapshots.map(item=>(item as Record<string,unknown>).entityId)).size!==selections.length||new Set(snapshots.map(item=>(item as Record<string,unknown>).handle)).size!==selections.length)invalid("source selection identities");
   if(!Array.isArray(selections)||!equal(receipt.source,{...full,snapshots:snapshots.slice(0,8),selectedEntityCount:snapshots.length,snapshotsTruncated:snapshots.length>8})||!equal(receipt.sourceParameters,{...clean,selections:selections.slice(0,8),selectedEntityCount:selections.length,selectionsTruncated:selections.length>8}))invalid("source summary continuity");
  }
  if(!object(receipt.geometry)||receipt.geometry.valid!==true||!Number.isSafeInteger(receipt.geometry.solidCount)||typeof receipt.geometry.volumeM3!=="number"||!Number.isFinite(receipt.geometry.volumeM3)||!Array.isArray(receipt.geometry.boundsMetres)||receipt.geometry.boundsMetres.length!==6||!receipt.geometry.boundsMetres.every(v=>typeof v==="number"&&Number.isFinite(v)))invalid("geometry payload");
  for(const part of [...mesh.parts,...mesh.componentMeshes])if(!cadModelMesh(part))invalid("mesh topology");
  if(!object(provenance.backend)||provenance.backend.name!==native.backend.name||provenance.backend.version!==native.backend.version||typeof provenance.version!=="string"||!provenance.version||!sha(provenance.modelDigest)||!Array.isArray(provenance.components)||provenance.components.length!==model.components.length||provenance.components.some((item,index)=>{const expected=(model.components as unknown[])[index];return !object(item)||!object(expected)||item.id!==expected.id||item.kind!==expected.kind||!object(item.geometry)||typeof item.geometry.volumeM3!=="number"||!Number.isFinite(item.geometry.volumeM3)||item.geometry.volumeM3<0;}))invalid("native metadata");
  output={ok:true,backend:provenance.backend as CadModelResult["backend"],version:provenance.version,parameters:model as unknown as CadModelParameters,parts:mesh.parts as CadModelResult["parts"],componentMeshes:mesh.componentMeshes as CadModelResult["componentMeshes"],geometry:receipt.geometry as CadModelResult["geometry"],components:provenance.components as CadModelResult["components"],step:texts.step!,brep:texts.brep!,obj:texts.obj!,modelDigest:provenance.modelDigest,engineeringValidated:false,...(file?{source:provenance.source as Record<string,unknown>}:{})};
  signal?.throwIfAborted();
 }catch(error){failure=error;}
 finally{
  if(modelId){try{const release=await client.call<Record<string,unknown>>(PREFIX+(file?"source.result.release":"result.release")+".v1",{...releasePins,modelId},{signal:AbortSignal.timeout(15000)});if(release.kind!=="cad_modeling_release_receipt"||release.modelId!==modelId||release.released!==true)invalid("release receipt");}catch(error){failure=new Error("MCP modeling preview release was not confirmed; its slot expires within 10 minutes. No compute retry was made.",{cause:failure??error});}}
  await Promise.allSettled([...new Set([project,client])].map(item=>item.dispose()));
 }
 if(failure)throw failure;if(!output)invalid("missing model result");return output;
}

/** Exact existing dispatch/business rejection classification for a prepared parameter duplicate. */
export function cadConfirmedParameterModelingRejection(error:unknown,projectId:string):boolean{
 return rejectedBeforeCompute(error)||confirmedComputeFailure(error,PREFIX+'preview.v1',projectId);
}
