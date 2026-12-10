import type {PlatformOperationJobAdmission,PlatformOperationJobRef} from "#shared/platform-operations";
import type {WorkflowRunSummary,WorkflowBusinessResult} from "#shared/workflow-orchestration";
import type {PlatformOperationTaskBinding,PlatformOperationTaskRecoveredAdmission,PlatformOperationTaskSnapshot} from "../platform/operations/platform_operation_completion_contract.js";
import type {ExecutionServices} from "./workflow_execution_service.js";
import type {WorkflowProjectScope} from "./workflow_catalog_service.js";
import type {WorkflowNativeInvocationOptions} from "./workflow_native_authority.js";
import type {WorkflowRunView} from "./workflow_run_store.js";
import {platformOperationAuthorityDigest as hash} from "../platform/operations/platform_operation_project_authority.js";
import {WorkflowRunError,workflowToken} from "./workflow_run_model.js";
import {assertWorkflowTaskOrigin,assertWorkflowTaskPublication,authorizeWorkflowTaskView,assertWorkflowTaskHead} from "./workflow_task_authority.js";
import {workflowTaskRequest,workflowTaskJob,type WorkflowTaskRequest} from "./workflow_task_contract.js";
import {projectWorkflowTaskCompletion} from "./workflow_task_completion.js";
import {bindPlatformModelAccessContext,readPlatformModelAccessContext,capturePlatformModelAuthorityCredential} from "../platform/model-resources/platform_model_access_context.js";

