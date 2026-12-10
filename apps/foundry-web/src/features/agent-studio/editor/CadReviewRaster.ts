import type {CadEvidencePreview} from "./CadAnnotationGeometry";
export type CadReviewRaster = NonNullable<CadEvidencePreview["raster"]>;
export type CadReviewRasterReader=(url:string,signal?:AbortSignal)=>Promise<Response>;
export type CadReviewRasterReadOptions={signal?:AbortSignal;payloadUrl?:string;maxBytes?:number;sizeBytes?:number;pixelWidth?:number;pixelHeight?:number};
/** Only a host-supplied reader can authorize a different bounded raster transport. */
export type CadReviewRasterTransport=Omit<CadReviewRasterReadOptions,"signal">&{payloadUrl:string;read:CadReviewRasterReader;onError?:(error:Error)=>void};
function abort(signal?:AbortSignal){if(signal?.aborted)throw new DOMException("Page image request was aborted.","AbortError");}
/** A bounded, integrity-checked page image; no iframe URL or raw PDF content is placed in review versions. */
export async function cadReviewRasterBytes(raster:CadReviewRaster,read:CadReviewRasterReader,options:CadReviewRasterReadOptions={}):Promise<Uint8Array<ArrayBuffer>>{
  const controlled=options.payloadUrl===raster.payloadUrl&&/^\/api\/[A-Za-z0-9/_-]+$/u.test(raster.payloadUrl),max=options.maxBytes??32*1024*1024;
  if(![raster.width,raster.height].every(n=>Number.isFinite(n)&&n>0&&n<=144000)
    ||!controlled&&!/^\/api\/tool-results\/[^/?#]+\/artifacts\/\d+(?:\?[^#]*)?$/u.test(raster.payloadUrl)||!/^[a-f0-9]{64}$/u.test(raster.payloadSha256)
    ||!Number.isSafeInteger(max)||max<33||max>32*1024*1024||options.sizeBytes!==undefined&&(!Number.isSafeInteger(options.sizeBytes)||options.sizeBytes<33||options.sizeBytes>max))throw new Error("Invalid document page image binding.");
  abort(options.signal);const response=await (options.signal?read(raster.payloadUrl,options.signal):read(raster.payloadUrl));abort(options.signal);if(!response.ok)throw new Error(`Document page image request failed (${response.status}).`);
  const length=Number(response.headers.get("content-length"));if(Number.isFinite(length)&&length>max)throw new Error("Document page image exceeds limits.");
  if(options.sizeBytes!==undefined&&length!==options.sizeBytes)throw new Error("Document page image size differs from its seal.");
  const parts:Uint8Array[]=[];let size=0;
  if(response.body){const reader=response.body.getReader(),cancel=()=>{void reader.cancel().catch(()=>{});};options.signal?.addEventListener("abort",cancel,{once:true});try{for(;;){abort(options.signal);const next=await reader.read();abort(options.signal);if(next.done)break;size+=next.value.byteLength;if(size>max){await reader.cancel();throw new Error("Document page image exceeds limits.");}parts.push(next.value);}}catch(error){await reader.cancel().catch(()=>{});throw error;}finally{options.signal?.removeEventListener("abort",cancel);reader.releaseLock();}}
  else{const part=new Uint8Array(await response.arrayBuffer());size=part.byteLength;if(size>max)throw new Error("Document page image exceeds limits.");parts.push(part);}
  abort(options.signal);if(options.sizeBytes!==undefined&&size!==options.sizeBytes)throw new Error("Document page image size differs from its seal.");
  const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.byteLength;}
  if(bytes.length<33||[137,80,78,71,13,10,26,10].some((n,i)=>bytes[i]!==n)||new TextDecoder().decode(bytes.slice(12,16))!=="IHDR")throw new Error("Document page image must be PNG.");
  const header=new DataView(bytes.buffer),width=header.getUint32(16),height=header.getUint32(20);
  if(!width||!height||width>8192||height>8192||width*height>24_000_000)throw new Error("Document page image exceeds pixel limits.");
  if(options.pixelWidth!==undefined&&width!==options.pixelWidth||options.pixelHeight!==undefined&&height!==options.pixelHeight)throw new Error("Document page image dimensions differ from its seal.");
  const digest=await crypto.subtle.digest("SHA-256",bytes.buffer),sha=[...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,"0")).join("");
  abort(options.signal);if(sha!==raster.payloadSha256)throw new Error("Document page image integrity check failed.");return bytes;
}
export async function cadReviewRasterImage(raster:CadReviewRaster,read:CadReviewRasterReader,options:CadReviewRasterReadOptions={}):Promise<HTMLImageElement>{
  const bytes=await cadReviewRasterBytes(raster,read,options),url=URL.createObjectURL(new Blob([bytes],{type:"image/png"}));
  try{const image=new Image();await new Promise<void>((resolve,reject)=>{
    const cancelled=()=>{image.src="";finish(new DOMException("Page image request was aborted.","AbortError"));};
    const finish=(error?:Error)=>{image.onload=null;image.onerror=null;options.signal?.removeEventListener("abort",cancelled);error?reject(error):resolve();};
    image.onload=()=>finish();image.onerror=()=>finish(new Error("Document page image could not be decoded."));options.signal?.addEventListener("abort",cancelled,{once:true});
    if(options.signal?.aborted)cancelled();else image.src=url;
  });return image;}
  finally{URL.revokeObjectURL(url);}
}
/** Page PNG pixels are y-down while review geometry and the shared camera are world y-up. */
export function cadReviewRasterPlacement(raster:Pick<CadReviewRaster,"width"|"height">,view:{x:number;y:number;scale:number}):[number,number,number,number]{
  return [view.x,view.y-raster.height*view.scale,raster.width*view.scale,raster.height*view.scale];
}
