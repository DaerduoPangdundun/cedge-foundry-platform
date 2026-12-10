import * as THREE from 'three';
import {cadTransformMatrix,cadValidTransform,type CadObjectTransform} from './cadObjectTransform';
import {cadNativeEulerFromBasis} from './cadNativeRotation';
type XYZ=[number,number,number];
export const CAD_GROUP_ORTHOGONAL_EPSILON=512*Number.EPSILON;
export const CAD_GROUP_RECONSTRUCTION_EPSILON=1024*Number.EPSILON;

export type CadNativeTransformMatrixResult={valid:true;nextTransform:CadObjectTransform}|{valid:false;reason:'shear'|'invalid'};
export type CadNativeTransformPreservedChannels=Readonly<{preserveScale?:boolean;preserveLocation?:boolean}>;
/** Exact former group per-member decomposition. Caller supplies a validated native original. */
export function cadApplyNativeTransformMatrix(original:CadObjectTransform,delta:THREE.Matrix4,preserved:CadNativeTransformPreservedChannels={}):CadNativeTransformMatrixResult {
 if(!delta||!Array.isArray(delta.elements)||delta.elements.length!==16||!delta.elements.every(Number.isFinite))return {valid:false,reason:'invalid'};
 const d=delta.elements;if(d[3]!==0||d[7]!==0||d[11]!==0||d[15]!==1)return {valid:false,reason:'invalid'};
  const matrix=delta.clone().multiply(cadTransformMatrix(original)),e=matrix.elements;if(!e.every(Number.isFinite))return {valid:false,reason:'invalid'};
  const sx=Math.hypot(e[0],e[1],e[2]),sy=Math.hypot(e[4],e[5],e[6]),sz=Math.hypot(e[8],e[9],e[10]);if(![sx,sy,sz].every(v=>Number.isFinite(v)&&v>0))return {valid:false,reason:'invalid'};
  const x=new THREE.Vector3(e[0]/sx,e[1]/sx,e[2]/sx),y=new THREE.Vector3(e[4]/sy,e[5]/sy,e[6]/sy),z=new THREE.Vector3(e[8]/sz,e[9]/sz,e[10]/sz);
  if(Math.abs(x.dot(y))>CAD_GROUP_ORTHOGONAL_EPSILON||Math.abs(x.dot(z))>CAD_GROUP_ORTHOGONAL_EPSILON||Math.abs(y.dot(z))>CAD_GROUP_ORTHOGONAL_EPSILON)return {valid:false,reason:'shear'};
  if(x.dot(new THREE.Vector3().crossVectors(y,z))<=0)return {valid:false,reason:'invalid'};
  // ZYX direct atan2 extraction retains near-gimbal angles. Three's general
  // Euler helper deliberately switches much earlier and can approximate them.
  const rotation=cadNativeEulerFromBasis(x,y,z);
  const nextTransform:CadObjectTransform={location:preserved.preserveLocation?[...original.location]:[e[12],e[13],e[14]],rotation,scale:preserved.preserveScale?[...original.scale]:[sx,sy,sz]};if(!cadValidTransform(nextTransform))return {valid:false,reason:'invalid'};
  const rebuilt=cadTransformMatrix(nextTransform).elements,scales=nextTransform.scale;
  for(let col=0;col<3;col++)for(let row=0;row<3;row++)if(Math.abs(rebuilt[col*4+row]-e[col*4+row])>CAD_GROUP_RECONSTRUCTION_EPSILON*scales[col])return {valid:false,reason:'shear'};
  if(preserved.preserveLocation)for(let axis=0;axis<3;axis++){
   const magnitude=Math.max(1,Math.abs(d[axis]*original.location[0])+Math.abs(d[4+axis]*original.location[1])+Math.abs(d[8+axis]*original.location[2])+Math.abs(d[12+axis]));
   if(Math.abs(rebuilt[12+axis]-e[12+axis])>CAD_GROUP_RECONSTRUCTION_EPSILON*magnitude)return {valid:false,reason:'invalid'};
  }
 return {valid:true,nextTransform};
}
