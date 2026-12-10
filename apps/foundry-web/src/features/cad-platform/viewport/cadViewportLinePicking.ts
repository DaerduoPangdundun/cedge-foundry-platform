import * as THREE from 'three';
import {cadVisitViewportLineCandidates} from './cadViewportLineIndex';

export interface CadViewportLinePointer {x:number;y:number;width:number;height:number}
/** Exact CSS-pixel/depth calculation shared by per-part and scene-batch candidate queries.
 * Candidate order is the original logical part order, independent of index traversal.
 */
const disabledLineVisit=()=>{};
export interface CadViewportLinePicker {projection:THREE.Matrix4;visit:(line:THREE.LineSegments,endpoint:number,order:number)=>void;result:()=>THREE.Intersection<THREE.LineSegments>|undefined}
/** Incremental exact accumulator. Snapshot camera/ray/CSS input once; never update a detached target's matrix. */
export function cadCreateViewportLinePicker(camera:THREE.Camera,sourceRay:THREE.Ray,sourcePointer:CadViewportLinePointer,radius=4):CadViewportLinePicker{
 const projection=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),pointer={...sourcePointer};
 const noop:CadViewportLinePicker={projection,visit:disabledLineVisit,result:()=>undefined};
 if(![pointer.x,pointer.y,pointer.width,pointer.height,radius,sourceRay?.origin?.x,sourceRay?.origin?.y,sourceRay?.origin?.z,sourceRay?.direction?.x,sourceRay?.direction?.y,sourceRay?.direction?.z].every(Number.isFinite)||pointer.width<=0||pointer.height<=0||radius<0||!projection.elements.every(Number.isFinite))return noop;
 const ray=new THREE.Ray().copy(sourceRay);
  const a=new THREE.Vector3(),b=new THREE.Vector3(),ac=new THREE.Vector4(),bc=new THREE.Vector4(),start=new THREE.Vector4(),end=new THREE.Vector4(),point=new THREE.Vector3(),offset=new THREE.Vector3();
  let best:THREE.Intersection<THREE.LineSegments>|undefined;
  let bestOrder=Infinity;
  const visit=(line:THREE.LineSegments,i:number,order:number)=>{
    const attribute=line?.geometry?.getAttribute('position');if(!attribute||attribute.itemSize<3||!Number.isInteger(i)||i<0||i+1>=attribute.count||!Number.isFinite(order))return;
    const points=line.geometry.getAttribute('position');
      a.fromBufferAttribute(points,i).applyMatrix4(line.matrixWorld);b.fromBufferAttribute(points,i+1).applyMatrix4(line.matrixWorld);
      ac.set(a.x,a.y,a.z,1).applyMatrix4(projection);bc.set(b.x,b.y,b.z,1).applyMatrix4(projection);
      let low=0,high=1;
      for(let axis=0;axis<3&&low<=high;axis++)for(let sign=-1;sign<=1;sign+=2){
        const av=ac.w+sign*ac.getComponent(axis),bv=bc.w+sign*bc.getComponent(axis);
        if(av<0&&bv<0){low=1;high=0;break;}
        if((av<0)!==(bv<0)){const t=av/(av-bv);if(av<0)low=Math.max(low,t);else high=Math.min(high,t);}
      }
      if(low>high)return;
      start.copy(ac).lerp(bc,low);end.copy(ac).lerp(bc,high);
      if(start.w<=0||end.w<=0)return;
      const ax=(start.x/start.w+1)*pointer.width/2,ay=(1-start.y/start.w)*pointer.height/2;
      const bx=(end.x/end.w+1)*pointer.width/2,by=(1-end.y/end.w)*pointer.height/2,dx=bx-ax,dy=by-ay;
      const u=dx*dx+dy*dy?THREE.MathUtils.clamp(((pointer.x-ax)*dx+(pointer.y-ay)*dy)/(dx*dx+dy*dy),0,1):0;
      if((ax+u*dx-pointer.x)**2+(ay+u*dy-pointer.y)**2>radius*radius)return;
      const t=(u/end.w)/((1-u)/start.w+u/end.w);
      point.copy(a).lerp(b,low+(high-low)*t);const distance=offset.copy(point).sub(ray.origin).dot(ray.direction);
      if(Number.isFinite(distance)&&distance>=0&&(!best||distance<best.distance||distance===best.distance&&(order<bestOrder||order===bestOrder&&i<(best.index??Infinity)))){best={distance,point:point.clone(),object:line,index:i};bestOrder=order;}
  };
 return {projection,visit,result:()=>best};
}
/** Synchronous compatibility wrapper over the same exact accumulator. */
export function cadPickViewportLineCandidates(camera:THREE.Camera,ray:THREE.Ray,pointer:CadViewportLinePointer,
 candidates:(projection:THREE.Matrix4,check:(line:THREE.LineSegments,endpoint:number,order:number)=>void)=>void,radius=4):THREE.Intersection<THREE.LineSegments>|undefined{
 const picker=cadCreateViewportLinePicker(camera,ray,pointer,radius);if(picker.visit!==disabledLineVisit)candidates(picker.projection,picker.visit);return picker.result();
}

/** CSS-pixel distance to clipped projected segments; consistent across depth, projection and DPR. */
export function cadPickViewportLines(lines:readonly THREE.LineSegments[],camera:THREE.Camera,ray:THREE.Ray,
 pointer:CadViewportLinePointer,radius=4){
 return cadPickViewportLineCandidates(camera,ray,pointer,(projection,check)=>{
  for(let order=0;order<lines.length;order++){const line=lines[order];cadVisitViewportLineCandidates(line,projection,pointer,radius,i=>check(line,i,order));}
 },radius);
}
