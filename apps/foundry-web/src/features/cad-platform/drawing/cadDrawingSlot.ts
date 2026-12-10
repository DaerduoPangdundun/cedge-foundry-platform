import {cadDrawingValidatePoint,cadValidateDrawingEntity,type CadDrawingPoint as Point} from './cadDrawingDocument';
import type {CadDrawingPathShape} from './cadDrawingGeometry';
import {cadDrawingPathEdge} from './cadDrawingPath';
import {cadDrawingArcRoundoffEnvelope,CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR} from './cadDrawingArcPrecision';
import {cadDrawingNormalizeAngle,type CadDrawingArcGeometry} from './cadDrawingArc';
const fail=(message:string):never=>{throw Error('Cannot create slot: '+message);};
const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
/** A and B are semicircle centres; width is the FULL slot width. The two
 * straight edges and two semicircular caps remain one CCW analytic path. */
export function cadDrawingSlotShape(first:Point,second:Point,width:number):CadDrawingPathShape{
 const a=cadDrawingValidatePoint(first),b=cadDrawingValidatePoint(second),dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
 if(!Number.isFinite(length)||length<=1e-9)fail('two distinct cap centres must be farther than 1e-9 metres');
 if(typeof width!=='number'||!Number.isFinite(width)||width/2<=1e-9)fail('full width must be finite and its radius must exceed 1e-9 metres');
 const radius=width/2,normal:Point=[-dy/length,dx/length],offset:Point=[normal[0]*radius,normal[1]*radius],points:Point[]=[[a[0]-offset[0],a[1]-offset[1]],[b[0]-offset[0],b[1]-offset[1]],[b[0]+offset[0],b[1]+offset[1]],[a[0]+offset[0],a[1]+offset[1]]];
 // Offsetting both ends must preserve the original centreline vector too.
 // At a floating binade boundary a tiny centre spacing plus a large width can
 // round the two translated ends differently and destroy cap tangency.
 for(const [start,end] of [[points[0]!,points[1]!],[points[3]!,points[2]!]] as const)if(Math.hypot((end[0]-start[0])-dx,(end[1]-start[1])-dy)>CAD_DRAWING_ARC_MAX_RELATIVE_RECONSTRUCTION_ERROR*length)fail('straight side cannot preserve the cap-centre spacing within coordinate precision');
 const path=cadValidateDrawingEntity({id:'slot-validation',layerId:'0',kind:'path',points,bulges:[0,1,0,1],closed:true});if(path.kind!=='path')return fail('analytic path admission failed');
 for(const [index,center,sign] of [[1,b,-1],[3,a,1]] as const){const edge=cadDrawingPathEdge(path,index),actual=edge.arc!,expected:CadDrawingArcGeometry={center,radius,startAngle:cadDrawingNormalizeAngle(Math.atan2(sign*normal[1],sign*normal[0])),sweepAngle:Math.PI},bound=cadDrawingArcRoundoffEnvelope([expected,actual],[edge.start,edge.end]);
  if(!bound||distance(actual.center,center)>bound||Math.abs(actual.radius-radius)>bound||actual.sweepAngle!==Math.PI)fail('semicircle support cannot preserve the requested centre and radius within coordinate precision');
 }
 return{kind:'path',points:path.points.map(point=>[...point] as Point),bulges:[0,1,0,1],closed:true};
}
/** Exact determinant of received doubles avoids subtracting two enormous,
 * nearly equal products for a distant third control point. Only its scalar
 * magnitude is rounded; there is no fitting, sampling or geometric tolerance. */
function exactDeterminant(a:Point,b:Point,p:Point):number{
 const view=new DataView(new ArrayBuffer(8)),parts=[...a,...b,...p].map(value=>{view.setFloat64(0,value,false);const hi=view.getUint32(0,false),lo=view.getUint32(4,false),exponent=(hi>>>20)&2047;let m=(BigInt(hi&1048575)<<32n)|BigInt(lo);if(exponent)m|=1n<<52n;if(hi>>>31)m=-m;return{m,e:exponent?exponent-1075:-1074};}),nonzero=parts.filter(value=>value.m!==0n);
 if(!nonzero.length)return 0;const base=Math.min(...nonzero.map(value=>value.e)),values=parts.map(value=>value.m===0n?0n:value.m<<BigInt(value.e-base)),[ax,ay,bx,by,px,py]=values as [bigint,bigint,bigint,bigint,bigint,bigint];let value=(bx-ax)*(py-ay)-(by-ay)*(px-ax);if(value===0n)return 0;const sign=value<0n?-1:1;if(value<0n)value=-value;
 const bits=value.toString(2).length,shift=Math.max(0,bits-53);let mantissa=value>>BigInt(shift);if(shift){const remainder=value-(mantissa<<BigInt(shift)),half=1n<<BigInt(shift-1);if(remainder>half||remainder===half&&(mantissa&1n)===1n)mantissa++;}
 return sign*Number(mantissa)*2**(2*base+shift);
}
/** Third point sets perpendicular distance to the infinite A-B centreline.
 * Its longitudinal displacement from either cap centre is irrelevant. */
export function cadDrawingSlotShapeFromPoint(first:Point,second:Point,sidePoint:Point):CadDrawingPathShape{
 const a=cadDrawingValidatePoint(first),b=cadDrawingValidatePoint(second);if(!Array.isArray(sidePoint)||sidePoint.length!==2||![0,1].every(index=>Object.hasOwn(sidePoint,index)&&typeof sidePoint[index]==='number'&&Number.isFinite(sidePoint[index])))fail('side control point must be a finite XY tuple');
 const length=distance(a,b);if(!Number.isFinite(length)||length<=1e-9)fail('two distinct cap centres must be farther than 1e-9 metres');const width=2*Math.abs(exactDeterminant(a,b,sidePoint))/length;if(!Number.isFinite(width))fail('perpendicular full width is not representable');return cadDrawingSlotShape(a,b,width);
}
