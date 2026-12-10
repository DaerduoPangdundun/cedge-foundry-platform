import {cadDrawingLimits,cadDrawingValidatePoint,type CadDrawingPoint as Point} from './cadDrawingDocument';
import {cadDrawingPathEdge,type CadDrawingAnalyticEdge as Edge} from './cadDrawingPath';
import {cadDrawingArcContainsAngle} from './cadDrawingArc';
import {cadDrawingArcDistance} from './cadDrawingArcSnap';
import {cadDrawingCoordinateUlp} from './cadDrawingArcPrecision';
import type {CadDrawingEdgeSelectableEntity,CadDrawingResolvedEdgeSelection} from './cadDrawingEdgeSelection';
const NONE:CadDrawingResolvedEdgeSelection=Object.freeze({kind:'none'}),AMBIGUOUS:CadDrawingResolvedEdgeSelection=Object.freeze({kind:'ambiguous'});
type Measure={distance:number;error:number};
/** Error of subtracting received doubles. Sterbenz and subtracting zero are
 * exact; input coordinate spacing itself is not a user welding tolerance. */
function subtractionError(a:number,b:number,result:number){if(a===b||a===0||b===0||Math.sign(a)===Math.sign(b)&&Math.abs(a)>=Math.abs(b)/2&&Math.abs(a)<=2*Math.abs(b))return 0;return cadDrawingCoordinateUlp(result);}
function productError(a:number,b:number,result:number){return a===0||b===0||Math.abs(a)===1||Math.abs(b)===1?0:cadDrawingCoordinateUlp(result);}
function sumError(a:number,b:number,result:number){return a===0||b===0||a===-b?0:cadDrawingCoordinateUlp(result);}
function vector(a:Point,b:Point){const x=a[0]-b[0],y=a[1]-b[1];return{x,y,ex:subtractionError(a[0],b[0],x),ey:subtractionError(a[1],b[1],y)};}
function norm(v:ReturnType<typeof vector>):Measure{const distance=Math.hypot(v.x,v.y),error=Math.hypot(v.ex,v.ey)+(v.x===0||v.y===0?0:cadDrawingCoordinateUlp(distance));return{distance,error};}
function endpoint(a:Point,b:Point){return norm(vector(a,b));}
function segment(edge:Edge,p:Point):Measure{
 const v=vector(edge.end,edge.start),length=Math.hypot(v.x,v.y);if(!Number.isFinite(length)||length<=1e-9)throw Error('Invalid edge-pick segment');const q=vector(p,edge.start),ux=v.x/length,uy=v.y/length,along=q.x*ux+q.y*uy;
 if(along<=0)return endpoint(p,edge.start);if(along>=length)return endpoint(p,edge.end);
 const lengthError=Math.hypot(v.ex,v.ey)+(v.x===0||v.y===0?0:cadDrawingCoordinateUlp(length)),ex=v.x===0||v.y===0?0:v.ex/length+Math.abs(ux)*lengthError/length+cadDrawingCoordinateUlp(ux),ey=v.x===0||v.y===0?0:v.ey/length+Math.abs(uy)*lengthError/length+cadDrawingCoordinateUlp(uy),a=ux*q.y,b=uy*q.x,value=a-b;
 const error=Math.abs(ux)*q.ey+Math.abs(q.y)*ex+productError(ux,q.y,a)+Math.abs(uy)*q.ex+Math.abs(q.x)*ey+productError(uy,q.x,b)+sumError(a,-b,value);
 return{distance:Math.abs(value),error:4*error};
}
function measure(edge:Edge,p:Point,entity:CadDrawingEdgeSelectableEntity,index:number):Measure{
 if(!edge.arc)return segment(edge,p);if(p[0]===edge.start[0]&&p[1]===edge.start[1]||p[0]===edge.end[0]&&p[1]===edge.end[1])return{distance:0,error:0};
 const arc=edge.arc,angle=Math.atan2(p[1]-arc.center[1],p[0]-arc.center[0]);
 // Existing arc distance permits angular roundoff near an endpoint for snaps.
 // Picking must not turn that allowance into an extended finite arc: outside
 // the true signed interval the stored endpoints own the distance instead.
 if(!cadDrawingArcContainsAngle(arc,angle,0)){const a=endpoint(p,edge.start),b=endpoint(p,edge.end),distance=Math.min(a.distance,b.distance),lower=Math.min(a.distance-a.error,b.distance-b.error),upper=Math.min(a.distance+a.error,b.distance+b.error);return{distance,error:Math.max(distance-lower,upper-distance)};}
 const radial=norm(vector(p,arc.center)),distance=cadDrawingArcDistance({kind:'arc',id:`${entity.id}:edge:${index}`,layerId:entity.layerId,...arc},p),error=radial.error+subtractionError(radial.distance,arc.radius,radial.distance-arc.radius);
 return{distance,error:4*error};
}
/** Pick only a unique nearest ORIGINAL analytic edge. Invalid arguments throw.
 * Near ties, or an uncertain hit exactly at the distance limit, are ambiguous.
 * Errors propagate local floating arithmetic; no absolute epsilon or maximum
 * world-coordinate spacing erases narrow gaps. No scene/entity selection occurs. */
export function cadDrawingPickEntityEdge(entity:CadDrawingEdgeSelectableEntity,point:Point,maximumDistance:number):CadDrawingResolvedEdgeSelection{
 if(!Array.isArray(point)||point.length!==2||![0,1].every(i=>Object.hasOwn(point,i)&&typeof point[i]==='number'&&Number.isFinite(point[i]))||typeof maximumDistance!=='number'||!Number.isFinite(maximumDistance)||maximumDistance<0)throw Error('Edge picking requires a finite point and nonnegative finite distance');
 if(!entity||!['line','polyline','path'].includes(entity.kind))throw Error('Edge picking requires a line, polyline or analytic path');
 if(entity.kind!=='line'&&(!Array.isArray(entity.points)||entity.points.length<2||entity.points.length>cadDrawingLimits.vertices||typeof entity.closed!=='boolean'))throw Error('Invalid edge-pick path');
 const count=entity.kind==='line'?1:entity.points.length-(entity.closed?0:1);let best:{index:number;distance:number;error:number}|undefined,first:{index:number;lower:number}|undefined,second:{index:number;lower:number}|undefined;
 for(let index=0;index<count;index++){
  const edge:Edge=entity.kind==='path'?cadDrawingPathEdge(entity,index):entity.kind==='line'?{start:cadDrawingValidatePoint(entity.start),end:cadDrawingValidatePoint(entity.end)}:{start:cadDrawingValidatePoint(entity.points[index]),end:cadDrawingValidatePoint(entity.points[(index+1)%entity.points.length])};
  const m=measure(edge,point,entity,index);if(Number.isNaN(m.distance)||Number.isNaN(m.error)||m.error<0)throw Error('Edge distance cannot be represented');if(!Number.isFinite(m.distance))continue;
  const lower=Math.max(0,m.distance-m.error);if(lower>maximumDistance)continue;
  if(!first||lower<first.lower){second=first;first={index,lower};}else if(!second||lower<second.lower)second={index,lower};
  if(!best||m.distance<best.distance)best={index,...m};
 }
 if(!best)return NONE;
 const upper=best.distance+best.error,other=first?.index===best.index?second:first;
 if(best.distance>maximumDistance||best.error>0&&upper>maximumDistance||other&&other.lower<=upper)return AMBIGUOUS;
 return Object.freeze({kind:'edge',edgeIndex:best.index});
}
