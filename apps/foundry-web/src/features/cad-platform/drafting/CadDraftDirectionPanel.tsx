import {Button,HTMLSelect,InputGroup} from '@blueprintjs/core';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {CadModelComponent} from '../modeling/cadModelingContracts';
import type {CadDraftDimensionAnchor} from './cadDraftDrivingDimensions';
import {cadDraftAlignDirection,cadDraftDirection,cadDraftNormalizedDirection} from './cadDraftDirection';
import {cadDraftParseModalValue} from './cadDraftModalInput';
import {cadDraftComposing} from './cadDraftComposition';
import {CadDraftDimensionImpact} from './CadDraftDimensionImpact';
import {CadDraftDirectionPreview} from './CadDraftDirectionPreview';
import type {CadDraftPropertyPreview} from './useCadDraftPropertyPreview';

type Props={component:CadModelComponent;index:number;locale:string;locked:boolean;onUpdate:(next:CadModelComponent,label:string)=>unknown;onPreview?:(next:CadModelComponent|undefined,operation?:CadDraftPropertyPreview['operation'])=>void};

export function CadDraftDirectionPanel(props:Props){
 const [open,setOpen]=useState(false);
 const direction=cadDraftDirection(props.component,props.index);
 return direction?<details className="cad-draft-property-section cad-draft-direction-panel" onToggle={event=>setOpen(event.currentTarget.open)}><summary>{props.locale.startsWith('zh')?'按绝对方向对齐':'Align absolute direction'}</summary><DirectionInput key={JSON.stringify([props.component,props.index])} {...props} onPreview={open?props.onPreview:undefined} degrees={direction.degrees}/></details>:null;
}
function DirectionInput({component,index,locale,locked,onUpdate,onPreview,degrees}:Props&{degrees:number}){
 const zh=locale.startsWith('zh'),title=zh?'按绝对方向对齐':'Align absolute direction',label=zh?'目标方向角':'Target direction angle';
 const [value,setValue]=useState(''),[anchor,setAnchor]=useState<CadDraftDimensionAnchor>('start'),[pending,setPending]=useState(false),[error,setError]=useState(false);
 const composing=useRef(false),flight=useRef(false),alive=useRef(true),latest=useRef({locked,onUpdate});latest.current={locked,onUpdate};
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const parsed=cadDraftParseModalValue(value,'angle'),target=parsed.kind==='valid'?parsed.value:undefined,signature=JSON.stringify(component);
 // Equal source snapshots must not republish/clean up forever through parent preview state.
 const candidate=useMemo(()=>target===undefined?null:cadDraftAlignDirection(component,index,target,anchor),[signature,index,target,anchor]);
 const changed=parsed.kind==='valid'&&Math.abs(((cadDraftNormalizedDirection(parsed.value)-degrees+540)%360)-180)>1e-10;
 useEffect(()=>{onPreview?.(!locked&&changed&&candidate?candidate:undefined,'direction-align');return()=>onPreview?.(undefined,'direction-align');},[candidate,changed,locked,onPreview]);
 async function apply(){
  if(latest.current.locked||flight.current||composing.current||!alive.current||!candidate||!changed)return;
  flight.current=true;setPending(true);setError(false);
  try{const accepted=await latest.current.onUpdate(candidate,title);if(alive.current){if(accepted===false)setError(true);else setValue('');}}
  catch{if(alive.current)setError(true);}finally{flight.current=false;if(alive.current)setPending(false);}
 }
 return <>
  <p className="cad-draft-quantity-note">{zh?'方向以世界 X 正轴为 0°，逆时针为正。保持所选固定位置，旋转整个构件，保留形状、尺寸及洞口。':'World +X is 0°, counterclockwise positive. Keeps the chosen anchor fixed and rotates the whole object, retaining shape, dimensions and openings.'}</p>
  <p className="cad-draft-quantity-note">{zh?'当前方向':'Current direction'}: {Number(degrees.toPrecision(8))}°</p>
  <label className="cad-draft-dimension-anchor"><span>{zh?'固定位置':'Fixed anchor'}</span><HTMLSelect aria-label={zh?'方向固定位置':'Direction fixed anchor'} value={anchor} disabled={locked||pending} options={[{value:'start',label:zh?'起点':'Start'},{value:'end',label:zh?'终点':'End'},{value:'center',label:zh?'中点':'Midpoint'}]} onChange={event=>{setAnchor(event.currentTarget.value as CadDraftDimensionAnchor);setError(false);}}/></label>
  <InputGroup small aria-label={label} value={value} placeholder={`${Number(degrees.toPrecision(8))}°`} title="deg / ° / rad / = expression" disabled={locked||pending} onFocus={()=>{if(!locked&&!pending&&changed&&candidate)onPreview?.(candidate,'direction-align');}} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}} onBlur={()=>{composing.current=false;}} onChange={event=>{setValue(event.currentTarget.value);setError(false);}} onKeyDown={event=>{if((event.ctrlKey||event.metaKey)&&event.code==='KeyS')return;event.stopPropagation();if(cadDraftComposing(event.nativeEvent,composing.current))return;if(event.key==='Enter'){event.preventDefault();void apply();}if(event.key==='Escape'){event.preventDefault();setValue('');setError(false);}}}/>
  <Button small text={zh?'应用方向':'Apply direction'} disabled={locked||pending||!candidate||!changed} loading={pending} onClick={()=>void apply()}/>
  {candidate&&changed?<CadDraftDirectionPreview before={component} after={candidate} index={index} anchor={anchor} locale={locale}/>:null}
  {candidate&&changed?<CadDraftDimensionImpact before={component} after={candidate} locale={locale}/>:null}
  {value&&!candidate?<p role="alert">{zh?'方向无效或旋转后超出可编辑范围。支持角度、弧度和以 = 开头的表达式。':'Invalid direction or rotated geometry exceeds editable bounds. Supports degrees, radians and expressions beginning with =.'}</p>:null}
  {error?<p role="alert">{zh?'修改未被接受，原构件和标注保持原值。':'The change was not accepted. The original object and measurements are unchanged.'}</p>:null}
 </>;
}
