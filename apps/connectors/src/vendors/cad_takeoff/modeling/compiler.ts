import {spawn} from "node:child_process";
import {declaredSourceKinds} from './source_capabilities.js';
import {CAD_ASSEMBLY_COMPONENT_LIMIT,CAD_FUSED_COMPONENT_LIMIT,cadModelPartComponents} from '#shared/cad-model-preview';
import {rethrowCadSourceModelFailure} from './source_failure.js';
import {existsSync} from "node:fs";
import {realpath,readdir,stat} from "node:fs/promises";
import {createHash} from "node:crypto";
import {basename,delimiter,dirname,join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {promisify} from "node:util";
import {gunzip} from "node:zlib";
import {createNativeIntegrityFileVerifier,mapNativeIntegrityFiles,NativeIntegrityCapacityError,readNativeIntegrityBytes,withNativeIntegrityJob} from "../runtime_integrity.js";
import {createNativeReadbackCache} from "../native_readback_cache.js";
import {CadNativeComputeBusyError,withCadNativeCompute} from "../native_work_scheduler.js";
import {readCadImportedStepFrame} from "#shared/cad-imported-step-frame";
import {cadStepBodySplitRevisionMatches,cadStepChamferSetbackInspectionMatches,cadStepDirectionalExtrusionResultMatches,
  cadStepDirectionalExtrusionTargetEditSchema,cadStepDirectionalExtrusionVectorEditSchema,cadStepDraftMeasurementsMatch,
  cadStepEdgeFinishRemovalMeasurementMatches,cadStepEdgeFinishResizeMeasurementMatches,cadStepFaceAlignmentResultMatches,
  cadStepFaceDistanceResultMatches,cadStepFaceMergeMeasurementMatches,
  cadStepFaceOffsetMeasurementMatches,cadStepFaceReplaceMeasurementMatches,cadStepFaceSplitMeasurementMatches,
  cadStepFindEdgesNearPointResultMatches,cadStepFindFacesNearPointResultMatches,
  cadStepHoleHealMeasurementMatches,cadStepHoleMeasurementsMatch,
  cadStepMultiFaceOffsetMeasurementsMatch,cadStepSurfaceEditReceiptMatches} from "#shared/cad-profile";
import {cadImportedStepFacePage,cadImportedStepEdgePage,cadImportedStepEdgeReceipt,cadImportedStepShellReceipt,cadImportedStepDiameterReceipt,
  cadImportedStepCylinderSplitReceipt,cadModelArtifacts,cadModelBounds as boundsContract,cadModelGeometry as geometryContract,cadModelMesh as meshContract,
  matchesCadModelStep,type CadSolidGeometry} from "#shared/cad-model-preview";
const runtimeFileVerifier=createNativeIntegrityFileVerifier(512);
import {BuildingModelError,buildingModelParameters,buildingModelSourceSelection,BUILDING_MODEL_INPUT_LIMIT,BUILDING_MODEL_OUTPUT_LIMIT,
  BUILDING_MODEL_PREVIEW_ENCODING,BUILDING_MODEL_PREVIEW_LIMIT,
  BUILDING_MODEL_PROTOCOL,BUILDING_MODEL_OCCT_VERSION,IMPORTED_STEP_PROTOCOL,IMPORTED_STEP_INPUT_LIMIT,IMPORTED_STEP_HEADER_LIMIT,
  IMPORTED_STEP_PROFILE_HEADER_LIMIT,IMPORTED_STEP_MAX_BODIES,IMPORTED_STEP_MAX_REFERENCE_SURFACES,
  importedStepBodySplitCommandSchema,importedStepCommandSchema,type NativeModelSourceSelection} from "./contract.js";
const unzip=promisify(gunzip);
const stepReadbacks=createNativeReadbackCache(24,8*1024*1024,BUILDING_MODEL_PREVIEW_LIMIT);

/** Server configuration only. Callers cannot supply an executable or filesystem path. */
export function buildingModelExecutable():string {
  const configured=process.env.CAD_MODELING_EXECUTABLE?.trim();if(configured)return resolve(configured);
  let directory=dirname(fileURLToPath(import.meta.url));
  for(let i=0;i<12;i++){
    const path=resolve(directory,".platform/cad-occt-build",...(process.platform==="win32"?["Release","cad-building-model.exe"]:["cad-building-model"]));
    if(existsSync(path))return path;
    const parent=dirname(directory);if(parent===directory)break;directory=parent;
  }
  return "";
}
interface CompilerIdentity{path:string;nativeCompilerSha256:string;nativeRuntimeSha256:string}
export type BuildingModelReadiness={ready:true;backend:"occt";version:string;protocol:string;nativeCompilerSha256:string;nativeRuntimeSha256:string;
  sourceKinds:Array<'wall'|'profile_extrusion'|'circle_extrusion'>;importedStepProtocol?:typeof IMPORTED_STEP_PROTOCOL;
  importedStepOutputEncoding?:typeof BUILDING_MODEL_PREVIEW_ENCODING;importedStepFramedOutput?:true;verifiedStepSource?:true;stepViewportReuse?:true;
  stepPlanarEdits?:true;stepEdgeEdits?:true;stepShellEdits?:true;stepDiameterEdits?:true;stepCylinderRangeEdits?:true;stepProfileEdits?:true;stepHoleEdits?:true;stepDraftEdits?:true;
  stepHoleHealEdits?:true;stepHoleHealCurvedOpenings?:true;
  stepFaceOffsetEdits?:true;stepFaceOffsetFilletEdits?:true;stepFaceOffsetFacetEdits?:true;stepMultiFaceOffsetEdits?:true;
  stepFaceReplaceEdits?:true;stepFaceReplaceReferenceEdits?:true;stepFaceSplitEdits?:true;stepFaceSplitProfileEdits?:true;stepFaceSplitCylinderEdits?:true;
  stepBodySplitEdits?:true;stepDirectionalExtrusionEdits?:true;stepExtrusionToPlaneEdits?:true;stepExtrusionToInclinedPlaneEdits?:true;stepFaceMergeEdits?:true;
  stepEdgeFinishRemovalEdits?:true;stepEdgeFinishResizeEdits?:true;stepChamferSetbackEdits?:true;
  stepFindFacesNearPoint?:true;stepFindEdgesNearPoint?:true;stepTopologyPointContext?:true;stepFaceDistanceMeasurements?:true;
  stepFaceAlignmentEdits?:true;stepFaceAlignmentClockingEdits?:true;
  stepSurfaceEdits?:true;stepToroidalTangencyEdits?:true;
  profileRevolution?:true;profileSweep?:true;profileSweepBezier?:true;profileLoft?:true;profileLoftRadialFaceted?:true;previewOutputEncoding?:typeof BUILDING_MODEL_PREVIEW_ENCODING;
  sourceComponentDimensions?:true;assemblyModels?:true;assemblyComponentColors?:true;assemblyFeatures?:true;assemblyStepInspection?:true;assemblyComponentLimit?:number}
  |{ready:false;error:{code:string;message:string}};
const record=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==="object"&&!Array.isArray(value));
const finite=(value:unknown):value is number=>typeof value==="number"&&Number.isFinite(value);
function referenceSurfaceContract(value:unknown,index:number):boolean {
  return record(value)&&value.id===`surface-${index+1}`&&Number.isSafeInteger(value.faceCount)&&Number(value.faceCount)>0
    &&finite(value.areaM2)&&value.areaM2>0&&boundsContract(value.boundsMetres);
}
let running=0;
const safeMember=(file:string)=>/^[A-Za-z0-9][A-Za-z0-9._+-]{0,254}$/u.test(file)&&!file.endsWith(".")
  &&! /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(file);
