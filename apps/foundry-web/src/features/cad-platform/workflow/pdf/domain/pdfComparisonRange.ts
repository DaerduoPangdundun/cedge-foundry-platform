import {compareFrame,sealedSha,type PdfCompareSide,type PdfCompareFrame} from './pdfComparison';

export type PdfComparisonBounds = [number,number,number,number];
export type PdfComparisonRange = {sourceKey:string;scope:'page_overview'|'selected_region';bounds:PdfComparisonBounds|null};
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const dense=(value:unknown,length:number):value is number[]=>Array.isArray(value)&&value.length===length&&Array.from({length},(_,i)=>i).every(i=>Object.hasOwn(value,i)&&finite(value[i]));
export class PdfComparisonRangeError extends Error {constructor(){super('Apply a valid comparison range for the current source pages.');}}
export function validPdfComparisonBounds(value:unknown,frame:Pick<PdfCompareFrame,'width'|'height'>):value is PdfComparisonBounds {
 return dense(value,4)&&finite(frame.width)&&finite(frame.height)&&frame.width>0&&frame.height>0&&value[0]>=0&&value[1]>=0&&value[2]<=frame.width&&value[3]<=frame.height&&value[0]<value[2]&&value[1]<value[3];
}
/** Range identity depends on both canonical sources, never transient preview or index URLs. */
export function pdfComparisonRangeSourceKey(sides:PdfCompareSide[]):string|null {
 if(!Array.isArray(sides)||sides.length!==2||!Object.hasOwn(sides,0)||!Object.hasOwn(sides,1))return null;
 try{return JSON.stringify(sides.map(side=>{const frame=compareFrame(side.frame);
  if(!side.file||typeof side.file.resourceId!=='string'||!side.file.resourceId||typeof side.file.fileId!=='string'||!side.file.fileId||!sealedSha(side.file.sha256)||side.number!==frame.pageNumber||!dense(frame.cropBox,4))throw new PdfComparisonRangeError();
  return [side.file.resourceId,side.file.fileId,side.file.sha256,side.number,frame.coordinateSystem,frame.width,frame.height,frame.rotation,frame.cropBox,frame.pageFingerprint];
 }));}catch{return null;}
}
export function makePdfComparisonRange(sides:PdfCompareSide[],bounds:unknown=null):PdfComparisonRange {
 const sourceKey=pdfComparisonRangeSourceKey(sides);if(!sourceKey||bounds!==null&&!validPdfComparisonBounds(bounds,sides[0].frame))throw new PdfComparisonRangeError();
 return {sourceKey,scope:bounds===null?'page_overview':'selected_region',bounds:bounds===null?null:[...bounds as PdfComparisonBounds]};
}
export function pdfComparisonRangeReady(value:PdfComparisonRange|null,sides:PdfCompareSide[]):boolean {
 const sourceKey=pdfComparisonRangeSourceKey(sides);return !!value&&sourceKey!==null&&value.sourceKey===sourceKey&&(value.scope==='page_overview'?value.bounds===null:value.scope==='selected_region'&&validPdfComparisonBounds(value.bounds,sides[0].frame));
}
export function pdfComparisonRangeBounds(value:PdfComparisonRange|null,sides:PdfCompareSide[]):PdfComparisonBounds|undefined {
 if(!pdfComparisonRangeReady(value,sides))throw new PdfComparisonRangeError();return value!.scope==='selected_region'?[...value!.bounds!]:undefined;
}
export function readSavedPdfComparisonRange(value:unknown,sides:PdfCompareSide[]):PdfComparisonRange {
 const c=value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
 if(!Object.hasOwn(c,'renderScope')||!Object.hasOwn(c,'requestedBounds'))throw new PdfComparisonRangeError();
 if(!pdfComparisonRangeSourceKey(sides))throw new PdfComparisonRangeError();
 if(c.renderScope==='selected_region'&&validPdfComparisonBounds(c.requestedBounds,sides[0].frame))return makePdfComparisonRange(sides,c.requestedBounds);
 if(c.renderScope==='page_overview'&&sides.length===2&&dense(c.requestedBounds,4)&&c.requestedBounds.every((n,i)=>n===[0,0,sides[0].frame.width,sides[0].frame.height][i]))return makePdfComparisonRange(sides);
 throw new PdfComparisonRangeError();
}
/** Both inputs are sealed canonical page points. Raster/display rectangles are never accepted here. */
export function pdfComparisonDetailBounds(region:unknown,coverage:unknown,frame:Pick<PdfCompareFrame,'width'|'height'>):PdfComparisonBounds|null {
 if(!dense(region,4)||!dense(coverage,4)||!finite(frame.width)||!finite(frame.height)||frame.width<=0||frame.height<=0||region[0]>=region[2]||region[1]>=region[3]||coverage[0]>=coverage[2]||coverage[1]>=coverage[3]||region[0]<coverage[0]||region[1]<coverage[1]||region[2]>coverage[2]||region[3]>coverage[3])return null;
 const allowed:[number,number,number,number]=[Math.max(0,coverage[0]),Math.max(0,coverage[1]),Math.min(frame.width,coverage[2]),Math.min(frame.height,coverage[3])];
 if(allowed[0]>=allowed[2]||allowed[1]>=allowed[3])return null;
 const clipped:PdfComparisonBounds=[Math.max(allowed[0],region[0]),Math.max(allowed[1],region[1]),Math.min(allowed[2],region[2]),Math.min(allowed[3],region[3])];
 if(clipped[0]>=clipped[2]||clipped[1]>=clipped[3])return null;
 const context=Math.max(2,Math.min(12,Math.max(clipped[2]-clipped[0],clipped[3]-clipped[1])*.15));
 const bounds:PdfComparisonBounds=[Math.max(allowed[0],clipped[0]-context),Math.max(allowed[1],clipped[1]-context),Math.min(allowed[2],clipped[2]+context),Math.min(allowed[3],clipped[3]+context)];
 return validPdfComparisonBounds(bounds,frame)?bounds:null;
}
export function pdfComparisonRangeFromPoints(a:unknown,b:unknown,frame:Pick<PdfCompareFrame,'width'|'height'>):PdfComparisonBounds|null {
 if(!dense(a,2)||!dense(b,2))return null;
 const bounds=[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])];return validPdfComparisonBounds(bounds,frame)?bounds:null;
}
export function pdfComparisonRangePoint(x:number,y:number,frame:Pick<PdfCompareFrame,'width'|'height'>,clamp=false):[number,number]|null {
 if(![x,y,frame.width,frame.height].every(finite)||frame.width<=0||frame.height<=0||!clamp&&(x<0||y<0||x>frame.width||y>frame.height))return null;
 return [Math.max(0,Math.min(frame.width,x)),frame.height-Math.max(0,Math.min(frame.height,y))];
}
