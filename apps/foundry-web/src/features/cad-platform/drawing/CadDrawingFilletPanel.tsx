import {Button,Callout,InputGroup,Spinner} from '@blueprintjs/core';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {cadParseLengthMetres} from '../modeling/cadLengthInput';
import type {CadDrawingDocument,CadDrawingEntity} from './cadDrawingDocument';
import {cadDrawingFilletAsync,type CadDrawingFilletResult} from './cadDrawingFillet';

export type CadDrawingFilletPanelProps={document:CadDrawingDocument;entityId:string;vertexIndices:readonly number[];canEdit:boolean;locale?:string;onChange:(document:CadDrawingDocument,label:string,result?:CadDrawingFilletResult)=>boolean|void;onStatus?:(message:string)=>void;onPreviewChange?:(entities:readonly CadDrawingEntity[])=>void;embedded?:boolean};
type Request={document:CadDrawingDocument;key:string;entityId:string;indices:number[];radius:number};
type Result=Awaited<ReturnType<typeof cadDrawingFilletAsync>>;
type Preview={request:Request;phase:'pending'|'ready'|'error';result?:Result;error?:string};
const parse=(text:string,unit:string)=>cadParseLengthMetres(/(?:mm|cm|m)\b/u.test(text)?text:`${text} ${unit}`,Infinity);
const factor=(unit:string)=>unit==='mm'?1000:unit==='cm'?100:1;

