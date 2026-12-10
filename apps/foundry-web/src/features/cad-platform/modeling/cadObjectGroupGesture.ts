import {cadValid3dCursorRotation,type Cad3dCursorPosition} from './cad3dCursor';
import * as THREE from 'three';
import {cadCopyTransform,cadEvaluateTransform,cadRotationGestureDegrees,cadTransformConstraintOrientation,cadIdentityTransform,cadValidTransform,cadValidTransformScaleFactors,type CadObjectTransform,type CadTransformKind,type CadTransformMotion} from './cadObjectTransform';
import {cadApplyObjectGroupTransform,cadObjectGroupPivot,type CadObjectGroupMember,type CadObjectGroupPivotMode} from './cadObjectGroupTransform';
import type {CadObjectGroupTransformItem} from './cadObjectGroupTransformContracts';
import {cadResolveTransformReferences,type CadTransformReferences} from './cadTransformReferences';
type XYZ=[number,number,number];
export type CadObjectGroupGesturePreview=Readonly<{id:string;matrix:THREE.Matrix4}>;
export type CadObjectGroupGestureResult=
 | {valid:true;items:readonly CadObjectGroupTransformItem[];previews:readonly CadObjectGroupGesturePreview[];virtual:CadObjectTransform;anchor:XYZ;changed:boolean;displayValue:string}
 | {valid:false;reason:'invalid'|'shear';virtual:CadObjectTransform;anchor:XYZ|null;changed:false;displayValue:string};
const identity=new THREE.Matrix4();
const format=(value:number)=>Number(value.toPrecision(12)).toString();
function basis(transform:CadObjectTransform){return new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...transform.rotation.map(THREE.MathUtils.degToRad) as XYZ,'ZYX'));}
function finiteVector(v:unknown):v is readonly [number,number,number]{return Array.isArray(v)&&v.length===3&&v.every(n=>typeof n==='number'&&Number.isFinite(n));}
/** Positive and negative tiny angles retain their remainder without adding a large turn. */
export function cadSignedGroupRotationDegrees(degrees:number):number {
 const remainder=degrees%360;
 return remainder>=180?remainder-360:remainder< -180?remainder+360:remainder;
}
/** One numeric/pointer gesture, per-member axes and pivots, one validated batch.
 * No result items/previews escape if any native TRS would require shear. */
