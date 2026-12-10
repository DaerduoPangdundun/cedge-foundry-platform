import "../../../styles/vendor/blueprint-deferred-forms.scss";
import {cadDrawingFormatNumber} from './cadDrawingNumberFormat';
import {Button,Callout,Checkbox,InputGroup,Spinner} from '@blueprintjs/core';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {cadParseLengthMetres} from '../modeling/cadLengthInput';
import type {CadDrawingDocument,CadDrawingEntity,CadDrawingPoint as Point} from './cadDrawingDocument';
import {cadDrawingRadialArrayAsync} from './cadDrawingRadialArray';

export type CadDrawingRadialArrayPanelProps={document:CadDrawingDocument;selectedIds:string[];canEdit:boolean;locale?:string;cursor?:Point;onChange:(document:CadDrawingDocument,label:string)=>boolean|void;onSelectionChange?:(ids:string[])=>void;onStatus?:(message:string)=>void;onPreviewChange?:(entities:readonly CadDrawingEntity[])=>void;embedded?:boolean};
type Request={document:CadDrawingDocument;key:string;ids:string[];count:number;center:Point;sweepAngle:number;rotateCopies:boolean};
type ArrayResult=Awaited<ReturnType<typeof cadDrawingRadialArrayAsync>>;
type Preview={request:Request;phase:'pending'|'ready'|'error';result?:ArrayResult;error?:string;dimensions?:number};
let nextId=0;
const factor=(unit:string)=>unit==='mm'?1000:unit==='cm'?100:1;
const parse=(text:string,unit:string)=>cadParseLengthMetres(/(?:mm|cm|m)\b/u.test(text)?text:`${text} ${unit}`,Infinity);
const validCursor=(point:Point|undefined):point is Point=>Array.isArray(point)&&point.length===2&&point.every(value=>Number.isFinite(value)&&Math.abs(value)<=100000);
const angle=(text:string)=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(text.trim())?Number(text):NaN;

