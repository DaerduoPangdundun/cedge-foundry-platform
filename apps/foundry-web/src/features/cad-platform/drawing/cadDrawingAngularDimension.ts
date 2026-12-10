import {cadDrawingPathEdge} from './cadDrawingPath';
import {cadDrawingValidatePoint,type CadDrawingDimension,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint} from './cadDrawingDocument';
export type CadDrawingAngularGeometry={center:CadDrawingPoint;rayStart:CadDrawingPoint;rayEnd:CadDrawingPoint;radius:number;startAngle:number;sweepAngle:number;valueRad:number;valueDegrees:number;arcStart:CadDrawingPoint;arcEnd:CadDrawingPoint;labelPoint:CadDrawingPoint;textAngle:number;bounds:{min:CadDrawingPoint;max:CadDrawingPoint}};
const TAU=2*Math.PI;
const normalize=(a:number)=>{const r=a%TAU,n=r<0?r+TAU:r;return n===0||n>=TAU?0:n;};
/** Pure corner geometry, also used by schema admission: no document validation here.
 * Rays are prev-corner and next-corner. Minor uses signed atan2(cross,dot),
 * with exactly antiparallel rays canonicalised to +PI; reflex reverses sweep.
 */
export function cadDrawingAngularGeometryFromEntity(entity:CadDrawingEntity,dimension:CadDrawingDimension):CadDrawingAngularGeometry{
 if(Object.keys(dimension).some(key=>!['id','entityId','kind','vertexIndex','reflex','offset'].includes(key))||typeof dimension.id!=='string'||!dimension.id.trim()||dimension.id.length>128||/[\u0000-\u001f\u007f]/u.test(dimension.id))throw Error('Invalid angular dimension fields or identity');
 if(dimension.kind!=='angle'||entity.id!==dimension.entityId||entity.kind!=='polyline'&&entity.kind!=='path'||dimension.edgeIndex!==undefined||typeof dimension.reflex!=='undefined'&&typeof dimension.reflex!=='boolean')throw Error('Angle dimension requires a linked polyline corner');
 const i=dimension.vertexIndex,n=entity.points.length,radius=dimension.offset;
 if(typeof i!=='number'||!Number.isInteger(i)||i<0||i>=n||!entity.closed&&(i===0||i===n-1)||!Number.isFinite(radius)||radius<=0||radius>100000)throw Error('Invalid angle corner index or positive annotation radius');
 const center:CadDrawingPoint=cadDrawingValidatePoint(entity.points[i]);let rayStart:CadDrawingPoint=cadDrawingValidatePoint(entity.points[(i+n-1)%n]),rayEnd:CadDrawingPoint=cadDrawingValidatePoint(entity.points[(i+1)%n]);
 if(entity.kind==='path'){
  const incoming=cadDrawingPathEdge(entity,(i+n-1)%n),outgoing=cadDrawingPathEdge(entity,i);
  if(incoming.arc){const a=incoming.arc.startAngle+incoming.arc.sweepAngle,s=Math.sign(incoming.arc.sweepAngle);rayStart=[center[0]+s*Math.sin(a),center[1]-s*Math.cos(a)];}
  if(outgoing.arc){const a=outgoing.arc.startAngle,s=Math.sign(outgoing.arc.sweepAngle);rayEnd=[center[0]-s*Math.sin(a),center[1]+s*Math.cos(a)];}
 }

 const ux=rayStart[0]-center[0],uy=rayStart[1]-center[1],vx=rayEnd[0]-center[0],vy=rayEnd[1]-center[1],u=Math.hypot(ux,uy),v=Math.hypot(vx,vy);
 if(![...center,...rayStart,...rayEnd,u,v].every(Number.isFinite)||u<=1e-9||v<=1e-9)throw Error('Angle requires two finite nonzero rays');
 // Workspace-bounded ray products are finite. Avoid normalising each ray,
 // which can round a small but representable angle down to zero.
 const cross=ux*vy-uy*vx,dot=ux*vx+uy*vy;
 let minor=Math.atan2(cross,dot);if(Math.abs(minor)===Math.PI)minor=Math.PI;
 if(!Number.isFinite(minor)||minor===0)throw Error('Angle must be greater than zero');
 const sweepAngle=dimension.reflex?(minor>0?minor-TAU:minor+TAU):minor,startAngle=normalize(Math.atan2(uy,ux)),textAngle=normalize(startAngle+sweepAngle/2),valueRad=Math.abs(sweepAngle);
 if(valueRad>=TAU)throw Error('Reflex angle cannot be numerically distinguished from a full circle');
 const point=(angle:number):CadDrawingPoint=>[center[0]+radius*Math.cos(angle),center[1]+radius*Math.sin(angle)],arcStart=point(startAngle),arcEnd=point(startAngle+sweepAngle),labelPoint=point(textAngle);
 const bounds={min:[Math.min(arcStart[0],arcEnd[0]),Math.min(arcStart[1],arcEnd[1])] as CadDrawingPoint,max:[Math.max(arcStart[0],arcEnd[0]),Math.max(arcStart[1],arcEnd[1])] as CadDrawingPoint};
 for(let q=0;q<4;q++){const angle=q*Math.PI/2,travel=normalize(sweepAngle>0?angle-startAngle:startAngle-angle);if(travel<=Math.abs(sweepAngle)){const p=point(angle);for(const axis of [0,1] as const){bounds.min[axis]=Math.min(bounds.min[axis],p[axis]);bounds.max[axis]=Math.max(bounds.max[axis],p[axis]);}}}
 if(![...arcStart,...arcEnd,...labelPoint,...bounds.min,...bounds.max].every(Number.isFinite))throw Error('Angle annotation geometry is not finite');
 return{center,rayStart,rayEnd,radius,startAngle,sweepAngle,valueRad,valueDegrees:valueRad*180/Math.PI,arcStart,arcEnd,labelPoint,textAngle,bounds};
}
/** Local metre annotation geometry; only valueRad/valueDegrees represent angle.
 * displayUnit and world origin never scale the angular measurement.
 */
export function cadDrawingAngularDimensionGeometry(document:CadDrawingDocument,dimension:CadDrawingDimension):CadDrawingAngularGeometry{
 const target=document.entities.find(e=>e.id===dimension.entityId);if(!target)throw Error('Missing angular dimension entity');
 // A local geometry read is not whole-document admission. Commit/persistence must validate the full document.
 return cadDrawingAngularGeometryFromEntity(target,dimension);
}
