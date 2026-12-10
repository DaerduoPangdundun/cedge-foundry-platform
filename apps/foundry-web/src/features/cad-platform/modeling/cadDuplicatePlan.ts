import {cadEditorObjectName} from '../i18n/cadEditorCopy';
import {cadModelComponentLimit} from '#shared/cad-model-preview';
import {cadSuffixModelObjectName,cadUniqueModelObjectName} from './cadModelObjectName';
import type {CadModelComponent} from './cadModelingContracts';
import {cadCopyTransform,cadValidTransform} from './cadObjectTransform';

export type CadDuplicatePlan={
 sourceIds:string[];
 sourceComponents:CadModelComponent[];
 /** Entire scene, preserving component order while sorting object keys. */
 sourceComponentsKey:string;
 sourceNamesKey:string;
 /** Explicit 3D naming policy. Absent retains the legacy drafting plan. */
 namingLocale?:string;
 copies:CadModelComponent[];
 names:Record<string,string>;
};
function canonical(value:unknown):unknown{
 if(Array.isArray(value))return value.map(canonical);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,item])=>[key,canonical(item)]));
 return value;
}
export function cadPrepareDuplicatePlan(document:{components:readonly CadModelComponent[];names:Readonly<Record<string,string>>;composition?:'assembly'},selectedIds:readonly string[],options?:{namingLocale:string}):CadDuplicatePlan|null{
 if(options!==undefined&&(!options||typeof options.namingLocale!=='string'))return null;
 const {components,names}=document,selected=new Set(selectedIds),taken=new Set(components.map(item=>item.id));
 if(!selectedIds.length||selected.size!==selectedIds.length||taken.size!==components.length||components.some(item=>!item.id)||selectedIds.some(id=>!taken.has(id))||components.length+selected.size>cadModelComponentLimit(document.composition))return null;
 const originals=components.filter(item=>selected.has(item.id));
 const sourceComponents=structuredClone(originals),copies:CadModelComponent[]=[],nextNames={...names};
 const usedNames=new Set([...Object.values(names),...components.map(item=>Object.hasOwn(names,item.id)?names[item.id]!:options?cadEditorObjectName(item,options.namingLocale):item.id)]);
 for(const original of originals){
  const stem=original.id.slice(0,55);let index=1,id=`${stem}_001`;
  while(taken.has(id))id=`${stem}_${String(++index).padStart(3,'0')}`;
  taken.add(id);const copy=structuredClone(original);copy.id=id;copies.push(copy);
  const fallback=options?cadEditorObjectName(original,options.namingLocale):original.id;
  const originalName=Object.hasOwn(names,original.id)?names[original.id]!:fallback;
  let name:string;
  if(options)name=cadUniqueModelObjectName(originalName,usedNames,fallback);
  else{
   let nameIndex=1;
   do{name=cadSuffixModelObjectName(originalName,nameIndex++);}while(usedNames.has(name));
  }
  usedNames.add(name);nextNames[id]=name;
 }
 return {sourceIds:originals.map(item=>item.id),sourceComponents,sourceComponentsKey:JSON.stringify(canonical(components)),sourceNamesKey:JSON.stringify(canonical(names)),...(options?{namingLocale:options.namingLocale}:{}),copies,names:nextNames};
}

/** Only world XY translation is permitted; callers never supply arbitrary candidates. */
export function cadTranslateDuplicatePlan(plan:CadDuplicatePlan,delta:readonly[number,number]):CadModelComponent[]|null{
 if(delta.length!==2||!Number.isFinite(delta[0])||!Number.isFinite(delta[1]))return null;
 const copies=structuredClone(plan.copies);
 for(const copy of copies){
  const transform=cadCopyTransform(copy.transform);
  if(!cadValidTransform(transform))return null;
  transform.location[0]+=delta[0];transform.location[1]+=delta[1];
  if(!cadValidTransform(transform))return null;
  if(delta[0]!==0||delta[1]!==0)copy.transform=transform;
 }
 return copies;
}
