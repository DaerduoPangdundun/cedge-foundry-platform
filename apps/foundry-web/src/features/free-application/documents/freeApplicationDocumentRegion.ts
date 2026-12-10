import type {CadReviewCoordinateFrame} from "#shared/applications";
import {cadReviewRasterBytes} from "../../agent-studio/editor/CadReviewRaster";
import {assertDrawingDocumentSource,drawingDocumentCoordinateFrame,drawingDocumentPagePreview} from "./freeApplicationDrawingDocument";

type Bounds=[number,number,number,number];
export type FreeApplicationDocumentRegionRequest={resultId:string;sha256:string;artifactIndex:0;bounds:Bounds;pixelsPerPagePoint?:number};
export type FreeApplicationDocumentRegionMetadata={schemaVersion:1;kind:"drawing_document_region_preview";resultId:string;resultSha256:string;
  sourceSha256:string;pageFingerprint:string;coordinateFrame:CadReviewCoordinateFrame;bounds:Bounds;renderBounds:Bounds;
  pixelWidth:number;pixelHeight:number;sizeBytes:number;pngSha256:string;pixelsPerPagePoint:number;
  imageToPage:[number,number,number,number,number,number];parserVersion:"1.27.2.3"};
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const sha=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/u.test(v);
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const equal=(a:unknown,b:unknown):boolean=>JSON.stringify(a)===JSON.stringify(b);
const close=(a:number,b:number)=>Math.abs(a-b)<=1e-6*Math.max(1,Math.abs(a),Math.abs(b));
const fail=():never=>{throw new Error("The document region preview differs from its sealed page, requested bounds or PNG metadata.");};

export function freeApplicationDocumentRegionRequest(value:unknown):FreeApplicationDocumentRegionRequest&{pixelsPerPagePoint:number}{
  const p=object(value),bounds=p.bounds;
  if(Object.keys(p).some(key=>!["resultId","sha256","artifactIndex","bounds","pixelsPerPagePoint"].includes(key))
    ||typeof p.resultId!=="string"||!/^[A-Za-z0-9_-]{1,200}$/u.test(p.resultId)||!sha(p.sha256)||p.artifactIndex!==0
    ||!Array.isArray(bounds)||bounds.length!==4||!bounds.every(n=>finite(n)&&n>=0&&n<=1_000_000)
    ||Number(bounds[0])>=Number(bounds[2])||Number(bounds[1])>=Number(bounds[3])
    ||p.pixelsPerPagePoint!==undefined&&(!finite(p.pixelsPerPagePoint)||p.pixelsPerPagePoint<=0||p.pixelsPerPagePoint>4))fail();
  return {resultId:p.resultId as string,sha256:p.sha256 as string,artifactIndex:0,bounds:[...bounds as Bounds],pixelsPerPagePoint:Number(p.pixelsPerPagePoint??4)};
}

/** Display-only transport, independent of the legacy 960 px / 4 px-per-point region contract above. */
export type FreeApplicationPageDisplayRequest={resultId:string;sha256:string;artifactIndex:0;pageFingerprint:string;bounds:Bounds;pixelsPerPagePoint:number};
export type FreeApplicationPageDisplayMetadata={schemaVersion:1;kind:"drawing_document_page_display_preview";resultId:string;resultSha256:string;
 sourceSha256:string;pageFingerprint:string;coordinateFrame:CadReviewCoordinateFrame;requestedBounds:Bounds;renderBounds:Bounds;
 pixelWidth:number;pixelHeight:number;sizeBytes:number;pngSha256:string;pixelsPerPagePoint:number;requestedPixelsPerPagePoint:number;
 imageToPage:[number,number,number,number,number,number];parserVersion:"1.27.2.3";displayOnly:true;quantityEligible:false};
