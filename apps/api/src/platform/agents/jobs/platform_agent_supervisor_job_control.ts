import type { AgentGoalAssignment, PlatformAgentJobRecord } from "#shared/agents";
import type { SupervisorJobControl } from "../../agent-supervision/platform_agent_supervision.js";
import type { AgentGoalState } from "../../agent-supervision/platform_agent_supervision_storage.js";
import type { PlatformAgentJobStore } from "./platform_agent_job_store.js";
import type { PlatformAgentRunStore } from "../runs/platform_agent_run_store.js";
import { assignmentAgent } from "../../agent-supervision/platform_agent_supervision.js";
import { assignmentEnqueueKey } from "../../agent-supervision/platform_agent_supervision.js";
import { agentJobEnqueueDigest } from "./platform_agent_job_idempotency.js";
import { agentPublicationPin } from "../registry/platform_agent_publication.js";
import { goalJobMatches } from "../../agent-supervision/platform_agent_supervision.js";
import { PlatformAgentError } from "../models/platform_agent_model.js";
import {closedAgentJobModelUsage} from "../models/platform_agent_job_model_budget.js";
import type {PlatformExecutionKernelPersistence} from "../../executions/platform_execution_kernel.js";

export function createSupervisorJobControl(namespace:string,store:Pick<PlatformAgentJobStore,"loadJobRecord"|"saveJob">&Pick<PlatformAgentRunStore,"loadRunRecord">&{
  cancelProgress:(progress:PlatformAgentJobRecord["progress"],at:string,reason:string)=>PlatformAgentJobRecord["progress"];modelKernel?:PlatformExecutionKernelPersistence
}):SupervisorJobControl {
  async function read(state:AgentGoalState,a:AgentGoalAssignment){
    const target=assignmentAgent(state,a),publication=agentPublicationPin(target.snapshot);
    const id=`agent-job-${agentJobEnqueueDigest(namespace,{...target.filters,createdBy:state.goal.actor,publication},assignmentEnqueueKey(state,a))}`;
    if(a.jobId&&a.jobId!==id)throw new PlatformAgentError("Supervisor read/stop target differs from its stable enqueue identity",409);
    const job=await store.loadJobRecord(id,target.filters);if(!job)return null;
    if(!state.assignments.some(value=>value.id===a.id)||!goalJobMatches(state,job,a.role,a)||job.createdBy!==state.goal.actor
      ||job.publication?.version!==publication.version||job.publication.digest!==publication.digest)throw new PlatformAgentError("Supervisor read/stop target escaped its exact Job authority",409);
    return job;
  }
  return {
    read,
    modelUsage:async(state,a,job)=>{
      const current=await read(state,{...a,jobId:job.jobId});if(!current||current.status!==job.status)throw new PlatformAgentError("Model accounting Job outcome changed",409);
      return closedAgentJobModelUsage({kernel:store.modelKernel,namespace,draft:assignmentAgent(state,a).snapshot,job:current,notAfter:state.assignments.find(value=>value.id===a.id)?.executionDeadline?.notAfter});
    },
    cancel:async(state,a,job)=>{
      const current=await read(state,{...a,jobId:job.jobId});
      if(!current||["completed","failed","canceled","cancel_requested"].includes(current.status))return;
      const at=new Date().toISOString(),reason="Supervisor mandate paused, stopped or superseded",running=current.status==="running";
      await store.saveJob({...current,status:running?"cancel_requested":"canceled",updatedAt:at,updatedBy:state.goal.actor,canceledAt:at,cancelReason:reason,
        ...(running?{}:{cancellationCompletedAt:at,workerId:undefined,leaseToken:undefined,leaseUntil:undefined}),progress:store.cancelProgress(current.progress,at,reason)});
    },
    run:async(state,a,job)=>{
      if(!goalJobMatches(state,job,a.role,a))throw new PlatformAgentError("Supervisor result escaped its exact Job authority",409);
      return job.result?.runId?store.loadRunRecord(job.result.runId,{organizationId:state.goal.organizationId,spaceId:state.goal.spaceId}):null;
    }
  };
}
