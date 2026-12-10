import type {CadDraftAnnotation} from './cadDraftAnnotations';
import {cadAlignedDimensionGeometry,type CadDraftAlignedDimension} from './cadDraftDxfDimensions';
import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
const textWidth=(text:string,height:number)=>Array.from(text).reduce((sum,c)=>sum+height*(c.codePointAt(0)!>=0x2e80?1.1:/[MW]/u.test(c)?1.1:/[mw]/u.test(c)?.95:/\s/u.test(c)?.5:.75),0);

/** View bounds only: authored positions and exported geometry are never changed. */
export function cadDraftAnnotationFitPoints(annotations:readonly CadDraftAnnotation[],dimensions:readonly CadDraftAlignedDimension[]):CadSketchPoint[]{
 const points:CadSketchPoint[]=[];
 for(const dimension of dimensions){
  try{const {a,b,midpoint,height,length}=cadAlignedDimensionGeometry(dimension),half=textWidth(`${Number(length.toPrecision(12))} m`,height)/2;points.push([...dimension.start],[...dimension.end],[...a],[...b]);for(const x of [-half,half])for(const y of [-height*.3,height])points.push([midpoint[0]+x,midpoint[1]+y]);}catch{/* Invalid transient dimensions cannot prevent framing accepted geometry. */}
 }
 for(const note of annotations){
  if(!note.position.every(Number.isFinite)||!Number.isFinite(note.height)||note.height<=0||!Number.isFinite(note.rotationDegrees))continue;
  points.push([...note.position]);
  // Automatic notes are placed within the screen by the label layout. Reserve
  // model-space text extents only for authored notes, including rotated text.
  if(note.layer==='CEDGE_QUANTITY_LABEL'&&note.id.startsWith('cad-auto-'))continue;
  const lines=note.text.split(/\r?\n/u),width=Math.max(note.kind==='mtext'?note.width??0:0,...lines.map(line=>textWidth(line,note.height))),bottom=-note.height*((lines.length-1)*1.2+.3),top=note.height,r=note.rotationDegrees*Math.PI/180,c=Math.cos(r),s=Math.sin(r);
  for(const [x,y] of [[0,bottom],[width,bottom],[0,top],[width,top]])points.push([note.position[0]+x!*c-y!*s,note.position[1]+x!*s+y!*c]);
 }
 return points.filter(point=>point.every(Number.isFinite));
}
