import {Button} from '@blueprintjs/core';
import {useLayoutEffect,useRef,useState} from 'react';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import {createCadMcpPipelineReader} from '../native/cadMcpPipelineReview';
import {CadPipelineQuantityDetail} from './CadPipelineQuantityDetail';
import {BuildingTargetSegmentsReview} from '../workflow/components/BuildingTargetSegments';
import {BuildingSegmentAnnotations} from '../workflow/components/BuildingSegmentAnnotations';
import type {BuildingItem,BuildingPage} from '../workflow/domain/buildingQuantities';
import type {CadQuantitySourceMetadata} from '../native/cadMcpQuantities';
import {CadPipelineSourceReview} from './CadPipelineSourceReview';

export function CadPipelineQuantities({projectId,file,signal,directory,onLocate,onLocateText}:{projectId:string;file:CadProjectDrawing;signal:AbortSignal;
  directory?:CadQuantitySourceMetadata;onLocate?:(handle:string)=>void;onLocateText?:(handle:string)=>void}){
  const context=useRef<{reader:ReturnType<typeof createCadMcpPipelineReader>;signal:AbortSignal;previousOffsets:number[]}>();
  const [page,setPage]=useState<BuildingPage>(),[selected,setSelected]=useState<BuildingItem>(),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
  useLayoutEffect(()=>{
    const abort=new AbortController(),combined=AbortSignal.any([signal,abort.signal]),reader=createCadMcpPipelineReader(projectId,file,combined),current={reader,signal:combined,previousOffsets:[] as number[]};context.current=current;
    setPage(undefined);setSelected(undefined);setFailed(false);setBusy(false);
    const clear=()=>{current.previousOffsets=[];setPage(undefined);setSelected(undefined);setBusy(false);};combined.addEventListener('abort',clear,{once:true});
    return()=>{combined.removeEventListener('abort',clear);abort.abort();if(context.current===current)context.current=undefined;void reader.dispose();};
  },[projectId,file.resourceId,file.fileId,file.sha256,signal]);
  async function load(offset=0,snapshot?:string,navigation:'first'|'next'|'previous'='first'){
    const owner=context.current;if(!owner||owner.signal.aborted||busy)return;
    if(navigation!=='first'&&!page)return;
    const previousOffset=page?.offset;
    setBusy(true);setFailed(false);setPage(undefined);setSelected(undefined);
    try{const result=await owner.reader.read(offset,snapshot);if(context.current===owner&&!owner.signal.aborted){owner.previousOffsets=navigation==='next'?[...owner.previousOffsets,previousOffset!]:navigation==='previous'?owner.previousOffsets.slice(0,-1):[];setPage(result);}}
    catch{if(context.current===owner&&!owner.signal.aborted){owner.previousOffsets=[];setFailed(true);}}
    finally{if(context.current===owner&&!owner.signal.aborted)setBusy(false);}
  }
  function locate(handle:string){if(context.current&&!context.current.signal.aborted)onLocate?.(handle);}
  const previousOffset=context.current?.previousOffsets.at(-1);
  return <details data-cad-pipeline-quantities><summary>管线规格与分段复核</summary>
    <Button small text="读取 MCP 管线分段" loading={busy} disabled={busy||signal.aborted} onClick={()=>void load()}/>
    {failed?<p role="alert">管线分段读取未完成，请核对来源权限后重试。</p>:null}
    {page?<><p role="status">{page.total?`原图记录 ${page.offset+1}–${page.offset+page.items.length} / ${page.total}；安装范围待复核。`
      :'当前没有由原生规则关联的规格分段。可分别读取原图规格标注和图层长度。'}</p>
      {page.items.some(item=>item.unitUnknown)?<p>原图单位尚未确认，保留原始站距，暂不换算米制总量。</p>:null}
      <div style={{display:'flex',gap:4,flexWrap:'wrap'}}>{page.items.map(item=><Button small key={item.viewKey} active={selected?.viewKey===item.viewKey} text={`${item.label} · ${item.targetHandle??''}`} onClick={()=>setSelected(item)}/>)}</div>
      <Button small text="上一页管线" disabled={busy||previousOffset===undefined} onClick={()=>void load(previousOffset!,page.snapshot,'previous')}/>
      <Button small text="下一页管线" disabled={busy||page.next===null} onClick={()=>void load(page.next!,page.snapshot,'next')}/>
      {selected?<section data-cad-pipeline-selected>
        <CadPipelineQuantityDetail item={selected}/>
        {onLocate&&selected.handles[0]?<Button small icon="locate" text="定位原图管线" onClick={()=>locate(selected.handles[0]!)}/>:null}
        <BuildingSegmentAnnotations item={selected} locale="zh-CN" busy={busy} onLocate={onLocate?locate:undefined}/>
        <BuildingTargetSegmentsReview drawing={{sourceScope:'project_file',sourceResourceId:file.resourceId,fileId:file.fileId}} item={selected} page={page} locale="zh-CN" busy={busy||signal.aborted}
          readPage={(offset,snapshot,target)=>{const owner=context.current;if(!owner||owner.signal.aborted)throw Error('Pipeline session ended');return owner.reader.read(offset,snapshot,target);}}/>
      </section>:null}
    </>:null}
    {directory?<CadPipelineSourceReview projectId={projectId} file={file} directory={directory} signal={signal} onLocateText={onLocateText}/>:null}
  </details>;
}
