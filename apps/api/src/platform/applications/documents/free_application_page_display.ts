import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {z} from "zod";
import type {CadReviewCoordinateFrame} from "#shared/applications";
import {HttpRouteError} from "../../../http/route_helpers.js";
import {withDrawingHeavyWorker} from "../../../presets/core/drawing_heavy_worker_admission.js";
import {snapshotDrawingDocumentResult,sameDrawingDocumentResultSnapshot} from "../../../presets/core/drawing_document_result_snapshot.js";
import {captureDrawingDocumentComparisonDisplayRuntime,runDrawingDocumentPageDisplayWorkerFromSource,
  type DrawingDocumentPageDisplayWorkerRequest} from "../../../presets/core/platform_core_runtime_drawing_document_worker.js";
import {sealedFreeApplicationDocumentRegionPage,type FreeApplicationDocumentRegionAuthority} from "./free_application_document_region.js";

type Bounds=[number,number,number,number];
const sha=z.string().regex(/^[a-f0-9]{64}$/u),coord=z.number().finite().min(0).max(1_000_000);
export const freeApplicationPageDisplayRequestSchema=z.object({sha256:sha,artifactIndex:z.literal(0),pageFingerprint:sha,
  bounds:z.tuple([coord,coord,coord,coord]),pixelsPerPagePoint:z.number().finite().positive().max(64)}).strict();
export type FreeApplicationPageDisplayRequest=z.infer<typeof freeApplicationPageDisplayRequestSchema>;
export type FreeApplicationPageDisplayMetadata={schemaVersion:1;kind:"drawing_document_page_display_preview";resultId:string;resultSha256:string;
  sourceSha256:string;pageFingerprint:string;coordinateFrame:CadReviewCoordinateFrame;requestedBounds:Bounds;renderBounds:Bounds;
  pixelWidth:number;pixelHeight:number;sizeBytes:number;pngSha256:string;pixelsPerPagePoint:number;requestedPixelsPerPagePoint:number;
  imageToPage:[number,number,number,number,number,number];parserVersion:"1.27.2.3";displayOnly:true;quantityEligible:false};
const digest=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
const fail=(message:string):never=>{throw new HttpRouteError(message,409);};
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const near=(a:number,b:number)=>Math.abs(a-b)<=1.000001e-6;
function nativeScale(value:number){const v=new DataView(new ArrayBuffer(4));v.setFloat32(0,value);if(v.getFloat32(0)>value)v.setUint32(0,v.getUint32(0)-1);return v.getFloat32(0);}
function strictObject(value:unknown,keys:readonly string[],optional:readonly string[]=[]):Record<string,unknown>{
  if(!value||typeof value!=="object"||Array.isArray(value))return fail("The display renderer returned invalid metadata.");
  const o=value as Record<string,unknown>,allowed=new Set([...keys,...optional]);
  if(keys.some(k=>!Object.hasOwn(o,k))||Object.keys(o).some(k=>!allowed.has(k)))return fail("The display renderer metadata shape changed.");return o;
}
function numbers(value:unknown,n:number):number[]{
  if(!Array.isArray(value)||value.length!==n||Array.from({length:n},(_,i)=>i).some(i=>!Object.hasOwn(value,i)||!finite(value[i])))return fail("The display renderer geometry changed.");return value as number[];
}
/** Separate display validation never relaxes the old OCR/proof raster parser. */
export function validateFreeApplicationPageDisplay(value:unknown,image:Buffer,request:DrawingDocumentPageDisplayWorkerRequest){
  const m=strictObject(value,["ok","kind","schemaVersion","sourceSha256","coordinateFrame","roi","render","parserVersion","resourceUsage","displayOnly","quantityEligible","requestedPixelsPerPagePoint"]);
  if(Buffer.byteLength(JSON.stringify(m))>4096||m.ok!==true||m.kind!=="drawing_document_page_display"||m.schemaVersion!==1||m.displayOnly!==true||m.quantityEligible!==false
    ||m.sourceSha256!==request.sourceSha256||m.parserVersion!=="1.27.2.3"||!isDeepStrictEqual(m.coordinateFrame,request.expectedFrame)
    ||!isDeepStrictEqual(m.roi,request.roi)||m.requestedPixelsPerPagePoint!==request.pixelsPerPagePoint)return fail("The display renderer source or frame changed.");
  const r=strictObject(m.render,["pixelWidth","pixelHeight","sizeBytes","sha256","scale","imageToPage","pageBounds"]),w=r.pixelWidth,h=r.pixelHeight,s=r.scale;
  if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||Number(w)<1||Number(w)>1280||Number(h)<1||Number(h)>1280
    ||!Number.isSafeInteger(r.sizeBytes)||Number(r.sizeBytes)<33||Number(r.sizeBytes)>6*1024*1024||r.sizeBytes!==image.byteLength
    ||typeof r.sha256!=="string"||!/^[a-f0-9]{64}$/u.test(r.sha256)||digest(image)!==r.sha256
    ||!finite(s)||s<=0||s!==nativeScale(request.pixelsPerPagePoint)||request.pixelsPerPagePoint>64)return fail("The display renderer exceeded its fixed density or PNG budget.");
  if(image.length<33||!image.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||image.readUInt32BE(8)!==13
    ||image.subarray(12,16).toString("ascii")!=="IHDR"||image.readUInt32BE(16)!==w||image.readUInt32BE(20)!==h||image[24]!==8||image[25]!==2)
    return fail("The display PNG differs from its declared RGB grid.");
  const matrix=numbers(r.imageToPage,6),extent=numbers(r.pageBounds,4),[a,b,c,d,e,f]=matrix,roi=request.roi,frame=request.expectedFrame;
  if(a!==1/s||b!==0||c!==0||d!==-1/s||!extent.every((v,i)=>near(v,[e!,f!-Number(h)/s,e!+Number(w)/s,f!][i]!)))return fail("The display image-to-page mapping changed.");
  const [left,top,right,bottom]=freeApplicationPageDisplayPixelBounds(roi,frame,s);
  if(e!==left/s||f!==frame.height-top/s||Number(w)!==right-left||Number(h)!==bottom-top)
    return fail("The display raster does not match the exact native Float32 clip grid.");
  return {pixelWidth:Number(w),pixelHeight:Number(h),sizeBytes:Number(r.sizeBytes),sha256:r.sha256,scale:s,imageToPage:matrix as FreeApplicationPageDisplayMetadata["imageToPage"],pageBounds:extent as Bounds};
}

