import type {PlatformOperationCompletionProvider,PlatformOperationTaskBinding} from "../../platform/operations/platform_operation_completion_contract.js";
import type {PlatformOperationOwner,PlatformOperationJobAdmission,PlatformOperationJobRef} from "#shared/platform-operations";
import {PlatformOperationError,type PlatformOperationContribution,type PlatformOperationContext} from "../../platform/operations/platform_operation_registry.js";
import type {PipelineBuildRequest,PipelineBuildService} from "../builds/pipeline_build_service.js";
import {pipelineHash,resolvePipelineExecutionAuthority,type PipelineExecutionPin} from "../core/pipeline_execution_authority.js";
import {PIPELINE_BUILD_PROVIDER} from "../builds/pipeline_build_model.js";
import type {PipelineOperationServices} from "./pipeline_operations.js";
import {PIPELINE_EXECUTE_OPERATION,PIPELINE_COMPLETION_PROVIDER,PIPELINE_COMPLETION_VERSION,pipelineExecuteSchemas,pipelineTaskJob,projectPipelineTaskCompletion} from "./pipeline_execute_contract.js";
export {PIPELINE_EXECUTE_OPERATION} from "./pipeline_execute_contract.js";
type Binding=PlatformOperationTaskBinding;
const fail=(message="Pipeline Task request or current authority changed.",status=409):never=>{throw new PlatformOperationError("pipeline_task_unavailable",message,status);};
export function pipelineExecuteOperation(services:PipelineOperationServices,owner:PlatformOperationOwner,contract:{inputSchema:Record<string,unknown>;jobSchema:Record<string,unknown>;buildSchema:Record<string,unknown>}):PlatformOperationContribution {
 const schemas=pipelineExecuteSchemas(contract.jobSchema,contract.buildSchema);
 const native=():PipelineBuildService=>{const value=services.builds();if(!value)return fail("Pipeline native build service is unavailable.",503);return value;};
 async function bound(binding:Binding,context:PlatformOperationContext) {
  if(binding.target.kind!=="project_resource"||binding.target.resourceType!=="data-pipeline"||binding.target.resourceId!==context.access.resourceId||!context.access.projectId
   ||binding.job.provider!==PIPELINE_BUILD_PROVIDER||Object.keys(binding.value).some(key=>!["pin","requestDigest"].includes(key))||typeof binding.value.requestDigest!=="string"
   ||!binding.value.pin||typeof binding.value.pin!=="object"||Array.isArray(binding.value.pin))return fail();
  const current=await native().taskBinding(context,binding.job,{pin:binding.value.pin as PipelineExecutionPin,requestDigest:binding.value.requestDigest});
  if(current.authorityExpiresAt!==binding.authorityExpiresAt)return fail("Pipeline original admission expiry changed.");return current;
 }
 const completion:PlatformOperationCompletionProvider={
  isReady:()=>Boolean(services.pipeline()&&services.auth()&&services.projects()?.getResource&&services.builds()?.taskBinding&&services.builds()?.result),
  async recoverAdmission(input,context) {
   const recovered=await native().recoverTaskAdmission(context,input as unknown as PipelineBuildRequest);
   return recovered?{admission:recovered.admission,access:recovered.authorityContext.access}:null;
  },
  async bind(input:Readonly<Record<string,unknown>>,admission:Readonly<PlatformOperationJobAdmission>,context:PlatformOperationContext):Promise<Binding> {
   const current=await native().taskBinding(context,admission.job,input as unknown as PipelineBuildRequest);
   return {job:pipelineTaskJob(current.build),target:{kind:"project_resource",resourceId:context.access.resourceId!,resourceType:"data-pipeline"},authorityExpiresAt:current.authorityExpiresAt,value:current.request};
  },
  async read(binding:Binding,context:PlatformOperationContext) {
   const current=await bound(binding,context),job=pipelineTaskJob(current.build);
   if(current.build.status==="canceled")return {job,status:"cancelled" as const};
   // Current source access is required, but an old pinned branch need not remain the mutable head and a reader need not retain write rights.
   await resolvePipelineExecutionAuthority(services,context,current.request.pin);
   if(!["completed","failed","interrupted"].includes(current.build.status))return {job,status:"working" as const};
   if(current.build.status!=="completed")return {job,status:"completed" as const,isError:true,data:projectPipelineTaskCompletion(current.build)};
   await bound(binding,context);
   const actual=await native().result(context,current.build.jobId);
   if(actual.job.attempt!==binding.job.attempt||actual.job.createdAt!==binding.job.createdAt)return fail("Pipeline Task attempt changed before delivery.");
   return {job:pipelineTaskJob(actual.job),status:"completed" as const,data:projectPipelineTaskCompletion(actual.job,actual.deployment)};
  },
  async cancel(binding:Binding,context:PlatformOperationContext):Promise<void> {
   const current=await bound(binding,context);
   if(!["queued","running"].includes(current.build.status))return;
   await native().cancel(context,current.build.jobId,current.build.revision);
  }
 };
 const contribution={definition:{operationId:PIPELINE_EXECUTE_OPERATION.replace(/\.v1$/u,""),apiName:PIPELINE_EXECUTE_OPERATION,version:"1.0.0",owner,
  title:"Execute a pinned Pipeline build",description:"Admit the existing native build worker and expose its actual governed Dataset completion. Preview rows are explicitly bounded; unknown effects require reconciliation.",
  scope:"project" as const,resourceRequired:true,resourceTypes:["data-pipeline"],projectAccess:"write" as const,resultAccess:"custom" as const,requiredPermissions:[],allowedPrincipalSources:["verified_session" as const],surfaces:["http" as const,"mcp" as const],effect:"execute" as const,execution:"job" as const,
  job:{provider:PIPELINE_BUILD_PROVIDER,action:"submit" as const,completion:{provider:PIPELINE_COMPLETION_PROVIDER,version:PIPELINE_COMPLETION_VERSION,outputSchema:schemas.completion,maxTtlMs:3600000,retention:"native" as const}},inputSchema:contract.inputSchema,outputSchema:schemas.output},
  isReady:()=>Boolean(services.pipeline()&&services.auth()&&services.projects()&&services.builds()),
  authorize:async(input:Readonly<Record<string,unknown>>,context:PlatformOperationContext)=>{await resolvePipelineExecutionAuthority(services,context,input as Partial<PipelineExecutionPin>);},
  admit:async(input:Readonly<Record<string,unknown>>,context:PlatformOperationContext)=>{
   const current=await resolvePipelineExecutionAuthority(services,context,input as Partial<PipelineExecutionPin>,{write:true,requireHead:true});
   const build=await native().submit(context,{...current.pin,idempotencyKey:input.idempotencyKey as string});return {phase:"admitted",job:pipelineTaskJob(build),build};
  },
  completion,
  authorizeResult:async(input:Readonly<Record<string,unknown>>,data:unknown,context:PlatformOperationContext)=>{
   if(!data||typeof data!=="object"||Array.isArray(data))return fail();const saved=data as {phase?:string;job?:PlatformOperationJobRef};if(!saved.job)return fail();
   const current=await native().taskBinding(context,saved.job,input as unknown as PipelineBuildRequest);
   if(saved.phase==="admitted"){await resolvePipelineExecutionAuthority(services,context,current.request.pin);return;}
   if(saved.phase!=="completed")return fail();
   const binding:Binding={job:saved.job,target:{kind:"project_resource",resourceId:context.access.resourceId!,resourceType:"data-pipeline"},authorityExpiresAt:current.authorityExpiresAt,value:current.request};
   const actual=await completion.read(binding,context);if(actual.status!=="completed"||pipelineHash(actual.data)!==pipelineHash(data))return fail("Pipeline completion output changed.");
  }};
 return contribution;
}
