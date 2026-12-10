import {randomUUID} from "node:crypto";
import type {DrawingDocumentEngine} from "@foundry-platform/drawing-document-engine";
import type {PlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import type {NativeOperationCredentialAuthority} from "../operations/platform_operation_native_credential.js";
import {platformOperationAuthorityDigest as hash} from "../operations/platform_operation_project_authority.js";
import type {ResolvedPlatformTenantScope} from "../tenancy/platform_tenant_scope.js";
import {type DrawingDocumentServiceOptions,type DrawingJobRecord} from "./drawing_document_contract.js";
import {drawingAuthority,drawingSource,drawingError} from "./drawing_document_source.js";
import {executeDrawing} from "./drawing_document_execution.js";
import type {DrawingStore} from "./drawing_document_store.js";
import {drawingWorkerContext,drawingTaskImmutableFingerprint} from "./drawing_document_task_authority.js";
export {drawingCredentialBinding,drawingWorkerContext} from "./drawing_document_task_authority.js";

export function createDrawingWorker(options:DrawingDocumentServiceOptions,store:DrawingStore,credentials:NativeOperationCredentialAuthority,engine:DrawingDocumentEngine,blobStore:PlatformBlobStore) {
  const now=options.now??Date.now,leaseMs=options.leaseMs??60_000,maxJobs=options.maxJobsPerTick??1;
  if(!Number.isSafeInteger(leaseMs)||leaseMs<10||leaseMs>600_000||!Number.isInteger(maxJobs)||maxJobs<1||maxJobs>10)return drawingError("Invalid drawing worker limits.",503);
  const key=(tenant:ResolvedPlatformTenantScope)=>`${tenant.organizationId}\0${tenant.spaceId}`,supported=new Set((options.supportedTenants??[]).map(key));
  const tenants=new Map<string,ResolvedPlatformTenantScope>(),active=new Set<Promise<void>>(),controllers=new Map<string,AbortController>();
  let timer:ReturnType<typeof setInterval>|undefined,stopping=false;
  function supportedTenant(tenant:ResolvedPlatformTenantScope){return Boolean(tenant.organizationId&&tenant.spaceId&&supported.has(key(tenant)));}
  function requireAdmission(tenant:ResolvedPlatformTenantScope){if(stopping||!supportedTenant(tenant)||options.dispatchMode!=="manual"&&(!timer||!tenants.has(key(tenant))))return drawingError("Drawing dispatch is unavailable for this host tenant.",503);}
  async function run(row:DrawingJobRecord,tenant:ResolvedPlatformTenantScope) {
    const lease={id:randomUUID(),expiresAt:now()+leaseMs};
    const claimed=await store.update(row,"running",{...row.body,lease,nativeClosed:false});if(!claimed)return;
    const immutable=drawingTaskImmutableFingerprint(claimed),controller=new AbortController();
    controllers.set(row.executionId,controller);let dispatched=false;
    function check(current:DrawingJobRecord,allowCancel=false) {
      if(!["running",...(allowCancel?["cancel_requested"]:[])].includes(current.status)||current.body.lease?.id!==lease.id
        ||current.body.lease.expiresAt<=now()||drawingTaskImmutableFingerprint(current)!==immutable)
        return drawingError("Drawing execution lost its live lease or admitted identity.",409);
    }
    async function owned(allowCancel=false,ignoreAbort=false) {
      if(!ignoreAbort)controller.signal.throwIfAborted();
      const current=await store.get(tenant,row.executionId);check(current,allowCancel);return current;
    }
    async function fence(allowCancel=false,ignoreAbort=false) {
      const current=await owned(allowCancel,ignoreAbort);
      const context=await drawingWorkerContext(options,credentials,current,current.body.version===4&&allowCancel&&current.status==="cancel_requested"?"control":"write");await drawingAuthority(options,context,true);
      const source=await drawingSource(options,context,current.body.request,current.body.request);
      if(hash(source.seal)!==hash(current.body.source))return drawingError("Drawing source binding changed.",409);
      // Credentials, physical files and source snapshots all perform IO. Ownership must still be live after them.
      await owned(allowCancel,ignoreAbort);return context;
    }
    async function confirmNativeClosed() {
      // The engine invokes this only after actual child close, including aborted children. Ignore only local abort;
      // exact lease, admitted identity, original credential and current source remain mandatory.
      for(let tries=0;tries<3;tries++){
        await fence(true,true);const current=await owned(true,true);
        if(await store.update(current,current.status,{...current.body,nativeClosed:true},()=>check(current,true)))return;
      }
      return drawingError("Drawing child-close receipt changed before commit.",409);
    }
    let renewal:Promise<void>|undefined;
    const heartbeat=setInterval(()=>{if(renewal||stopping)return;renewal=(async()=>{
      const before=await owned(true);
      if(before.status==="cancel_requested"){clearInterval(heartbeat);controller.abort(new Error("Drawing cancellation requested"));return;}
      await fence();const current=await owned();if(stopping)return;
      await store.update(current,"running",{...current.body,lease:{id:lease.id,expiresAt:now()+leaseMs}},()=>check(current));
    })().catch(error=>{clearInterval(heartbeat);controller.abort(error);}).finally(()=>{renewal=undefined;});},Math.max(1,Math.min(1000,Math.floor(leaseMs/3))));
    heartbeat.unref();
    try {
      const context=await fence();dispatched=true;
      const result=await executeDrawing(options,engine,blobStore,claimed.body,context,async()=>{await fence();},controller.signal,confirmNativeClosed);
      clearInterval(heartbeat);await renewal;
      let saved:DrawingJobRecord|null=null;
      for(let tries=0;tries<3&&!saved;tries++){
        await fence();const current=await owned();
        if(current.body.nativeClosed!==true)return drawingError("Drawing engine did not provide its actual close receipt.",409);
        const {lease:_lease,...body}=current.body;
        saved=await store.update(current,"completed",{...body,...result,nativeClosed:true},()=>check(current));
      }
      if(!saved)return drawingError("Drawing completion receipt changed.",409);
      const current=await drawingWorkerContext(options,credentials,saved);await drawingSource(options,current,saved.body.request,saved.body.request);
    }catch {
      clearInterval(heartbeat);await renewal;
      for(let tries=0;tries<3;tries++) {
        // Expired, displaced and already terminal records belong to their current owner/reaper, never this catch.
        let current:DrawingJobRecord;try{current=await owned(true,true);}catch{break;}
        const closed=!dispatched||current.body.nativeClosed===true;
        const status=current.status==="cancel_requested"&&closed?"canceled":closed?"failed":"interrupted";
        const {lease:_lease,...body}=current.body;
        if(await store.update(current,status,{...body,nativeClosed:closed,error:closed?"authority_unavailable":"unknown_outcome"},()=>check(current,true)))break;
      }
    }finally{clearInterval(heartbeat);await renewal;controllers.delete(row.executionId);}
  }
  async function drain(tenant:ResolvedPlatformTenantScope) {
    if(stopping)return 0;if(!supportedTenant(tenant))return drawingError("Drawing worker tenant is not configured.",503);await store.register(tenant);
    for(const status of ["running","cancel_requested"])for(const row of (await store.list(tenant,status)).executions)if(row.body.lease&&row.body.lease.expiresAt<=now()){
      const closed=row.body.nativeClosed===true,{lease:_lease,...body}=row.body;
      await store.update(row,closed?(row.status==="cancel_requested"?"canceled":"failed"):"interrupted",{...body,nativeClosed:closed,error:closed?"authority_unavailable":"unknown_outcome"},()=>{
        if(!row.body.lease||row.body.lease.expiresAt>now())return drawingError("Drawing lease is no longer expired.",409);
      });
    }
    const page=await store.list(tenant,"queued");let count=0;
    for(const row of page.executions.slice(0,maxJobs)){if(stopping)break;const promise=run(row,tenant);active.add(promise);void promise.then(()=>active.delete(promise),()=>active.delete(promise));await promise;count++;}return count;
  }
  return {requireAdmission,drain,requestCancellation:(id:string)=>controllers.get(id)?.abort(new Error("Drawing cancellation requested")),
    start(input:{tenants:readonly ResolvedPlatformTenantScope[];pollIntervalMs?:number}) {
      if(timer)return;if(stopping)return drawingError("Drawing worker is stopped.",503);
      const interval=input.pollIntervalMs??1000;if(!Number.isInteger(interval)||interval<10||interval>60000||input.tenants.some(tenant=>!supportedTenant(tenant)))return drawingError("Invalid drawing host scheduling configuration.",503);
      for(const tenant of input.tenants)tenants.set(key(tenant),{...tenant});let polling=false;
      timer=setInterval(()=>{if(polling)return;polling=true;void(async()=>{for(const tenant of tenants.values())await drain(tenant);})().catch(()=>undefined).finally(()=>{polling=false;});},interval);timer.unref();
    },
    async stop(){stopping=true;if(timer)clearInterval(timer);timer=undefined;for(const controller of controllers.values())controller.abort();await Promise.allSettled([...active]);}
  };
}
