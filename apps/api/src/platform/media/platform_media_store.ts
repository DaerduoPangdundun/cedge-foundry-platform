import type {ResolvedPlatformTenantScope} from "../tenancy/platform_tenant_scope.js";
import type {PlatformMediaServiceOptions, MediaJobBody, MediaJobRecord, MediaJobStatus, PublicMediaJob} from "./platform_media_contract.js";
import {MEDIA_JOB_KIND, MEDIA_JOB_PROVIDER} from "./platform_media_contract.js";
import {platformOperationAuthorityDigest as hash} from "../operations/platform_operation_project_authority.js";
import {MEDIA_EXECUTE_OPERATION} from "./platform_media_contract.js";
import {mediaError} from "./platform_media_authority.js";

export function createMediaStore(options: PlatformMediaServiceOptions) {
  const kernel=options.kernel, now=options.now ?? Date.now;
  if (!kernel.compareAndSetExecution) return mediaError("Media requires an atomic native execution store.", 503);
  const compare=kernel.compareAndSetExecution.bind(kernel);
  return {
    async register(tenant: ResolvedPlatformTenantScope) {
      await kernel.registerKind({...tenant,namespace: options.namespace,kindId: MEDIA_JOB_KIND,displayName:"Media speech synthesis",scope:"project",lifecycle:"job",
        allowedStatuses:["queued","running","cancel_requested","canceled","completed","failed","interrupted"],terminalStatuses:["canceled","completed","failed","interrupted"],defaultMaxAttempts:1});
    },
    async find(tenant:ResolvedPlatformTenantScope,jobId:string):Promise<MediaJobRecord|null> {
      const record=await kernel.getExecution<MediaJobBody>(options.namespace,jobId,tenant);
      if(!record)return null;
      if(record.kindId!==MEDIA_JOB_KIND||![1,2].includes(record.body.version))return mediaError("Media job is unavailable.",404);
      if(record.body.version===2&&(record.namespace!==options.namespace||record.executionId!==jobId||record.organizationId!==tenant.organizationId||record.spaceId!==tenant.spaceId
        ||!record.projectId||record.body.admission.projectId!==record.projectId||record.body.admission.actor!==record.body.actor||record.body.admission.organizationId!==record.organizationId||record.body.admission.spaceId!==record.spaceId
        ||record.currentAttempt!==1||record.body.attempt!==1||record.body.operation.apiName!==MEDIA_EXECUTE_OPERATION||hash(record.body.operation)!==hash(record.body.submissionOperation)
        ||hash(record.body.request)!==record.body.requestSha256))return mediaError("Media native task identity changed.",409);
      return record;
    },
    async get(tenant: ResolvedPlatformTenantScope, jobId: string):Promise<MediaJobRecord> {
      const record=await this.find(tenant,jobId);
      if(!record)return mediaError("Media job is unavailable.",404);
      return record;
    },
    async create(tenant: ResolvedPlatformTenantScope, projectId: string, jobId: string, body: MediaJobBody) {
      const time=new Date(now()).toISOString();
      return compare({...tenant,namespace:options.namespace,kindId:MEDIA_JOB_KIND,executionId:jobId,projectId,status:"queued",attempt:1,maxAttempts:1,
        queuedAt:time,startedAt:time,changedAt:time,changedBy:body.actor,body},null);
    },
    async update(record: MediaJobRecord, status: MediaJobStatus, body: MediaJobBody,beforeCommit?:()=>void) {
      const time=new Date(now()).toISOString();
      beforeCommit?.();
      return compare({organizationId:record.organizationId,spaceId:record.spaceId,namespace:options.namespace,kindId:MEDIA_JOB_KIND,executionId:record.executionId,
        projectId:record.projectId,status,attempt:1,maxAttempts:1,queuedAt:record.queuedAt,startedAt:record.startedAt ?? time,changedAt:time,
        ...(status==="completed"||status==="failed"||status==="canceled"||status==="interrupted"?{finishedAt:time}:{}),changedBy:body.actor,body},record.revision);
    },
    list(tenant: ResolvedPlatformTenantScope, status: MediaJobStatus) {
      return kernel.listExecutions<MediaJobBody>({...tenant,namespace:options.namespace,kindId:MEDIA_JOB_KIND,status,limit:100});
    }
  };
}
export type MediaStore = ReturnType<typeof createMediaStore>;
export function publicMediaJob(record: MediaJobRecord): PublicMediaJob {
  return {job:{provider:MEDIA_JOB_PROVIDER,jobId:record.executionId,status:record.status as MediaJobStatus,attempt:record.currentAttempt,
    createdAt:record.createdAt,updatedAt:record.updatedAt},revision:record.revision,modelId:record.body.request.modelId,modelRevision:record.body.request.modelRevision,
    ...(record.status==="completed"&&record.body.artifact?{artifactId:record.executionId}: {})};
}
