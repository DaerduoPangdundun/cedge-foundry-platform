import {Button,Menu,MenuItem,Popover} from '@blueprintjs/core';
import {useCallback,useEffect,useRef,useState} from 'react';
import type {CadDraftRequest} from './cadDraftTypes';

type Action={kind:'finish'|'close-walls'|'close';text:string;hint:string;shortcut:string;disabled:boolean};
export function CadDraftFinishActions({actions,locked,onCommand,locale}:{actions:readonly Action[];locked:boolean;onCommand:(kind:CadDraftRequest['kind'])=>void;locale:string}){
 const [open,setOpen]=useState(false),trigger=useRef<HTMLButtonElement|null>(null),latest=useRef({actions,locked,onCommand});latest.current={actions,locked,onCommand};
 const disabled=locked||actions.every(action=>action.disabled),title=locale.startsWith('zh')?'完成绘制选项':'Finish drawing options',menuNode=useRef<HTMLUListElement|null>(null),focusAllowed=useRef(false);focusAllowed.current=open&&!disabled;
 useEffect(()=>{if(disabled)setOpen(false);},[disabled]);
 useEffect(()=>{
  const target=trigger.current;if(!open||!target||typeof ResizeObserver==='undefined')return;
  const observer=new ResizeObserver(entries=>{if(entries.some(entry=>entry.contentRect.width===0&&entry.contentRect.height===0)){setOpen(false);if(menuNode.current?.contains(document.activeElement))target.closest('.cad-draft-stage')?.querySelector<SVGSVGElement>('svg.cad-draft-canvas')?.focus({preventScroll:true});}});
  observer.observe(target);return()=>observer.disconnect();
 },[open]);
 const focusMenu=useCallback(()=>{const node=menuNode.current;if(focusAllowed.current&&node?.isConnected&&!node.contains(document.activeElement))node.querySelector<HTMLElement>('[role=menuitem]:not([aria-disabled=true])')?.focus();},[]);
 const menuRef=useCallback((node:HTMLUListElement|null)=>{menuNode.current=node;if(node)queueMicrotask(focusMenu);},[focusMenu]);
 function run(kind:Action['kind']){const now=latest.current;if(now.locked||now.actions.find(action=>action.kind===kind)?.disabled!==false)return;setOpen(false);trigger.current?.focus();now.onCommand(kind);}
 return <div className="cad-draft-finish-actions">
  <div className="cad-draft-finish-buttons">{actions.map(action=><Button key={action.kind} minimal small icon={action.kind==='finish'?'tick':'polygon-filter'} text={action.text} aria-label={action.text} title={`${action.hint} · ${action.shortcut}`} disabled={locked||action.disabled} onClick={()=>run(action.kind)}/>)}</div>
  <div className="cad-draft-finish-menu"><Popover placement="top-end" isOpen={open&&!disabled} onInteraction={setOpen} onOpened={focusMenu} autoFocus={false} enforceFocus={false} shouldReturnFocusOnClose={false} content={<Menu ulRef={menuRef} aria-label={title} onKeyDown={event=>{
   if((event.ctrlKey||event.metaKey)&&event.code==='KeyS')return;event.stopPropagation();if(event.ctrlKey||event.metaKey||event.altKey)return;
   if(event.key==='Escape'){event.preventDefault();setOpen(false);trigger.current?.focus();return;}
   const items=[...event.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]')].filter(item=>item.getAttribute('aria-disabled')!=='true'),index=items.indexOf(document.activeElement as HTMLElement);
   if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?items.length-1:event.key==='ArrowDown'?(index+1)%items.length:index<0?items.length-1:(index-1+items.length)%items.length;items[next]?.focus();}
   else if(event.key==='Enter'||event.key===' '){event.preventDefault();if(!event.repeat&&!event.nativeEvent.isComposing)items[index]?.click();}
  }}>{actions.map(action=><MenuItem key={action.kind} text={action.text} label={action.shortcut} title={action.hint} disabled={locked||action.disabled} onClick={()=>run(action.kind)}/>)}</Menu>}><Button ref={trigger} minimal small icon="tick" rightIcon="caret-down" text={locale.startsWith('zh')?'完成':'Finish'} aria-label={title} aria-expanded={open&&!disabled} title={title} disabled={disabled}/></Popover></div>
 </div>;
}
