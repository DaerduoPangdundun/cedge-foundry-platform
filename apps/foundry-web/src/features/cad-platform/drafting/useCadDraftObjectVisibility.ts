import {useEffect,useMemo,useRef,useState} from 'react';
/** View-only state: never put visibility into modeling parameters or quantities. */
export function useCadDraftObjectVisibility(owner:string,ids:readonly string[]){
 const [state,setState]=useState<{owner:string;hidden:string[]}>({owner,hidden:[]});
 const live=useRef(owner);live.current=owner;
 const signature=JSON.stringify(ids),valid=useMemo(()=>new Set(ids),[ids]);
 const hidden=useMemo(()=>state.owner===owner?state.hidden.filter(id=>valid.has(id)):[],[state,owner,valid]);
 useEffect(()=>{setState(previous=>previous.owner===owner?{owner,hidden:previous.hidden.filter(id=>valid.has(id))}:{owner,hidden:[]});},[owner,signature]);
 function update(change:(previous:readonly string[])=>string[]){if(live.current!==owner)return;setState(previous=>({owner,hidden:[...new Set(change(previous.owner===owner?previous.hidden.filter(id=>valid.has(id)):[]))].filter(id=>valid.has(id))}));}
 return {isCurrent:()=>live.current===owner,hiddenIds:hidden,hide:(selected:readonly string[])=>update(previous=>[...previous,...selected]),
  hideOthers:(selected:readonly string[])=>update(previous=>[...previous,...ids.filter(id=>!selected.includes(id))]),
  reveal:(selected:readonly string[])=>update(previous=>previous.filter(id=>!selected.includes(id))),
  showAll:()=>update(()=>[]),toggle:(id:string)=>update(previous=>previous.includes(id)?previous.filter(value=>value!==id):[...previous,id])};
}
export function cadDraftObjectVisibilityCopy(locale:string){return locale.startsWith('zh')?{
 hide:'隐藏选中物体',others:'隐藏未选物体',show:'显示隐藏物体',hint:'仅影响二维视图；算量、保存和导出包含全部构件。'
}:{hide:'Hide selected objects',others:'Hide unselected objects',show:'Show hidden objects',hint:'Only affects the 2D view; quantities, saved scenes and exports include every component.'};}