const samePath=(a:string,b:string)=>process.platform==="win32"?a.toLowerCase()===b.toLowerCase():a===b;
const runtimeLibrary=(file:string)=>/\.(?:dll|dylib)$/iu.test(file)||/\.so(?:\.[0-9]+)*$/u.test(file);
/** A manifest pins the executable and every adjacent native dependency as one runtime. */
async function runtimeIdentity(path:string,signal?:AbortSignal):Promise<CompilerIdentity> {
  try{
    return await withNativeIntegrityJob(async jobSignal=>{
    const root=await realpath(dirname(path)),executableName=basename(path),manifestPath=join(root,"cad-modeling-runtime.json");
    if(!safeMember(executableName)||!samePath(dirname(await realpath(path)),root)||!(await stat(path)).isFile())throw Error();
    const manifestInfo=await stat(manifestPath);
    if(!samePath(dirname(await realpath(manifestPath)),root)||!manifestInfo.isFile()||manifestInfo.size>1024*1024)throw Error();
    const bytes=await readNativeIntegrityBytes(manifestPath,1024*1024,jobSignal),manifest:unknown=JSON.parse(bytes.toString("utf8"));
    if(!record(manifest)||manifest.kind!=="cad_occt_runtime"||manifest.version!==1||manifest.backend!=="occt"||manifest.occtVersion!==BUILDING_MODEL_OCCT_VERSION
      ||!Array.isArray(manifest.members)||!manifest.members.length||manifest.members.length>1024)throw Error();
    const names=new Set<string>();let nativeCompilerSha256:string|undefined,totalBytes=0;
    for(const member of manifest.members){
      if(!record(member)||typeof member.file!=="string"||!safeMember(member.file)||typeof member.sha256!=="string"||!/^[a-f0-9]{64}$/u.test(member.sha256))throw Error();
      const name=member.file.toLowerCase();if(names.has(name))throw Error();names.add(name);
    }
    await mapNativeIntegrityFiles(manifest.members as Array<{file:string;sha256:string}>,async(member,_index,memberSignal)=>{
      const candidate=join(root,member.file),actual=await realpath(candidate),info=await stat(actual);
      if(!samePath(dirname(actual),root)||!info.isFile()||info.size>512*1024*1024)throw Error();
      totalBytes+=info.size;if(totalBytes>2*1024*1024*1024)throw Error();
      const digest=await runtimeFileVerifier.hash(actual,info.size,memberSignal);
      if(digest.bytes!==info.size||digest.sha256!==member.sha256)throw Error();
      if(member.file.toLowerCase()===executableName.toLowerCase())nativeCompilerSha256=member.sha256;
    },jobSignal);
    if(!nativeCompilerSha256)throw Error();
    // A forgotten adjacent DLL could otherwise be loaded without being part of the pin.
    for(const file of await readdir(root))if(runtimeLibrary(file)&&!names.has(file.toLowerCase()))throw Error();
    jobSignal.throwIfAborted();
    return {path,nativeCompilerSha256,nativeRuntimeSha256:createHash("sha256").update(bytes).digest("hex")};
    },signal);
  }catch(error){
    signal?.throwIfAborted();
    if(error instanceof NativeIntegrityCapacityError)throw new BuildingModelError("cad_model_busy","Native identity verification is busy. Retry shortly.",429);
    throw new BuildingModelError("cad_model_runtime_invalid","The OCCT runtime manifest or a pinned native dependency is unavailable or inconsistent.",503);
  }
}
async function identity(signal?:AbortSignal):Promise<CompilerIdentity> {
  signal?.throwIfAborted();
  const path=buildingModelExecutable();
  if(!path||!existsSync(path))throw new BuildingModelError("cad_model_unavailable","The OCCT building-model compiler is not installed.",503);
  return runtimeIdentity(path,signal);
}
async function unchanged(compiler:CompilerIdentity,signal?:AbortSignal){
  try {
    const current=await runtimeIdentity(compiler.path,signal);
    signal?.throwIfAborted();
    if(current.nativeRuntimeSha256===compiler.nativeRuntimeSha256&&current.nativeCompilerSha256===compiler.nativeCompilerSha256)return;
  }catch(error){signal?.throwIfAborted();if(error instanceof BuildingModelError&&error.code==="cad_model_busy")throw error;}
  throw new BuildingModelError("cad_model_changed","Native modeling runtime changed during the request.",409);
}
function runtimeEnvironment(path:string):NodeJS.ProcessEnv {
  const env={...process.env};
  if(process.platform!=="win32")return env;
  const pathKeys=Object.keys(env).filter(key=>key.toLowerCase()==="path");
  const existing=pathKeys.map(key=>env[key]).filter(Boolean).join(delimiter);for(const key of pathKeys)delete env[key];
  // Packaged, pinned dependencies must be beside the executable; never mix in an SDK or parser directory.
  env.Path=[dirname(path),existing].filter(Boolean).join(delimiter);return env;
}
type NativeGzip={bytes:Buffer;decodedBytes:number};
type NativeStepFrame={bytes:Buffer;stepSha256:string;stepBytes:number};
async function invokeNative<T>(compiler:CompilerIdentity,args:string[],input:string|Buffer|Buffer[],limit:number,timeoutMs:number,
  read:(payload:Buffer)=>T|Promise<T>,signal?:AbortSignal):Promise<T> {
  signal?.throwIfAborted();
  if(running>=2)throw new BuildingModelError("cad_model_busy","The native modeling worker is busy. Retry shortly.",429);
  running++;
  try {
   const execute=()=>new Promise<Buffer>((accept,reject)=>{
    const child=spawn(compiler.path,args,{stdio:["pipe","pipe","pipe"],windowsHide:true,env:runtimeEnvironment(compiler.path)});
    let bytes=0,error="",failure:Error|undefined;const chunks:Buffer[]=[];
    let terminationTimer:ReturnType<typeof setTimeout>|undefined,closed=false;
    const fail=(reason:Error)=>{
      if(failure||closed)return;
      failure=reason;
      try{child.kill("SIGTERM");}catch{}
      if(!closed){
        terminationTimer=setTimeout(()=>{if(!closed){try{child.kill("SIGKILL");}catch{}}},250);
        terminationTimer.unref();
      }
    };
    const abort=()=>fail(new BuildingModelError("cad_model_cancelled","Model preview was cancelled.",409));
    const timer=setTimeout(()=>fail(new BuildingModelError("cad_model_timeout","Native modeling exceeded its time budget.",504)),timeoutMs);timer.unref();
    signal?.addEventListener("abort",abort,{once:true});
    if(signal?.aborted)abort();
    child.stdout.on("data",(chunk:Buffer)=>{bytes+=chunk.length;if(bytes>limit)fail(new BuildingModelError("cad_model_budget","Model output exceeds the preview budget.",413));else chunks.push(chunk);});
    child.stderr.on("data",(chunk:Buffer)=>{if(error.length<4096)error+=chunk.toString("utf8").slice(0,4096-error.length);});
    child.stdin.on("error",()=>{});
    child.on("error",()=>{failure??=new BuildingModelError("cad_model_unavailable","Native model compiler could not start.",503);});
    child.on("close",(code,exitSignal)=>{closed=true;clearTimeout(timer);if(terminationTimer)clearTimeout(terminationTimer);signal?.removeEventListener("abort",abort);
      if(failure)reject(failure);
      else if(code===0)accept(Buffer.concat(chunks,bytes));
      else if(exitSignal==="SIGKILL")reject(new BuildingModelError("cad_model_busy","Native modeling stopped before completion. Retry shortly.",429));
      else if(["Output budget exceeded","STEP preview exceeds its mesh budget"].includes(error.trim()))
        reject(new BuildingModelError("cad_model_budget","Model output exceeds the preview budget.",413));
      else reject(new BuildingModelError("cad_model_invalid",error.trim()||"Invalid building model parameters.",400));});
    if(Array.isArray(input)){
      for(const frame of input)child.stdin.write(frame);
      child.stdin.end();
    }else child.stdin.end(input);
   });
   const payload=await (args[0]==="--probe"?execute():withCadNativeCompute(execute,signal));
   signal?.throwIfAborted();await unchanged(compiler,signal);signal?.throwIfAborted();
   return await read(payload);
  }catch(error){
   if(error instanceof CadNativeComputeBusyError)throw new BuildingModelError("cad_model_busy",error.message,429);
   throw error;
  }finally{running--;}
}

