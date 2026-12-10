import type {PlatformOperationContext} from "../operations/platform_operation_registry.js";
import type {NativeOperationCredentialAuthority} from "../operations/platform_operation_native_credential.js";
import {bindPlatformModelAccessContext,capturePlatformModelAuthorityCredential,copyPlatformModelAccessContext,platformModelAccessHasAdditionalAuthority,readPlatformModelAccessContext} from "../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../identity/access/platform_principal_authority.js";
import {platformOperationAuthorityDigest as hash} from "../operations/platform_operation_project_authority.js";
import {DRAWING_JOB_OPERATIONS,DRAWING_EXECUTE_OPERATION,DRAWING_APPLICATION_EXECUTE_OPERATION,DRAWING_WORKFLOW_EXECUTE_OPERATION,type DrawingDocumentServiceOptions,type DrawingJobRecord} from "./drawing_document_contract.js";
import {drawingError} from "./drawing_document_source.js";
export function drawingCredentialBinding(row:Pick<DrawingJobRecord,"executionId"|"projectId"|"resourceId">&{body:Pick<DrawingJobRecord["body"],"request"|"source"|"operation"|"surface"> & Partial<Pick<DrawingJobRecord["body"],"version"|"attempt"|"submissionOperation"|"delegationPartition"|"nativeCreatedAt"|"workflowPartition"|"workflowRequestSha256"|"workflowIdempotencyKey">>}) {
  if(!row.projectId||!row.resourceId||![1,2,3,4].includes(row.body.version??1))return drawingError();
  return {domain:"drawing-documents",operation:row.body.version===4?DRAWING_WORKFLOW_EXECUTE_OPERATION:row.body.version===3?DRAWING_APPLICATION_EXECUTE_OPERATION:row.body.version===2?DRAWING_EXECUTE_OPERATION:DRAWING_JOB_OPERATIONS[row.body.request.action],projectId:row.projectId,
    request:{jobId:row.executionId,resourceId:row.resourceId,source:row.body.source,input:row.body.request,operation:row.body.operation,surface:row.body.surface,...(row.body.version===2||row.body.version===3||row.body.version===4?{version:row.body.version,attempt:row.body.attempt,submissionOperation:row.body.submissionOperation,...(row.body.version===3?{delegationPartition:row.body.delegationPartition,nativeCreatedAt:row.body.nativeCreatedAt}:row.body.version===4?{nativeCreatedAt:row.body.nativeCreatedAt,workflowPartition:row.body.workflowPartition,workflowRequestSha256:row.body.workflowRequestSha256,workflowIdempotencyKey:row.body.workflowIdempotencyKey}:{})}:{})}};
}
export async function drawingWorkerContext(options:DrawingDocumentServiceOptions,credentials:NativeOperationCredentialAuthority,row:DrawingJobRecord,mode:"read"|"write"|"control"="write"):Promise<PlatformOperationContext> {
  assertDrawingRecordProtocol(row);
  if(row.body.version===3&&!options.delegatedCredentials)return drawingError("Published application drawing authority is unavailable.",503);
  if(row.body.version===4&&!options.workflowCredentials)return drawingError("Workflow drawing authority is unavailable.",503);
  const restored=row.body.version===4?await options.workflowCredentials!.restore(row.body.workflowAdmission!,drawingWorkflowBinding(row),mode==="write"?"use":mode):row.body.version===3?await options.delegatedCredentials!.restore(row.body.delegatedAdmission!,{...drawingCredentialBinding(row),resourceId:row.resourceId!},mode==="write"?"use":"read"):undefined;
  const original=restored?readPlatformModelAccessContext(restored)!:await credentials.resolve(row.body.admission,drawingCredentialBinding(row));
  if(!original)return drawingError("Original drawing authority is unavailable.",503);
  if(row.organizationId!==original.organizationId||row.spaceId!==original.spaceId||row.body.actor!==original.actorId||row.projectId!==row.body.source.projectId||row.resourceId!==row.body.source.resourceId
    ||row.body.source.organizationId!==row.organizationId||row.body.source.spaceId!==row.spaceId||row.body.source.resourceType!=="upload-files")return drawingError();
  const principal=await original.resolvePrincipal(original.actorId,original);if(!principal)return drawingError();
  const access=restored?{...restored,mode:mode!=="read"?"use" as const:"read" as const,principal}:
    bindPlatformModelAccessContext({organizationId:original.organizationId,spaceId:original.spaceId,projectId:row.projectId,resourceId:row.resourceId,resourceType:"upload-files",mode:"use" as const,principal},original);
  if(restored)copyPlatformModelAccessContext(restored,access);
  const operations=options.operations?.();if(!operations)return drawingError("The admitted drawing operation is unavailable.",503);
  if(row.body.version===4&&mode==="read")operations.assertResultOriginContract(row.body.operation,access,"workflow");
  else if(row.body.version===3&&mode==="read")operations.assertResultOriginContract(row.body.operation,access,"application");
  else if(row.body.version===2&&mode==="read")operations.assertTaskContract(row.body.operation,access,row.body.surface);
  else operations.assertContract(row.body.operation,access,row.body.surface);
  return {actor:original.actorId,organizationId:original.organizationId,spaceId:original.spaceId,access,surface:row.body.surface};
}