export function CadDrawingFilletPanel({document,entityId,vertexIndices,canEdit,locale='zh-CN',onChange,onStatus,onPreviewChange,embedded=false}:CadDrawingFilletPanelProps){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en,unit=document.displayUnit??'m';
 const [draft,setDraft]=useState(()=>({text:String(.1*factor(unit)),unit})),[request,setRequest]=useState<Request|null>(null),[preview,setPreview]=useState<Preview>(),[notice,setNotice]=useState('');
 const radius=parse(draft.text,draft.unit),valid=radius!==null&&radius>0,key=JSON.stringify([entityId,vertexIndices,draft,unit]);
 const current=useRef({document,key,canEdit,request}),callbacks=useRef({onChange,onStatus,onPreviewChange}),generation=useRef(0),abort=useRef<AbortController>();
 // Ownership and callbacks come only from committed renders, including after a Suspense transition.
 useLayoutEffect(()=>{current.current={document,key,canEdit,request};callbacks.current={onChange,onStatus,onPreviewChange};});
 useLayoutEffect(()=>{generation.current++;abort.current?.abort();current.current.request=null;setRequest(null);setPreview(undefined);callbacks.current.onPreviewChange?.([]);return()=>{generation.current++;abort.current?.abort();callbacks.current.onPreviewChange?.([]);};},[document,key,canEdit]);
 useEffect(()=>{if(draft.unit===unit)return;setDraft(previous=>{const value=parse(previous.text,previous.unit);return{unit,text:value===null?previous.text:String(value*factor(unit))};});},[unit,draft.unit]);
 useEffect(()=>{
  if(!request||!canEdit||request.document!==document||request.key!==key||current.current.request!==request)return;
  const controller=new AbortController(),owner=++generation.current;abort.current=controller;setPreview({request,phase:'pending'});callbacks.current.onPreviewChange?.([]);
  const owns=()=>!controller.signal.aborted&&generation.current===owner&&current.current.document===document&&current.current.key===key&&current.current.request===request&&current.current.canEdit;
  cadDrawingFilletAsync(document,request.entityId,request.indices,{radius:request.radius},{signal:controller.signal}).then(result=>{
   if(!owns())return;
   const entity=result.document.entities.find(e=>e.id===request.entityId);
   if(!entity){setPreview({request,phase:'error',error:t('圆角结果中未找到目标路径。','The target path is missing from the fillet result.')});return;}
   setPreview({request,phase:'ready',result});callbacks.current.onPreviewChange?.([entity]);
  },error=>{if(!owns())return;setPreview({request,phase:'error',error:error instanceof Error?error.message:String(error)});callbacks.current.onPreviewChange?.([]);});
  return()=>{controller.abort();if(generation.current===owner)generation.current++;};
 },[request,document,key,canEdit]);
 const matches=!!request&&request.document===document&&request.key===key&&canEdit&&preview?.request===request;
 const ready=matches&&preview.phase==='ready'?preview:undefined,pending=!!request&&request.document===document&&request.key===key&&canEdit&&(!matches||preview.phase==='pending'),error=matches&&preview.phase==='error'?preview.error:undefined;
 const start=()=>{if(!canEdit||!valid||!entityId||!vertexIndices.length)return;setNotice('');setRequest({document,key,entityId,indices:[...vertexIndices],radius:radius!});};
 const cancel=()=>{generation.current++;abort.current?.abort();callbacks.current.onPreviewChange?.([]);setRequest(null);setNotice(t('圆角预览已取消，原路径未修改。','Fillet preview cancelled; the original path is unchanged.'));};
 const apply=()=>{if(!ready?.result)return;const ports=callbacks.current;try{if(ports.onChange(ready.result.document,t('顶点圆角','Fillet vertices'),ready.result)===false){const message=t('当前修改未被接受；输入与预览已保留。','The change was not accepted; your input and preview are retained.');setNotice(message);ports.onStatus?.(message);return;}ports.onPreviewChange?.([]);setRequest(null);const message=`${t('已圆角顶点','Vertices filleted')}: ${ready.result.filletedVertexCount} · ${t('已移除不再适用的关联尺寸','Linked dimensions removed')}: ${ready.result.retiredDimensionIds.length}`;setNotice(message);ports.onStatus?.(message);}catch(reason){const message=reason instanceof Error?reason.message:String(reason);setNotice(message);ports.onStatus?.(message);}};
 return <section className="cad-drawing-fillet-panel" aria-label={t('顶点圆角','Vertex fillet')} style={{padding:12,display:'flex',flexDirection:'column',gap:10,background:'#f4f6f8',color:'#344251',maxHeight:'70vh',overflow:'auto'}}>
 {!embedded&&<strong style={{color:'#344251'}}>{t('顶点圆角','Vertex fillet')}</strong>}
 <p style={{margin:0,color:'#526171'}}>{t('所选顶点','Selected vertices')}: {vertexIndices.length}</p>
 <label style={{color:'#344251'}}><span style={{color:'#344251'}}>{t('圆角半径','Fillet radius')}</span><InputGroup small aria-label={t('圆角半径','Fillet radius')} value={draft.text} disabled={!canEdit} intent={valid?'none':'danger'} rightElement={<span style={{padding:'3px 6px',color:'#526171'}}>{draft.unit}</span>} onChange={event=>{setDraft(previous=>({...previous,text:event.target.value}));setNotice('');}}/></label>
 <p style={{margin:0,color:'#526171',fontSize:12}}>{t('在每个所选拐角插入与两条邻边相切的真实圆弧。半径支持 m、cm、mm。开放路径端点不能圆角。','Insert an analytic circular arc tangent to both adjacent edges at each selected corner. Enter the radius in m, cm or mm. Open-path endpoints cannot be filleted.')}</p>
 <p style={{margin:0,color:'#526171',fontSize:12}}>{t('原有边的关联尺寸保留并随边缩短重新计算；新增圆角边不自动创建标注。若原边无法保留，则整批拒绝，不会静默删除尺寸。','Existing edge-linked dimensions are retained and recalculate as edges shorten. New fillet edges are not automatically dimensioned. If an original edge cannot be retained, the entire operation is rejected without silently deleting dimensions.')}</p>
 <p style={{margin:0,color:'#526171',fontSize:12}}>{t('圆角移除的原角点，其角度标注会一并移除；确认前可查看移除数量，撤销可恢复。','Angular dimensions attached to removed corners are retired. Review the count before applying; Undo restores them.')}</p>
 {!valid&&<Callout intent="danger">{t('请输入大于零的有效圆角半径。','Enter a valid fillet radius greater than zero.')}</Callout>}
 {!canEdit&&<p style={{color:'#526171'}}>{t('当前只读或正在处理，不能预览或应用圆角。','The drawing is read-only or busy; fillet preview and apply are unavailable.')}</p>}
 {!vertexIndices.length&&<p style={{color:'#526171'}}>{t('请在顶点编辑模式选择路径拐角。','Select path corners in vertex edit mode.')}</p>}
 {error&&<Callout intent="danger" title={t('无法圆角所选顶点','Unable to fillet selected vertices')}>{error}</Callout>}
 <div style={{display:'flex',gap:8,flexWrap:'wrap'}}><Button text={t('预览圆角','Preview fillet')} disabled={!canEdit||!valid||!entityId||!vertexIndices.length||pending} onClick={start}/>{(pending||ready)&&<Button text={t('取消预览','Cancel preview')} onClick={cancel}/>}<Button intent="primary" text={t('应用圆角','Apply fillet')} disabled={!ready} onClick={apply}/></div>
 {pending&&<div role="status"><Spinner size={18}/>{t('正在生成圆角预览…','Generating fillet preview…')}</div>}
 {ready?.result&&<div aria-label={t('圆角预览','Fillet preview')}><p style={{color:'#526171'}}>{t('预览尚未提交；预览路径不可选择，不计入当前量测。','Preview is not committed; the preview path cannot be selected and is excluded from current measurements.')}</p><dl style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))',gap:8}}>{[[t('圆角顶点数','Filleted vertices'),ready.result.filletedVertexCount],[t('移除关联尺寸数','Removed linked dimensions'),ready.result.retiredDimensionIds.length]].map(([name,value])=><div key={name}><dt style={{color:'#344251'}}>{name}</dt><dd style={{margin:0,fontWeight:600,color:'#344251'}}>{value}</dd></div>)}</dl></div>}
 {notice&&<p role="status" style={{margin:0,color:'#344251',overflowWrap:'anywhere'}}>{notice}</p>}
 </section>;
}