export function CadDrawingRadialArrayPanel({document,selectedIds,canEdit,locale='zh-CN',cursor,onChange,onSelectionChange,onStatus,onPreviewChange,embedded=false}:CadDrawingRadialArrayPanelProps){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en,unit=document.displayUnit??'m';
 const [draft,setDraft]=useState(()=>{const centre=validCursor(cursor)?cursor:[0,0];return{count:'2',x:String(centre[0]!*factor(unit)),y:String(centre[1]!*factor(unit)),sweep:'360',rotate:true,unit};});
 const [request,setRequest]=useState<Request|null>(null),[preview,setPreview]=useState<Preview>(),[notice,setNotice]=useState('');
 const count=/^\d+$/u.test(draft.count.trim())?Number(draft.count):NaN,x=parse(draft.x,draft.unit),y=parse(draft.y,draft.unit),degrees=angle(draft.sweep);
 const validCount=Number.isInteger(count)&&count>=2&&count<=10000,validCentre=x!==null&&y!==null,validSweep=Number.isFinite(degrees)&&degrees!==0&&Math.abs(degrees)<=360;
 const selectionKey=JSON.stringify(selectedIds),key=JSON.stringify([selectionKey,draft,unit]);
 const current=useRef({document,key,canEdit,request}),callbacks=useRef({onChange,onSelectionChange,onStatus,onPreviewChange}),generation=useRef(0),abort=useRef<AbortController>();
 // Publish only committed ownership. A suspended replacement cannot steal a
 // live request or its file/history callbacks from the visible panel.
 useLayoutEffect(()=>{current.current={document,key,canEdit,request};callbacks.current={onChange,onSelectionChange,onStatus,onPreviewChange};});
 useLayoutEffect(()=>{generation.current++;abort.current?.abort();current.current.request=null;setRequest(null);setPreview(undefined);callbacks.current.onPreviewChange?.([]);return()=>{generation.current++;abort.current?.abort();callbacks.current.onPreviewChange?.([]);};},[document,key,canEdit]);
 useEffect(()=>{if(draft.unit===unit)return;setDraft(previous=>{const convert=(text:string)=>{const value=parse(text,previous.unit);return value===null?text:String(value*factor(unit));};return{...previous,unit,x:convert(previous.x),y:convert(previous.y)};});},[unit,draft.unit]);
 useEffect(()=>{
  if(!request||!canEdit||request.document!==document||request.key!==key||current.current.request!==request)return;
  const controller=new AbortController(),owner=++generation.current;abort.current=controller;setPreview({request,phase:'pending'});
  const owns=()=>!controller.signal.aborted&&generation.current===owner&&current.current.document===document&&current.current.key===key&&current.current.canEdit&&current.current.request===request;
  cadDrawingRadialArrayAsync(document,request.ids,{count:request.count,center:request.center,sweepAngle:request.sweepAngle,rotateCopies:request.rotateCopies,allocateId(kind,sourceId,instanceIndex){return `radial-${kind}-${globalThis.crypto?.randomUUID?.()??`${Date.now().toString(36)}-${++nextId}`}-${instanceIndex}`;}},{signal:controller.signal}).then(result=>{
   if(!owns())return;const ids=new Set(result.selectedIds),entities=result.document.entities.filter(entity=>ids.has(entity.id));setPreview({request,phase:'ready',result,dimensions:result.document.dimensions.length-document.dimensions.length});callbacks.current.onPreviewChange?.(entities);
  },reason=>{if(!owns())return;setPreview({request,phase:'error',error:reason instanceof Error?reason.message:String(reason)});callbacks.current.onPreviewChange?.([]);});
  return()=>{controller.abort();if(generation.current===owner)generation.current++;};
 },[request,document,key,canEdit]);
 const matches=!!request&&request.document===document&&request.key===key&&canEdit&&preview?.request===request;
 const ready=matches&&preview.phase==='ready'?preview:undefined,pending=!!request&&request.document===document&&request.key===key&&canEdit&&(!matches||preview.phase==='pending'),error=matches&&preview.phase==='error'?preview.error:undefined;
 const cancel=()=>{generation.current++;abort.current?.abort();current.current.request=null;callbacks.current.onPreviewChange?.([]);setRequest(null);setNotice(t('预览已取消，未创建任何副本。','Preview cancelled; no copies were created.'));};
 const start=()=>{const owner=current.current;if(!owner.canEdit||owner.document!==document||owner.key!==key||!validCount||!validCentre||!validSweep||!selectedIds.length)return;setNotice('');setRequest({document,key,ids:[...selectedIds],count,center:[x!,y!],sweepAngle:degrees*Math.PI/180,rotateCopies:draft.rotate});};
 const apply=()=>{
  if(!ready?.result)return;const owner=current.current;if(!owner.canEdit||owner.document!==ready.request.document||owner.key!==ready.request.key||owner.request!==ready.request)return;const ports=callbacks.current;
  try{if(ports.onChange(ready.result.document,t('创建圆周阵列','Create circular array'))===false){const message=t('当前修改未被接受；输入和预览已保留。','The change was not accepted; your input and preview are retained.');setNotice(message);ports.onStatus?.(message);return;}
   // Immediately consume the accepted request; a second click before React's
   // next commit must not submit the same array twice.
   current.current.request=null;generation.current++;abort.current?.abort();ports.onSelectionChange?.([...ready.result.selectedIds]);ports.onPreviewChange?.([]);setRequest(null);const message=t('圆周阵列已创建。','Circular array created.');setNotice(message);ports.onStatus?.(message);
  }catch(reason){const message=reason instanceof Error?reason.message:String(reason);setNotice(message);ports.onStatus?.(message);}
 };
 const edit=(field:'count'|'x'|'y'|'sweep',value:string)=>{setDraft(previous=>({...previous,[field]:value}));setNotice('');};
 const useCursor=()=>{if(!canEdit||!validCursor(cursor))return;setDraft(previous=>({...previous,x:String(cursor[0]*factor(previous.unit)),y:String(cursor[1]*factor(previous.unit))}));setNotice('');};
 const step=validCount&&validSweep?degrees/(Math.abs(degrees)===360?count:count-1):null;
 const formatAngle=(value:number)=>cadDrawingFormatNumber(value,locale)+'°';
 return <section className="cad-drawing-array-panel cad-drawing-radial-array-panel" aria-label={t('圆周阵列','Circular array')} style={{padding:12,display:'flex',flexDirection:'column',gap:10,background:'#f4f6f8',color:'#344251',maxHeight:'70vh',overflow:'auto'}}>
 {!embedded&&<strong style={{color:'#344251'}}>{t('圆周阵列','Circular array')}</strong>}
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))',gap:10}}>
 <label style={{color:'#344251'}}><span style={{color:'#344251'}}>{t('阵列总数','Array count')}</span><InputGroup small aria-label={t('阵列总数','Array count')} inputMode="numeric" value={draft.count} disabled={!canEdit} intent={validCount?'none':'danger'} onChange={event=>edit('count',event.target.value)}/></label>
 {(['x','y'] as const).map(axis=><label key={axis} style={{color:'#344251'}}><span style={{color:'#344251'}}>{t('阵列中心','Array centre')} {axis.toUpperCase()}</span><InputGroup small aria-label={t('阵列中心','Array centre')+' '+axis.toUpperCase()} value={draft[axis]} disabled={!canEdit} intent={parse(draft[axis],draft.unit)!==null?'none':'danger'} rightElement={<span style={{padding:'3px 6px',color:'#526171'}}>{draft.unit}</span>} onChange={event=>edit(axis,event.target.value)}/></label>)}
 <label style={{color:'#344251'}}><span style={{color:'#344251'}}>{t('扫角','Sweep angle')} (°)</span><InputGroup small aria-label={t('扫角','Sweep angle')} value={draft.sweep} disabled={!canEdit} intent={validSweep?'none':'danger'} rightElement={<span style={{padding:'3px 6px',color:'#526171'}}>°</span>} onChange={event=>edit('sweep',event.target.value)}/></label>
 </div>
 <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}><Checkbox label={t('旋转副本','Rotate copies')} aria-label={t('旋转副本','Rotate copies')} checked={draft.rotate} disabled={!canEdit} onChange={event=>{const rotate=event.currentTarget.checked;setDraft(previous=>({...previous,rotate}));setNotice('');}} style={{margin:0,color:'#344251'}}/><Button small text={t('使用游标','Use cursor')} disabled={!canEdit||!validCursor(cursor)} onClick={useCursor}/></div>
 <p style={{margin:0,color:'#526171',fontSize:12}}>{t('总数包含原件（2–10000）。中心为当前图纸局部坐标，可输入 m、cm、mm。正角逆时针，负角顺时针；完整一圈不重复首尾位置，部分扫角包含两端。','The total includes the original (2–10000). The centre uses local drawing coordinates; m, cm and mm are accepted. Positive angles are counterclockwise; negative angles are clockwise. A full circle excludes the repeated endpoint; a partial sweep includes both ends.')}</p>
 <p style={{margin:0,color:'#526171',fontSize:12}}>{draft.rotate?t('副本绕阵列中心旋转，关联尺寸和来源随副本保留。','Copies rotate around the array centre, retaining their linked dimensions and source records.'):t('整组所选图元的真实包围盒中心绕行，各副本整组保持原朝向与相对位置。','The selected group orbits by its analytic bounds centre. Each copied group retains its original orientation and relative positions.')}</p>
 {step!==null&&<output aria-label={t('角度步长','Angle step')}>{t('角度步长','Angle step')}: {formatAngle(step)}</output>}
 {!validCount&&<Callout intent="danger">{t('总数必须是2至10000的整数。','Total count must be an integer from 2 to 10000.')}</Callout>}
 {!validCentre&&<Callout intent="danger">{t('请输入有限的局部阵列中心坐标。','Enter finite local array centre coordinates.')}</Callout>}
 {!validSweep&&<Callout intent="danger">{t('扫角必须非零且绝对值不超过360°。','Sweep angle must be nonzero and within ±360°.')}</Callout>}
 {!canEdit&&<p>{t('当前只读或正在处理，不能预览或应用阵列。','The drawing is read-only or busy; array preview and apply are unavailable.')}</p>}
 {!selectedIds.length&&<p>{t('请选择要阵列的图元。','Select entities to array.')}</p>}
 {error&&<Callout intent="danger" title={t('无法创建阵列','Unable to create array')}>{error}</Callout>}
 <div style={{display:'flex',gap:8,flexWrap:'wrap'}}><Button text={t('预览阵列','Preview array')} disabled={!canEdit||!validCount||!validCentre||!validSweep||!selectedIds.length||pending} onClick={start}/>{(pending||ready)&&<Button text={t('取消预览','Cancel preview')} onClick={cancel}/>}<Button intent="primary" text={t('应用阵列','Apply array')} disabled={!ready} onClick={apply}/></div>
 {pending&&<div role="status"><Spinner size={18}/>{t('正在生成阵列预览…','Generating array preview…')}</div>}
 {ready?.result&&<div aria-label={t('阵列预览','Array preview')}><p style={{color:'#526171'}}>{t('预览尚未提交；预览图元不可选择，不计入当前量测。','Preview is not committed; preview entities cannot be selected and are excluded from current measurements.')}</p><dl style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))',gap:8}}>{[[t('新增实例','New instances'),count-1],[t('新增图元','New entities'),ready.result.selectedIds.length],[t('新增关联尺寸','New linked dimensions'),ready.dimensions]].map(([name,value])=><div key={name}><dt style={{color:'#344251'}}>{name}</dt><dd style={{margin:0,fontWeight:600,color:'#344251'}}>{value}</dd></div>)}</dl></div>}
 {notice&&<p role="status" style={{margin:0,overflowWrap:'anywhere'}}>{notice}</p>}
 </section>;
}
