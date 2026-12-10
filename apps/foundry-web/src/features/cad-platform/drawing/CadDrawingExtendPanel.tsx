import {cadDrawingFormatNumber} from './cadDrawingNumberFormat';
import {Button,Callout,HTMLSelect,Spinner} from '@blueprintjs/core';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {CadDrawingDocument,CadDrawingEntity} from './cadDrawingDocument';
import {cadDrawingExtendAsync,type CadDrawingExtendResult} from './cadDrawingExtend';

export type CadDrawingExtendPanelProps={document:CadDrawingDocument;entityId:string;endpoint?:'start'|'end';canEdit:boolean;locale?:string;onChange:(document:CadDrawingDocument,label:string,result?:CadDrawingExtendResult)=>boolean|void;onStatus?:(message:string)=>void;onPreviewChange?:(entities:readonly CadDrawingEntity[])=>void;embedded?:boolean};
type Request={document:CadDrawingDocument;key:string;entityId:string;endpoint:'start'|'end'};
type Preview={request:Request;phase:'pending'|'ready'|'error';result?:CadDrawingExtendResult;error?:string};

export function CadDrawingExtendPanel({document,entityId,endpoint:endpointProp,canEdit,locale='zh-CN',onChange,onStatus,onPreviewChange,embedded=false}:CadDrawingExtendPanelProps){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en;
 const [endpoint,setEndpoint]=useState<'start'|'end'>(endpointProp??'end'),[request,setRequest]=useState<Request|null>(null),[preview,setPreview]=useState<Preview>(),[notice,setNotice]=useState('');
 useEffect(()=>{setEndpoint(endpointProp??'end');},[entityId,endpointProp]);
 const target=document.entities.find(entity=>entity.id===entityId),layer=target?document.layers.find(layer=>layer.id===target.layerId):undefined;
 const eligible=!!target&&(target.kind==='line'||target.kind==='arc'||(target.kind==='polyline'||target.kind==='path')&&!target.closed),editable=canEdit&&eligible&&!!layer?.visible&&!layer.locked;
 const key=JSON.stringify([entityId,endpoint,endpointProp]),current=useRef({document,key,editable,request}),callbacks=useRef({onChange,onStatus,onPreviewChange}),generation=useRef(0),abort=useRef<AbortController>();
 // Publish only committed ownership; speculative or suspended replacement renders cannot steal work.
 useLayoutEffect(()=>{current.current={document,key,editable,request};callbacks.current={onChange,onStatus,onPreviewChange};});
 useLayoutEffect(()=>{generation.current++;abort.current?.abort();current.current.request=null;setRequest(null);setPreview(undefined);callbacks.current.onPreviewChange?.([]);return()=>{generation.current++;abort.current?.abort();callbacks.current.onPreviewChange?.([]);};},[document,key,editable]);
 useEffect(()=>{
  if(!request||!editable||request.document!==document||request.key!==key||current.current.request!==request)return;
  const controller=new AbortController(),owner=++generation.current;abort.current=controller;setPreview({request,phase:'pending'});callbacks.current.onPreviewChange?.([]);
  const owns=()=>!controller.signal.aborted&&generation.current===owner&&current.current.document===document&&current.current.key===key&&current.current.request===request&&current.current.editable;
  cadDrawingExtendAsync(document,{entityId:request.entityId,endpoint:request.endpoint},{signal:controller.signal}).then(result=>{
   if(!owns())return;
   const replacement=result.document.entities.find(entity=>entity.id===request.entityId);
   if(!replacement){setPreview({request,phase:'error',error:t('延伸结果中未找到目标图元。','The target entity is missing from the extension result.')});return;}
   setPreview({request,phase:'ready',result});callbacks.current.onPreviewChange?.([replacement]);
  },reason=>{if(!owns())return;const message=reason instanceof Error?reason.message:String(reason);setPreview({request,phase:'error',error:message});callbacks.current.onPreviewChange?.([]);callbacks.current.onStatus?.(message);});
  return()=>{controller.abort();if(generation.current===owner)generation.current++;};
 },[request,document,key,editable]);
 const matches=!!request&&request.document===document&&request.key===key&&editable&&preview?.request===request;
 const ready=matches&&preview.phase==='ready'?preview:undefined,pending=!!request&&request.document===document&&request.key===key&&editable&&(!matches||preview.phase==='pending'),error=matches&&preview.phase==='error'?preview.error:undefined;
 const start=()=>{if(!editable)return;setNotice('');setRequest({document,key,entityId,endpoint});};
 const cancel=()=>{generation.current++;abort.current?.abort();callbacks.current.onPreviewChange?.([]);setRequest(null);setNotice(t('延伸预览已取消，原图元未修改。','Extension preview cancelled; the original entity is unchanged.'));};
 const apply=()=>{if(!ready?.result)return;const ports=callbacks.current;try{if(ports.onChange(ready.result.document,t('延伸到边界','Extend to boundary'),ready.result)===false){const message=t('当前修改未被接受；端点选择与预览已保留。','The change was not accepted; your endpoint choice and preview are retained.');setNotice(message);ports.onStatus?.(message);return;}ports.onPreviewChange?.([]);setRequest(null);const message=t('已延伸到边界。','Extended to boundary.');setNotice(message);ports.onStatus?.(message);}catch(reason){const message=reason instanceof Error?reason.message:String(reason);setNotice(message);ports.onStatus?.(message);}};
 const unit=document.displayUnit??'m',factor=unit==='mm'?1000:unit==='cm'?100:1;
 const number=(value:number)=>cadDrawingFormatNumber(value,locale);
 const point=(value:readonly number[])=>`(${value.map(axis=>number(axis*factor)).join(', ')}) ${unit}`;
 const name=(entity:CadDrawingEntity)=>entity.name??(entity.sourceRef?.handle??entity.sourceRefs?.[0]?.handle?`${t('原图图元','Source entity')} ${entity.sourceRef?.handle??entity.sourceRefs?.[0]?.handle}`:`${entity.kind==='line'?t('直线','Line'):entity.kind==='arc'?t('圆弧','Arc'):entity.kind==='circle'?t('圆','Circle'):t('路径','Path')} ${document.entities.indexOf(entity)+1}`);
 const boundary=ready?.result?document.entities.find(entity=>entity.id===ready.result!.boundaryId):undefined,boundaryLayer=boundary?document.layers.find(layer=>layer.id===boundary.layerId):undefined;
 return <section className="cad-drawing-extend-panel" aria-label={t('延伸到边界','Extend to boundary')} style={{padding:12,display:'flex',flexDirection:'column',gap:10,background:'#f4f6f8',color:'#344251',maxHeight:'70vh',overflow:'auto'}}>
 {!embedded&&<strong style={{color:'#344251'}}>{t('延伸到边界','Extend to boundary')}</strong>}
 {target&&<p style={{margin:0,color:'#526171',overflowWrap:'anywhere'}}>{t('目标','Target')}: {name(target)}</p>}
 <label style={{display:'grid',gridTemplateColumns:'minmax(90px,auto) minmax(0,1fr)',alignItems:'center',gap:8,color:'#344251'}}><span style={{color:'#344251',whiteSpace:'normal'}}>{t('延伸端点','Extend endpoint')}</span><HTMLSelect aria-label={t('延伸端点','Extend endpoint')} value={endpoint} disabled={!editable} options={[{value:'start',label:t('起点','Start')},{value:'end',label:t('终点','End')}]} onChange={event=>{setEndpoint(event.target.value as 'start'|'end');setNotice('');}}/></label>
 <p style={{margin:0,color:'#526171',fontSize:12}}>{t('以其他可见二维图元为边界，延伸到最近的前向交点。隐藏图元不参与；锁定图元仍可作为边界。','Use other visible 2D entities as boundaries and extend to the nearest forward intersection. Hidden entities are excluded; locked entities can still be boundaries.')}</p>
 <p style={{margin:0,color:'#526171',fontSize:12}}>{t('保留原有关联尺寸，尺寸随延伸后的几何更新。预览不修改原图元、不计入量测；只有应用才提交，失败时不会部分修改。坐标相对图纸原点，按显示单位表示。','Existing linked dimensions remain and follow the extended geometry. Preview does not change the original entity or measured quantities; only Apply commits, and a failed operation makes no partial changes. Coordinates are local to the drawing origin and use the display units.')}</p>
 {!eligible&&<Callout intent="danger">{t('请选择直线、开放连续线、开放混合路径或圆弧作为延伸目标。','Choose a line, open polyline, open mixed path or arc as the extension target.')}</Callout>}
 {eligible&&!editable&&<p style={{margin:0,color:'#526171'}}>{t('当前只读、正在处理，或目标图层隐藏/锁定，不能预览或应用延伸。','The drawing is read-only or busy, or the target layer is hidden or locked; extension preview and apply are unavailable.')}</p>}
 {error&&<Callout intent="danger" title={t('无法延伸到边界','Unable to extend to boundary')}>{error}</Callout>}
 <div style={{display:'flex',gap:8,flexWrap:'wrap'}}><Button text={t('预览延伸','Preview extension')} disabled={!editable||pending} onClick={start}/>{(pending||ready)&&<Button text={t('取消预览','Cancel preview')} onClick={cancel}/>}<Button intent="primary" text={t('应用延伸','Apply extension')} disabled={!ready} onClick={apply}/></div>
 {pending&&<div role="status"><Spinner size={18}/>{t('正在寻找前向边界…','Finding a forward boundary…')}</div>}
 {ready?.result&&<dl aria-label={t('延伸预览','Extension preview')} style={{display:'grid',gridTemplateColumns:'minmax(100px,auto) minmax(0,1fr)',gap:'6px 10px',margin:0}}>{[[t('新增长度','Added length'),`${number(ready.result.addedLength*factor)} ${unit}`],[t('原端点','From'),point(ready.result.from)],[t('新端点','To'),point(ready.result.to)],[t('命中边界','Boundary'),boundary?name(boundary):t('未知边界','Unknown boundary')],[t('边界图层','Boundary layer'),boundaryLayer?.name??t('未知图层','Unknown layer')]].map(([label,value])=><div key={label} style={{display:'contents'}}><dt style={{color:'#344251',whiteSpace:'normal'}}>{label}</dt><dd style={{margin:0,fontWeight:600,color:'#344251',overflowWrap:'anywhere'}}>{value}</dd></div>)}</dl>}
 {notice&&<p role="status" style={{margin:0,color:'#344251',overflowWrap:'anywhere'}}>{notice}</p>}
 </section>;
}
