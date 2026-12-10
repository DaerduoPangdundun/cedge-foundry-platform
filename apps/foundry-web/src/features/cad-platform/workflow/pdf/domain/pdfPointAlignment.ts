import type {PdfCompareFrame} from './pdfComparison';

export type PdfAlignmentPoint=[number,number];
export type PdfAlignmentPoints=(PdfAlignmentPoint|null)[][];
export type PdfPointAlignmentProof={
 schema:'pdf-point-alignment.v1';pageFingerprints:string[];points:PdfAlignmentPoints;matrix:number[];
 scale:number;rotationDegrees:number;baselines:number[];checkResidual:number|null;
};
export type PdfPointAlignmentFit={ready:true;proof:PdfPointAlignmentProof}|{ready:false;reason:'invalid_points'|'needs_points'|'incomplete_check'|'short_baseline'|'short_check'|'transform_limit'};
const prefix='Point alignment v1: ';
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
export function transformPdfAlignmentPoint(matrix:number[],point:PdfAlignmentPoint):PdfAlignmentPoint{
 return [matrix[0]*point[0]+matrix[2]*point[1]+matrix[4],matrix[1]*point[0]+matrix[3]*point[1]+matrix[5]];
}
/** Exactly two fitting pairs. The third pair is deliberately held out. */
export function fitPdfPointAlignment(frames:PdfCompareFrame[],points:PdfAlignmentPoints):PdfPointAlignmentFit{
 if(frames.length!==2||frames.some(frame=>!frame||frame.coordinateSystem!=='page-points-y-up'
  ||![frame.width,frame.height].every(n=>finite(n)&&n>0&&n<=1_000_000)||!/^[a-f0-9]{64}$/u.test(frame.pageFingerprint))
  ||!Array.isArray(points)||points.length!==2||points.some(group=>!Array.isArray(group)||group.length!==3))return {ready:false,reason:'invalid_points'};
 for(const [i,group] of points.entries())for(const point of group){
  if(point!==null&&(!Array.isArray(point)||point.length!==2||!point.every(finite)||point[0]<0||point[0]>frames[i].width||point[1]<0||point[1]>frames[i].height))return {ready:false,reason:'invalid_points'};
 }
 if(points.some(group=>group[0]===null||group[1]===null))return {ready:false,reason:'needs_points'};
 if((points[0][2]===null)!==(points[1][2]===null))return {ready:false,reason:'incomplete_check'};
 const [p,q]=points.map(group=>group.slice(0,2) as PdfAlignmentPoint[]);
 const u:[number,number]=[q[1][0]-q[0][0],q[1][1]-q[0][1]],v:[number,number]=[p[1][0]-p[0][0],p[1][1]-p[0][1]];
 const baselines=[Math.hypot(...v),Math.hypot(...u)];
 if(baselines.some((length,i)=>length<Math.max(10,Math.hypot(frames[i].width,frames[i].height)*.02)))return {ready:false,reason:'short_baseline'};
 for(const [i,group] of points.entries())if(group[2]&&group.slice(0,2).some(point=>Math.hypot(group[2]![0]-point![0],group[2]![1]-point![1])<Math.max(10,Math.hypot(frames[i].width,frames[i].height)*.02)))return {ready:false,reason:'short_check'};
 const denominator=u[0]*u[0]+u[1]*u[1],a=(u[0]*v[0]+u[1]*v[1])/denominator,b=(u[0]*v[1]-u[1]*v[0])/denominator;
 const matrix=[a,b,-b,a,p[0][0]-a*q[0][0]+b*q[0][1],p[0][1]-b*q[0][0]-a*q[0][1]];
 if(matrix.some((n,i)=>!finite(n)||Math.abs(n)>(i<4?1000:1_000_000))||a*a+b*b<1e-8)return {ready:false,reason:'transform_limit'};
 const check=points[1][2]?transformPdfAlignmentPoint(matrix,points[1][2]):null;
 const checkResidual=check&&points[0][2]?Math.hypot(check[0]-points[0][2][0],check[1]-points[0][2][1]):null;
 return {ready:true,proof:{schema:'pdf-point-alignment.v1',pageFingerprints:frames.map(frame=>frame.pageFingerprint),
  points:points.map(group=>group.map(point=>point?[...point] as PdfAlignmentPoint:null)),matrix,scale:Math.hypot(a,b),rotationDegrees:Math.atan2(b,a)*180/Math.PI,baselines,checkResidual}};
}
/** Page preview y-down -> canonical page y-up. Crop and stored rotation are already in the sealed page frame. */
export function pdfAlignmentPointFromPreview(x:number,y:number,frame:PdfCompareFrame):PdfAlignmentPoint|null{
 if(![x,y,frame.width,frame.height].every(finite)||x<0||y<0||x>frame.width||y>frame.height)return null;
 const round=(value:number,max:number)=>Math.min(max,Math.max(0,Math.round(value*1000)/1000));
 return [round(x,frame.width),round(frame.height-y,frame.height)];
}
export function pdfAlignmentSvgMatrix(matrix:number[],primaryHeight:number,secondaryHeight:number){
 const [a,b,c,d,tx,ty]=matrix;return [a,-b,-c,d,c*secondaryHeight+tx,primaryHeight-d*secondaryHeight-ty];
}
export function pdfPointAlignmentNote(proof:PdfPointAlignmentProof){
 const note=prefix+JSON.stringify({schema:proof.schema,pageFingerprints:proof.pageFingerprints,points:proof.points});
 if(note.length>1000)throw new Error('Point alignment evidence exceeds the review limit.');return note;
}
/** Saved notes are hints only; accept them only after re-fitting the current sealed frames and exact matrix. */
export function readSavedPdfPointAlignment(note:unknown,frames:PdfCompareFrame[],matrix:number[]):PdfPointAlignmentProof|null{
 if(typeof note!=='string'||note.length>1000||!note.startsWith(prefix))return null;
 try{
  const value=JSON.parse(note.slice(prefix.length));
  if(!value||typeof value!=='object'||Array.isArray(value)||!same(Object.keys(value).sort(),['pageFingerprints','points','schema'])
   ||value.schema!=='pdf-point-alignment.v1'||!same(value.pageFingerprints,frames.map(frame=>frame.pageFingerprint)))return null;
  const fit=fitPdfPointAlignment(frames,value.points);return fit.ready&&same(fit.proof.matrix,matrix)?fit.proof:null;
 }catch{return null;}
}
