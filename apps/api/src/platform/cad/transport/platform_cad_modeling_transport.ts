import {createBoundedHttpResponseReader} from "#shared/http-response";
import {CAD_IMPORTED_STEP_FRAME_MEDIA_TYPE,readCadImportedStepFrame} from "#shared/cad-imported-step-frame";
import {cadStepBodySplitRevisionMatches,cadStepChamferSetbackInspectionMatches,cadStepDirectionalExtrusionResultMatches,
  cadStepEdgeFinishRemovalMeasurementMatches,cadStepEdgeFinishResizeMeasurementMatches,cadStepFaceAlignmentResultMatches,cadStepFaceDistanceResultMatches,
  cadStepFaceMergeMeasurementMatches,cadStepFaceOffsetMeasurementMatches,cadStepFaceReplaceMeasurementMatches,
  cadStepFaceSplitMeasurementMatches,cadStepFindEdgesNearPointResultMatches,cadStepFindFacesNearPointResultMatches,
  cadStepHoleHealMeasurementMatches,cadStepMultiFaceOffsetMeasurementsMatch,cadStepSurfaceEditReceiptMatches,
  type CadStepBodySplitParameters,type CadStepChamferSetbackQuery,type CadStepDirectionalExtrusionParameters,type CadStepEdgeFinishRemovalParameters,
  type CadStepEdgeFinishResizeParameters,type CadStepFaceAlignmentEdit,type CadStepFaceDistanceQuery,type CadStepFaceMergeParameters,type CadStepFaceReplaceParameters,
  type CadStepFaceSplitParameters,type CadStepFindEdgesNearPointQuery,type CadStepFindFacesNearPointQuery,type CadStepHoleHealParameters,
  type CadStepMultiFaceOffsetParameters,type CadStepSurfaceEdit} from "#shared/cad-profile";
import {CAD_AUTHORED_PREVIEW_MEDIA_TYPE,CAD_AUTHORED_PREVIEW_RECEIPT_BYTES,CAD_IMPORTED_STEP_TOPOLOGY_CONTEXT_HEADER,cadImportedStepFacePage,cadImportedStepEdgePage,cadImportedStepEdgeReceipt,cadImportedStepShellReceipt,cadImportedStepDiameterReceipt,
  cadImportedStepCylinderSplitReceipt,
  cadModelArtifacts,cadModelGeometry,cadModelPartComponents,matchesCadModelStep,type CadImportedStepFaceQuery,type CadImportedStepEdgeQuery,type CadImportedStepEdgeSelection,type CadImportedStepShellSelection,type CadImportedStepDiameterSelection}
  from "#shared/cad-model-preview";
import {createHash} from "node:crypto";
import {promisify} from "node:util";
import {gunzip} from "node:zlib";
import {cadConnectorSettings} from "./platform_cad_connection.js";
import {CAD_IMPORTED_STEP_MAX_BYTES,CAD_MODELING_PREVIEW_BYTES,CadModelingGatewayError,type CAD_IMPORTED_STEP_EDIT_OPERATIONS,type CadModelingPreviewRequest} from "../modeling/cad_modeling_contract.js";
import {createCadRuntimeProbe} from "./platform_cad_runtime_probe.js";
import {cadTimingSpan} from "../cad_timing.js";
import {cadDigest} from "../cad_source.js";

const reader=createBoundedHttpResponseReader();
const unzip=promisify(gunzip);
const CAD_MODELING_WIRE_BYTES=8*1024*1024;
const CAD_MODELING_GZIP="application/vnd.cedge.cad-preview+gzip";
const CAD_IMPORTED_STEP_NATIVE_GZIP="application/vnd.cedge.cad-imported-step+gzip";
export const cadModelingPreviewHeaders={"content-type":"application/json",accept:`${CAD_MODELING_GZIP}, application/json`};
const capabilityProbe=createCadRuntimeProbe<{status:number;body:Record<string,unknown>}>();
const object=(value:unknown):Record<string,unknown>|undefined=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
const sha=(value:unknown)=>typeof value==="string"&&/^[a-f0-9]{64}$/u.test(value);
export const CAD_IMPORTED_STEP_PROTOCOL="cad-imported-step.v1";
let activeModels=0;

