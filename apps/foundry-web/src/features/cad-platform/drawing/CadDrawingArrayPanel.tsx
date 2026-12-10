import {Button,Callout,InputGroup,Spinner} from '@blueprintjs/core';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {cadParseLengthMetres} from '../modeling/cadLengthInput';
import type {CadDrawingDocument,CadDrawingEntity} from './cadDrawingDocument';
import {cadDrawingArrayAsync} from './cadDrawingArray';

export type CadDrawingArrayPanelProps={document:CadDrawingDocument;selectedIds:string[];canEdit:boolean;locale?:string;onChange:(document:CadDrawingDocument,label:string)=>boolean|void;onSelectionChange?:(ids:string[])=>void;onStatus?:(message:string)=>void;onPreviewChange?:(entities:readonly CadDrawingEntity[])=>void;embedded?:boolean};
type Request={document:CadDrawingDocument;key:string;ids:string[];count:number;step:[number,number]};
type ArrayResult=Awaited<ReturnType<typeof cadDrawingArrayAsync>>;
type Preview={request:Request;phase:'pending'|'ready'|'error';result?:ArrayResult;error?:string;dimensions?:number};
let nextId=0;
const parse=(value:string,unit:string)=>cadParseLengthMetres(/(?:mm|cm|m)\b/u.test(value)?value:`${value} ${unit}`,Infinity);
const factor=(unit:string)=>unit==='mm'?1000:unit==='cm'?100:1;

