import {useId,useLayoutEffect,useRef,useState} from 'react';
import type {CadViewportProjection} from './cadViewportCamera';
import type {CadViewportLocalViewEvent,CadViewportLocalViewRequest} from './cadViewportLocalView';

export interface CadLocalViewOptions {
 ownerKey?:string;
 selectedIds?:readonly string[];
 availableIds?:readonly string[];
 /** Unmounting the model viewport must also end its view-only session. */
 active?:boolean;
}
/** Selection is read once on entry. Only the renderer may prune missing members. */
export function useCadLocalViewState(selectedId:string,hasModel:boolean,options:CadLocalViewOptions,onProjection:(value:CadViewportProjection)=>void){
 const fallback=useId(),ownerKey=options.ownerKey??fallback,enabled=hasModel&&options.active!==false;
 const [request,setRequest]=useState<CadViewportLocalViewRequest>();
 const localView=enabled&&request?.ownerKey===ownerKey?request:undefined;
 const sequence=useRef(0);
 const committed=useRef({ownerKey,enabled,selectedIds:options.selectedIds??(selectedId?[selectedId]:[]),availableIds:options.availableIds,onProjection});
 const pending=useRef<CadViewportLocalViewRequest>();
 const exiting=useRef(false);
 const entered=useRef(false);
 useLayoutEffect(()=>{
  const changed=committed.current.ownerKey!==ownerKey||!enabled;
  committed.current={ownerKey,enabled,selectedIds:options.selectedIds??(selectedId?[selectedId]:[]),availableIds:options.availableIds,onProjection};
  if(changed){pending.current=undefined;exiting.current=false;entered.current=false;setRequest(undefined);}
 },[ownerKey,enabled,selectedId,options.selectedIds,options.availableIds,onProjection]);
 const toggleIsolation=()=>{
  const current=committed.current;
  if(exiting.current)return;
  if(pending.current?.ownerKey===current.ownerKey){exiting.current=entered.current;if(!entered.current)pending.current=undefined;setRequest(undefined);return;}
  if(!current.enabled)return;
  const ids=Array.from(new Set(current.selectedIds));
  const available=current.availableIds?new Set(current.availableIds):undefined;
  if(!ids.length||available&&ids.some(id=>!available.has(id)))return;
  const next:CadViewportLocalViewRequest={ownerKey:current.ownerKey,sessionId:++sequence.current,ids,frameSelected:true};
  pending.current=next;setRequest(next);
 };
 const onLocalViewChange=(event:CadViewportLocalViewEvent)=>{
  const current=committed.current,active=pending.current;
  if(!current.enabled||event.ownerKey!==current.ownerKey||!active||event.sessionId!==active.sessionId)return;
  if(event.active){if(exiting.current)return;entered.current=true;const next={...active,ids:[...event.ids]};pending.current=next;setRequest(next);}
  else {pending.current=undefined;exiting.current=false;entered.current=false;setRequest(undefined);current.onProjection(event.projection);}
 };
 return {viewportOwner:ownerKey,localView,onLocalViewChange,toggleIsolation};
}
