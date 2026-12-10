import {Button,HTMLSelect} from '@blueprintjs/core';
import {useLayoutEffect,useRef,useState} from 'react';
import {useAuthOperationLifetime} from '../../../shared/authOperationLifetime';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import {createCadMcpAreaReader,type CadAreaSourceFrame} from '../native/cadMcpPipelineReview';
import {collectCadAreaFrameEvidence} from '../native/cadAreaFrameEvidence';
import type {CadQuantitySourceMetadata,CadQuantityPins} from '../native/cadMcpQuantities';
import {BuildingAreaAssemblyInfo} from '../workflow/components/BuildingQuantityDetail';
import type {BuildingItem,BuildingPage} from '../workflow/domain/buildingQuantities';
import {CadAreaQuantityDetail} from './CadAreaQuantityDetail';
import {CadAreaLineFrames} from './CadAreaLineFrames';
import {CadCompleteAreaExportControl} from './CadCompleteQuantityExportControl';
import {CadAreaOriginalEvidenceControl} from './CadAreaOriginalEvidenceControl';
import {cadQuantityFailureText} from './cadQuantityFailureText';
import {cadSourceFocusHandle} from './cadSourceFocus';
import type {CadAreaBoundaryPresentation} from '../../../shared/cad-preview/contracts';

