import {Classes,Popover,type PopoverProps} from '@blueprintjs/core';
import {useCallback,useLayoutEffect,useRef,useState,type KeyboardEventHandler} from 'react';

/** Blueprint's close path accepts native KeyboardEvent, but its automatic
 * Escape focus-return detection reads only SyntheticEvent.nativeEvent. Keep
 * CAD keyboard dismissal accessible without returning focus after a pointer
 * action, which could steal it from a newly opened editor or dialog. */
export interface CadPopoverFocusCycle {
 readonly token:object;
 onClosed:(token:object,node:HTMLElement)=>void;
}
export type CadStablePopoverProps=PopoverProps&{focusCycle?:CadPopoverFocusCycle};
export function CadStablePopover(props:CadStablePopoverProps){
 const {focusCycle,...vendorProps}=props;
 const liveCycle=useRef(focusCycle);
 useLayoutEffect(()=>{
  liveCycle.current=focusCycle;
  return()=>{if(liveCycle.current===focusCycle)liveCycle.current=undefined;};
 },[focusCycle]);
 const {onClose,onOpening,onClosed,onInteraction,renderTarget,shouldReturnFocusOnClose}=props;
 const controlled=props.isOpen!=null;
 const [localOpen,setLocalOpen]=useState(props.defaultIsOpen??false);
 useLayoutEffect(()=>{if(!controlled&&props.disabled)setLocalOpen(false);},[controlled,props.disabled]);
 const interaction=useCallback<NonNullable<PopoverProps['onInteraction']>>((open,event)=>{
  if(!controlled)setLocalOpen(open);
  onInteraction?.(open,event);
 },[controlled,onInteraction]);
 const escapeReason=useRef(false),opener=useRef<HTMLElement|null>(null);
 const trapEscape=useRef<((event:KeyboardEvent)=>void)|null>(null);
 const trapListener=useRef<{node:HTMLElement;remove:()=>void}|null>(null);
 useLayoutEffect(()=>()=>{trapListener.current?.remove();trapListener.current=null;},[]);
 const committed=useRef({onClosed,shouldReturnFocusOnClose});
 useLayoutEffect(()=>{committed.current={onClosed,shouldReturnFocusOnClose};},[onClosed,shouldReturnFocusOnClose]);
 const opening=useCallback<NonNullable<PopoverProps['onOpening']>>((...args)=>{
  liveCycle.current=focusCycle;
  escapeReason.current=false;
  const active=args[0].ownerDocument.activeElement;
  opener.current=active instanceof HTMLElement?active:null;
  trapListener.current?.remove();trapListener.current=null;
  const overlay=args[0].closest(`.${Classes.OVERLAY}`);
  if(overlay){
   // Autofocus initially lands in Overlay's sibling focus trap, outside the
   // content boundary. Own Escape there too, scoped to this exact overlay.
   const key=(event:Event)=>{
    const target=event.target;
    if(target instanceof HTMLElement&&target.closest(`.${Classes.OVERLAY}`)===overlay&&(target.classList.contains(Classes.OVERLAY_START_FOCUS_TRAP)||target.classList.contains(Classes.OVERLAY_END_FOCUS_TRAP)))trapEscape.current?.(event as KeyboardEvent);
   };
   overlay.addEventListener('keydown',key,true);
   trapListener.current={node:args[0],remove:()=>overlay.removeEventListener('keydown',key,true)};
  }
  onOpening?.(...args);
 },[onOpening,focusCycle]);
 const close=useCallback<NonNullable<PopoverProps['onClose']>>((event)=>{
  const supplied=event as unknown as {nativeEvent?:{type?:unknown;key?:unknown};type?:unknown;key?:unknown}|undefined;
  const native=supplied?.nativeEvent??supplied;
  // Controlled Popover updates can repeat close without an event. Preserve
  // the real dismissal reason until the next opening, rather than clearing
  // an Escape result before the exit transition returns keyboard focus.
  if(native!=null)escapeReason.current=(native.type==='keydown'||native.type==='keyup')&&native.key==='Escape';
  onClose?.(event);
 },[onClose]);
 const target=useCallback<NonNullable<PopoverProps['renderTarget']>>((attributes)=>renderTarget!({...attributes,onKeyDown:event=>{
  // A fast Escape can reach the opener before Overlay's autofocus RAF. The
  // opener is outside the portal's keyboard boundary, so dismiss it locally.
  if(event.key==='Escape'&&attributes.isOpen&&props.canEscapeKeyClose!==false){
   event.preventDefault();event.stopPropagation();
   if(event.currentTarget instanceof HTMLElement)opener.current=event.currentTarget;
   close(event);interaction(false,event);
  }else attributes.onKeyDown?.(event);
 }}),[renderTarget,close,interaction,props.canEscapeKeyClose]);
 // Popover forces Overlay focus-return for a synthetic Escape, even when its
 // public shouldReturnFocusOnClose is false. TransitionGroup can retain that
 // forced value until exit and steal focus from a later canvas pointer intent.
 // Close through our public controlled port before Escape reaches Overlay.
 // A bubbling content boundary still lets a nested menu consume its own key.
 const contentKeyDown=useCallback<KeyboardEventHandler<HTMLDivElement>>(event=>{
  if(event.key!=='Escape'||event.defaultPrevented||props.canEscapeKeyClose===false)return;
  event.preventDefault();event.stopPropagation();close(event);interaction(false,event);
 },[close,interaction,props.canEscapeKeyClose]);
 useLayoutEffect(()=>{
  trapEscape.current=event=>{
   if(event.key!=='Escape'||event.defaultPrevented||props.canEscapeKeyClose===false)return;
   event.preventDefault();event.stopPropagation();
   // Blueprint already supplies native events through this public port for
   // autoFocus=false. Keep the actual event; do not invent a nativeEvent flag.
   const native=event as unknown as Parameters<NonNullable<PopoverProps['onClose']>>[0];
   close(native);interaction(false,native);
  };
 },[close,interaction,props.canEscapeKeyClose]);
 // TransitionGroup retains the last OPEN child during its exit animation,
 // including that render's focus-return prop. A stable exit callback reads the
 // actual close reason instead of depending on a closing render reaching it.
 const closed=useCallback<NonNullable<PopoverProps['onClosed']>>((...args)=>{
  if(trapListener.current?.node===args[0]){trapListener.current.remove();trapListener.current=null;}
  const target=opener.current,live=committed.current;
  if(escapeReason.current&&live.shouldReturnFocusOnClose!==false&&target?.isConnected){
   const active=target.ownerDocument.activeElement;
   // Overlay's keyboard focus traps are siblings of the transitioning content.
   // They belong to this closing overlay, unlike a newly focused dialog.
   const overlay=args[0].closest(`.${Classes.OVERLAY}`);
   if(!active||active===target.ownerDocument.body||args[0].contains(active)||overlay?.contains(active))target.focus({preventScroll:true});
  }
  escapeReason.current=false;
  live.onClosed?.(...args);
 },[]);
 // Opt-in cycles bind retained transition callbacks to their original opening.
 // Default callers keep the exact stable callback and Escape contract above.
 const cycleClosed=useCallback<NonNullable<PopoverProps['onClosed']>>((...args)=>{
  if(!focusCycle){closed(...args);return;}
  focusCycle.onClosed(focusCycle.token,args[0]);
  if(liveCycle.current?.token!==focusCycle.token)return;
  closed(...args);
 },[focusCycle,closed]);
 // Use the public controlled port even for locally owned visibility. Blueprint
 // then clears its previous Escape flag on the controlled close replay; an
 // uncontrolled reopen otherwise retains it and can steal a new dialog's focus
 // after a later pointer dismissal. Default focus return is owned by closed().
 return <Popover {...vendorProps} content={props.content?<div style={{display:'contents'}} onKeyDown={contentKeyDown}>{props.content}</div>:props.content} renderTarget={renderTarget?target:undefined} isOpen={controlled?props.isOpen:localOpen} onInteraction={interaction} onOpening={opening} onClose={close} onClosed={focusCycle?cycleClosed:closed} shouldReturnFocusOnClose={shouldReturnFocusOnClose??false}/>;
}
