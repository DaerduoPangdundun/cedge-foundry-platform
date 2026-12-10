import * as THREE from 'three';
import type {CadViewportCamera} from './cadViewportCamera';

const radiansPerPixel=THREE.MathUtils.degToRad(.4);

/** Capture once at gesture start, using the physical optical screen-up sign. */
export function cadViewportTurntableReverse(camera:CadViewportCamera):1|-1 {
  return new THREE.Vector3(0,1,0).applyQuaternion(camera.quaternion).z<0?-1:1;
}

/** Apply one client CSS-pixel move with Blender's default turntable axes/order. */
export function cadRotateViewportTurntable(camera:CadViewportCamera,target:THREE.Vector3,dx:number,dy:number,reverse:1|-1):boolean {
  if(![dx,dy,...camera.position.toArray(),...camera.quaternion.toArray(),...camera.up.toArray(),...target.toArray()].every(Number.isFinite)
    ||reverse!==1&&reverse!==-1||dx===0&&dy===0)return false;
  const quaternion=camera.quaternion.clone(),norm=quaternion.lengthSq();
  if(!Number.isFinite(norm)||norm===0)return false;
  quaternion.normalize();
  const offset=camera.position.clone().sub(target);
  if(!offset.toArray().every(Number.isFinite)||!Number.isFinite(offset.lengthSq())||offset.lengthSq()===0)return false;
  const right=new THREE.Vector3(1,0,0).applyQuaternion(quaternion);
  const backward=new THREE.Vector3(0,0,1).applyQuaternion(quaternion);
  const worldUp=new THREE.Vector3(0,0,1);
  let pitchAxis=right;
  if(worldUp.distanceToSquared(backward)>.001){
    const horizon=new THREE.Vector3().crossVectors(worldUp,backward);
    if(horizon.dot(right)<0)horizon.negate();
    const factor=(2*Math.abs(Math.acos(THREE.MathUtils.clamp(backward.z,-1,1))/Math.PI-.5))**2;
    pitchAxis=horizon.lerp(right,factor);
  }
  if(pitchAxis.lengthSq()===0)return false;
  const pitch=new THREE.Quaternion().setFromAxisAngle(pitchAxis.normalize(),-radiansPerPixel*dy);
  const yaw=new THREE.Quaternion().setFromAxisAngle(worldUp,-radiansPerPixel*reverse*dx);
  const delta=yaw.multiply(pitch);
  const nextQuaternion=quaternion.premultiply(delta).normalize();
  const nextPosition=offset.applyQuaternion(delta).add(target);
  const nextUp=new THREE.Vector3(0,1,0).applyQuaternion(nextQuaternion).normalize();
  if(![...nextPosition.toArray(),...nextQuaternion.toArray(),...nextUp.toArray()].every(Number.isFinite))return false;
  camera.position.copy(nextPosition);camera.quaternion.copy(nextQuaternion);camera.up.copy(nextUp);
  camera.updateMatrixWorld(true);
  return true;
}
