import {Button,InputGroup} from '@blueprintjs/core';
import {useLayoutEffect,useRef,useState} from 'react';
import {useI18n} from '../../../i18n/context';
import {useAuthOperationLifetime,type AuthOperationLease} from '../../../shared/authOperationLifetime';
import {createPlatformMcpClient} from '../../../shared/platform-mcp';
import {formatCadWallSnapshotReference} from '../../../shared/cadWallSnapshotReference';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import {readCadQuantityPins,type CadQuantityPins} from '../native/cadMcpQuantities';

type Props={projectId:string;file:CadProjectDrawing;pins:CadQuantityPins;scopeSignal:AbortSignal};
type SnapshotState={requestKey:string;jobId?:string;phase:'pending'|'unconfirmed'|'failed'|'ready'};
const hash=/^[a-f0-9]{64}$/u;

export function CadWallSnapshotControl(props:Props){
  const {projectId,file,pins}=props;
  const lifetime=useAuthOperationLifetime();
  const auth=lifetime?.capture();
  const key=JSON.stringify([projectId,file.resourceId,file.fileId,file.sha256,pins]);
  if(!auth?.isCurrent())return null;
  return <CadWallSnapshotRequest key={key} {...props} auth={auth}/>;
}

function CadWallSnapshotRequest({projectId,file,pins,scopeSignal,auth}:Props&{auth:AuthOperationLease}){
  const {locale}=useI18n(),zh=locale.startsWith('zh');
  const [state,setState]=useState<SnapshotState>();
  const [copied,setCopied]=useState(false);
  const active=useRef<AbortController>();
  const authSignal=auth.signal;
  useLayoutEffect(()=>{
    setState(undefined);
    setCopied(false);
    const stop=()=>{active.current?.abort();active.current=undefined;};
    const clear=()=>{stop();setState(undefined);setCopied(false);};
    authSignal.addEventListener('abort',clear,{once:true});
    scopeSignal.addEventListener('abort',clear,{once:true});
    return ()=>{stop();authSignal.removeEventListener('abort',clear);scopeSignal.removeEventListener('abort',clear);};
  },[authSignal,scopeSignal]);

  async function generate(){
    if(active.current||!auth.isCurrent()||scopeSignal.aborted)return;
    const controller=new AbortController();
    active.current=controller;
    const signal=AbortSignal.any([controller.signal,authSignal,scopeSignal,AbortSignal.timeout(10*60_000)]);
    const current=()=>active.current===controller&&auth.isCurrent()&&!scopeSignal.aborted&&!controller.signal.aborted;
    const requestKey=state?.phase==='unconfirmed'?state.requestKey:crypto.randomUUID();
    let jobId=state?.phase==='unconfirmed'?state.jobId:undefined;
    setState({requestKey,jobId,phase:'pending'});
    const client=createPlatformMcpClient(projectId);
    const options={signal,resourceId:file.resourceId,resourceType:'upload-files' as const};
    try{
      let result=jobId?await client.call('platform.cad.jobs.get.v1',{...pins,jobId},options):await client.call('platform.cad.jobs.execute.v1',{
        ...pins,fileId:file.fileId,sourceSha256:file.sha256,action:'table_snapshot',table:'building_wall_objects',idempotencyKey:requestKey
      },options);
      let previous:ReturnType<typeof readBuild>|undefined;
      let delay=1000;
      while(current()){
        signal.throwIfAborted();
        const envelope=record(result);
        if(!jobId&&envelope.phase!=='admitted')throw Error('Wall snapshot admission is unconfirmed.');
        const build=readBuild(envelope.build,{projectId,file,pins,jobId},previous);
        jobId=build.jobId;
        if(!['queued','running','cancel_requested'].includes(build.status)){
          setState({requestKey,jobId,phase:build.status==='completed'?'ready':'failed'});
          return;
        }
        await pause(delay,signal);
        delay=previous?.status===build.status?Math.min(delay*2,5000):1000;
        previous=build;
        result=await client.call('platform.cad.jobs.get.v1',{...pins,jobId},options);
      }
    }catch{
      if(current())setState({requestKey,jobId,phase:'unconfirmed'});
    }finally{
      if(active.current===controller)active.current=undefined;
      await client.dispose();
    }
  }

  if(!auth.isCurrent()||scopeSignal.aborted)return null;
  const reference=state?.phase==='ready'&&state.jobId
    ?formatCadWallSnapshotReference({projectId,resourceId:file.resourceId,jobId:state.jobId}):undefined;
  const referenceLabel=zh?'墙线复核快照引用':'Wall review snapshot reference';
  return <section aria-label={zh?'墙线复核快照':'Wall review snapshot'}>
    {state?.phase!=='ready'&&state?.phase!=='failed'?<Button small icon="layers" loading={state?.phase==='pending'}
      text={state?.phase==='unconfirmed'?(zh?'核实快照任务':'Check snapshot job'):(zh?'生成全图墙线复核快照':'Create drawing-wide wall review snapshot')}
      onClick={()=>void generate()}/>:null}
    {state?.phase==='pending'?<p role="status">{zh?'正在准备墙线复核快照。':'Preparing the wall review snapshot.'}</p>:null}
    {reference?<><p role="status">{zh?'快照已生成。可在事态感知中新建监控，并用引用查找这份快照。':'Snapshot ready. Use its reference to find it when creating a Situation Awareness monitor.'}</p>
      <InputGroup small readOnly aria-label={referenceLabel} value={reference} onFocus={event=>event.currentTarget.select()}
        rightElement={typeof navigator.clipboard?.writeText==='function'?<Button small minimal icon={copied?'tick':'duplicate'}
          aria-label={copied?(zh?'已复制':'Copied'):(zh?'复制快照引用':'Copy snapshot reference')} onClick={async()=>{
            if(!auth.isCurrent()||scopeSignal.aborted)return;
            try{await navigator.clipboard.writeText(reference);if(auth.isCurrent()&&!scopeSignal.aborted)setCopied(true);}catch{/* The text remains selectable. */}
          }}/>:undefined}/>
    </>:null}
    {state?.phase==='failed'?<p role="status">{zh?'本次任务未生成可用的墙线复核快照。任务编号':'This job did not produce a usable wall review snapshot. Job ID'} <code>{state.jobId}</code></p>:null}
    {state?.phase==='unconfirmed'?<p role="status">{zh?'暂未确认快照结果，可核实原任务。':'Snapshot result is unconfirmed. Check the original job.'}</p>:null}
  </section>;
}

