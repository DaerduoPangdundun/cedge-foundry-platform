import {resolveFreeApplicationJobAuthority} from "../jobs/free_application_job_authority.js";
import {copyPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import type {ToolResultRecord} from "#shared";
import type {FreeApplicationContext} from "../runtime/free_application_context.js";
import type {FreeApplicationJob,FreeApplicationJobScope} from "../jobs/free_application_job_contract.js";
import type {FreeApplicationJobUpdate} from "../jobs/free_application_job_queue.js";
import {assertFreeApplicationJobRequest} from "../jobs/free_application_job_contract.js";
import {authorizeFreeApplicationTask,readFreeApplicationTaskResult,assertFreeApplicationTaskOperation} from "./free_application_task_authority.js";
import {bindVerifiedPlatformObjectAccess} from "../../identity/access/platform_verified_object_access.js";
import {FreeApplicationTaskError as HttpRouteError} from "./free_application_task_error.js";

export async function performFreeApplicationTask(context:FreeApplicationContext,scope:FreeApplicationJobScope,job:FreeApplicationJob,update:FreeApplicationJobUpdate,signal:AbortSignal){
  if(job.schemaVersion!==2)throw new HttpRouteError("task execution schema is unavailable",409);
  assertFreeApplicationJobRequest(job);
  for(const step of job.steps){
    signal.throwIfAborted();await resolveFreeApplicationJobAuthority(context,scope,job,true);signal.throwIfAborted();
    const existing=job.resultRefs.find(ref=>ref.stepId===step.id);
    if(existing){await readFreeApplicationTaskResult(context,scope,job,step.id,existing.resultId,existing.sha256);continue;}
    const resultScope={organizationId:scope.organizationId,spaceId:scope.spaceId,projectId:scope.projectId,resourceId:job.agentResourceId,resourceType:"runtime-agent"};
    const run=async(input:Record<string,unknown>)=>{
      signal.throwIfAborted();const {principal,bridge,objectAccess}=await resolveFreeApplicationJobAuthority(context,scope,job,true);signal.throwIfAborted();
      // Also fence fallback against a remote cancellation committed before the next polling tick.
      await update({currentStepId:step.id,executionSafety:"dispatching"});signal.throwIfAborted();
      assertFreeApplicationTaskOperation(context,scope,job,principal);
      const verified={...resultScope,mode:"use" as const,scope:"project" as const,principal,datasourceAccess:{source:"project_acl" as const,projectIds:[scope.projectId],verifiedAt:new Date().toISOString()}};
      copyPlatformModelAccessContext(objectAccess,verified);
      const value=bindVerifiedPlatformObjectAccess({...input,...resultScope,actor:scope.actor,agentId:job.agentId,
        taskBinding:{jobId:job.jobId,stepId:step.id},
        applicationBinding:{resourceId:scope.applicationResourceId,version:job.applicationVersion},toolConfig:bridge.toolConfigurations?.[step.tool]??{}},verified);
      const response=await context.tools!.runAndStore(step.tool,value,{scope:resultScope,signal});signal.throwIfAborted();
      if(!response.ok||!response.resultRef?.resultId)throw new HttpRouteError(response.error??"application task tool failed",422);
      const result=await readFreeApplicationTaskResult(context,scope,job,step.id,response.resultRef.resultId);signal.throwIfAborted();
      await resolveFreeApplicationJobAuthority(context,scope,job,true);signal.throwIfAborted();return result;
    };
    let result:ToolResultRecord;
    try{result=await run(step.input);}catch(error){signal.throwIfAborted();throw error;}
    await update({executionSafety:"not_started",resultRefs:[...job.resultRefs,{stepId:step.id,resultId:result.resultId,sha256:result.sha256}]});
  }
  signal.throwIfAborted();await resolveFreeApplicationJobAuthority(context,scope,job,true);signal.throwIfAborted();
}
