import {useCallback,useLayoutEffect,useMemo,useRef} from 'react';

export type CadViewportFocusLease={readonly target:HTMLElement;isCurrent:()=>boolean};

/** DOM focus authority follows the committed viewer lifetime, never a render candidate. */
export function useCadViewportFocusTarget(ownerKey:string,active:boolean){
 const owner=useMemo(()=>({}),[ownerKey,active]);
 const live=useRef<{owner:object;active:boolean}>();
 const registrations=useRef(new WeakMap<object,{stage:HTMLElement}>());
 useLayoutEffect(()=>{
  const next={owner,active};live.current=next;
  return()=>{if(live.current===next)live.current=undefined;};
 },[owner,active]);
 const registerFocusTarget=useCallback((stage:HTMLElement)=>{
  const next={stage};registrations.current.set(owner,next);
  return()=>{if(registrations.current.get(owner)===next)registrations.current.delete(owner);};
 },[owner]);
 // React 18 callback refs clean up through null. Each owner closure retains only
 // its exact registration cleanup, so a late old ref cannot retire a newer owner.
 const focusTargetRef=useMemo(()=>{
  let attached:HTMLElement|null=null;
  let release:(()=>void)|undefined;
  return (stage:HTMLElement|null):void=>{
   if(stage===attached)return;
   release?.();
   attached=stage;
   release=stage?registerFocusTarget(stage):undefined;
  };
 },[registerFocusTarget]);
 // A drawing-mode Search may still own commands while its 3D target is inactive.
 const isFocusOwnerCurrent=useCallback(()=>live.current?.owner===owner,[owner]);
 const captureFocusLease=useCallback(():CadViewportFocusLease|null=>{
  const captured=registrations.current.get(owner),activation=live.current;
  if(!active||!isFocusOwnerCurrent()||!captured||!captured.stage.isConnected)return null;
  const target=captured.stage.querySelector<HTMLCanvasElement>('canvas')??captured.stage;
  const isCurrent=()=>isFocusOwnerCurrent()&&live.current===activation&&registrations.current.get(owner)===captured
   &&captured.stage.isConnected&&target.isConnected&&captured.stage.contains(target);
  return isCurrent()?{target,isCurrent}:null;
 },[owner,active,isFocusOwnerCurrent]);
 return {registerFocusTarget,focusTargetRef,captureFocusLease,isFocusOwnerCurrent};
}
