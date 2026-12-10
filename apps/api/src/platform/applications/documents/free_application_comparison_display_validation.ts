import {isDeepStrictEqual} from "node:util";
import type {DrawingDocumentComparisonDisplayWorkerRequest} from "../../../presets/core/platform_core_runtime_drawing_document_worker.js";

export const COMPARISON_DISPLAY_DENSITY_LIMIT=32;
const MAX_EDGE=1280,MAX_BYTES=6*1024*1024;
type Obj=Record<string,unknown>;
const invalid=():never=>{throw new Error("The display tile differs from its sealed source, alignment, fixed density or bounded PNG grid.");};
const finite=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n);
function object(value:unknown,required:readonly string[],optional:readonly string[]=[]):Obj{
  if(!value||typeof value!=="object"||Array.isArray(value))return invalid();const o=value as Obj,allowed=new Set([...required,...optional]);
  if(required.some(k=>!Object.hasOwn(o,k))||Object.keys(o).some(k=>!allowed.has(k)))return invalid();return o;
}
function numbers(value:unknown,count:number):number[]{
  if(!Array.isArray(value)||value.length!==count||Array.from({length:count},(_,i)=>i).some(i=>!Object.hasOwn(value,i)||!finite(value[i])))return invalid();return value as number[];
}
function integer(n:unknown,min:number,max:number):number{if(!finite(n)||!Number.isSafeInteger(n)||n<min||n>max)return invalid();return n;}
function nativeScale(n:number):number{const view=new DataView(new ArrayBuffer(4));view.setFloat32(0,n);if(view.getFloat32(0)>n)view.setUint32(0,view.getUint32(0)-1);return view.getFloat32(0);}
const near=(a:number,b:number)=>Math.abs(a-b)<=1.000001e-6;

