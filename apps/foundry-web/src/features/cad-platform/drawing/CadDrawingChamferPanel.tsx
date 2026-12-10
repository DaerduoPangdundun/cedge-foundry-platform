import {Button,Callout,InputGroup,Spinner} from '@blueprintjs/core';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {cadParseLengthMetres} from '../modeling/cadLengthInput';
import type {CadDrawingDocument,CadDrawingEntity} from './cadDrawingDocument';
import {cadDrawingChamferAsync,type CadDrawingChamferResult} from './cadDrawingChamfer';

export type CadDrawingChamferPanelProps={document:CadDrawingDocument;entityId:string;vertexIndices:readonly number[];canEdit:boolean;locale?:string;onChange:(document:CadDrawingDocument,label:string,result?:CadDrawingChamferResult)=>boolean|void;onStatus?:(message:string)=>void;onPreviewChange?:(entities:readonly CadDrawingEntity[])=>void;embedded?:boolean};
type Request={document:CadDrawingDocument;key:string;entityId:string;indices:number[];distance:number};
type Result=Awaited<ReturnType<typeof cadDrawingChamferAsync>>;
type Preview={request:Request;phase:'pending'|'ready'|'error';result?:Result;error?:string};
const parse=(text:string,unit:string)=>cadParseLengthMetres(/(?:mm|cm|m)\b/u.test(text)?text:`${text} ${unit}`,Infinity);
const factor=(unit:string)=>unit==='mm'?1000:unit==='cm'?100:1;

