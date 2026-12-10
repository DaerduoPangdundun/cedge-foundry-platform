import {Button,InputGroup} from '@blueprintjs/core';
import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftPath} from './cadDraftGeometry';
import {cadNumericDisplay} from '../modeling/cadNumericDisplay';
import {CadDraftDimensionImpact} from './CadDraftDimensionImpact';
import {cadDraftInsetCopy} from './cadDraftInset';
import {useRef} from 'react';
import {cadDraftComposing} from './cadDraftComposition';
import type {useCadDraftInset} from './useCadDraftInset';
export function CadDraftInsetOverlay({operation,size,locate,locale,focus,screen}:{operation:ReturnType<typeof useCadDraftInset>;size:readonly[number,number];locate:(e:{clientX:number;clientY:number;ctrlKey:boolean;shiftKey:boolean})=>{point:CadSketchPoint};locale:string;focus:()=>void;screen:(p:CadSketchPoint)=>readonly[number,number]}){
 const composing=useRef(false),view=operation.view;if(!view)return null;const copy=cadDraftInsetCopy(locale),width=Math.max(1,Math.min(310,size[0]-64)),source=cadDraftPath(view.source),circle=source?.circle;
 return <g data-inset-preview={view.applied}>
  {circle?<circle data-inset-source cx={screen(circle.center)[0]} cy={screen(circle.center)[1]} r={Math.hypot(screen([circle.center[0]+circle.radius,circle.center[1]])[0]-screen(circle.center)[0],screen([circle.center[0]+circle.radius,circle.center[1]])[1]-screen(circle.center)[1])} fill="none" stroke="#73808b" strokeWidth="1.5" strokeDasharray="5 4" pointerEvents="none"/>:<polygon data-inset-source points={source?.outline.map(p=>screen(p).join(',')).join(' ')} fill="none" stroke="#73808b" strokeWidth="1.5" strokeDasharray="5 4" pointerEvents="none"/>}
  <rect width={size[0]} height={size[1]} fill="transparent" data-inset-pick style={{cursor:view.radial?'move':Math.abs(view.normal[0])>.9?'ew-resize':Math.abs(view.normal[1])>.9?'ns-resize':'move'}} onContextMenu={e=>{e.preventDefault();e.stopPropagation();operation.cancel();}} onPointerDown={e=>{e.preventDefault();e.stopPropagation();focus();if(e.button===0)void operation.confirm();else if(e.button===2)operation.cancel();}} onPointerMove={e=>{e.stopPropagation();operation.move(locate(e).point,e.shiftKey,e.ctrlKey);}}/>
  <foreignObject x={48} y={40} width={width} height={Math.max(1,size[1]-80)} pointerEvents="none"><form className="cad-draft-inset-panel" aria-label={copy.title} style={{pointerEvents:'auto'}} onPointerDown={e=>e.stopPropagation()} onPointerMove={e=>e.stopPropagation()} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}} onBlur={()=>{composing.current=false;}} onSubmit={e=>{e.preventDefault();if(!composing.current)void operation.confirm();}} onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.code==='KeyS')return;e.stopPropagation();if(cadDraftComposing(e.nativeEvent,composing.current))return;if(e.key==='Escape'){e.preventDefault();operation.cancel();}}}>
   <strong>{copy.title}</strong><p>{copy.hint}</p><p>{copy.note}</p>
   {circle?<p>{locale.startsWith('zh')?'按世界距离减小圆半径；负值扩大。保持同心，不生成环形边框。':'Reduces the world radius by this distance; negative values expand it. Keeps the centre and creates no border ring.'}{!view.radial?(locale.startsWith('zh')?' 从圆心启动时沿世界 X 方向调节。':' When starting at the centre, adjust along world X.'):null}</p>:null}
   <InputGroup small aria-label={copy.distance} value={view.value} placeholder={`${cadNumericDisplay(view.applied)} m`} disabled={view.pending} onChange={e=>operation.setValue(e.currentTarget.value)}/>
   {view.candidate?<CadDraftDimensionImpact before={view.source} after={view.candidate} locale={locale}/>:null}
   {view.error?<p role="alert">{view.error==='native'?copy.native:copy.invalid}</p>:null}
   <div className="cad-draft-vertex-buttons"><Button small type="submit" text={copy.apply} disabled={!operation.canConfirm}/><Button small text={copy.cancel} disabled={view.pending} onClick={operation.cancel}/></div>
  </form></foreignObject>
 </g>;
}
