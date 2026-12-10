import {cadDrawingFormatNumber} from './cadDrawingNumberFormat';
import {Button,Callout,InputGroup} from '@blueprintjs/core';
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {cadParseLengthMetres} from '../modeling/cadLengthInput';
import type {CadDrawingDocument,CadDrawingEntity} from './cadDrawingDocument';
import {cadDrawingQuantity} from './cadDrawingGeometry';
import {cadDrawingPathEdge} from './cadDrawingPath';
import {cadDrawingJoin} from './cadDrawingJoin';

export type CadDrawingJoinPanelProps={document:CadDrawingDocument;selectedIds:string[];canEdit:boolean;locale?:string;onChange:(document:CadDrawingDocument,label:string)=>boolean|void;onSelectionChange?:(ids:string[])=>void;onStatus?:(message:string)=>void;onPreviewChange?:(entities:readonly CadDrawingEntity[])=>void};
export function CadDrawingJoinPanel({document,selectedIds,canEdit,locale='zh-CN',onChange,onSelectionChange,onStatus,onPreviewChange}:CadDrawingJoinPanelProps){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en,unit=document.displayUnit??'m',factor=unit==='mm'?1000:unit==='cm'?100:1;
 const [text,setText]=useState('0'),[notice,setNotice]=useState('');
 const previousUnit=useRef(unit);
 useEffect(()=>{const before=previousUnit.current;if(before===unit)return;previousUnit.current=unit;setText(value=>{const tolerance=cadParseLengthMetres(/(?:mm|cm|m)\b/u.test(value)?value:`${value} ${before}`,Infinity);return tolerance===null?value:String(Number((tolerance*factor).toPrecision(12)));});},[unit,factor]);
 const selectionKey=JSON.stringify(selectedIds),ids=useMemo(()=>[...selectedIds],[selectionKey]);
 useEffect(()=>{setNotice('');},[document,selectionKey]);
 const parsed=cadParseLengthMetres(/(?:mm|cm|m)\b/u.test(text)?text:`${text} ${unit}`,Infinity),validTolerance=parsed!==null&&parsed>=0;
 const preview=useMemo(()=>{if(ids.length<2||parsed===null||parsed<0)return{result:null,entity:null,quantity:null,error:null};try{const result=cadDrawingJoin(document,ids,{tolerance:parsed}),entity=result.document.entities.find(entity=>result.selectedIds.includes(entity.id));if(!entity||(entity.kind!=='polyline'&&entity.kind!=='path'))throw Error('Join preview did not produce a path');return{result,entity,quantity:cadDrawingQuantity(entity),error:null};}catch(error){return{result:null,entity:null,quantity:null,error:error instanceof Error?error.message:String(error)};}},[document,ids,parsed]);
 const previewEntities=useMemo(()=>{if(!canEdit||!preview.result)return[];const resultIds=new Set(preview.result.selectedIds);return preview.result.document.entities.filter(entity=>resultIds.has(entity.id));},[canEdit,preview.result]);
 const previewCallback=useRef(onPreviewChange);useLayoutEffect(()=>{previewCallback.current=onPreviewChange;});const hasPreviewSubscriber=!!onPreviewChange;
 useEffect(()=>{const callback=previewCallback.current;callback?.(previewEntities);return()=>callback?.([]);},[previewEntities,hasPreviewSubscriber]);
 const apply=()=>{if(!canEdit||!preview.result)return;try{if(onChange(preview.result.document,t('连接路径','Join paths'))===false){const message=t('未应用连接；修改未被接受，容差输入和预览已保留。','The join was not accepted. Your tolerance input and preview are retained.');setNotice(message);onStatus?.(message);return;}onSelectionChange?.([...preview.result.selectedIds]);const message=`${t('已连接路径','Paths joined')}: ${ids.length} → 1 · ${t('重新关联尺寸','Remapped dimensions')}: ${preview.result.remappedDimensionCount}`;setNotice(message);onStatus?.(message);}catch(error){const message=error instanceof Error?error.message:String(error);setNotice(message);onStatus?.(message);}};
 const arcRadii:number[]=[];if(preview.entity?.kind==='path')for(let i=0;i<preview.entity.bulges.length&&arcRadii.length<21;i++)if(preview.entity.bulges[i]!==0){const arc=cadDrawingPathEdge(preview.entity,i).arc;if(arc)arcRadii.push(arc.radius);}
 const number=(value:number)=>cadDrawingFormatNumber(value,locale);
 const row=(label:string,value:string|number)=><div key={label} style={{display:'flex',justifyContent:'space-between',gap:12,margin:'5px 0'}}><dt>{label}</dt><dd style={{margin:0,textAlign:'right',fontVariantNumeric:'tabular-nums'}}>{value}</dd></div>;
 return <section aria-label={t('连接路径','Join paths')} className="cad-drawing-join-panel" style={{padding:12,color:'#344251',background:'#f7f8fa',fontSize:12,lineHeight:1.5}}>
  <h3 style={{fontSize:13,color:'#344251',margin:'0 0 10px'}}>{t('连接路径','Join paths')}</h3>
  <label className="cad-drawing-field" style={{display:'grid',gridTemplateColumns:'minmax(80px,1fr) minmax(110px,1.4fr)',alignItems:'center',gap:8}}><span>{t('连接容差','Join tolerance')}</span><InputGroup small aria-label={t('连接容差','Join tolerance')} value={text} disabled={!canEdit} intent={!validTolerance||preview.error?'danger':'none'} rightElement={<span className="cad-drawing-unit" style={{color:'#627180'}}>{unit}</span>} onChange={event=>{setText(event.target.value);setNotice('');}}/></label>
  <p style={{color:'#627180',margin:'9px 0'}}>{t('默认 0 仅连接坐标完全一致的端点。正容差允许邻近端点移到配对中点；请核对下方实际位移后应用。','The default 0 joins exactly matching endpoints. A positive tolerance allows nearby endpoints to move to their paired midpoint. Review the actual movement before applying.')}</p>
  {!canEdit&&<p style={{color:'#627180'}}>{t('当前为只读状态或正在处理，不能应用连接。','The drawing is read-only or busy; the join cannot be applied.')}</p>}
  {ids.length<2&&<p>{t('请选择至少两个同层的直线或开放连续线。','Select at least two lines, arcs or open paths on the same layer.')}</p>}
  {!validTolerance&&<Callout intent="danger">{t('请输入大于或等于零的有效容差，可使用 m、cm 或 mm 单位。','Enter a valid tolerance of zero or greater, optionally with m, cm or mm units.')}</Callout>}
  {preview.error&&<Callout intent="danger" title={t('无法连接所选路径','Unable to join the selected paths')}>{preview.error}</Callout>}
  {preview.result&&preview.entity&&preview.quantity&&<div aria-label={t('连接预览','Join preview')} style={{padding:'8px 10px',border:'1px solid #cad5df',borderRadius:3,background:'#fff',color:'#344251'}}>
   <strong>{t('连接结果预览','Joined result preview')}</strong><p style={{margin:'6px 0'}}>{t('所选图元将替换为一个连续线图元','Selected entities will be replaced by one path')}: {ids.length} → 1</p>
   <dl style={{margin:'6px 0'}}>{preview.entity.kind==='path'&&row(t('曲边半径','Arc radii'),arcRadii.slice(0,20).map(radius=>number(radius*factor)).join(', ')+' '+unit+(arcRadii.length>20?' ...':''))}{row(t('路径','Path'),preview.entity.closed?t('闭合','Closed'):t('开放','Open'))}{row(t('顶点','Vertices'),preview.entity.points.length)}{row(t('长度','Length'),`${number(preview.quantity.length*factor)} ${unit}`)}{row(t('代数面积','Algebraic area'),preview.quantity.area===null?'—':`${number(preview.quantity.area*factor*factor)} ${unit}²`)}{row(t('连接位置','Joined endpoint pairs'),preview.result.mergedEndpointCount)}{row(t('最大端点位移','Maximum endpoint movement'),`${number(preview.result.maxEndpointDisplacement*factor)} ${unit}`)}{row(t('重新关联尺寸','Remapped dimensions'),preview.result.remappedDimensionCount)}</dl>
   {preview.result.maxEndpointDisplacement>0&&<Callout intent="warning">{t('近邻焊接会改变端点坐标，并可能改变关联尺寸的量测值。上述位移已包含在本预览中。','Nearby-endpoint welding changes endpoint coordinates and may change linked measurements. The movement above is included in this preview.')}</Callout>}
  </div>}
  <p style={{color:'#627180',margin:'10px 0'}}>{t('保留来源追溯信息，原有关联尺寸重新绑定到结果边。分支、不连通、匹配不明确或任一图元不可编辑时，整批拒绝。闭合面积按代数面积计算。','Source provenance is retained and linked dimensions are remapped to result edges. Branches, disconnected or ambiguous matches, and any uneditable entity block the entire operation. Closed contours use algebraic area.')}</p>
  <Button small intent="primary" text={t('应用连接','Apply join')} disabled={!canEdit||!preview.result} onClick={apply}/>
  {notice&&<p role="status" style={{color:'#344251',overflowWrap:'anywhere'}}>{notice}</p>}
 </section>;
}
