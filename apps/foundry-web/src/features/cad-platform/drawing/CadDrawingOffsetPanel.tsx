import {cadDrawingFormatNumber} from './cadDrawingNumberFormat';
import {Button,Callout,InputGroup} from '@blueprintjs/core';
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {cadParseLengthMetres} from '../modeling/cadLengthInput';
import type {CadDrawingDocument,CadDrawingEntity} from './cadDrawingDocument';
import {cadDrawingQuantity} from './cadDrawingGeometry';
import {cadDrawingOffsetAsync} from './cadDrawingOffset';

export type CadDrawingOffsetPanelProps={document:CadDrawingDocument;selectedIds:string[];canEdit:boolean;locale?:string;onChange:(document:CadDrawingDocument,label:string)=>boolean|void;onSelectionChange?:(ids:string[])=>void;onStatus?:(message:string)=>void;onPreviewChange?:(entities:readonly CadDrawingEntity[])=>void};
let fallbackId=0;
function newOffsetId(){return `offset-${globalThis.crypto?.randomUUID?.()??`${Date.now().toString(36)}-${++fallbackId}`}`;}
export function CadDrawingOffsetPanel({document,selectedIds,canEdit,locale='zh-CN',onChange,onSelectionChange,onStatus,onPreviewChange}:CadDrawingOffsetPanelProps){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en,unit=document.displayUnit??'m',factor=unit==='mm'?1000:unit==='cm'?100:1;
 const [text,setText]=useState(()=>String(.1*factor)),[notice,setNotice]=useState('');
 const previousUnit=useRef(unit);
 useEffect(()=>{const before=previousUnit.current;if(before===unit)return;previousUnit.current=unit;setText(value=>{const distance=cadParseLengthMetres(/(?:mm|cm|m)\b/u.test(value)?value:`${value} ${before}`,Infinity);return distance===null?value:String(Number((distance*factor).toPrecision(12)));});},[unit,factor]);
 const selectionKey=JSON.stringify(selectedIds),ids=useMemo(()=>[...selectedIds],[selectionKey]);
 const parsed=cadParseLengthMetres(/(?:mm|cm|m)\b/u.test(text)?text:`${text} ${unit}`,Infinity),validDistance=parsed!==null&&parsed!==0;
 const key=JSON.stringify([selectionKey,text,unit,canEdit]);
 type Result=Awaited<ReturnType<typeof cadDrawingOffsetAsync>>;
 type Totals={count:number;length:number;perimeter:number;area:number;closedCount:number};
 const [state,setState]=useState<{document:CadDrawingDocument;key:string;result?:Result;totals?:Totals;error?:string}>(),[retry,setRetry]=useState(0),[cancelled,setCancelled]=useState(false);
 const owner=useRef({document,key,canEdit,onChange,onSelectionChange,onStatus,onPreviewChange}),generation=useRef(0),abort=useRef<AbortController>();
 useLayoutEffect(()=>{owner.current={document,key,canEdit,onChange,onSelectionChange,onStatus,onPreviewChange};});
 useLayoutEffect(()=>{generation.current++;abort.current?.abort();setState(undefined);setCancelled(false);owner.current.onPreviewChange?.([]);return()=>{generation.current++;abort.current?.abort();owner.current.onPreviewChange?.([]);};},[document,key]);
 useEffect(()=>{
  if(!canEdit||!validDistance||!ids.length||cancelled)return;
  const controller=new AbortController(),token=++generation.current;abort.current=controller;setState(undefined);owner.current.onPreviewChange?.([]);
  const owns=()=>!controller.signal.aborted&&token===generation.current&&owner.current.document===document&&owner.current.key===key&&owner.current.canEdit;
  cadDrawingOffsetAsync(document,ids,{distance:parsed!,allocateId:()=>newOffsetId()},{signal:controller.signal}).then(result=>{
   if(!owns())return;const created=new Set(result.selectedIds),entities=result.document.entities.filter(entity=>created.has(entity.id));
   const totals=entities.reduce<Totals>((sum,entity)=>{const q=cadDrawingQuantity(entity);return{count:sum.count+1,length:sum.length+q.length,perimeter:sum.perimeter+q.perimeter,area:sum.area+(q.area??0),closedCount:sum.closedCount+(q.area!==null?1:0)};},{count:0,length:0,perimeter:0,area:0,closedCount:0});
   if(!owns())return;setState({document,key,result,totals});owner.current.onPreviewChange?.(entities);
  },reason=>{if(!owns())return;setState({document,key,error:reason instanceof Error?reason.message:String(reason)});owner.current.onPreviewChange?.([]);});
  return()=>controller.abort();
 },[document,key,canEdit,parsed,validDistance,ids,retry,cancelled]);
 const current=state?.document===document&&state.key===key?state:undefined,preview={result:current?.result??null,error:current?.error??null,totals:current?.totals??null};
 const pending=canEdit&&validDistance&&ids.length>0&&!cancelled&&!current;
 const cancel=()=>{generation.current++;abort.current?.abort();setCancelled(true);setState(undefined);owner.current.onPreviewChange?.([]);};
 const apply=()=>{if(!canEdit||!preview.result||owner.current.document!==document||owner.current.key!==key)return;try{const ports=owner.current,label=t('\u521b\u5efa\u504f\u79fb\u526f\u672c','Create offset copies');if(ports.onChange(preview.result.document,label)===false){const message=t('\u672a\u5e94\u7528\u504f\u79fb\u526f\u672c\uff1b\u5f53\u524d\u4fee\u6539\u672a\u88ab\u63a5\u53d7\uff0c\u8f93\u5165\u4e0e\u9884\u89c8\u5df2\u4fdd\u7559\u3002','Offset copies were not applied. The change was not accepted; your input and preview are retained.');setNotice(message);ports.onStatus?.(message);return;}ports.onSelectionChange?.([...preview.result.selectedIds]);const message=`${t('\u5df2\u521b\u5efa\u504f\u79fb\u526f\u672c','Offset copies created')}: ${preview.result.selectedIds.length}`;setNotice(message);ports.onStatus?.(message);}catch(error){const message=error instanceof Error?error.message:String(error);setNotice(message);owner.current.onStatus?.(message);}};
 const number=(value:number)=>cadDrawingFormatNumber(value,locale),invalid=!validDistance||!!preview.error;
 return <section aria-label={t('偏移副本','Offset copies')} className="cad-drawing-offset-panel" style={{padding:9,borderTop:'1px solid #d4dbe3'}}>
  <h3 style={{fontSize:12,margin:'0 0 8px'}}>{t('偏移副本','Offset copies')}</h3>
  <label className="cad-drawing-field"><span>{t('偏移距离','Offset distance')}</span><InputGroup small aria-label={t('偏移距离','Offset distance')} value={text} disabled={!canEdit} intent={invalid?'danger':'none'} rightElement={<span className="cad-drawing-unit">{unit}</span>} onChange={event=>{setText(event.target.value);setNotice('');}}/></label>
  <p style={{fontSize:11,color:'#677482'}}>{t('正值：开放路径向行进左侧偏移，闭合轮廓向外偏移，独立圆与圆弧增大半径；混合路径保留真实圆弧，按路径方向偏移；负值方向相反。','Positive values move open paths to their left, expand closed contours, and increase standalone circle or arc radii. Curved path edges retain analytic arcs and use path-side offset directions. Negative values reverse these directions.')}</p>
  {!canEdit&&<p style={{fontSize:11,color:'#677482'}}>{t('当前为只读状态或正在处理，不能应用偏移。','The drawing is read-only or busy; offsets cannot be applied.')}</p>}
  {!ids.length&&<p>{t('请选择要偏移的图元。','Select entities to offset.')}</p>}
  {!validDistance&&<Callout intent="danger">{t('请输入非零的有效偏移距离，可带 m、cm 或 mm 单位。','Enter a valid nonzero offset distance, optionally with m, cm or mm units.')}</Callout>}
  {preview.error&&<Callout intent="danger" title={t('无法偏移所选图元','Unable to offset the selection')}>{preview.error}</Callout>}
  {preview.totals&&<div aria-label={t('偏移预览','Offset preview')}><strong>{t('新副本预览','New copies preview')}</strong><dl className="cad-drawing-measurements"><div><dt>{t('新图元','New entities')}</dt><dd>{preview.totals.count}</dd></div><div><dt>{t('长度','Length')}</dt><dd>{number(preview.totals.length*factor)} {unit}</dd></div><div><dt>{t('周长','Perimeter')}</dt><dd>{number(preview.totals.perimeter*factor)} {unit}</dd></div><div><dt>{t('代数面积','Algebraic area')}</dt><dd>{preview.totals.closedCount?`${number(preview.totals.area*factor*factor)} ${unit}²`:'—'}</dd></div></dl></div>}
  <p style={{fontSize:11,color:'#677482'}}>{t('保留原图元和原有关联尺寸；副本不复制关联尺寸。任一图元失败时整批不会应用。','Original geometry and its linked dimensions are retained. Linked dimensions are not copied. If any entity fails, the whole batch is blocked.')}</p>
  {pending&&<p role="status">{t("\u6b63\u5728\u8ba1\u7b97\u504f\u79fb\u9884\u89c8","Computing offset preview")}</p>}
  {(pending||preview.result)&&<Button small text={t("\u53d6\u6d88\u9884\u89c8","Cancel preview")} onClick={cancel}/>}
  {(cancelled||preview.error)&&<Button small text={t("\u91cd\u8bd5\u9884\u89c8","Retry preview")} disabled={!canEdit||!validDistance} onClick={()=>{setCancelled(false);setRetry(value=>value+1);}}/>}
  <Button small intent="primary" text={t('应用偏移副本','Apply offset copies')} disabled={!canEdit||!preview.result} onClick={apply}/>
  {notice&&<p role="status" style={{fontSize:11,overflowWrap:'anywhere'}}>{notice}</p>}
 </section>;
}
