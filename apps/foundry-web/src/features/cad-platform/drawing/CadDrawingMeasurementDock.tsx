import {Button,ButtonGroup,Icon,type IconName} from '@blueprintjs/core';
import {useLayoutEffect,useRef,useState,type ReactNode} from 'react';

export type CadDrawingMeasurementPane='geometry'|'net-regions';
export type CadDrawingDockTool={label:string;icon:IconName;content:ReactNode};
type CommonProps={locale?:string;onClose:()=>void};

export function CadDrawingMeasurementDock({locale='zh-CN',onClose,pane,onPaneChange,children}:CommonProps & {
 pane:CadDrawingMeasurementPane;onPaneChange:(pane:CadDrawingMeasurementPane)=>void;children:ReactNode;
}){
 const zh=locale.startsWith('zh');
 return <CadDrawingToolWindow locale={locale} onClose={onClose} icon="drag-handle-vertical"
  label={zh?'量测明细':'measurements'} ariaLabel={zh?'二维几何量测明细':'2D geometry measurements'}
  heading={<ButtonGroup className="cad-drawing-measurement-modes" aria-label={zh?'量测项目':'Measurement mode'}>
   <Button small minimal icon="calculator" active={pane==='geometry'} aria-pressed={pane==='geometry'}
    text={zh?'几何量测':'Geometry quantities'} onClick={()=>onPaneChange('geometry')}/>
   <Button small minimal icon="polygon-filter" active={pane==='net-regions'} aria-pressed={pane==='net-regions'}
    text={zh?'净区域（含孔洞）':'Net regions (including holes)'} onClick={()=>onPaneChange('net-regions')}/>
  </ButtonGroup>}
  content={pane==='net-regions'?<div className="cad-drawing-measurement-scroll">{children}</div>:children}/>;
}

function moveWithin(parent:HTMLElement,frame:HTMLElement,x:number,y:number){
 frame.style.left=Math.max(0,Math.min(x,parent.clientWidth-frame.offsetWidth))+'px';
 frame.style.top=Math.max(0,Math.min(y,parent.clientHeight-frame.offsetHeight))+'px';
}

/** Non-modal CAD tool window. Only its title bar captures the pointer. */
export function CadDrawingToolWindow({locale='zh-CN',onClose,hidden=false,label,icon,heading,content,ariaLabel=label}:
 CommonProps & CadDrawingDockTool & {hidden?:boolean;heading?:ReactNode;ariaLabel?:string}){
 const zh=locale.startsWith('zh');
 const [expanded,setExpanded]=useState(false);
 const panel=useRef<HTMLElement>(null),drag=useRef<{id:number;dx:number;dy:number}>();
 useLayoutEffect(()=>{
  const frame=panel.current,parent=frame?.offsetParent;
  if(hidden||!frame||!(parent instanceof HTMLElement))return;
  if(!frame.contains(frame.ownerDocument.activeElement))frame.focus({preventScroll:true});
  const fit=()=>{if(!expanded&&frame.offsetParent)moveWithin(parent,frame,frame.offsetLeft,frame.offsetTop)};
  fit();
  if(typeof ResizeObserver==='undefined')return;
  const observer=new ResizeObserver(fit);
  observer.observe(parent);observer.observe(frame);
  return ()=>observer.disconnect();
 },[hidden,expanded]);
 const moveLabel=zh?'拖动或用方向键移动窗口':'Drag or use arrow keys to move the window';
 return <div className="cad-drawing-tool-layer">
 <section ref={panel} className={heading?'cad-drawing-tool-window cad-drawing-measurement-dock':'cad-drawing-tool-window'}
  data-expanded={expanded} data-extra={!heading} tabIndex={-1}
  role="dialog" aria-modal="false" hidden={hidden} aria-label={ariaLabel}
  onKeyDown={event=>{event.stopPropagation();if(event.key==='Escape'&&!event.defaultPrevented&&!event.nativeEvent.isComposing)onClose()}}>
  <header className="cad-drawing-measurement-heading" tabIndex={0} aria-label={moveLabel} title={moveLabel}
   onPointerDown={event=>{
    if(expanded||event.button!==0||drag.current||(event.target as Element).closest('button'))return;
    const frame=panel.current!;
    event.currentTarget.focus({preventScroll:true});
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current={id:event.pointerId,dx:event.clientX-frame.offsetLeft,dy:event.clientY-frame.offsetTop};
   }}
   onPointerMove={event=>{
    const start=drag.current,frame=panel.current,parent=frame?.offsetParent;
    if(start?.id===event.pointerId&&frame&&parent instanceof HTMLElement)
     moveWithin(parent,frame,event.clientX-start.dx,event.clientY-start.dy);
   }}
   onLostPointerCapture={event=>{if(drag.current?.id===event.pointerId)drag.current=undefined}}
   onKeyDown={event=>{
    const frame=panel.current,parent=frame?.offsetParent;
    if(expanded||event.target!==event.currentTarget||!frame||!(parent instanceof HTMLElement))return;
    const delta:Record<string,[number,number]>={ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]};
    const step=delta[event.key];if(!step)return;
    event.preventDefault();moveWithin(parent,frame,frame.offsetLeft+step[0],frame.offsetTop+step[1]);
   }}>
   <Icon icon={icon} size={14}/>
   {heading??<strong className="cad-drawing-measurement-modes">{label}</strong>}
   <Button small minimal icon={expanded?'minimize':'maximize'} aria-expanded={expanded}
    aria-label={(expanded?(zh?'缩小':'Shrink '):(zh?'扩大':'Expand '))+label}
    onClick={()=>setExpanded(value=>!value)}/>
   <Button small minimal icon="cross" aria-label={(zh?'关闭':'Close ')+label} onClick={onClose}/>
  </header>
  {heading?content:<div className="cad-drawing-measurement-scroll">{content}</div>}
 </section>
 </div>;
}
