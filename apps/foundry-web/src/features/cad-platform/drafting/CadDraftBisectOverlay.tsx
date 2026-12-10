import {useRef} from 'react';
import type {PointerEvent as ReactPointerEvent} from 'react';
import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import type {CadDraftBisectCanvas} from './useCadDraftBisect';
export function CadDraftBisectOverlay({operation,size,screen,locate,focus}:{operation:CadDraftBisectCanvas;size:readonly[number,number];screen:(point:CadSketchPoint)=>readonly[number,number];locate:(event:{clientX:number;clientY:number;ctrlKey:boolean;shiftKey:boolean})=>{point:CadSketchPoint};focus:()=>void}){
 const pointer=useRef<number>();
 const stop=(event:ReactPointerEvent<SVGRectElement>)=>{event.preventDefault();event.stopPropagation();};
 let line:readonly[number,number,number,number]|undefined;
 if(operation.line){const a=screen(operation.line[0]),b=screen(operation.line[1]),dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);if(length>0){const scale=Math.max(...size)*2/length;line=[a[0]-dx*scale,a[1]-dy*scale,a[0]+dx*scale,a[1]+dy*scale];}}
 return <g data-bisect-preview-area={operation.candidate?.areaM2}>
  <g pointerEvents="none">{operation.candidate?.regions.map((region,index)=><polygon key={index} data-bisect-region={index} points={region.points.map(p=>screen(p).join(',')).join(' ')} fill={['#3b82c4','#d69b31','#5eaa79'][index%3]} fillOpacity=".22" stroke="#2864a5" strokeWidth="2"/>)}{line?<line data-bisect-line x1={line[0]} y1={line[1]} x2={line[2]} y2={line[3]} stroke="#b15b35" strokeWidth="2" strokeDasharray="7 4"/>:null}</g>
  <rect data-bisect-pick width={size[0]} height={size[1]} fill="transparent" style={{cursor:'crosshair'}}
   onContextMenu={event=>{event.preventDefault();event.stopPropagation();if(!operation.busy)operation.onCancel();}}
   onPointerDown={event=>{if(event.button===1)return;stop(event);focus();if(operation.busy)return;if(event.button===2){operation.onCancel();return;}if(event.button===0){pointer.current=event.pointerId;event.currentTarget.setPointerCapture?.(event.pointerId);operation.onStart(locate(event).point);}}}
   onPointerMove={event=>{if(pointer.current!==event.pointerId)return;stop(event);if(!operation.busy)operation.onMove(locate(event).point);}}
   onPointerUp={event=>{if(pointer.current!==event.pointerId)return;stop(event);pointer.current=undefined;if(event.currentTarget.hasPointerCapture?.(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);if(!operation.busy)operation.onEnd(locate(event).point);}}
   onPointerCancel={event=>{if(pointer.current!==event.pointerId)return;stop(event);pointer.current=undefined;if(!operation.busy)operation.onCancel();}}
  />
 </g>;
}