/** Bounds relay work across parameter and source previews; this is not a second execution queue. */
export async function withCadModelingTransport<T>(work:()=>Promise<T>):Promise<T>{
  if(activeModels>=2)throw new CadModelingGatewayError("cad_model_busy","CAD modeling is busy; retry after current work completes.",429);
  activeModels++;
  try{return await work();}finally{activeModels--;}
}

/** A malformed provider response must never turn server transport credentials into browser data. */
export function assertCadModelingPublicResponse(value:unknown):asserts value is Record<string,unknown>{
  if(!object(value))throw new CadModelingGatewayError("cad_model_response_invalid","CAD modeling returned an invalid response.");
  const {headers}=cadConnectorSettings();
  const credential=headers.authorization?.replace(/^Bearer /u,"");
  const encoded=JSON.stringify(value);
  if(credential&&encoded.includes(credential))throw new CadModelingGatewayError("cad_model_response_invalid","CAD modeling returned an invalid response.");
  const visit=(item:unknown,depth=0):void=>{
    if(depth>32)throw new CadModelingGatewayError("cad_model_response_invalid","CAD modeling response exceeds its nesting budget.");
    if(Array.isArray(item)){for(const child of item)visit(child,depth+1);return;}
    const record=object(item);if(!record)return;
    for(const [key,child]of Object.entries(record)){
      if(/^(sourceToken|authorization|bearerToken|access_token|refresh_token)$/iu.test(key))
        throw new CadModelingGatewayError("cad_model_response_invalid","CAD modeling returned an invalid response.");
      visit(child,depth+1);
    }
  };
  visit(value);
}

export function assertCadModelingPreviewResponse(value:unknown):asserts value is Record<string,unknown>{
  assertCadModelingPublicResponse(value);
  const backend=object(value.backend);
  if(value.ok!==true||value.kind!=="cad_building_model_preview"||value.version!=="2"||value.representation!=="occt_brep"
    ||backend?.name!=="occt"||backend.version!=="8.0.1"||!sha(value.nativeCompilerSha256)||!sha(value.nativeRuntimeSha256)
    ||value.units!=="m"||value.engineeringValidated!==false)
    throw new CadModelingGatewayError("cad_model_response_invalid","CAD modeling returned an unverified native model response.");
}

export function cadModelingProviderFailure(status:number,value:unknown):CadModelingGatewayError{
  const code=object(value)?.error;
  const credential=cadConnectorSettings().headers.authorization?.replace(/^Bearer /u,"");
  const publicCode=typeof code==="string"&&/^[a-z][a-z0-9_]{0,127}$/u.test(code)&&(!credential||!code.includes(credential))?code:"cad_model_service_failed";
  return new CadModelingGatewayError(publicCode,
    publicCode==='cad_model_busy'
      ?"CAD parsing or modeling is busy; retry after current work completes."
      :publicCode==='cad_model_source_unsupported'
      ?"Selected source geometry is unsupported for this model kind. Walls require original model-space LINE axes with equal endpoint elevations; profiles require closed horizontal zero-width straight-edged LWPOLYLINE boundaries; circle extrusions require original horizontal CIRCLE entities."
      :publicCode==="cad_model_budget"
      ?"The model exceeds the preview size limit. Split the model into smaller parts and retry."
      :publicCode==="cad_model_timeout"
      ?"CAD modeling timed out. Retry the request."
      :publicCode==="cad_model_part_color_unavailable"
      ?"The current CAD runtime does not support assembly part colors."
      :publicCode==="cad_model_radial_loft_unavailable"
      ?"The current CAD runtime does not support radial faceted lofts."
      :publicCode==="cad_model_assembly_features_unavailable"
      ?"The current CAD runtime does not support assembly features."
      :"The CAD modeling service could not complete this request.",[400,404,409,410,413,415,422,429,503,504].includes(status)?status:502);
}

type FramedStep=Awaited<ReturnType<typeof readCadImportedStepFrame>>["step"];

