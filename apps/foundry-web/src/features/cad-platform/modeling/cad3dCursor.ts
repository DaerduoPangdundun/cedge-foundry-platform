import {cadCopyTransform,cadValidTransform,type CadObjectTransform} from './cadObjectTransform';
import type {CadObjectGroupMember,CadObjectGroupPivotMode} from './cadObjectGroupTransform';
import type {CadObjectGroupTransformItem} from './cadObjectGroupTransformContracts';

export type Cad3dCursorPosition = readonly [number,number,number];
/** Native ZYX Euler rotation in degrees, stored as XYZ components. */
export type Cad3dCursorRotation = readonly [number,number,number];
type XYZ = [number,number,number];
export type CadSnapObjectOriginsResult =
  | {valid:true;items:readonly CadObjectGroupTransformItem[];changed:boolean}
  | {valid:false;reason:'invalid'};

/** Cursor coordinates use the native authored-origin coordinate domain. */
export function cadValid3dCursorPosition(value:unknown):value is Cad3dCursorPosition {
  if(!Array.isArray(value)||value.length!==3)return false;
  for(let i=0;i<3;i++)if(!Object.hasOwn(value,i)||typeof value[i]!=='number'
    ||!Number.isFinite(value[i])||Math.abs(value[i])>100000)return false;
  return true;
}

/** Cursor rotation shares the native authored rotation domain. */
export function cadValid3dCursorRotation(value:unknown):value is Cad3dCursorRotation {
  return cadValid3dCursorPosition(value);
}

function denseVector(value:unknown):value is XYZ {
  if(!Array.isArray(value)||value.length!==3)return false;
  for(let i=0;i<3;i++)if(!Object.hasOwn(value,i)||typeof value[i]!=='number'||!Number.isFinite(value[i]))return false;
  return true;
}

function validatedMembers(members:readonly CadObjectGroupMember[]) {
  if(!Array.isArray(members)||members.length<1||members.length>100)return null;
  const ids=new Set<string>();
  const items:{id:string;transform:CadObjectTransform}[]=[];
  for(let i=0;i<members.length;i++){
    if(!Object.hasOwn(members,i))return null;
    const member=members[i];
    if(!member||typeof member.id!=='string'||!member.id||ids.has(member.id))return null;
    if(member.transform!==undefined&&(!member.transform||!denseVector(member.transform.location)
      ||!denseVector(member.transform.rotation)||!denseVector(member.transform.scale)))return null;
    const transform=cadCopyTransform(member.transform);
    if(!cadValidTransform(transform))return null;
    ids.add(member.id);items.push({id:member.id,transform});
  }
  return items;
}

/** Cursor to Selected uses origin bounds for Bounds, otherwise mean origins. */
export function cadCursorToSelection(
  members:readonly CadObjectGroupMember[],_activeId:string,pivotMode:CadObjectGroupPivotMode,
):Cad3dCursorPosition|null {
  const items=validatedMembers(members);
  if(!items)return null;
  if(pivotMode==='bounds')return [0,1,2].map(axis=>{
    let min=Infinity,max=-Infinity;
    for(const item of items){min=Math.min(min,item.transform.location[axis]!);max=Math.max(max,item.transform.location[axis]!);}
    return (min+max)/2;
  }) as XYZ;
  if(pivotMode!=='active'&&pivotMode!=='median'&&pivotMode!=='individual'&&pivotMode!=='cursor')return null;
  const sum:XYZ=[0,0,0];
  for(const item of items)for(let axis=0;axis<3;axis++)sum[axis]!+=item.transform.location[axis]!;
  return sum.map(value=>value/items.length) as XYZ;
}

/** Active lookup is supplied by the caller's visible object context. */
export function cadCursorToActive(active:CadObjectGroupMember|null|undefined):Cad3dCursorPosition|null {
  if(!active)return null;
  const items=validatedMembers([active]);
  return items?[...items[0]!.transform.location]:null;
}

/** Atomic authored-origin snap. Geometry/orientation/scale are never approximated. */
export function cadSnapObjectOriginsToCursor(
  members:readonly CadObjectGroupMember[],activeId:string,cursor:Cad3dCursorPosition,keepOffset:boolean,pivotMode:CadObjectGroupPivotMode='median',
):CadSnapObjectOriginsResult {
  const originals=validatedMembers(members);
  if(!originals||!cadValid3dCursorPosition(cursor)||typeof keepOffset!=='boolean')return {valid:false,reason:'invalid'};
  const mean:XYZ=[0,0,0];
  if(keepOffset){
    const selectedActive=pivotMode==='active'?originals.find(item=>item.id===activeId):undefined;
    const center=selectedActive?.transform.location??cadCursorToSelection(members,activeId,pivotMode);
    if(!center)return {valid:false,reason:'invalid'};
    for(let axis=0;axis<3;axis++)mean[axis]=center[axis]!;
  }
  const delta=cursor.map((value,axis)=>value-mean[axis]!) as XYZ;
  const items:CadObjectGroupTransformItem[]=[];
  let changed=false;
  for(const member of originals){
    const originalTransform=member.transform,nextTransform=cadCopyTransform(originalTransform);
    nextTransform.location=keepOffset?originalTransform.location.map((value,axis)=>value+delta[axis]!) as XYZ:[...cursor];
    if(!cadValidTransform(nextTransform))return {valid:false,reason:'invalid'};
    changed=changed||nextTransform.location.some((value,axis)=>value!==originalTransform.location[axis]);
    items.push({id:member.id,originalTransform,nextTransform});
  }
  return {valid:true,items,changed};
}
