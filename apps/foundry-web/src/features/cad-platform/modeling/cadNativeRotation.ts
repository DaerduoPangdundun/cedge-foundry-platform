import * as THREE from 'three';

type XYZ=[number,number,number];
type Basis=Readonly<{x:number;y:number;z:number}>;
/** Native extrinsic X->Y->Z extraction. Only machine-level poles use fallback. */
export function cadNativeEulerFromBasis(x:Basis,y:Basis,z:Basis):XYZ {
  const cosine=Math.hypot(x.x,x.y),pitch=Math.atan2(-x.z,cosine),pole=cosine<=8*Number.EPSILON;
  const yaw=pole?Math.atan2(-y.x,y.y):Math.atan2(x.y,x.x);
  // Recover roll from the strong XY rows after undoing yaw. Independent
  // atan2(r21,r22) near a pole amplifies tiny matrix roundoff and breaks the
  // otherwise accurately determined roll/yaw combination.
  const roll=pole?0:Math.atan2(Math.sin(yaw)*z.x-Math.cos(yaw)*z.y,-Math.sin(yaw)*y.x+Math.cos(yaw)*y.y);
  const rotation:XYZ=[roll,pitch,yaw].map(THREE.MathUtils.radToDeg) as XYZ;
  return rotation;
}
