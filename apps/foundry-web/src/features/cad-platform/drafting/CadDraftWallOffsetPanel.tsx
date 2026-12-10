import {Button,InputGroup} from '@blueprintjs/core';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {CadModelComponent,CadWall} from '../modeling/cadModelingContracts';
import {cadPrepareDuplicatePlan,type CadDuplicatePlan} from '../modeling/cadDuplicatePlan';
import {cadParseLengthMetres} from '../modeling/cadLengthInput';
import {cadNumericDisplay} from '../modeling/cadNumericDisplay';
import {cadDraftQuantities,cadDraftWallFaceQuantities} from '../modeling/cadDraftQuantities';
import {cadDraftWallOffset} from './cadDraftWallOffset';
import type {CadDraftDuplicateCommitResult} from './cadDraftDuplicateContracts';
import type {CadDraftPropertyPreview} from './useCadDraftPropertyPreview';

export type CadDraftWallOffsetCommit=(plan:CadDuplicatePlan,delta:readonly[number,number],publishGuard:()=>boolean)=>Promise<CadDraftDuplicateCommitResult>;
export function CadDraftWallOffsetPanel({wall,components,names,locked,locale,onCommit,onPreview}:{wall:CadWall;components:readonly CadModelComponent[];names:Readonly<Record<string,string>>;locked:boolean;locale:string;onCommit:CadDraftWallOffsetCommit;onPreview?:(next:CadModelComponent|undefined,operation?:CadDraftPropertyPreview['operation'])=>void}){
 const zh=locale.startsWith('zh'),title=zh?'平行墙副本':'Parallel wall copy';
 const [value,setValue]=useState(''),[submitting,setSubmitting]=useState(false),[failure,setFailure]=useState<'rejected'|'unknown'|null>(null),flight=useRef(false),alive=useRef(true);
 const signature=JSON.stringify([wall,components,names]),current=useRef(signature);current.current=signature;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{setValue('');setFailure(null);},[signature]);
 const plan=useMemo(()=>cadPrepareDuplicatePlan({components,names},[wall.id]),[components,names,wall.id]);
 const offset=useMemo(()=>{const distance=cadParseLengthMetres(value,Infinity);if(distance===null||distance===0||!plan)return;try{return cadDraftWallOffset(wall,distance);}catch{return;}},[wall,plan,value]);
 const quantity=offset?cadDraftQuantities(offset.candidate):undefined;
 const face=offset?cadDraftWallFaceQuantities(offset.candidate):undefined;
 useEffect(()=>{onPreview?.(locked?undefined:offset?.candidate,'wall-offset-copy');return()=>onPreview?.(undefined,'wall-offset-copy');},[offset,locked,onPreview]);
 async function apply(){
  if(locked||flight.current||!offset||!plan||current.current!==signature)return;
  flight.current=true;setSubmitting(true);setFailure(null);
  const publishGuard=()=>alive.current&&current.current===signature;
  try{
   const result=await onCommit(plan,offset.delta,publishGuard);
   if(!alive.current||current.current!==signature)return;
   if(result===true||Array.isArray(result)&&result.length>0){setValue('');return;}
   if(typeof result==='object'&&result!==null&&'outcome' in result&&result.outcome==='rejected')setFailure('rejected');
   else {setValue('');setFailure('unknown');}
  }catch{if(publishGuard()){setValue('');setFailure('unknown');}}
  finally{flight.current=false;if(alive.current)setSubmitting(false);}
 }
 return <form className="cad-draft-property-section" aria-label={title} onSubmit={event=>{event.preventDefault();void apply();}} onKeyDown={event=>{if((event.ctrlKey||event.metaKey)&&event.code==='KeyS')return;event.stopPropagation();if(event.key==='Escape'&&!submitting){event.preventDefault();setValue('');setFailure(null);}}}>
  <strong>{title}</strong>
  <p className="cad-draft-quantity-note">{zh?'创建新墙并保留原墙。沿起点到终点，正值向左、负值向右；按世界距离偏移，复制墙高、墙厚与门窗。支持 m/cm/mm。':'Creates a new wall and retains the original. Looking from start to end, positive offsets left and negative offsets right. Uses world distances and copies height, thickness and openings. Accepts m/cm/mm.'}</p>
  <InputGroup small data-cad-offset-distance aria-label={zh?'墙段偏移距离':'Wall offset distance'} value={value} disabled={locked||submitting||!plan} placeholder="250mm" onChange={event=>{setValue(event.currentTarget.value);setFailure(null);}}/>
  {quantity?.ok?<p role="status">{zh?'副本中心线长度':'Copy centreline length'}: {cadNumericDisplay(quantity.centerlineLengthM!)} m</p>:value.trim()?<p role="alert">{zh?'偏移距离无效，或副本超出支持范围。':'Invalid offset distance or the copy exceeds the supported range.'}</p>:!plan?<p role="status">{zh?'当前场景不能再复制墙段，请检查构件数量和场景状态。':'This scene cannot allocate another wall copy. Check component count and scene state.'}</p>:null}
  {face&&!locked?<div className="cad-draft-quantities" aria-label={zh?'副本墙面量预览':'Copy wall-face preview'}>
   <strong>{zh?'副本墙面量（预览）':'Copy wall-face quantities (preview)'}</strong>
   <dl>
    <div><dt>{zh?'单侧毛墙面面积':'Gross area of one wall face'}</dt><dd>{cadNumericDisplay(face.grossM2)} m²</dd></div>
    <div><dt>{zh?'洞口扣减':'Opening deduction'}</dt><dd>{cadNumericDisplay(face.openingM2)} m²</dd></div>
    <div><dt>{zh?'单侧净墙面面积':'Net area of one wall face'}</dt><dd>{cadNumericDisplay(face.netM2)} m²</dd></div>
   </dl>
   <p className="cad-draft-quantity-note">{zh?'仅为新增副本的几何墙面量，已扣除门窗；体积由创建后的原生模型核验。':'Geometric face areas for the new copy only, with openings deducted. Volume is verified by the native model after creation.'}</p>
  </div>:null}
  <Button small type="submit" icon="duplicate" text={zh?'创建平行墙副本':'Create parallel wall copy'} disabled={locked||submitting||!offset}/>
  {failure?<p role="alert">{failure==='rejected'?(zh?'原生建模拒绝了副本，原墙未变，可检查后重试。':'Native modeling rejected the copy. The original is unchanged; check before retrying.'):(zh?'本次结果未确认，预览已撤销。请核对场景后重新输入距离。':'The result was not confirmed and the preview was cleared. Check the scene before entering a new distance.')}</p>:null}
 </form>;
}
