import type {PlatformOperationOwner,PlatformOperationJobRef} from "#shared/platform-operations";
import type {PlatformOperationCompletionProvider} from "../../platform/operations/platform_operation_completion_contract.js";
import {PlatformOperationError,type PlatformOperationContext,type PlatformOperationContribution} from "../../platform/operations/platform_operation_registry.js";
import {platformModelAccessHasAdditionalAuthority,readPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";
import {platformOperationAuthorityDigest as hash} from "../../platform/operations/platform_operation_project_authority.js";
import {WorkflowRunError} from "../workflow_run_model.js";
import {WORKFLOW_EXECUTE_OPERATION,workflowTaskInputSchema,workflowTaskOutputSchema,workflowTaskCompletionSchema,workflowTaskRequest} from "../workflow_task_contract.js";
import {WORKFLOW_OPERATION_PROVIDER} from "./workflow_operation_contract.js";
import {workflowOperationAuthority,type WorkflowOperationServices} from "./workflow_operation_authority.js";

export function workflowTaskOperation(services:WorkflowOperationServices,owner:PlatformOperationOwner):PlatformOperationContribution {
  const ready=()=>Boolean(services.execution()?.tasks&&services.catalog()&&services.projects()&&services.auth()?.resolveObjectSecurityPrincipal);
  const run=async<T>(fn:()=>Promise<T>):Promise<T>=>{try{return await fn();}catch(error){if(!(error instanceof WorkflowRunError))throw error;throw new PlatformOperationError(error.code,"The Workflow task or its original authority is unavailable.",["invalid_task_request","invalid_json"].includes(error.code)?422:["original_credential_forbidden","task_agent_unsupported","result_forbidden"].includes(error.code)?403:409);}};
  async function authority(context:PlatformOperationContext,write=false) {
    if(platformModelAccessHasAdditionalAuthority(context.access)||readPlatformModelAccessContext(context.access)?.authorizeModel)throw new PlatformOperationError("workflow_auxiliary_forbidden","Workflow Tasks require a primary verified session.",403);
    const value=await workflowOperationAuthority(services,context,write,false);
    if(!value.nativeOptions||!services.execution()?.tasks)throw new PlatformOperationError("workflow_unavailable","Workflow native task authority is unavailable.",503);
    return {...value,nativeOptions:value.nativeOptions};
  }
  const completion:PlatformOperationCompletionProvider={
    isReady:ready,
    recoverAdmission:(input,context)=>run(async()=>{const a=await authority(context,true);return services.execution()!.tasks.recover(a.scope,a.actor,input,a.nativeOptions);}),
    bind:(input,admission,context)=>run(async()=>{const a=await authority(context);return services.execution()!.tasks.bind(a.scope,a.actor,input,admission.job,a.nativeOptions);}),
    read:(binding,context)=>run(async()=>{const a=await authority(context);return services.execution()!.tasks.read(a.scope,a.actor,binding,a.nativeOptions);}),
    cancel:(binding,context)=>run(async()=>{const a=await authority(context,true);await services.execution()!.tasks.cancel(a.scope,a.actor,binding,a.nativeOptions);})
  };
  return {definition:{operationId:"platform.workflow.execute",apiName:WORKFLOW_EXECUTE_OPERATION,version:"1.0.0",owner,title:"Execute a native Workflow task",description:"Run a fixed non-Agent Workflow version through its existing durable native queue. JSON input is limited to 48 KiB; completion returns source-proven bounded outputs or a true node directory. Approval remains in the native reviewer workflow.",scope:"project",projectAccess:"write",resultAccess:"custom",effect:"execute",execution:"job",requiredPermissions:[],allowedPrincipalSources:["verified_session"],surfaces:["http","mcp"],
    job:{provider:WORKFLOW_OPERATION_PROVIDER,action:"submit",completion:{provider:"platform.workflow.completion.v1",version:"1.0.0",outputSchema:workflowTaskCompletionSchema,maxTtlMs:3600000,retention:"native"}},inputSchema:workflowTaskInputSchema,outputSchema:workflowTaskOutputSchema},isReady:ready,completion,
    authorize:(_input,context)=>run(async()=>{await authority(context,context.access.mode==="use");}),
    admit:(input,context)=>run(async()=>{const a=await authority(context,true);return services.execution()!.tasks.admit(a.scope,a.actor,input,a.nativeOptions);}),
    authorizeResult:(input,data,context)=>run(async()=>{
      const a=await authority(context),saved=data as {phase?:unknown;job?:PlatformOperationJobRef};
      if(!saved||!saved.job||!["admitted","completed"].includes(saved.phase as string))throw new WorkflowRunError("task_admission_mismatch");
      const binding=await services.execution()!.tasks.bind(a.scope,a.actor,workflowTaskRequest(input) as unknown as Readonly<Record<string,unknown>>,saved.job,a.nativeOptions);
      if(saved.phase==="admitted")return;
      const current=await services.execution()!.tasks.read(a.scope,a.actor,binding,a.nativeOptions);
      if(current.status!=="completed"||hash(current.data)!==hash(data))throw new WorkflowRunError("output_receipt_mismatch");
    })};
}