const denseNumbers=(v:unknown,n:number):v is number[]=>Array.isArray(v)&&v.length===n&&Array.from({length:n},(_,i)=>i).every(i=>Object.hasOwn(v,i)&&finite(v[i]));
export function freeApplicationPageDisplayRequest(value:unknown):FreeApplicationPageDisplayRequest{
 const p=object(value),keys=["resultId","sha256","artifactIndex","pageFingerprint","bounds","pixelsPerPagePoint"],b=p.bounds;
 if(Object.keys(p).length!==keys.length||Object.keys(p).some(k=>!keys.includes(k))||typeof p.resultId!=="string"||!/^[A-Za-z0-9_-]{1,200}$/u.test(p.resultId)
  ||!sha(p.sha256)||p.artifactIndex!==0||!sha(p.pageFingerprint)||!denseNumbers(b,4)||b.some(n=>n<0||n>1_000_000)||b[0]!>=b[2]!||b[1]!>=b[3]!
  ||!finite(p.pixelsPerPagePoint)||p.pixelsPerPagePoint<=0||p.pixelsPerPagePoint>64||Math.max(b[2]!-b[0]!,b[3]!-b[1]!)*p.pixelsPerPagePoint>1272)fail();
 return {resultId:p.resultId as string,sha256:p.sha256 as string,artifactIndex:0,pageFingerprint:p.pageFingerprint as string,bounds:[...b as Bounds],pixelsPerPagePoint:p.pixelsPerPagePoint as number};
}
function displayScale(value:number){const view=new DataView(new ArrayBuffer(4));view.setFloat32(0,value);if(view.getFloat32(0)>value)view.setUint32(0,view.getUint32(0)-1);return view.getFloat32(0);}
/** Single PNG reader: exact sealed view-frame points, fixed density, native floor/ceil grid, and bounded shared PNG validation. */
export async function readFreeApplicationPageDisplay(response:Response,expected:{request:FreeApplicationPageDisplayRequest;sourceSha256:string;frame:CadReviewCoordinateFrame},signal?:AbortSignal):Promise<{bytes:Uint8Array<ArrayBuffer>;metadata:FreeApplicationPageDisplayMetadata}>{
 try{
  signal?.throwIfAborted();if(!response.ok)throw Object.assign(new Error("The original-page display could not be read."),{status:response.status});
  const request=freeApplicationPageDisplayRequest(expected.request),header=response.headers.get("x-document-display-metadata")??fail();
  if(!header||header.length>4096||!/^[\x20-\x7e]+$/u.test(header)||response.headers.get("content-type")!=="image/png"||response.headers.has("content-disposition"))fail();
  let m:Record<string,unknown>;try{m=object(JSON.parse(header));}catch{return fail();}
  const keys=["schemaVersion","kind","resultId","resultSha256","sourceSha256","pageFingerprint","coordinateFrame","requestedBounds","renderBounds","pixelWidth","pixelHeight","sizeBytes","pngSha256","pixelsPerPagePoint","requestedPixelsPerPagePoint","imageToPage","parserVersion","displayOnly","quantityEligible"];
  const rawFrame=object(m.coordinateFrame),frameKeys=["coordinateSystem","pageNumber","width","height","rotation","cropBox","pageFingerprint"],frame=drawingDocumentCoordinateFrame(m.coordinateFrame);
  if(Object.keys(m).length!==keys.length||Object.keys(m).some(k=>!keys.includes(k))||Object.keys(rawFrame).length!==frameKeys.length||Object.keys(rawFrame).some(k=>!frameKeys.includes(k))
   ||m.schemaVersion!==1||m.kind!=="drawing_document_page_display_preview"||m.resultId!==request.resultId||m.resultSha256!==request.sha256||m.sourceSha256!==expected.sourceSha256
   ||m.pageFingerprint!==request.pageFingerprint||request.pageFingerprint!==expected.frame.pageFingerprint||!equal(frame,drawingDocumentCoordinateFrame(expected.frame))||!equal(m.requestedBounds,request.bounds)
   ||request.bounds[2]>frame.width||request.bounds[3]>frame.height||m.parserVersion!=="1.27.2.3"||m.displayOnly!==true||m.quantityEligible!==false
   ||m.requestedPixelsPerPagePoint!==request.pixelsPerPagePoint||m.pixelsPerPagePoint!==displayScale(request.pixelsPerPagePoint)||Number(m.pixelsPerPagePoint)<=0
   ||!sha(m.pngSha256)||response.headers.get("x-content-sha256")!==m.pngSha256||!Number.isSafeInteger(m.sizeBytes)||Number(m.sizeBytes)<33||Number(m.sizeBytes)>6*1024*1024||response.headers.get("content-length")!==String(m.sizeBytes)
   ||!Number.isSafeInteger(m.pixelWidth)||!Number.isSafeInteger(m.pixelHeight)||Number(m.pixelWidth)<1||Number(m.pixelHeight)<1||Number(m.pixelWidth)>1280||Number(m.pixelHeight)>1280
   ||!denseNumbers(m.renderBounds,4)||!denseNumbers(m.imageToPage,6))fail();
  const scale=Number(m.pixelsPerPagePoint),[a,b,c,d,e,f]=m.imageToPage as FreeApplicationPageDisplayMetadata['imageToPage'],extent=m.renderBounds as Bounds,w=Number(m.pixelWidth),h=Number(m.pixelHeight),near=(x:number,y:number)=>Math.abs(x-y)<=1.000001e-6;
  const [left,top,right,bottom]=freeApplicationPageDisplayPixelBounds(request.bounds,frame,scale);
  if(a!==1/scale||b!==0||c!==0||d!==-1/scale||!extent.every((v,i)=>near(v,[e,f-h/scale,e+w/scale,f][i]!))
   ||e!==left/scale||f!==frame.height-top/scale||w!==right-left||h!==bottom-top)fail();
  const metadata=m as FreeApplicationPageDisplayMetadata,marker="/api/free-apps/page-display-preview";
  const bytes=await cadReviewRasterBytes({width:w,height:h,payloadUrl:marker,payloadSha256:metadata.pngSha256},async()=>response,{payloadUrl:marker,maxBytes:6*1024*1024,sizeBytes:metadata.sizeBytes,pixelWidth:w,pixelHeight:h,signal});
  signal?.throwIfAborted();return {bytes,metadata};
 }catch(error){await response.body?.cancel().catch(()=>{});throw error;}
}

