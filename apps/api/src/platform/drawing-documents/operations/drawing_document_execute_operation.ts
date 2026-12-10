import type {PlatformOperationJobRef,PlatformOperationOwner} from "#shared/platform-operations";
import type {PlatformOperationCompletionProvider,PlatformOperationTaskBinding} from "../../operations/platform_operation_completion_contract.js";
import {platformOperationAuthorityDigest as hash} from "../../operations/platform_operation_project_authority.js";
import {PlatformOperationError,type PlatformOperationContext,type PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import {DRAWING_JOB_PROVIDER,DRAWING_CHUNK_BYTES,type DrawingJobRequest,type DrawingTaskRequestPin} from "../drawing_document_contract.js";
import {projectDrawingTaskCompletion} from "../drawing_document_task_completion.js";
import type {DrawingDocumentOperationServices} from "./drawing_document_operations.js";
import {DRAWING_EXECUTE_OPERATION,DRAWING_COMPLETION_PROVIDER,DRAWING_COMPLETION_VERSION,drawingExecuteInputSchema,drawingExecuteOutputSchema,drawingTaskCompletionSchema} from "./drawing_document_execute_contract.js";
const fail=(message="The PDF task or its original source authority changed."):never=>{throw new PlatformOperationError("drawing_task_unavailable",message,409);};
export function drawingDocumentExecuteOperation(services:DrawingDocumentOperationServices,owner:PlatformOperationOwner):PlatformOperationContribution {
  const native=()=>{const value=services.drawingDocuments();if(!value)return fail();return value;};
  async function bound(binding:Readonly<PlatformOperationTaskBinding>,context:PlatformOperationContext) {
    if(binding.target.kind!=="project_resource"||binding.target.resourceType!=="upload-files"||binding.target.resourceId!==context.access.resourceId
      ||binding.job.provider!==DRAWING_JOB_PROVIDER||Object.keys(binding.value).some(key=>!["source","requestSha256","action"].includes(key)))return fail();
    const value=await native().taskBinding(context,binding.job,binding.value as unknown as DrawingTaskRequestPin);
    if(value.authorityExpiresAt!==binding.authorityExpiresAt)return fail("The original PDF admission expiry changed.");return value;
  }
  const completion:PlatformOperationCompletionProvider={
    isReady:()=>Boolean(services.drawingDocuments()?.taskBinding&&services.drawingDocuments()?.taskResultWindow&&services.drawingDocuments()?.taskIndexProjection&&services.auth?.()?.resolveObjectSecurityPrincipal),
    recoverAdmission:async(input,context)=>{const value=await native().recoverTaskAdmission(context,input as unknown as DrawingJobRequest);
      return value===null?null:{admission:value.admission,access:value.authorityContext.access};},
    bind:async(input,admission,context)=>{const value=await native().taskBinding(context,admission.job,input as unknown as DrawingJobRequest);
      return {job:value.build.job,target:{kind:"project_resource",resourceId:context.access.resourceId!,resourceType:"upload-files"},authorityExpiresAt:value.authorityExpiresAt,value:value.request as unknown as Readonly<Record<string,unknown>>};},
    read:async(binding,context)=>{const value=await bound(binding,context),job=value.build.job;
      if(job.status==="canceled"){if(!value.build.engineStopConfirmed)return fail("PDF cancellation has no actual native close confirmation.");return {job,status:"cancelled"};}
      if(["queued","running","cancel_requested"].includes(job.status))return {job,status:"working"};
      if(["failed","interrupted"].includes(job.status))return {job,status:"completed",isError:true,data:projectDrawingTaskCompletion(value.build)};
      if(job.status!=="completed")return fail();
      const receipt=value.build.action==="index"?await native().taskIndexProjection(context,job,value.request,{startOrdinal:0,limit:100})
        :await native().taskResultWindow(context,job,value.request,{offset:0,limit:DRAWING_CHUNK_BYTES});
      return {job:receipt.job,status:"completed",data:projectDrawingTaskCompletion(value.build,receipt)};
    },
    cancel:async(binding,context)=>{const value=await bound(binding,context);if(!["queued","running","cancel_requested"].includes(value.build.job.status))return;
      const s=value.build.source;await native().cancel(context,{jobId:value.build.job.jobId,expectedRevision:value.build.revision,
        expectedCatalogSha256:s.expectedCatalogSha256,engineRevision:s.engineRevision,branchName:s.branchName,transactionId:s.transactionId});}
  };
  return {definition:{operationId:DRAWING_EXECUTE_OPERATION.replace(/\.v1$/u,""),apiName:DRAWING_EXECUTE_OPERATION,version:"1.0.0",owner,
    title:"Execute a pinned PDF drawing task",description:"Use the native PDF worker for a selected page, region or index and deliver verified bounded PNG/native-record evidence. Quantities and whole-document coverage are not inferred.",
    scope:"project",resourceRequired:true,resourceTypes:["upload-files"],projectAccess:"write",resultAccess:"custom",requiredPermissions:[],allowedPrincipalSources:["verified_session"],surfaces:["http","mcp"],effect:"compute",execution:"job",
    job:{provider:DRAWING_JOB_PROVIDER,action:"submit",completion:{provider:DRAWING_COMPLETION_PROVIDER,version:DRAWING_COMPLETION_VERSION,outputSchema:drawingTaskCompletionSchema,maxTtlMs:3600000,retention:"native"}},
    inputSchema:drawingExecuteInputSchema,outputSchema:drawingExecuteOutputSchema},completion,
    isReady:()=>Boolean(services.drawingDocuments()&&services.auth?.()?.resolveObjectSecurityPrincipal),
    authorize:async(_input,context)=>{await native().authorize(context,true);},
    admit:async(input,context)=>{const build=await native().submit(context,input as unknown as DrawingJobRequest);return {phase:"admitted",job:build.job,build};},
    authorizeResult:async(input,data,context)=>{
      if(!data||typeof data!=="object"||Array.isArray(data))return fail();const saved=data as {phase?:string;job?:PlatformOperationJobRef};if(!saved.job)return fail();
      const value=await native().taskBinding(context,saved.job,input as unknown as DrawingJobRequest);if(saved.phase==="admitted")return;
      if(saved.phase!=="completed")return fail();const binding:PlatformOperationTaskBinding={job:saved.job,target:{kind:"project_resource",resourceId:context.access.resourceId!,resourceType:"upload-files"},authorityExpiresAt:value.authorityExpiresAt,value:value.request as unknown as Readonly<Record<string,unknown>>};
      const current=await completion.read(binding,context);if(current.status!=="completed"||hash(current.data)!==hash(data))return fail("The PDF business completion changed before delivery.");
    }};
}
