import {cadDraftFit,type CadDraftPath,type CadDraftView,type CadDraftFitInsets} from './cadDraftGeometry';
import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
export function cadDraftSelectionFrame(paths:readonly CadDraftPath[],ids:readonly string[],width:number,height:number,options:{insets?:CadDraftFitInsets;extraPoints?:readonly CadSketchPoint[];edit?:{componentId:string;mode:'vertex'|'edge';indices:readonly number[];edges?:readonly number[]}}={}):CadDraftView|undefined{
 const selected=new Set(ids),chosen=paths.filter(path=>selected.has(path.component.id));
 if(!selected.size||selected.size!==ids.length||chosen.length!==selected.size||chosen.some(path=>!path.footprint.length||path.footprint.some(point=>point.some(value=>!Number.isFinite(value))))||options.extraPoints?.some(point=>point.some(value=>!Number.isFinite(value))))return;
 if(options.edit){
  const edit=options.edit,path=chosen[0];if(chosen.length!==1||path?.component.id!==edit.componentId||path.component.kind!=='profile_extrusion')return;
  const count=path.outline.length,edges=edit.edges??[];
  if(edit.mode==='edge'&&edges.some(index=>!Number.isInteger(index)||index<0||index>=count))return;
  const indices=edit.mode==='edge'?[...new Set(edges.flatMap(index=>[index,(index+1)%count]))]:edit.indices;
  if(!indices.length||indices.some(index=>!Number.isInteger(index)||index<0||index>=count))return;
  return cadDraftFit([],width,height,options.insets,indices.map(index=>path.outline[index]!));
 }
 return cadDraftFit(chosen,width,height,options.insets,options.extraPoints);
}