function verifiedAuthoredModel(value:unknown,response:Response,previewBytes:number,expected:CadModelingPreviewRequest){
  const encoded=response.headers.get("x-cad-model-receipt")??"";
  if(encoded.length>Math.ceil(CAD_AUTHORED_PREVIEW_RECEIPT_BYTES*4/3)||!/^[A-Za-z0-9_-]+$/u.test(encoded))throw Error("Invalid authored model receipt");
  const bytes=Buffer.from(encoded,"base64url");
  if(bytes.length>CAD_AUTHORED_PREVIEW_RECEIPT_BYTES||bytes.length+previewBytes>CAD_MODELING_PREVIEW_BYTES)throw Error("Invalid authored model receipt size");
  const model=object(value),receipt=object(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)));
  const assemblyInspection=object(model?.assemblyStepInspection);
  const parts=cadModelPartComponents(expected);
  if(!model||object(model.backend)?.geometryUnits!=="mm"||model.axis!=="Z_UP"||model.exportUnits!=="mm"||!cadModelArtifacts(model)
    ||!object(model.parameters)||cadDigest(model.parameters)!==cadDigest(expected)||model.verifiedAssemblyPartCount!==parts.length
    ||model.geometry.solidCount!==parts.length||!assemblyInspection||!cadModelGeometry(assemblyInspection.geometry)
    ||!matchesCadModelStep(model.geometry,assemblyInspection.geometry)||createHash("sha256").update(model.step).digest("hex")!==assemblyInspection.stepSha256
    ||!receipt||!sha(receipt.nativeRuntimeSha256)||!sha(receipt.nativeCompilerSha256)
    ||!Array.isArray(receipt.limitations)||!receipt.limitations.every(item=>typeof item==="string"))throw Error("Invalid authored model verification");
  const {components,componentMeshes}=model;
  if(expected.features&&(!Array.isArray(components)||!Array.isArray(componentMeshes)||components.length!==parts.length
    ||componentMeshes.length!==parts.length||parts.some((part,index)=>
      object(components[index])?.id!==part.id||object(componentMeshes[index])?.id!==part.id+"_0")))
    throw Error("Invalid authored feature part identities");
  const {nativeCompilerSha256,nativeRuntimeSha256,limitations}=receipt;
  const stepInspection={kind:"cad_model_step_inspection",backend:"occt",systemUnits:"mm",
    stepSha256:assemblyInspection.stepSha256,geometry:assemblyInspection.geometry,nativeRuntimeSha256,nativeCompilerSha256};
  const modelDigest=createHash("sha256").update(JSON.stringify(model.parameters)).digest("hex");
  const {assemblyStepInspection:_inspection,...preview}=model;
  return {...preview,ok:true,stepInspection,exportUnitsByFormat:{obj:"m",step:"mm",brep:"mm"},modelDigest,
    limitations,nativeRuntimeSha256,nativeCompilerSha256};
}

async function readCadModelingHttp(response:Response,signal:AbortSignal,native?:"imported-step"|CadModelingPreviewRequest):Promise<{value:unknown;step?:FramedStep}>{
  if(!response.ok)throw cadModelingProviderFailure(response.status,await reader.json(response,64*1024,"CAD modeling error",{signal}));
  try{
    const media=response.headers.get("content-type"),frame=media===CAD_IMPORTED_STEP_FRAME_MEDIA_TYPE,
      nativeStep=frame||media===CAD_IMPORTED_STEP_NATIVE_GZIP,nativeAuthored=media===CAD_AUTHORED_PREVIEW_MEDIA_TYPE;
    const assembly=native==="imported-step"?undefined:native;
    if(nativeStep&&native!=="imported-step"||nativeAuthored&&!assembly)throw Error("Unexpected native CAD preview");
    if(media!==CAD_MODELING_GZIP&&!nativeStep&&!nativeAuthored)
      return {value:await reader.json(response,CAD_MODELING_WIRE_BYTES,"CAD modeling preview",{signal})};
    const nativeRuntimeSha256=response.headers.get("x-cad-native-runtime-sha256"),nativeCompilerSha256=response.headers.get("x-cad-native-compiler-sha256");
    if(nativeStep&&(!sha(nativeRuntimeSha256)||!sha(nativeCompilerSha256)))throw Error("Invalid native STEP preview identity");
    if(frame){
      const packed=await reader.bytes(response,CAD_MODELING_WIRE_BYTES,"Framed STEP preview",{signal});
      const credential=cadConnectorSettings().headers.authorization?.replace(/^Bearer /u,"");
      const framed=await readCadImportedStepFrame(Buffer.from(packed.buffer,packed.byteOffset,packed.byteLength),
        {previewBytes:CAD_MODELING_PREVIEW_BYTES,stepBytes:CAD_IMPORTED_STEP_MAX_BYTES},signal,credential?Buffer.from(credential):undefined);
      return {value:{...framed.preview,ok:true,nativeRuntimeSha256,nativeCompilerSha256},step:framed.step};
    }
    const length=response.headers.get("x-cad-preview-bytes")??"";
    const size=Number(length);
    if(!/^[1-9][0-9]{0,7}$/u.test(length)||size>CAD_MODELING_PREVIEW_BYTES)throw Error("Invalid CAD preview length");
    const packed=await reader.bytes(response,CAD_MODELING_WIRE_BYTES,"Compressed CAD modeling preview",{signal});
    const decoded=await unzip(packed,{maxOutputLength:size});
    signal.throwIfAborted();
    if(decoded.length!==size)throw Error("CAD preview length mismatch");
    const value:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(decoded));
    if(nativeAuthored&&assembly)return {value:verifiedAuthoredModel(value,response,size,assembly)};
    if(!nativeStep)return {value};
    const preview=object(value);
    if(!preview)throw Error("Invalid native STEP preview");
    return {value:{...preview,ok:true,nativeRuntimeSha256,nativeCompilerSha256}};
  }catch{
    try{if(!response.bodyUsed)await response.body?.cancel();}catch{}
    signal.throwIfAborted();
    throw new CadModelingGatewayError("cad_model_response_invalid","CAD modeling returned an invalid preview.",502);
  }
}

