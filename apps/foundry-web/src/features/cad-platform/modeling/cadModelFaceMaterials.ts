import {cadFaceLayoutStamp,type CadFaceLayout} from '#shared/cad-model-preview';
import {cadMaterialIdValid,type CadMaterialLibrary} from '../materials/cadMaterialLibrary';
import type {CadModelMesh} from './cadModelingContracts';

export type CadFaceMaterialSlots=Readonly<{
  stamp:string;
  slots:readonly string[];
  faces:Readonly<Record<number,string>>;
}>;
export type CadModelFaceMaterials=Readonly<Record<string,CadFaceMaterialSlots>>;
export type CadComponentFace=Readonly<{id:string;stamp:string;face:number}>;
export type CadFaceSelection=Readonly<{id:string;stamp:string;faces:readonly number[]}>;
export type CadFaceMaterialEdit =
  | Readonly<{id:string;stamp:string;kind:'add'|'remove';materialId:string}>
  | Readonly<{id:string;stamp:string;kind:'assign';materialId:string|null;faces:readonly number[]}>;

const record=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
const materialExists=(library:CadMaterialLibrary|undefined,id:unknown):id is string=>
  cadMaterialIdValid(id)&&Boolean(library&&Object.hasOwn(library.materials,id));

export function cadReadModelFaceMaterials(value:unknown,components:readonly {id:string}[],library?:CadMaterialLibrary):CadModelFaceMaterials|undefined {
  if(value===undefined)return;
  if(!record(value))throw Error('Invalid CAD face materials.');
  const ids=new Set(components.map(component=>component.id));
  const entries=Object.entries(value).map(([id,item])=>{
    if(!ids.has(id)||!record(item)||!cadFaceLayoutStamp(item.stamp)||!Array.isArray(item.slots)||!record(item.faces))
      throw Error('Invalid CAD face material slots.');
    const slots=new Set<string>();
    for(const materialId of item.slots){
      if(!materialExists(library,materialId)||slots.has(materialId))throw Error('Invalid CAD face material slot.');
      slots.add(materialId);
    }
    const faces=Object.entries(item.faces).map(([key,materialId])=>{
      const ordinal=Number(key);
      if(!Number.isSafeInteger(ordinal)||ordinal<0||String(ordinal)!==key||typeof materialId!=='string'||!slots.has(materialId))
        throw Error('Invalid CAD face material reference.');
      return [ordinal,materialId] as const;
    });
    return [id,{stamp:item.stamp,slots:[...slots],faces:Object.fromEntries(faces)}] as const;
  }).filter(([,part])=>part.slots.length>0);
  return entries.length?Object.fromEntries(entries):undefined;
}

export function cadComponentFaceLayout(meshes:readonly CadModelMesh[]|undefined,id:string) {
  return meshes?.find(mesh=>mesh.id===`${id}_0`)?.faceLayout;
}

export function cadFaceAssignments(slots:CadFaceMaterialSlots|undefined,layout:CadFaceLayout|undefined) {
  return slots&&layout?.stamp===slots.stamp?slots.faces:undefined;
}

export function cadEditFaceMaterials(value:CadModelFaceMaterials|undefined,layout:CadFaceLayout,edit:CadFaceMaterialEdit,
  library?:CadMaterialLibrary):CadModelFaceMaterials|null|undefined {
  if(edit.stamp!==layout.stamp||edit.materialId!==null&&!materialExists(library,edit.materialId))return null;
  const current=value&&Object.hasOwn(value,edit.id)?value[edit.id]:undefined;
  const existing=cadFaceAssignments(current,layout);
  const slots=new Set(current?.slots);
  const faces=new Map(Object.entries(existing??{}).map(([ordinal,id])=>[Number(ordinal),id]));
  if(edit.kind==='assign'){
    if(!edit.faces.length||edit.faces.some(face=>!Number.isSafeInteger(face)||face<0||face>=layout.ends.length))return null;
    for(const face of edit.faces){
      if(edit.materialId===null)faces.delete(face);
      else faces.set(face,edit.materialId);
    }
  }
  if(edit.kind==='remove'){
    slots.delete(edit.materialId);
    for(const [face,id] of faces)if(id===edit.materialId)faces.delete(face);
  }else if(edit.materialId!==null)slots.add(edit.materialId);
  const next=new Map(Object.entries(value??{}));
  if(slots.size)next.set(edit.id,{stamp:layout.stamp,slots:[...slots],faces:Object.fromEntries(faces)});
  else next.delete(edit.id);
  return next.size?Object.fromEntries(next):undefined;
}

export function cadRetainFaceMaterials(value:CadModelFaceMaterials|undefined,components:readonly {id:string}[],
  meshes?:readonly CadModelMesh[]):CadModelFaceMaterials|undefined {
  if(!value)return;
  const ids=new Set(components.map(component=>component.id));
  const layouts=meshes&&new Map(meshes.map(mesh=>[mesh.id,mesh.faceLayout]));
  let changed=false;
  const entries=Object.entries(value).flatMap(([id,slots])=>{
    if(!ids.has(id)){changed=true;return [];}
    const layout=layouts?.get(`${id}_0`);
    if(!layout)return [[id,slots] as const];
    const faces=layout.stamp===slots.stamp?Object.entries(slots.faces).filter(([face])=>Number(face)<layout.ends.length):[];
    if(layout.stamp===slots.stamp&&faces.length===Object.keys(slots.faces).length)return [[id,slots] as const];
    changed=true;
    return [[id,{...slots,stamp:layout.stamp,faces:Object.fromEntries(faces)}] as const];
  });
  return !changed?value:entries.length?Object.fromEntries(entries):undefined;
}

export function cadCopyFaceMaterials(value:CadModelFaceMaterials|undefined,sourceIds:readonly string[],copies:readonly {id:string}[]) {
  if(!value)return;
  const additions=copies.flatMap(({id},index)=>Object.hasOwn(value,sourceIds[index])?[[id,value[sourceIds[index]]] as const]:[]);
  return additions.length?{...value,...Object.fromEntries(additions)}:value;
}

export function cadRemoveFaceMaterial(value:CadModelFaceMaterials|undefined,materialId:string):CadModelFaceMaterials|undefined {
  if(!value)return;
  const entries=Object.entries(value).flatMap(([id,part])=>{
    const slots=part.slots.filter(slot=>slot!==materialId);
    if(!slots.length)return [];
    return [[id,slots.length===part.slots.length?part:{...part,slots,
      faces:Object.fromEntries(Object.entries(part.faces).filter(([,material])=>material!==materialId))}] as const];
  });
  return entries.length?Object.fromEntries(entries):undefined;
}