export async function requireDrawingJobCaller(options:DrawingDocumentServiceOptions,credentials:NativeOperationCredentialAuthority,row:DrawingJobRecord,context:PlatformOperationContext,privateAccess=false,write=false,control=false) {
  assertDrawingRecordProtocol(row);
  if(row.body.actor!==context.actor||row.organizationId!==context.organizationId||row.spaceId!==context.spaceId||row.projectId!==context.access.projectId||row.resourceId!==context.access.resourceId||context.access.resourceType!=="upload-files")return drawingError();
  if(row.body.version===4){
    if(context.surface!=="workflow"||context.operation?.apiName!==DRAWING_WORKFLOW_EXECUTE_OPERATION||!options.workflowCredentials)return drawingError("Committed Workflow context is required.");
    await options.workflowCredentials.assertCaller(context.access,row.body.workflowAdmission!,drawingWorkflowBinding(row),control?"control":write?"use":"read");
  }
  if(row.body.version===3){
    if(context.surface!=="application"||context.operation?.apiName!==DRAWING_APPLICATION_EXECUTE_OPERATION||!options.delegatedCredentials)return drawingError("Published application context is required.");
    await options.delegatedCredentials.assertCaller(context.access,row.body.delegatedAdmission!,{...drawingCredentialBinding(row),resourceId:row.resourceId!},write?"use":"read");
  }
  if(row.body.version===2&&privateAccess) {
    if(context.access.principal?.source!=="verified_session"||platformModelAccessHasAdditionalAuthority(context.access))return drawingError("Drawing private tasks require their original primary session.");
    const presented=await capturePlatformModelAuthorityCredential(context.access);
    if(!presented||hash(presented.reference)!==hash(row.body.admission.credential))return drawingError("Drawing task belongs to a different original credential.");
  }
  const original=await drawingWorkerContext(options,credentials,row,"read");
  if(row.body.version===1)return {original,context};
  if(!context.access.principal||!original.access.principal)return drawingError();
  const access={...context.access,principal:intersectPlatformPrincipal(original.access.principal,context.access.principal)};copyPlatformModelAccessContext(context.access,access);
  return {original,context:{...context,access}};
}
export function drawingTaskImmutableFingerprint(row:DrawingJobRecord) {
  return hash({namespace:row.namespace,executionId:row.executionId,kindId:row.kindId,organizationId:row.organizationId,spaceId:row.spaceId,projectId:row.projectId,resourceId:row.resourceId,createdAt:row.createdAt,attempt:row.currentAttempt,
    version:row.body.version,nativeAttempt:row.body.attempt,actor:row.body.actor,source:row.body.source,request:row.body.request,requestSha256:row.body.requestSha256,operation:row.body.operation,submissionOperation:row.body.submissionOperation,surface:row.body.surface,admission:row.body.admission,...(row.body.version===3?{delegatedAdmission:row.body.delegatedAdmission,delegationPartition:row.body.delegationPartition,nativeCreatedAt:row.body.nativeCreatedAt}:row.body.version===4?{workflowAdmission:row.body.workflowAdmission,workflowPartition:row.body.workflowPartition,workflowRequestSha256:row.body.workflowRequestSha256,workflowIdempotencyKey:row.body.workflowIdempotencyKey,nativeCreatedAt:row.body.nativeCreatedAt}:{})});
}

