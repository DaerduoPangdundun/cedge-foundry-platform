import {platformOperationAuthorityDigest as hash} from "../operations/platform_operation_project_authority.js";
import {assertDrawingRecordProtocol} from "./drawing_document_task_authority.js";
import {DRAWING_EXECUTE_OPERATION,DRAWING_APPLICATION_EXECUTE_OPERATION,DRAWING_WORKFLOW_EXECUTE_OPERATION} from "./drawing_document_contract.js";
import type {ResolvedPlatformTenantScope} from "../tenancy/platform_tenant_scope.js";
import {DRAWING_JOB_KIND,DRAWING_JOB_PROVIDER,type DrawingDocumentServiceOptions,type DrawingJobBody,type DrawingJobRecord,type DrawingPublicJob} from "./drawing_document_contract.js";
import {drawingError} from "./drawing_document_source.js";
export function createDrawingStore(options:DrawingDocumentServiceOptions) {
  const kernel=options.kernel,now=options.now??Date.now;if(!kernel.compareAndSetExecution)return drawingError("Drawing tasks require native atomic CAS.",503);
  const compare=kernel.compareAndSetExecution.bind(kernel);
  return {
    register:(tenant:ResolvedPlatformTenantScope)=>kernel.registerKind({...tenant,namespace:options.namespace,kindId:DRAWING_JOB_KIND,displayName:"Native drawing documents",scope:"project",lifecycle:"job",
      allowedStatuses:["queued","running","cancel_requested","canceled","completed","failed","interrupted"],terminalStatuses:["canceled","completed","failed","interrupted"],defaultMaxAttempts:1}),
    async find(tenant:ResolvedPlatformTenantScope,id:string):Promise<DrawingJobRecord|null> {
      const row=await kernel.getExecution<DrawingJobBody>(options.namespace,id,tenant);if(!row)return null;
      if(row.kindId!==DRAWING_JOB_KIND||![1,2,3,4].includes(row.body.version))return drawingError("Drawing job is unavailable.",404);
      assertDrawingRecordProtocol(row);
      if((row.body.version===2||row.body.version===3||row.body.version===4)&&(row.namespace!==options.namespace||row.executionId!==id||row.organizationId!==tenant.organizationId||row.spaceId!==tenant.spaceId||row.currentAttempt!==1||row.body.attempt!==1
        ||row.projectId!==row.body.source.projectId||row.resourceId!==row.body.source.resourceId||row.body.source.organizationId!==row.organizationId||row.body.source.spaceId!==row.spaceId||row.body.source.resourceType!=="upload-files"
        ||row.body.admission.actor!==row.body.actor||row.body.admission.projectId!==row.projectId||row.body.admission.organizationId!==row.organizationId||row.body.admission.spaceId!==row.spaceId
        ||row.body.operation.apiName!==(row.body.version===4?DRAWING_WORKFLOW_EXECUTE_OPERATION:row.body.version===3?DRAWING_APPLICATION_EXECUTE_OPERATION:DRAWING_EXECUTE_OPERATION)||hash(row.body.operation)!==hash(row.body.submissionOperation)||hash(row.body.request)!==row.body.requestSha256))return drawingError("Drawing native task identity changed.",409);
      return row;
    },
    async get(tenant:ResolvedPlatformTenantScope,id:string):Promise<DrawingJobRecord> {const row=await this.find(tenant,id);if(!row)return drawingError("Drawing job is unavailable.",404);return row;},
    create:async(tenant:ResolvedPlatformTenantScope,id:string,body:DrawingJobBody)=>{const time=(body.version===3||body.version===4)?body.nativeCreatedAt!:new Date(now()).toISOString();return compare({...tenant,namespace:options.namespace,kindId:DRAWING_JOB_KIND,executionId:id,
      projectId:body.source.projectId,resourceId:body.source.resourceId,status:"queued",attempt:1,maxAttempts:1,queuedAt:time,startedAt:time,changedAt:time,changedBy:body.actor,body},null);},
    update:async(row:DrawingJobRecord,status:string,body:DrawingJobBody,beforeCommit?:()=>void)=>{const time=new Date(now()).toISOString();beforeCommit?.();return compare({organizationId:row.organizationId,spaceId:row.spaceId,namespace:options.namespace,kindId:DRAWING_JOB_KIND,executionId:row.executionId,
      projectId:row.projectId,resourceId:row.resourceId,status,attempt:1,maxAttempts:1,queuedAt:row.queuedAt,startedAt:row.startedAt??time,changedAt:time,changedBy:body.actor,
      ...(["completed","failed","canceled","interrupted"].includes(status)?{finishedAt:time}:{}),body},row.revision);},
    list:(tenant:ResolvedPlatformTenantScope,status:string)=>kernel.listExecutions<DrawingJobBody>({...tenant,namespace:options.namespace,kindId:DRAWING_JOB_KIND,status,limit:100})
  };
}
export type DrawingStore=ReturnType<typeof createDrawingStore>;
export function publicDrawingJob(row:DrawingJobRecord):DrawingPublicJob {
  return {job:{provider:DRAWING_JOB_PROVIDER,jobId:row.executionId,status:row.status as DrawingPublicJob["job"]["status"],attempt:row.currentAttempt,createdAt:row.createdAt,updatedAt:row.updatedAt},
    revision:row.revision,action:row.body.request.action,source:row.body.source,engineStopConfirmed:row.status==="queued"||Boolean(row.body.nativeClosed),
    ...(row.status==="completed"?{metadata:row.body.metadata,...(row.body.artifact?{artifact:{artifactId:row.executionId,sha256:row.body.artifact.sha256,sizeBytes:row.body.artifact.sizeBytes,mediaType:row.body.artifact.mediaType}}:{})}:{})};
}