export async function readCadModelingPreviewHttp(response:Response,signal:AbortSignal,acceptNativeStep=false):Promise<unknown>{
  return (await readCadModelingHttp(response,signal,acceptNativeStep?"imported-step":undefined)).value;
}

/** Fixed provider paths and server configuration only; callers cannot select a URL, token or executable. */
export async function requestCadModelingCapabilities(signal?:AbortSignal):Promise<{status:number;body:Record<string,unknown>}>{
  return cadTimingSpan("transport.runtime.logical",async()=>{
  try{
    const {endpoint,headers}=cadConnectorSettings();
    return await capabilityProbe(JSON.stringify([endpoint,headers]),async requestSignal=>cadTimingSpan("transport.runtime.http",async()=>{
    const response=await fetch(new URL("cad/modeling",endpoint),{headers,redirect:"error",signal:requestSignal});
    const body=await reader.json(response,256*1024,"CAD modeling capabilities",{signal:requestSignal});
    assertCadModelingPublicResponse(body);
    if(![200,503].includes(response.status)||body.version!=="cad-building-model.v2"||typeof body.ready!=="boolean"||body.ok!==body.ready||body.ready!==(response.status===200)
      ||body.ready&&(response.status!==200||object(body.backend)?.name!=="occt"||object(body.backend)?.version!=="8.0.1"
        ||!sha(body.nativeCompilerSha256)||!sha(body.nativeRuntimeSha256)))throw cadModelingProviderFailure(response.status,body);
    return {status:response.status,body};
    }),signal);
  }catch(error){if(error instanceof CadModelingGatewayError)throw error;
    signal?.throwIfAborted();throw new CadModelingGatewayError("cad_model_service_unavailable","The CAD modeling service is unavailable.",503);}
  });
}

export async function requestCadModelingPreview(parameters:CadModelingPreviewRequest,signal?:AbortSignal,
  authorize?:()=>Promise<void>):Promise<Record<string,unknown>>{
  return withCadModelingTransport(async()=>{
    await authorize?.();signal?.throwIfAborted();
    const timeout=AbortSignal.timeout(30_000);
    try{
      const {endpoint,headers}=cadConnectorSettings();
      const requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
      const body=await cadTimingSpan("transport.build.http",async()=>{
        const assembly=parameters.composition==="assembly";
        const accept=assembly?`${CAD_AUTHORED_PREVIEW_MEDIA_TYPE}, ${cadModelingPreviewHeaders.accept}`:cadModelingPreviewHeaders.accept;
        const response=await fetch(new URL("cad/modeling/preview",endpoint),{method:"POST",headers:{...headers,...cadModelingPreviewHeaders,accept},
          body:JSON.stringify(parameters),redirect:"error",signal:requestSignal});
        return (await readCadModelingHttp(response,requestSignal,assembly?parameters:undefined)).value;
      });
      assertCadModelingPreviewResponse(body);await authorize?.();signal?.throwIfAborted();return body;
    }catch(error){if(error instanceof CadModelingGatewayError||typeof(error as {status?:unknown})?.status==="number")throw error;
      signal?.throwIfAborted();
      if(timeout.aborted)throw new CadModelingGatewayError("cad_model_timeout","CAD modeling timed out. Retry the request.",504);
      throw new CadModelingGatewayError("cad_model_service_unavailable","The CAD modeling service is unavailable.",503);}
  });
}

