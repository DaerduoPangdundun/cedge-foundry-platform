import {cadValid3dCursorPosition,cadValid3dCursorRotation,type Cad3dCursorPosition,type Cad3dCursorRotation} from './cad3dCursor';
import {cadApplyNativeTransformMatrix,type CadNativeTransformPreservedChannels} from './cadNativeTransformMatrix';
export {CAD_GROUP_ORTHOGONAL_EPSILON,CAD_GROUP_RECONSTRUCTION_EPSILON} from './cadNativeTransformMatrix';
import * as THREE from 'three';
import {cadResolveTransformReferences,type CadTransformReferences} from './cadTransformReferences';
import {cadCopyTransform,cadTransformConstraintOrientation,cadIdentityTransform,cadValidTransform,cadTransformMatrix,cadTransformDelta,type CadObjectTransform,type CadTransformKind,type CadTransformConstraint} from './cadObjectTransform';
export interface CadObjectGroupMember {readonly id:string;readonly transform?:CadObjectTransform}
export const CAD_OBJECT_GROUP_PIVOT_MODES=['median','active','bounds','individual','cursor'] as const;
export type CadObjectGroupPivotMode=typeof CAD_OBJECT_GROUP_PIVOT_MODES[number];
export type CadObjectGroupTransformResult={valid:true;items:{id:string;originalTransform:CadObjectTransform;nextTransform:CadObjectTransform}[]}|{valid:false;reason:'shear'|'invalid'};
type XYZ=[number,number,number];
/** Floating-point operation error gates, not a user-space modeling tolerance.
 * Normalized columns prevent translation/scale magnitude from masking shear. */
function copyValid(value:CadObjectTransform|undefined,virtual=false):CadObjectTransform|null{
 if(value===undefined)return cadIdentityTransform();if(!value||typeof value!=='object')return null;
 if(![value.location,value.rotation,value.scale].every(v=>Array.isArray(v)&&v.length===3&&v.every(n=>typeof n==='number'&&Number.isFinite(n))))return null;
 const result=cadCopyTransform(value);return (virtual?result.scale.every(v=>v>0)&&[...result.location,...result.rotation].every(v=>Math.abs(v)<=100000):cadValidTransform(result))?result:null;
}
function membersCopy(members:readonly CadObjectGroupMember[]){
 if(!Array.isArray(members)||members.length<1||members.length>100)return null;const seen=new Set<string>(),items:{id:string;originalTransform:CadObjectTransform}[]=[];
 for(const member of members){if(!member||typeof member.id!=='string'||!member.id||seen.has(member.id))return null;const originalTransform=copyValid(member.transform);if(!originalTransform)return null;seen.add(member.id);items.push({id:member.id,originalTransform});}return items;
}
/** Object-mode pivots use member TRS origins: mean, active, or world-axis
 * origin bounding-box midpoint. Geometry bounds never substitute for origins. */
export function cadObjectGroupPivot(members:readonly CadObjectGroupMember[],activeId:string,mode:CadObjectGroupPivotMode,cursor?:Cad3dCursorPosition,references?:CadTransformReferences):XYZ|null{
 const items=membersCopy(members);if(!items)return null;
 const resolved=cadResolveTransformReferences(members,activeId,references);if(!resolved)return null;
 if(mode==='cursor')return cadValid3dCursorPosition(cursor)?[...cursor]:null;
 if(mode==='bounds'){
  const minimum:XYZ=[Infinity,Infinity,Infinity],maximum:XYZ=[-Infinity,-Infinity,-Infinity];
  for(const member of items)for(let axis=0;axis<3;axis++){const value=member.originalTransform.location[axis];minimum[axis]=Math.min(minimum[axis],value);maximum[axis]=Math.max(maximum[axis],value);}
  return minimum.map((value,axis)=>(value+maximum[axis])/2) as XYZ;
 }
 if(mode==='active'&&resolved.active)return [...cadCopyTransform(resolved.active.transform).location];
 if(mode==='individual'&&references===undefined){const active=items.find(m=>m.id===activeId);return active?[...active.originalTransform.location]:null;}
 if(!['median','active','individual'].includes(mode))return null;const result:XYZ=[0,0,0];for(const member of items)for(let axis=0;axis<3;axis++)result[axis]+=member.originalTransform.location[axis];return result.map(value=>value/items.length) as XYZ;
}
function validConstraint(value:CadTransformConstraint){
 return value===null||!!value&&['x','y','z'].includes(value.axis)&&typeof value.plane==='boolean'&&typeof value.local==='boolean'
  &&(value.orientation===undefined||['global','local','cursor'].includes(value.orientation));
}
/** Reference location is the chosen group pivot. Scale is evaluated in the
 * requested Global, Local or Cursor basis. Translation and rotation markers
 * already contain evaluated world channels, so only scale reconstructs a basis. */
