import {randomUUID,createHash} from "node:crypto";
import type {PlatformPersistenceService} from "../../../core/persistence/platform_persistence_service.js";
import {FreeApplicationTaskError as HttpRouteError} from "../tasks/free_application_task_error.js";
import {platformSystemTenantScope} from "../../tenancy/platform_tenant_scope.js";
import type {FreeApplicationJob,FreeApplicationJobScope} from "./free_application_job_contract.js";
import {canonicalApplicationJson} from "../runtime/free_application_json.js";
export type {FreeApplicationJob,FreeApplicationJobScope} from "./free_application_job_contract.js";
type Queue={scope:FreeApplicationJobScope;jobs:FreeApplicationJob[]};
type JobInput=Omit<FreeApplicationJob,"schemaVersion"|"jobId"|"requestDigest"|"status"|"stage"|"currentStepId"|"attempts"|"createdAt"|"updatedAt"|"resultRefs"|"error"|"cancellationRequestedAt"|"cancellationCompletedAt"|"nativeAdmission"|"currentOperationBinding"|"executionSafety">;
const requestInput=(value:JobInput)=>({idempotencyKey:value.idempotencyKey,title:value.title,sources:value.sources,steps:value.steps,metadata:value.metadata,
  applicationVersion:value.applicationVersion,applicationArtifactSha256:value.applicationArtifactSha256,agentId:value.agentId,agentResourceId:value.agentResourceId,agentVersion:value.agentVersion,
  ...(value.applicationAuthorityFingerprint?{applicationAuthorityFingerprint:value.applicationAuthorityFingerprint}:{}),
  ...(value.operationBinding?{operationBinding:{operation:value.operationBinding.operation}}:{})});
export type FreeApplicationJobUpdate=(patch:Partial<Pick<FreeApplicationJob,"currentStepId"|"resultRefs"|"executionSafety">>)=>Promise<void>;
const active=(job:FreeApplicationJob)=>job.status==="queued"||job.status==="running",time=(job?:Pick<FreeApplicationJob,"createdAt"|"updatedAt">)=>new Date(Math.max(Date.now(),Date.parse(job?.createdAt??"")||0,Date.parse(job?.updatedAt??"")||0)).toISOString();