/** The authenticated connector hashes raw project bytes before running the independent OCCT worker. */
type StepEdgeOperation = "fillet-edges"|"chamfer-edges";
type StepFaceOffsetParameters = Parameters<typeof cadStepFaceOffsetMeasurementMatches>[1];
export type ImportedStepTopologyCommand = (CadImportedStepFaceQuery & {operation:"inspect-faces"})
  | (CadImportedStepEdgeQuery & {operation:"inspect-edges"})
  | (CadStepChamferSetbackQuery & {operation:"inspect-chamfer-setbacks"})
  | (CadStepFindFacesNearPointQuery & {operation:"find-faces-near-point"})
  | (CadStepFindEdgesNearPointQuery & {operation:"find-edges-near-point"})
  | (CadStepFaceDistanceQuery & {operation:"measure-face-distance"});
type ImportedStepCommand = {stepSha256:string;operation:"review"|Exclude<typeof CAD_IMPORTED_STEP_EDIT_OPERATIONS[number],
  StepEdgeOperation|"shell-faces"|"resize-cylinder"|"offset-face"|"offset-faces"|"heal-hole"|"replace-face"|"split-face"|"split-body-plane"|"extrude-directional"|"merge-faces"|"remove-edge-finish"|"resize-edge-finish"|"align-body-to-face"|"edit-surface">}
  | (CadImportedStepEdgeSelection & {stepSha256:string;operation:StepEdgeOperation})
  | (CadImportedStepShellSelection & {stepSha256:string;operation:"shell-faces"})
  | (CadImportedStepDiameterSelection & {stepSha256:string;runtimeSha256:string;operation:"resize-cylinder"})
  | (StepFaceOffsetParameters & {stepSha256:string;runtimeSha256:string;bodyId:string;operation:"offset-face"})
  | (CadStepSurfaceEdit & {stepSha256:string;runtimeSha256:string;bodyId:string;operation:"edit-surface"})
  | (CadStepMultiFaceOffsetParameters & {stepSha256:string;runtimeSha256:string;bodyId:string;operation:"offset-faces"})
  | (CadStepHoleHealParameters & {stepSha256:string;runtimeSha256:string;bodyId:string;operation:"heal-hole"})
  | (CadStepFaceReplaceParameters & {stepSha256:string;runtimeSha256:string;bodyId:string;operation:"replace-face"})
  | (CadStepFaceSplitParameters & {stepSha256:string;runtimeSha256:string;bodyId:string;operation:"split-face"})
  | (CadStepBodySplitParameters & {stepSha256:string;runtimeSha256:string;bodyId:string;operation:"split-body-plane"})
  | (CadStepDirectionalExtrusionParameters & {stepSha256:string;runtimeSha256:string;bodyId:string;operation:"extrude-directional"})
  | (CadStepFaceAlignmentEdit & {operation:"align-body-to-face"})
  | (CadStepFaceMergeParameters & {stepSha256:string;runtimeSha256:string;bodyId:string;operation:"merge-faces"})
  | (CadStepEdgeFinishRemovalParameters & {stepSha256:string;runtimeSha256:string;bodyId:string;operation:"remove-edge-finish"})
  | (CadStepEdgeFinishResizeParameters & {stepSha256:string;runtimeSha256:string;bodyId:string;operation:"resize-edge-finish"}) | ImportedStepTopologyCommand;
type ImportedStepResponse = {native:Record<string,unknown>;produced?:{bytes:Buffer;sizeBytes:number;compressed:boolean}};

