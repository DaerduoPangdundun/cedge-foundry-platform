import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import type {CadDraftKnifeCanvas} from './useCadDraftKnife';
import {useMemo,useRef} from 'react';
import {cadDraftRegionAnchor} from './cadDraftRegionAnchor';
import {cadKnifeColors,cadKnifeEditCopy} from './cadDraftKnifeCopy';
export function CadDraftKnifeOverlay({operation,size,screen,locate,focus,locale='en-US',step=.1}:{operation:CadDraftKnifeCanvas;size:readonly[number,number];screen:(p:CadSketchPoint)=>readonly[number,number];locate:(event:{clientX:number;clientY:number;ctrlKey:boolean;shiftKey:boolean})=>{point:CadSketchPoint};focus:()=>void;locale?:string;step?:number}){
 const drag=useRef<number>(),copy=cadKnifeEditCopy(locale),anchors=useMemo(()=>operation.candidate?.regions.map(region=>cadDraftRegionAnchor(region.points))??[],[operation.candidate]);
 const points=operation.pointer&&operation.path.length?[...operation.path,operation.pointer]:operation.path;
 return <g data-knife-preview-area={operation.candidate?.areaM2}>
  <g pointerEvents="none">{operation.candidate?.regions.map((region,index)=>{
   const anchor=anchors[index],locations=region.points.map(screen),xs=locations.map(p=>p[0]),ys=locations.map(p=>p[1]),label=anchor&&Math.max(...xs)-Math.min(...xs)>=24&&Math.max(...ys)-Math.min(...ys)>=18?screen(anchor):null;
   return <g key={index}><polygon data-knife-region={index} points={locations.map(p=>p.join(',')).join(' ')} fill={cadKnifeColors[index%cadKnifeColors.length]} fillOpacity=".22" stroke="#2864a5" strokeWidth="2"/>{label?<text data-knife-region-label={index} x={label[0]} y={label[1]} textAnchor="middle" dominantBaseline="central" fontSize="11" fontWeight="600" fill="#253b51" stroke="#fff" strokeWidth="3" paintOrder="stroke">R{index+1}</text>:null}</g>;
  })}
   <polyline data-knife-path points={points.map(p=>screen(p).join(',')).join(' ')} fill="none" stroke="#b15b35" strokeWidth="2"/>
  </g>
  <rect data-knife-pick width={size[0]} height={size[1]} fill="transparent" style={{cursor:'crosshair'}} onContextMenu={event=>{event.preventDefault();event.stopPropagation();if(!operation.busy)operation.onStop();}}
   onPointerDown={event=>{if(event.button===1)return;event.preventDefault();event.stopPropagation();focus();if(operation.busy)return;if(event.button===2)operation.onStop();else if(event.button===0)operation.onAdd(locate(event).point);}}
   onPointerMove={event=>{if(event.buttons&4)return;event.stopPropagation();if(!operation.busy)operation.onMove(locate(event).point);}}/>
  {operation.path.map((p,index)=><circle key={index} data-knife-handle={index} role="button" aria-label={`${copy.handle} ${index+1}`} aria-disabled={operation.busy} tabIndex={operation.busy?-1:0} cx={screen(p)[0]} cy={screen(p)[1]} r="6" fill="#fff" stroke={operation.editingIndex===index?'#176ac5':'#b15b35'} strokeWidth="2" style={{cursor:operation.busy?'wait':'grab'}}
   onPointerDown={event=>{if(event.button===1)return;event.preventDefault();event.stopPropagation();if(event.button===2){if(!operation.busy)operation.onStop();return;}if(operation.busy||drag.current!==undefined||operation.editingIndex!==undefined&&operation.editingIndex!==index)return;drag.current=event.pointerId;focus();operation.onEditBegin(index);event.currentTarget.setPointerCapture?.(event.pointerId);}}
   onPointerMove={event=>{if(drag.current!==event.pointerId)return;event.preventDefault();event.stopPropagation();operation.onEditMove(locate(event).point);}}
   onPointerUp={event=>{if(drag.current!==event.pointerId)return;event.preventDefault();event.stopPropagation();drag.current=undefined;operation.onEditMove(locate(event).point);operation.onEditEnd();if(event.currentTarget.hasPointerCapture?.(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);}}
   onPointerCancel={event=>{if(drag.current!==event.pointerId)return;event.stopPropagation();drag.current=undefined;operation.onEditCancel();}}
   onLostPointerCapture={event=>{if(drag.current===event.pointerId){drag.current=undefined;operation.onEditCancel();}}}
   onContextMenu={event=>{event.preventDefault();event.stopPropagation();if(!operation.busy)operation.onStop();}}
   onBlur={()=>{if(operation.editingIndex===index&&drag.current===undefined)operation.onEditEnd();}}
   onKeyDown={event=>{if(operation.busy)return;if(!['Enter',' ','Escape','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;event.preventDefault();event.stopPropagation();if(event.key==='Escape'){operation.onEditCancel();return;}if(event.key==='Enter'||event.key===' '){if(operation.editingIndex===index)operation.onEditEnd();else operation.onEditBegin(index);return;}if(operation.editingIndex!==index)operation.onEditBegin(index);const amount=(Number.isFinite(step)&&step>0?step:.1)*(event.shiftKey?.1:1);operation.onEditMove([p[0]+(event.key==='ArrowRight'?amount:event.key==='ArrowLeft'?-amount:0),p[1]+(event.key==='ArrowUp'?amount:event.key==='ArrowDown'?-amount:0)]);}}
  />)}
 </g>;
}
