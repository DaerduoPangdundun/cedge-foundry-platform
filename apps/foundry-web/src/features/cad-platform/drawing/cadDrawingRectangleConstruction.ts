import {cadDrawingValidatePoint,type CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingCreateEntity,type CadDrawingShape} from './cadDrawingGeometry';

export type CadDrawingRectangleMode='corners'|'center'|'three-point';

export function cadDrawingRectangleConstruction(mode:CadDrawingRectangleMode,controls:readonly CadDrawingPoint[]):CadDrawingShape{
 if(!['corners','center','three-point'].includes(mode)||controls.length!==(mode==='three-point'?3:2))throw Error('Incomplete rectangle construction');
 const points=Array.from(controls,cadDrawingValidatePoint),first=points[0]!,second=points[1]!;
 let shape:CadDrawingShape;
 if(mode==='three-point'){
  const dx=second[0]-first[0],dy=second[1]-first[1],length=Math.hypot(dx,dy);
  if(length<=1e-9)throw Error('Rectangle first edge must have positive length');
  const nx=-dy/length,ny=dx/length,third=points[2]!;
  const width=(third[0]-first[0])*nx+(third[1]-first[1])*ny;
  if(Math.abs(width)<=1e-9)throw Error('Rectangle perpendicular width must have positive length');
  const offset:CadDrawingPoint=[nx*width,ny*width];
  shape={kind:'polyline',closed:true,points:[first,second,[second[0]+offset[0],second[1]+offset[1]],[first[0]+offset[0],first[1]+offset[1]]]};
 }else{
  const opposite:CadDrawingPoint=mode==='center'?[first[0]-(second[0]-first[0]),first[1]-(second[1]-first[1])]:first;
  if(Math.min(Math.abs(second[0]-opposite[0]),Math.abs(second[1]-opposite[1]))<=1e-9)throw Error('Rectangle sides must have positive length');
  shape={kind:'rectangle',points:[opposite,second]};
 }
 cadDrawingCreateEntity(shape,{id:'rectangle-construction',layerId:'0'});
 return shape;
}
