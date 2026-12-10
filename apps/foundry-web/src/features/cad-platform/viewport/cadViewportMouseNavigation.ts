import * as THREE from 'three';
import {cadCameraSpan,type CadViewportCamera} from './cadViewportCamera';
import {cadZoomViewportToAnchorDistance} from './cadViewportZoomAnchor';
import {cadApplyViewportZoomDistance,cadViewportZoomLimits} from './cadViewportZoom';

export interface CadViewportMouseZoomAnchor {
  readonly point: THREE.Vector3;
  readonly target: THREE.Vector3;
}

export type CadViewportMouseNavigationPoint = {readonly x: number; readonly y: number; readonly shiftKey?: boolean; readonly ctrlKey?: boolean};

export type CadViewportMouseNavigationMode='orbit'|'pan'|'zoom';
function validPose(camera:CadViewportCamera,target:THREE.Vector3){
  const norm=camera.quaternion.lengthSq();
  const lens=camera instanceof THREE.PerspectiveCamera?[camera.fov,camera.aspect,camera.filmGauge,camera.filmOffset]:[camera.left,camera.right,camera.top,camera.bottom];
  const validLens=camera instanceof THREE.PerspectiveCamera?camera.fov>0&&camera.fov<180&&camera.aspect>0&&camera.filmGauge>0:camera.right>camera.left&&camera.top>camera.bottom;
  return [...camera.position.toArray(),...camera.quaternion.toArray(),...camera.up.toArray(),...target.toArray(),camera.zoom,camera.near,camera.far,...lens].every(Number.isFinite)
    &&validLens&&camera.zoom>0&&camera.near>=0&&camera.far>camera.near&&Number.isFinite(norm)&&norm>0;
}

/** One CSS-pixel pan move in the current optical frame and target depth plane. */
export function cadPanViewportMouse(camera:CadViewportCamera,target:THREE.Vector3,dx:number,dy:number,cssHeight:number):boolean {
  if(!validPose(camera,target)||![dx,dy,cssHeight].every(Number.isFinite)||cssHeight<=0||dx===0&&dy===0)return false;
  const span=cadCameraSpan(camera,target);
  if(!Number.isFinite(span)||span<=0)return false;
  const quaternion=camera.quaternion.clone().normalize();
  const right=new THREE.Vector3(1,0,0).applyQuaternion(quaternion);
  const up=new THREE.Vector3(0,1,0).applyQuaternion(quaternion);
  const delta=right.multiplyScalar(-dx*span/cssHeight).addScaledVector(up,dy*span/cssHeight);
  const position=camera.position.clone().add(delta),nextTarget=target.clone().add(delta);
  if(![...position.toArray(),...nextTarget.toArray()].every(Number.isFinite))return false;
  camera.position.copy(position);target.copy(nextTarget);camera.updateMatrixWorld(true);
  return true;
}

/** Factory DOLLY zoom is absolute from gesture start, with downward-positive CSS Y.
 * Orthographic logical distance follows the platform's existing 38-degree
 * projection conversion, preserving the original visible-span ratio. */
export function cadZoomViewportMouse(
  camera:CadViewportCamera,
  target:THREE.Vector3,
  original:CadViewportCamera,
  startY:number,
  currentY:number,
  maximumDistance=original.far*10,
  anchor?:CadViewportMouseZoomAnchor,
):boolean {
  if(![startY,currentY].every(Number.isFinite)||startY<0)return false;
  const limits=cadViewportZoomLimits(original,anchor?.target??target,maximumDistance);
  if(!limits)return false;
  const factor=1+2*(currentY-startY)/(5+startY);
  const requestedDistance=limits.distance*factor;
  if(anchor)return cadZoomViewportToAnchorDistance(camera,target,original,anchor.target,requestedDistance,maximumDistance,anchor.point);
  return cadApplyViewportZoomDistance(camera,target,original,requestedDistance,maximumDistance);
}
