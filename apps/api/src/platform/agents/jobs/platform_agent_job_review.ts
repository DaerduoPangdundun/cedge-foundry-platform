import {createHash} from "node:crypto";
import type {PlatformAgentJobRecord} from "#shared/agents";
import type {PlatformResourceKernelPersistence} from "../../resources/platform_resource_kernel.js";

export interface AgentJobReview {
  agentId:string;jobId:string;projectId:string;resourceId:string;status:"claimed"|"resolved";
  ownerUserId:string;note:string;reviewedBy:string;reviewedAt:string;sourceUpdatedAt:string;
}
type Scope={organizationId:string;spaceId:string;projectId:string;resourceId:string};
const KIND="platform.agent-job-review";
export class PlatformAgentJobReviewService {
  constructor(private readonly resources:PlatformResourceKernelPersistence,
    private readonly lock:<T>(key:string,task:()=>Promise<T>)=>Promise<T>,private readonly namespace:string) {}
  private key(scope:Scope,agentId:string,jobId:string) {
    if(!scope.organizationId||!scope.spaceId||!scope.projectId||!scope.resourceId||!agentId||!jobId)throw new Error("Job review requires exact tenant and Agent resource scope");
    return `agent-job-review/${createHash("sha256").update(JSON.stringify([scope.projectId,scope.resourceId,agentId,jobId])).digest("hex")}`;
  }
  async get(scope:Scope,agentId:string,jobId:string) {
    const row=await this.resources.getResource<AgentJobReview>(this.namespace,this.key(scope,agentId,jobId),scope);
    if(!row)return null;
    if(row.kindId!==KIND||row.projectId!==scope.projectId||row.body.resourceId!==scope.resourceId)throw new Error("Job review scope mismatch");
    return {revision:row.revision,...row.body};
  }
  async update(scope:Scope,job:PlatformAgentJobRecord,actor:{id:string;admin:boolean},input:{status:"claimed"|"resolved";note:string;expectedRevision:number;expectedJobUpdatedAt:string}) {
    if(!actor.id||!input.note.trim()||input.note.length>4000)throw Object.assign(new Error("An accountable operator and handling note are required"),{status:422});
    if(job.projectId!==scope.projectId||job.resourceId!==scope.resourceId)throw Object.assign(new Error("Agent job not found in project"),{status:404});
    if(!["failed","canceled"].includes(job.status)||job.updatedAt!==input.expectedJobUpdatedAt)throw Object.assign(new Error("Agent job changed or is not a terminal exception; refresh first"),{status:409});
    const resourceId=this.key(scope,job.agentId,job.jobId);
    return this.lock(`agent-review:${scope.organizationId}:${scope.spaceId}:${resourceId}`,async()=>{
      const current=await this.get(scope,job.agentId,job.jobId);
      if((current?.revision??0)!==input.expectedRevision)throw Object.assign(new Error("Another operator updated this review; refresh first"),{status:409});
      if(current&&current.ownerUserId!==actor.id&&!actor.admin)throw Object.assign(new Error("This exception is assigned to another operator"),{status:403});
      if(input.status==="resolved"&&!current)throw Object.assign(new Error("Claim the exception before recording its resolution"),{status:409});
      const now=new Date().toISOString();
      const body:AgentJobReview={agentId:job.agentId,jobId:job.jobId,projectId:scope.projectId,resourceId:scope.resourceId,status:input.status,
        ownerUserId:input.status==="claimed"?actor.id:current!.ownerUserId,note:input.note.trim(),reviewedBy:actor.id,reviewedAt:now,sourceUpdatedAt:job.updatedAt};
      await this.resources.registerKind({...scope,namespace:this.namespace,kindId:KIND,displayName:"Agent exception handling",scope:"project",lifecycle:"versioned",currentSchemaVersion:1});
      const row=await this.resources.upsertResource({...scope,namespace:this.namespace,resourceId,kindId:KIND,name:job.jobId,schemaVersion:1,body,changedBy:actor.id,changedAt:now});
      return {revision:row.revision,...body};
    });
  }
}
