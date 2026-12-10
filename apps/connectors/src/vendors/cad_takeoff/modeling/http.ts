import type {IncomingMessage,ServerResponse} from "node:http";
import {createHash} from "node:crypto";
import {promisify} from "node:util";
import {gzip} from "node:zlib";
import {CAD_IMPORTED_STEP_FRAME_MEDIA_TYPE} from "#shared/cad-imported-step-frame";
import {CAD_AUTHORED_PREVIEW_MEDIA_TYPE,CAD_AUTHORED_PREVIEW_RECEIPT_BYTES,CAD_IMPORTED_STEP_TOPOLOGY_CONTEXT_HEADER} from "#shared/cad-model-preview";
import {prepareBuildingModel,probeBuildingModel,prepareImportedStep} from "./compiler.js";
import {BuildingModelError,buildingModelCapabilities,buildingModelComponentKinds,BUILDING_MODEL_INPUT_LIMIT,BUILDING_MODEL_OUTPUT_LIMIT,
  BUILDING_MODEL_PREVIEW_LIMIT,BUILDING_MODEL_PREVIEW_MEDIA_TYPE,IMPORTED_STEP_NATIVE_PREVIEW_MEDIA_TYPE,IMPORTED_STEP_REQUEST_LIMIT} from "./contract.js";
const zip=promisify(gzip);
const responseBudget=()=>new BuildingModelError("cad_model_budget","Model output exceeds the preview budget.",413);

/** Large previews opt in to an opaque gzip body so the relay can bound both representations. */
export async function writeBuildingModelPreview(request:IncomingMessage,response:ServerResponse,value:unknown,signal:AbortSignal) {
  signal.throwIfAborted();
  const raw=Buffer.from(JSON.stringify(value),"utf8");
  const acceptsGzip=request.headers.accept?.split(",").some(mediaType=>mediaType.trim()===BUILDING_MODEL_PREVIEW_MEDIA_TYPE);
  if(raw.length>(acceptsGzip?BUILDING_MODEL_PREVIEW_LIMIT:BUILDING_MODEL_OUTPUT_LIMIT))throw responseBudget();
  if(acceptsGzip&&raw.length>=256*1024){
    let packed:Buffer;
    try{packed=await zip(raw,{level:1,maxOutputLength:BUILDING_MODEL_OUTPUT_LIMIT});}
    catch(error){if((error as NodeJS.ErrnoException).code==="ERR_BUFFER_TOO_LARGE")throw responseBudget();throw error;}
    signal.throwIfAborted();
    response.writeHead(200,{"Content-Type":BUILDING_MODEL_PREVIEW_MEDIA_TYPE,"Content-Length":packed.length,
      "X-CAD-Preview-Bytes":raw.length,"Cache-Control":"no-store","Vary":"Accept"});
    response.end(packed);return;
  }
  response.writeHead(200,{"Content-Type":"application/json; charset=utf-8","Content-Length":raw.length,"Cache-Control":"no-store","Vary":"Accept"});
  response.end(raw);
}

