import {drawingGeoreferenceSourceFingerprint,parseDrawingGeoreferenceRegistration,parseDrawingGeoreferenceSource,
  type DrawingGeoreferenceFrame,type DrawingGeoreferenceResult,type PlatformApplicationLaunchResponse} from "#shared/applications";
import {apiFetch} from "../../../shared/api";
import type {MapPresentationImage} from "../../map/model/embedded/mapPresentationImages";
import type {FreeApplicationToolCapability} from "../runtime/freeApplicationToolCapabilities";
import type {FreeApplicationFunctionMapPreview} from '../preview/freeApplicationFunctionMap';

export type DrawingGeoreferenceMapPreview={
  kind:"map_presentation";projectId:string;title:string;sourceSha256:string;coordinateFrame:DrawingGeoreferenceFrame;
  resultId:string;resultSha256:string;bounds:DrawingGeoreferenceResult["map"]["bounds"];footprintJson:string;
  image?:MapPresentationImage;residuals:{rms:number;max:number;unit:string;anchorCount:number};
  quantityEligible:false;independentAccuracyVerified:false;
  /** Reopening always rechecks source ACL/SHA, full page/frame and current App/Agent publication. */
  revalidate(signal?:AbortSignal):Promise<void>;dispose():void;
};
export type FreeApplicationMapPreview=DrawingGeoreferenceMapPreview|FreeApplicationFunctionMapPreview;
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const id=(v:unknown):v is string=>typeof v==="string"&&v.length>0&&v.length<=200;
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(v);
const sha=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/u.test(v);
const fail=():never=>{throw new Error("The sealed drawing map presentation is unavailable or its source changed.");};
function assertPresentation(value:unknown,launch:PlatformApplicationLaunchResponse):DrawingGeoreferenceResult{
  const r=object(value),application=object(r.application),source=object(r.source),origin=object(r.origin),map=object(r.map),affine=object(r.affine);
  if(r.ok!==true||r.kind!=="drawing_georeference"||r.schemaVersion!==1||r.status!=="manual_registration"||r.quantityEligible!==false||r.independentAccuracyVerified!==false
    ||r.projectId!==launch.binding.projectId||source.projectId!==launch.binding.projectId||source.sourceScope!=="project_file"||!id(source.resourceId)||!launch.bridge.resourceIds.includes(source.resourceId)
    ||!id(source.fileId)||typeof source.fileName!=="string"||!source.fileName||source.fileName.length>1000||!sha(source.sourceSha256)
    ||application.resourceId!==launch.binding.resourceId||application.version!==launch.binding.applicationVersion||!sha(application.artifactSha256)
    ||!launch.bridge.agent||application.agentId!==launch.bridge.agent.agentId||application.agentResourceId!==launch.bridge.agent.resourceId||application.agentVersion!==launch.bridge.agent.version
    ||!uuid(origin.resultId)||!sha(origin.sha256)||!["agent.inspect_drawing_document","agent.cad"].includes(String(origin.toolName))||!launch.bridge.tools.includes(String(origin.toolName)))return fail();
  const binding=parseDrawingGeoreferenceSource({sourceSha256:source.sourceSha256,coordinateFrame:source.coordinateFrame}),registration=parseDrawingGeoreferenceRegistration(r.registration,binding);
  if(map.coordinateSystem!=="wgs84-longitude-latitude"||map.cornerOrder!=="top-left,top-right,bottom-right,bottom-left"||map.imageWarping!=="four_corner_map_display"||map.independentAccuracyVerified!==false
    ||!Array.isArray(map.cornersWgs84)||map.cornersWgs84.length!==4||map.cornersWgs84.some(p=>!Array.isArray(p)||p.length!==2||p.some(v=>typeof v!=="number"||!Number.isFinite(v))||Math.abs(Number(p[0]))>180||Math.abs(Number(p[1]))>85.0511287798066))return fail();
  const corners=map.cornersWgs84 as number[][],bounds=object(map.bounds);
  const expected={west:Math.min(...corners.map(p=>p[0]!)),south:Math.min(...corners.map(p=>p[1]!)),east:Math.max(...corners.map(p=>p[0]!)),north:Math.max(...corners.map(p=>p[1]!))};
  if(Object.entries(expected).some(([key,value])=>bounds[key]!==value)||expected.east-expected.west>=180||expected.east<=expected.west||expected.north<=expected.south
    ||!Array.isArray(affine.coefficients)||affine.coefficients.length!==6||affine.coefficients.some(n=>typeof n!=="number"||!Number.isFinite(n))
    ||typeof affine.rmsResidual!=="number"||!Number.isFinite(affine.rmsResidual)||affine.rmsResidual<0||typeof affine.maxResidual!=="number"||!Number.isFinite(affine.maxResidual)||affine.maxResidual<affine.rmsResidual
    ||affine.independentAccuracyVerified!==false||affine.quantityEligible!==false||typeof r.residualUnit!=="string"||!r.residualUnit||r.residualUnit.length>120)return fail();
  if(!Array.isArray(r.sources)||r.sources.length!==1){return fail();}const file=object(r.sources[0]);
  if(file.resourceId!==source.resourceId||file.fileId!==source.fileId||file.sha256!==source.sourceSha256)return fail();
  const preview=object(r.previewArtifact);
  if(binding.coordinateFrame.coordinateSystem==="page-points-y-up"&&(!uuid(preview.resultId)||preview.resultId!==origin.resultId||preview.resultSha256!==origin.sha256||!sha(preview.sha256)
    ||preview.mediaType!=="image/png"||!Number.isSafeInteger(preview.artifactIndex)||Number(preview.artifactIndex)<0||Number(preview.artifactIndex)>100
    ||!Number.isSafeInteger(preview.sizeBytes)||Number(preview.sizeBytes)<33||Number(preview.sizeBytes)>6*1024*1024))return fail();
  if(new TextEncoder().encode(JSON.stringify(r)).byteLength>32*1024)return fail();
  return {...r,registration} as unknown as DrawingGeoreferenceResult;
}
export function createDrawingGeoreferenceToolCapability(launch:PlatformApplicationLaunchResponse):FreeApplicationToolCapability{
  return {validate(input){if(!uuid(input.resultId)||!sha(input.expectedResultSha256)||!sha(input.expectedSourceSha256))return fail();
      const registration=parseDrawingGeoreferenceRegistration(input.registration);if(registration.source.sourceSha256!==input.expectedSourceSha256)return fail();},
    filterResult(input,result){if(result.ok===false)return result;const checked=assertPresentation(result,launch);
      if(checked.origin.resultId!==input.resultId||checked.origin.sha256!==input.expectedResultSha256||checked.source.sourceSha256!==input.expectedSourceSha256
        ||drawingGeoreferenceSourceFingerprint(checked.registration.source)!==drawingGeoreferenceSourceFingerprint(parseDrawingGeoreferenceRegistration(input.registration).source))return fail();return checked as unknown as Record<string,unknown>;},
    dispose(){}};
}
async function readBounded(response:Response,max:number,signal?:AbortSignal):Promise<Uint8Array<ArrayBuffer>>{
  const length=response.headers.get("content-length");if(length&&(!/^\d+$/u.test(length)||Number(length)>max))return fail();
  if(!response.body)return fail();const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  try{while(true){signal?.throwIfAborted();const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();return fail();}chunks.push(value);}}
  finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}return bytes;
}
async function openResult(launch:PlatformApplicationLaunchResponse,resultId:string,expectedSha256:string,max:number,signal?:AbortSignal,request:typeof apiFetch=apiFetch):Promise<Record<string,unknown>>{
  if(!uuid(resultId)||!sha(expectedSha256))return fail();
  const query=new URLSearchParams({projectId:launch.binding.projectId,version:String(launch.binding.applicationVersion)});
  const response=await request(`/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/results/${encodeURIComponent(resultId)}/open?${query}`,
    {method:"POST",body:JSON.stringify({sha256:expectedSha256}),headers:{"content-type":"application/json"},signal,cache:"no-store",redirect:"error"});
  if(!response.ok||!response.headers.get("content-type")?.includes("application/json"))return fail();
  const result=object(JSON.parse(new TextDecoder().decode(await readBounded(response,max,signal))));
  if(result.resultId!==resultId||result.sha256!==expectedSha256)return fail();return object(result.result);
}
function assertOriginalPage(original:Record<string,unknown>,presentation:DrawingGeoreferenceResult):{width:number;height:number}{
  const source=object(original.source),page=object(original.page),preview=presentation.previewArtifact!;
  if(original.ok!==true||original.kind!=="drawing_document"||original.operation!=="page"||source.sourceScope!=="project_file"
    ||source.projectId!==presentation.projectId||source.resourceId!==presentation.source.resourceId||source.fileId!==presentation.source.fileId||source.sourceSha256!==presentation.source.sourceSha256
    ||!Array.isArray(original.artifacts)||preview.artifactIndex>=original.artifacts.length)return fail();
  const artifact=object(original.artifacts[preview.artifactIndex]),payload=object(artifact.payload),frame=presentation.source.coordinateFrame;
  if(frame.coordinateSystem!=="page-points-y-up"||artifact.kind!=="drawing_document_page"||artifact.sourceSha256!==presentation.source.sourceSha256
    ||artifact.pageFingerprint!==frame.pageFingerprint||artifact.pageNumber!==frame.pageNumber||page.pageNumber!==frame.pageNumber||page.pageFingerprint!==frame.pageFingerprint
    ||drawingGeoreferenceSourceFingerprint({sourceSha256:source.sourceSha256 as string,coordinateFrame:page.coordinateFrame as DrawingGeoreferenceFrame})!==drawingGeoreferenceSourceFingerprint(presentation.registration.source)
    ||drawingGeoreferenceSourceFingerprint({sourceSha256:source.sourceSha256 as string,coordinateFrame:artifact.coordinateFrame as DrawingGeoreferenceFrame})!==drawingGeoreferenceSourceFingerprint(presentation.registration.source)
    ||payload.kind!=="tool_result_artifact"||payload.mediaType!=="image/png"||payload.sha256!==preview.sha256||payload.sizeBytes!==preview.sizeBytes
    ||!Number.isSafeInteger(artifact.pixelWidth)||Number(artifact.pixelWidth)<1||Number(artifact.pixelWidth)>2601||!Number.isSafeInteger(artifact.pixelHeight)||Number(artifact.pixelHeight)<1||Number(artifact.pixelHeight)>2601
    ||Number(artifact.pixelWidth)*Number(artifact.pixelHeight)>4_010_000)return fail();
  return {width:Number(artifact.pixelWidth),height:Number(artifact.pixelHeight)};
}
/** Host-only adapter. The iframe supplies sealed result refs, never a URL, image bytes or arbitrary map geometry. */
export async function loadDrawingGeoreferenceMapPreview(options:{launch:PlatformApplicationLaunchResponse;resultId:string;expectedResultSha256:string;signal?:AbortSignal;request?:typeof apiFetch}):Promise<DrawingGeoreferenceMapPreview>{
  const {launch,resultId,expectedResultSha256,signal}=options;signal?.throwIfAborted();
  if(!launch.bridge.tools.includes("agent.georeference_drawing"))return fail();
  const request=options.request??apiFetch;
  const presentation=assertPresentation(await openResult(launch,resultId,expectedResultSha256,40*1024,signal,request),launch);
  let blobUrl:string|undefined,disposed=false;
  try{
    if(presentation.previewArtifact){
      const artifact=presentation.previewArtifact,original=await openResult(launch,artifact.resultId,artifact.resultSha256,512*1024,signal,request),pixels=assertOriginalPage(original,presentation);
      const query=new URLSearchParams({projectId:launch.binding.projectId,resourceId:launch.bridge.agent!.resourceId,resourceType:"runtime-agent"});
      const response=await request(`/api/tool-results/${encodeURIComponent(artifact.resultId)}/artifacts/${artifact.artifactIndex}?${query}`,{signal,cache:"no-store",redirect:"error"});
      if(!response.ok||response.headers.get("content-type")?.split(";",1)[0]!=="image/png")return fail();
      const bytes=await readBounded(response,6*1024*1024,signal);
      if(bytes.byteLength!==artifact.sizeBytes||bytes.byteLength<33||[137,80,78,71,13,10,26,10].some((n,i)=>bytes[i]!==n)
        ||new TextDecoder().decode(bytes.slice(12,16))!=="IHDR")return fail();
      const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);if(view.getUint32(16)!==pixels.width||view.getUint32(20)!==pixels.height)return fail();
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))).map(n=>n.toString(16).padStart(2,"0")).join("");if(digest!==artifact.sha256)return fail();
      signal?.throwIfAborted();blobUrl=URL.createObjectURL(new Blob([bytes],{type:"image/png"}));
    }
    const dispose=()=>{if(disposed)return;disposed=true;if(blobUrl)URL.revokeObjectURL(blobUrl);};
    const corners=presentation.map.cornersWgs84,ring=[...corners,corners[0]];
    // Rebuild the four-corner footprint; never pass a caller's arbitrary GeoJSON through this entry point.
    const footprintJson=JSON.stringify({type:"FeatureCollection",features:[{type:"Feature",geometry:{type:"Polygon",coordinates:[ring]},properties:{}}]});
    return {kind:"map_presentation",projectId:launch.binding.projectId,title:presentation.source.fileName,sourceSha256:presentation.source.sourceSha256,coordinateFrame:presentation.source.coordinateFrame,
      resultId,resultSha256:expectedResultSha256,bounds:presentation.map.bounds,footprintJson,...(blobUrl?{image:{id:resultId,url:blobUrl,coordinates:corners,opacity:0.7}}:{}),
      residuals:{rms:presentation.affine.rmsResidual,max:presentation.affine.maxResidual,unit:presentation.residualUnit,anchorCount:presentation.registration.anchors.length},quantityEligible:false,independentAccuracyVerified:false,
      async revalidate(recheckSignal){if(disposed)return fail();try{const current=assertPresentation(await openResult(launch,resultId,expectedResultSha256,40*1024,recheckSignal,request),launch);
        if(drawingGeoreferenceSourceFingerprint(current.registration.source)!==drawingGeoreferenceSourceFingerprint(presentation.registration.source))return fail();}catch(error){dispose();throw error;}},dispose};
  }catch(error){if(blobUrl)URL.revokeObjectURL(blobUrl);throw error;}
}