export function CadDrawingArrayPanel({document,selectedIds,canEdit,locale='zh-CN',onChange,onSelectionChange,onStatus,onPreviewChange,embedded=false}:CadDrawingArrayPanelProps){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en,unit=document.displayUnit??'m';
 const [draft,setDraft]=useState(()=>({count:'2',x:'1',y:'0',unit})),[request,setRequest]=useState<Request|null>(null),[preview,setPreview]=useState<Preview>(),[notice,setNotice]=useState('');
 const count=/^\d+$/u.test(draft.count.trim())?Number(draft.count):NaN,x=parse(draft.x,draft.unit),y=parse(draft.y,draft.unit);
 const validCount=Number.isInteger(count)&&count>=2&&count<=10000,validStep=x!==null&&y!==null&&(x!==0||y!==0),selectionKey=JSON.stringify(selectedIds),key=JSON.stringify([selectionKey,draft,unit]);
 const current=useRef({document,key,canEdit,request}),callbacks=useRef({onChange,onSelectionChange,onStatus,onPreviewChange}),generation=useRef(0),abort=useRef<AbortController>();
 // Commit ownership before passive async effects. Speculative Suspense renders publish nothing.
 useLayoutEffect(()=>{current.current={document,key,canEdit,request};callbacks.current={onChange,onSelectionChange,onStatus,onPreviewChange};});
 useLayoutEffect(()=>{generation.current++;abort.current?.abort();current.current.request=null;setRequest(null);setPreview(undefined);callbacks.current.onPreviewChange?.([]);return()=>{generation.current++;abort.current?.abort();callbacks.current.onPreviewChange?.([]);};},[document,key,canEdit]);
 useEffect(()=>{if(draft.unit===unit)return;setDraft(previous=>{
  const convert=(text:string)=>{const value=parse(text,previous.unit);return value===null?text:String(value*factor(unit));};
  return{...previous,unit,x:convert(previous.x),y:convert(previous.y)};
 });},[unit,draft.unit]);
 useEffect(()=>{
  if(!request||!canEdit||request.document!==document||request.key!==key||current.current.request!==request)return;
  const controller=new AbortController(),owner=++generation.current;abort.current=controller;setPreview({request,phase:'pending'});
  const owns=()=>!controller.signal.aborted&&generation.current===owner&&current.current.document===document&&current.current.key===key&&current.current.canEdit;
  cadDrawingArrayAsync(document,request.ids,{count:request.count,step:request.step,allocateId(kind,sourceId,instanceIndex){return `array-${kind}-${globalThis.crypto?.randomUUID?.()??`${Date.now().toString(36)}-${++nextId}`}-${instanceIndex}`;}},{signal:controller.signal}).then(result=>{
   if(!owns())return;
   const ids=new Set(result.selectedIds),entities=result.document.entities.filter(e=>ids.has(e.id));
   setPreview({request,phase:'ready',result,dimensions:result.document.dimensions.length-document.dimensions.length});callbacks.current.onPreviewChange?.(entities);
  },error=>{if(!owns())return;setPreview({request,phase:'error',error:error instanceof Error?error.message:String(error)});callbacks.current.onPreviewChange?.([]);});
  return()=>{controller.abort();if(generation.current===owner)generation.current++;};
 },[request,document,key,canEdit]);
 const matches=!!request&&request.document===document&&request.key===key&&canEdit&&preview?.request===request;
 const ready=matches&&preview.phase==='ready'?preview:undefined,pending=!!request&&request.document===document&&request.key===key&&canEdit&&(!matches||preview.phase==='pending');
 const error=matches&&preview.phase==='error'?preview.error:undefined;
 const cancel=()=>{generation.current++;abort.current?.abort();callbacks.current.onPreviewChange?.([]);setRequest(null);setNotice(t('预览已取消，未创建任何副本。','Preview cancelled; no copies were created.'));};
 const start=()=>{if(!canEdit||!validCount||!validStep||!selectedIds.length)return;setNotice('');setRequest({document,key,ids:[...selectedIds],count,step:[x!,y!]});};
 const apply=()=>{if(!ready?.result)return;const ports=callbacks.current;try{if(ports.onChange(ready.result.document,t('创建线性阵列','Create linear array'))===false){const message=t('当前修改未被接受；输入和预览已保留。','The change was not accepted; your input and preview are retained.');setNotice(message);ports.onStatus?.(message);return;}ports.onSelectionChange?.([...ready.result.selectedIds]);callbacks.current.onPreviewChange?.([]);setRequest(null);const message=t('线性阵列已创建。','Linear array created.');setNotice(message);ports.onStatus?.(message);}catch(reason){const message=reason instanceof Error?reason.message:String(reason);setNotice(message);ports.onStatus?.(message);}};
 const edit=(field:'count'|'x'|'y',value:string)=>{setDraft(previous=>({...previous,[field]:value}));setNotice('');};
 return <section className="cad-drawing-array-panel" aria-label={t('线性阵列','Linear array')} style={{padding:12,display:'flex',flexDirection:'column',gap:10,background:'#f4f6f8',color:'#344251',maxHeight:'70vh',overflow:'auto'}}>
 {!embedded&&<strong style={{color:'#344251'}}>{t('线性阵列','Linear array')}</strong>}
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))',gap:10}}>
 <label style={{color:'#344251'}}><span style={{color:'#344251'}}>{t('阵列总数量','Array count')}</span><InputGroup small aria-label={t('阵列总数量','Array count')} inputMode="numeric" value={draft.count} disabled={!canEdit} intent={validCount?'none':'danger'} onChange={e=>edit('count',e.target.value)}/></label>
 {(['x','y'] as const).map(axis=><label key={axis} style={{color:'#344251'}}><span style={{color:'#344251'}}>{t('阵列步长','Array step')} {axis.toUpperCase()}</span><InputGroup small aria-label={t('阵列步长','Array step')+' '+axis.toUpperCase()} value={draft[axis]} disabled={!canEdit} intent={parse(draft[axis],draft.unit)===null?'danger':'none'} rightElement={<span style={{padding:'3px 6px',color:'#526171'}}>{draft.unit}</span>} onChange={e=>edit(axis,e.target.value)}/></label>)}
 </div>
 <p style={{margin:0,color:'#526171',fontSize:12}}>{t('总数量包含原件（2–10000）。每个后续实例按 X/Y 步长平移；可输入 m、cm、mm。原件与关联尺寸保留，副本包含相应关联尺寸和来源记录。','The total includes the original (2–10000). Each subsequent instance is translated by the X/Y step; m, cm and mm are accepted. Originals and linked dimensions remain; copies include corresponding linked dimensions and source records.')}</p>
 {!validCount&&<Callout intent="danger">{t('总数量必须是2到10000的整数。','Total count must be an integer from 2 to 10000.')}</Callout>}
 {!validStep&&<Callout intent="danger">{t('请输入有效步长，X和Y不能同时为零。','Enter valid steps; X and Y cannot both be zero.')}</Callout>}
 {!canEdit&&<p>{t('当前只读或正在处理，不能预览或应用阵列。','The drawing is read-only or busy; array preview and apply are unavailable.')}</p>}
 {!selectedIds.length&&<p>{t('请选择要阵列的图元。','Select entities to array.')}</p>}
 {error&&<Callout intent="danger" title={t('无法创建阵列','Unable to create array')}>{error}</Callout>}
 <div style={{display:'flex',gap:8,flexWrap:'wrap'}}><Button text={t('预览阵列','Preview array')} disabled={!canEdit||!validCount||!validStep||!selectedIds.length||pending} onClick={start}/>{(pending||ready)&&<Button text={t('取消预览','Cancel preview')} onClick={cancel}/>}<Button intent="primary" text={t('应用阵列','Apply array')} disabled={!ready} onClick={apply}/></div>
 {pending&&<div role="status"><Spinner size={18}/>{t('正在生成阵列预览…','Generating array preview…')}</div>}
 {ready?.result&&<div aria-label={t('阵列预览','Array preview')}><p style={{color:'#526171'}}>{t('预览尚未提交；预览图元不可选择，不计入当前量测。','Preview is not committed; preview entities cannot be selected and are excluded from current measurements.')}</p><dl style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))',gap:8}}>{[[t('新增实例','New instances'),count-1],[t('新增图元','New entities'),ready.result.selectedIds.length],[t('新增关联尺寸','New linked dimensions'),ready.dimensions]].map(([name,value])=><div key={name}><dt style={{color:'#344251'}}>{name}</dt><dd style={{margin:0,fontWeight:600,color:'#344251'}}>{value}</dd></div>)}</dl></div>}
 {notice&&<p role="status" style={{margin:0,overflowWrap:'anywhere'}}>{notice}</p>}
 </section>;
}
