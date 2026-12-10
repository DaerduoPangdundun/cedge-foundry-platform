import "../../../styles/vendor/blueprint-context-menu.scss";
import {cadIsNavigationContextMenu} from './cadViewportNavigationContextMenu';
import {Classes,ContextMenuPopover,Menu,MenuItem} from '@blueprintjs/core';
import {useLayoutEffect,useMemo,useRef,useState,type MouseEvent as ReactMouseEvent} from 'react';

export type CadViewportContextAction={id:string;label:string;disabled?:boolean;run():void};
export type CadViewportContextFocusPorts={captureFocusLease():{readonly target:HTMLElement;isCurrent():boolean}|null;isFocusOwnerCurrent():boolean};
type Lease=NonNullable<ReturnType<CadViewportContextFocusPorts['captureFocusLease']>>;
type Opening={nonce:number;owner:object;ownerCurrent:()=>boolean;lease:Lease;actions:readonly CadViewportContextAction[];offset:{left:number;top:number};open:boolean;restore:boolean;invalid:boolean;node?:HTMLElement;dispose?:()=>void};

/** React-owned menu: commands and focus continuation belong to one committed opening. */
export function useCadViewportContextMenu({actions,isDarkTheme=false,captureFocusLease,isFocusOwnerCurrent}:CadViewportContextFocusPorts&{actions:readonly CadViewportContextAction[];isDarkTheme?:boolean}){
 const owner=useMemo(()=>({}),[captureFocusLease,isFocusOwnerCurrent]);
 const live=useRef<{owner:object;actions:readonly CadViewportContextAction[]}>();
 const current=useRef<Opening>(),serial=useRef(0);
 const [opening,setOpening]=useState<Opening>();
 useLayoutEffect(()=>{const next={owner,actions};live.current=next;return()=>{if(live.current===next)live.current=undefined;};},[owner,actions]);
 useLayoutEffect(()=>{
  const previous=current.current;
  if(previous&&(previous.owner!==owner||!previous.ownerCurrent()||!previous.lease.isCurrent())){previous.dispose?.();current.current=undefined;setOpening(undefined);}
 });
 useLayoutEffect(()=>()=>{current.current?.dispose?.();current.current=undefined;},[]);
 function valid(o:Opening){return current.current===o&&live.current?.owner===o.owner&&o.ownerCurrent()&&o.lease.isCurrent();}
 function close(o:Opening,restore:boolean){if(current.current!==o||(!o.open&&!restore))return;o.restore=restore&&!o.invalid;o.open=false;setOpening({...o});}
 function begin(o:Opening,node:HTMLElement){
  if(!valid(o))return;o.node=node;o.dispose?.();
  const doc=node.ownerDocument,win=doc.defaultView,overlay=node.closest<HTMLElement>(`.${Classes.OVERLAY}`)??node;
  const intent=(event:Event)=>{if(current.current!==o||!o.restore)return;
   if(event.type==='focusin'){
    const target=event.target;
    if(target instanceof Element&&target.closest('input,textarea,select,[contenteditable="true"],[role="dialog"]')){o.invalid=true;return;}
    if(target instanceof Node&&overlay.contains(target))return;
   }o.invalid=true;
  };
  const escape=(event:KeyboardEvent)=>{if(event.key!=='Escape'||!valid(o))return;event.preventDefault();event.stopPropagation();close(o,true);};
  overlay.addEventListener('keydown',escape,true);doc.addEventListener('focusin',intent,true);doc.addEventListener('pointerdown',intent,true);doc.addEventListener('keydown',intent,true);win?.addEventListener('blur',intent,true);
  o.dispose=()=>{overlay.removeEventListener('keydown',escape,true);doc.removeEventListener('focusin',intent,true);doc.removeEventListener('pointerdown',intent,true);doc.removeEventListener('keydown',intent,true);win?.removeEventListener('blur',intent,true);};
 }
 function finished(o:Opening,node:HTMLElement){
  if(current.current!==o||o.node!==node)return;
  o.dispose?.();o.dispose=undefined;
  const restore=o.restore&&!o.invalid&&valid(o),target=o.lease.target,doc=node.ownerDocument,active=doc.activeElement,overlay=node.closest(`.${Classes.OVERLAY}`);
  current.current=undefined;setOpening(undefined);
  if(!restore||!target.isConnected||target.ownerDocument!==doc||target.closest('[hidden],[inert],[aria-hidden="true"]'))return;
  if(active&&active!==doc.body&&!node.contains(active)&&!overlay?.contains(active))return;
  target.focus({preventScroll:true});
 }
 function run(o:Opening,action:CadViewportContextAction){
  if(!o.open||!valid(o))return;
  const latest=live.current?.actions.find(candidate=>candidate.id===action.id);
  if(!latest||latest.disabled){close(o,false);return;}
  close(o,true);try{latest.run();if(!valid(o)||o.lease.target.closest('[hidden],[inert],[aria-hidden="true"]'))o.invalid=true;}catch(cause){o.invalid=true;throw cause;}
 }
 function onContextMenu(event:ReactMouseEvent<HTMLElement>){
  if((event.defaultPrevented||event.nativeEvent.defaultPrevented)&&!cadIsNavigationContextMenu(event.nativeEvent))return;
  if(event.target!==event.currentTarget&&!(event.target instanceof HTMLCanvasElement))return;
  event.preventDefault();
  if(live.current?.owner!==owner||!isFocusOwnerCurrent())return;
  const lease=captureFocusLease();if(!lease?.isCurrent())return;
  current.current?.dispose?.();
  const next:Opening={nonce:++serial.current,owner,ownerCurrent:isFocusOwnerCurrent,lease,actions:live.current.actions,offset:{left:event.clientX,top:event.clientY},open:true,restore:false,invalid:false};
  current.current=next;setOpening(next);
 }
 const o=current.current,shown=opening&&o&&opening.nonce===o.nonce?o:undefined;
 const element=shown?<ContextMenuPopover key={shown.nonce} isOpen={shown.open&&live.current?.owner===owner&&shown.owner===owner} isDarkTheme={isDarkTheme} targetOffset={shown.offset}
  onOpening={node=>begin(shown,node)} onClosed={node=>finished(shown,node)} onClose={()=>close(shown,false)}
  content={<Menu>{actions.map(action=><MenuItem key={action.id} text={action.label} disabled={action.disabled} onClick={()=>run(shown,action)}/>)}</Menu>}/>:null;
 return {onContextMenu,element};
}