/** Mounted behind the CAD connector's existing bearer authentication. No CEDGE API imports. */
export function createBuildingModelHandler(options:{enabled:boolean;bearerToken?:string}) {
  if(options.enabled&&!options.bearerToken?.trim())throw new Error("CAD modeling requires the CAD connector bearer token.");
  let active=0;
  return async(request:IncomingMessage,response:ServerResponse):Promise<boolean>=>{
    const path=new URL(request.url??"/","http://cad.invalid").pathname;
    const imported=path==="/cad/modeling/imported-step";
    if(!options.enabled||!imported&&!['/cad/modeling','/cad/modeling/preview'].includes(path))return false;
    // Defence in depth if the handler is ever mounted outside the normal CAD server.
    if(request.headers.authorization!==`Bearer ${options.bearerToken}`){request.resume();json(response,401,{error:"connector_service_unauthorized"});return true;}
    if(path==="/cad/modeling"&&request.method==="GET"){
      const state=await probeBuildingModel();json(response,state.ready?200:503,{...buildingModelCapabilities,ok:state.ready,ready:state.ready,
        components:buildingModelComponentKinds(state.ready?state:undefined),
        ...(state.ready&&state.profileRevolution?{profileRevolution:true}:{}),
        ...(state.ready&&state.profileSweep?{profileSweep:true}:{}),
        ...(state.ready&&state.profileSweepBezier?{profileSweepBezier:true}:{}),
        ...(state.ready&&state.stepSurfaceEdits?{stepSurfaceEdits:true}:{}),
        ...(state.ready&&state.stepToroidalTangencyEdits?{stepToroidalTangencyEdits:true}:{}),
        ...(state.ready&&state.profileLoft?{profileLoft:true}:{}),
        ...(state.ready&&state.profileLoftRadialFaceted?{profileLoftRadialFaceted:true}:{}),
        ...(state.ready&&state.assemblyComponentColors?{assemblyComponentColors:true}:{}),
        ...(state.ready&&state.assemblyFeatures?{assemblyFeatures:true}:{}),
        ...(state.ready&&state.assemblyComponentLimit?{assemblyComponentLimit:state.assemblyComponentLimit}:{}),
        ...(state.ready?{backend:{name:state.backend,version:state.version},nativeCompilerSha256:state.nativeCompilerSha256,nativeRuntimeSha256:state.nativeRuntimeSha256,
          sourceKinds:state.sourceKinds,importedStepProtocol:state.importedStepProtocol,stepPlanarEdits:state.stepPlanarEdits,stepEdgeEdits:state.stepEdgeEdits,
          stepShellEdits:state.stepShellEdits,stepDiameterEdits:state.stepDiameterEdits,stepCylinderRangeEdits:state.stepCylinderRangeEdits,
          stepProfileEdits:state.stepProfileEdits,stepHoleEdits:state.stepHoleEdits,
          stepHoleHealEdits:state.stepHoleHealEdits,stepHoleHealCurvedOpenings:state.stepHoleHealCurvedOpenings,
          stepDraftEdits:state.stepDraftEdits,stepFaceOffsetEdits:state.stepFaceOffsetEdits,stepFaceOffsetFilletEdits:state.stepFaceOffsetFilletEdits,
          stepFaceOffsetFacetEdits:state.stepFaceOffsetFacetEdits,stepMultiFaceOffsetEdits:state.stepMultiFaceOffsetEdits,stepFaceReplaceEdits:state.stepFaceReplaceEdits,
          stepFaceReplaceReferenceEdits:state.stepFaceReplaceReferenceEdits,stepFaceSplitEdits:state.stepFaceSplitEdits,
          stepFaceSplitProfileEdits:state.stepFaceSplitProfileEdits,stepFaceSplitCylinderEdits:state.stepFaceSplitCylinderEdits,
          stepBodySplitEdits:state.stepBodySplitEdits,
          stepDirectionalExtrusionEdits:state.stepDirectionalExtrusionEdits,
          stepExtrusionToPlaneEdits:state.stepExtrusionToPlaneEdits,
          stepExtrusionToInclinedPlaneEdits:state.stepExtrusionToInclinedPlaneEdits,
          stepFaceMergeEdits:state.stepFaceMergeEdits,stepEdgeFinishRemovalEdits:state.stepEdgeFinishRemovalEdits,stepEdgeFinishResizeEdits:state.stepEdgeFinishResizeEdits,
          stepChamferSetbackEdits:state.stepChamferSetbackEdits,
          stepFindFacesNearPoint:state.stepFindFacesNearPoint,
          stepFindEdgesNearPoint:state.stepFindEdgesNearPoint,
          stepFaceDistanceMeasurements:state.stepFaceDistanceMeasurements,
          stepFaceAlignmentEdits:state.stepFaceAlignmentEdits,
          stepFaceAlignmentClockingEdits:state.stepFaceAlignmentClockingEdits,
          previewOutputEncoding:state.previewOutputEncoding,
          assemblyModels:state.assemblyModels}:{error:state.error})});return true;
    }
    if(path==="/cad/modeling"||request.method!=="POST"){response.setHeader("Allow",path==="/cad/modeling"?"GET":"POST");request.resume();json(response,405,{error:"method_not_allowed"});return true;}
    if(String(request.headers["content-type"]??"").split(";",1)[0]?.trim().toLowerCase()!==(imported?"application/octet-stream":"application/json")){
      request.resume();json(response,415,{error:imported?"binary_step_required":"json_required"});return true;
    }
    if(active>=2){request.resume();json(response,429,{error:"cad_model_busy"});return true;}
    active++;const cancelled=new AbortController();
    const disconnect=()=>{if(!response.writableEnded)cancelled.abort();};response.once("close",disconnect);
    try{
      const raw=await body(request,cancelled.signal,imported?IMPORTED_STEP_REQUEST_LIMIT:BUILDING_MODEL_INPUT_LIMIT);
      const accepted=request.headers.accept?.split(",").map(media=>media.trim())??[];
      if(imported){
        const {model,gzip,frame}=await prepareImportedStep(raw,cancelled.signal,request.headers["x-cad-background-edit"]==="1",
          accepted.includes(CAD_IMPORTED_STEP_FRAME_MEDIA_TYPE),request.headers["x-cad-reuse-step-viewport"]==="1",
          {includeTopologyContext:request.headers[CAD_IMPORTED_STEP_TOPOLOGY_CONTEXT_HEADER]==="1"});
        const packed=frame??(accepted.includes(IMPORTED_STEP_NATIVE_PREVIEW_MEDIA_TYPE)?gzip?.bytes:undefined);
        if(packed){
          cancelled.signal.throwIfAborted();
          response.writeHead(200,{"Content-Type":frame?CAD_IMPORTED_STEP_FRAME_MEDIA_TYPE:IMPORTED_STEP_NATIVE_PREVIEW_MEDIA_TYPE,"Content-Length":packed.length,
            ...(gzip?{"X-CAD-Preview-Bytes":gzip.decodedBytes}:{}),"X-CAD-Native-Runtime-Sha256":String(model.nativeRuntimeSha256),
            "X-CAD-Native-Compiler-Sha256":String(model.nativeCompilerSha256),"Cache-Control":"no-store","Vary":"Accept"});
          response.end(packed);return true;
        }
        await writeBuildingModelPreview(request,response,{ok:true,...model},cancelled.signal);return true;
      }
      let parameters:unknown;try{parameters=JSON.parse(raw.toString("utf8"));}catch{throw new BuildingModelError("invalid_json","Model parameters must be valid JSON.");}
      const preview=await prepareBuildingModel(parameters as Record<string,unknown>,accepted.includes(CAD_AUTHORED_PREVIEW_MEDIA_TYPE),cancelled.signal);
      const limitations=buildingModelCapabilities.limitations;
      if("gzip" in preview){
        const {gzip,nativeRuntimeSha256,nativeCompilerSha256}=preview;
        const receipt=Buffer.from(JSON.stringify({nativeRuntimeSha256,nativeCompilerSha256,limitations}));
        if(receipt.length>CAD_AUTHORED_PREVIEW_RECEIPT_BYTES||gzip.decodedBytes+receipt.length>BUILDING_MODEL_PREVIEW_LIMIT)throw responseBudget();
        cancelled.signal.throwIfAborted();
        response.writeHead(200,{"Content-Type":CAD_AUTHORED_PREVIEW_MEDIA_TYPE,"Content-Length":gzip.bytes.length,
          "X-CAD-Preview-Bytes":gzip.decodedBytes,"X-CAD-Model-Receipt":receipt.toString("base64url"),
          "Cache-Control":"no-store","Vary":"Accept"});
        response.end(gzip.bytes);return true;
      }
      const {model}=preview;
      const modelDigest=createHash("sha256").update(JSON.stringify(model.parameters)).digest("hex");
      await writeBuildingModelPreview(request,response,{ok:true,...model,modelDigest,limitations},cancelled.signal);
    }catch(error){if(!response.destroyed&&!response.writableEnded)json(response,error instanceof BuildingModelError?error.status:500,
      {ok:false,error:error instanceof BuildingModelError?error.code:"cad_model_failed",message:error instanceof BuildingModelError?error.message:"Native modeling preview failed."});}
    finally{active--;response.off("close",disconnect);}
    return true;
  };
}
function json(response:ServerResponse,status:number,value:unknown){response.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"});response.end(JSON.stringify(value));}
function body(request:IncomingMessage,signal:AbortSignal,limit:number):Promise<Buffer>{
  const declared=Number(request.headers["content-length"]);
  if(declared>limit){request.resume();return Promise.reject(new BuildingModelError("request_too_large","Model request exceeds the input budget.",413));}
  const target=Number.isSafeInteger(declared)&&declared>0?Buffer.allocUnsafe(declared):undefined;
  return new Promise((resolve,reject)=>{
    let bytes=0;const chunks:Buffer[]=[];
    const cleanup=()=>{clearTimeout(timer);request.off("data",data);request.off("end",end);request.off("error",aborted);request.off("aborted",aborted);signal.removeEventListener("abort",aborted);};
    const fail=(error:Error)=>{cleanup();request.once("error",()=>{});request.resume();reject(error);};
    const aborted=()=>fail(new BuildingModelError("request_aborted","Model request interrupted.",400));
    const data=(chunk:Buffer)=>{
      const offset=bytes;
      bytes+=chunk.length;
      if(bytes>limit||target&&bytes>target.length){fail(new BuildingModelError("request_too_large","Model request exceeds the input budget.",413));return;}
      if(target)chunk.copy(target,offset);
      else chunks.push(chunk);
    };
    const end=()=>{
      cleanup();
      if(target&&target.length!==bytes){reject(new BuildingModelError("request_aborted","Model request interrupted.",400));return;}
      resolve(target??Buffer.concat(chunks,bytes));
    };
    const timer=setTimeout(()=>fail(new BuildingModelError("request_timeout","Model request body timed out.",408)),10000);timer.unref();
    request.on("data",data);request.once("end",end);request.once("error",aborted);request.once("aborted",aborted);signal.addEventListener("abort",aborted,{once:true});if(signal.aborted)aborted();
  });
}
