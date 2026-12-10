import {cadDrawingFormatNumber} from './cadDrawingNumberFormat';
import {Button,InputGroup} from '@blueprintjs/core';
import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {CadDrawingDocument,CadDrawingEntity} from './cadDrawingDocument';
import {cadDrawingInsertVertex,cadDrawingRemoveVertex,cadDrawingSetClosed,type CadDrawingTopologyResult} from './cadDrawingTopology';
import {cadDrawingResolveSelectedEdge} from './cadDrawingEdgeSelection';
export type CadDrawingTopologyOwner={document:CadDrawingDocument;selectedIds:readonly string[];vertexMode:boolean;vertexSelection?:{entityId:string;indices:readonly number[]};edgeSelection?:{entityId:string;edgeIndex:number;revision:number}};
export type CadDrawingTopologyPanelProps={document:CadDrawingDocument;selectedIds:readonly string[];canEdit:boolean;locale?:string;vertexMode?:boolean;vertexSelection?:CadDrawingTopologyOwner['vertexSelection'];edgeSelection?:CadDrawingTopologyOwner['edgeSelection'];onChange:(document:CadDrawingDocument,label:string,result:CadDrawingTopologyResult,owner:CadDrawingTopologyOwner)=>boolean|void;onStatus?:(message:string)=>void};
type Operation='insert'|'remove'|'close';
type Draft={key:string;vertex:string;edge:string;manualVertex:boolean;manualEdge:boolean};
const signature=(entity:CadDrawingEntity|undefined)=>entity?.kind==='line'?JSON.stringify([entity.id,entity.kind,entity.layerId,entity.start,entity.end]):entity?.kind==='polyline'?JSON.stringify([entity.id,entity.kind,entity.layerId,entity.points,entity.closed]):entity?.kind==='path'?JSON.stringify([entity.id,entity.kind,entity.layerId,entity.points,entity.bulges,entity.closed,entity.constantWidth]):'';
const sourceKey=(doc:CadDrawingDocument)=>JSON.stringify([doc.originMetres,doc.sourceCopy?.source.projectId,doc.sourceCopy?.source.fileId,doc.sourceCopy?.source.sourceSha256,doc.sourceCopy?.source.unitPolicySha256]);
function preview(operation:()=>CadDrawingTopologyResult){try{return{result:operation(),error:null};}catch(error){return{result:null,error:error instanceof Error?error.message:String(error)};}}
export function CadDrawingTopologyPanel({document,selectedIds,canEdit,locale='zh-CN',vertexMode=false,vertexSelection,edgeSelection,onChange,onStatus}:CadDrawingTopologyPanelProps){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en;
 const selected=selectedIds.length===1?document.entities.find(e=>e.id===selectedIds[0]):undefined,entity=selected&&(selected.kind==='line'||selected.kind==='polyline'||selected.kind==='path')?selected:undefined;
 const points=entity?.kind==='line'?[entity.start,entity.end]:entity?.points??[],closed=entity?.kind!=='line'&&!!entity?.closed,edgeCount=Math.max(0,points.length-(closed?0:1));
 const geometry=useMemo(()=>signature(entity),[entity]),scope=sourceKey(document),idsKey=JSON.stringify(selectedIds);
 const handles=vertexMode&&vertexSelection?.entityId===entity?.id?vertexSelection?.indices:undefined;
 const single=handles?.length===1&&Number.isInteger(handles[0])&&handles[0]!>=0&&handles[0]!<points.length?handles[0]:undefined;
 const explicit=edgeSelection&&entity&&edgeSelection.entityId===entity.id&&Number.isInteger(edgeSelection.edgeIndex)&&edgeSelection.edgeIndex>=0&&edgeSelection.edgeIndex<edgeCount&&Number.isSafeInteger(edgeSelection.revision)&&edgeSelection.revision>=0?edgeSelection:undefined;
 const resolved=entity?cadDrawingResolveSelectedEdge(entity,handles??[]):{kind:'none' as const};
 const initialVertex=single!==undefined?String(single+1):vertexMode?'':'1',initialEdge=explicit?String(explicit.edgeIndex+1):resolved.kind==='edge'?String(resolved.edgeIndex+1):!vertexMode&&resolved.kind==='none'?'1':'';
 const key=JSON.stringify([geometry,scope,idsKey,vertexMode,handles??null,explicit?[explicit.edgeIndex,explicit.revision]:null]);
 const [draft,setDraft]=useState<Draft>(()=>({key,vertex:initialVertex,edge:initialEdge,manualVertex:false,manualEdge:false})),[notice,setNotice]=useState('');
 const publication=useRef<{geometry:string;scope:string;idsKey:string;sourceDocument:CadDrawingDocument;edgeRevision:number|undefined;draft:Draft}|null>(null);
 const published=publication.current;
 const carries=!vertexMode&&published?.geometry===geometry&&published.scope===scope&&published.idsKey===idsKey&&(!explicit||explicit.revision===published.edgeRevision);
 const displayed=draft.key===key?draft:carries?{...published!.draft,key}:{key,vertex:initialVertex,edge:initialEdge,manualVertex:false,manualEdge:false};
 const vertex=displayed.vertex,edge=displayed.edge;
 const vertexIndex=/^\d+$/u.test(vertex.trim())?Number(vertex)-1:NaN,edgeIndex=/^\d+$/u.test(edge.trim())?Number(edge)-1:NaN;
 const validVertex=Number.isInteger(vertexIndex)&&vertexIndex>=0&&vertexIndex<points.length,validEdge=Number.isInteger(edgeIndex)&&edgeIndex>=0&&edgeIndex<edgeCount;
 const layer=document.layers.find(l=>l.id===entity?.layerId),editable=canEdit&&!!layer?.visible&&!layer.locked;
 const current=useRef<{owner:CadDrawingTopologyOwner;key:string;editable:boolean;consumed:boolean;entityId:string|undefined;vertexIndex:number;edgeIndex:number;validVertex:boolean;validEdge:boolean;closed:boolean;draft:Draft;onChange:CadDrawingTopologyPanelProps['onChange'];onStatus:CadDrawingTopologyPanelProps['onStatus']}|null>(null);
 useLayoutEffect(()=>{const committed={owner:{document,selectedIds:[...selectedIds],vertexMode,...(vertexSelection?{vertexSelection:{entityId:vertexSelection.entityId,indices:[...vertexSelection.indices]}}:{}),...(edgeSelection?{edgeSelection:{...edgeSelection}}:{})},key,editable,consumed:false,entityId:entity?.id,vertexIndex,edgeIndex,validVertex,validEdge,closed,draft:displayed,onChange,onStatus};current.current=committed;return()=>{if(current.current===committed)current.current=null;};});
 useLayoutEffect(()=>{if(draft.key!==key)setDraft(displayed);const p=publication.current;if(p&&(carries||document!==p.sourceDocument||p.idsKey!==idsKey||vertexMode))publication.current=null;},[key,document,vertexMode,idsKey]);
 const previews=useMemo(()=>entity?{insert:validEdge?preview(()=>cadDrawingInsertVertex(document,entity.id,edgeIndex)):{result:null,error:t('请输入有效边编号。','Enter a valid edge number.')},remove:validVertex?preview(()=>cadDrawingRemoveVertex(document,entity.id,vertexIndex)):{result:null,error:t('请输入有效顶点编号。','Enter a valid vertex number.')},close:preview(()=>cadDrawingSetClosed(document,entity.id,!closed))}:null,[document,entity?.id,edgeIndex,vertexIndex,closed,validEdge,validVertex,locale]);
 const dimensionById=useMemo(()=>new Map(document.dimensions.map(d=>[d.id,d])),[document.dimensions]);
 if(!entity)return null;
 const dimensionNames=(ids:string[])=>ids.map(id=>{const dimension=dimensionById.get(id);if(dimension?.kind==='aligned')return `${t('边','Edge')} ${(dimension.edgeIndex??0)+1} ${t('对齐标注','aligned dimension')}`;if(dimension?.kind==='angle')return `${t('角点','Corner')} ${(dimension.vertexIndex??0)+1} ${t('角度标注','angular dimension')}`;return dimension?.kind==='radius'?t('半径标注','Radius dimension'):dimension?.kind==='diameter'?t('直径标注','Diameter dimension'):t('关联尺寸','Linked dimension');}).join(', ');
 const perform=(operation:Operation,label:string)=>{const live=current.current;if(!live||live.consumed||live.owner.document!==document||live.key!==key||!live.editable||!live.entityId||operation==='insert'&&!live.validEdge||operation==='remove'&&!live.validVertex)return;try{
  const result=operation==='insert'?cadDrawingInsertVertex(live.owner.document,live.entityId,live.edgeIndex):operation==='remove'?cadDrawingRemoveVertex(live.owner.document,live.entityId,live.vertexIndex):cadDrawingSetClosed(live.owner.document,live.entityId,!live.closed);
  const candidate=result.document.entities.find(e=>e.id===live.entityId);if(!live.owner.vertexMode)publication.current={geometry:signature(candidate),scope:sourceKey(result.document),idsKey:JSON.stringify(live.owner.selectedIds),sourceDocument:live.owner.document,edgeRevision:live.owner.edgeSelection?.revision,draft:live.draft};
  live.consumed=true;if(live.onChange(result.document,label,result,live.owner)===false){live.consumed=false;publication.current=null;return;}
  const message=result.retiredDimensionIds.length?`${label} · ${t('已移除关联尺寸','Linked dimensions removed')}: ${result.retiredDimensionIds.length} — ${dimensionNames(result.retiredDimensionIds)}`:`${label} · ${t('未移除关联尺寸','No linked dimensions removed')}`;setNotice(message);live.onStatus?.(message);
 }catch(error){live.consumed=false;publication.current=null;const message=error instanceof Error?error.message:String(error);setNotice(message);live.onStatus?.(message);}};
 const manual=(field:'vertex'|'edge',value:string)=>{if(current.current?.owner.document!==document||current.current.key!==key)return;publication.current=null;setDraft(previous=>({...((previous.key===key?previous:displayed)),key,[field]:value,[field==='vertex'?'manualVertex':'manualEdge']:true}));setNotice('');};
 const affected=(ids:string[])=>ids.length?<p style={{margin:'5px 0',fontSize:11,color:'#946121'}}>{t('此操作将移除关联尺寸','This operation removes linked dimensions')}: {ids.length} — {dimensionNames(ids)}</p>:null;
 const factor=document.displayUnit==='mm'?1000:document.displayUnit==='cm'?100:1,unit=document.displayUnit??'m',format=(value:number)=>{const n=value*factor;return cadDrawingFormatNumber(n,locale);};
 const point=validVertex?points[vertexIndex]:undefined,a=validEdge?points[edgeIndex]:undefined,b=validEdge?points[(edgeIndex+1)%points.length]:undefined;
 return <section className="cad-drawing-topology" aria-label={t('轮廓拓扑','Contour topology')} style={{padding:9,borderTop:'1px solid #d4dbe3'}}>
  <h3 style={{fontSize:12,margin:'0 0 8px'}}>{t('轮廓拓扑','Contour topology')}</h3><p style={{fontSize:11,color:'#677482'}}>{closed?t('闭合轮廓','Closed contour'):t('开放路径','Open path')} · {points.length} {t('顶点','vertices')}</p>
  {!editable&&<p style={{fontSize:11,color:'#677482'}}>{t('只读、隐藏或锁定图层的图元不能修改拓扑。','Read-only geometry and hidden or locked layers cannot be edited.')}</p>}
  <label className="cad-drawing-field"><span>{t('顶点编号','Vertex number')}</span><InputGroup small aria-label={t('拓扑顶点','Topology vertex')} inputMode="numeric" value={vertex} intent={validVertex?'none':'danger'} onChange={event=>manual('vertex',event.target.value)}/></label>
  <p style={{fontSize:11,color:'#344251'}} aria-label={t('拓扑顶点坐标','Topology vertex coordinates')}>1–{points.length}{point&&<><strong> · {t('目标顶点','Target vertex')} {vertexIndex+1}</strong>{` · (${format(point[0])}, ${format(point[1])}) ${unit}`}</>}</p>
  {vertexMode&&!validVertex&&<p>{t('请选择一个顶点，或明确输入要操作的编号。','Select one vertex, or explicitly enter the vertex number to edit.')}</p>}
  {vertexMode&&displayed.manualVertex&&validVertex&&(handles?.length!==1||handles[0]!==vertexIndex)&&<p role="note" style={{fontSize:11,color:'#946121'}}>{t('按输入编号操作，画布选择保持不变。','The entered vertex number is the target; the canvas selection is unchanged.')}</p>}
  {!validVertex&&<p role="alert" style={{fontSize:11,color:'#a6212a'}}>{t('请输入范围内的顶点编号（从1开始）。','Enter a vertex number in range, starting at 1.')}</p>}
  {entity.kind==='path'&&<p style={{fontSize:11,color:'#946121'}}>{t('删除顶点时，剩余相邻顶点将用直线重连；受影响的关联尺寸会明确退役。','Removing a vertex reconnects surviving neighbours with one straight segment; affected linked dimensions are explicitly retired.')}</p>}
  <Button small icon="remove" text={t('删除指定编号顶点','Remove numbered vertex')} disabled={!editable||!validVertex||!previews!.remove.result} title={previews!.remove.error??undefined} onClick={()=>perform('remove',t('删除顶点','Remove vertex'))}/>
  {previews!.remove.result&&affected(previews!.remove.result.retiredDimensionIds)}{editable&&validVertex&&!previews!.remove.result&&<p style={{fontSize:11,color:'#677482'}}>{t('顶点删除受最少顶点数和有效几何约束。','Vertex removal requires enough remaining vertices and valid geometry.')}</p>}
  <label className="cad-drawing-field"><span>{t('边编号','Edge number')}</span><InputGroup small aria-label={t('拓扑边','Topology edge')} inputMode="numeric" value={edge} intent={validEdge?'none':'danger'} onChange={event=>manual('edge',event.target.value)}/></label>
  <p style={{fontSize:11,color:'#344251'}} aria-label={t('拓扑目标边','Topology target edge')}>1–{edgeCount}{validEdge&&a&&b&&<><strong> · {t('目标边','Target edge')} {edgeIndex+1}</strong>{` · (${format(a[0])}, ${format(a[1])}) → (${format(b[0])}, ${format(b[1])}) ${unit}`}</>}</p>
  {!validEdge&&<p role="alert" style={{fontSize:11,color:'#a6212a'}}>{t('请选择能唯一确定一条边的两个端点、点选目标边，或明确输入边编号。','Select two endpoints identifying one edge, pick the target edge, or explicitly enter an edge number.')}</p>}
  <Button small icon="add" text={t('插入边中点','Insert edge midpoint')} disabled={!editable||!validEdge||!previews!.insert.result} title={previews!.insert.error??undefined} onClick={()=>perform('insert',t('插入顶点','Insert vertex'))}/>{previews!.insert.result&&affected(previews!.insert.result.retiredDimensionIds)}
  <div style={{marginTop:10}}><Button small text={closed?t('打开轮廓','Open contour'):t('闭合轮廓','Close contour')} disabled={!editable||!previews!.close.result} title={previews!.close.error??undefined} onClick={()=>perform('close',closed?t('打开轮廓','Open contour'):t('闭合轮廓','Close contour'))}/>{previews!.close.result&&affected(previews!.close.result.retiredDimensionIds)}</div>
  <p style={{fontSize:11,color:'#677482'}}>{t('拆边或删点会移除受影响的关联尺寸，其余尺寸保留原边的关联。可使用撤销恢复。','Splitting edges or removing vertices removes affected dimensions; other dimensions keep their original edge association. Undo restores the operation.')}</p>{notice&&<p role="status" style={{fontSize:11,overflowWrap:'anywhere'}}>{notice}</p>}
 </section>;
}