export function CadDrawingChamferPanel({document,entityId,vertexIndices,canEdit,locale='zh-CN',onChange,onStatus,onPreviewChange,embedded=false}:CadDrawingChamferPanelProps){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en,unit=document.displayUnit??'m';
 const [draft,setDraft]=useState(()=>({text:String(.1*factor(unit)),unit})),[request,setRequest]=useState<Request|null>(null),[preview,setPreview]=useState<Preview>(),[notice,setNotice]=useState('');
 const distance=parse(draft.text,draft.unit),valid=distance!==null&&distance>0,key=JSON.stringify([entityId,vertexIndices,draft,unit]);
 const current=useRef({document,key,canEdit,request}),callbacks=useRef({onChange,onStatus,onPreviewChange}),generation=useRef(0),abort=useRef<AbortController>();
 // Ownership and callbacks come only from committed renders, including after a Suspense transition.
 useLayoutEffect(()=>{current.current={document,key,canEdit,request};callbacks.current={onChange,onStatus,onPreviewChange};});
 useLayoutEffect(()=>{generation.current++;abort.current?.abort();current.current.request=null;setRequest(null);setPreview(undefined);callbacks.current.onPreviewChange?.([]);return()=>{generation.current++;abort.current?.abort();callbacks.current.onPreviewChange?.([]);};},[document,key,canEdit]);
 useEffect(()=>{if(draft.unit===unit)return;setDraft(previous=>{const value=parse(previous.text,previous.unit);return{unit,text:value===null?previous.text:String(value*factor(unit))};});},[unit,draft.unit]);
 useEffect(()=>{
  if(!request||!canEdit||request.document!==document||request.key!==key||current.current.request!==request)return;
  const controller=new AbortController(),owner=++generation.current;abort.current=controller;setPreview({request,phase:'pending'});callbacks.current.onPreviewChange?.([]);
  const owns=()=>!controller.signal.aborted&&generation.current===owner&&current.current.document===document&&current.current.key===key&&current.current.request===request&&current.current.canEdit;
  cadDrawingChamferAsync(document,request.entityId,request.indices,{distance:request.distance},{signal:controller.signal}).then(result=>{
   if(!owns())return;
   const entity=result.document.entities.find(e=>e.id===request.entityId);
   if(!entity){setPreview({request,phase:'error',error:t('倒角结果中未找到目标路径。','The target path is missing from the chamfer result.')});return;}
   setPreview({request,phase:'ready',result});callbacks.current.onPreviewChange?.([entity]);
  },error=>{if(!owns())return;setPreview({request,phase:'error',error:error instanceof Error?error.message:String(error)});callbacks.current.onPreviewChange?.([]);});
  return()=>{controller.abort();if(generation.current===owner)generation.current++;};
 },[request,document,key,canEdit]);
 const matches=!!request&&request.document===document&&request.key===key&&canEdit&&preview?.request===request;
 const ready=matches&&preview.phase==='ready'?preview:undefined,pending=!!request&&request.document===document&&request.key===key&&canEdit&&(!matches||preview.phase==='pending'),error=matches&&preview.phase==='error'?preview.error:undefined;
 const start=()=>{if(!canEdit||!valid||!entityId||!vertexIndices.length)return;setNotice('');setRequest({document,key,entityId,indices:[...vertexIndices],distance:distance!});};
 const cancel=()=>{generation.current++;abort.current?.abort();callbacks.current.onPreviewChange?.([]);setRequest(null);setNotice(t('倒角预览已取消，原路径未修改。','Chamfer preview cancelled; the original path is unchanged.'));};
 const apply=()=>{if(!ready?.result)return;const ports=callbacks.current;try{if(ports.onChange(ready.result.document,t('顶点直线倒角','Chamfer vertices'),ready.result)===false){const message=t('当前修改未被接受；输入与预览已保留。','The change was not accepted; your input and preview are retained.');setNotice(message);ports.onStatus?.(message);return;}ports.onPreviewChange?.([]);setRequest(null);const message=`${t('已倒角顶点','Vertices chamfered')}: ${ready.result.chamferedVertexCount} · ${t('已移除不再适用的关联尺寸','Linked dimensions removed')}: ${ready.result.retiredDimensionIds.length}`;setNotice(message);ports.onStatus?.(message);}catch(reason){const message=reason instanceof Error?reason.message:String(reason);setNotice(message);ports.onStatus?.(message);}};
 return <section className="cad-drawing-chamfer-panel" aria-label={t('顶点直线倒角','Vertex chamfer')} style={{padding:12,display:'flex',flexDirection:'column',gap:10,background:'#f4f6f8',color:'#344251',maxHeight:'70vh',overflow:'auto'}}>
 {!embedded&&<strong style={{color:'#344251'}}>{t('顶点直线倒角','Vertex chamfer')}</strong>}
 <p style={{margin:0,color:'#526171'}}>{t('所选顶点','Selected vertices')}: {vertexIndices.length}</p>
 <label style={{color:'#344251'}}><span style={{color:'#344251'}}>{t('倒角退让距离','Chamfer distance')}</span><InputGroup small aria-label={t('倒角退让距离','Chamfer distance')} value={draft.text} disabled={!canEdit} intent={valid?'none':'danger'} rightElement={<span style={{padding:'3px 6px',color:'#526171'}}>{draft.unit}</span>} onChange={event=>{setDraft(previous=>({...previous,text:event.target.value}));setNotice('');}}/></label>
 <p style={{margin:0,color:'#526171',fontSize:12}}>{t('沿每个所选拐角的两条邻边真实长度各退让此距离（圆弧按弧长），并以一条直线连接；这是单段倒角，不是圆角。可输入 m、cm、mm。开放路径端点不能倒角。','Set back this distance along the true length of both adjacent edges, including analytic arcs, at each selected corner and connect them with one straight segment. This is a single-segment chamfer, not a fillet. m, cm and mm are accepted. Open-path endpoints cannot be chamfered.')}</p>
 <p style={{margin:0,color:'#526171',fontSize:12}}>{t('原有边的关联尺寸保留并随边缩短重新计算；新增倒角边不自动创建标注。若原边无法保留，则整批拒绝，不会静默删除尺寸。','Existing edge-linked dimensions are retained and recalculate as edges shorten. New chamfer edges are not automatically dimensioned. If an original edge cannot be retained, the entire operation is rejected without silently deleting dimensions.')}</p>
 <p style={{margin:0,color:'#526171',fontSize:12}}>{t('倒角移除的原角点，其角度标注会一并移除；确认前可查看移除数量，撤销可恢复。','Angular dimensions attached to removed corners are retired. Review the count before applying; Undo restores them.')}</p>
 {!valid&&<Callout intent="danger">{t('请输入大于零的有效倒角距离。','Enter a valid chamfer distance greater than zero.')}</Callout>}
 {!canEdit&&<p style={{color:'#526171'}}>{t('当前只读或正在处理，不能预览或应用倒角。','The drawing is read-only or busy; chamfer preview and apply are unavailable.')}</p>}
 {!vertexIndices.length&&<p style={{color:'#526171'}}>{t('请在顶点编辑模式选择路径拐角。','Select path corners in vertex edit mode.')}</p>}
 {error&&<Callout intent="danger" title={t('无法倒角所选顶点','Unable to chamfer selected vertices')}>{error}</Callout>}
 <div style={{display:'flex',gap:8,flexWrap:'wrap'}}><Button text={t('预览倒角','Preview chamfer')} disabled={!canEdit||!valid||!entityId||!vertexIndices.length||pending} onClick={start}/>{(pending||ready)&&<Button text={t('取消预览','Cancel preview')} onClick={cancel}/>}<Button intent="primary" text={t('应用倒角','Apply chamfer')} disabled={!ready} onClick={apply}/></div>
 {pending&&<div role="status"><Spinner size={18}/>{t('正在生成倒角预览…','Generating chamfer preview…')}</div>}
 {ready?.result&&<div aria-label={t('倒角预览','Chamfer preview')}><p style={{color:'#526171'}}>{t('预览尚未提交；预览路径不可选择，不计入当前量测。','Preview is not committed; the preview path cannot be selected and is excluded from current measurements.')}</p><dl style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))',gap:8}}>{[[t('倒角顶点数','Chamfered vertices'),ready.result.chamferedVertexCount],[t('移除关联尺寸数','Removed linked dimensions'),ready.result.retiredDimensionIds.length]].map(([name,value])=><div key={name}><dt style={{color:'#344251'}}>{name}</dt><dd style={{margin:0,fontWeight:600,color:'#344251'}}>{value}</dd></div>)}</dl></div>}
 {notice&&<p role="status" style={{margin:0,color:'#344251',overflowWrap:'anywhere'}}>{notice}</p>}
 </section>;
}