/** Ephemeral source rendering only: no jobs, ToolResults, blob writes, proofs or quantities. */
export async function renderFreeApplicationPageDisplay(options:{request:FreeApplicationPageDisplayRequest;resultId:string;
  authorize:()=>Promise<FreeApplicationDocumentRegionAuthority>;signal?:AbortSignal;renderer?:typeof runDrawingDocumentPageDisplayWorkerFromSource}){
  const request=freeApplicationPageDisplayRequestSchema.parse(options.request),resultId=options.resultId,signal=options.signal;
  const authorize=options.authorize.bind(options),injected=options.renderer,runtime=captureDrawingDocumentComparisonDisplayRuntime();
  if(!/^[A-Za-z0-9_-]{1,200}$/u.test(resultId))throw new HttpRouteError("Invalid sealed page display reference.",400);
  const [l,b,r,t]=request.bounds;
  if(l>=r||b>=t||Math.max(r-l,t-b)*request.pixelsPerPagePoint>1272||nativeScale(request.pixelsPerPagePoint)<=0)
    throw new HttpRouteError("Choose a bounded display tile at the current sampling density.",422);
  signal?.throwIfAborted();const initial=await authorize();signal?.throwIfAborted();
  const page=structuredClone(sealedFreeApplicationDocumentRegionPage(initial,request,resultId));
  const recordSnapshot=snapshotDrawingDocumentResult(initial.stored),identitySnapshot=snapshotDrawingDocumentResult(initial.authorityIdentity);
  const revalidate=async()=>{signal?.throwIfAborted();const latest=await authorize();signal?.throwIfAborted();
    if(!sameDrawingDocumentResultSnapshot(latest.stored,recordSnapshot)||!sameDrawingDocumentResultSnapshot(latest.authorityIdentity,identitySnapshot)
      ||!isDeepStrictEqual(sealedFreeApplicationDocumentRegionPage(latest,request,resultId),page))fail("The original-page display authority, source or frame changed.");return latest;};
  if(!initial.projects.readResourceFile)throw new HttpRouteError("The original-page display service is unavailable.",503);
  const load=async()=>{const latest=await revalidate(),file=await latest.projects.readResourceFile!(page.source.projectId,page.source.resourceId,page.source.fileId,latest.access);signal?.throwIfAborted();
    if(file.file.projectId!==page.source.projectId||file.file.resourceId!==page.source.resourceId||file.file.fileId!==page.source.fileId||file.file.sha256!==page.source.sha256
      ||file.file.sizeBytes!==page.source.sizeBytes||file.content.byteLength!==page.source.sizeBytes||digest(file.content)!==page.source.sha256)fail("The original PDF bytes changed during the display read.");
    const content=Buffer.from(file.content);await revalidate();return content;};
  const worker:DrawingDocumentPageDisplayWorkerRequest={operation:"page_region_display",sourceSha256:page.source.sha256,pageNumber:page.frame.pageNumber,
    rotation:page.rotation,expectedFrame:structuredClone(page.rawFrame),roi:[...request.bounds],maxEdge:1280,maxDpi:4608,pixelsPerPagePoint:request.pixelsPerPagePoint};
  const expected=structuredClone(worker),renderer=injected??runDrawingDocumentPageDisplayWorkerFromSource;
  const rendered=await withDrawingHeavyWorker(()=>renderer(load,page.source.sizeBytes,worker,signal,runtime),signal).catch(error=>{
    if(signal?.aborted||error instanceof HttpRouteError||["drawing_worker_busy","renderer_busy","requires_capacity"].includes(String((error as {code?:unknown})?.code)))throw error;
    throw new HttpRouteError("The bounded original-page display renderer is unavailable.",503);});
  signal?.throwIfAborted();const raster=validateFreeApplicationPageDisplay(rendered.metadata,rendered.image,expected);
  await revalidate();signal?.throwIfAborted();
  const metadata:FreeApplicationPageDisplayMetadata={schemaVersion:1,kind:"drawing_document_page_display_preview",resultId,resultSha256:request.sha256,
    sourceSha256:page.source.sha256,pageFingerprint:page.frame.pageFingerprint,coordinateFrame:page.frame,requestedBounds:[...request.bounds],renderBounds:[...raster.pageBounds],
    pixelWidth:raster.pixelWidth,pixelHeight:raster.pixelHeight,sizeBytes:raster.sizeBytes,pngSha256:raster.sha256,pixelsPerPagePoint:raster.scale,
    requestedPixelsPerPagePoint:request.pixelsPerPagePoint,imageToPage:[...raster.imageToPage],parserVersion:"1.27.2.3",displayOnly:true,quantityEligible:false};
  return {image:rendered.image,metadata};
}

