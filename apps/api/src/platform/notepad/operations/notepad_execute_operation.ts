import {RUNTIME_NOTEPAD_RESOURCE_TYPE} from "#shared/notepad";
import type {PlatformOperationJobRef,PlatformOperationOwner} from "#shared/platform-operations";
import {notepadAuthorityDigest as hash} from "../../../notepad/documents/platform_notepad_document_authority.js";
import type {NotepadAiJobSubmitInput} from "../../../notepad_ai/jobs/platform_notepad_ai_job_service.js";
import {notepadTaskJob,type NotepadAiTaskPin} from "../../../notepad_ai/jobs/platform_notepad_ai_task_ports.js";
import type {PlatformOperationCompletionProvider,PlatformOperationTaskBinding} from "../../operations/platform_operation_completion_contract.js";
import {PlatformOperationError,type PlatformOperationContext,type PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import {resolveNotepadOperationAuthority} from "./notepad_operation_authority.js";
import type {NotepadOperationServices} from "./notepad_operations.js";
import {NOTEPAD_EXECUTE_OPERATION,NOTEPAD_RESULT_WINDOW_OPERATION,NOTEPAD_COMPLETION_PROVIDER,notepadExecuteInputSchema,notepadExecuteOutputSchema,notepadTaskCompletionSchema,notepadResultWindowSchema,notepadResultWindowInputSchema} from "./notepad_execute_contract.js";

const fail=():never=>{throw new PlatformOperationError("notepad_task_unavailable","Notepad native task or original source authority is unavailable.",409);};
const submitInput=(input:Readonly<Record<string,unknown>>):NotepadAiJobSubmitInput=>({...input,pin:{documentId:input.documentId,version:input.version,sha256:input.sha256}} as unknown as NotepadAiJobSubmitInput);
export function notepadExecuteOperations(services:NotepadOperationServices,owner:PlatformOperationOwner):PlatformOperationContribution[]{
 async function authority(context:PlatformOperationContext,input:Readonly<Record<string,unknown>>,write=false){
  const value=await resolveNotepadOperationAuthority(services,context,input,write,true);if(!value.jobService)return fail();return value;
 }
 async function bound(binding:Readonly<PlatformOperationTaskBinding>,context:PlatformOperationContext){
  if(binding.target.kind!=="project_resource"||binding.target.resourceType!==RUNTIME_NOTEPAD_RESOURCE_TYPE||binding.target.resourceId!==context.access.resourceId
   ||Object.keys(binding.value).some(key=>!["documentId","documentVersion","documentSha256","requestSha256","modelId","modelRevision"].includes(key)))return fail();
  const current=await authority(context,{documentId:binding.target.resourceId}),value=await current.jobService!.taskBinding(current,binding.job,binding.value as unknown as NotepadAiTaskPin);
  if(value.authorityExpiresAt!==binding.authorityExpiresAt)return fail();return {current,value};
 }
 const completion:PlatformOperationCompletionProvider={
  isReady:()=>Boolean(services.persistence()?.notepadAiJobs&&services.projects()&&services.auth()?.resolveObjectSecurityPrincipal&&services.operations?.()),
  recoverAdmission:async(input,context)=>{const current=await authority(context,input,true);return current.jobService!.recoverTaskAdmission(current,submitInput(input));},
  bind:async(input,admission,context)=>{const current=await authority(context,input),value=await current.jobService!.taskBinding(current,admission.job,submitInput(input));
   return {job:value.job,target:{kind:"project_resource",resourceId:current.documentId,resourceType:RUNTIME_NOTEPAD_RESOURCE_TYPE},authorityExpiresAt:value.authorityExpiresAt,value:value.request as unknown as Record<string,unknown>};},
  read:async(binding,context)=>{const {current,value}=await bound(binding,context),job=value.job;
   if(job.status==="canceled"){if(!job.cancellationCompletedAt)return fail();return {job,status:"cancelled"};}
   if(["queued","running","cancel_requested"].includes(job.status))return {job,status:"working"};
   if(["failed","interrupted"].includes(job.status))return {job,status:"completed",isError:true,data:{phase:"completed",outcome:job.status,job,
    failure:{code:job.status==="failed"?"notepad_pre_dispatch_failure":"notepad_dispatch_outcome_unavailable"}}};
   if(job.status!=="completed")return fail();
   const result=await current.jobService!.resultWindow(current,job.jobId);return {job:result.job,status:"completed",data:{phase:"completed",outcome:"succeeded",job:result.job,result}};
  },
  cancel:async(binding,context)=>{const {current,value}=await bound(binding,context);if(["queued","running","cancel_requested"].includes(value.job.status)){
   const control=await authority(context,{documentId:current.documentId},true);await control.jobService!.cancel(control,value.job.jobId);}}
 };
 const isReady=()=>Boolean(services.persistence()?.notepadAiJobs&&services.projects()&&services.auth()?.resolveObjectSecurityPrincipal&&services.operations?.());
 return [{definition:{operationId:NOTEPAD_EXECUTE_OPERATION.replace(/\.v1$/u,""),apiName:NOTEPAD_EXECUTE_OPERATION,version:"1.0.0",owner,
  title:"Generate a writing proposal as a standard task",description:"Run the native Notepad AI worker once, track progress and cancellation, and read the source-verified proposal in bounded JSON windows. Applying edits still requires review.",
  scope:"project",projectAccess:"write",resultAccess:"custom",effect:"compute",execution:"job",requiredPermissions:[],allowedPrincipalSources:["verified_session"],surfaces:["http","mcp"],
  job:{provider:"platform.notepad-ai.v1",action:"submit",completion:{provider:NOTEPAD_COMPLETION_PROVIDER,version:"1.0.0",outputSchema:notepadTaskCompletionSchema,maxTtlMs:3600000,retention:"native"}},
  inputSchema:notepadExecuteInputSchema,outputSchema:notepadExecuteOutputSchema},completion,isReady,
  authorize:async(input,context)=>{await authority(context,input,true);},
  admit:async(input,context)=>{const current=await authority(context,input,true),record=await current.jobService!.submit(current,submitInput(input)),managed=await current.jobService!.managed(current,record.jobId);
   return {phase:"admitted",job:notepadTaskJob(managed.job,managed.proof.admission)};},
  authorizeResult:async(input,data,context)=>{
   const saved=data as {phase?:string;job?:PlatformOperationJobRef};if(!saved?.job)return fail();const current=await authority(context,input),value=await current.jobService!.taskBinding(current,saved.job,submitInput(input));
   if(saved.phase==="admitted")return;
   if(saved.phase!=="completed")return fail();
   const binding:PlatformOperationTaskBinding={job:saved.job,target:{kind:"project_resource",resourceId:current.documentId,resourceType:RUNTIME_NOTEPAD_RESOURCE_TYPE},authorityExpiresAt:value.authorityExpiresAt,value:value.request as unknown as Record<string,unknown>};
   const now=await completion.read(binding,context);if(now.status!=="completed"||hash(now.data)!==hash(data))return fail();
  }},
 {definition:{operationId:NOTEPAD_RESULT_WINDOW_OPERATION.replace(/\.v1$/u,""),apiName:NOTEPAD_RESULT_WINDOW_OPERATION,version:"1.0.0",owner,
  title:"Read a verified writing proposal byte window",description:"Continue reading the actual completed writing proposal under its original session, document, reference and model authority, with a whole-result SHA.",
  scope:"project",projectAccess:"read",resultAccess:"custom",effect:"read",execution:"sync",requiredPermissions:[],allowedPrincipalSources:["verified_session"],surfaces:["http","mcp"],inputSchema:notepadResultWindowInputSchema,outputSchema:notepadResultWindowSchema},isReady,
  authorize:async(input,context)=>{await authority(context,input);},
  execute:async(input,context)=>{const current=await authority(context,input);return current.jobService!.resultWindow(current,String(input.jobId),input);},
  authorizeResult:async(input,data,context)=>{const current=await authority(context,input),fresh=await current.jobService!.resultWindow(current,String(input.jobId),input);if(hash(data)!==hash(fresh))return fail();}
 }];
}