async function invoke(compiler:CompilerIdentity,args:string[],input:string|Buffer|Buffer[],limit:number,timeoutMs:number,signal?:AbortSignal):Promise<{value:Record<string,unknown>;gzip?:NativeGzip;frame?:NativeStepFrame}> {
  return invokeNative(compiler,args,input,limit,timeoutMs,async payload=>{
   let output:unknown,gzip:NativeGzip|undefined,frame:NativeStepFrame|undefined;
   try{
     if(args[0]?.endsWith("-frame-gzip")){
       const result=await readCadImportedStepFrame(payload,{previewBytes:BUILDING_MODEL_PREVIEW_LIMIT,stepBytes:IMPORTED_STEP_INPUT_LIMIT},signal);
       output=result.preview;
       frame={bytes:payload,stepSha256:result.step.sha256,stepBytes:result.step.sizeBytes};
     }else{
       const compressed=args[0]?.endsWith("-gzip");
       const decoded=compressed?await unzip(payload,{maxOutputLength:BUILDING_MODEL_PREVIEW_LIMIT}):payload;
       output=JSON.parse(decoded.toString("utf8"));
       if(compressed)gzip={bytes:payload,decodedBytes:decoded.length};
     }
   }catch{signal?.throwIfAborted();throw new BuildingModelError("cad_model_protocol","Native modeling returned an invalid response.",502);}
   signal?.throwIfAborted();
   if(!record(output))throw new BuildingModelError("cad_model_protocol","Native modeling returned an invalid response.",502);
   return {value:output,gzip,frame};
  },signal);
}
type ReadyModel=Extract<BuildingModelReadiness,{ready:true}>;
let protocolProbe:{key:string;promise:Promise<ReadyModel>}|undefined;
async function waitForProbe(promise:Promise<ReadyModel>,signal?:AbortSignal){
  signal?.throwIfAborted();if(!signal)return promise;
  let abort!:()=>void;
  const cancelled=new Promise<never>((_,reject)=>{abort=()=>reject(signal.reason);signal.addEventListener("abort",abort,{once:true});});
  try{return await Promise.race([promise,cancelled]);}finally{signal.removeEventListener("abort",abort);}
}
async function requireOcct(compiler:CompilerIdentity,signal?:AbortSignal){
  signal?.throwIfAborted();
  const key=JSON.stringify([compiler.path,compiler.nativeCompilerSha256,compiler.nativeRuntimeSha256]);
  // Protocol compatibility belongs to these exact verified bytes. Each caller
  // still hashes the complete manifest and dependencies before and after the
  // shared probe. Browser authority checks cannot consume native compute slots.
  if(protocolProbe?.key!==key){
    const pending={key,promise:(async():Promise<ReadyModel>=>{
      const {value:output}=await invoke(compiler,["--probe"],"",8192,3000);
      if(output.backend!=="occt"||output.version!==BUILDING_MODEL_OCCT_VERSION||output.protocol!==BUILDING_MODEL_PROTOCOL)
        throw new BuildingModelError("cad_model_backend_mismatch","The installed model compiler does not match the required OCCT protocol.",503);
      return {ready:true as const,backend:"occt" as const,version:BUILDING_MODEL_OCCT_VERSION,protocol:BUILDING_MODEL_PROTOCOL,
        nativeCompilerSha256:compiler.nativeCompilerSha256,nativeRuntimeSha256:compiler.nativeRuntimeSha256,
        sourceKinds:declaredSourceKinds(output.sourceKinds),
        ...(output.assemblyModels===true?{assemblyModels:true as const}:{}),
        ...(output.assemblyModels===true&&output.assemblyComponentColors===true?{assemblyComponentColors:true as const}:{}),
        ...(output.assemblyModels===true&&output.assemblyFeatures===true?{assemblyFeatures:true as const}:{}),
        ...(output.assemblyModels===true&&output.assemblyStepInspection===true&&output.assemblyComponentLimit===CAD_ASSEMBLY_COMPONENT_LIMIT
          ?{assemblyComponentLimit:CAD_ASSEMBLY_COMPONENT_LIMIT}:{}),
        ...(output.assemblyStepInspection===true?{assemblyStepInspection:true as const}:{}),
        ...(output.sourceComponentDimensions===true?{sourceComponentDimensions:true as const}:{}),
        ...(output.importedStepProtocol===IMPORTED_STEP_PROTOCOL?{importedStepProtocol:IMPORTED_STEP_PROTOCOL}:{}),
        ...(output.importedStepOutputEncoding===BUILDING_MODEL_PREVIEW_ENCODING?{importedStepOutputEncoding:BUILDING_MODEL_PREVIEW_ENCODING}:{}),
        ...(output.importedStepFramedOutput===true?{importedStepFramedOutput:true as const}:{}),
        ...(output.verifiedStepSource===true?{verifiedStepSource:true as const}:{}),
        ...(output.stepViewportReuse===true?{stepViewportReuse:true as const}:{}),
        ...(output.stepPlanarEdits===true?{stepPlanarEdits:true as const}:{}),
        ...(output.stepEdgeEdits===true?{stepEdgeEdits:true as const}:{}),
        ...(output.stepShellEdits===true?{stepShellEdits:true as const}:{}),
        ...(output.stepDiameterEdits===true?{stepDiameterEdits:true as const}:{}),
        ...(output.stepDiameterEdits===true&&output.stepCylinderRangeEdits===true?{stepCylinderRangeEdits:true as const}:{}),
        ...(output.stepProfileEdits===true?{stepProfileEdits:true as const}:{}),
        ...(output.stepHoleEdits===true?{stepHoleEdits:true as const}:{}),
        ...(output.stepHoleHealEdits===true?{stepHoleHealEdits:true as const}:{}),
        ...(output.stepHoleHealEdits===true&&output.stepHoleHealCurvedOpenings===true?{stepHoleHealCurvedOpenings:true as const}:{}),
        ...(output.stepDraftEdits===true?{stepDraftEdits:true as const}:{}),
        ...(output.stepFaceOffsetEdits===true?{stepFaceOffsetEdits:true as const}:{}),
        ...(output.stepFaceOffsetFilletEdits===true?{stepFaceOffsetFilletEdits:true as const}:{}),
        ...(output.stepFaceOffsetFacetEdits===true?{stepFaceOffsetFacetEdits:true as const}:{}),
        ...(output.stepMultiFaceOffsetEdits===true?{stepMultiFaceOffsetEdits:true as const}:{}),
        ...(output.stepFaceReplaceEdits===true?{stepFaceReplaceEdits:true as const}:{}),
        ...(output.stepFaceReplaceEdits===true&&output.stepFaceReplaceReferenceEdits===true?{stepFaceReplaceReferenceEdits:true as const}:{}),
        ...(output.stepFaceSplitEdits===true?{stepFaceSplitEdits:true as const}:{}),
        ...(output.stepFaceSplitEdits===true&&output.stepFaceSplitProfileEdits===true?{stepFaceSplitProfileEdits:true as const}:{}),
        ...(output.stepFaceSplitEdits===true&&output.stepFaceSplitCylinderEdits===true?{stepFaceSplitCylinderEdits:true as const}:{}),
        ...(output.stepBodySplitEdits===true?{stepBodySplitEdits:true as const}:{}),
        ...(output.stepDirectionalExtrusionEdits===true?{stepDirectionalExtrusionEdits:true as const}:{}),
        ...(output.stepDirectionalExtrusionEdits===true&&output.stepExtrusionToPlaneEdits===true?{stepExtrusionToPlaneEdits:true as const}:{}),
        ...(output.stepDirectionalExtrusionEdits===true&&output.stepExtrusionToPlaneEdits===true&&output.stepExtrusionToInclinedPlaneEdits===true
          ?{stepExtrusionToInclinedPlaneEdits:true as const}:{}),
        ...(output.stepFaceMergeEdits===true?{stepFaceMergeEdits:true as const}:{}),
        ...(output.stepEdgeFinishRemovalEdits===true?{stepEdgeFinishRemovalEdits:true as const}:{}),
        ...(output.stepEdgeFinishResizeEdits===true?{stepEdgeFinishResizeEdits:true as const}:{}),
        ...(output.stepEdgeFinishResizeEdits===true&&output.stepChamferSetbackEdits===true?{stepChamferSetbackEdits:true as const}:{}),
        ...(output.stepFindFacesNearPoint===true?{stepFindFacesNearPoint:true as const}:{}),
        ...(output.stepFindEdgesNearPoint===true?{stepFindEdgesNearPoint:true as const}:{}),
        ...(output.stepTopologyPointContext===true?{stepTopologyPointContext:true as const}:{}),
        ...(output.stepFaceDistanceMeasurements===true?{stepFaceDistanceMeasurements:true as const}:{}),
        ...(output.stepFaceAlignmentEdits===true?{stepFaceAlignmentEdits:true as const}:{}),
        ...(output.stepFaceAlignmentEdits===true&&output.stepFaceAlignmentClockingEdits===true?{stepFaceAlignmentClockingEdits:true as const}:{}),
        ...(output.stepSurfaceEdits===true?{stepSurfaceEdits:true as const}:{}),
        ...(output.stepSurfaceEdits===true&&output.stepToroidalTangencyEdits===true?{stepToroidalTangencyEdits:true as const}:{}),
        ...(output.profileRevolution===true?{profileRevolution:true as const}:{}),
        ...(output.profileSweep===true?{profileSweep:true as const}:{}),
        ...(output.profileSweep===true&&output.profileSweepBezier===true?{profileSweepBezier:true as const}:{}),
        ...(output.profileLoft===true?{profileLoft:true as const}:{}),
        ...(output.profileLoft===true&&output.profileLoftRadialFaceted===true?{profileLoftRadialFaceted:true as const}:{}),
        ...(output.previewOutputEncoding===BUILDING_MODEL_PREVIEW_ENCODING?{previewOutputEncoding:BUILDING_MODEL_PREVIEW_ENCODING}:{})};
    })()};
    protocolProbe=pending;
    void pending.promise.catch(()=>{if(protocolProbe===pending)protocolProbe=undefined;});
  }
  const ready=await waitForProbe(protocolProbe.promise,signal);signal?.throwIfAborted();await unchanged(compiler,signal);signal?.throwIfAborted();return {...ready};
}
export async function probeBuildingModel(signal?:AbortSignal):Promise<BuildingModelReadiness>{
  try{return await requireOcct(await identity(signal),signal);}catch(error){
    if(signal?.aborted)signal.throwIfAborted();
    return {ready:false,error:{code:error instanceof BuildingModelError?error.code:"cad_model_unavailable",message:error instanceof BuildingModelError&&error.code==="cad_model_backend_mismatch"?error.message:"The OCCT modeling worker is not ready."}};
  }
}
export async function buildingModelAvailable(signal?:AbortSignal):Promise<boolean>{return (await probeBuildingModel(signal)).ready;}
type CompiledBuildingModel={model:Record<string,unknown>};
type NativeAssemblyPreview={gzip:NativeGzip;nativeRuntimeSha256:string;nativeCompilerSha256:string};

