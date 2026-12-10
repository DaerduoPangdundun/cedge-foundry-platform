import {useCallback,useLayoutEffect,useRef,useState,type SetStateAction} from 'react';
import type {CadModelHistoryContext} from '../modeling/useCadModeling';

type Input={projectId:string;history?:CadModelHistoryContext;componentIds:readonly string[];activeId:string;
 selectedIds?:readonly string[];onSelectedIdsChange?:(value:SetStateAction<readonly string[]>)=>void};
const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((id,index)=>id===b[index]);
const empty:readonly string[]=[];
function reconcile(ids:readonly string[],valid:ReadonlySet<string>,active:string):readonly string[]{
 if(!active||!valid.has(active))return ids.length?empty:ids;
 const next=ids.includes(active)?[...new Set(ids)].filter(id=>valid.has(id)):[active];
 return same(ids,next)?ids:next;
}

/** Workspace object groups; subelement selection belongs to the drafting canvas. */
export function useCadObjectSelection({projectId,history,componentIds,activeId,selectedIds:controlledIds,onSelectedIdsChange}:Input){
 const owner=JSON.stringify([projectId,history?.scopeId??null]);
 const ownerRef=useRef(owner);
 // A suspended candidate render must not redirect events from the committed UI.
 const controlled=useRef({enabled:controlledIds!==undefined,onChange:onSelectedIdsChange});
 useLayoutEffect(()=>{ownerRef.current=owner;controlled.current={enabled:controlledIds!==undefined,onChange:onSelectedIdsChange};});
 const [selection,setSelection]=useState<{owner:string;ids:readonly string[]}>(()=>({owner,ids:[]}));
 const revision=useRef(0);
 const setSelectedIds=useCallback((value:SetStateAction<readonly string[]>)=>{
  if(controlled.current.enabled){controlled.current.onChange?.(value);return;}
  revision.current++;
  const target=ownerRef.current;
  setSelection(previous=>({owner:target,ids:typeof value==='function'?value(previous.owner===target?previous.ids:[]):value}));
 },[]);
 const snapshots=useRef(new Map<string,readonly string[]>());
 const navigation=useRef({owner,version:history?.navigationVersion??0});
 const suspended=useRef<number>();
 const valid=new Set(componentIds);
 const selectedIds=controlledIds===undefined?reconcile(selection.owner===owner?selection.ids:[],valid,activeId)
  :[...new Set(controlledIds)].filter(id=>valid.has(id));
 useLayoutEffect(()=>{
  if(controlledIds!==undefined)return;
  if(navigation.current.owner!==owner){
   snapshots.current.clear();suspended.current=undefined;
   navigation.current={owner,version:history?.navigationVersion??0};
  }
  if(history){
   const retained=new Set(history.retainedEntryIds);
   for(const key of snapshots.current.keys())if(!retained.has(key))snapshots.current.delete(key);
   // Keep the outgoing snapshot while native work or raw navigation is pending.
   if(!history.ready){suspended.current??=revision.current;return;}
  }
  const navigated=!!history&&navigation.current.version!==history.navigationVersion;
  const saved=history?.entryId?snapshots.current.get(history.entryId):undefined;
  const mayRestore=suspended.current===undefined||suspended.current===revision.current;
  const next=reconcile(navigated&&saved&&mayRestore?saved:selectedIds,valid,activeId);
  if(history?.entryId)snapshots.current.set(history.entryId,next);
  navigation.current={owner,version:history?.navigationVersion??0};suspended.current=undefined;
  if(selection.owner!==owner||!same(selection.ids,next))setSelection({owner,ids:next});
 });
 return {selectedIds,setSelectedIds};
}
