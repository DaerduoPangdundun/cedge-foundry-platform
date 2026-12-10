import * as THREE from 'three';

export interface CadViewportPointPointer {x:number;y:number;width:number;height:number}
export interface CadViewportPointHit {id:string;distance:number;point:THREE.Vector3;index:number}
export type CadViewportPointVisitor=(id:string,index:number,order:number,x:number,y:number,z:number)=>void;
/** Exact projected CSS square, matching the native six-CSS-pixel point marker.
 * Linear candidate scan, not a spatial index. Input coordinates are world positions.
 */
const disabledPointVisit:CadViewportPointVisitor=()=>{};
export interface CadViewportPointPicker {visit:CadViewportPointVisitor;result:()=>CadViewportPointHit|undefined}
/** Incremental exact CSS/depth accumulator over caller-owned world coordinates. */
export function cadCreateViewportPointPicker(camera:THREE.Camera,sourceRay:THREE.Ray,sourcePointer:CadViewportPointPointer,radius=3):CadViewportPointPicker{
 const pointer={...sourcePointer},noop:CadViewportPointPicker={visit:disabledPointVisit,result:()=>undefined};
 if(![pointer.x,pointer.y,pointer.width,pointer.height,radius,sourceRay?.origin?.x,sourceRay?.origin?.y,sourceRay?.origin?.z,sourceRay?.direction?.x,sourceRay?.direction?.y,sourceRay?.direction?.z].every(Number.isFinite)||pointer.width<=0||pointer.height<=0||radius<0)return noop;
 const ray=new THREE.Ray().copy(sourceRay),forward=camera.getWorldDirection(new THREE.Vector3()),rayForward=forward.dot(ray.direction);if(!Number.isFinite(rayForward)||rayForward===0)return noop;
 const projection=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),clip=new THREE.Vector4();
 let best:CadViewportPointHit|undefined,bestOrder=Infinity;
 const visit:CadViewportPointVisitor=(id,index,order,x,y,z)=>{
  if(typeof id!=='string'||!id||!Number.isInteger(index)||index<0||!Number.isFinite(order))return;
  clip.set(x,y,z,1).applyMatrix4(projection);
  if((!Number.isFinite(clip.x)||!Number.isFinite(clip.y)||!Number.isFinite(clip.z)||!Number.isFinite(clip.w))||clip.w<=0||Math.abs(clip.x)>clip.w||Math.abs(clip.y)>clip.w||Math.abs(clip.z)>clip.w)return;
  const px=(clip.x/clip.w+1)*pointer.width/2,py=(1-clip.y/clip.w)*pointer.height/2;
  if(Math.abs(px-pointer.x)>radius||Math.abs(py-pointer.y)>radius)return;
  // GL_POINTS fragments have their center's camera-Z, even off the pointer ray.
  // Compare the ray intersection with that camera-facing plane, not center projection.
  const distance=((x-ray.origin.x)*forward.x+(y-ray.origin.y)*forward.y+(z-ray.origin.z)*forward.z)/rayForward;
  if(!Number.isFinite(distance)||distance<0)return;
  if(!best||distance<best.distance||distance===best.distance&&(order<bestOrder||order===bestOrder&&index<best.index)){
   best={id,index,distance,point:new THREE.Vector3(x,y,z)};bestOrder=order;
  }
 };
 return {visit,result:()=>best};
}
/** Synchronous compatibility wrapper over the same exact accumulator. */
export function cadPickViewportPointCandidates(camera:THREE.Camera,ray:THREE.Ray,pointer:CadViewportPointPointer,candidates:(visit:CadViewportPointVisitor)=>void,radius=3):CadViewportPointHit|undefined{
 const picker=cadCreateViewportPointPicker(camera,ray,pointer,radius);if(picker.visit!==disabledPointVisit)candidates(picker.visit);return picker.result();
}
