import {useLayoutEffect,useMemo,useRef} from 'react';
import {useCadDraftActivation} from '../modeling/useCadDraftActivation';
import {cadCursorToActive,cadCursorToSelection,cadSnapObjectOriginsToCursor,type Cad3dCursorPosition} from '../modeling/cad3dCursor';
import type {CadObjectGroupMember,CadObjectGroupPivotMode} from '../modeling/cadObjectGroupTransform';
import type {CadObjectGroupTransformItem} from '../modeling/cadObjectGroupTransformContracts';

type Options={
 ownerKey:string;enabled:boolean;canEdit:boolean;
 members:readonly CadObjectGroupMember[];activeId:string;pivotMode:CadObjectGroupPivotMode;
 activeObject?:CadObjectGroupMember|null;
 cursorPosition:Cad3dCursorPosition;setCursorPosition:(position:Cad3dCursorPosition)=>void;
 isCurrent:()=>boolean;commit:(items:readonly CadObjectGroupTransformItem[])=>boolean|Promise<boolean>;
};

/** Commands own a committed selection/cursor lifetime. The model controller owns
 * the confirmed transaction; later viewer-only cursor changes cannot revoke it. */
export function useCad3dCursorCommands(options:Options){
 const owner=useMemo(()=>({}),[options.ownerKey,options.enabled]);
 const {token,isCurrent}=useCadDraftActivation(owner);
 const live=useRef<(Options&{token:object})>();
 useLayoutEffect(()=>{const next={...options,token};live.current=next;return()=>{if(live.current===next)live.current=undefined;};});
 const current=()=>{
  const value=live.current;
  return value?.token===token&&isCurrent(token)&&value.enabled&&value.isCurrent()?value:null;
 };
 const point=(active=false)=>{
  const value=current();
  if(!value)return null;
  if(!active)return cadCursorToSelection(value.members,value.activeId,value.pivotMode);
  const reference=value.activeObject===undefined?value.members.find(member=>member.id===value.activeId):value.activeObject;
  return cadCursorToActive(reference);
 };
 const place=(active=false)=>{
  const value=current(),position=point(active);
  if(!value||!position||current()!==value)return false;
  value.setCursorPosition(position);return true;
 };
 const snap=(keepOffset:boolean):boolean|Promise<boolean>=>{
  const value=current();if(!value?.canEdit)return false;
  const result=cadSnapObjectOriginsToCursor(value.members,value.activeId,value.cursorPosition,keepOffset,value.pivotMode);
  if(!result.valid||current()!==value)return false;
  if(!result.changed)return true;
  return value.commit(result.items);
 };
 return {
  canCursorToSelected:Boolean(options.enabled&&cadCursorToSelection(options.members,options.activeId,options.pivotMode)),
  canCursorToActive:Boolean(options.enabled&&cadCursorToActive(options.activeObject===undefined?options.members.find(member=>member.id===options.activeId):options.activeObject)),
  canSelectionToCursor:options.enabled&&options.canEdit&&cadSnapObjectOriginsToCursor(options.members,options.activeId,options.cursorPosition,false,options.pivotMode).valid,
  canSelectionToCursorOffset:options.enabled&&options.canEdit&&cadSnapObjectOriginsToCursor(options.members,options.activeId,options.cursorPosition,true,options.pivotMode).valid,
  isCurrent:()=>Boolean(current()),
  cursorToSelected:()=>place(),cursorToActive:()=>place(true),
  cursorToWorldOrigin:()=>{const value=current();if(!value)return false;value.setCursorPosition([0,0,0]);return true;},
  selectionToCursor:()=>snap(false),selectionToCursorOffset:()=>snap(true),
 };
}
