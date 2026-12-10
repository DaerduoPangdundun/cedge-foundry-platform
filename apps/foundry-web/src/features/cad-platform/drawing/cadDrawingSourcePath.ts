import {cadDrawingLimits,cadValidateDrawingEntity,type CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingArcContainsAngle,cadDrawingNormalizeAngle} from './cadDrawingArc';

type XYZ=readonly[number,number,number];
type UV=readonly[number,number];
export type CadDrawingSourcePathProjectionInput={
 points:readonly UV[];bulges:readonly number[];closed:boolean;constantWidth?:number;
 /** Placed OCS basis in source units. The writer must use this same frame. */
 frame:{x:XYZ;y:XYZ};
 /** Caller-owned, numerically anchored G3 placed writer; returns raw XYZ. */
 write:(x:number,y:number)=>XYZ;
 scaleToMetres:number;originRaw:XYZ;
};
export type CadDrawingProjectedSourcePath={kind:'path';points:CadDrawingPoint[];bulges:number[];closed:boolean;constantWidth?:number}|{kind:'polyline';points:CadDrawingPoint[];closed:boolean};
export type CadDrawingSourcePathProjectionReason='invalid_geometry'|'degenerate'|'non_coplanar'|'non_uniform_curve'|'numeric_range'|'budget_exceeded';
export type CadDrawingSourcePathProjectionResult={ok:true;shape:CadDrawingProjectedSourcePath}|{ok:false;reason:CadDrawingSourcePathProjectionReason;message:string};
const EPS=Number.EPSILON,PLANE_TOLERANCE_METRES=1e-8;
const reject=(reason:CadDrawingSourcePathProjectionReason,message:string):CadDrawingSourcePathProjectionResult=>({ok:false,reason,message});
const finiteTuple=(value:unknown,length:number):value is number[]=>Array.isArray(value)&&value.length===length&&Array.from({length},(_,i)=>i).every(i=>Object.hasOwn(value,i)&&typeof value[i]==='number'&&Number.isFinite(value[i]));
/** Multiply a source length, placed basis and unit scale without avoidable
 * intermediate over/underflow. Unit scale occurs exactly once. */
function product(a:number,b:number,c:number){const terms=[a,b,c].sort((x,y)=>Math.abs(x)-Math.abs(y));return(terms[0]!*terms[2]!)*terms[1]!;}

/** Project an authoritative local OCS path, never a display tessellation.
 * Provider admission owns geometryJson identity/width/elevation/extrusion and
 * removal of the unused FINAL open-vertex bulge. Here bulges must have exactly
 * N-1 (open) or N (closed) entries; extra values are never silently discarded.
 * No IDs, source claims, I/O or source document mutation are performed. */