async function compile(input:unknown,signal?:AbortSignal):Promise<CompiledBuildingModel>;
async function compile(input:unknown,signal:AbortSignal|undefined,relayAssembly:boolean):Promise<CompiledBuildingModel|NativeAssemblyPreview>;
async function compile(input:unknown,signal?:AbortSignal,relayAssembly=false):Promise<CompiledBuildingModel|NativeAssemblyPreview>{
  const encoded=JSON.stringify(input);
  if(Buffer.byteLength(encoded)>BUILDING_MODEL_INPUT_LIMIT)throw new BuildingModelError("cad_model_budget","Model parameters exceed the input budget.",413);
  const compiler=await identity(signal),ready=await requireOcct(compiler,signal);
  const components=record(input)&&Array.isArray(input.components)?input.components:[];
  if(!ready.profileRevolution&&components.some(component=>record(component)&&component.kind==="profile_revolution"))
    throw new BuildingModelError("cad_model_revolution_unavailable","The installed worker does not support profile revolution.",503);
  if(!ready.profileSweep&&components.some(component=>record(component)&&component.kind==="profile_sweep"))
    throw new BuildingModelError("cad_model_sweep_unavailable","The installed worker does not support profile sweep.",503);
  if(!ready.profileSweepBezier&&components.some(component=>record(component)&&component.kind==="profile_sweep"
    &&record(component.path)&&component.path.beziers!==undefined))
    throw new BuildingModelError("cad_model_sweep_bezier_unavailable","The installed worker does not support cubic Bézier sweep paths.",503);
  if(!ready.profileLoft&&components.some(component=>record(component)&&component.kind==="profile_loft"))
    throw new BuildingModelError("cad_model_loft_unavailable","The installed worker does not support profile loft.",503);
  if(!ready.profileLoftRadialFaceted&&components.some(component=>record(component)&&component.kind==="profile_loft"&&component.transition==="radial-faceted"))
    throw new BuildingModelError("cad_model_radial_loft_unavailable","The installed worker does not support radial faceted lofts.",503);
  if(!ready.assemblyComponentColors&&components.some(component=>record(component)&&component.colorRgb!==undefined))
    throw new BuildingModelError("cad_model_part_color_unavailable","The installed worker does not support assembly part colors.",503);
  const assembly=record(input)&&input.composition==="assembly"?components.length:0;
  if(assembly&&!ready.assemblyModels)throw new BuildingModelError("cad_model_assembly_unavailable","Assembly modeling requires a worker with assembly STEP verification.",503);
  if(assembly&&record(input)&&input.features&&!ready.assemblyFeatures)
    throw new BuildingModelError("cad_model_assembly_features_unavailable","The installed worker does not support assembly features.",503);
  if(assembly>(ready.assemblyComponentLimit??CAD_FUSED_COMPONENT_LIMIT))
    throw new BuildingModelError("cad_model_assembly_capacity","The installed OCCT worker does not support this assembly size.",413);
  const args=ready.previewOutputEncoding===BUILDING_MODEL_PREVIEW_ENCODING?["--build-preview-gzip"]:[];
  if(relayAssembly&&assembly&&ready.assemblyStepInspection&&args.length){
    // This exact compiler emits one bounded gzip member with native STEP verification.
    // The receiving API checks the gzip, mesh, recipe and STEP before exposing any model.
    const gzip=await invokeNative(compiler,args,encoded,BUILDING_MODEL_OUTPUT_LIMIT,10000,bytes=>{
      if(bytes.length>=18&&bytes[0]===0x1f&&bytes[1]===0x8b&&bytes[2]===8){
        const decodedBytes=bytes.readUInt32LE(bytes.length-4);
        if(decodedBytes>0&&decodedBytes<=BUILDING_MODEL_PREVIEW_LIMIT)return {bytes,decodedBytes};
      }
      throw new BuildingModelError("cad_model_protocol","Native modeling returned an invalid compressed assembly.",502);
    },signal);
    return {gzip,nativeRuntimeSha256:compiler.nativeRuntimeSha256,nativeCompilerSha256:compiler.nativeCompilerSha256};
  }
  const {value:output}=await invoke(compiler,args,encoded,BUILDING_MODEL_OUTPUT_LIMIT,10000,signal);
  const backend=output.backend;
  if(output.kind!=="cad_building_model_preview"||output.version!=="2"||output.representation!=="occt_brep"||!record(backend)
    ||backend.name!=="occt"||backend.version!==BUILDING_MODEL_OCCT_VERSION||backend.geometryUnits!=="mm"||output.units!=="m"||output.axis!=="Z_UP"||output.exportUnits!=="mm"
    ||output.engineeringValidated!==false||!cadModelArtifacts(output))
    throw new BuildingModelError("cad_model_protocol","The native result does not satisfy the OCCT model contract.",502);
  const original=output.geometry;
  const {assemblyStepInspection,...model}=output;
  const stepSha256=createHash("sha256").update(output.step).digest("hex");
  if(assembly){
    const partCount=cadModelPartComponents(input as ReturnType<typeof buildingModelParameters>).length;
    if(output.verifiedAssemblyPartCount!==partCount||original.solidCount!==partCount)
      throw new BuildingModelError("cad_model_step_mismatch","The exported STEP did not preserve every assembly part.",502);
  }
  let readback:CadSolidGeometry;
  if(assembly&&assemblyStepInspection!==undefined){
    // The native assembly verifier already reopened these exact bytes and
    // checked each solid. Its aggregate is measured from that same readback.
    if(!record(assemblyStepInspection)||assemblyStepInspection.stepSha256!==stepSha256
        ||!geometryContract(assemblyStepInspection.geometry))
      throw new BuildingModelError("cad_model_step_mismatch","The assembly STEP verification does not match the export.",502);
    readback=assemblyStepInspection.geometry;
  }else{
    const reopened=await inspectBuildingModelStep(output.step,signal);
    if(reopened.nativeRuntimeSha256!==compiler.nativeRuntimeSha256||reopened.nativeCompilerSha256!==compiler.nativeCompilerSha256)
      throw new BuildingModelError("cad_model_runtime_changed","The OCCT runtime changed before STEP read-back completed.",409);
    readback=reopened.geometry as CadSolidGeometry;
  }
  if(!matchesCadModelStep(original,readback))
    throw new BuildingModelError("cad_model_step_mismatch","The exported STEP does not reproduce the generated solid.",502);
  const stepInspection={kind:"cad_model_step_inspection",stepSha256,
    backend:"occt",systemUnits:"mm",geometry:readback,nativeRuntimeSha256:compiler.nativeRuntimeSha256,nativeCompilerSha256:compiler.nativeCompilerSha256};
  return {model:{...model,stepInspection,exportUnitsByFormat:{obj:"m",step:"mm",brep:"mm"},
    nativeCompilerSha256:compiler.nativeCompilerSha256,nativeRuntimeSha256:compiler.nativeRuntimeSha256}};
}
export async function prepareBuildingModel(parameters:Readonly<Record<string,unknown>>,relayAssembly:boolean,signal?:AbortSignal){
  return compile(buildingModelParameters(parameters),signal,relayAssembly);
}
export async function compileBuildingModel(parameters:Readonly<Record<string,unknown>>,signal?:AbortSignal):Promise<Record<string,unknown>>{
  return (await compile(buildingModelParameters(parameters),signal)).model;
}
/** Internal CAD-source adapter entry point; never selected by public preview JSON. */
export async function compileBuildingModelFromSource(selection:NativeModelSourceSelection,signal?:AbortSignal):Promise<Record<string,unknown>>{
  try{
    const sourceSelection=buildingModelSourceSelection(selection);
    const ready=await requireOcct(await identity(signal),signal);
    if(!ready.sourceKinds.includes(sourceSelection.kind))throw new BuildingModelError('cad_model_source_unsupported','The installed modeling worker does not support this source model kind.',422);
    if(!ready.sourceComponentDimensions&&sourceSelection.entities.some(entity=>entity.dimensions))
      throw new BuildingModelError('cad_model_source_unsupported','The installed modeling worker does not support dimensions by source component.',422);
    return (await compile({units:"m",components:[],sourceSelection},signal)).model;
  }
  catch(error){return rethrowCadSourceModelFailure(error);}
}
/** Internal export verification helper; CLI arguments and executable remain server-owned. */
export async function inspectBuildingModelStep(step:string,signal?:AbortSignal):Promise<Record<string,unknown>>{
  if(typeof step!=="string"||Buffer.byteLength(step)>BUILDING_MODEL_OUTPUT_LIMIT||!step.startsWith("ISO-10303-21;"))
    throw new BuildingModelError("cad_model_step_invalid","STEP input is invalid or exceeds its byte budget.");
  const compiler=await identity(signal);await requireOcct(compiler,signal);
  const {value:output}=await invoke(compiler,["--inspect-step"],step,65536,10000,signal);
  if(output.backend!=="occt"||output.systemUnits!=="mm"||!geometryContract(output.geometry))throw new BuildingModelError("cad_model_protocol","Native STEP read-back did not return valid model geometry.",502);
  return {...output,nativeCompilerSha256:compiler.nativeCompilerSha256,nativeRuntimeSha256:compiler.nativeRuntimeSha256};
}

const stepInspectionModes={
  "inspect-faces":"--inspect-step-faces",
  "inspect-edges":"--inspect-step-edges",
  "inspect-chamfer-setbacks":"--inspect-step-chamfer-setbacks",
  "find-faces-near-point":"--find-step-faces-near-point",
  "find-edges-near-point":"--find-step-edges-near-point",
  "measure-face-distance":"--measure-step-face-distance",
} as const;

type ImportedStepReadOptions={includeTopologyContext?:boolean};