/** Pinned MuPDF display pipeline: float rect -> float matrix -> fz_round_rect. This is an exact native grid, never a free +/-1 px tolerance. */
export function freeApplicationPageDisplayPixelBounds(bounds:readonly number[],frame:{width:number;height:number},scale:number):[number,number,number,number]{
 if(!Array.isArray(bounds)||bounds.length!==4||[0,1,2,3].some(i=>!Object.hasOwn(bounds,i)||!Number.isFinite(bounds[i]))
  ||![frame.width,frame.height,scale].every(v=>Number.isFinite(v)&&v>0)||scale>64||Math.fround(scale)!==scale
  ||bounds[0]!<0||bounds[1]!<0||bounds[0]!>=bounds[2]!||bounds[1]!>=bounds[3]!||bounds[2]!>frame.width||bounds[3]!>frame.height)throw new Error('The original-page display tile is outside its native raster grid.');
 const F=Math.fround,clip=[bounds[0]!,frame.height-bounds[3]!,bounds[2]!,frame.height-bounds[1]!].map(F),device=clip.map(v=>F(v*scale)),bias=F(.001);
 const box:[number,number,number,number]=[Math.floor(F(device[0]!+bias)),Math.floor(F(device[1]!+bias)),Math.ceil(F(device[2]!-bias)),Math.ceil(F(device[3]!-bias))];
 if(!box.every(Number.isSafeInteger)||box[2]<=box[0]||box[3]<=box[1]||box[2]-box[0]>1280||box[3]-box[1]>1280)throw new Error('The original-page display tile exceeded its native raster grid.');
 // Preserve the worker's separate bounded clip policy, in addition to exact native-grid equality at the consumer.
 const slack=1/scale+1e-5;if(box[0]/scale<bounds[0]!-slack||frame.height-box[3]/scale<bounds[1]!-slack||box[2]/scale>bounds[2]!+slack||frame.height-box[1]/scale>bounds[3]!+slack)throw new Error('The original-page display tile exceeded its bounded clip rounding.');
 return box;
}
