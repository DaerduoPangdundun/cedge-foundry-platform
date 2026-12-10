import {Button,HTMLSelect,Tag} from '@blueprintjs/core';
import {useLayoutEffect,useRef,useState} from 'react';
import {collectCadLineFrameReview,needsCadLineFrameReview,type CadLineFrameReviewPage,type CadLineFrameSelection} from '../native/cadMcpLineFrameReview';
import type {CadQuantitySourceMetadata} from '../native/cadMcpQuantities';
import type {readCadAreaOriginalEvidence} from '../native/cadMcpAreaEvidence';
import type {CadEvidenceProgress} from '../native/cadMcpSourceEvidence';
import type {BuildingItem} from '../workflow/domain/buildingQuantities';
import {cadQuantityFailureText} from './cadQuantityFailureText';
import {CadAreaQuantityDetail} from './CadAreaQuantityDetail';
import {CadAreaOriginalEvidenceControl} from './CadAreaOriginalEvidenceControl';
import {cadSourceFocusHandle} from './cadSourceFocus';
import {cadAreaBoundaryPreview} from './cadAreaBoundaryPreview';
import type {CadAreaBoundaryPresentation} from '../../../shared/cad-preview/contracts';

const statuses={one_containing_frame:'位于一个图框内',multiple_containing_frames:'位于多个图框内',needs_intersection_review:'范围重叠待复核',outside_selected_frames:'位于所选图框外',unresolved_boundary:'边界待复核',no_titled_line_frames:'无带标题图框'} as const;
export function CadAreaLineFrames({directory,disabled,signal,read,readArea,readEvidence,fileName,onLocate,onLocateBoundary}:{
 directory:CadQuantitySourceMetadata;disabled:boolean;signal:AbortSignal;fileName:string;
 read:(selection:CadLineFrameSelection,offset?:number,snapshot?:string,limit?:number)=>Promise<CadLineFrameReviewPage>;
 readArea:(snapshot:string,spaceId:string)=>Promise<BuildingItem>;
 readEvidence:(snapshot:string,spaceId:string,operationSignal:AbortSignal,progress:(value:CadEvidenceProgress)=>void)=>ReturnType<typeof readCadAreaOriginalEvidence>;
 onLocate?:(handles:readonly string[])=>void;
 onLocateBoundary?:(boundary:CadAreaBoundaryPresentation,scope:AbortSignal)=>void;
}){
 const [selection,setSelection]=useState<CadLineFrameSelection>(()=>({layoutName:directory.layouts.find(name=>name.toLowerCase()==='model')??'',frameLayer:'',titleLayer:''}));
 const [page,setPage]=useState<CadLineFrameReviewPage>(),[filter,setFilter]=useState(''),[failure,setFailure]=useState(''),[busy,setBusy]=useState(false);
 const [queue,setQueue]=useState<CadLineFrameReviewPage['entries']>(),[collecting,setCollecting]=useState(false);
 const [detail,setDetail]=useState<BuildingItem>(),[loadingDetail,setLoadingDetail]=useState<string>();
 const [locatingBoundary,setLocatingBoundary]=useState(false);
 const pending=useRef(false),generation=useRef(0);
 const boundaryController=useRef<AbortController>();
 useLayoutEffect(()=>()=>{boundaryController.current?.abort();},[detail,signal]);
 useLayoutEffect(()=>{
  const clear=()=>{generation.current++;pending.current=false;setPage(undefined);setQueue(undefined);setCollecting(false);setFilter('');setBusy(false);setFailure('');setDetail(undefined);setLoadingDetail(undefined);setLocatingBoundary(false);};
  signal.addEventListener('abort',clear,{once:true});
  return()=>{generation.current++;pending.current=false;signal.removeEventListener('abort',clear);};
 },[signal]);
 const ready=directory.layouts.includes(selection.layoutName)&&directory.layers.includes(selection.frameLayer)&&directory.layers.includes(selection.titleLayer);
 function change(key:keyof CadLineFrameSelection,value:string){
  setSelection(previous=>({...previous,[key]:value}));setPage(undefined);setQueue(undefined);setFilter('');setFailure('');setDetail(undefined);
 }
 async function load(offset=0,snapshot?:string){
  if(!ready||disabled||pending.current||signal.aborted)return;
  const request=++generation.current;pending.current=true;setBusy(true);setFailure('');setDetail(undefined);
  if(!snapshot){setPage(undefined);setQueue(undefined);setFilter('');}
  try{const value=await read(selection,offset,snapshot);if(request===generation.current&&!signal.aborted)setPage(value);}
  catch(error){if(request===generation.current&&!signal.aborted){setPage(undefined);setFilter('');setFailure(cadQuantityFailureText(error));}}
  finally{if(request===generation.current&&!signal.aborted){pending.current=false;setBusy(false);}}
 }
 async function reviewLayout(){
  if(!page||!ready||disabled||pending.current||signal.aborted)return;
  const request=++generation.current;pending.current=true;setCollecting(true);setFailure('');setDetail(undefined);
  try{
   const result=await collectCadLineFrameReview(page,(offset,snapshot,limit)=>read(selection,offset,snapshot,limit),signal);
   if(request===generation.current&&!signal.aborted){setQueue(result);setFilter('');}
  }catch(error){if(request===generation.current&&!signal.aborted)setFailure(cadQuantityFailureText(error));}
  finally{if(request===generation.current&&!signal.aborted){pending.current=false;setCollecting(false);}}
 }
 async function inspect(spaceId:string){
  if(!page||disabled||pending.current||signal.aborted)return;
  const request=++generation.current;pending.current=true;setLoadingDetail(spaceId);setDetail(undefined);setFailure('');
  try{const item=await readArea(page.snapshot,spaceId);if(request===generation.current&&!signal.aborted)setDetail(item);}
  catch(error){if(request===generation.current&&!signal.aborted)setFailure(cadQuantityFailureText(error));}
  finally{if(request===generation.current&&!signal.aborted){pending.current=false;setLoadingDetail(undefined);}}
 }
 async function locateBoundary(){
  if(!page||!detail||!onLocateBoundary||disabled||pending.current||signal.aborted)return;
  const request=++generation.current,spaceId=detail.sourceRowId;
  boundaryController.current?.abort();
  const controller=new AbortController();boundaryController.current=controller;
  const boundarySignal=AbortSignal.any([signal,controller.signal]);
  pending.current=true;setLocatingBoundary(true);setFailure('');
  try{
   const evidence=await readEvidence(page.snapshot,spaceId,boundarySignal,()=>{});
   if(request===generation.current&&!boundarySignal.aborted)onLocateBoundary(cadAreaBoundaryPreview(evidence,spaceId),boundarySignal);
  }catch(error){if(request===generation.current&&!boundarySignal.aborted)setFailure(cadQuantityFailureText(error));}
  finally{if(request===generation.current&&!signal.aborted){pending.current=false;setLocatingBoundary(false);}}
 }
 const locked=disabled||busy||collecting||locatingBoundary||!!loadingDetail||signal.aborted;
 const canLocateBoundary=Boolean(onLocateBoundary)&&selection.layoutName.toLowerCase()==='model';
 const frame=page?.frames.find(item=>item.id===filter);
 const candidates=(queue??page?.entries)?.filter(row=>!filter||(filter==='review'?needsCadLineFrameReview(row):row.contained.includes(filter)||row.intersections.includes(filter)));
 const selectedCandidate=detail?candidates?.find(row=>row.spaceId===detail.sourceRowId):undefined;
 const select=(key:keyof CadLineFrameSelection,label:string,options:string[])=> <HTMLSelect aria-label={label} value={selection[key]} disabled={locked}
  options={[{value:'',label},...options]} onChange={event=>change(key,event.currentTarget.value)}/>;
 return <details data-cad-area-line-frames onToggle={event=>{if(!event.currentTarget.open)boundaryController.current?.abort();}}><summary>按直线图框复核面积</summary>
  <div role="group" aria-label="直线图框来源" style={{display:'flex',gap:8,flexWrap:'wrap'}}>
   {select('layoutName','图框布局',directory.layouts)}
   {select('frameLayer','图框线所在图层',directory.layers)}
   {select('titleLayer','标题所在图层',directory.layers)}
   <Button small text="读取直线图框与面积" disabled={locked||!ready} loading={busy} onClick={()=>void load()}/>
  </div>
  {failure?<p role="alert">{failure}</p>:null}
  {page?<>
   <p role="status">{queue?`已核对本布局 ${page.total} 条面积候选，${queue.length} 条待复核。`:`当前页 ${page.entries.length} 条 / 共 ${page.total} 条面积候选。`}图框分组供复核，面积候选不可直接合计。</p>
   {page.frames.length===0?<p>所选图层未找到带标题的闭合直线图框。</p>:null}
   <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
    <HTMLSelect aria-label={queue?'按直线图框筛选复核清单':'按直线图框筛选当前页'} disabled={locked} value={filter} onChange={event=>{setFilter(event.currentTarget.value);setDetail(undefined);}}
     options={[{value:'',label:queue?'全部待复核':'当前页全部候选'},...page.frames.map(item=>({value:item.id,label:item.title})),...(queue?[]:[{value:'review',label:'当前页待复核'}])]}/>
    {onLocate&&selection.layoutName.toLowerCase()==='model'&&frame&&frame.handles.length>=4?<Button small icon="locate" disabled={locked} text="在原图定位图框" onClick={()=>onLocate(frame.handles)}/>:null}
   </div>
   <p>{candidates?.length??0} 条符合当前筛选</p>
   <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
    {queue?<Button small disabled={locked} text="返回分页查看" onClick={()=>{setQueue(undefined);setFilter('');setDetail(undefined);}}/>:<>
     <Button small disabled={locked||page.offset===0} text="返回面积首页" onClick={()=>void load(0,page.snapshot)}/>
     <Button small disabled={locked||page.next===null} text="下一页图框面积" onClick={()=>page.next!==null&&void load(page.next,page.snapshot)}/>
     <Button small disabled={locked||!page.frames.length} loading={collecting} text="汇总本布局待复核" onClick={()=>void reviewLayout()}/>
    </>}
   </div>
   {candidates?.length?<ul style={{maxHeight:'14rem',overflowY:'auto'}}>{candidates.map(row=><li key={row.spaceId}>
    <Button small minimal title={row.spaceId} text={row.spaceId.slice(-8)} aria-label={`查看面积候选 ${row.spaceId.slice(-8)}`} disabled={locked} loading={loadingDetail===row.spaceId} active={detail?.sourceRowId===row.spaceId} onClick={()=>void inspect(row.spaceId)}/>{' '}{statuses[row.status]}{row.inferred?<> <Tag minimal intent="warning">补缝待核</Tag></>:null}
    {queue&&row.intersections.length>0&&row.signals?.containedCandidates!=null?` · 原图边界覆盖 ${row.signals.containedCandidates} 条内部候选`:null}
    {queue&&row.inferred&&row.signals?.gapBasisPoints!=null?` · 最大补缝约占边界周长 ${(row.signals.gapBasisPoints/100).toFixed(2)}%`:null}
   </li>)}</ul>:null}
   {detail?<section data-cad-line-frame-candidate>
    {selectedCandidate?.intersections.length?<p data-cad-area-review-check="outline">
      先比对候选边界和楼层图框。{selectedCandidate.signals?.containedCandidates?`边界内还有 ${selectedCandidate.signals.containedCandidates} 条候选，合计前先核对范围是否重复。`:'先核对工程范围是否重复，再决定是否纳入合计。'}
    </p>:null}
    {selectedCandidate?.inferred?<p data-cad-area-review-check="gap">{canLocateBoundary?'打开原图复核边界，沿橙色虚线核对线段是否应当闭合。':'核对原图中的补缝位置，确认线段是否应当闭合。'}</p>:null}
    {canLocateBoundary?<Button small icon="locate" text="在原图显示复核边界" disabled={locked} loading={locatingBoundary} onClick={()=>void locateBoundary()}/>:null}
    <CadAreaQuantityDetail item={detail} onLocate={onLocate&&selection.layoutName.toLowerCase()==='model'&&detail.areaReview?.status==='source_boundary'&&cadSourceFocusHandle.test(String(detail.areaReview?.sourceHandle??''))
      ?()=>onLocate([String(detail.areaReview?.sourceHandle)]):undefined}/>
    <CadAreaOriginalEvidenceControl selectionKey={JSON.stringify([page.snapshot,detail.sourceRowId])} fileName={fileName} spaceId={detail.sourceRowId}
      scopeSignal={signal} disabled={locked} read={(operationSignal,progress)=>readEvidence(page.snapshot,detail.sourceRowId,operationSignal,progress)}/>
   </section>:null}
  </>:null}
 </details>;
}
