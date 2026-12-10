import {useRef} from 'react';
import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import type {CadDraftClearFloor,CadDraftClearFloorRegion} from './cadDraftClearFloor';

export type CadDraftClearFloorSelection={context:string;regions:readonly CadDraftClearFloorRegion[];selected:readonly number[];disabled:boolean;onChange:(index:number,selected:boolean)=>void;onCancel:()=>void};
export function CadDraftClearFloorOverlay({candidate,selection,screen,height,locale}:{candidate:CadDraftClearFloor;selection?:CadDraftClearFloorSelection;screen:(point:CadSketchPoint)=>CadSketchPoint;height:number;locale:string}){
 const down=useRef<{index:number;x:number;y:number}|null>(null),zh=locale.startsWith('zh');
 const focusCanvas=(node:SVGGElement)=>node.ownerSVGElement?.focus({preventScroll:true});
 return <g data-clear-floor-preview="true" data-clear-area-m2={candidate.areaM2} pointerEvents="none">
  {(selection?.regions??candidate.regions).map((region,index)=>{
   const selected=!selection||selection.selected.includes(index),number=region.label?.number??index+1;
   const toggle=()=>{if(selection&&!selection.disabled)selection.onChange(index,!selected);};
   return <g key={index} role={selection?'checkbox':undefined} aria-checked={selection?selected:undefined} aria-disabled={selection?selection.disabled:undefined} aria-label={selection?`${zh?'净楼板分区':'Clear floor region'} ${number}`:undefined} tabIndex={selection&&!selection.disabled?0:undefined} className={selection?'cad-draft-clear-region-choice':undefined} data-clear-region-choice={selection?index:undefined} pointerEvents={selection?'visiblePainted':'none'}
    onPointerDown={event=>{if(!selection||event.button!==0)return;event.preventDefault();event.stopPropagation();down.current={index,x:event.clientX,y:event.clientY};if(!selection.disabled)event.currentTarget.focus({preventScroll:true});}}
    onPointerUp={event=>{if(selection&&event.button===0)event.stopPropagation();}}
    onPointerCancel={()=>{down.current=null;}}
    onClick={event=>{if(!selection||event.button!==0)return;event.preventDefault();event.stopPropagation();const start=down.current;down.current=null;if(start?start.index===index&&Math.hypot(start.x-event.clientX,start.y-event.clientY)<=4:event.detail===0&&event.clientX===0&&event.clientY===0)toggle();}}
    onDoubleClick={event=>{if(selection){event.preventDefault();event.stopPropagation();}}}
    onContextMenu={event=>{if(!selection)return;event.preventDefault();event.stopPropagation();if(!selection.disabled){selection.onCancel();focusCanvas(event.currentTarget);}}}
    onKeyDown={event=>{if(!selection||event.ctrlKey||event.metaKey||event.altKey)return;if(event.key===' '||event.key==='Enter'||event.key==='Escape'){event.preventDefault();event.stopPropagation();if(event.repeat||event.nativeEvent.isComposing||selection.disabled)return;if(event.key==='Escape'){selection.onCancel();focusCanvas(event.currentTarget);}else toggle();}}}
    onKeyUp={event=>{if(selection&&(event.key===' '||event.key==='Enter')){event.preventDefault();event.stopPropagation();}}}>
    <path data-clear-region={selected?index:undefined} data-clear-world-points={selected?JSON.stringify(region.points):undefined} d={[region.points,...region.holes].map(ring=>'M '+ring.map(point=>screen(point).join(',')).join(' L ')+' Z').join(' ')} fill={selected?'#25a483':'#82929f'} fillOpacity={selected?'.2':'.06'} fillRule="evenodd" stroke={selected?'#147c66':'#82929f'} strokeWidth="2" strokeDasharray={selected?'6 3':'2 5'}/>
    {region.label?<text data-clear-region-label={selected?number:undefined} data-clear-region-choice-label={number} x={screen(region.label.point)[0]} y={screen(region.label.point)[1]} textAnchor="middle" dominantBaseline="middle" fill={selected?'#125c4c':'#64727d'} stroke="#f5fbf8" strokeWidth="4" paintOrder="stroke" fontSize="12" fontWeight="600">{number}</text>:null}
   </g>;
  })}
  <text x="60" y={Math.max(48,height-48)} fill="#147c66" fontSize="12">{zh?'净楼板预览 · 尚未创建':'Clear floor preview · Not created'} · {Number(candidate.areaM2.toPrecision(8))} m²{selection?(zh?' · 点击分区切换，Esc 取消':' · Click regions to toggle, Esc to cancel'):''}</text>
 </g>;
}
