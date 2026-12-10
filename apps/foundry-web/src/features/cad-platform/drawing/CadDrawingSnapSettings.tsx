import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {Button,Checkbox} from '@blueprintjs/core';
import {useLayoutEffect,useState} from 'react';
import {CadStablePopover} from '../viewport/CadStablePopover';
import {CadStablePopoverButton} from '../viewport/CadStablePopoverButton';
import {cadDrawingSnapKinds,type CadDrawingSnapKind} from './cadDrawingSnapTargets';

export type CadDrawingSnapSettingsProps={locale:string;kinds:readonly CadDrawingSnapKind[];onChange:(kinds:readonly CadDrawingSnapKind[])=>void;disabled?:boolean;gridEnabled?:boolean;onGridChange?:(enabled:boolean)=>void};
const english:Record<CadDrawingSnapKind,string>={vertex:'Endpoints / vertices',midpoint:'Midpoints',intersection:'Intersections',center:'Centres',quadrant:'Quadrants',perpendicular:'Perpendicular',tangent:'Tangents',edge:'Edges',parallel:'Parallel to visible straight edges',normal:'Perpendicular to visible straight edges'};
const chinese:Record<CadDrawingSnapKind,string>={vertex:'端点 / 顶点',midpoint:'中点',intersection:'交点',center:'圆心',quadrant:'象限点',perpendicular:'垂足',tangent:'切点',edge:'边上最近点',parallel:'平行于可见直边',normal:'垂直于可见直边'};
/** Controlled view preferences, deliberately independent of geometry authority.
 * This menu neither commits a document nor cancels or focuses the canvas. */
export function CadDrawingSnapSettings({locale,kinds,onChange,disabled=false,gridEnabled=false,onGridChange}:CadDrawingSnapSettingsProps){
 const zh=locale.startsWith('zh'),title=zh?'吸附目标':'Snap targets',labels=zh?chinese:english;
 const [open,setOpen]=useState(false);
 useLayoutEffect(()=>{if(disabled)setOpen(false);},[disabled]);
 const saveShortcut=(event:{ctrlKey:boolean;metaKey:boolean;code:string})=>(event.ctrlKey||event.metaKey)&&event.code==='KeyS';
 return <span className="cad-drawing-snap-settings-control" onKeyDown={event=>{if(saveShortcut(event)||event.key==='Escape'&&open)return;event.stopPropagation();}}>
  <CadStablePopover placement="bottom-start" inheritDarkTheme={false} isOpen={open&&!disabled} disabled={disabled} onInteraction={next=>setOpen(!disabled&&next)} content={<div className="cad-drawing-snap-settings" role="group" aria-label={title} style={{padding:12,maxWidth:300,maxHeight:'min(70vh, 520px)',overflowY:'auto',color:'#344251',background:'#f4f6f8',display:'grid',gap:4}} onKeyDown={event=>{
   // Escape must reach this popover's Overlay boundary. It closes with the real
   // keyboard event, stops the draft shortcut and restores opener focus.
   if(event.key==='Escape'||saveShortcut(event))return;
   // Stop CAD shortcuts without preventing native checkbox/Tab/form editing.
   event.stopPropagation();
  }}>
   <strong style={{color:'inherit',marginBottom:4}}>{title}</strong>
   {cadDrawingSnapKinds.map(kind=><Checkbox key={kind} label={labels[kind]} aria-label={labels[kind]} checked={kinds.includes(kind)} disabled={disabled} style={{color:'inherit',margin:0}} onChange={event=>{if(!disabled)onChange(cadDrawingSnapKinds.filter(value=>value===kind?event.currentTarget.checked:kinds.includes(value)));}}/>)}
   {onGridChange&&<Checkbox label={zh?'网格点（随缩放调整）':'Grid points (adaptive)'} aria-label={zh?'网格点（随缩放调整）':'Grid points (adaptive)'} checked={gridEnabled} disabled={disabled} style={{color:'inherit',margin:0}} onChange={event=>{if(!disabled)onGridChange(event.currentTarget.checked);}}/>}
   <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:6}}><Button small minimal text={zh?'全部启用':'Enable all'} disabled={disabled} onClick={()=>{if(!disabled){onChange([...cadDrawingSnapKinds]);onGridChange?.(true);}}}/><Button small minimal text={zh?'全部禁用':'Disable all'} disabled={disabled} onClick={()=>{if(!disabled){onChange([]);onGridChange?.(false);}}}/></div>
   <p style={{fontSize:11,margin:'4px 0 0',color:'#526171'}}>{zh?'仅调整吸附目标，不修改图纸或取消当前草稿。平行和法线方向参照可见直边；垂足依据实际几何计算。':'Changes only snap targets; the drawing and active draft are retained. Parallel and normal directions reference visible straight edges; perpendicular targets are geometric feet.'}</p>
  </div>} renderTarget={targetProps=><CadStablePopoverButton targetProps={targetProps} buttonProps={{small:true,minimal:true,icon:'caret-down','aria-label':title,title,disabled}}/>}/>
 </span>;
}