export async function requestCadImportedStep(bytes:Buffer,command:ImportedStepCommand,
  signal?:AbortSignal,background=false,canReuseSourceViewport=false):Promise<ImportedStepResponse> {
  return withCadModelingTransport(async()=>{
    if(bytes.length>CAD_IMPORTED_STEP_MAX_BYTES)
      throw new CadModelingGatewayError("cad_model_budget","The STEP file exceeds the import byte limit.",413);
    if(createHash("sha256").update(bytes).digest("hex")!==command.stepSha256)
      throw new CadModelingGatewayError("cad_step_stale","The selected STEP version changed.",409);
    // Leave time to transmit and decode the result after the native STEP budget.
    const large=bytes.length>CAD_MODELING_WIRE_BYTES;
    const timeout=AbortSignal.timeout(large?(background?112_000:74_000):48_000);
    try{
      const {endpoint,headers}=cadConnectorSettings();
      const requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
      const header=Buffer.from(`${JSON.stringify(command)}\n`);
      const body=new ReadableStream<Uint8Array>({start(stream){stream.enqueue(header);stream.enqueue(bytes);stream.close();}});
      const faces=command.operation==="inspect-faces",edges=command.operation==="inspect-edges";
      const chamferInspection=command.operation==="inspect-chamfer-setbacks";
      const faceProximity=command.operation==="find-faces-near-point";
      const edgeProximity=command.operation==="find-edges-near-point";
      const faceDistance=command.operation==="measure-face-distance";
      const edited=command.operation!=="review"&&!faces&&!edges&&!chamferInspection&&!faceProximity&&!edgeProximity&&!faceDistance;
      const reuseViewport=canReuseSourceViewport&&(command.operation==="move"||command.operation==="rotate");
      const accept=[...(edited?[CAD_IMPORTED_STEP_FRAME_MEDIA_TYPE]:[]),CAD_IMPORTED_STEP_NATIVE_GZIP,cadModelingPreviewHeaders.accept].join(", ");
      const request={method:"POST",redirect:"error" as const,signal:requestSignal,duplex:"half" as const,
        headers:{...headers,...cadModelingPreviewHeaders,"content-type":"application/octet-stream",accept,
          "content-length":String(header.length+bytes.length),...(background&&large?{"x-cad-background-edit":"1"}:{}),
          ...(faceProximity||edgeProximity?{[CAD_IMPORTED_STEP_TOPOLOGY_CONTEXT_HEADER]:"1"}:{}),
          ...(reuseViewport?{"x-cad-reuse-step-viewport":"1"}:{})},body};
      const response=await fetch(new URL("cad/modeling/imported-step",endpoint),request);
      const {value,step:framed}=await readCadModelingHttp(response,requestSignal,"imported-step");
      assertCadModelingPublicResponse(value);
      if(faceDistance){
        const {nativeRuntimeSha256,nativeCompilerSha256}=value;
        if(framed||value.ok!==true||nativeRuntimeSha256!==command.runtimeSha256||!sha(nativeCompilerSha256)
          ||value.stepFaceDistanceMeasurements!==true||value.step!==undefined||value.stepBase64!==undefined||value.revision!==undefined
          ||!cadStepFaceDistanceResultMatches(value,command))
          throw new CadModelingGatewayError("cad_model_response_invalid","STEP face distance measurement failed verification.",502);
        const {first,second,stepSha256,firstPointMetres,secondPointMetres,distanceMetres,planeAngle}=value;
        return {native:{ok:true,first,second,stepSha256,firstPointMetres,secondPointMetres,distanceMetres,stepFaceDistanceMeasurements:true,
          ...(planeAngle?{planeAngle}:{}),nativeRuntimeSha256,nativeCompilerSha256}};
      }
      if(faceProximity||edgeProximity){
        const measurementMatches=faceProximity
          ?value.stepFindFacesNearPoint===true&&cadStepFindFacesNearPointResultMatches(value,command)
          :value.stepFindEdgesNearPoint===true&&cadStepFindEdgesNearPointResultMatches(value,command);
        if(framed||value.ok!==true||value.nativeRuntimeSha256!==command.runtimeSha256||!sha(value.nativeCompilerSha256)
          ||value.step!==undefined||value.stepBase64!==undefined||value.revision!==undefined||!measurementMatches)
          throw new CadModelingGatewayError("cad_model_response_invalid",
            faceProximity?"STEP face proximity measurement failed verification.":"STEP edge proximity measurement failed verification.",502);
        return {native:value};
      }
      if(faces||edges||chamferInspection){
        if(framed||value.ok!==true||value.nativeRuntimeSha256!==command.runtimeSha256||!sha(value.nativeCompilerSha256)
          ||!(faces?cadImportedStepFacePage(value,command):edges?cadImportedStepEdgePage(value,command)
            :value.stepChamferSetbackEdits===true&&value.stepEdgeFinishResizeEdits===true
              &&value.step===undefined&&value.stepBase64===undefined&&value.revision===undefined
              &&cadStepChamferSetbackInspectionMatches(value,command)))
          throw new CadModelingGatewayError("cad_model_response_invalid","The STEP topology page failed verification.",502);
        return {native:value};
      }
      const backend=object(value.backend),revision=object(value.revision);
      const {step,stepBase64,...native}=value;
      const legacy=typeof step==="string"&&stepBase64===undefined?Buffer.from(step,"utf8")
        : step===undefined&&typeof stepBase64==="string"?Buffer.from(stepBase64,"base64"):undefined;
      const verifiedDigest=framed?step===undefined&&stepBase64===undefined&&framed.sha256
        : legacy&&legacy.length<=CAD_IMPORTED_STEP_MAX_BYTES&&legacy.toString("ascii",0,13)==="ISO-10303-21;"
          ?createHash("sha256").update(legacy).digest("hex"):undefined;
      if(value.ok!==true||value.kind!=="cad_imported_step_preview"||value.protocol!==CAD_IMPORTED_STEP_PROTOCOL||value.geometryOnly!==true
          ||backend?.name!=="occt"||backend.version!=="8.0.1"||backend.geometryUnits!=="mm"||value.units!=="m"||value.axis!=="Z_UP"
          ||!sha(value.nativeRuntimeSha256)||!sha(value.nativeCompilerSha256)||!sha(value.stepSha256)
          ||((command.operation==="fillet-edges"||command.operation==="chamfer-edges")&&!cadImportedStepEdgeReceipt(revision,command))
          ||(command.operation==="shell-faces"&&!cadImportedStepShellReceipt(revision,command))
          ||(command.operation==="resize-cylinder"&&(!cadImportedStepDiameterReceipt(revision,command)
            ||command.axisRange!==undefined&&(value.stepCylinderRangeEdits!==true||value.nativeRuntimeSha256!==command.runtimeSha256)))
          ||(command.operation==="offset-face"&&(value.stepFaceOffsetEdits!==true||value.nativeRuntimeSha256!==command.runtimeSha256
            ||revision?.bodyId!==command.bodyId||!cadStepFaceOffsetMeasurementMatches(revision.faceOffset,command)
            ||command.preserveFillets===true&&value.stepFaceOffsetFilletEdits!==true
            ||command.preserveFacetLayout===true&&value.stepFaceOffsetFacetEdits!==true))
          ||(command.operation==="offset-faces"&&(value.stepMultiFaceOffsetEdits!==true||value.nativeRuntimeSha256!==command.runtimeSha256
            ||revision?.bodyId!==command.bodyId||!cadStepMultiFaceOffsetMeasurementsMatch(revision.faceOffsets,command)))
          ||(command.operation==="edit-surface"&&(value.stepSurfaceEdits!==true||command.preserveTangency&&value.stepToroidalTangencyEdits!==true
            ||value.nativeRuntimeSha256!==command.runtimeSha256
            ||revision?.bodyId!==command.bodyId||revision.operation!==command.operation||revision.sourceStepSha256!==command.stepSha256
            ||!cadStepSurfaceEditReceiptMatches(revision.surfaceEdit,command)))
          ||(command.operation==="heal-hole"&&(value.stepHoleHealEdits!==true||value.nativeRuntimeSha256!==command.runtimeSha256
            ||revision?.bodyId!==command.bodyId||!cadStepHoleHealMeasurementMatches(revision.holeHeal,command,revision.before,revision.after,
              value.stepHoleHealCurvedOpenings===true)))
          ||(command.operation==="replace-face"&&(value.stepFaceReplaceEdits!==true||value.nativeRuntimeSha256!==command.runtimeSha256
            ||("reference" in command.targetPlane&&value.stepFaceReplaceReferenceEdits!==true)
            ||revision?.bodyId!==command.bodyId||!cadStepFaceReplaceMeasurementMatches(revision.faceReplace,command,revision.before,revision.after)))
          ||(command.operation==="split-face"&&(value.stepFaceSplitEdits!==true||value.nativeRuntimeSha256!==command.runtimeSha256
            ||revision?.bodyId!==command.bodyId||("cylinder" in command
              ?value.stepFaceSplitCylinderEdits!==true||revision.faceSplit!==undefined
                ||!cadImportedStepCylinderSplitReceipt(revision.cylinderSplit,command,revision.before,revision.after)
              :("profile" in command&&value.stepFaceSplitProfileEdits!==true)||revision.cylinderSplit!==undefined
                ||!cadStepFaceSplitMeasurementMatches(revision.faceSplit,command,revision.before,revision.after))))
          ||(command.operation==="split-body-plane"&&(value.stepBodySplitEdits!==true||value.nativeRuntimeSha256!==command.runtimeSha256
            ||!cadStepBodySplitRevisionMatches(revision,command,{geometry:value.geometry,components:value.components,referenceSurfaces:value.referenceSurfaces})))
          ||(command.operation==="extrude-directional"&&(value.stepDirectionalExtrusionEdits!==true||value.nativeRuntimeSha256!==command.runtimeSha256
            ||("target" in command&&value.stepExtrusionToPlaneEdits!==true)
            ||!cadStepDirectionalExtrusionResultMatches(revision,command,value.components,undefined,
              value.stepExtrusionToPlaneEdits===true&&value.stepExtrusionToInclinedPlaneEdits===true)))
          ||(command.operation==="align-body-to-face"&&(value.stepFaceAlignmentEdits!==true||value.nativeRuntimeSha256!==command.runtimeSha256
            ||command.clockingDegrees!==undefined&&value.stepFaceAlignmentClockingEdits!==true
            ||value.referenceSurfaces!==undefined&&(!Array.isArray(value.referenceSurfaces)
              ||value.referenceSurfaces.length>0&&revision?.referenceSurfacesPreserved!==true)
            ||!cadStepFaceAlignmentResultMatches(revision,command,value.components)))
          ||(command.operation==="merge-faces"&&(value.stepFaceMergeEdits!==true||value.nativeRuntimeSha256!==command.runtimeSha256
            ||revision?.bodyId!==command.bodyId||!cadStepFaceMergeMeasurementMatches(revision.faceMerge,command,revision.before,revision.after)))
          ||(command.operation==="remove-edge-finish"&&(value.stepEdgeFinishRemovalEdits!==true||value.nativeRuntimeSha256!==command.runtimeSha256
            ||revision?.bodyId!==command.bodyId||!cadStepEdgeFinishRemovalMeasurementMatches(revision.edgeFinishRemoval,command,revision.before,revision.after)))
          ||(command.operation==="resize-edge-finish"&&(value.stepEdgeFinishResizeEdits!==true||value.nativeRuntimeSha256!==command.runtimeSha256
            ||("setbacks" in command&&value.stepChamferSetbackEdits!==true)
            ||revision?.bodyId!==command.bodyId||!cadStepEdgeFinishResizeMeasurementMatches(revision.edgeFinishResize,command,revision.before,revision.after)))
          ||(value.reuseSourceViewport===true&&(!reuseViewport||!framed||value.parts!==undefined))
          ||(edited?(verifiedDigest!==value.stepSha256||revision?.sourceStepSha256!==command.stepSha256
            ||revision?.operation!==command.operation):framed||step!==undefined||stepBase64!==undefined||revision!==undefined||command.stepSha256!==value.stepSha256))
        throw new CadModelingGatewayError("cad_model_response_invalid","Imported STEP preview failed verification.",502);
      const produced=framed?{bytes:framed.bytes,sizeBytes:framed.sizeBytes,compressed:true}
        :legacy?{bytes:legacy,sizeBytes:legacy.length,compressed:false}:undefined;
      return {native,produced};
    }catch(error){
      signal?.throwIfAborted();
      if(error instanceof CadModelingGatewayError)throw error;
      if(timeout.aborted)throw new CadModelingGatewayError("cad_model_timeout","The STEP connector timed out.",504);
      throw new CadModelingGatewayError("cad_model_service_unavailable","The CAD modeling service is unavailable.",503);
    }
  });
}
