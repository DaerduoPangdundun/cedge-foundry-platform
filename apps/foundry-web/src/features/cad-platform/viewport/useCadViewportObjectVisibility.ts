import {useCallback,useLayoutEffect,useMemo,useRef,useState} from 'react';
export interface CadViewportHideSelectionRequest {
 readonly ids:readonly string[];
 readonly selectedIds:readonly string[];
 readonly activeId:string;
}
export interface CadViewportObjectVisibilityOptions {
 readonly scope:string;
 readonly ids:readonly string[];
 readonly selectedIds:readonly string[];
 /** Stored active identity survives visibility changes independently of membership. */
 readonly activeId?:string;
 readonly onSelectionChange:(ids:string[],activeId:string)=>void;
}
const equal=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((v,i)=>v===b[i]);
function validate(ids:readonly string[]):{valid:boolean;ids:string[]}{
 if(!Array.isArray(ids))return {valid:false,ids:[]};const unique=new Set<string>();
 for(const id of ids){if(typeof id!=='string'||!id||unique.has(id))return {valid:false,ids:[]};unique.add(id);}return {valid:true,ids:[...ids]};
}
type Owner=object;
type Snapshot={owner:Owner;ids:string[];known:Set<string>;hidden:Set<string>;selected:string[];activeId:string|undefined;validIds:boolean;validSelection:boolean;notify:CadViewportObjectVisibilityOptions['onSelectionChange']};
/** Accepted-object visibility is ephemeral display state, never a model/history/export edit.
 * Event authority comes from the last layout commit: abandoned renders cannot
 * change the gate or invalidate still-committed controls. */