/** Generic application execution receipts contain inputs and references, never business-specific tool results. */
export function createFreeApplicationJobQueue(options:{persistence:PlatformPersistenceService;namespace:string;
  perform:(scope:FreeApplicationJobScope,job:FreeApplicationJob,update:FreeApplicationJobUpdate,signal:AbortSignal)=>Promise<void>;
  authorize?:(scope:FreeApplicationJobScope,job:FreeApplicationJob)=>Promise<unknown>}){
  const {persistence,namespace}=options,store=persistence.freeApplicationAnalysis;
  if(!persistence.withAdvisoryLock||!store)throw new HttpRouteError("durable application task persistence is unavailable",503);
  const pending=new Map<string,FreeApplicationJobScope>();let pumping=false,timer:ReturnType<typeof setTimeout>|undefined;
  const executions=new Map<string,{attempt:number;controller:AbortController}>();
  let recoveryTimer:ReturnType<typeof setTimeout>|undefined,recovering=false,started=false,disposed=false;
  const identity=(scope:FreeApplicationJobScope)=>JSON.stringify([namespace,scope.organizationId,scope.spaceId,scope.projectId,scope.applicationResourceId,scope.actor]);
  const executionIdentity=(scope:FreeApplicationJobScope,jobId:string)=>JSON.stringify([identity(scope),jobId]);
  async function read(scope:FreeApplicationJobScope):Promise<Queue>{
    const queue=await store!.readQueue(namespace,scope);
    if(queue&&(["organizationId","spaceId","actor","projectId","applicationResourceId"] as const).some(field=>queue.scope[field]!==scope[field]))throw new HttpRouteError("application task scope changed",409);
    return queue??{scope,jobs:[]};
  }
  async function change<T>(scope:FreeApplicationJobScope,apply:(queue:Queue)=>T|Promise<T>):Promise<T>{
    return persistence.withAdvisoryLock!(`free-application-task-queue:${identity(scope)}`,async()=>{
      const queue=await read(scope),result=await apply(queue),sort=(a:FreeApplicationJob,b:FreeApplicationJob)=>a.createdAt.localeCompare(b.createdAt)||a.jobId.localeCompare(b.jobId);
      queue.jobs=[...queue.jobs.filter(active),...queue.jobs.filter(job=>!active(job)).sort(sort).slice(-40)].sort(sort);
      while(Buffer.byteLength(JSON.stringify(queue))>120*1024){const oldest=queue.jobs.findIndex(job=>!active(job));if(oldest<0)throw new HttpRouteError("application task metadata limit exceeded",413);queue.jobs.splice(oldest,1);}
      await store!.saveQueue(namespace,queue);return result;
    });
  }
  function schedule(){if(disposed||timer||pumping||!pending.size)return;timer=setTimeout(()=>{timer=undefined;void pump().catch(()=>schedule());},50);timer.unref?.();}
  async function recover(){
    if(recovering||disposed)return;recovering=true;
    try{const tenants=[platformSystemTenantScope(),...await store!.listTenantScopes(namespace)],unique=new Map(tenants.map(tenant=>[JSON.stringify(tenant),tenant]));
      for(const tenant of unique.values())for(const scope of await store!.listPendingScopes(namespace,tenant)){if(disposed)return;pending.set(identity(scope),scope);}schedule();
    }finally{recovering=false;}
  }
  function recoveryTick(){if(disposed)return;void recover().catch(error=>console.warn("Free application task recovery unavailable",error instanceof Error?error.name:"Unknown error"))
    .finally(()=>{if(started&&!disposed){recoveryTimer=setTimeout(recoveryTick,10000);recoveryTimer.unref?.();}});}
  async function performAttempt(scope:FreeApplicationJobScope,current:FreeApplicationJob){
    // attempts is the durable generation, guarded by the existing queue/worker advisory locks.
    const attempt=current.attempts,key=executionIdentity(scope,current.jobId),controller=new AbortController(),signal=controller.signal;
    const execution={attempt,controller};executions.set(key,execution);
    let polling=true,pollTimer:ReturnType<typeof setTimeout>|undefined;
    const abort=(message:string)=>controller.abort(new HttpRouteError(message,409));
    async function observe(){
      if(signal.aborted)return;
      try{const value=(await read(scope)).jobs.find(value=>value.jobId===current.jobId);
        if(!value||value.status!=="running"||value.attempts!==attempt)abort("application task execution changed");
        else if(value.cancellationRequestedAt)abort("application task cancellation requested");
      }catch{abort("application task execution state is unavailable");}
    }
    function poll(){pollTimer=setTimeout(()=>{pollTimer=undefined;void observe().finally(()=>{if(polling&&!signal.aborted)poll();});},250);pollTimer.unref?.();}
    const update:FreeApplicationJobUpdate=async patch=>{
      signal.throwIfAborted();
      const saved=await change(scope,async queue=>{const value=queue.jobs.find(value=>value.jobId===current.jobId);
        if(!value||value.status!=="running"||value.attempts!==attempt||value.cancellationRequestedAt){
          abort(value?.cancellationRequestedAt?"application task cancellation requested":"application task execution changed");signal.throwIfAborted();
        }
        await options.authorize?.(scope,value!);
        Object.assign(value!,structuredClone(patch),{updatedAt:time(value)});return structuredClone(value!);
      });
      Object.assign(current,saved);
    };
    try{
      // A cancellation can be committed between claiming the job and registering its local controller.
      await observe();signal.throwIfAborted();poll();
      if(attempt>3)throw new HttpRouteError("application task recovery limit reached",409);
      // Await the tool lifecycle itself: a rejected cancellation must not release the worker lease before child close.
      await options.perform(scope,current,update,signal);signal.throwIfAborted();
      await change(scope,async queue=>{const value=queue.jobs.find(value=>value.jobId===current.jobId);
        if(!value||value.status!=="running"||value.attempts!==attempt)return;
        if(!value.cancellationRequestedAt){signal.throwIfAborted();await options.authorize?.(scope,value);}
        if(value.cancellationRequestedAt&&value.schemaVersion===2&&["dispatching","unknown"].includes(value.executionSafety??""))Object.assign(value,{status:"failed",stage:"completed",executionSafety:"unknown",currentStepId:undefined,updatedAt:time(value),error:"application task stopped with unknown tool effects"});
        else if(value.cancellationRequestedAt){const stoppedAt=time(value);Object.assign(value,{status:"canceled",stage:"completed",currentStepId:undefined,cancellationCompletedAt:stoppedAt,updatedAt:stoppedAt,error:undefined});}
        else Object.assign(value,{status:"completed",stage:"completed",currentStepId:undefined,updatedAt:time(value),error:undefined});
      });
    }catch(error){
      const message=error instanceof Error?error.message:"Application task failed";
      await change(scope,async queue=>{const value=queue.jobs.find(value=>value.jobId===current.jobId);
        if(!value||value.status!=="running"||value.attempts!==attempt)return;
        if(value.cancellationRequestedAt&&value.schemaVersion===2&&["dispatching","unknown"].includes(value.executionSafety??""))Object.assign(value,{status:"failed",stage:"completed",executionSafety:"unknown",currentStepId:undefined,updatedAt:time(value),error:"application task stopped with unknown tool effects"});
        else if(value.cancellationRequestedAt){const stoppedAt=time(value);Object.assign(value,{status:"canceled",stage:"completed",currentStepId:undefined,cancellationCompletedAt:stoppedAt,updatedAt:stoppedAt,error:undefined});}
        else Object.assign(value,{status:"failed",...(value.executionSafety==="dispatching"?{executionSafety:"unknown"}:{}),updatedAt:time(value),error:message.slice(0,1000)});
      });
    }finally{polling=false;if(pollTimer)clearTimeout(pollTimer);if(executions.get(key)===execution)executions.delete(key);}
  }
  async function pump(){
    if(pumping||disposed)return;pumping=true;
    try{for(const [id,scope] of pending){
      const job=(await read(scope)).jobs.find(active);if(!job){pending.delete(id);continue;}
      try{await persistence.withAdvisoryLock!(`free-application-task-worker:${namespace}`,async()=>{
        const current=(await read(scope)).jobs.find(value=>value.jobId===job.jobId);if(!current||!active(current))return;
        const claimed=await change(scope,async queue=>{const value=queue.jobs.find(value=>value.jobId===job.jobId);
          if(!value||!active(value))return false;
          if(value.cancellationRequestedAt){
            const stoppedAt=time(value);
            if(value.schemaVersion===2&&value.status==="running"&&value.executionSafety!=="not_started") {
              delete value.cancellationCompletedAt;
              Object.assign(value,{status:"failed",stage:"completed",currentStepId:undefined,executionSafety:"unknown",updatedAt:stoppedAt,error:"application task interrupted with unknown tool effects"});
            } else Object.assign(value,{status:"canceled",stage:"completed",currentStepId:undefined,cancellationCompletedAt:stoppedAt,updatedAt:stoppedAt,error:undefined});
            return false;
          }
          if(options.authorize){
            try {await options.authorize(scope,value);} catch {Object.assign(value,{status:"failed",stage:"completed",error:"application task original authority is unavailable",updatedAt:time(value)});return false;}
            if(value.status==="running"&&value.executionSafety!=="not_started"){Object.assign(value,{status:"failed",stage:"completed",executionSafety:"unknown",error:"application task interrupted with unknown tool effects",updatedAt:time(value)});return false;}
          }
          value.status="running";value.stage="running";if(value.schemaVersion!==2)value.attempts+=1;value.updatedAt=time(value);Object.assign(current,value);return true;
        });
        if(claimed)await performAttempt(scope,current);
      },{timeoutMs:500});}catch(error){if(!(error instanceof Error)||!("code" in error)||!String(error.code).startsWith("PERSISTENCE_ADVISORY_LOCK_"))throw error;}
    }}finally{pumping=false;if(!disposed&&pending.size&&!timer){timer=setTimeout(()=>{timer=undefined;void pump().catch(()=>schedule());},1000);timer.unref?.();}}
  }
  return {
    start(){if(started||disposed)return;started=true;recoveryTick();},recover,
    async enqueue(scope:FreeApplicationJobScope,input:JobInput,prepare?:(job:FreeApplicationJob)=>Promise<FreeApplicationJob>,authorizeExisting?:(job:FreeApplicationJob)=>Promise<unknown>){
      const content=canonicalApplicationJson(requestInput(input)),requestDigest=createHash("sha256").update(content).digest("hex");
      const job=await change(scope,async queue=>{const old=queue.jobs.find(job=>job.idempotencyKey===input.idempotencyKey);
        if(old){if(canonicalApplicationJson(requestInput(old))!==content)throw new HttpRouteError("application task idempotency key was reused with different input",409);await authorizeExisting?.(old);return structuredClone(old);}
        if(queue.jobs.filter(active).length>=8)throw new HttpRouteError("finish existing application tasks before adding more",429);
        const createdAt=new Date(Math.max(Date.now(),...queue.jobs.map(job=>Date.parse(job.createdAt)+1))).toISOString();
        const job:FreeApplicationJob={...input,schemaVersion:1,requestDigest,jobId:randomUUID(),status:"queued",stage:"queued",attempts:0,createdAt,updatedAt:createdAt,resultRefs:[]};if(prepare){job.attempts=1;job.executionSafety="not_started";await prepare(job);}queue.jobs.push(job);return structuredClone(job);
      });pending.set(identity(scope),scope);schedule();return job;
    },
    async list(scope:FreeApplicationJobScope){return (await read(scope)).jobs.map(job=>structuredClone(job)).reverse();},
    async findByKey(scope:FreeApplicationJobScope,key:string){return (await read(scope)).jobs.find(job=>job.idempotencyKey===key)??null;},
    async get(scope:FreeApplicationJobScope,id:string){return (await read(scope)).jobs.find(job=>job.jobId===id)??null;},
    async retry(scope:FreeApplicationJobScope,id:string,admission?:Pick<FreeApplicationJob,"operationBinding"|"applicationAuthorityFingerprint">,prepare?:(job:FreeApplicationJob)=>Promise<FreeApplicationJob>,beforeRetry?:(job:FreeApplicationJob)=>Promise<unknown>){
      const job=await change(scope,async queue=>{const value=queue.jobs.find(job=>job.jobId===id);
        if(!value)throw new HttpRouteError("application task not found",404);
        await beforeRetry?.(value);
        if(value.status!=="failed"||value.attempts>=3||value.schemaVersion===2&&value.executionSafety!=="not_started")throw new HttpRouteError("application task cannot be retried",409);
        if(value.operationBinding&&admission?.operationBinding&&canonicalApplicationJson(value.operationBinding.operation)!==canonicalApplicationJson(admission.operationBinding.operation)
          ||value.applicationAuthorityFingerprint&&admission?.applicationAuthorityFingerprint&&value.applicationAuthorityFingerprint!==admission.applicationAuthorityFingerprint)throw new HttpRouteError("application task admission changed",409);
        if(!value.operationBinding&&admission?.operationBinding)value.operationBinding=structuredClone(admission.operationBinding);
        if(!value.applicationAuthorityFingerprint&&admission?.applicationAuthorityFingerprint)value.applicationAuthorityFingerprint=admission.applicationAuthorityFingerprint;
        value.requestDigest=createHash("sha256").update(canonicalApplicationJson(requestInput(value))).digest("hex");
        if(value.schemaVersion===2){if(!prepare)throw new HttpRouteError("application task retry requires its original credential",403);value.attempts+=1;await prepare(value);}
        Object.assign(value,{status:"queued",stage:"queued",updatedAt:time(value),error:undefined});return structuredClone(value);
      });pending.set(identity(scope),scope);schedule();return job;
    },
    async cancel(scope:FreeApplicationJobScope,id:string,authorize?:(job:FreeApplicationJob)=>Promise<unknown>){const job=await change(scope,async queue=>{const value=queue.jobs.find(job=>job.jobId===id);
      if(!value)throw new HttpRouteError("application task not found",404);
      await authorize?.(value);
      if(value.status==="canceled"||value.status==="running"&&value.cancellationRequestedAt)return structuredClone(value);
      if(!active(value))throw new HttpRouteError("application task cannot be canceled",409);
      const canceledAt=time(value);value.cancellationRequestedAt=canceledAt;value.updatedAt=canceledAt;
      if(value.status==="queued")Object.assign(value,{status:"canceled",stage:"completed",cancellationCompletedAt:canceledAt,error:undefined});return structuredClone(value);
    });
      const execution=executions.get(executionIdentity(scope,id));
      if(job.status==="running"&&execution?.attempt===job.attempts)execution.controller.abort(new HttpRouteError("application task cancellation requested",409));
      if(active(job)){pending.set(identity(scope),scope);schedule();}return job;
    },
    async drain(){if(timer){clearTimeout(timer);timer=undefined;}await pump();},
    dispose(){disposed=true;if(timer)clearTimeout(timer);if(recoveryTimer)clearTimeout(recoveryTimer);timer=undefined;recoveryTimer=undefined;pending.clear();}
  };
}