export function cadEvaluateObjectGroupGesture(members:readonly CadObjectGroupMember[],activeId:string,pivotMode:CadObjectGroupPivotMode,kind:CadTransformKind,motion:CadTransformMotion,cursor?:Cad3dCursorPosition,references?:CadTransformReferences):CadObjectGroupGestureResult {
 let virtual=cadIdentityTransform(),anchor:XYZ|null=null,displayValue='';
 const invalid=(reason:'invalid'|'shear'='invalid'):CadObjectGroupGestureResult=>({valid:false,reason,virtual,anchor,changed:false,displayValue});
 anchor=cadObjectGroupPivot(members,activeId,pivotMode,cursor,references);
 if(!anchor||!['translate','rotate','scale'].includes(kind)||!motion||!Number.isFinite(motion.horizontal)||!Number.isFinite(motion.vertical)||!Number.isFinite(motion.unitsPerPixel)
  ||!finiteVector(motion.right)||!finiteVector(motion.up)||!finiteVector(motion.normal)||motion.numeric!==undefined&&!Number.isFinite(motion.numeric)
  ||motion.numericTranslation!==undefined&&!finiteVector(motion.numericTranslation)
  ||motion.numericScale!==undefined&&(kind!=='scale'||!cadValidTransformScaleFactors(motion.numericScale))
  ||motion.componentSpace!==undefined&&!['global','local','cursor'].includes(motion.componentSpace))return invalid();
 const constraint=motion.constraint;
 if(constraint!==null&&(!constraint||!['x','y','z'].includes(constraint.axis)||typeof constraint.local!=='boolean'||typeof constraint.plane!=='boolean'
  ||constraint.orientation!==undefined&&!['global','local','cursor'].includes(constraint.orientation)))return invalid();
 const orientation=constraint?cadTransformConstraintOrientation(constraint):motion.componentSpace??'global';
 if(orientation==='cursor'&&!cadValid3dCursorRotation(motion.cursorRotation))return invalid();
 const cursorBasis=orientation==='cursor'?basis({...cadIdentityTransform(),rotation:[...motion.cursorRotation!]}):null;
 const resolved=cadResolveTransformReferences(members,activeId,references);
 if(!resolved)return invalid();
 const reference=cadCopyTransform(resolved.orientation?.transform);
 reference.location=[...anchor];reference.scale=[1,1,1];virtual=cadCopyTransform(reference);
 const freeNumericLocal=constraint===null&&orientation==='local'&&(motion.numericTranslation!==undefined||motion.numeric!==undefined);
 const localTranslation=Boolean(constraint&&orientation==='local'||freeNumericLocal);
 const selectedAxes=([0,1,2] as const).filter(i=>!constraint||(constraint.plane?i!=='xyz'.indexOf(constraint.axis):i==='xyz'.indexOf(constraint.axis)));
 let amount=0,factors:XYZ=[1,1,1],worldTranslation=new THREE.Vector3(),localComponents:XYZ=[0,0,0],noop=false;
 if(kind==='translate'){
  // Translation motion is independent of reference position; avoid losing a tiny
  // displacement by first adding it to a large anchor and then subtracting again.
  const marker=cadEvaluateTransform('translate',{...reference,location:[0,0,0]},motion);
  worldTranslation.set(...marker.location);virtual.location=anchor.map((v,i)=>v+marker.location[i]!) as XYZ;
  if(freeNumericLocal){
   localComponents=motion.numericTranslation?[...motion.numericTranslation]:[motion.numeric??0,0,0];
  }else if(constraint&&orientation==='local'){
   const axes=[0,1,2].map(i=>new THREE.Vector3().setFromMatrixColumn(basis(reference),i));
   localComponents=axes.map((axis,i)=>selectedAxes.includes(i as 0|1|2)?worldTranslation.dot(axis):0) as XYZ;
  }
  let displayTranslation=worldTranslation.toArray();
  if(localTranslation)displayTranslation=localComponents;
  else if(cursorBasis&&(constraint||motion.numericTranslation!==undefined||motion.numeric!==undefined))displayTranslation=worldTranslation.clone().applyMatrix4(cursorBasis.clone().transpose()).toArray();
  if(constraint)displayTranslation=displayTranslation.map((value,axis)=>selectedAxes.includes(axis as 0|1|2)?value:0) as XYZ;
  displayValue=displayTranslation.map(format).join(' / ');
  noop=worldTranslation.x===0&&worldTranslation.y===0&&worldTranslation.z===0;
 }else if(kind==='rotate'){
  amount=cadRotationGestureDegrees(motion);
  if(!Number.isFinite(amount))return invalid();
  displayValue=format(amount);amount=cadSignedGroupRotationDegrees(amount);noop=amount===0;
  if(!noop)virtual={location:[...anchor],rotation:[0,0,amount],scale:[1,1,1]};
 }else{
  const marker=cadEvaluateTransform('scale',reference,motion);factors=[...marker.scale];
  if(!factors.every(Number.isFinite))return invalid();
  displayValue=factors.map(format).join(' / ');
  if(!factors.every(v=>v>0))return invalid();
  virtual=marker;noop=factors.every(v=>v===1);
 }
 const items:CadObjectGroupTransformItem[]=[],previews:CadObjectGroupGesturePreview[]=[];
 if(noop){
  for(const member of members){const originalTransform=cadCopyTransform(member.transform);items.push({id:member.id,originalTransform,nextTransform:cadCopyTransform(originalTransform)});previews.push({id:member.id,matrix:new THREE.Matrix4()});}
  return {valid:true,items,previews,virtual,anchor,changed:false,displayValue};
 }
 let changed=false;
 for(const member of members){
  const original=cadCopyTransform(member.transform),pivot=pivotMode==='individual'?original.location:anchor;
  let delta:THREE.Matrix4;
  if(kind==='translate'){
   let translation=worldTranslation;
   if(localTranslation&&(references===undefined||members.length>1)){const ownBasis=basis(original);translation=new THREE.Vector3();for(const i of selectedAxes)translation.addScaledVector(new THREE.Vector3().setFromMatrixColumn(ownBasis,i),localComponents[i]);}
   delta=new THREE.Matrix4().makeTranslation(...translation.toArray() as XYZ);
  }else if(kind==='rotate'){
   const axis=constraint?new THREE.Vector3(constraint.axis==='x'?1:0,constraint.axis==='y'?1:0,constraint.axis==='z'?1:0):new THREE.Vector3(...motion.normal);
   if(constraint&&orientation==='local')axis.transformDirection(basis(references!==undefined&&members.length===1?reference:original));
   else if(constraint&&cursorBasis)axis.transformDirection(cursorBasis);
   if(!axis.toArray().every(Number.isFinite)||axis.lengthSq()===0)return invalid();
   delta=new THREE.Matrix4().makeTranslation(...pivot).multiply(new THREE.Matrix4().makeRotationAxis(axis.normalize(),THREE.MathUtils.degToRad(amount))).multiply(new THREE.Matrix4().makeTranslation(-pivot[0],-pivot[1],-pivot[2]));
  }else{
   let axes=new THREE.Matrix4();
   if((constraint||motion.numericScale!==undefined)&&orientation==='local')axes=basis(references!==undefined&&members.length===1?reference:original);
   else if((constraint||motion.numericScale!==undefined)&&cursorBasis)axes=cursorBasis;
   delta=new THREE.Matrix4().makeTranslation(...pivot).multiply(axes).multiply(new THREE.Matrix4().makeScale(...factors)).multiply(axes.clone().transpose()).multiply(new THREE.Matrix4().makeTranslation(-pivot[0],-pivot[1],-pivot[2]));
  }
  if(kind==='translate'){
   const nextTransform=cadCopyTransform(original),e=delta.elements;
   nextTransform.location=[original.location[0]+e[12],original.location[1]+e[13],original.location[2]+e[14]];
   if(!cadValidTransform(nextTransform))return invalid();
   items.push({id:member.id,originalTransform:original,nextTransform});
  }else{
   // Preserve invariant native channels before the strict solver's range gate.
   // A shared pivot may coincide with this member's own origin as well.
   const preserveLocation=pivot.every((value,axis)=>value===original.location[axis]);
   const candidate=cadApplyObjectGroupTransform([member],delta,{preserveScale:kind==='rotate',preserveLocation});
   if(!candidate.valid)return invalid(candidate.reason);
   const item=candidate.items[0]!;
   items.push(item);
  }
  previews.push({id:member.id,matrix:delta});changed=changed||!delta.equals(identity);
 }
 return {valid:true,items,previews,virtual,anchor,changed,displayValue};
}
