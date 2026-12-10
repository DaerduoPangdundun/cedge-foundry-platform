import {cadDrawingValidatePoint,cadValidateDrawingEntity,type CadDrawingPoint} from './cadDrawingDocument';
import type {CadDrawingEllipseShape} from './cadDrawingGeometry';

/** A centre, an axis endpoint and a perpendicular half-width define a full ellipse. */
export function cadDrawingEllipseConstruction(center:CadDrawingPoint,axis:CadDrawingPoint,width:CadDrawingPoint):CadDrawingEllipseShape{
 const [c,a,w]=[center,axis,width].map(cadDrawingValidatePoint);
 const dx=a![0]-c![0],dy=a![1]-c![1],length=Math.hypot(dx,dy);
 if(length<=1e-9)throw Error('Ellipse axis must have positive length');
 const nx=dy===0?0:-dy/length,ny=dx===0?0:dx/length;
 const halfWidth=Math.abs((w![0]-c![0])*nx+(w![1]-c![1])*ny);
 if(halfWidth<=1e-9)throw Error('Ellipse perpendicular half-width must have positive length');
 const shape:CadDrawingEllipseShape={kind:'ellipse',frame:{origin:[0,0],anchor:c!,xAxis:[dx,dy],yAxis:[nx*halfWidth,ny*halfWidth]},center:[0,0],radius:1,startAngle:0,sweepAngle:Math.PI*2};
 cadValidateDrawingEntity({...shape,id:'ellipse-construction',layerId:'0'});
 return shape;
}