/** Display-only contract, deliberately separate from formal/proof's unchanged <=4 validator. */
export function validateFreeApplicationComparisonDisplay(value:unknown,request:DrawingDocumentComparisonDisplayWorkerRequest):void{
  const m=object(value,["ok","schemaVersion","displayOnly","quantityEligible","parentStatisticsUnchanged","sourceSha256s","frames","renderer","matrix","bounds","requestedBounds","pixelWidth","pixelHeight","pixelsPerPagePoint","requestedPixelsPerPagePoint","pixelTolerance","registrationTolerancePixels","imageToPage","render"],["resourceUsage"]);
  if(Buffer.byteLength(JSON.stringify(m))>16384||m.ok!==true||m.schemaVersion!=="drawing-document-comparison-display.v1"||m.displayOnly!==true||m.quantityEligible!==false||m.parentStatisticsUnchanged!==true
    ||request.operation!=="comparison_region_display"||request.pairingConfirmed!==true||request.sources.length!==2
    ||!isDeepStrictEqual(m.sourceSha256s,request.sources.map(s=>s.sourceSha256))||!isDeepStrictEqual(m.frames,request.sources.map(s=>s.expectedFrame))
    ||!isDeepStrictEqual(m.matrix,request.matrix)||!isDeepStrictEqual(m.requestedBounds,request.bounds)||m.pixelTolerance!==request.pixelTolerance
    ||m.registrationTolerancePixels!==request.registrationTolerancePixels||m.requestedPixelsPerPagePoint!==request.pixelsPerPagePoint)return invalid();
  const renderer=object(m.renderer,["name","version","imaging","imagingVersion"]);
  if(renderer.name!=="pymupdf"||renderer.version!=="1.27.2.3"||renderer.imaging!=="Pillow"||renderer.imagingVersion!=="12.3.0")return invalid();
  const w=integer(m.pixelWidth,1,MAX_EDGE),h=integer(m.pixelHeight,1,MAX_EDGE),scale=m.pixelsPerPagePoint;
  if(!finite(scale)||!finite(request.pixelsPerPagePoint)||request.pixelsPerPagePoint<=0||request.pixelsPerPagePoint>COMPARISON_DISPLAY_DENSITY_LIMIT
    ||scale<=0||scale!==nativeScale(request.pixelsPerPagePoint))return invalid();
  const roi=request.bounds,frame=request.sources[0]!.expectedFrame,secondary=request.sources[1]!.expectedFrame;
  numbers(roi,4);if(roi[0]<0||roi[1]<0||roi[2]>frame.width||roi[3]>frame.height||roi[0]>=roi[2]||roi[1]>=roi[3])return invalid();
  const [a,b,c,d,e,f]=request.matrix,det=a*d-b*c;
  if(!numbers(request.matrix,6)||Math.abs(det)<1e-8)return invalid();
  const inv=[d/det,-b/det,-c/det,a/det,(c*f-d*e)/det,(b*e-a*f)/det];if(!inv.every(finite))return invalid();
  const points=[roi[0],roi[2]].flatMap(x=>[roi[1],roi[3]].map(y=>[inv[0]!*x+inv[2]!*y+inv[4]!,inv[1]!*x+inv[3]!*y+inv[5]!]));
  const source=[Math.max(0,Math.min(...points.map(p=>p[0]!))),Math.max(0,Math.min(...points.map(p=>p[1]!))),Math.min(secondary.width,Math.max(...points.map(p=>p[0]!))),Math.min(secondary.height,Math.max(...points.map(p=>p[1]!)))];
  if(source[0]!>=source[2]!||source[1]!>=source[3]!)return invalid();
  const trace=a*a+b*b+c*c+d*d,norm=Math.sqrt((trace+Math.sqrt(Math.max(0,trace*trace-4*det*det)))/2);
  const ceiling=nativeScale(Math.min(COMPARISON_DISPLAY_DENSITY_LIMIT,1272/Math.max(roi[2]-roi[0],roi[3]-roi[1]),1272/(Math.max(source[2]!-source[0]!,source[3]!-source[1]!)*norm)));
  if(!finite(ceiling)||request.pixelsPerPagePoint>ceiling)return invalid();
  const mapping=numbers(m.imageToPage,6),bounds=numbers(m.bounds,4);
  if(mapping[0]!==1/scale||mapping[1]!==0||mapping[2]!==0||mapping[3]!==-1/scale
    ||bounds.some(n=>Math.abs(n)>1_000_000)||![mapping[4]!,mapping[5]!-h/scale,mapping[4]!+w/scale,mapping[5]!].every((v,i)=>near(bounds[i]!,v)))return invalid();
  const boundary=(actual:number,logical:number,start:boolean)=>{const expected=start?Math.floor(logical):Math.ceil(logical),adjacent=start?Math.ceil(logical):Math.floor(logical);return near(actual,expected)||Math.abs(logical-adjacent)<=.001001&&near(actual,adjacent);};
  const x=mapping[4]!*scale,y=(frame.height-mapping[5]!)*scale;
  if(!boundary(x,roi[0]*scale,true)||!boundary(y,(frame.height-roi[3])*scale,true)||!boundary(x+w,roi[2]*scale,false)||!boundary(y+h,(frame.height-roi[1])*scale,false))return invalid();
  const render=object(m.render,["sizeBytes","parts"]);if(!Array.isArray(render.parts)||render.parts.length!==3)return invalid();let bytes=0;
  for(let i=0;i<3;i++){if(!Object.hasOwn(render.parts,i))return invalid();const p=object(render.parts[i],["role","sizeBytes","sha256"]);
    if(p.role!==["primary","secondary_aligned","difference"][i]||typeof p.sha256!=="string"||!/^[a-f0-9]{64}$/u.test(p.sha256))return invalid();bytes+=integer(p.sizeBytes,33,MAX_BYTES);}
  if(bytes!==integer(render.sizeBytes,99,MAX_BYTES))return invalid();
}