/** Wire framing keeps the original STEP bytes and their line endings intact. */
export async function prepareImportedStep(input:Buffer,signal?:AbortSignal,background=false,acceptFrame=false,
  canReuseSourceViewport=false,readOptions:ImportedStepReadOptions={}):Promise<{model:Record<string,unknown>;gzip?:NativeGzip;frame?:Buffer}> {
  const end=input.indexOf(10);
  if(end<1||end>IMPORTED_STEP_PROFILE_HEADER_LIMIT)throw new BuildingModelError("cad_step_invalid_request","Expected a STEP command header.");
  let header:unknown;
  try{header=JSON.parse(input.toString("utf8",0,end));}catch{throw new BuildingModelError("cad_step_invalid_request","Invalid STEP command header.");}
  const parsed=importedStepCommandSchema.safeParse(header);
  if(!parsed.success){
    if(record(header)&&header.operation==="split-body-plane"){
      const invalid=importedStepBodySplitCommandSchema.safeParse(header).error?.issues;
      if(invalid?.length===1&&invalid[0]?.code==="custom"&&invalid[0].path[0]==="normal")
        throw new BuildingModelError("cad_step_body_split_plane","Select a valid cutting plane with a nonzero normal.",422);
    }
    if(record(header)&&header.operation==="extrude-directional"){
      const target="target" in header;
      const invalid=(target?cadStepDirectionalExtrusionTargetEditSchema:cadStepDirectionalExtrusionVectorEditSchema).safeParse(header).error?.issues;
      if(target&&invalid?.length===1&&invalid[0]?.code==="custom"&&invalid[0].path[0]==="target")
        throw new BuildingModelError("cad_step_extrusion_to_plane_target","Choose a different reachable STEP plane and a valid direction.",422);
      if(!target&&invalid?.length===1&&invalid[0]?.code==="custom"&&invalid[0].path[0]==="deltaMetres")
        throw new BuildingModelError("cad_step_directional_extrusion_direction","Use a displacement at least 0.001 mm long and crossing the source plane.",422);
    }
    throw new BuildingModelError("cad_step_invalid_request","Invalid STEP command or metre coordinates.");
  }
  const command=parsed.data;
  const profileEdit=command.operation==="extrude-profile";
  const directionalExtrusion=command.operation==="extrude-directional";
  const extrusionToPlane=directionalExtrusion&&"target" in command;
  const holeEdit=command.operation==="drill-holes";
  const holeHealEdit=command.operation==="heal-hole";
  const draftEdit=command.operation==="draft-faces";
  const faceOffsetEdit=command.operation==="offset-face";
  const surfaceEdit=command.operation==="edit-surface";
  const multiFaceOffsetEdit=command.operation==="offset-faces";
  const faceReplaceEdit=command.operation==="replace-face";
  const faceReplaceReference=faceReplaceEdit&&"reference" in command.targetPlane?command.targetPlane.reference:undefined;
  const faceAlignment=command.operation==="align-body-to-face";
  const alignmentClocking=faceAlignment&&command.clockingDegrees!==undefined;
  const faceSplitEdit=command.operation==="split-face";
  const faceSplitProfile=faceSplitEdit&&"profile" in command;
  const faceSplitCylinder=faceSplitEdit&&"cylinder" in command;
  const bodySplitEdit=command.operation==="split-body-plane";
  const faceMergeEdit=command.operation==="merge-faces";
  const edgeFinishRemoval=command.operation==="remove-edge-finish";
  const edgeFinishResize=command.operation==="resize-edge-finish";
  const chamferInspection=command.operation==="inspect-chamfer-setbacks";
  const pairedChamferResize=edgeFinishResize&&"setbacks" in command;
  if(!(profileEdit||directionalExtrusion&&command.profile)&&end>IMPORTED_STEP_HEADER_LIMIT)
    throw new BuildingModelError("cad_step_invalid_request","Expected a STEP command header.");
  const bytes=input.subarray(end+1);
  if(bytes.length>IMPORTED_STEP_INPUT_LIMIT)throw new BuildingModelError("cad_model_budget","STEP input exceeds the import budget.",413);
  if(bytes.toString("ascii",0,13)!=="ISO-10303-21;")throw new BuildingModelError("cad_step_invalid","Expected a STEP exchange file.",422);
  if(createHash("sha256").update(bytes).digest("hex")!==command.stepSha256)
    throw new BuildingModelError("cad_step_stale","Select the current STEP version.",409);
  const compiler=await identity(signal),ready=await requireOcct(compiler,signal);
  if(ready.importedStepProtocol!==IMPORTED_STEP_PROTOCOL)
    throw new BuildingModelError("cad_step_unavailable","The installed OCCT worker does not support imported STEP repair.",503);
  if(!ready.importedStepOutputEncoding&&input.length>BUILDING_MODEL_OUTPUT_LIMIT)
    throw new BuildingModelError("cad_model_budget","The installed STEP worker supports a smaller input size.",413);
  if(command.operation!=="review"&&command.runtimeSha256!==ready.nativeRuntimeSha256)
    throw new BuildingModelError("cad_step_stale","Reopen the STEP file to refresh its body selection.",409);
  if((command.operation==="inspect-faces"||command.operation==="trim-plane"||command.operation==="extrude-face")&&!ready.stepPlanarEdits)
    throw new BuildingModelError("cad_step_planar_unavailable","This STEP runtime does not support planar editing.",503);
  const review=command.operation==="review";
  const faces=command.operation==="inspect-faces";
  const edges=command.operation==="inspect-edges";
  const faceProximity=command.operation==="find-faces-near-point";
  const edgeProximity=command.operation==="find-edges-near-point";
  const faceDistance=command.operation==="measure-face-distance";
  const edgeEdit=command.operation==="fillet-edges"||command.operation==="chamfer-edges";
  const shellEdit=command.operation==="shell-faces";
  const diameterEdit=command.operation==="resize-cylinder";
  const diameterRange=diameterEdit&&command.axisRange!==undefined;
  if((edges||edgeEdit)&&!ready.stepEdgeEdits)
    throw new BuildingModelError("cad_step_edge_unavailable","This STEP runtime does not support edge editing.",503);
  if(faceProximity&&!ready.stepFindFacesNearPoint)
    throw new BuildingModelError("cad_step_find_faces_unavailable","This STEP runtime does not support exact face proximity queries.",503);
  if(edgeProximity&&!ready.stepFindEdgesNearPoint)
    throw new BuildingModelError("cad_step_find_edges_unavailable","This STEP runtime does not support exact edge proximity queries.",503);
  if(faceDistance&&!ready.stepFaceDistanceMeasurements)
    throw new BuildingModelError("cad_step_face_distance_unavailable","This STEP runtime does not support face distance measurements.",503);
  if(alignmentClocking&&!ready.stepFaceAlignmentClockingEdits)
    throw new BuildingModelError("cad_step_face_alignment_clocking_unavailable","This STEP runtime does not support rotation about the target face normal.",503);
  if(faceAlignment&&!ready.stepFaceAlignmentEdits)
    throw new BuildingModelError("cad_step_face_alignment_unavailable","This STEP runtime does not support aligning a solid to another planar face.",503);
  if((shellEdit||faces&&command.includeCurved)&&!ready.stepShellEdits)
    throw new BuildingModelError("cad_step_shell_unavailable","This STEP runtime does not support shell editing or curved face inspection.",503);
  if((surfaceEdit||faces&&command.controlNetFaceId)&&!ready.stepSurfaceEdits)
    throw new BuildingModelError("cad_step_surface_unavailable","This STEP runtime does not support surface edits or control nets.",503);
  if(surfaceEdit&&command.preserveTangency&&!ready.stepToroidalTangencyEdits)
    throw new BuildingModelError("cad_step_surface_toroidal_tangency_unavailable","This STEP runtime cannot retain torus-to-plane tangency during surface edits.",503);
  if(diameterEdit&&!ready.stepDiameterEdits)
    throw new BuildingModelError("cad_step_diameter_unavailable","This STEP runtime does not support cylinder diameter editing.",503);
  if(diameterRange&&!ready.stepCylinderRangeEdits)
    throw new BuildingModelError("cad_step_diameter_range_unavailable","This STEP runtime does not support resizing an axial cylinder segment.",503);
  if(profileEdit&&!ready.stepProfileEdits)
    throw new BuildingModelError("cad_step_profile_unavailable","This STEP runtime does not support profile extrusion.",503);
  if(extrusionToPlane&&!ready.stepExtrusionToPlaneEdits)
    throw new BuildingModelError("cad_step_extrusion_to_plane_unavailable","This STEP runtime does not support extrusion to a selected plane.",503);
  if(directionalExtrusion&&!ready.stepDirectionalExtrusionEdits)
    throw new BuildingModelError("cad_step_directional_extrusion_unavailable","This STEP runtime does not support directional extrusion.",503);
  if(holeEdit&&!ready.stepHoleEdits)
    throw new BuildingModelError("cad_step_hole_unavailable","This STEP runtime does not support machining hole features.",503);
  if(holeHealEdit&&!ready.stepHoleHealEdits)
    throw new BuildingModelError("cad_step_hole_heal_unavailable","This STEP runtime does not support hole healing.",503);
  if(draftEdit&&!ready.stepDraftEdits)
    throw new BuildingModelError("cad_step_draft_unavailable","This STEP runtime does not support drafting faces.",503);
  if(faceOffsetEdit&&!ready.stepFaceOffsetEdits)
    throw new BuildingModelError("cad_step_face_offset_unavailable","This STEP runtime does not support local face offsets.",503);
  if(faceOffsetEdit&&command.preserveFillets&&!ready.stepFaceOffsetFilletEdits)
    throw new BuildingModelError("cad_step_face_offset_fillet_unavailable","This STEP runtime cannot offset a face while keeping its fillet radii.",503);
  if(faceOffsetEdit&&command.preserveFacetLayout&&!ready.stepFaceOffsetFacetEdits)
    throw new BuildingModelError("cad_step_face_offset_facet_unavailable","This STEP runtime cannot offset a face while retaining its facet layout.",503);
  if(multiFaceOffsetEdit&&!ready.stepMultiFaceOffsetEdits)
    throw new BuildingModelError("cad_step_multi_face_offset_unavailable","This STEP runtime does not support simultaneous planar face offsets.",503);
  if(faceReplaceEdit&&!ready.stepFaceReplaceEdits)
    throw new BuildingModelError("cad_step_face_replace_unavailable","This STEP runtime does not support planar face replacement.",503);
  if(faceReplaceReference&&!ready.stepFaceReplaceReferenceEdits)
    throw new BuildingModelError("cad_step_face_replace_reference_unavailable","This STEP runtime does not support replacement from a reference face.",503);
  if(faceSplitEdit&&!ready.stepFaceSplitEdits)
    throw new BuildingModelError("cad_step_face_split_unavailable","This STEP runtime does not support planar face splitting.",503);
  if(faceSplitProfile&&!ready.stepFaceSplitProfileEdits)
    throw new BuildingModelError("cad_step_face_split_profile_unavailable","This STEP runtime does not support closed-profile face splitting.",503);
  if(faceSplitCylinder&&!ready.stepFaceSplitCylinderEdits)
    throw new BuildingModelError("cad_step_face_split_cylinder_unavailable","This STEP runtime does not support cylindrical face splitting.",503);
  if(bodySplitEdit&&!ready.stepBodySplitEdits)
    throw new BuildingModelError("cad_step_body_split_unavailable","This STEP runtime does not support splitting a solid and retaining both sides.",503);
  if(faceMergeEdit&&!ready.stepFaceMergeEdits)
    throw new BuildingModelError("cad_step_face_merge_unavailable","This STEP runtime does not support selective face merging.",503);
  if(edgeFinishRemoval&&!ready.stepEdgeFinishRemovalEdits)
    throw new BuildingModelError("cad_step_edge_finish_removal_unavailable","This STEP runtime does not support removing selected edge finishes.",503);
  if((chamferInspection||pairedChamferResize)&&!ready.stepChamferSetbackEdits)
    throw new BuildingModelError("cad_step_chamfer_setback_unavailable","This STEP runtime does not support independent chamfer setbacks.",503);
  if(edgeFinishResize&&!ready.stepEdgeFinishResizeEdits)
    throw new BuildingModelError("cad_step_edge_finish_resize_unavailable","This STEP runtime does not support resizing existing edge finishes.",503);
  if(faceReplaceEdit&&faceReplaceReference?.bodyId===command.bodyId&&faceReplaceReference.faceId===command.faceId)
    throw new BuildingModelError("cad_step_face_replace_reference","Select a different planar reference face in this STEP.",422);
  const inspection=faces||edges||chamferInspection||faceProximity||edgeProximity||faceDistance;
  const includeContext=readOptions.includeTopologyContext===true&&ready.stepTopologyPointContext===true&&(faceProximity||edgeProximity);
  const sourceKey=compiler.nativeRuntimeSha256+":"+command.stepSha256;
  const runtimeIdentity={nativeRuntimeSha256:compiler.nativeRuntimeSha256,nativeCompilerSha256:compiler.nativeCompilerSha256,
    stepPlanarEdits:ready.stepPlanarEdits,stepEdgeEdits:ready.stepEdgeEdits,stepShellEdits:ready.stepShellEdits,
    stepDiameterEdits:ready.stepDiameterEdits,stepCylinderRangeEdits:ready.stepCylinderRangeEdits,
    stepProfileEdits:ready.stepProfileEdits,stepHoleEdits:ready.stepHoleEdits,stepHoleHealEdits:ready.stepHoleHealEdits,
    stepHoleHealCurvedOpenings:ready.stepHoleHealCurvedOpenings,
    stepDraftEdits:ready.stepDraftEdits,stepFaceOffsetEdits:ready.stepFaceOffsetEdits,stepFaceOffsetFilletEdits:ready.stepFaceOffsetFilletEdits,
    stepFaceOffsetFacetEdits:ready.stepFaceOffsetFacetEdits,stepMultiFaceOffsetEdits:ready.stepMultiFaceOffsetEdits,
    stepFaceReplaceEdits:ready.stepFaceReplaceEdits,stepFaceReplaceReferenceEdits:ready.stepFaceReplaceReferenceEdits,
    stepFaceSplitEdits:ready.stepFaceSplitEdits,stepFaceSplitProfileEdits:ready.stepFaceSplitProfileEdits,stepFaceSplitCylinderEdits:ready.stepFaceSplitCylinderEdits,
    stepBodySplitEdits:ready.stepBodySplitEdits,
    stepDirectionalExtrusionEdits:ready.stepDirectionalExtrusionEdits,
    stepExtrusionToPlaneEdits:ready.stepExtrusionToPlaneEdits,
    stepExtrusionToInclinedPlaneEdits:ready.stepExtrusionToInclinedPlaneEdits,
    stepFaceMergeEdits:ready.stepFaceMergeEdits,stepEdgeFinishRemovalEdits:ready.stepEdgeFinishRemovalEdits,stepEdgeFinishResizeEdits:ready.stepEdgeFinishResizeEdits,
    stepChamferSetbackEdits:ready.stepChamferSetbackEdits,stepFindFacesNearPoint:ready.stepFindFacesNearPoint,
    stepFindEdgesNearPoint:ready.stepFindEdgesNearPoint,stepFaceDistanceMeasurements:ready.stepFaceDistanceMeasurements,
    stepFaceAlignmentEdits:ready.stepFaceAlignmentEdits,stepFaceAlignmentClockingEdits:ready.stepFaceAlignmentClockingEdits,
    stepSurfaceEdits:ready.stepSurfaceEdits,stepToroidalTangencyEdits:ready.stepToroidalTangencyEdits};
  if(review){
    const cached=await stepReadbacks.read(sourceKey,signal);
    if(cached)return {model:{...cached,...runtimeIdentity}};
  }
  // The input digest and native identity already match this verified source.
  // An edit needs only its geometry receipt. Keep the cached view mesh compressed.
  const sourceFrame=!review&&!inspection&&ready.verifiedStepSource?stepReadbacks.readMetadata(sourceKey,signal):undefined;
  let compiled:Awaited<ReturnType<typeof invoke>>;
  const frameOutput=!review&&!inspection&&acceptFrame&&ready.importedStepFramedOutput;
  const reuseViewport=frameOutput&&canReuseSourceViewport&&ready.stepViewportReuse&&(command.operation==="move"||command.operation==="rotate");
  const mode=inspection?stepInspectionModes[command.operation]
    :(review?"--review-step":sourceFrame?"--revise-step-verified":"--revise-step")
    +(reuseViewport?"-viewport-frame-gzip":frameOutput?"-frame-gzip":sourceFrame||ready.importedStepOutputEncoding?"-gzip":"");
  // Proximity context is negotiated separately so older gateways and workers keep the legacy wire shape.
  const framed=includeContext?[Buffer.from(JSON.stringify({...command,includeContext:true})+"\n"),bytes]
    :sourceFrame?[input.subarray(0,end+1),sourceFrame,bytes]:input;
  const deadline=bytes.length>BUILDING_MODEL_OUTPUT_LIMIT?(background&&!review?90_000:62_000):40_000;
  try{compiled=await invoke(compiler,[mode],review?bytes:framed,BUILDING_MODEL_OUTPUT_LIMIT,deadline,signal);}
  catch(error){
    if(!(error instanceof BuildingModelError)||error.code!=="cad_model_invalid")throw error;
    if(error.message==="STEP exceeds the supported solid count")
      throw new BuildingModelError("cad_step_solid_count","The STEP exceeds the supported solid count.",413);
    if(error.message==="STEP repair cannot preserve the selected assembly branch")
      throw new BuildingModelError("cad_step_assembly_unavailable","The requested edit could not preserve the source assembly structure.",422);
    if(error.message==="STEP exceeds the supported reference surface count")
      throw new BuildingModelError("cad_model_budget","The STEP output exceeds the supported processing budget.",413);
    if(error.message.startsWith("STEP repair export "))
      throw new BuildingModelError("cad_step_readback_failed","The STEP export did not pass geometric readback.",422);
    const missing=["Selected STEP body no longer exists","Selected STEP face no longer exists","Selected STEP edge no longer exists"].includes(error.message);
    if(faceProximity&&["Invalid STEP face proximity query","STEP face proximity could not measure the selected body"].includes(error.message))
      throw new BuildingModelError("cad_step_find_faces_failed","The nearest STEP faces could not be verified for the selected body and point.",422);
    if(edgeProximity&&["Invalid STEP edge proximity query","STEP edge proximity could not measure the selected body","Invalid STEP topology selector"].includes(error.message))
      throw new BuildingModelError("cad_step_find_edges_failed","The nearest STEP edges could not be verified for the selected body and point.",422);
    if(faceDistance&&["Invalid STEP face distance query","STEP face distance requires two different faces",
      "STEP face distance could not measure the selected faces"].includes(error.message))
      throw new BuildingModelError("cad_step_face_distance_failed","The distance between the selected STEP faces could not be verified.",422);
    if(faceAlignment&&!missing){
      if(["STEP face alignment requires a planar source face","STEP face alignment requires a planar target face on a different body"].includes(error.message))
        throw new BuildingModelError("cad_step_face_alignment_target","Select planar faces on two different STEP solids.",422);
      if(error.message==="STEP face alignment is already satisfied")
        throw new BuildingModelError("cad_step_face_alignment_unchanged","The selected solid already satisfies this face alignment.",422);
      if(error.message==="Invalid STEP face alignment parameters")
        throw new BuildingModelError("cad_step_face_alignment_placement","Choose a valid placement, orientation and signed gap in metres.",422);
      throw new BuildingModelError("cad_step_face_alignment_invalid","The alignment could not preserve the selected solid and its assembly.",422);
    }
    if(directionalExtrusion&&!missing){
      if(extrusionToPlane&&error.message==="STEP extrusion target plane is invalid or unreachable")
        throw new BuildingModelError("cad_step_extrusion_to_plane_target","Choose a different reachable STEP plane and a valid direction.",422);
      if(error.message==="STEP directional extrusion requires a usable planar face")
        throw new BuildingModelError("cad_step_directional_extrusion_target","Select a usable planar face on the current solid.",422);
      if(error.message==="STEP directional extrusion requires a vector crossing the source plane")
        throw new BuildingModelError("cad_step_directional_extrusion_direction","Use a displacement crossing the source plane by at least 0.001 mm.",422);
      if(error.message==="STEP directional extrusion requires a usable profile on the source plane")
        throw new BuildingModelError("cad_step_directional_extrusion_profile","Choose a closed profile that fits the selected plane and face.",422);
      throw new BuildingModelError("cad_step_directional_extrusion_invalid","The directional extrusion could not preserve its exact translated end face.",422);
    }
    if(bodySplitEdit&&!missing){
      if(error.message==="STEP body split requires a nonzero cutting plane")
        throw new BuildingModelError("cad_step_body_split_plane","Select a valid cutting plane with a nonzero normal.",422);
      if(error.message==="STEP body split plane must cross the interior of the selected solid")
        throw new BuildingModelError("cad_step_body_split_outside","Place the cutting plane across the interior of the selected solid.",422);
      if(error.message==="STEP body split produced too many independent solids")
        throw new BuildingModelError("cad_step_body_split_limit","This cut produces too many independent solids. Choose a different plane.",422);
      throw new BuildingModelError("cad_step_body_split_invalid","The split could not preserve the selected assembly and both sides of the cut.",422);
    }
    if((edgeFinishResize||chamferInspection)&&!missing){
      if(error.message==="STEP edge finish resize requires selected transition faces")
        throw new BuildingModelError("cad_step_edge_finish_resize_target","Select the existing fillet or chamfer transition faces to resize.",422);
      if(error.message==="STEP edge finish resize requires two compatible support surfaces")
        throw new BuildingModelError("cad_step_edge_finish_resize_support","The selected transition must join two compatible support surfaces.",422);
      if(error.message==="STEP edge finish resize needs a different compatible dimension")
        throw new BuildingModelError("cad_step_edge_finish_resize_size","Use a different size that fits the selected transition and its supports.",422);
      throw new BuildingModelError("cad_step_edge_finish_resize_invalid",
        chamferInspection?"The chamfer setbacks could not be verified.":"The resized edge finish did not pass solid verification.",422);
    }
    if(edgeFinishRemoval&&!missing){
      if(error.message==="STEP edge finish removal requires selected transition faces")
        throw new BuildingModelError("cad_step_edge_finish_removal_target","Select the transition faces of the requested fillet or chamfer.",422);
      if(error.message==="STEP edge finish removal requires two compatible support surfaces")
        throw new BuildingModelError("cad_step_edge_finish_removal_support","The selected transition must join two compatible support surfaces.",422);
      throw new BuildingModelError("cad_step_edge_finish_removal_invalid","The original edge could not be restored on a valid solid.",422);
    }
    if(faceMergeEdit&&!missing){
      if(error.message==="STEP face merge requires distinct faces on the selected solid")
        throw new BuildingModelError("cad_step_face_merge_target","Select distinct faces of the same solid.",422);
      if(error.message==="STEP face merge requires faces on the same analytic surface")
        throw new BuildingModelError("cad_step_face_merge_support","Select faces on the same analytic surface.",422);
      if(error.message==="STEP face merge requires an edge-connected selection")
        throw new BuildingModelError("cad_step_face_merge_adjacency","Select faces connected by shared edges.",422);
      throw new BuildingModelError("cad_step_face_merge_invalid","The faces could not be merged while preserving the original solid.",422);
    }
    if(faceSplitCylinder&&!missing){
      if(error.message==="STEP cylinder split requires a complete straight cylindrical band")
        throw new BuildingModelError("cad_step_face_split_cylinder_target","Select a complete straight cylindrical band.",422);
      if(error.message==="STEP cylinder split stations must lie strictly inside the selected cylindrical band")
        throw new BuildingModelError("cad_step_face_split_cylinder_bounds","Place each axial station strictly inside the selected cylindrical band.",422);
      if(error.message==="STEP cylinder split stations are too close")
        throw new BuildingModelError("cad_step_face_split_cylinder_spacing","Leave at least 0.001 mm between stations and from either band end.",422);
      throw new BuildingModelError("cad_step_face_split_cylinder_invalid","The cylindrical face could not be split while preserving the original solid.",422);
    }
    if(faceSplitEdit&&!missing){
      if(error.message==="STEP face split requires a planar source face"||error.message==="Selected STEP face is not a usable planar face")
        throw new BuildingModelError("cad_step_face_split_target","Select the planar STEP face to split.",422);
      if(faceSplitProfile&&error.message==="STEP face split profile is invalid")
        throw new BuildingModelError("cad_step_face_split_profile_invalid","Use a simple closed polygon or circle.",422);
      if(faceSplitProfile&&error.message==="STEP face split profile must lie on the selected plane")
        throw new BuildingModelError("cad_step_face_split_profile_plane","The closed profile must lie on the selected plane.",422);
      if(faceSplitProfile&&error.message==="STEP face split profile must be strictly inside the selected face")
        throw new BuildingModelError("cad_step_face_split_profile_boundary","Place the closed profile entirely inside the face, away from the outer and hole boundaries.",422);
      if(error.message==="STEP face split line must lie on the selected plane")
        throw new BuildingModelError("cad_step_face_split_line","Both line points must lie on the selected plane.",422);
      if(error.message==="STEP face split line does not divide the selected face")
        throw new BuildingModelError("cad_step_face_split_no_change","Position the line so it divides the selected face.",422);
      throw new BuildingModelError("cad_step_face_split_invalid","The face could not be split while preserving the original solid.",422);
    }
    if(faceReplaceEdit&&!missing){
      if(error.message==="STEP face replacement target coincides with the source plane")
        throw new BuildingModelError("cad_step_face_replace_no_change","Select a plane at another position or angle.",422);
      if(error.message==="STEP face replacement requires a different planar reference face in this STEP")
        throw new BuildingModelError("cad_step_face_replace_reference","Select a different planar reference face in this STEP.",422);
      if(error.message==="STEP face replacement requires a planar face"||error.message==="Selected STEP face is not a usable planar face")
        throw new BuildingModelError("cad_step_face_replace_target","Select the planar face to replace.",422);
      throw new BuildingModelError("cad_step_face_replace_invalid","The target plane could not retain the neighboring supports and solid topology.",422);
    }
    if(error.message==="Selected STEP face is not a usable planar face")
      throw new BuildingModelError("cad_step_face_not_planar","Select a planar STEP face.",422);
    if(error.message==="Selected STEP edge cannot be rounded or chamfered")
      throw new BuildingModelError("cad_step_edge_unsupported","Select an editable edge shared by two faces.",422);
    if(error.message==="STEP edge edit requires the tangent chain")
      throw new BuildingModelError("cad_step_edge_tangent_chain","Select the remaining tangent edges or allow the full tangent chain.",422);
    if(error.message==="STEP tangent contour is too large")
      throw new BuildingModelError("cad_model_budget","The tangent contour exceeds the edge budget.",413);
    if(error.message==="STEP edge size did not produce a valid contour")
      throw new BuildingModelError("cad_step_edge_size","The specified radius or chamfer distance could not be fitted.",422);
    if(error.message==="STEP shell must retain at least one wall face")
      throw new BuildingModelError("cad_step_shell_openings","Retain at least one wall face when opening the shell.",422);
    if(error.message.startsWith("STEP shell "))
      throw new BuildingModelError("cad_step_shell_invalid","The selected openings and thickness did not produce a verified shell.",422);
    if(diameterRange){
      if(error.message==="STEP cylinder range must lie within the selected cylindrical band")
        throw new BuildingModelError("cad_step_diameter_range_bounds","Place both axial positions within the selected cylinder band.",422);
      if(error.message==="STEP cylinder range is too short")
        throw new BuildingModelError("cad_step_diameter_range_length","Use two axial positions at least 0.001 mm apart.",422);
      if(error.message==="STEP cylinder range could not preserve the other axial regions")
        throw new BuildingModelError("cad_step_diameter_range_invalid","The resized segment could not retain the other axial regions.",422);
    }
    if(error.message==="Selected STEP face is not cylindrical"||error.message.startsWith("STEP diameter requires"))
      throw new BuildingModelError("cad_step_diameter_face","Select a complete cylindrical wall with two planar ends.",422);
    if(error.message.startsWith("STEP target diameter"))
      throw new BuildingModelError("cad_step_diameter_size","Select a different diameter above the source tolerance.",422);
    if(error.message.startsWith("STEP diameter "))
      throw new BuildingModelError("cad_step_diameter_invalid","The requested diameter did not preserve a valid local cylindrical wall.",422);
    if(profileEdit&&!missing){
      if(error.message==="STEP profile must overlap the selected face")
        throw new BuildingModelError("cad_step_profile_outside","Place the profile so it overlaps the selected face.",422);
      if(error.message.startsWith("STEP profile origin")||error.message.startsWith("STEP profile reference direction"))
        throw new BuildingModelError("cad_step_profile_frame","Place the origin on the selected plane and orient the reference direction along it.",422);
      throw new BuildingModelError("cad_step_profile_invalid","The selected profile and extent did not produce a valid STEP solid.",422);
    }
    if(holeEdit&&!missing){
      if(error.message==="STEP hole center must lie on the selected plane"||error.message==="STEP hole mouth must fit on the selected face")
        throw new BuildingModelError("cad_step_hole_position","Place each hole center and its mouth on the selected face.",422);
      if(error.message==="STEP hole mouths touch or overlap")
        throw new BuildingModelError("cad_step_hole_overlap","Increase the spacing between hole centers.",422);
      if(error.message.startsWith("STEP hole seat ")||error.message==="STEP hole does not leave the specified bore, seat or blind floor")
        throw new BuildingModelError("cad_step_hole_seat","The selected face needs enough material for the requested bore and bearing seat.",422);
      throw new BuildingModelError("cad_step_hole_invalid","The requested holes did not produce a valid STEP solid.",422);
    }
    if(holeHealEdit&&!missing){
      if(error.message==="STEP hole heal requires an internal cylindrical wall")
        throw new BuildingModelError("cad_step_hole_heal_target","Select the cylindrical inside wall of a hole.",422);
      if(error.message==="STEP hole heal does not recognize a complete coaxial hole")
        throw new BuildingModelError("cad_step_hole_heal_unsupported","The selected hole does not have a supported complete coaxial boundary.",422);
      throw new BuildingModelError("cad_step_hole_heal_invalid","The hole could not be filled while restoring its original supporting faces.",422);
    }
    if(draftEdit&&!missing){
      if(error.message==="STEP draft requires the tangent chain")
        throw new BuildingModelError("cad_step_draft_tangent_chain","Select all tangent faces or allow the tangent chain.",422);
      if(error.message==="STEP draft angle is already set")
        throw new BuildingModelError("cad_step_draft_no_change","The selected faces already have this draft angle.",422);
      if(error.message==="STEP draft would change the neutral face"||error.message==="STEP draft requires a planar neutral face")
        throw new BuildingModelError("cad_step_draft_neutral","Select a planar neutral face that can retain its original footprint.",422);
      if(error.message==="STEP draft side face must be planar or axial to the neutral face")
        throw new BuildingModelError("cad_step_draft_face","Select a planar side wall or an axial cylinder or cone.",422);
      throw new BuildingModelError("cad_step_draft_invalid","The target angle could not preserve the side-wall topology.",422);
    }
    if((faceOffsetEdit||multiFaceOffsetEdit)&&!missing){
      if(error.message==="STEP face offset requires an attached planar face")
        throw new BuildingModelError("cad_step_face_not_planar","Select an attached planar face on the current solid.",422);
      if(error.message==="STEP face offset distance is below the face tolerance")
        throw new BuildingModelError("cad_step_face_offset_size","Use a face offset above the selected face tolerance.",422);
      if(error.message==="STEP face offset would change an unrelated face")
        throw new BuildingModelError("cad_step_face_offset_coupled","The requested movement would also change an unrelated face.",422);
      if(error.message==="STEP face offset could not preserve tangent fillets at the requested distance")
        throw new BuildingModelError("cad_step_face_offset_fillet","The requested movement could not retain the tangent fillets and adjoining walls.",422);
      if(faceOffsetEdit&&command.preserveFacetLayout)
        throw new BuildingModelError("cad_step_face_offset_facet","The requested movement could not retain the end outline and facet layout.",422);
      if(error.message==="STEP face offset changed the face topology"||error.message==="STEP face offset lost a source face")
        throw new BuildingModelError("cad_step_face_offset_topology","The requested offset would remove, merge or split faces.",422);
      if(multiFaceOffsetEdit)
        throw new BuildingModelError("cad_step_multi_face_offset_invalid","The selected faces could not move together while retaining the neighboring surfaces and solid topology.",422);
      throw new BuildingModelError("cad_step_face_offset_invalid","The requested offset cannot retain the neighboring surfaces and solid topology.",422);
    }
    if(surfaceEdit&&!missing){
      if(error.message.includes("local pull point could not snap"))
        throw new BuildingModelError("cad_step_normal_pull_point","Choose an unambiguous point inside the selected spline face.",422);
      if(error.message.includes("local pull point cannot move"))
        throw new BuildingModelError("cad_step_normal_pull_locked","Choose a point away from the protected boundaries or reduce the displacement.",422);
      if(error.message.includes("does not intersect the fixed end plane"))
        throw new BuildingModelError("cad_step_surface_torus_misses_plane","The offset torus cannot meet its fixed end plane.",422);
      if(error.message.includes("independent tangent end caps"))
        throw new BuildingModelError("cad_step_surface_torus_tangency_invalid","Tangency requires a planar end cap that can move independently.",422);
      const reason=error.message.includes("clear of the face boundary")?"This surface has no editable controls clear of its boundaries."
        :error.message.includes("interior poles")?"Only distinct editable interior control points can be moved."
        :"The requested STEP surface edit cannot retain the solid and its neighboring surfaces.";
      throw new BuildingModelError("cad_step_surface_invalid",reason,422);
    }
    throw new BuildingModelError(missing?"cad_step_target_missing":review||inspection?"cad_step_unsupported":"cad_step_edit_failed",
      missing?"Select a body, face or edge from this STEP version.":review||inspection?"The STEP file contains unsupported or unreadable geometry.":"The requested edit could not produce a validated STEP solid.",missing?409:422);
  }
  const {value:output,gzip,frame}=compiled;
  if(faceDistance){
    if(frame||!cadStepFaceDistanceResultMatches(output,command))
      throw new BuildingModelError("cad_model_protocol","Invalid STEP face distance measurement.",502);
    const {first,second,stepSha256,firstPointMetres,secondPointMetres,distanceMetres,planeAngle}=output;
    return {model:{first,second,stepSha256,firstPointMetres,secondPointMetres,distanceMetres,stepFaceDistanceMeasurements:true,
      ...(planeAngle?{planeAngle}:{}),
      nativeRuntimeSha256:compiler.nativeRuntimeSha256,nativeCompilerSha256:compiler.nativeCompilerSha256}};
  }
  if(faceProximity){
    if(frame||!cadStepFindFacesNearPointResultMatches(output,command))
      throw new BuildingModelError("cad_model_protocol","Invalid STEP face proximity measurement.",502);
    const {bodyId,stepSha256,pointMetres,toleranceMetres,matches,truncated}=output;
    const rows=includeContext?matches:matches.map(({faceId,nearestPointMetres,distanceMetres})=>({faceId,nearestPointMetres,distanceMetres}));
    return {model:{bodyId,stepSha256,pointMetres,toleranceMetres,matches:rows,truncated,stepFindFacesNearPoint:true,
      nativeRuntimeSha256:compiler.nativeRuntimeSha256,nativeCompilerSha256:compiler.nativeCompilerSha256}};
  }
  if(edgeProximity){
    if(frame||!cadStepFindEdgesNearPointResultMatches(output,command))
      throw new BuildingModelError("cad_model_protocol","Invalid STEP edge proximity measurement.",502);
    const {bodyId,stepSha256,pointMetres,toleranceMetres,matches,truncated,faceId}=output;
    const rows=includeContext?matches:matches.map(({edgeId,curve,nearestPointMetres,distanceMetres})=>({edgeId,curve,nearestPointMetres,distanceMetres}));
    return {model:{bodyId,stepSha256,pointMetres,toleranceMetres,matches:rows,truncated,...(faceId?{faceId}:{}),stepFindEdgesNearPoint:true,
      nativeRuntimeSha256:compiler.nativeRuntimeSha256,nativeCompilerSha256:compiler.nativeCompilerSha256}};
  }
  if(chamferInspection){
    if(frame||!cadStepChamferSetbackInspectionMatches(output,command))
      throw new BuildingModelError("cad_model_protocol","Invalid STEP chamfer setback measurement.",502);
    return {model:{bodyId:output.bodyId,stepSha256:output.stepSha256,faceId:output.faceId,supports:output.supports,...runtimeIdentity}};
  }
  if(inspection){
    if(!(faces?cadImportedStepFacePage(output,command):cadImportedStepEdgePage(output,command)))
      throw new BuildingModelError("cad_model_protocol","Invalid STEP topology page.",502);
    return {model:{...output,...runtimeIdentity}};
  }
  const {backend,geometry,components,parts,referenceSurfaces=[],step,stepBase64,stepSha256,revision,reuseSourceViewport}=output;
  if(frame&&(review||step!==undefined||stepBase64!==undefined))
    throw new BuildingModelError("cad_model_protocol","Unexpected duplicate STEP data.",502);
  const produced=typeof step==="string"&&stepBase64===undefined?Buffer.from(step,"utf8")
    : step===undefined&&typeof stepBase64==="string"?Buffer.from(stepBase64,"base64"):undefined;
  if((frame?.stepBytes??produced?.length??0)>IMPORTED_STEP_INPUT_LIMIT)
    throw new BuildingModelError("cad_model_budget","The edited STEP exceeds the file size supported for further edits.",413);
  if(output.kind!=="cad_imported_step_preview"||output.protocol!==IMPORTED_STEP_PROTOCOL||output.axis!=="Z_UP"||output.units!=="m"||output.geometryOnly!==true
      ||!record(backend)||backend.name!=="occt"||backend.version!==BUILDING_MODEL_OCCT_VERSION||backend.geometryUnits!=="mm"
      ||!Array.isArray(referenceSurfaces)||referenceSurfaces.length>IMPORTED_STEP_MAX_REFERENCE_SURFACES||!referenceSurfaces.every(referenceSurfaceContract)
      ||!record(geometry)||!(geometryContract(geometry)||(review&&referenceSurfaces.length>0&&geometry.valid===true
        &&geometry.solidCount===0&&geometry.volumeM3===0&&boundsContract(geometry.boundsMetres)))
      ||!Array.isArray(components)||components.length!==geometry.solidCount||components.length>IMPORTED_STEP_MAX_BODIES
      ||!components.every((component,i)=>record(component)&&component.id===`body-${i+1}`
        &&record(component.geometry)&&component.geometry.solidCount===1&&geometryContract(component.geometry)))
    throw new BuildingModelError("cad_model_protocol","The imported STEP response is invalid.",502);
  const reused=reuseSourceViewport===true;
  const validViewport=reused?reuseViewport&&Boolean(frame)&&parts===undefined
    &&(components.length===1||record(revision)&&revision.assemblyPreserved===true)
    :Array.isArray(parts)&&parts.length===components.length+referenceSurfaces.length&&parts.every(meshContract)
      &&components.every((component,i)=>component.id===parts[i].id&&parts[i].referenceSurface!==true)
      &&referenceSurfaces.every((surface,i)=>parts[components.length+i].id===surface.id&&parts[components.length+i].referenceSurface===true);
  if(!validViewport)throw new BuildingModelError("cad_model_protocol","The imported STEP preview is invalid.",502);
  const digest=review?command.stepSha256:frame?.stepSha256
    ??(produced?.toString("ascii",0,13)==="ISO-10303-21;"?createHash("sha256").update(produced).digest("hex"):undefined);
  const sourceGeometries=(bodySplitEdit||directionalExtrusion||faceAlignment)&&sourceFrame?JSON.parse(sourceFrame.toString("utf8")) as unknown:undefined;
  const validRevision=review?step===undefined&&stepBase64===undefined&&revision===undefined:record(revision)&&revision.sourceStepSha256===command.stepSha256
    &&(!referenceSurfaces.length||revision.referenceSurfacesPreserved===true)
    &&revision.bodyId===command.bodyId&&revision.operation===command.operation
    &&(command.operation!=="extrude-face"||revision.sourceFaceId===command.faceId)
    &&(!profileEdit||revision.sourceFaceId===command.faceId&&revision.extent===command.extent)
    &&(!directionalExtrusion||output.stepDirectionalExtrusionEdits===true&&(!extrusionToPlane||output.stepExtrusionToPlaneEdits===true)
      &&cadStepDirectionalExtrusionResultMatches(revision,command,components,sourceGeometries,
        ready.stepExtrusionToInclinedPlaneEdits===true&&output.stepExtrusionToInclinedPlaneEdits===true))
    &&(!faceAlignment||output.stepFaceAlignmentEdits===true&&(!alignmentClocking||output.stepFaceAlignmentClockingEdits===true)
      &&cadStepFaceAlignmentResultMatches(revision,command,components,sourceGeometries))
    &&(!holeEdit||revision.sourceFaceId===command.faceId&&cadStepHoleMeasurementsMatch(revision.holes,command))
    &&(!holeHealEdit||cadStepHoleHealMeasurementMatches(revision.holeHeal,command,revision.before,revision.after,
      ready.stepHoleHealCurvedOpenings===true&&output.stepHoleHealCurvedOpenings===true))
    &&(!draftEdit||cadStepDraftMeasurementsMatch(revision.draft,command))
    &&(!faceOffsetEdit||cadStepFaceOffsetMeasurementMatches(revision.faceOffset,command))
    &&(!surfaceEdit||(!command.preserveTangency||output.stepToroidalTangencyEdits===true)&&cadStepSurfaceEditReceiptMatches(revision.surfaceEdit,command))
    &&(!multiFaceOffsetEdit||cadStepMultiFaceOffsetMeasurementsMatch(revision.faceOffsets,command))
    &&(!faceReplaceEdit||output.stepFaceReplaceEdits===true&&(!faceReplaceReference||output.stepFaceReplaceReferenceEdits===true)
      &&cadStepFaceReplaceMeasurementMatches(revision.faceReplace,command,revision.before,revision.after))
    &&(!faceSplitEdit||output.stepFaceSplitEdits===true&&(faceSplitCylinder
      ?output.stepFaceSplitCylinderEdits===true&&revision.faceSplit===undefined
        &&cadImportedStepCylinderSplitReceipt(revision.cylinderSplit,command,revision.before,revision.after)
      :(!faceSplitProfile||output.stepFaceSplitProfileEdits===true)&&revision.cylinderSplit===undefined
        &&cadStepFaceSplitMeasurementMatches(revision.faceSplit,command,revision.before,revision.after)))
    &&(!bodySplitEdit||output.stepBodySplitEdits===true&&cadStepBodySplitRevisionMatches(revision,command,{geometry,components,referenceSurfaces},
      sourceGeometries===undefined?undefined:{bodyGeometries:sourceGeometries}))
    &&(!faceMergeEdit||output.stepFaceMergeEdits===true&&cadStepFaceMergeMeasurementMatches(revision.faceMerge,command,revision.before,revision.after))
    &&(!edgeFinishRemoval||output.stepEdgeFinishRemovalEdits===true
      &&cadStepEdgeFinishRemovalMeasurementMatches(revision.edgeFinishRemoval,command,revision.before,revision.after))
    &&(!edgeFinishResize||output.stepEdgeFinishResizeEdits===true&&(!pairedChamferResize||output.stepChamferSetbackEdits===true)
      &&cadStepEdgeFinishResizeMeasurementMatches(revision.edgeFinishResize,command,revision.before,revision.after))
    &&(!edgeEdit||cadImportedStepEdgeReceipt(revision,command))
    &&(!shellEdit||cadImportedStepShellReceipt(revision,command))
    &&(!diameterEdit||(!diameterRange||output.stepCylinderRangeEdits===true)&&cadImportedStepDiameterReceipt(revision,command))
    &&geometryContract(revision.before)&&geometryContract(revision.after);
  if(!digest||digest!==stepSha256||!validRevision)throw new BuildingModelError("cad_model_protocol","STEP repair verification failed.",502);
  // OCCT builds this preview from the exact read-back export. Keep its review
  // geometry, not the original edit receipt or STEP payload.
  const {step:_step,stepBase64:_stepBase64,revision:_revision,...preview}=output;
  const geometryFrame=ready.verifiedStepSource?Buffer.from(JSON.stringify(components.map(body=>body.geometry))+"\n"):undefined;
  await stepReadbacks.remember(compiler.nativeRuntimeSha256+":"+digest,reused?undefined:preview,signal,
    geometryFrame&&geometryFrame.length<=128*1024?geometryFrame:undefined);
  return {model:{...output,...runtimeIdentity},gzip,frame:frame?.bytes};
}

export async function processImportedStep(input:Buffer,signal?:AbortSignal,background=false,readOptions?:ImportedStepReadOptions):Promise<Record<string,unknown>> {
  return (await prepareImportedStep(input,signal,background,false,false,readOptions)).model;
}
