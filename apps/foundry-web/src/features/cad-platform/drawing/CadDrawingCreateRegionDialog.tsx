import {cadDrawingFormatNumber} from './cadDrawingNumberFormat';
import {useEffect,useRef,useState} from 'react';
import {Button,Callout,Dialog,DialogBody,DialogFooter,HTMLSelect} from '@blueprintjs/core';
import type {CadDrawingDocument,CadDrawingEntity} from './cadDrawingDocument';
import {cadDrawingCreateRegion,cadDrawingRegionAnalyze} from './cadDrawingRegion';

type Region=Extract<CadDrawingEntity,{kind:'region'}>;
type Candidate={entity:Region;analysis:ReturnType<typeof cadDrawingRegionAnalyze>};
export function CadDrawingCreateRegionDialog({document,selectedIds,id,layerId,locale,onClose,onApply,onPreview}:{document:CadDrawingDocument;selectedIds:readonly string[];id:string;layerId:string;locale:string;onClose:()=>void;onApply:(entity:Region)=>boolean;onPreview:(entity:Region|null)=>void}){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en;
 const [style,setStyle]=useState<0|1|2>(0),[result,setResult]=useState<Candidate|null>(null),[error,setError]=useState('');
 const accepted=useRef<Candidate|null>(null),currentStyle=useRef(style);
 useEffect(()=>{
  let current=true;accepted.current=null;setResult(null);setError('');onPreview(null);
  try{
   const entity=cadDrawingCreateRegion(document,selectedIds,{id,layerId,hatchStyle:style}),analysis=cadDrawingRegionAnalyze(entity),candidate={entity,analysis};
   if(current&&currentStyle.current===style){accepted.current=candidate;setResult(candidate);onPreview(entity);}
  }catch(reason){if(current)setError(reason instanceof Error?reason.message:String(reason));}
  return()=>{current=false;accepted.current=null;onPreview(null);};
 },[document,selectedIds,id,layerId,style,onPreview]);
 const apply=()=>{const candidate=accepted.current;if(!candidate||candidate.entity.hatchStyle!==currentStyle.current)return;if(!onApply(candidate.entity))setError(t('填充区域未被接受，预览已保留，可重试。','The region was not accepted. The preview is retained for retry.'));};
 const factor=document.displayUnit==='mm'?1000:document.displayUnit==='cm'?100:1,unit=document.displayUnit??'m';
 return <Dialog isOpen title={t('创建填充区域','Create filled region')} onClose={onClose} canOutsideClickClose={false} canEscapeKeyClose={false} style={{width:'min(440px, calc(100vw - 24px))'}}>
  <div onKeyDown={event=>{event.stopPropagation();if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;if(event.key==='Escape'){event.preventDefault();onClose();}else if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();apply();}}} onKeyUp={event=>event.stopPropagation()}>
   <DialogBody><p>{t('已选闭合轮廓','Selected closed contours')} · {selectedIds.length}</p>
    <label className="cad-drawing-field"><span>{t('孤岛样式','Island style')}</span><HTMLSelect aria-label={t('孤岛样式','Island style')} value={style} options={[{value:0,label:t('交替填充','Normal')},{value:1,label:t('仅外层','Outer')},{value:2,label:t('忽略孤岛','Ignore islands')}]} onChange={event=>{const next=Number(event.target.value) as 0|1|2;currentStyle.current=next;accepted.current=null;setStyle(next);}}/></label>
    {result&&<dl className="cad-drawing-measurements"><div><dt>{t('填充面积','Filled area')}</dt><dd>{cadDrawingFormatNumber(result.analysis.filledArea*factor*factor,locale)} {unit}²</dd></div><div><dt>{t('外露边界长度','Exposed boundary length')}</dt><dd>{result.analysis.filledBoundaryLength.value===null?t('暂不可计算','Unavailable'):`${cadDrawingFormatNumber(result.analysis.filledBoundaryLength.value*factor,locale)} ${unit}`}</dd></div></dl>}
    <p>{t('创建独立填充对象，原轮廓及其关联尺寸保留。','Creates an independent fill and retains the original contours and linked dimensions.')}</p>
    {error&&<Callout intent="danger">{error}</Callout>}
   </DialogBody><DialogFooter actions={<><Button text={t('取消','Cancel')} onClick={onClose}/><Button intent="primary" disabled={!result} text={t('创建','Create')} onClick={apply}/></>}/>
  </div>
 </Dialog>;
}