export interface WorkflowTaskHost {
  start(scope:WorkflowProjectScope,actor:string,request:WorkflowTaskRequest,options:WorkflowNativeInvocationOptions):Promise<WorkflowRunSummary>;
  result(scope:WorkflowProjectScope,actor:string,runId:string,options:WorkflowNativeInvocationOptions):Promise<WorkflowBusinessResult>;
  cancel(scope:WorkflowProjectScope,actor:string,runId:string,revision:number,options:WorkflowNativeInvocationOptions):Promise<WorkflowRunSummary>;
}
/** A trusted completion adapter over the existing native queue; it owns no worker, timer or result copy. */
export class WorkflowTaskService {
  constructor(private readonly services:ExecutionServices,private readonly host:WorkflowTaskHost) {}
  async admit(scope:WorkflowProjectScope,actor:string,input:Readonly<Record<string,unknown>>,options:WorkflowNativeInvocationOptions) {
    const request=workflowTaskRequest(input);assertWorkflowTaskOrigin(options);
    const recovered=await this.recover(scope,actor,input,options);if(recovered)return recovered.admission;
    await this.host.start(scope,actor,request,options);
    const view=await this.requestView(scope,actor,request,options,"control");
    return {phase:"admitted",job:workflowTaskJob(view.checkpoint)};
  }
  async recover(scope:WorkflowProjectScope,actor:string,input:Readonly<Record<string,unknown>>,options:WorkflowNativeInvocationOptions):Promise<PlatformOperationTaskRecoveredAdmission|null> {
    assertWorkflowTaskOrigin(options);const request=workflowTaskRequest(input),runId=this.runId(scope,actor,request);
    const found=await this.services.store.get(scope,runId);if(!found)return null;
    // Existing but incompatible is an error, never an instruction to dispatch again.
    const view=await this.requestView(scope,actor,request,options,"control");
    const bounded=await assertWorkflowTaskHead(this.services,scope,actor,view,options,"control",true);
    const admission={phase:"admitted",job:workflowTaskJob(view.checkpoint)};
    const model=readPlatformModelAccessContext(bounded.access);if(!model)throw new WorkflowRunError("original_credential_forbidden");
    const expiresAt=view.checkpoint.authority!.admission.expiresAt;
    if(expiresAt<=Date.now())throw new WorkflowRunError("original_credential_forbidden");
    const access=bindPlatformModelAccessContext({...bounded.access},model,async()=>{
      if(expiresAt<=Date.now())throw new WorkflowRunError("original_credential_forbidden");
      const actual=await capturePlatformModelAuthorityCredential(bounded.access);
      if(!actual||expiresAt<=Date.now()||hash(actual.reference)!==hash(view.checkpoint.authority!.admission.credential))throw new WorkflowRunError("original_credential_forbidden");
      return {...actual,expiresAt:new Date(Math.min(expiresAt,actual.expiresAt?Date.parse(actual.expiresAt):Infinity)).toISOString()};
    });
    return {admission,access};
  }
  async bind(scope:WorkflowProjectScope,actor:string,input:Readonly<Record<string,unknown>>,job:PlatformOperationJobRef,options:WorkflowNativeInvocationOptions):Promise<PlatformOperationTaskBinding> {
    const request=workflowTaskRequest(input),view=await this.requestView(scope,actor,request,options,"read");
    const cp=view.checkpoint,current=workflowTaskJob(cp);
    if(job.provider!==current.provider||job.jobId!==current.jobId||job.attempt!==1||job.createdAt!==current.createdAt)throw new WorkflowRunError("task_admission_mismatch");
    const value={workflowId:cp.workflowId,workflowVersion:cp.workflowVersion,definitionDigest:cp.definitionDigest,inputSha256:hash(cp.input),requestSha256:hash(request),idempotencyKey:request.idempotencyKey,runAttempt:1,runCreatedAt:cp.createdAt,authorityFingerprint:hash(cp.authority)};
    await assertWorkflowTaskHead(this.services,scope,actor,view,options,"read",true);
    return {job:current,target:{kind:"project"},authorityExpiresAt:new Date(cp.authority!.admission.expiresAt).toISOString(),value};
  }
  async read(scope:WorkflowProjectScope,actor:string,binding:Readonly<PlatformOperationTaskBinding>,options:WorkflowNativeInvocationOptions):Promise<PlatformOperationTaskSnapshot> {
    const view=await this.bindingView(scope,actor,binding,options,"read"),cp=view.checkpoint,job=workflowTaskJob(cp);
    const initial=await authorizeWorkflowTaskView(this.services,scope,actor,view,options,"read");
    let snapshot:PlatformOperationTaskSnapshot;
    if(cp.status==="canceled")snapshot={job,status:"cancelled"};
    else if(["completed","failed","interrupted","rejected"].includes(cp.status)) {
      const result=cp.status==="completed"?await this.host.result(scope,actor,cp.runId,options):undefined;
      snapshot={job,status:"completed",data:projectWorkflowTaskCompletion(cp,result),...(cp.status!=="completed"?{isError:true}:{})};
    }else snapshot={job,status:"working"};
    const final=await assertWorkflowTaskHead(this.services,scope,actor,view,options,"read",snapshot.status==="working");
    if(hash(initial.access.principal)!==hash(final.access.principal))throw new WorkflowRunError("original_credential_forbidden");
    options.signal?.throwIfAborted();return snapshot;
  }
  async cancel(scope:WorkflowProjectScope,actor:string,binding:Readonly<PlatformOperationTaskBinding>,options:WorkflowNativeInvocationOptions) {
    const view=await this.bindingView(scope,actor,binding,options,"control");
    if(["completed","failed","rejected","interrupted","canceled"].includes(view.checkpoint.status)){await assertWorkflowTaskHead(this.services,scope,actor,view,options,"control");return;}
    await this.host.cancel(scope,actor,view.checkpoint.runId,view.revision,options);
    await this.bindingView(scope,actor,binding,options,"control");
  }
  private runId(scope:WorkflowProjectScope,actor:string,request:WorkflowTaskRequest){return `run-${workflowToken(scope.organizationId,scope.spaceId,scope.projectId,actor,request.idempotencyKey)}`;}
  private async requestView(scope:WorkflowProjectScope,actor:string,request:WorkflowTaskRequest,options:WorkflowNativeInvocationOptions,purpose:"read"|"control"):Promise<WorkflowRunView> {
    const view=await this.services.store.get(scope,this.runId(scope,actor,request));if(!view)throw new WorkflowRunError("run_unavailable");
    const cp=view.checkpoint;
    if(cp.workflowId!==request.workflowId||cp.workflowVersion!==request.version||cp.definitionDigest!==request.expectedDefinitionDigest||hash(cp.input)!==hash(request.input))throw new WorkflowRunError("idempotency_conflict");
    await authorizeWorkflowTaskView(this.services,scope,actor,view,options,purpose);return view;
  }
  private async bindingView(scope:WorkflowProjectScope,actor:string,binding:Readonly<PlatformOperationTaskBinding>,options:WorkflowNativeInvocationOptions,purpose:"read"|"control") {
    if(binding.target.kind!=="project")throw new WorkflowRunError("task_admission_mismatch");
    const pin=binding.value;
    if(Object.keys(pin).some(key=>!["workflowId","workflowVersion","definitionDigest","inputSha256","requestSha256","idempotencyKey","runAttempt","runCreatedAt","authorityFingerprint"].includes(key)))throw new WorkflowRunError("task_admission_mismatch");
    const view=await this.services.store.get(scope,binding.job.jobId);if(!view)throw new WorkflowRunError("run_unavailable");
    const cp=view.checkpoint,request=workflowTaskRequest({workflowId:pin.workflowId,version:pin.workflowVersion,expectedDefinitionDigest:pin.definitionDigest,idempotencyKey:pin.idempotencyKey,input:cp.input});
    if(this.runId(scope,actor,request)!==cp.runId||request.workflowId!==cp.workflowId||request.version!==cp.workflowVersion||request.expectedDefinitionDigest!==cp.definitionDigest||hash(request)!==pin.requestSha256||hash(cp.input)!==pin.inputSha256||pin.runAttempt!==1||pin.runCreatedAt!==cp.createdAt||pin.authorityFingerprint!==hash(cp.authority)
      ||binding.job.provider!==workflowTaskJob(cp).provider||binding.job.attempt!==1||binding.job.createdAt!==cp.createdAt||binding.authorityExpiresAt!==new Date(cp.authority?.admission.expiresAt??0).toISOString())throw new WorkflowRunError("task_admission_mismatch");
    await authorizeWorkflowTaskView(this.services,scope,actor,view,options,purpose);return view;
  }
}
