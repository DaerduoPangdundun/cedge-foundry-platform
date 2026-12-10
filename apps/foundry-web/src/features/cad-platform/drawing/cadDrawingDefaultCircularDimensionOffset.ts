import {cadDrawingValidateArcGeometry} from './cadDrawingArc';
import {cadDrawingLimits,type CadDrawingEntity} from './cadDrawingDocument';
type Circle=Extract<CadDrawingEntity,{kind:'circle'}>;
type Arc=Extract<CadDrawingEntity,{kind:'arc'}>;
export type CadDrawingCircularDimensionScale=Pick<Circle,'kind'|'radius'>|Pick<Arc,'kind'|'radius'|'startAngle'|'sweepAngle'>;
/** New-annotation UI spacing only. This dimensionless ratio is not a drafting
 * standard. Position, world origin and display units are deliberately absent.
 * Existing persisted offsets remain authoritative and never call this helper. */
export function cadDrawingDefaultCircularDimensionOffset(target:CadDrawingCircularDimensionScale):number{
 if(!target||target.kind!=='circle'&&target.kind!=='arc'||!Number.isFinite(target.radius)||target.radius<=1e-9)throw Error('Cannot choose a circular annotation offset from invalid geometry');
 const radius=target.radius;let span=radius*2;
 if(target.kind==='arc'){
  const arc=cadDrawingValidateArcGeometry({center:[0,0],radius,startAngle:target.startAngle,sweepAngle:target.sweepAngle}),start=arc.startAngle,end=start+arc.sweepAngle;
  // Analytic extrema expressed relative to the arc start. Half-angle deltas
  // avoid subtracting nearby world coordinates or nearly equal R*cos values.
  let minX=0,maxX=0,minY=0,maxY=0;
  const include=(delta:number)=>{const scale=2*radius*Math.sin(delta/2),middle=start+delta/2,x=-scale*Math.sin(middle),y=scale*Math.cos(middle);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);};
  include(arc.sweepAngle);
  for(let quadrant=-4;quadrant<=8;quadrant++){const angle=quadrant*Math.PI/2;if(angle>Math.min(start,end)&&angle<Math.max(start,end))include(angle-start);}
  span=Math.max(maxX-minX,maxY-minY);
 }
 const offset=.15*Math.min(radius,span);
 if(!Number.isFinite(offset)||offset<=0||offset>cadDrawingLimits.coordinate)throw Error('Cannot represent a valid scale-relative circular annotation offset');
 return offset;
}
