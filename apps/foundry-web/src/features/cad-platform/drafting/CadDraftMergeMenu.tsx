import {Button,Menu,MenuItem,Popover} from '@blueprintjs/core';
import {useRef} from 'react';
import {cadDraftMergeCopy,type CadDraftMergeMode} from './cadDraftMerge';
export function CadDraftMergeMenu({locale,open,onOpenChange,disabled,onMerge,onClosed}:{locale:string;open:boolean;onOpenChange:(open:boolean)=>void;disabled:boolean;onMerge:(mode:CadDraftMergeMode)=>void;onClosed?:()=>void}){
 const copy=cadDraftMergeCopy(locale),content=useRef<HTMLDivElement>(null);
 return <Popover placement="bottom-start" isOpen={open&&!disabled} onInteraction={onOpenChange} onOpened={()=>content.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()} onClosed={onClosed} inheritDarkTheme={false} content={<div ref={content} className="cad-draft-merge-menu" style={{color:'#263442',background:'#fff',maxWidth:300}} onPointerDown={event=>event.stopPropagation()} onPointerUp={event=>event.stopPropagation()} onKeyDown={event=>{
  event.stopPropagation();
  if(event.key==='Escape'){event.preventDefault();onOpenChange(false);return;}
  if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
  event.preventDefault();const items=[...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')],index=items.indexOf(document.activeElement as HTMLElement);
  items[event.key==='Home'?0:event.key==='End'?items.length-1:event.key==='ArrowDown'?(index+1)%items.length:index<0?items.length-1:(index-1+items.length)%items.length]?.focus();
 }}><Menu aria-label={copy.title}>{(['center','cursor','active'] as const).map(mode=><MenuItem key={mode} text={copy[mode]} disabled={disabled} onClick={()=>{onOpenChange(false);onMerge(mode);}}/>)}</Menu><p style={{fontSize:11,padding:'0 10px 10px',margin:0}}>{copy.note}</p></div>}><Button small text={copy.title} title={`${copy.title} · M`} rightIcon="caret-down" disabled={disabled} aria-expanded={open&&!disabled}/></Popover>;
}
