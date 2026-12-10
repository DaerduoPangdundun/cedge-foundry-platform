import type {CadDraftCircleMode} from '../drafting/cadDraftCircleConstruction';
import {cadDrawingArcFromThreePoints} from './cadDrawingArc';
import {cadDrawingValidatePoint,cadValidateDrawingEntity,type CadDrawingPoint} from './cadDrawingDocument';

/** Construct one analytic drawing circle using the drawing's existing precision
 * and full-circle bounds, including circles smaller than one millimetre. */
export function cadDrawingCircleConstruction(mode:CadDraftCircleMode,points:readonly CadDrawingPoint[]){
 if(!['radius','diameter','three-point'].includes(mode))throw Error('Invalid circle construction mode');
 if(points.length!==(mode==='three-point'?3:2))throw Error('Incomplete circle construction');
 const controls=Array.from(points,cadDrawingValidatePoint);
 const first=controls[0]!,second=controls[1]!;
 let center:CadDrawingPoint=first,edge:CadDrawingPoint=second;
 if(mode==='diameter')center=[first[0]+(second[0]-first[0])/2,first[1]+(second[1]-first[1])/2];
 if(mode==='three-point'){
  center=cadDrawingArcFromThreePoints(first,second,controls[2]!).center;
  edge=first;
 }
 const radius=Math.hypot(edge[0]-center[0],edge[1]-center[1]);
 cadValidateDrawingEntity({id:'circle-construction',layerId:'0',kind:'circle',center,radius});
 return {center,radius,shape:{kind:'circle' as const,points:[center,edge] as [CadDrawingPoint,CadDrawingPoint]}};
}