export function useCadViewportObjectVisibility({scope,ids,selectedIds,activeId,onSelectionChange}:CadViewportObjectVisibilityOptions){
 const input=validate(ids),selection=validate(selectedIds),idKey=JSON.stringify(input.ids),selectedKey=JSON.stringify(selection.ids);
 const ordered=useMemo(()=>input.ids,[idKey,input.valid]),selected=useMemo(()=>selection.ids,[selectedKey,selection.valid]),owner=useMemo(()=>({}),[scope]);
 const [state,setState]=useState<{owner:Owner;hidden:readonly string[]}>(()=>({owner,hidden:[]}));
 const stored=new Set(state.owner===owner?state.hidden:[]),hiddenIds=ordered.filter(id=>stored.has(id)),hiddenKey=JSON.stringify(hiddenIds),known=new Set(ordered);
 const validSelection=input.valid&&selection.valid&&selected.every(id=>known.has(id));
 const current=useRef<Snapshot|null>(null);
 useLayoutEffect(()=>{
  const snapshot:Snapshot={owner,ids:ordered,known:new Set(ordered),hidden:new Set(hiddenIds),selected:[...selected],activeId,validIds:input.valid,validSelection,notify:onSelectionChange};current.current=snapshot;
  setState(previous=>previous.owner===owner&&equal(previous.hidden,hiddenIds)?previous:{owner,hidden:hiddenIds});
  return ()=>{if(current.current===snapshot)current.current=null;};
 },[owner,ordered,selected,activeId,input.valid,validSelection,onSelectionChange,hiddenKey]);
 const isCurrent=useCallback(()=>current.current?.owner===owner,[owner]);
 const perform=useCallback((kind:'selected'|'unselected'|'all'|'toggle',id?:string):boolean=>{
  const c=current.current;if(!c||c.owner!==owner||!c.validIds)return false;
  const next=new Set(c.hidden);let nextSelection:string[]|undefined;
  if(kind==='selected'||kind==='unselected'){
   if(!c.validSelection)return false;const visibleSelected=c.selected.filter(value=>!c.hidden.has(value));if(kind==='selected'&&!visibleSelected.length)return false;
   if(kind==='selected')for(const value of visibleSelected)next.add(value);
   else{const keep=new Set(visibleSelected);for(const value of c.ids)if(!keep.has(value))next.add(value);}
   nextSelection=c.selected.filter(value=>!next.has(value));
  }else if(kind==='all'){
   const restored=c.ids.filter(value=>c.hidden.has(value));if(!restored.length)return false;next.clear();const selectedKnown=new Set<string>();nextSelection=[];
   for(const value of [...c.selected.filter(value=>!c.hidden.has(value)),...restored])if(c.known.has(value)&&!selectedKnown.has(value)){selectedKnown.add(value);nextSelection.push(value);}
  }else{
   if(id===undefined||!c.known.has(id))return false;
   if(next.has(id))next.delete(id);else{next.add(id);if(c.selected.includes(id)){const seen=new Set<string>();nextSelection=c.selected.filter(value=>{if(!c.known.has(value)||next.has(value)||seen.has(value))return false;seen.add(value);return true;});}}
  }
  const hidden=c.ids.filter(value=>next.has(value)),changed=!equal(hidden,c.ids.filter(value=>c.hidden.has(value)));if(!changed)return false;
  c.hidden=next;setState({owner,hidden});
  if(nextSelection&&!equal(nextSelection,c.selected)){
   c.selected=nextSelection;
   c.validSelection=true;
   let active=nextSelection.at(-1)??'';
   if(c.activeId!==undefined)active=c.known.has(c.activeId)?c.activeId:'';
   c.notify([...nextSelection],active);
  }
  return true;
 },[owner]);
 const hideSelected=useCallback(()=>perform('selected'),[perform]),hideUnselected=useCallback(()=>perform('unselected'),[perform]),showAll=useCallback(()=>perform('all'),[perform]),toggle=useCallback((id:string)=>perform('toggle',id),[perform]);
 const hideObjects=useCallback((request:CadViewportHideSelectionRequest):boolean=>{
  const c=current.current;
  if(!c||c.owner!==owner||!c.validIds||!request||typeof request!=='object')return false;
  const targets=validate(request.ids),selection=validate(request.selectedIds);
  if(!targets.valid||!selection.valid||!targets.ids.length
   ||typeof request.activeId!=='string'||request.activeId!==''&&!c.known.has(request.activeId))return false;
  const selectedSet=new Set(selection.ids);
  if(selection.ids.some(id=>!c.known.has(id))||targets.ids.some(id=>!selectedSet.has(id)))return false;
  if(current.current!==c||!targets.ids.some(id=>!c.hidden.has(id)))return false;
  const hidden=new Set([...c.hidden,...targets.ids]);
  const selected=selection.ids.filter(id=>!hidden.has(id));
  c.hidden=hidden;c.selected=selected;c.activeId=request.activeId;c.validSelection=true;
  setState({owner,hidden:c.ids.filter(id=>hidden.has(id))});
  // The parent may still have the prior click queued. Publish against the complete
  // supplied intent even when the result equals this hook's older committed props.
  c.notify([...selected],request.activeId);
  return true;
 },[owner]);
 const unhideAll=useCallback(():boolean=>{
  const c=current.current;
  if(!c||c.owner!==owner||!c.validIds||!c.hidden.size)return false;
  c.hidden=new Set();setState({owner,hidden:[]});
  return true;
 },[owner]);
 const visibleIds=useMemo(()=>ordered.filter(id=>!stored.has(id)),[ordered,hiddenKey,owner]);
 const visibleSelected=validSelection?selected.filter(id=>!stored.has(id)):[];
 const canToggle=useCallback((id:string)=>{const c=current.current;return !!c&&c.owner===owner&&c.validIds&&c.known.has(id);},[owner]);
 // Read committed state at event time: a hide and a stale canvas/tree callback can
 // happen in one event batch before React renders the updated hiddenIds prop.
 const isVisible=useCallback((id:string)=>{const c=current.current;return !!c&&c.owner===owner&&c.validIds&&c.known.has(id)&&!c.hidden.has(id);},[owner]);
 const isHidden=useCallback((id:string)=>{const c=current.current;return !!c&&c.owner===owner&&c.validIds&&c.known.has(id)&&c.hidden.has(id);},[owner]);
 return {hiddenIds,visibleIds,hideSelected,hideUnselected,showAll,hideObjects,unhideAll,toggle,isCurrent,canToggle,isVisible,isHidden,isValidIds:input.valid,isValidSelection:validSelection,canHideSelected:visibleSelected.length>0,canHideUnselected:visibleIds.some(id=>!visibleSelected.includes(id)),canShowAll:hiddenIds.length>0};
}
export type CadViewportObjectVisibility=ReturnType<typeof useCadViewportObjectVisibility>;