function record(value:unknown):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid wall snapshot receipt.');
  return value as Record<string,unknown>;
}

type WallBuild={jobId:string;status:string;revision:number;attempt:number;createdAt:string};
function readBuild(value:unknown,{projectId,file,pins,jobId}:Pick<Props,'projectId'|'file'|'pins'>&{jobId?:string},previous?:WallBuild):WallBuild{
  const build=record(value),source=record(build.source),accepted=readCadQuantityPins(source);
  if(build.action!=='table_snapshot'||typeof build.jobId!=='string'||!hash.test(build.jobId)||jobId&&build.jobId!==jobId||
    typeof build.status!=='string'||!['queued','running','cancel_requested','canceled','failed','interrupted','completed'].includes(build.status)||
    !Number.isSafeInteger(build.revision)||Number(build.revision)<1||!Number.isSafeInteger(build.attempt)||Number(build.attempt)<1||
    typeof build.createdAt!=='string'||!Number.isFinite(Date.parse(build.createdAt))||
    source.projectId!==projectId||source.resourceType!=='upload-files'||source.resourceId!==file.resourceId||source.fileId!==file.fileId||source.sourceSha256!==file.sha256||
    accepted.expectedCatalogSha256!==pins.expectedCatalogSha256||accepted.expectedUnitPolicySha256!==pins.expectedUnitPolicySha256||accepted.expectedEngineRevision!==pins.expectedEngineRevision||
    previous&&(build.attempt!==previous.attempt||build.createdAt!==previous.createdAt||Number(build.revision)<previous.revision||previous.status==='running'&&build.status==='queued'))throw Error('Wall snapshot source or job identity changed.');
  if(build.status==='completed'){
    const result=record(build.result);
    if(build.engineStopConfirmed!==true||result.mediaType!=='application/json'||typeof result.sha256!=='string'||!hash.test(result.sha256)||
      !Number.isSafeInteger(result.sizeBytes)||Number(result.sizeBytes)<1||Number(result.sizeBytes)>32*1024*1024)throw Error('Wall snapshot artifact is unconfirmed.');
  }
  return {jobId:build.jobId,status:build.status,revision:Number(build.revision),attempt:Number(build.attempt),createdAt:build.createdAt};
}

function pause(ms:number,signal:AbortSignal){
  return new Promise<void>((resolve,reject)=>{
    signal.throwIfAborted();
    const abort=()=>{clearTimeout(timer);reject(signal.reason);};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);
    signal.addEventListener('abort',abort,{once:true});
  });
}