/** Persisted versions are closed protocols; unknown data must never fall into legacy compatibility. */
export function assertDrawingRecordProtocol(row:Pick<DrawingJobRecord,"currentAttempt"|"createdAt">&{body:DrawingJobRecord["body"]}) {
  const b=row.body;
  switch(b.version){
    case 1:
      if(!["http","mcp"].includes(b.surface)||b.operation.apiName!==DRAWING_JOB_OPERATIONS[b.request.action]||b.delegatedAdmission||b.delegationPartition||b.nativeCreatedAt||b.workflowAdmission||b.workflowPartition||b.workflowRequestSha256||b.workflowIdempotencyKey)return drawingError("Legacy drawing protocol changed.",409);
      break;
    case 2:
      if(!["http","mcp"].includes(b.surface)||b.operation.apiName!==DRAWING_EXECUTE_OPERATION||hash(b.operation)!==hash(b.submissionOperation)||b.attempt!==1||row.currentAttempt!==1||b.delegatedAdmission||b.delegationPartition||b.nativeCreatedAt||b.workflowAdmission||b.workflowPartition||b.workflowRequestSha256||b.workflowIdempotencyKey)return drawingError("Drawing task protocol changed.",409);
      break;
    case 3:
      if(b.surface!=="application"||b.operation.apiName!==DRAWING_APPLICATION_EXECUTE_OPERATION||hash(b.operation)!==hash(b.submissionOperation)||b.attempt!==1||row.currentAttempt!==1
        ||!b.delegatedAdmission||b.delegatedAdmission.version!=="native-operation-credential-v2"||b.delegatedAdmission.kind!=="published-application"||!b.delegationPartition||!/^[a-f0-9]{64}$/u.test(b.delegationPartition)
        ||typeof b.nativeCreatedAt!=="string"||!Number.isFinite(Date.parse(b.nativeCreatedAt))||new Date(b.nativeCreatedAt).toISOString()!==b.nativeCreatedAt||row.createdAt!==b.nativeCreatedAt
        ||b.workflowAdmission||b.workflowPartition||b.workflowRequestSha256||b.workflowIdempotencyKey||hash(b.delegatedAdmission.primary)!==hash(b.admission))return drawingError("Published application drawing protocol changed.",409);
      break;
    case 4:
      if(b.surface!=="workflow"||b.operation.apiName!==DRAWING_WORKFLOW_EXECUTE_OPERATION||hash(b.operation)!==hash(b.submissionOperation)||b.attempt!==1||row.currentAttempt!==1
        ||!b.workflowAdmission||b.workflowAdmission.version!=="native-operation-workflow-credential-v1"||b.workflowAdmission.kind!=="workflow-invocation"||b.delegatedAdmission||b.delegationPartition
        ||!b.workflowPartition||!/^[a-f0-9]{64}$/u.test(b.workflowPartition)||typeof b.nativeCreatedAt!=="string"||!Number.isFinite(Date.parse(b.nativeCreatedAt))||row.createdAt!==b.nativeCreatedAt
        ||typeof b.workflowIdempotencyKey!=="string"||!b.workflowIdempotencyKey||b.workflowIdempotencyKey.length>128||hash({...b.request,idempotencyKey:b.workflowIdempotencyKey})!==b.workflowRequestSha256
        ||b.workflowRequestSha256!==b.workflowAdmission.workflow.requestSha256||hash(b.workflowAdmission.primary)!==hash(b.admission))return drawingError("Committed Workflow drawing protocol changed.",409);
      break;
    default:return drawingError("Unsupported drawing job protocol.",409);
  }
}

export function drawingWorkflowBinding(row:DrawingJobRecord){return {...drawingCredentialBinding(row),resourceId:row.resourceId!,requestSha256:row.body.workflowRequestSha256!};}