export function CadAreaQuantities({projectId,file,signal,onLocate,onLocateText,onLocateFrame,onLocateBoundary}:{projectId:string;file:CadProjectDrawing;signal:AbortSignal;onLocate?:(handle:string)=>void;onLocateText?:(handle:string)=>void;onLocateFrame?:(handles:readonly string[])=>void;onLocateBoundary?:(boundary:CadAreaBoundaryPresentation,scope:AbortSignal)=>void}){
  const lifetime=useAuthOperationLifetime();
  const context=useRef<{reader:ReturnType<typeof createCadMcpAreaReader>;signal:AbortSignal;previousOffsets:number[]}>();
  const [page,setPage]=useState<BuildingPage>(),[selected,setSelected]=useState<BuildingItem>(),[busy,setBusy]=useState(false),[failure,setFailure]=useState('');
  const [directory,setDirectory]=useState<CadQuantitySourceMetadata>(),[layer,setLayer]=useState(''),[layoutName,setLayoutName]=useState(''),[metadataBusy,setMetadataBusy]=useState(false);
  const [frames,setFrames]=useState<CadAreaSourceFrame[]>(),[sourceFrameId,setSourceFrameId]=useState(''),[frameBusy,setFrameBusy]=useState(false);
  const [frameExporting,setFrameExporting]=useState(false),[frameExported,setFrameExported]=useState<number>();
  const [exportPins,setExportPins]=useState<CadQuantityPins>();
  useLayoutEffect(()=>{
    const abort=new AbortController(),combined=AbortSignal.any([signal,abort.signal]),reader=createCadMcpAreaReader(projectId,file,combined),owner={reader,signal:combined,previousOffsets:[] as number[]};context.current=owner;
    setPage(undefined);setSelected(undefined);setBusy(false);setFailure('');setExportPins(undefined);
    setDirectory(undefined);setLayer('');setLayoutName('');setMetadataBusy(false);setFrames(undefined);setSourceFrameId('');setFrameBusy(false);setFrameExporting(false);setFrameExported(undefined);
    const clear=()=>{owner.previousOffsets=[];setPage(undefined);setSelected(undefined);setBusy(false);setDirectory(undefined);setLayer('');setLayoutName('');setMetadataBusy(false);setExportPins(undefined);setFrames(undefined);setSourceFrameId('');setFrameBusy(false);setFrameExporting(false);setFrameExported(undefined);};combined.addEventListener('abort',clear,{once:true});
    return()=>{combined.removeEventListener('abort',clear);abort.abort();if(context.current===owner)context.current=undefined;void reader.dispose();};
  },[projectId,file.resourceId,file.fileId,file.sha256,signal]);
  async function load(offset=0,snapshot?:string,navigation:'first'|'next'|'previous'='first'){
    const owner=context.current;if(!owner||owner.signal.aborted||busy)return;
    if(navigation!=='first'&&!page)return;
    const previousOffset=page?.offset;
    setBusy(true);setMetadataBusy(false);setFailure('');setPage(undefined);setSelected(undefined);setFrameExported(undefined);
    try{const scope={...(layer?{layer}:{}),...(layoutName?{layoutName}:{}),...(sourceFrameId?{sourceFrameId}:{})};
      const value=Object.keys(scope).length?await owner.reader.read(offset,snapshot,scope):await owner.reader.read(offset,snapshot);if(context.current===owner&&!owner.signal.aborted){owner.previousOffsets=navigation==='next'?[...owner.previousOffsets,previousOffset!]:navigation==='previous'?owner.previousOffsets.slice(0,-1):[];setPage(value);setExportPins(owner.reader.pins);}}
    catch(error){if(context.current===owner&&!owner.signal.aborted){owner.previousOffsets=[];setFailure(cadQuantityFailureText(error));setExportPins(undefined);}}
    finally{if(context.current===owner&&!owner.signal.aborted)setBusy(false);}
  }
  async function readDirectory(){
    const owner=context.current;if(!owner||owner.signal.aborted||busy)return;
    owner.previousOffsets=[];
    setBusy(true);setMetadataBusy(true);setFailure('');setPage(undefined);setSelected(undefined);setFrameExported(undefined);
    try{const value=await owner.reader.metadata();if(context.current===owner&&!owner.signal.aborted){setDirectory(value);setExportPins(value.pins);setLayer(previous=>value.layers.includes(previous)?previous:'');setLayoutName(previous=>value.layouts.includes(previous)?previous:'');}}
    catch(error){if(context.current===owner&&!owner.signal.aborted){setDirectory(undefined);setExportPins(undefined);setLayer('');setLayoutName('');setFailure(cadQuantityFailureText(error));}}
    finally{if(context.current===owner&&!owner.signal.aborted){setBusy(false);setMetadataBusy(false);}}
  }
  async function readFrames(){
    const owner=context.current;if(!owner||owner.signal.aborted||busy)return;
    owner.previousOffsets=[];
    setBusy(true);setFrameBusy(true);setFailure('');setPage(undefined);setSelected(undefined);setFrameExported(undefined);
    try{
      const value=await owner.reader.frames();
      if(context.current===owner&&!owner.signal.aborted){setFrames(value);setSourceFrameId(previous=>value.some(frame=>frame.id===previous)?previous:'');}
    }catch(error){if(context.current===owner&&!owner.signal.aborted){setFrames(undefined);setSourceFrameId('');setFailure(cadQuantityFailureText(error));}}
    finally{if(context.current===owner&&!owner.signal.aborted){setBusy(false);setFrameBusy(false);}}
  }
  async function exportFrame(){
    const owner=context.current,lease=lifetime?.capture();
    if(!owner||owner.signal.aborted||!lease?.isCurrent()||busy||!sourceFrameId||!page)return;
    const scope={sourceFrameId,...(layer?{layer}:{}),...(layoutName?{layoutName}:{})};
    const exportSignal=AbortSignal.any([owner.signal,lease.signal]);
    const current=()=>context.current===owner&&!exportSignal.aborted&&lease.isCurrent();
    setBusy(true);setFrameExporting(true);setFrameExported(undefined);setFailure('');
    try{
      const result=await collectCadAreaFrameEvidence({scope,source:{projectId,resourceId:file.resourceId,fileId:file.fileId,sourceSha256:file.sha256},
        snapshot:page.snapshot,displayedPage:page,signal:exportSignal,read:owner.reader.read,getPins:()=>owner.reader.pins,
        authorize:(pins,currentSignal)=>owner.reader.authorizeFrameExport(page.snapshot,sourceFrameId,pins,currentSignal)});
      if(!current())return;
      const url=URL.createObjectURL(result.blob),anchor=document.createElement('a');
      try{anchor.href=url;anchor.download=`${file.name}.${sourceFrameId.replace(':','-')}.areas.json`;document.body.append(anchor);anchor.click();}
      finally{anchor.remove();URL.revokeObjectURL(url);}
      setFrameExported(result.rowCount);
    }catch(error){if(current())setFailure(cadQuantityFailureText(error));}
    finally{if(context.current===owner&&!owner.signal.aborted){setBusy(false);setFrameExporting(false);}}
  }
  const visibleFrames=frames?.filter(frame=>!layoutName||frame.layoutName===layoutName);
  function selectFrame(value:string){
    if(busy||signal.aborted||value&&!visibleFrames?.some(frame=>frame.id===value))return;
    if(context.current)context.current.previousOffsets=[];
    setSourceFrameId(value);setPage(undefined);setSelected(undefined);setFailure('');setFrameExported(undefined);
  }
  function changeScope(kind:'layer'|'layoutName',value:string){
    if(busy||signal.aborted||value&&!(kind==='layer'?directory?.layers:directory?.layouts)?.includes(value))return;
    if(context.current)context.current.previousOffsets=[];
    if(kind==='layer')setLayer(value);else{
      setLayoutName(value);setSourceFrameId(previous=>!value||frames?.some(frame=>frame.id===previous&&frame.layoutName===value)?previous:'');
    }
    setPage(undefined);setSelected(undefined);setFailure('');setFrameExported(undefined);
  }
  const previousOffset=context.current?.previousOffsets.at(-1);
  const handle=selected?.areaReview?.sourceHandle;
  const nativeScope=selected?.areaReview?.nativeScope as {containerType?:string;containerName?:string}|undefined;
  const isModelSpace=nativeScope?.containerType==='layout'&&nativeScope.containerName?.toLowerCase()==='model';
  const locatable=isModelSpace&&typeof handle==='string'&&cadSourceFocusHandle.test(handle)&&selected?.areaReview?.status==='source_boundary';
  const lineFrameOwner=context.current;
  return <details data-cad-area-quantities><summary>闭合区域面积复核</summary>
    <div role="group" aria-label="闭合区域来源范围" style={{display:'flex',gap:8,flexWrap:'wrap'}}>
      <Button small text="读取原图布局与图层" disabled={busy||signal.aborted} loading={busy&&metadataBusy} onClick={()=>void readDirectory()}/>
      <Button small text="读取原图图框" disabled={busy||signal.aborted} loading={frameBusy} onClick={()=>void readFrames()}/>
      {directory?<><HTMLSelect aria-label="面积来源布局" value={layoutName} disabled={busy||signal.aborted} onChange={event=>changeScope('layoutName',event.currentTarget.value)} options={[{value:'',label:'全部来源布局'},...directory.layouts.map(value=>({value,label:value}))]}/>
        <HTMLSelect aria-label="面积来源图层" value={layer} disabled={busy||signal.aborted} onChange={event=>changeScope('layer',event.currentTarget.value)} options={[{value:'',label:'全部来源图层'},...directory.layers.map(value=>({value,label:value}))]}/></>:null}
      {visibleFrames?.length?<div style={{width:'12.5rem',maxWidth:'100%'}}><HTMLSelect fill style={{boxSizing:'border-box'}} aria-label="选择来源图框" value={sourceFrameId} disabled={busy||signal.aborted} onChange={event=>selectFrame(event.currentTarget.value)} options={[{value:'',label:'全部来源图框'},...visibleFrames.map(frame=>({value:frame.id,label:`${frame.layoutName} · 图框 ${frame.handle||frame.id.slice(-8)}`}))]}/></div>:null}
      <Button small text="读取 MCP 闭合区域" disabled={busy||signal.aborted} loading={busy&&!metadataBusy&&!frameBusy&&!frameExporting} onClick={()=>void load()}/>
    </div>
    <p data-cad-area-source-scope>读取范围：{layoutName||'全部来源布局'} / {layer||'全部来源图层'}{sourceFrameId?` / 图框 ${frames?.find(frame=>frame.id===sourceFrameId)?.handle||sourceFrameId.slice(-8)}`:''}。图框仅用于限定原图范围。</p>
    {visibleFrames?.length===0?<p role="status">当前范围未识别到可筛选的原图图框。</p>:null}
    {failure?<p role="alert">{failure}</p>:null}
    {sourceFrameId&&page?<Button small icon="download" text="导出当前图框面积候选（JSON）" disabled={busy||signal.aborted||lifetime?.capture().isCurrent()!==true} loading={frameExporting} onClick={()=>void exportFrame()}/>:null}
    {frameExported!==undefined?<p role="status">已核对 {frameExported} 条图框候选记录，开始下载。</p>:null}
    {page?<><p role="status">来源区域 {page.items.length?page.offset+1:0}–{page.offset+page.items.length} / {page.total}；当前只显示本页，不生成全图工程面积合计。</p>
      {!page.items.length?<p>此来源没有返回闭合区域，不代表工程面积为零。</p>:null}
      <BuildingAreaAssemblyInfo review={page.areaAssemblyReview} locale="zh-CN"/>
      <div style={{display:'flex',gap:4,flexWrap:'wrap'}}>{page.items.map((item,index)=><Button small key={item.viewKey} active={selected?.viewKey===item.viewKey} title={item.label} text={`区域 ${page.offset+index+1} · ${[...(item.label||String(item.areaReview?.sourceHandle??'待核查'))].slice(0,48).join('')}`} onClick={()=>setSelected(item)}/>)}</div>
      <Button small text="上一页区域" disabled={busy||previousOffset===undefined} onClick={()=>void load(previousOffset!,page.snapshot,'previous')}/>
      <Button small text="下一页区域" disabled={busy||page.next===null} onClick={()=>void load(page.next!,page.snapshot,'next')}/>
      {selected?<section data-cad-area-selected>
        {!locatable?<p>当前区域没有可直接定位的模型空间边界，请按来源记录复核。</p>:null}
        <CadAreaQuantityDetail item={selected} onLocate={locatable&&onLocate?()=>{if(context.current&&!context.current.signal.aborted)onLocate(handle);}:undefined}
          onLocateText={isModelSpace&&onLocateText?textHandle=>{if(context.current&&!context.current.signal.aborted)onLocateText(textHandle);}:undefined}/>
        {selected.sourceTable==='spaces'&&context.current?<CadAreaOriginalEvidenceControl
          selectionKey={JSON.stringify([projectId,file.resourceId,file.fileId,file.sha256,page.snapshot,selected.sourceRowId])}
          fileName={file.name} spaceId={selected.sourceRowId} scopeSignal={context.current.signal} disabled={busy}
          read={(operationSignal,progress)=>{
            const owner=context.current;if(!owner||owner.signal.aborted)throw Error('CAD source selection changed.');
            return owner.reader.originalEvidence(page.snapshot,[selected.sourceRowId],operationSignal,progress);
          }}/>:null}
      </section>:null}
    </>:null}
    {directory&&lineFrameOwner?<CadAreaLineFrames key={JSON.stringify(directory.pins)} directory={directory} disabled={busy} signal={lineFrameOwner.signal} fileName={file.name} onLocate={onLocateFrame} onLocateBoundary={onLocateBoundary}
      read={lineFrameOwner.reader.lineFrames} readArea={lineFrameOwner.reader.lineFrameArea} readEvidence={lineFrameOwner.reader.lineFrameAreaEvidence}/>:null}
    <CadCompleteAreaExportControl projectId={projectId} file={file} pins={exportPins} scopeSignal={signal}/>
  </details>;
}