/** Source/page expectations come only from the freshly reopened, host-retained sealed page. */
export function freeApplicationDocumentRegionPage(result:Record<string,unknown>,request:FreeApplicationDocumentRegionRequest,
  projectId:string,resourceIds:readonly string[]){
  if(!Array.isArray(result.artifacts)||result.artifacts.length!==1)fail();
  const source=assertDrawingDocumentSource(result,projectId,resourceIds);
  const page=drawingDocumentPagePreview({result,artifactIndex:0,projectId,resourceIds,
    payloadUrl:`/api/tool-results/00000000-0000-4000-8000-000000000000/artifacts/0?projectId=${encodeURIComponent(projectId)}`});
  const frame=page.documentPage!;
  if(request.bounds[2]>frame.width||request.bounds[3]>frame.height)fail();
  return {sourceSha256:source.sourceSha256,frame,source};
}

/** Reuses the shared viewer's bounded streaming PNG/SHA validator; no browser download or URL is created. */
export async function readFreeApplicationDocumentRegion(response:Response,expected:{request:FreeApplicationDocumentRegionRequest&{pixelsPerPagePoint:number};
  sourceSha256:string;frame:CadReviewCoordinateFrame},signal?:AbortSignal):Promise<{bytes:Uint8Array<ArrayBuffer>;metadata:FreeApplicationDocumentRegionMetadata}>{
  try{return await validateFreeApplicationDocumentRegion(response,expected,signal);}
  catch(error){await response.body?.cancel().catch(()=>{});throw error;}
}
async function validateFreeApplicationDocumentRegion(response:Response,expected:{request:FreeApplicationDocumentRegionRequest&{pixelsPerPagePoint:number};
  sourceSha256:string;frame:CadReviewCoordinateFrame},signal?:AbortSignal):Promise<{bytes:Uint8Array<ArrayBuffer>;metadata:FreeApplicationDocumentRegionMetadata}>{
  signal?.throwIfAborted();
  if(!response.ok)throw Object.assign(new Error("The document region preview could not be read."),{status:response.status});
  const header=response.headers.get("x-document-region-metadata");
  if(!header||header.length>4096||!/^[\x20-\x7e]+$/u.test(header)||response.headers.get("content-type")!=="image/png"
    ||response.headers.has("content-disposition"))return fail();
  let m:Record<string,unknown>;try{m=object(JSON.parse(header));}catch{return fail();}
  const keys=["schemaVersion","kind","resultId","resultSha256","sourceSha256","pageFingerprint","coordinateFrame","bounds","renderBounds",
    "pixelWidth","pixelHeight","sizeBytes","pngSha256","pixelsPerPagePoint","imageToPage","parserVersion"];
  const frame=drawingDocumentCoordinateFrame(m.coordinateFrame),request=expected.request;
  const rawFrame=object(m.coordinateFrame),frameKeys=["coordinateSystem","pageNumber","width","height","rotation","cropBox","pageFingerprint"];
  if(Object.keys(m).length!==keys.length||Object.keys(m).some(key=>!keys.includes(key))||Object.keys(rawFrame).length!==frameKeys.length
    ||Object.keys(rawFrame).some(key=>!frameKeys.includes(key))||m.schemaVersion!==1||m.kind!=="drawing_document_region_preview"
    ||m.resultId!==request.resultId||m.resultSha256!==request.sha256||m.sourceSha256!==expected.sourceSha256||m.pageFingerprint!==expected.frame.pageFingerprint
    ||!equal(frame,drawingDocumentCoordinateFrame(expected.frame))||!equal(m.bounds,request.bounds)||m.parserVersion!=="1.27.2.3"||!sha(m.pngSha256)
    ||response.headers.get("x-content-sha256")!==m.pngSha256||!Number.isSafeInteger(m.sizeBytes)||Number(m.sizeBytes)<33||Number(m.sizeBytes)>6*1024*1024
    ||response.headers.get("content-length")!==String(m.sizeBytes)||!Number.isSafeInteger(m.pixelWidth)||!Number.isSafeInteger(m.pixelHeight)
    ||Number(m.pixelWidth)<1||Number(m.pixelHeight)<1||Number(m.pixelWidth)>960||Number(m.pixelHeight)>960||Number(m.pixelWidth)*Number(m.pixelHeight)>921600
    ||!finite(m.pixelsPerPagePoint)||m.pixelsPerPagePoint<=0||m.pixelsPerPagePoint>request.pixelsPerPagePoint
    ||!Array.isArray(m.renderBounds)||m.renderBounds.length!==4||!m.renderBounds.every(finite)
    ||!Array.isArray(m.imageToPage)||m.imageToPage.length!==6||!m.imageToPage.every(finite))fail();
  const scale=m.pixelsPerPagePoint as number,extent=m.renderBounds as Bounds,matrix=m.imageToPage as [number,number,number,number,number,number];
  const [l,b,r,t]=request.bounds,[a,offY,offX,d,e,f]=matrix,slack=1/scale+1e-5;
  if(!close(scale,Math.min(958/Math.max(r-l,t-b),request.pixelsPerPagePoint))||!close(a,1/scale)||offY!==0||offX!==0||!close(d,-1/scale)
    ||!close(extent[0],e)||!close(extent[3],f)||!close(extent[2],e+Number(m.pixelWidth)/scale)||!close(extent[1],f-Number(m.pixelHeight)/scale)
    ||Math.abs(e*scale-Math.round(e*scale))>1e-4||Math.abs((frame.height-f)*scale-Math.round((frame.height-f)*scale))>1e-4
    ||extent[0]>l+1e-5||extent[1]>b+1e-5||extent[2]<r-1e-5||extent[3]<t-1e-5
    ||l-extent[0]>slack||b-extent[1]>slack||extent[2]-r>slack||extent[3]-t>slack
    ||extent[0]<-slack||extent[1]<-slack||extent[2]>frame.width+slack||extent[3]>frame.height+slack)fail();
  const metadata=m as FreeApplicationDocumentRegionMetadata;
  // This fixed transport marker is internal to the byte validator. The reader
  // is closed over the already authorized endpoint response, never an App URL.
  const marker="/api/free-apps/document-region-preview";
  const bytes=await cadReviewRasterBytes({width:metadata.pixelWidth,height:metadata.pixelHeight,payloadUrl:marker,payloadSha256:metadata.pngSha256},
    async()=>response,{payloadUrl:marker,maxBytes:6*1024*1024,sizeBytes:metadata.sizeBytes,pixelWidth:metadata.pixelWidth,pixelHeight:metadata.pixelHeight,signal});
  signal?.throwIfAborted();return {bytes,metadata};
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
