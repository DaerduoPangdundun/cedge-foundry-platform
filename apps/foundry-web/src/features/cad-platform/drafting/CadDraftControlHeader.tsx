import {useEffect,useRef,type ReactNode,type PointerEvent} from 'react';

/** Like an editor header, overflow pans horizontally without affecting the canvas. */
export function CadDraftControlHeader({label,locale,children}:{label:string;locale:string;children:ReactNode}){
 const drag=useRef<{id:number;x:number;scroll:number}|null>(null);
 const header=useRef<HTMLDivElement|null>(null);
 useEffect(()=>{
  const element=header.current;if(!element)return;
  const wheel=(event:WheelEvent)=>{const target=event.target as Element;if(event.ctrlKey||event.metaKey||!element.contains(target)||target.closest('input,select,textarea,[contenteditable=true]')||element.scrollWidth<=element.clientWidth)return;const delta=event.deltaX||event.deltaY;if(!Number.isFinite(delta)||!delta)return;event.preventDefault();event.stopPropagation();element.scrollLeft+=delta*(event.deltaMode===1?16:event.deltaMode===2?element.clientWidth:1);};
  element.addEventListener('wheel',wheel,{passive:false});return()=>element.removeEventListener('wheel',wheel);
 },[]);
 function release(event:PointerEvent<HTMLDivElement>){if(drag.current?.id!==event.pointerId)return;drag.current=null;delete event.currentTarget.dataset.headerPanning;try{event.currentTarget.releasePointerCapture(event.pointerId);}catch{}}
 const hint=locale.startsWith('zh')?'中键拖动或滚轮横向浏览工具栏；Tab 可依次访问全部设置。':'Pan the toolbar with middle mouse or the wheel; Tab reaches every setting.';
 return <div ref={header} className="cad-draft-control-header" role="toolbar" aria-label={label} aria-description={hint} title={hint}
  onPointerDown={event=>{if(event.button!==1)return;event.preventDefault();event.stopPropagation();if(event.currentTarget.scrollWidth<=event.currentTarget.clientWidth)return;drag.current={id:event.pointerId,x:event.clientX,scroll:event.currentTarget.scrollLeft};event.currentTarget.dataset.headerPanning='true';try{event.currentTarget.setPointerCapture(event.pointerId);}catch{}}}
  onPointerMove={event=>{const active=drag.current;if(active?.id!==event.pointerId)return;event.preventDefault();event.stopPropagation();event.currentTarget.scrollLeft=active.scroll+active.x-event.clientX;}}
  onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
  onKeyDown={event=>{if(!event.currentTarget.contains(event.target as Node))return;if(!((event.ctrlKey||event.metaKey)&&event.code==='KeyS')&&event.code!=='F3'&&event.key!=='F3')event.stopPropagation();}}
 >{children}</div>;
}
