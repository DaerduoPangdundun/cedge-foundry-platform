import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {cadValid3dCursorPosition,type Cad3dCursorPosition} from '../modeling/cad3dCursor';
import type {CadViewportCommand,CadViewportNavigationKind} from './cadViewportCamera';

/** Legacy navigation and native Cursor commands share one sequence. Cursor-only
 * commands additionally seal the capability lifetime so Source transitions cannot replay them. */
export function useCadViewportCommandState(ownerKey:string,active:boolean,cursorEnabled=false){
 const owner=useMemo(()=>({}),[ownerKey,active]),cursorOwner=useMemo(()=>({}),[owner,cursorEnabled]);
 const committed=useRef<object>(),cursorCommitted=useRef<object>();
 const [state,setState]=useState<{owner:object;cursorOwner?:object;value:CadViewportCommand}>();
 useLayoutEffect(()=>{committed.current=owner;return()=>{if(committed.current===owner)committed.current=undefined;};},[owner]);
 useLayoutEffect(()=>{if(!active||!cursorEnabled)return;cursorCommitted.current=cursorOwner;return()=>{if(cursorCommitted.current===cursorOwner)cursorCommitted.current=undefined;};},[active,cursorEnabled,cursorOwner]);
 const isCursorCurrent=()=>active&&cursorEnabled&&committed.current===owner&&cursorCommitted.current===cursorOwner;
 const publishCursor=(value:(sequence:number)=>CadViewportCommand):boolean=>{
  if(!isCursorCurrent())return false;
  setState(previous=>isCursorCurrent()?{owner,cursorOwner,value:value((previous?.value.sequence??0)+1)}:previous);
  return true;
 };
 return {
  command:active&&state?.owner===owner&&(!state.cursorOwner||cursorEnabled&&state.cursorOwner===cursorOwner)?state.value:undefined,
  send(kind:CadViewportNavigationKind,useCursorInit=false){
   if(!active||committed.current!==owner)return;
   setState(previous=>committed.current===owner?{owner,value:{sequence:(previous?.value.sequence??0)+1,kind,...(useCursorInit?{useCursorInit:true}:{})}}:previous);
  },
  centerCursor(point:Cad3dCursorPosition):boolean{
   if(!isCursorCurrent()||!cadValid3dCursorPosition(point))return false;
   const owned:Cad3dCursorPosition=Object.freeze([point[0],point[1],point[2]]);
   if(!isCursorCurrent())return false;
   return publishCursor(sequence=>({sequence,kind:'center-cursor',point:owned}));
  },
  cursorFit:()=>publishCursor(sequence=>({sequence,kind:'fit'})),
 };
}