export function cadDrawingProjectSourcePath(input:CadDrawingSourcePathProjectionInput):CadDrawingSourcePathProjectionResult{
 if(!input||!Array.isArray(input.points)||!Array.isArray(input.bulges)||typeof input.closed!=='boolean'||!input.frame||!finiteTuple(input.frame.x,3)||!finiteTuple(input.frame.y,3)||typeof input.write!=='function'||!finiteTuple(input.originRaw,3)||!Number.isFinite(input.scaleToMetres)||input.scaleToMetres<=0)return reject('invalid_geometry','Source path projection requires finite points, frame, origin and a positive unit scale');
 const {points,bulges,closed,frame,write,scaleToMetres:scale,originRaw}=input,count=points.length,edgeCount=count-(closed?0:1);
 if(count>cadDrawingLimits.vertices)return reject('budget_exceeded','Source path exceeds the drawing vertex budget');
 if(count<2||bulges.length!==edgeCount||Array.from(points).some(point=>!finiteTuple(point,2))||Array.from(bulges).some(bulge=>typeof bulge!=='number'||!Number.isFinite(bulge)))return reject('invalid_geometry','Source points and edge bulges must be finite and have exact matching counts');
 if(input.constantWidth!==undefined&&(!Number.isFinite(input.constantWidth)||input.constantWidth<0))return reject('invalid_geometry','Source width must be finite and nonnegative');
 const curved=bulges.some(bulge=>bulge!==0),wide=(input.constantWidth??0)>0;
 let constantWidth:number|undefined;
 if(closed&&count===2&&!curved)return reject('degenerate','A two-point closed contour needs actual circular curvature');
 let orientation=1;
 if(curved||wide){
  const lx=Math.hypot(...frame.x),ly=Math.hypot(...frame.y);if(!Number.isFinite(lx)||!Number.isFinite(ly)||lx===0||ly===0)return reject('degenerate','A circular or wide path needs a nondegenerate placed frame');
  if(Math.abs(frame.x[2])>lx*EPS*128||Math.abs(frame.y[2])>ly*EPS*128)return reject('non_coplanar','Circular or wide source OCS leaves the selected XY drawing plane');
  const dot=frame.x.reduce((sum,value,i)=>sum+value/lx*(frame.y[i]!/ly),0);if(Math.abs(lx-ly)>Math.max(lx,ly)*EPS*128||Math.abs(dot)>EPS*128)return reject('non_uniform_curve','A circular or wide source path requires an orthogonal, equal-scale placed frame');
  orientation=Math.sign(frame.x[0]/lx*(frame.y[1]/ly)-frame.x[1]/lx*(frame.y[0]/ly));if(!orientation)return reject('degenerate','Source projection has no XY orientation');
  if(wide){constantWidth=product(input.constantWidth!,lx,scale);if(!Number.isFinite(constantWidth)||constantWidth<=0)return reject('numeric_range','Placed source width cannot be represented');}
 }
 const mapped:CadDrawingPoint[]=[],raw:XYZ[]=[];
 for(const point of points){let value:XYZ;try{value=write(point[0],point[1]);}catch{return reject('numeric_range','Source path writer could not represent a placed point');}if(!finiteTuple(value,3))return reject('numeric_range','Placed source points must be finite XYZ coordinates');raw.push([value[0],value[1],value[2]]);
  const local:CadDrawingPoint=[(value[0]-originRaw[0])*scale,(value[1]-originRaw[1])*scale],z=(value[2]-originRaw[2])*scale;
  if(!local.every(Number.isFinite)||!Number.isFinite(z)||local.some(value=>Math.abs(value)>cadDrawingLimits.coordinate))return reject('numeric_range','Projected source path exceeds the drawing coordinate range');
  if(Math.abs(z)>PLANE_TOLERANCE_METRES)return reject('non_coplanar','Placed source vertices do not lie in the selected drawing plane');mapped.push(local);
 }
 // Endpoints alone are insufficient: a tilted arc can leave the plane and
 // return at its other endpoint. Evaluate its full analytic Z sinusoid extrema.
 if(curved)for(let index=0;index<edgeCount;index++){
  const bulge=bulges[index]!;if(bulge===0)continue;const a=points[index]!,b=points[(index+1)%count]!,dx=b[0]-a[0],dy=b[1]-a[1],factor=(1/bulge-bulge)/4,cx=dx/2-dy*factor,cy=dy/2+dx*factor,radius=Math.hypot(cx,cy),sweepAngle=4*Math.atan(bulge);
  if(![cx,cy,radius,sweepAngle].every(Number.isFinite)||radius<=0||Math.abs(sweepAngle)>=2*Math.PI)return reject('degenerate','Source bulge cannot represent a finite non-full-turn arc');
  const startAngle=cadDrawingNormalizeAngle(Math.atan2(-cy,-cx));
  const derivative=cadDrawingNormalizeAngle(Math.atan2(frame.y[2],frame.x[2])),angles=[startAngle,startAngle+sweepAngle];for(const angle of [derivative,cadDrawingNormalizeAngle(derivative+Math.PI)])if(cadDrawingArcContainsAngle({center:[0,0],radius:1,startAngle,sweepAngle},angle,0))angles.push(angle);
  const anchorZ=(raw[index]![2]-originRaw[2])*scale;for(const angle of angles){const z=anchorZ+product(radius,frame.x[2]*(Math.cos(angle)-Math.cos(startAngle))+frame.y[2]*(Math.sin(angle)-Math.sin(startAngle)),scale);if(!Number.isFinite(z))return reject('numeric_range','Source arc plane extent cannot be represented');if(Math.abs(z)>PLANE_TOLERANCE_METRES)return reject('non_coplanar','The true swept source arc leaves the selected drawing plane');}
 }
 const shape:CadDrawingProjectedSourcePath=curved||wide?{kind:'path',points:mapped,bulges:bulges.map(value=>value===0?0:value*orientation),closed,...(constantWidth!==undefined?{constantWidth}:{})}:{kind:'polyline',points:mapped,closed};
 try{cadValidateDrawingEntity({id:'projection-validation',layerId:'0',...shape});}catch(error){const message=error instanceof Error?error.message:'Invalid projected path';return reject(/bounds|coordinate|precision|represent|overflow|range/i.test(message)?'numeric_range':'degenerate',message);}
 return{ok:true,shape};
}
