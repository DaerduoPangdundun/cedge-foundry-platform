import {Button,InputGroup} from '@blueprintjs/core';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {CadProfile} from '../modeling/cadModelingContracts';
import {cadParseLengthMetres} from '../modeling/cadLengthInput';
import {cadDraftQuantities} from '../modeling/cadDraftQuantities';
import {cadNumericDisplay} from '../modeling/cadNumericDisplay';
import {cadDraftProfileOffset} from './cadDraftProfileOffset';

export function CadDraftOutlineOffsetPanel({component,locked,locale,onUpdate,onPreview}:{component:CadProfile;locked:boolean;locale:string;onUpdate:(next:CadProfile)=>unknown|Promise<unknown>;onPreview?:(next:CadProfile|undefined)=>void}){
 const zh=locale.startsWith('zh'),title=zh?'轮廓等距偏移':'Offset closed outline',label=zh?'偏移距离':'Offset distance';
 const [value,setValue]=useState(''),[submitting,setSubmitting]=useState(false),[failed,setFailed]=useState(false),flight=useRef(false);
 const signature=JSON.stringify(component),current=useRef(signature);current.current=signature;
 const alive=useRef(true);useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{setValue('');setFailed(false);},[signature]);
 const candidate=useMemo(()=>{const distance=cadParseLengthMetres(value);if(distance===null||distance===0)return;try{return cadDraftProfileOffset(component,distance);}catch{return;}},[component,value]);
 const quantity=candidate?cadDraftQuantities(candidate):undefined;
 useEffect(()=>{onPreview?.(locked?undefined:candidate);return()=>onPreview?.(undefined);},[candidate,locked,onPreview]);
 async function apply(){
  if(locked||flight.current||!candidate||current.current!==signature)return;
  flight.current=true;setSubmitting(true);setFailed(false);
  try{const accepted=await onUpdate(candidate);if(alive.current&&current.current===signature){if(accepted===false)setFailed(true);else setValue('');}}
  catch{if(alive.current&&current.current===signature)setFailed(true);}
  finally{flight.current=false;if(alive.current)setSubmitting(false);}
 }
 return <form className="cad-draft-property-section" aria-label={title} onSubmit={event=>{event.preventDefault();void apply();}} onKeyDown={event=>{if(!((event.ctrlKey||event.metaKey)&&event.code==='KeyS'))event.stopPropagation();if(event.key==='Escape'){event.preventDefault();setValue('');setFailed(false);}}}>
  <strong>{title}</strong>
  <p className="cad-draft-quantity-note">{zh?'正值内缩，负值外扩；按世界坐标距离偏移，保留拉伸高度。支持 m/cm/mm。':'Positive insets, negative outsets. Uses world distances and retains extrusion height. Accepts m/cm/mm.'}</p>
  <InputGroup small data-cad-offset-distance aria-label={label} value={value} disabled={locked||submitting} placeholder="250 mm" onChange={event=>{setValue(event.currentTarget.value);setFailed(false);}}/>
  {quantity?.ok?<p role="status">{zh?'偏移后面积':'Area after offset'}: {cadNumericDisplay(quantity.areaM2)} m²</p>:value.trim()?<p role="alert">{zh?'距离无效，或偏移会使轮廓塌陷、自交或超出范围。':'Invalid distance, or the offset collapses, crosses or exceeds the supported outline.'}</p>:null}
  <Button small type="submit" disabled={locked||submitting||!candidate} text={zh?'应用轮廓偏移':'Apply outline offset'}/>
  {failed?<p role="alert">{zh?'原生建模未确认偏移，请检查后重试。':'Native modeling did not confirm the offset. Check the result before retrying.'}</p>:null}
 </form>;
}
