import {randomUUID} from "node:crypto";
import {synthesizeAipSpeechArtifact} from "../../aip_control/aip_media_runtime.js";
import type {NativeOperationCredentialAuthority} from "../operations/platform_operation_native_credential.js";
import type {PlatformOperationContext} from "../operations/platform_operation_registry.js";
import type {ResolvedPlatformTenantScope} from "../tenancy/platform_tenant_scope.js";
import {mediaError, mediaModel, mediaProjectAuthority} from "./platform_media_authority.js";
import {type MediaJobRecord, type PlatformMediaServiceOptions} from "./platform_media_contract.js";
import type {MediaStore} from "./platform_media_store.js";
import {mediaCredentialBinding, mediaWorkerContext, mediaTaskImmutableFingerprint} from "./platform_media_job_authority.js";
export {mediaCredentialBinding, mediaWorkerContext} from "./platform_media_job_authority.js";

export function createMediaWorker(options: PlatformMediaServiceOptions, store: MediaStore, credentials: NativeOperationCredentialAuthority) {
  const now=options.now ?? Date.now, leaseMs=options.leaseMs ?? 120_000;
  if (!Number.isSafeInteger(leaseMs)||leaseMs<10||leaseMs>600_000) return mediaError("Invalid native media lease.",503);
  const active=new Set<Promise<void>>();
  const controllers=new Set<AbortController>();
  let timer: ReturnType<typeof setInterval>|undefined;
  let stopping=false;
  const supported=new Set((options.supportedTenants??[]).map(tenant=>`${tenant.organizationId}\0${tenant.spaceId}`));
  const maxJobs=options.maxJobsPerTick??1;
  if(!Number.isInteger(maxJobs)||maxJobs<1||maxJobs>10)return mediaError("Invalid native media batch bound.",503);
  const tenants=new Map<string,ResolvedPlatformTenantScope>();
  function supports(tenant:ResolvedPlatformTenantScope) {return Boolean(tenant.organizationId&&tenant.spaceId&&supported.has(`${tenant.organizationId}\0${tenant.spaceId}`));}
  function requireAdmission(tenant:ResolvedPlatformTenantScope) {
    if(stopping||!supports(tenant)||options.dispatchMode!=="manual"&&(!timer||!tenants.has(`${tenant.organizationId}\0${tenant.spaceId}`)))return mediaError("Media dispatch is unavailable for this host tenant.",503);
  }
  async function run(record: MediaJobRecord, tenant: ResolvedPlatformTenantScope) {
    const lease={id:randomUUID(),expiresAt:now()+leaseMs};
    const claimed=await store.update(record,"running",{...record.body,lease});
    if (!claimed) return;
    const immutable=mediaTaskImmutableFingerprint(claimed);
    const controller=new AbortController();controllers.add(controller);
    function check(current:MediaJobRecord, allowCancel=false) {
      if(!["running",...(allowCancel?["cancel_requested"]:[])].includes(current.status)
        ||current.body.lease?.id!==lease.id||current.body.lease.expiresAt<=now()
        ||mediaTaskImmutableFingerprint(current)!==immutable)return mediaError("Media execution lost its live lease or admitted identity.",409);
    }
    async function owned(allowCancel=false, ignoreAbort=false) {
      if(!ignoreAbort)controller.signal.throwIfAborted();
      const current=await store.get(tenant,record.executionId);check(current,allowCancel);return current;
    }
    async function fence(allowCancel=false):Promise<PlatformOperationContext> {
      const current=await owned(allowCancel);
      const context=await mediaWorkerContext(current,credentials,options.operations?.());
      await mediaProjectAuthority(options,context,true);
      await mediaModel(options,current.body.request,context);
      // All authority IO may outlive the lease. Re-read ownership after it, never just before it.
      await owned(allowCancel);return context;
    }
    async function setStopProof(confirmed:boolean, allowCancel=false) {
      for(let tries=0;tries<3;tries++){
        await fence(allowCancel);const current=await owned(allowCancel);
        if(await store.update(current,current.status as "running"|"cancel_requested",{...current.body,providerStopConfirmed:confirmed},()=>check(current,allowCancel)))return;
      }
      return mediaError("Media stop proof changed during commit.",409);
    }
    let dispatched=false,renewal:Promise<void>|undefined;
    const heartbeat=setInterval(()=>{if(renewal||stopping)return;
      renewal=(async()=>{
        await fence();const current=await owned();if(stopping)return;
        await store.update(current,"running",{...current.body,lease:{id:lease.id,expiresAt:now()+leaseMs}},()=>check(current));
      })().catch(error=>{clearInterval(heartbeat);controller.abort(error);}).finally(()=>{renewal=undefined;});
    },Math.max(1,Math.floor(leaseMs/3)));
    heartbeat.unref();
    try {
      const context=await fence();
      const modelAccess=await credentials.resolve(claimed.body.admission,mediaCredentialBinding(claimed));
      await fence();
      const artifact=await synthesizeAipSpeechArtifact(claimed.body.request.input,claimed.body.request,{appRoot:options.appRoot,storage:options.storage,
        persistence:options.persistence,modelResources:options.modelResources?.(),blobStore:options.blobStore,actor:{userId:context.actor},
        modelAccess,tenant,signal:controller.signal,metadata:{application:"platform-media",projectId:claimed.projectId,jobId:claimed.executionId},
        authorizeArtifact:async()=>{
          await fence();
          if(!dispatched){await setStopProof(false);dispatched=true;}
        },
        // A complete, validated provider response is proof of settlement. Local abort is not.
        onProviderSettled:async()=>{await setStopProof(true,true);}});
      clearInterval(heartbeat);await renewal;
      let saved:MediaJobRecord|null=null;
      for(let tries=0;tries<3&&!saved;tries++) {
        await fence();const current=await owned();
        if(current.body.providerStopConfirmed!==true)return mediaError("Media provider settlement is unproven.",409);
        const {lease:_lease,...body}=current.body;
        saved=await store.update(current,"completed",{...body,artifact},()=>check(current));
      }
      if (!saved) return mediaError("The media completion receipt changed.",409);
      const delivered=await mediaWorkerContext(saved,credentials,options.operations?.());
      await mediaProjectAuthority(options,delivered,true);await mediaModel(options,saved.body.request,delivered);
    } catch {
      for(let tries=0;tries<3;tries++) {
        // An expired/displaced worker has no authority to write a terminal decision, even in catch.
        let current:MediaJobRecord;try{current=await owned(true,true);}catch{break;}
        const confirmed=current.body.providerStopConfirmed===true||!dispatched;
        const status=current.status==="cancel_requested"&&confirmed?"canceled":confirmed?"failed":"interrupted";
        const {lease:_lease,...body}=current.body;
        if(await store.update(current,status,{...body,providerStopConfirmed:confirmed,
          error:confirmed?(dispatched?"provider_failure":"authority_unavailable"):"unknown_outcome"},()=>check(current,true)))break;
      }
    } finally {clearInterval(heartbeat);await renewal;controllers.delete(controller);}
  }
  async function drain(tenant: ResolvedPlatformTenantScope) {
    if(stopping)return 0;
    if(!supports(tenant)) return mediaError("Media worker tenant is not configured by the host.",503);
    await store.register(tenant);
    // Expired invocations have unknown vendor outcomes and may never be redispatched.
    for(const status of ["running","cancel_requested"] as const) for(const record of (await store.list(tenant,status)).executions) {
      if(record.body.lease&&record.body.lease.expiresAt<=now()) {
        const confirmed=record.body.providerStopConfirmed===true,{lease:_lease,...body}=record.body;
        const status=confirmed?(record.status==="cancel_requested"?"canceled":"failed"):"interrupted";
        await store.update(record,status,{...body,providerStopConfirmed:confirmed,error:confirmed?"provider_failure":"unknown_outcome"},()=>{
          if(!record.body.lease||record.body.lease.expiresAt>now())return mediaError("Media lease is no longer expired.",409);
        });
      }
    }
    const page=await store.list(tenant,"queued");
    let count=0;
    for(const record of page.executions.slice(0,maxJobs)) {
      if(stopping)break;
      const promise=run(record,tenant); active.add(promise); void promise.then(()=>active.delete(promise),()=>active.delete(promise));
      await promise;count++;
    }
    return count;
  }
  function wake(tenant: ResolvedPlatformTenantScope) {
    // Admission never mutates the host's configured tenant set.
    if(timer&&!tenants.has(`${tenant.organizationId}\0${tenant.spaceId}`))return mediaError("Media worker tenant is paused.",503);
  }
  return {drain,wake,requireAdmission,
    start(input:{tenants:readonly ResolvedPlatformTenantScope[];pollIntervalMs?:number}) {
      if(timer) return;
      if(stopping)return mediaError("Media worker is stopped.",503);
      const interval=input.pollIntervalMs??1000;
      if(!Number.isInteger(interval)||interval<10||interval>60_000) return mediaError("Invalid media worker interval.",503);
      for(const tenant of input.tenants) {if(!supports(tenant)) return mediaError("Media worker tenant is not configured by the host.",503); tenants.set(`${tenant.organizationId}\0${tenant.spaceId}`,{...tenant});}
      let polling=false;
      timer=setInterval(()=>{if(polling)return; polling=true;
        void (async()=>{for(const tenant of tenants.values()) await drain(tenant);})().catch(()=>undefined).finally(()=>{polling=false;});},interval);
      timer.unref();
    },
    async stop() {stopping=true;if(timer)clearInterval(timer);timer=undefined;for(const controller of controllers)controller.abort();await Promise.allSettled([...active]);}
  };
}
