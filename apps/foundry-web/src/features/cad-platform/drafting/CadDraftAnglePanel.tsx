import {cadDraftComposing} from './cadDraftComposition';
import {Button,HTMLSelect,InputGroup} from '@blueprintjs/core';
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadDraftParseModalValue} from './cadDraftModalInput';
import {cadDraftDrivingAngles,cadDraftDriveAngle,cadDraftAngleCopy,type CadDraftAngleAnchor} from './cadDraftDrivingAngles';
import {CadDraftAnglePreview} from './CadDraftAnglePreview';
import {CadDraftDimensionImpact} from './CadDraftDimensionImpact';
import type {CadDraftPropertyPreview} from './useCadDraftPropertyPreview';
type Props={component:CadModelComponent;locale:string;locked:boolean;onUpdate:(next:CadModelComponent,label:string)=>unknown;onPreview?:(next:CadModelComponent|undefined,operation?:CadDraftPropertyPreview['operation'])=>void};
export function CadDraftAnglePanel(props:Props){
 if(!cadDraftDrivingAngles(props.component).length)return null;
 return <AnglePanel key={props.component.id} {...props}/>;
}
function AnglePanel({component,locale,locked,onUpdate,onPreview}:Props){
 const [open,setOpen]=useState(false);
 const copy=cadDraftAngleCopy(locale),angles=cadDraftDrivingAngles(component),[selected,setSelected]=useState(0),index=selected<angles.length?selected:0,[anchor,setAnchor]=useState<CadDraftAngleAnchor>('previous'),[value,setValue]=useState(''),[pending,setPending]=useState(false),[error,setError]=useState(false),flight=useRef(false),ticket=useRef(0),composing=useRef(false),alive=useRef(true),latest=useRef({locked,onUpdate});latest.current={locked,onUpdate};
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const signature=JSON.stringify(component);
 useLayoutEffect(()=>{ticket.current++;flight.current=false;setPending(false);setValue('');setError(false);if(selected>=angles.length)setSelected(0);},[signature]);
 const parsed=cadDraftParseModalValue(value,'angle',true),target=parsed.kind==='valid'?parsed.value:undefined,candidate=useMemo(()=>target===undefined?null:cadDraftDriveAngle(component,index,target,anchor),[signature,index,target,anchor]),changed=parsed.kind==='valid'&&Math.abs(parsed.value-angles[index]!.degrees)>1e-9;
 useEffect(()=>{onPreview?.(open&&!locked&&!pending&&changed&&candidate?candidate:undefined,'interior-angle');return()=>onPreview?.(undefined,'interior-angle');},[candidate,changed,open,locked,pending,onPreview]);
 async function apply(){
  if(latest.current.locked||flight.current||!candidate||!changed||composing.current||!alive.current)return;
  flight.current=true;const started=++ticket.current;setPending(true);setError(false);
  try{const accepted=await latest.current.onUpdate(candidate,`${copy.title}: ${index+1} - ${Number(parsed.kind==='valid'?parsed.value:0)}°`);if(alive.current&&ticket.current===started){if(accepted===false)setError(true);else setValue('');}}
  catch{if(alive.current&&ticket.current===started)setError(true);}finally{if(ticket.current===started){flight.current=false;if(alive.current)setPending(false);}}
 }
 return <details className="cad-draft-property-section cad-draft-angle-panel" onToggle={event=>setOpen(event.currentTarget.open)}>
  <summary>{copy.title}</summary><p className="cad-draft-quantity-note">{copy.hint}</p>
  <HTMLSelect aria-label={copy.corner} value={index} disabled={locked||pending} options={angles.map(item=>({value:item.index,label:`${item.index+1} · ${Number(item.degrees.toPrecision(8))}°`}))} onChange={event=>{setSelected(Number(event.currentTarget.value));setValue('');setError(false);}}/>
  <label className="cad-draft-dimension-anchor"><span>{copy.anchor}</span><HTMLSelect aria-label={copy.anchor} value={anchor} disabled={locked||pending} options={[{value:'previous',label:copy.previous},{value:'next',label:copy.next}]} onChange={event=>{setAnchor(event.currentTarget.value as CadDraftAngleAnchor);setError(false);}}/></label>
  <CadDraftAnglePreview before={component} after={candidate} index={index} anchor={anchor} locale={locale}/>
  <InputGroup small aria-label={copy.target} placeholder={`${Number(angles[index]!.degrees.toPrecision(8))}°`} title={copy.input} value={value} disabled={locked||pending} onFocus={()=>{if(open&&!locked&&!pending&&changed&&candidate)onPreview?.(candidate,'interior-angle');}} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}} onBlur={()=>{composing.current=false;}} onChange={event=>{setValue(event.currentTarget.value);setError(false);}} onKeyDown={event=>{if((event.ctrlKey||event.metaKey)&&event.code==='KeyS')return;event.stopPropagation();if(cadDraftComposing(event.nativeEvent,composing.current))return;if(event.key==='Enter'){event.preventDefault();void apply();}if(event.key==='Escape'){event.preventDefault();setValue('');setError(false);}}}/>
  <Button small text={copy.apply} disabled={locked||pending||!candidate||!changed} loading={pending} onClick={()=>void apply()}/>
  {value&&!candidate?<p role="alert">{copy.invalid}</p>:null}{error?<p role="alert">{copy.rejected}</p>:null}
  {candidate&&changed?<CadDraftDimensionImpact before={component} after={candidate} locale={locale}/>:null}
 </details>;
}
