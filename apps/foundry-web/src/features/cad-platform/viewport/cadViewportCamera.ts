import type {Cad3dCursorPosition} from '../modeling/cad3dCursor';
import * as THREE from "three";
import {cadZoomViewportByFactor} from './cadViewportZoom';

export type CadModelView="isometric"|"top"|"front"|"right"|"back"|"left"|"bottom";
export type CadViewportProjection="perspective"|"orthographic";
export type CadViewportTool="select"|"box-select"|"orbit"|"pan"|"cursor"|"translate"|"rotate"|"scale";
export type CadViewportNavigationKind="select-all"|"deselect-all"|"invert-selection"|"box-select"|"fit"|"frame-selected"|"zoom-in"|"zoom-out"|"orbit-left"|"orbit-right"|"orbit-up"|"orbit-down"|"pan-left"|"pan-right"|"pan-up"|"pan-down"|"opposite";
export type CadViewportCommand={sequence:number;kind:CadViewportNavigationKind;useCursorInit?:boolean}|{sequence:number;kind:'center-cursor';point:Cad3dCursorPosition};
export type CadViewportCamera=THREE.PerspectiveCamera|THREE.OrthographicCamera;
export const cadDefaultBounds=()=>new THREE.Box3(new THREE.Vector3(-2,-2,0),new THREE.Vector3(2,2,2));
export function cadViewDirection(view:CadModelView){
 const directions:Record<CadModelView,[number,number,number]>={isometric:[1,-1.35,.95],top:[0,0,1],bottom:[0,0,-1],front:[0,-1,0],back:[0,1,0],right:[1,0,0],left:[-1,0,0]};
 return new THREE.Vector3(...directions[view]).normalize();
}
export function cadCameraSpan(camera:CadViewportCamera,target:THREE.Vector3){
 return camera instanceof THREE.OrthographicCamera?(camera.top-camera.bottom)/camera.zoom:
  2*camera.position.distanceTo(target)*Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()/2));
}
export function cadResizeCamera(camera:CadViewportCamera,aspect:number){
 if(camera instanceof THREE.PerspectiveCamera)camera.aspect=aspect;
 else{const half=(camera.top-camera.bottom)/2;camera.left=-half*aspect;camera.right=half*aspect;}
 camera.updateProjectionMatrix();
}
export function cadCameraClip(camera:CadViewportCamera,target:THREE.Vector3,bounds:THREE.Box3){
 const distance=camera.position.distanceTo(target),radius=Math.max(bounds.getSize(new THREE.Vector3()).length(),.1);
 camera.near=Math.max(.00001,Math.min(Math.max(distance,.01),radius)/10000);
 camera.far=Math.max(1000,distance+camera.position.distanceTo(bounds.getCenter(new THREE.Vector3()))+radius*4);camera.updateProjectionMatrix();
}
export function cadSwitchProjection(camera:CadViewportCamera,projection:CadViewportProjection,target:THREE.Vector3,aspect:number):CadViewportCamera{
 if((camera instanceof THREE.OrthographicCamera)===(projection==="orthographic"))return camera;
 const span=cadCameraSpan(camera,target),direction=camera.position.clone().sub(target).normalize();
 const next:CadViewportCamera=projection==="orthographic"?new THREE.OrthographicCamera(-span*aspect/2,span*aspect/2,span/2,-span/2,camera.near,camera.far):new THREE.PerspectiveCamera(38,aspect,camera.near,camera.far);
 next.up.copy(camera.up);const distance=next instanceof THREE.PerspectiveCamera?span/(2*Math.tan(THREE.MathUtils.degToRad(next.fov/2))):Math.max(camera.position.distanceTo(target),.01);
 // A projection change is not an orbit: retain the actual frame, including roll.
 next.position.copy(target).addScaledVector(direction,distance);next.quaternion.copy(camera.quaternion);next.updateProjectionMatrix();next.updateMatrixWorld(true);return next;
}
export function cadFitBounds(camera:CadViewportCamera,target:THREE.Vector3,bounds:THREE.Box3,aspect:number){
 const direction=camera.position.clone().sub(target).normalize();if(!direction.lengthSq())direction.copy(cadViewDirection("isometric"));
 const radius=Math.max(bounds.getSize(new THREE.Vector3()).length()/2,.05);target.copy(bounds.getCenter(new THREE.Vector3()));
 const halfFov=THREE.MathUtils.degToRad(camera instanceof THREE.PerspectiveCamera?camera.getEffectiveFOV()/2:38/2),distance=radius/Math.sin(Math.atan(Math.tan(halfFov)*Math.min(aspect,1)))*1.15;
 camera.position.copy(target).addScaledVector(direction,distance);
 if(camera instanceof THREE.OrthographicCamera){const span=2*radius*1.15/Math.min(aspect,1);camera.top=span/2;camera.bottom=-span/2;camera.zoom=1;}
 cadResizeCamera(camera,aspect);camera.lookAt(target);cadCameraClip(camera,target,bounds);
}
export function cadAlignView(camera:CadViewportCamera,target:THREE.Vector3,view:CadModelView){
 const distance=Math.max(camera.position.distanceTo(target),.01);
 camera.position.copy(target).addScaledVector(cadViewDirection(view),distance);
 if(view==='top')camera.up.set(0,1,0);
 else if(view==='bottom')camera.up.set(0,-1,0);
 else camera.up.set(0,0,1);
 camera.lookAt(target);
 camera.updateMatrixWorld(true);
}
export function cadZoomCamera(camera:CadViewportCamera,target:THREE.Vector3,factor:number,maximumDistance=Math.min(camera.far*10,Number.MAX_VALUE)){
 return cadZoomViewportByFactor(camera,target,factor,maximumDistance);
}
/** Blender-style incremental navigation keeps target and viewing distance, without reframing geometry. */
export function cadStepCamera(camera:CadViewportCamera,target:THREE.Vector3,kind:CadViewportNavigationKind){
 if(kind==="opposite"){
  // Blender Numpad9: a world-Z half turn, not an antipodal flip below the target.
  // Exact signs preserve height and avoid sin(pi) drift at polar views.
  camera.position.set(target.x-(camera.position.x-target.x),target.y-(camera.position.y-target.y),camera.position.z);
  camera.up.set(-camera.up.x,-camera.up.y,camera.up.z);
  camera.quaternion.premultiply(new THREE.Quaternion(0,0,1,0));camera.updateMatrixWorld(true);return;
 }
 if(kind.startsWith("pan-")){
  camera.updateMatrixWorld(true);const axis=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,kind==="pan-left"||kind==="pan-right"?0:1);
  const sign=kind==="pan-left"||kind==="pan-down"?-1:1,offset=axis.multiplyScalar(cadCameraSpan(camera,target)*.1*sign);
  camera.position.add(offset);target.add(offset);camera.updateMatrixWorld(true);return;
 }
 if(!kind.startsWith("orbit-"))return;
 const horizontal=kind==='orbit-left'||kind==='orbit-right';
 const axis=horizontal?new THREE.Vector3(0,0,1):new THREE.Vector3(1,0,0).applyQuaternion(camera.quaternion);
 const angle=(kind==='orbit-left'||kind==='orbit-up'?-1:1)*Math.PI/12;
 const rotation=new THREE.Quaternion().setFromAxisAngle(axis.normalize(),angle);
 const offset=camera.position.clone().sub(target).applyQuaternion(rotation);
 camera.position.copy(target).add(offset);
 camera.quaternion.premultiply(rotation).normalize();
 camera.up.set(0,1,0).applyQuaternion(camera.quaternion).normalize();
 camera.updateMatrixWorld(true);
}
