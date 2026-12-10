import {cadDraftComposing} from './cadDraftComposition';
import {CadDraftDirectionPanel} from './CadDraftDirectionPanel';
import {CadDraftDimensionImpact} from './CadDraftDimensionImpact';
import {Button,HTMLSelect,InputGroup} from '@blueprintjs/core';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadDraftExpressionLength} from './cadDraftExpression';
import {cadDraftExpressionCopy} from './cadDraftExpressionCopy';
import {cadDraftDriveDimension,cadDraftDrivingDimensions,type CadDraftDimensionAnchor} from './cadDraftDrivingDimensions';
import type {CadDraftPropertyPreview} from './useCadDraftPropertyPreview';
import {useCadDraftMeasuredFocus} from './useCadDraftMeasuredFocus';

type Props={component:CadModelComponent;locale:string;locked:boolean;onUpdate:(next:CadModelComponent,label:string)=>unknown;onPreview?:(next:CadModelComponent|undefined,operation?:CadDraftPropertyPreview['operation'])=>void;request?:{index:number;sequence:number}};
// Match linked measurement labels; never round the geometry or entered length.
const measuredDisplay=(value:number)=>Number(value.toPrecision(8));
export function CadDraftDrivingDimensions(props:Props){
 const {component,locale,locked,request}=props,zh=locale.startsWith('zh'),lengths=cadDraftDrivingDimensions(component),[selected,setSelected]=useState(0),section=useRef<HTMLElement>(null);
 const index=selected<lengths.length?selected:0;
 useEffect(()=>{if(request&&Number.isInteger(request.index)&&request.index>=0&&request.index<lengths.length){setSelected(request.index);section.current?.scrollIntoView?.({block:'nearest'});}},[request]);
 const focus=useCadDraftMeasuredFocus({section,component,index,count:lengths.length,locked,request});
 if(!lengths.length)return null;
 const label=(i:number)=>component.kind==='primitive'?(zh?'直径':'Diameter'):component.kind==='wall'?(zh?'中心线长':'Centreline'):component.kind==='slab'?(i===0?(zh?'宽度':'Width'):(zh?'深度':'Depth')):`${zh?'边':'Edge'} ${i+1} → ${(i+1)%lengths.length+1}`;
 return <section ref={section} className="cad-draft-property-section" aria-label={zh?'按量测尺寸修改':'Edit measured length'}>
  <strong>{zh?'按量测尺寸修改':'Edit measured length'}</strong>
  <p className="cad-draft-quantity-note">{component.kind==='primitive'?(zh?'保持圆心，修改实测直径。':'Keep the centre; change the measured diameter.'):(zh?'选择保持不动的位置后修改实测长度。轮廓的相邻边随共享顶点变化；墙体洞口保持位置。':'Choose a fixed anchor and change the measured length. Adjacent profile edges follow shared vertices; wall openings retain their position.')}</p>
  <HTMLSelect aria-label={zh?'量测边':'Measured edge'} disabled={locked} value={index} options={lengths.map((length,i)=>({value:i,label:`${label(i)} · ${measuredDisplay(length)} m`}))} onChange={event=>setSelected(Number(event.currentTarget.value))}/>
  <p className="cad-draft-quantity-note">{cadDraftExpressionCopy(locale)}</p>
  <DrivingInput key={JSON.stringify([component,index])} {...props} index={index} length={lengths[index]!} label={label(index)} onBeginFocusReturn={focus.begin} onCancelFocusReturn={focus.cancel}/>
  <CadDraftDirectionPanel {...props} index={index}/>
 </section>;
}
function DrivingInput({component,locale,locked,onUpdate,onPreview,index,length,label,onBeginFocusReturn,onCancelFocusReturn}:Props&{index:number;length:number;label:string;onBeginFocusReturn:()=>((candidate:CadModelComponent|null)=>void)|undefined;onCancelFocusReturn:()=>void}){
 const zh=locale.startsWith('zh'),[value,setValue]=useState(''),[anchor,setAnchor]=useState<CadDraftDimensionAnchor>('start'),[pending,setPending]=useState(false),[error,setError]=useState(false),flight=useRef(false),composing=useRef(false);
 const parsed=cadDraftExpressionLength(value),signature=JSON.stringify(component),candidate=useMemo(()=>parsed===null?null:cadDraftDriveDimension(component,index,parsed,anchor),[signature,index,parsed,anchor]),changed=parsed!==null&&Math.abs(parsed-length)>Math.max(1,length)*1e-12;
 useEffect(()=>{onPreview?.(!locked&&!pending&&changed&&candidate?candidate:undefined,'measured-length');return()=>onPreview?.(undefined,'measured-length');},[candidate,changed,locked,pending,onPreview]);
 async function apply(){
  if(locked||flight.current||!candidate||!changed||composing.current)return;
  const finishFocus=onBeginFocusReturn();flight.current=true;setPending(true);setError(false);
  try{const accepted=await onUpdate(candidate,`${zh?'按尺寸修改':'Edit measured length'}: ${label}`);if(accepted===false){setError(true);finishFocus?.(null);}else {setValue('');finishFocus?.(candidate);}}
  catch{setError(true);finishFocus?.(null);}finally{flight.current=false;setPending(false);}
 }
 return <>
  {component.kind!=='primitive'?<label className="cad-draft-dimension-anchor"><span>{zh?'固定位置':'Fixed anchor'}</span><HTMLSelect aria-label={zh?'固定位置':'Fixed anchor'} value={anchor} disabled={locked||pending} options={[{value:'start',label:zh?'起点':'Start'},{value:'end',label:zh?'终点':'End'},{value:'center',label:zh?'中点':'Midpoint'}]} onChange={event=>{setAnchor(event.currentTarget.value as CadDraftDimensionAnchor);setError(false);}}/></label>:null}
  <InputGroup className="cad-draft-measured-length-input" small aria-label={zh?'目标量测长度':'Target measured length'} title="m / cm / mm" placeholder={`${measuredDisplay(length)} m`} value={value} disabled={locked||pending} onFocus={()=>{if(!locked&&!pending&&changed&&candidate)onPreview?.(candidate,'measured-length');}} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}} onBlur={()=>{composing.current=false;}} onChange={event=>{setValue(event.currentTarget.value);setError(false);}} onKeyDown={event=>{
   if((event.ctrlKey||event.metaKey)&&event.code==='KeyS')return;event.stopPropagation();
   if(cadDraftComposing(event.nativeEvent,composing.current))return;
   if(event.key==='Enter'){event.preventDefault();void apply();}if(event.key==='Escape'){event.preventDefault();setValue('');setError(false);onCancelFocusReturn();}
  }}/>
  <Button small text={zh?'应用量测长度':'Apply measured length'} disabled={locked||pending||!candidate||!changed} loading={pending} onClick={()=>void apply()}/>
  {candidate&&changed?<CadDraftDimensionImpact before={component} after={candidate} locale={locale}/>:null}
  {value&&!candidate?<p role="alert">{zh?'尺寸无效或会导致轮廓自交、短边、越界或墙洞冲突。':'Invalid length, or it would create an intersection, short edge, out-of-bounds geometry or an opening conflict.'}</p>:null}
  {error?<p role="alert">{zh?'修改未被接受，几何与标注保留原值。':'The change was not accepted. Geometry and measurements retain their original values.'}</p>:null}
 </>;
}
