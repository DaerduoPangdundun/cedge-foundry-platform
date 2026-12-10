import {record} from '../../domain/value';
import {compareFail,compareFrame,sealedSha,type PdfCompareSide} from './pdfComparison';

const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const close=(a:number,b:number)=>Math.abs(a-b)<=1e-6*Math.max(1,Math.abs(a),Math.abs(b));
const denseNumbers=(value:unknown,length:number):value is number[]=>Array.isArray(value)&&value.length===length&&Array.from({length},(_,i)=>value[i]).every(finite);
const canonicalFrame=(value:unknown)=>{const f=compareFrame(value);return {coordinateSystem:f.coordinateSystem,pageNumber:f.pageNumber,width:f.width,height:f.height,rotation:f.rotation,cropBox:f.cropBox,pageFingerprint:f.pageFingerprint};};

/** Validate display pixels against this exact retained page and requested ROI. */
export async function checkedPdfRegionPreview(value:unknown,side:PdfCompareSide,bounds:number[],requestedDensity=4){
 const envelope=record(value),m=record(envelope.metadata),f=canonicalFrame(side.frame),bytes=envelope.bytes;
 const keys=['schemaVersion','kind','resultId','resultSha256','sourceSha256','pageFingerprint','coordinateFrame','bounds','renderBounds','pixelWidth','pixelHeight','sizeBytes','pngSha256','pixelsPerPagePoint','imageToPage','parserVersion'];
 if(Object.keys(envelope).length!==2||!Object.hasOwn(envelope,'bytes')||!Object.hasOwn(envelope,'metadata')||Object.keys(m).length!==keys.length||keys.some(key=>!Object.hasOwn(m,key))
  ||!denseNumbers(bounds,4)||bounds[0]<0||bounds[1]<0||bounds[0]>=bounds[2]||bounds[1]>=bounds[3]||bounds[2]>f.width||bounds[3]>f.height
  ||!finite(requestedDensity)||requestedDensity<=0||requestedDensity>4||m.schemaVersion!==1||m.kind!=='drawing_document_region_preview'||m.resultId!==side.resultId||m.resultSha256!==side.sha256
  ||m.sourceSha256!==side.file.sha256||m.pageFingerprint!==f.pageFingerprint||!equal(canonicalFrame(m.coordinateFrame),f)||Object.keys(record(m.coordinateFrame)).length!==7||!equal(m.bounds,bounds)
  ||m.parserVersion!=='1.27.2.3'||!sealedSha(m.pngSha256)||!(bytes instanceof Uint8Array)||bytes.byteLength!==m.sizeBytes||bytes.byteLength<33||bytes.byteLength>6*1024*1024
  ||![m.pixelWidth,m.pixelHeight].every(n=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=1&&n<=960)||Number(m.pixelWidth)*Number(m.pixelHeight)>921600
  ||!finite(m.pixelsPerPagePoint)||m.pixelsPerPagePoint<=0||m.pixelsPerPagePoint>requestedDensity||!denseNumbers(m.renderBounds,4)
  ||!denseNumbers(m.imageToPage,6))return compareFail();
 const scale=m.pixelsPerPagePoint as number,extent=m.renderBounds as number[],matrix=m.imageToPage as number[],[l,b,r,t]=bounds,[a,offY,offX,d,e,g]=matrix,slack=1/scale+1e-5;
 if(!close(scale,Math.min(958/Math.max(r-l,t-b),requestedDensity))||!close(a,1/scale)||offY!==0||offX!==0||!close(d,-1/scale)
  ||!close(extent[0],e)||!close(extent[3],g)||!close(extent[2],e+Number(m.pixelWidth)/scale)||!close(extent[1],g-Number(m.pixelHeight)/scale)
  ||Math.abs(e*scale-Math.round(e*scale))>1e-4||Math.abs((f.height-g)*scale-Math.round((f.height-g)*scale))>1e-4
  ||extent[0]>l+1e-5||extent[1]>b+1e-5||extent[2]<r-1e-5||extent[3]<t-1e-5||l-extent[0]>slack||b-extent[1]>slack||extent[2]-r>slack||extent[3]-t>slack
  ||extent[0]<-slack||extent[1]<-slack||extent[2]>f.width+slack||extent[3]>f.height+slack)return compareFail();
 if(![137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n)||!equal([...bytes.slice(12,16)],[73,72,68,82]))return compareFail();
 const copied=new Uint8Array(bytes),header=new DataView(copied.buffer),width=Number(m.pixelWidth),height=Number(m.pixelHeight),pngSha256=String(m.pngSha256),actualBounds=[...extent];
 if(header.getUint32(8)!==13||header.getUint32(16)!==m.pixelWidth||header.getUint32(20)!==m.pixelHeight)return compareFail();
 const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',copied))].map(n=>n.toString(16).padStart(2,'0')).join('');
 if(digest!==pngSha256)return compareFail();
 return {url:URL.createObjectURL(new Blob([copied],{type:'image/png'})),width,height,bounds:actualBounds};
}
