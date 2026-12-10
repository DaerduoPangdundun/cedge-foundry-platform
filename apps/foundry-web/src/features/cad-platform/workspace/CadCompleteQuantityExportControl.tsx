import {Button,Callout} from '@blueprintjs/core';
import {useLayoutEffect,useRef,useState} from 'react';
import {useAuthOperationLifetime} from '../../../shared/authOperationLifetime';
import {createPlatformMcpClient} from '../../../shared/platform-mcp';
import {useI18n} from '../../../i18n/context';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import type {CadQuantityPins} from '../native/cadMcpQuantities';
import {createCadMcpCompleteQuantityExport,type CadCompleteQuantityProgress} from '../native/cadMcpCompleteQuantityExport';
import {createCadMcpAreaSnapshot} from '../native/cadMcpAreaSnapshot';
import type {CadAreaEvidenceSummary} from '../native/cadAreaSnapshotEvidence';
import {cadQuantityFailureText} from './cadQuantityFailureText';

type Props={projectId:string;file:CadProjectDrawing;pins?:CadQuantityPins;scopeSignal?:AbortSignal;coveragePartial?:boolean};
export function CadCompleteQuantityExportControl(props:Props){return <CadSourceEvidenceExportControl {...props} kind="quantities"/>;}
export function CadCompleteAreaExportControl(props:Props){return <CadSourceEvidenceExportControl {...props} kind="areas"/>;}
function CadSourceEvidenceExportControl({projectId,file,pins,scopeSignal,coveragePartial,kind}:Props&{kind:'quantities'|'areas'}){
  const {locale}=useI18n(),zh=locale.startsWith('zh'),lifetime=useAuthOperationLifetime();
  const scope=JSON.stringify([kind,projectId,file.resourceId,file.fileId,file.sha256,pins]);
  const authorization=lifetime?.capture(),authSignal=authorization?.signal,authenticated=authorization?.isCurrent()===true;
  const currentScope=useRef<string|null>(null);
  // Speculative renders must not replace the owner of a committed export.
  useLayoutEffect(()=>{currentScope.current=scope;return()=>{if(currentScope.current===scope)currentScope.current=null;};},[scope]);
  const active=useRef<AbortController>(),mounted=useRef(true);
  const [state,setState]=useState<{scope:string;requestKey:string;jobId?:string;phase:'running'|'unknown'|'stopped'|'complete';error?:string;progress?:Readonly<CadCompleteQuantityProgress>;areaSummary?:CadAreaEvidenceSummary}>();
  const visible=state?.scope===scope?state:undefined;
  useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;active.current?.abort();};},[]);
  useLayoutEffect(()=>{
    const clear=()=>{active.current?.abort();active.current=undefined;setState(undefined);};clear();authSignal?.addEventListener('abort',clear,{once:true});
    return()=>authSignal?.removeEventListener('abort',clear);
  },[scope,authSignal]);
  async function run(resume=false){
    if(!pins||!lifetime||active.current||(!resume&&visible&&visible.phase!=='complete'))return;
    const lease=lifetime.capture();if(!lease.isCurrent())return;
    const controller=new AbortController(),signal=AbortSignal.any([controller.signal,lease.signal,...(scopeSignal?[scopeSignal]:[])]);
    const requestKey=resume?visible?.requestKey:crypto.randomUUID(),jobId=resume?visible?.jobId:undefined;
    if(!requestKey||resume&&!jobId)return;
    active.current=controller;
    const isCurrent=()=>mounted.current&&currentScope.current===scope&&active.current===controller&&lease.isCurrent()&&!signal.aborted;
    let action:ReturnType<typeof createCadMcpCompleteQuantityExport>|ReturnType<typeof createCadMcpAreaSnapshot>|undefined;
    let client:ReturnType<typeof createPlatformMcpClient>|undefined;
    setState({scope,requestKey,jobId,phase:'running'});
    try{
    const create=kind==='areas'?createCadMcpAreaSnapshot:createCadMcpCompleteQuantityExport;
    client=createPlatformMcpClient(projectId);
    action=create({client,
      source:{projectId,resourceId:file.resourceId,resourceType:'upload-files',fileId:file.fileId,sourceSha256:file.sha256,...pins},
      requestKey,signal,isCurrentScope:isCurrent,onProgress(progress){
        if(isCurrent())setState(previous=>previous?.scope===scope&&previous.requestKey===requestKey&&previous.phase==='running'?{...previous,progress}:previous);
      },publish(blob:Blob,receipt:unknown){
        if(!isCurrent())throw Error('CAD export scope changed.');
        const url=URL.createObjectURL(blob),anchor=document.createElement('a');
        const streamed=kind==='areas'&&receipt!==null&&typeof receipt==='object'&&'evidenceFormat' in receipt&&receipt.evidenceFormat==='cad_complete_area_evidence.v2';
        try{anchor.href=url;anchor.download=kind==='areas'?`${file.name}.source-areas.${streamed?'jsonl':'json'}.gz`:`${file.name.replace(/\.[^.]+$/u,'')}_算量.xlsx`;document.body.append(anchor);anchor.click();}
        finally{anchor.remove();URL.revokeObjectURL(url);}
      }});
      const outcome=await (resume?action.resume(jobId!):action.start());
      if(isCurrent())setState({scope,requestKey,jobId:action.jobId,phase:outcome.status==='published'?'complete':'unknown',
        ...(kind==='areas'&&outcome.status==='published'&&'reviewCounts' in outcome?{areaSummary:outcome as CadAreaEvidenceSummary}:{})});
    }catch(failure){
      if(mounted.current&&currentScope.current===scope&&active.current===controller)
        setState({scope,requestKey,jobId:action?.jobId??jobId,phase:!action?.jobId&&!jobId?'unknown':'stopped',error:signal.aborted?(zh?'下载已取消，未交付文件。':'Download canceled; no file delivered.'):cadQuantityFailureText(failure)});
    }finally{
      try{await client?.dispose?.();}catch{/* Preserve the verified download or original failure. */}
      if(active.current===controller){
        active.current=undefined;
        if(mounted.current&&currentScope.current===scope)setState(previous=>previous?.phase==='running'?{...previous,jobId:action?.jobId??jobId,phase:action?.jobId||jobId?'stopped':'unknown'}:previous);
      }
    }
  }
  return <section aria-label={kind==='areas'?(zh?'完整区域证据导出':'Complete area evidence export'):(zh?'算量结果导出':'Quantity takeoff export')}>
    <p>{kind==='areas'?(zh?'导出全部来源区域候选与边界证据。未知单位保持未确认，不生成全图工程面积合计。':'Export all source area candidates with boundary evidence. Unknown units remain unresolved; this does not establish an engineering area total.'):(zh?'下载按图层、量测类型和单位汇总的 Excel。安装核定量和合同单价需复核。':'Download the Excel summary by layer, measurement type and unit. Review installed quantities and contract rates before settlement.')}</p>
    {coveragePartial?<Callout intent="warning">{zh?'当前图纸的量测覆盖为部分完成，导出文件仅包含已生成的记录。':'Measurement coverage is partial. The export contains the records produced so far.'}</Callout>:null}
    <Button text={kind==='areas'?(zh?'导出完整区域证据（GZIP）':'Export complete area evidence (GZIP)'):(zh?'导出算量结果（Excel）':'Export takeoff result (Excel)')} disabled={!pins||!authenticated||visible?.phase==='running'||Boolean(visible&&visible.phase!=='complete')} onClick={()=>void run()}/>
    {visible?.phase==='running'?<><Button text={zh?'取消下载':'Cancel download'} onClick={()=>active.current?.abort()}/>
      {visible.progress?<p role="status" data-cad-export-progress>{visible.progress.phase==='queued'?(zh?'任务排队中':'Waiting in queue')
        :visible.progress.phase==='running'?(zh?'正在生成算量证据':'Generating quantity evidence')
        :visible.progress.phase==='preparing_download'?(zh?'正在准备证据文件':'Preparing evidence file')
        :visible.progress.phase==='verifying'?(zh?'正在校验证据文件':'Verifying evidence file')
        :visible.progress.phase==='downloading'?`${zh?'正在接收证据文件':'Receiving evidence file'} ${new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(visible.progress.receivedBytes/1_000_000)} / ${new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(visible.progress.totalBytes/1_000_000)} MB`:null}</p>:null}
    </>:null}
    {visible?.jobId&&visible.phase==='stopped'?<Button text={zh?'继续读取已有任务':'Resume existing job'} onClick={()=>void run(true)}/>:null}
    {visible?<Callout intent={visible.phase==='complete'?'success':'none'}>
      <p>{zh?'请求编号':'Request key'}: <code>{visible.requestKey}</code>{visible.jobId?<> · {zh?'任务':'Job'}: <code>{visible.jobId}</code></>:null}</p>
      {visible.phase==='unknown'?<p>{zh?'提交结果未知。请使用此请求编号核查，系统不会自动重新提交。':'Admission is unknown. Inspect this request key; no automatic resubmission will occur.'}</p>:null}
      {visible.phase==='complete'?<p>{zh?'证据文件的字节数及 SHA-256 已校验，已发起文件下载。':'Evidence file size and SHA-256 verified; file download started.'}</p>:null}
      {visible.phase==='complete'&&visible.areaSummary?<div data-cad-area-summary>
        {visible.areaSummary.outlineInventoryComplete===false?<Callout intent="warning">{zh?'解析器报告边界覆盖不完整。文件包含已返回的全部候选，不能作为整图完整算量。':'The parser reports incomplete boundary coverage. This file contains all returned candidates and does not establish a complete drawing takeoff.'}</Callout>:null}
        <p>{zh?'区域候选':'Area candidates'}: {visible.areaSummary.candidateRows} · {zh?'单位未知':'Unknown units'}: {visible.areaSummary.unitUnknownRows}</p>
        <p>{zh?'来源闭合边界':'Source closed boundaries'}: {visible.areaSummary.reviewCounts.sourceBoundary} · {zh?'线段拼接面域':'Assembled LINE faces'}: {visible.areaSummary.reviewCounts.lineFace} · {zh?'推断闭合':'Inferred closures'}: {visible.areaSummary.reviewCounts.inferredClosure}</p>
        <p>{zh?'边界待复核':'Boundaries requiring review'}: {visible.areaSummary.reviewCounts.requiresBoundaryReview} · {zh?'以上为几何候选，不能直接相加作为工程面积。':'These are geometric candidates; adding them does not establish an engineering area.'}</p>
      </div>:null}
      {visible.error?<p role="status">{visible.error}</p>:null}
    </Callout>:null}
  </section>;
}
