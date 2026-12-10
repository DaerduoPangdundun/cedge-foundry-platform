import * as THREE from 'three';
export interface CadViewportMemberPreview {readonly id:string;readonly matrix:THREE.Matrix4}
/** Owns cloned affine deltas only. It never owns source geometry or attributes. */
export function cadCreateViewportTransformPreviewState(){
 let values=new Map<string,THREE.Matrix4>();
 let legacyId='',legacyMatrix:THREE.Matrix4|null=null;
 const replace=(members:readonly CadViewportMemberPreview[],id='',matrix:THREE.Matrix4|null=null)=>{
  if(members.length>100||new Set(members.map(member=>member.id)).size!==members.length
   ||members.some(member=>!member.id||member.matrix.elements.length!==16||!member.matrix.elements.every(Number.isFinite)))return {valid:false,changed:false};
  const changed=legacyId!==id||Boolean(legacyMatrix)!==Boolean(matrix)||Boolean(matrix&&!legacyMatrix?.equals(matrix))
   ||values.size!==members.length||members.some(member=>!values.get(member.id)?.equals(member.matrix));
  if(!changed)return {valid:true,changed:false};
  const next=new Map(members.map(member=>[member.id,member.matrix.clone()]));
  const nextLegacy=matrix?.clone()??null;
  values=next;legacyId=id;legacyMatrix=nextLegacy;
  return {valid:true,changed:true};
 };
 return {
  members:(items:readonly CadViewportMemberPreview[])=>replace(items),
  common:(ids:readonly string[],matrix:THREE.Matrix4|null,id='')=>replace(matrix?ids.map(id=>({id,matrix})):[],id,matrix),
  clear:()=>replace([]),
  has:()=>values.size>0,
  ids:()=>[...values.keys()],
  legacy:()=>({id:legacyId,matrix:legacyMatrix}),
  copyTo(id:string,target:THREE.Matrix4){const matrix=values.get(id);if(!matrix)return false;target.copy(matrix);return true;},
 };
}
