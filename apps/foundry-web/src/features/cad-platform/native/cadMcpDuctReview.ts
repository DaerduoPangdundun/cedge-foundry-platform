import {CAD_HVAC_REVIEW_TABLE,cadDuctReviewResponseSchema,type CadDuctReviewRequest,
  type CadDuctReviewCalculation,type CadDuctReviewPage,type CadDuctReviewSegment} from '#shared/agents';
import type {PlatformMcpClient} from '../../../shared/platform-mcp';
import type {CadCompleteQuantitySource} from './cadMcpCompleteQuantityExport';

const hash=/^[a-f0-9]{64}$/u;
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const sameSegment=(a:CadDuctReviewSegment,b:CadDuctReviewSegment)=>JSON.stringify(a)===JSON.stringify(b);

type ReviewTask={requestKey:string;submitting:boolean;jobId?:string;snapshotSha256?:string};
const tasksByAuthorization=new WeakMap<AbortSignal,Map<string,ReviewTask>>();

function pause(ms:number,signal:AbortSignal){
  signal.throwIfAborted();
  return new Promise<void>((resolve,reject)=>{
    const abort=()=>{clearTimeout(timer);reject(signal.reason);};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);
    signal.addEventListener('abort',abort,{once:true});
  });
}

export function createCadMcpDuctReview(client:Pick<PlatformMcpClient,'call'>,source:CadCompleteQuantitySource,authorization:AbortSignal){
  const {projectId,resourceId,resourceType,fileId,sourceSha256,...pins}=source;
  const key=JSON.stringify([projectId,resourceType,resourceId,fileId,sourceSha256,
    pins.expectedCatalogSha256,pins.expectedUnitPolicySha256,pins.expectedEngineRevision]);
  let tasks=tasksByAuthorization.get(authorization);
  if(!tasks){tasks=new Map();tasksByAuthorization.set(authorization,tasks);}
  const reviews=tasks;
  let completed=false;
  const call=(op:string,args:Record<string,unknown>,signal:AbortSignal)=>{
    authorization.throwIfAborted();
    signal.throwIfAborted();
    return client.call<unknown>(op,{...pins,...args},{signal,resourceId,resourceType});
  };
  const validateJob=(job:unknown,expected?:string)=>{
    if(!record(job)||job.action!=='table_snapshot'||typeof job.jobId!=='string'||!hash.test(job.jobId)||
       expected!==undefined&&job.jobId!==expected||!record(job.source))throw Error('Invalid HVAC takeoff task receipt.');
    const s=job.source;
    if(s.projectId!==projectId||s.resourceId!==resourceId||s.resourceType!==resourceType||s.fileId!==fileId||
      s.sourceSha256!==sourceSha256||s.catalogSha256!==pins.expectedCatalogSha256||s.unitPolicySha256!==pins.expectedUnitPolicySha256||
      !record(s.engine)||s.engine.revision!==pins.expectedEngineRevision)throw Error('The HVAC result belongs to a different source.');
    return {id:job.jobId,status:job.status};
  };
  async function result(request:CadDuctReviewRequest,signal:AbortSignal){
    const jobId=reviews.get(key)?.jobId;
    if(!jobId||!completed)throw Error('The HVAC takeoff is not ready.');
    const response=await call('platform.cad.jobs.result.v1',{jobId,fileId,sourceSha256,ductReview:request},signal);signal.throwIfAborted();
    authorization.throwIfAborted();
    if(!record(response)||validateJob(response.job,jobId).status!=='completed')throw Error('The HVAC task is not complete.');
    const value=cadDuctReviewResponseSchema.parse(response.ductReview);
    if(value.sourceSha256!==sourceSha256||request.action!==value.action||
      request.expectedSnapshotSha256!==undefined&&value.snapshotSha256!==request.expectedSnapshotSha256)
      throw Error('The HVAC review no longer matches this drawing and snapshot.');
    return value;
  }
  async function page(offset:number,signal:AbortSignal,prior?:CadDuctReviewPage){
    const task=reviews.get(key),snapshotSha256=prior?.snapshotSha256??task?.snapshotSha256;
    const value=await result({action:'list',offset,...(snapshotSha256?{expectedSnapshotSha256:snapshotSha256}:{})},signal);
    if(value.action!=='list'||value.offset!==offset||offset+value.rows.length>value.totalRows||
      (offset+value.rows.length<value.totalRows?value.nextOffset!==offset+value.rows.length||!value.rows.length:value.nextOffset!==null)||
      new Set(value.rows.map(row=>row.centerlineHandle)).size!==value.rows.length||
      task?.snapshotSha256!==undefined&&value.snapshotSha256!==task.snapshotSha256||
      prior&&(value.totalRows!==prior.totalRows||value.omittedRows!==prior.omittedRows))throw Error('Invalid HVAC review page.');
    if(task)task.snapshotSha256=value.snapshotSha256;
    return value;
  }
  return {
    get canResume(){return reviews.has(key);},
    get admissionUnknown(){const task=reviews.get(key);return !!task&&!task.jobId;},
    async open(signal:AbortSignal){
      authorization.throwIfAborted();
      signal.throwIfAborted();
      let task=reviews.get(key);
      if(!task){task={requestKey:`hvac-duct-review-${crypto.randomUUID()}`,submitting:false};reviews.set(key,task);}
      if(!task.jobId){
        if(task.submitting)throw Error('The original HVAC admission is still in progress.');
        task.submitting=true;
        try{
          // An interrupted response can be retried with the original admission key.
          const response=await call('platform.cad.jobs.submit.v1',{fileId,sourceSha256,action:'table_snapshot',table:CAD_HVAC_REVIEW_TABLE,idempotencyKey:task.requestKey},signal);
          const job=validateJob(record(response)?response.build:undefined);
          authorization.throwIfAborted();
          task.jobId=job.id;completed=job.status==='completed';
        }finally{task.submitting=false;}
      }
      const jobId=task.jobId;
      for(let delay=600;!completed;delay=Math.min(delay*2,2500)){
        const response=await call('platform.cad.jobs.get.v1',{jobId},signal);signal.throwIfAborted();
        authorization.throwIfAborted();
        const job=validateJob(record(response)?response.build:undefined,jobId);
        if(job.status==='completed'){completed=true;break;}
        if(job.status!=='queued'&&job.status!=='running')throw Error('The HVAC takeoff task ended before delivering usable evidence.');
        await pause(delay,signal);
      }
      return page(0,signal);
    },
    page,
    async recalculate(prior:CadDuctReviewPage,segment:CadDuctReviewSegment,declaration:CadDuctReviewCalculation['declaration'],signal:AbortSignal){
      const value=await result({action:'recalculate',expectedSnapshotSha256:prior.snapshotSha256,
        centerlineHandle:segment.centerlineHandle,declaration},signal);
      if(value.action!=='recalculate'||!sameSegment(value.segment,segment)||value.declaration.widthMm!==declaration.widthMm||
        value.declaration.heightMm!==declaration.heightMm||value.declaration.basis!==declaration.basis)
        throw Error('The submitted duct review no longer matches this segment.');
      return value;
    },
  };
}
