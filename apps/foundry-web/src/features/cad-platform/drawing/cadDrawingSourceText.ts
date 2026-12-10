import {cadDisplayText} from '../../../shared/cad-preview/CadTextPresentation';
import {cadCreatePlacedSpatialPlaneWriter,type CadPlacedSpatialEntity} from '../../../shared/cad-preview/CadSpatialScene';
import {cadDrawingTextLocalBox,cadDrawingValidateTextGeometry,type CadDrawingTextGeometry} from './cadDrawingText';

type XYZ=[number,number,number];
export type CadDrawingSourceTextCandidate={kind:'sourceText';anchor:XYZ;plane:number;geometry:CadDrawingTextGeometry};
type Result={candidate:CadDrawingSourceTextCandidate}|{reason:'annotation'|'non_coplanar'|'degenerate'};

/** The admitted source scene supplies text content and its placed baseline.
 * Text is an annotation object and never supplies area or length evidence. */
export function cadDrawingSourceText(leaf:CadPlacedSpatialEntity,scale:number):Result {
 const primitive=leaf.entity[4];
 if(primitive[0]!=='G3'||primitive[4][0]!=='T')return {reason:'annotation'};
 const data=primitive[4];
 const numericValues=[data[1],data[2],data[4],...data.slice(5).filter(value=>value!==undefined)];
 if(typeof data[3]!=='string'||numericValues.some(value=>typeof value!=='number'||!Number.isFinite(value)))return {reason:'annotation'};
 const x=Number(data[1]),y=Number(data[2]),rotation=Number(data[5]??0);
 const referenceWidth=Number(data[9]??0),attachment=Number(data[10]??0);
 if(referenceWidth<0||!Number.isInteger(attachment)||attachment<0||attachment>9)return {reason:'annotation'};
 if(referenceWidth>0&&attachment===0)return {reason:'annotation'};
 const cosine=Math.cos(rotation),sine=Math.sin(rotation);
 const basisX=primitive[2],basisY=primitive[3];
 const baseline=basisX.map((value,index)=>value*cosine+basisY[index]!*sine) as XYZ;
 const vertical=basisX.map((value,index)=>-value*sine+basisY[index]!*cosine) as XYZ;
 const writer=leaf.createPlaneWriter?.([x,y])??cadCreatePlacedSpatialPlaneWriter(primitive,[x,y]);
 const point:number[]=[];
 writer(x,y,0,0,point,0);
 const anchor=point as XYZ,plane=anchor[2]*scale;
 if(anchor.length!==3||!anchor.every(Number.isFinite)||!Number.isFinite(plane))return {reason:'degenerate'};
 let geometry:CadDrawingTextGeometry;
 try {
  geometry=cadDrawingValidateTextGeometry({
   text:cadDisplayText(data[3]),anchor:[0,0],height:Number(data[4])*scale,
   xAxis:[baseline[0],baseline[1]],yAxis:[vertical[0],vertical[1]],
   ...(data[6]!==undefined?{horizontalAlign:Number(data[6])}:{}),
   ...(data[7]!==undefined?{verticalAlign:Number(data[7])}:{}),
   ...(data[8]!==undefined?{widthFactor:Number(data[8])}:{}),
   ...(referenceWidth>0?{referenceWidth:referenceWidth*scale}:{}),
   ...(attachment>0?{attachmentPoint:attachment}:{})
  });
 }catch{return {reason:'annotation'};}
 const [left,bottom,right,top]=cadDrawingTextLocalBox(geometry);
 for(const u of [left,right])for(const v of [bottom,top]) {
  const delta=baseline[2]*u+vertical[2]*v;
  if(!Number.isFinite(delta))return {reason:'degenerate'};
  if(Math.abs(delta)>1e-8)return {reason:'non_coplanar'};
 }
 return {candidate:{kind:'sourceText',anchor,plane,geometry}};
}
