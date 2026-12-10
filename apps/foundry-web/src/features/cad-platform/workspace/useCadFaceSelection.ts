import {useState} from 'react';
import type {CadFaceLayout} from '#shared/cad-model-preview';
import type {CadComponentFace,CadFaceSelection} from '../modeling/cadModelFaceMaterials';
import type {CadViewportSelectionAction} from '../viewport/cadViewportInput';

export function useCadFaceSelection(scope:string,id:string,layout:CadFaceLayout|undefined,enabled:boolean) {
  const owner=JSON.stringify([scope,id,layout?.stamp]);
  const [saved,save]=useState<{owner:string;value:CadFaceSelection}>();
  const selection=enabled&&saved?.owner===owner?saved.value:undefined;
  const clear=()=>save(undefined);
  function select(faces:readonly number[]){
    if(enabled&&layout)save({owner,value:{id,stamp:layout.stamp,faces}});
  }
  function toggle(){
    if(selection)clear();
    else select([]);
  }
  function pick(hit:CadComponentFace|undefined,extend:boolean){
    if(!selection||!layout)return;
    if(!hit||hit.id!==id||hit.stamp!==layout.stamp){
      if(!extend)select([]);
      return;
    }
    if(!extend){select([hit.face]);return;}
    const next=new Set(selection.faces);
    if(next.has(hit.face))next.delete(hit.face);
    else next.add(hit.face);
    select([...next].sort((a,b)=>a-b));
  }
  function action(kind:CadViewportSelectionAction){
    if(!selection||!layout)return;
    if(kind==='deselect-all'){select([]);return;}
    const current=new Set(selection.faces);
    select(layout.ends.flatMap((_,face)=>kind==='select-all'||!current.has(face)?[face]:[]));
  }
  return {selection,toggle,clear,select,pick,action};
}
