import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties,type PointerEvent} from 'react';
import type {CadBlenderCopy} from '../i18n/cadBlenderCopy';

const MIN_WIDTH=320,DEFAULT_WIDTH=420,SPLIT=24;
function bounded(value:number,min:number,max:number){return Number.isFinite(value)?Math.max(min,Math.min(max,value)):min;}
export function migrateCadBlenderLayout(value:unknown){
  const data=value&&typeof value==='object'?value as Record<string,unknown>:{};
  const version=data.layoutVersion??data.version;
  const legacySplit=version!==2&&version!==3&&data.split===38;
  const width=data.width;
  return {
    layoutVersion:3,
    width:typeof width==='number'&&Number.isFinite(width)&&(version===3||width>=DEFAULT_WIDTH)
      ?Math.max(width,MIN_WIDTH):null,
    split:legacySplit?SPLIT:bounded(Number(data.split??SPLIT),20,80),
  };
}
function load(key:string){try{return migrateCadBlenderLayout(JSON.parse(localStorage.getItem(key)??'null'));}catch{return migrateCadBlenderLayout(null);}}
export function useCadBlenderLayout(projectId:string){
  const key=`foundry:cad:layout:v1:${projectId}`,[state,setState]=useState(()=>({key,...load(key)}));
  const current=state.key===key?{key,...migrateCadBlenderLayout(state)}:{key,...load(key)};
  useEffect(()=>{if(state.key!==key||state.layoutVersion!==3)setState({key,...(state.key===key?migrateCadBlenderLayout(state):load(key))});},[key,state.key,state.layoutVersion]);
  useEffect(()=>{if(state.key!==key||state.layoutVersion!==3)return;const timer=setTimeout(()=>{try{localStorage.setItem(key,JSON.stringify({version:3,width:state.width,split:state.split}));}catch{/* Layout remains usable when storage is blocked. */}},150);return()=>clearTimeout(timer);},[key,state]);
  return {sidebarWidth:current.width??DEFAULT_WIDTH,splitPercent:current.split,
    style:{'--cad-sidebar-custom-width':current.width===null?undefined:`${current.width}px`,'--cad-outliner-share':`${current.split}fr`,'--cad-properties-share':`${100-current.split}fr`,'--cad-outliner-percent':`${current.split}%`} as CSSProperties,
    setSidebarWidth:(width:number)=>setState({...current,width:Math.max(width,MIN_WIDTH)}),
    setSplitPercent:(split:number)=>setState({...current,split:bounded(split,20,80)}),reset:()=>setState({key,...migrateCadBlenderLayout(null)})};
}
export type CadBlenderLayout=ReturnType<typeof useCadBlenderLayout>;
export function CadBlenderPanelResizer({layout,copy,split=true}:{layout:CadBlenderLayout;copy:CadBlenderCopy;split?:boolean}){
  const handleRef=useRef<HTMLDivElement>(null);
  const customWidth=(layout.style as Record<string,unknown>)['--cad-sidebar-custom-width'];
  useLayoutEffect(()=>{
    const handle=handleRef.current,parent=handle?.parentElement;
    if(!handle||!parent)return;
    const updateValue=()=>{
      const bounds=parent.getBoundingClientRect(),divider=handle.getBoundingClientRect();
      if(!divider.width)return;
      handle.setAttribute('aria-valuemax',String(Math.floor(bounds.width/2)));
      handle.setAttribute('aria-valuenow',String(Math.round(bounds.right-divider.left-divider.width/2)));
    };
    updateValue();
    if(typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(updateValue);
    observer.observe(parent);
    return ()=>observer.disconnect();
  },[customWidth]);
  function move(event:PointerEvent<HTMLDivElement>,axis:'width'|'height'){
    if(!event.currentTarget.hasPointerCapture(event.pointerId))return;
    const bounds=event.currentTarget.parentElement?.getBoundingClientRect();if(!bounds)return;
    if(axis==='width')layout.setSidebarWidth(Math.min(Math.floor(bounds.width/2),bounds.right-event.clientX));
    else if(bounds.height)layout.setSplitPercent((event.clientY-bounds.top)/bounds.height*100);
  }
  return <><div ref={handleRef} className="cad-blender-panel-resizer" role="separator" aria-orientation="vertical" aria-label={copy.resizePanels} aria-valuemin={MIN_WIDTH} aria-valuenow={Math.round(layout.sidebarWidth)} tabIndex={0}
    onPointerDown={event=>{event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);}} onPointerMove={event=>move(event,'width')} onPointerUp={event=>{if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);}} onDoubleClick={layout.reset}
    onKeyDown={event=>{
      if(event.key==='ArrowLeft'||event.key==='ArrowRight'||event.key==='End'){
        event.preventDefault();
        const handle=event.currentTarget.getBoundingClientRect();
        const parent=event.currentTarget.parentElement?.getBoundingClientRect();
        const maxWidth=parent?.width ? Math.floor(parent.width/2) : Infinity;
        if(event.key==='End'){
          if(Number.isFinite(maxWidth))layout.setSidebarWidth(maxWidth);
          return;
        }
        const width=parent&&handle.width ? Math.round(parent.right-handle.left-handle.width/2) : layout.sidebarWidth;
        layout.setSidebarWidth(Math.min(maxWidth,width+(event.key==='ArrowLeft'?10:-10)));
      }else if(event.key==='Home'){event.preventDefault();layout.reset();}
    }}/>
    {split?<div className="cad-blender-outliner-resizer" role="separator" aria-orientation="horizontal" aria-label={copy.resizeOutliner} aria-valuemin={20} aria-valuemax={80} aria-valuenow={Math.round(layout.splitPercent)} tabIndex={0}
      onPointerDown={event=>{event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);}} onPointerMove={event=>move(event,'height')} onPointerUp={event=>{if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);}} onDoubleClick={layout.reset}
      onKeyDown={event=>{if(event.key==='ArrowUp'||event.key==='ArrowDown'){event.preventDefault();layout.setSplitPercent(layout.splitPercent+(event.key==='ArrowDown'?2:-2));}else if(event.key==='Home'){event.preventDefault();layout.reset();}}}/>:null}</>;
}
