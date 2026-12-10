import {useRef,type ReactNode} from 'react';

/** Only live, explicitly resolved object ownership makes a label selectable. */
export function CadDraftLabelTarget({target,label,onSelect,onInspect,children}:{target?:string;label?:(id:string)=>string;onSelect?:(id:string,extend:boolean)=>void;onInspect?:(id:string,active:boolean)=>void;children:ReactNode}){
 const hovered=useRef(false),focused=useRef(false);
 const active=target!==undefined&&onSelect!==undefined;
 return <g className={active?'cad-draft-label-target':undefined} pointerEvents={active?'all':'none'} role={active?'button':undefined} tabIndex={active?0:undefined} aria-label={active?label?.(target!):undefined} style={active?{cursor:'pointer'}:undefined}
  onPointerEnter={active&&onInspect?()=>{hovered.current=true;onInspect(target!,true);}:undefined}
  onPointerLeave={active&&onInspect?()=>{hovered.current=false;onInspect(target!,focused.current);}:undefined}
  onFocus={active&&onInspect?()=>{focused.current=true;onInspect(target!,true);}:undefined}
  onBlur={active&&onInspect?()=>{focused.current=false;onInspect(target!,hovered.current);}:undefined}
  onPointerDown={active?event=>{if(event.button!==0)return;event.preventDefault();event.stopPropagation();onSelect!(target!,event.shiftKey);}:undefined}
  onKeyDown={active?event=>{if(event.key!=='Enter'&&event.key!==' ')return;event.preventDefault();event.stopPropagation();onSelect!(target!,event.shiftKey);}:undefined}>
  {children}
 </g>;
}