export function cadGroupTransformDelta(kind:CadTransformKind,referenceOriginal:CadObjectTransform|undefined,nextVirtual:CadObjectTransform,constraint:CadTransformConstraint=null,cursorRotation?:Cad3dCursorRotation):THREE.Matrix4|null{
 if(nextVirtual===undefined)return null;
 const original=copyValid(referenceOriginal,true),next=copyValid(nextVirtual,true);if(!original||!next||!validConstraint(constraint)||!['translate','rotate','scale'].includes(kind))return null;
 const orientation=constraint?cadTransformConstraintOrientation(constraint):'global';
 if(orientation==='cursor'&&!cadValid3dCursorRotation(cursorRotation))return null;
 if(kind==='translate'){
  if(!original.rotation.every((v,i)=>v===next.rotation[i])||!original.scale.every((v,i)=>v===next.scale[i]))return null;
  return new THREE.Matrix4().makeTranslation(next.location[0]-original.location[0],next.location[1]-original.location[1],next.location[2]-original.location[2]);
 }
 if(kind==='rotate')return cadTransformDelta(original,next);
 if(!original.location.every((v,i)=>v===next.location[i])||!original.rotation.every((v,i)=>v===next.rotation[i]))return null;
 const factors=next.scale.map((v,i)=>v/original.scale[i]);if(!factors.every(v=>Number.isFinite(v)&&v>0))return null;
 if(factors.every(value=>value===1))return new THREE.Matrix4();
 const uniform=factors.every(value=>value===factors[0]);
 const pivot=original.location,basis=new THREE.Matrix4();
 if(orientation!=='global'&&!uniform){
  const rotation=orientation==='cursor'?cursorRotation!:original.rotation;
  basis.makeRotationFromEuler(new THREE.Euler(...rotation.map(THREE.MathUtils.degToRad) as XYZ,'ZYX'));
 }
 const delta=new THREE.Matrix4().makeTranslation(...pivot).multiply(basis).multiply(new THREE.Matrix4().makeScale(...factors as XYZ)).multiply(basis.clone().transpose()).multiply(new THREE.Matrix4().makeTranslation(-pivot[0],-pivot[1],-pivot[2]));
 return delta.elements.every(Number.isFinite)?delta:null;
}
/** One world affine delta is left-multiplied into every original TRS. Any shear,
 * reflection, invalid native range or failed reconstruction rejects the whole group. */
export function cadApplyObjectGroupTransform(members:readonly CadObjectGroupMember[],delta:THREE.Matrix4,preserved?:CadNativeTransformPreservedChannels):CadObjectGroupTransformResult{
 const originals=membersCopy(members);if(!originals||!delta||!Array.isArray(delta.elements)||delta.elements.length!==16||!delta.elements.every(Number.isFinite))return {valid:false,reason:'invalid'};
 const d=delta.elements;if(d[3]!==0||d[7]!==0||d[11]!==0||d[15]!==1)return {valid:false,reason:'invalid'};
 const items:{id:string;originalTransform:CadObjectTransform;nextTransform:CadObjectTransform}[]=[];
 for(const member of originals){
  const result=cadApplyNativeTransformMatrix(member.originalTransform,delta,preserved);
  if(!result.valid)return result;
  items.push({id:member.id,originalTransform:member.originalTransform,nextTransform:result.nextTransform});
 }
 return {valid:true,items};
}
