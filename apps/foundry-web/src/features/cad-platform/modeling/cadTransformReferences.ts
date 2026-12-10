import {cadCopyTransform,cadValidTransform} from './cadObjectTransform';
import type {CadObjectGroupMember} from './cadObjectGroupTransform';

/** Center and orientation references may be unselected and have distinct visibility gates. */
export type CadTransformReferences = Readonly<{
  active: CadObjectGroupMember|null;
  orientation: CadObjectGroupMember|null;
}>;

function validReference(member:CadObjectGroupMember|null):boolean {
  if(member===null)return true;
  if(!member||typeof member.id!=='string'||!member.id)return false;
  if(member.transform===undefined)return true;
  const transform=member.transform;
  return !!transform&&[transform.location,transform.rotation,transform.scale].every(vector=>Array.isArray(vector)&&vector.length===3
    &&[0,1,2].every(axis=>Object.hasOwn(vector,axis)&&Number.isFinite(vector[axis])))&&cadValidTransform(transform);
}

/** Undefined retains legacy lookup. Explicit null references remain absent. */
export function cadResolveTransformReferences(members:readonly CadObjectGroupMember[],activeId:string,references?:CadTransformReferences):CadTransformReferences|null {
  if(references===undefined){
    const active=members.find(member=>member?.id===activeId);
    return active&&validReference(active)?{active,orientation:active}:null;
  }
  return references&&Object.hasOwn(references,'active')&&Object.hasOwn(references,'orientation')
    &&validReference(references.active)&&validReference(references.orientation)?references:null;
}

export function cadSnapshotTransformReferences(references:CadTransformReferences):CadTransformReferences {
  const snapshot=(member:CadObjectGroupMember|null)=>{
    if(member===null)return null;
    const transform=cadCopyTransform(member.transform);
    Object.freeze(transform.location);Object.freeze(transform.rotation);Object.freeze(transform.scale);
    return Object.freeze({id:member.id,transform:Object.freeze(transform)});
  };
  return Object.freeze({active:snapshot(references.active),orientation:snapshot(references.orientation)});
}
