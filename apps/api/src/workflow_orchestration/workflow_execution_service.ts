import {AsyncLocalStorage} from "node:async_hooks";
import {WorkflowTaskService} from "./workflow_task_service.js";
import {assertWorkflowTaskPublication} from "./workflow_task_authority.js";
import type {WorkflowTaskRequest} from "./workflow_task_contract.js";
import type {NativeWorkflowOperationProvider,NativeWorkflowOutputReadSession} from "../platform/operations/platform_operation_native_workflow_provider.js";
import type {NativeWorkflowCredentialSelection,NativeWorkflowCredentialPurpose} from "../platform/operations/platform_operation_native_workflow_credential.js";
import type {PlatformPrincipal} from "#shared/identity";
import type {WorkflowOperationProjection,WorkflowNativeOutputRead} from "#shared/workflow-orchestration";
import {authorizeWorkflowNativeChild,resolveWorkflowNativeChildAuthority} from "./workflow_native_child_authority.js";
import {normalizeWorkflowOperationProjection,type WorkflowOperationOutputReceipt} from "./workflow_native_operation_model.js";
import {copyPlatformModelAccessContext} from "../platform/model-resources/platform_model_access_context.js";
import {projectWorkflowBusinessResult} from "./workflow_business_result.js";
import {platformModelAccessHasAdditionalAuthority} from "../platform/model-resources/platform_model_access_context.js";
import {assertWorkflowNativeAction,captureWorkflowNativeAuthority,restoreWorkflowNativeAuthority,requireWorkflowNativeOwner,requireWorkflowNativeCaller,type WorkflowNativeInvocationOptions,type WorkflowNativeAuthorityServices,type WorkflowOutputReceipt,type WorkflowBusinessResult,type WorkflowResultSelection} from "./workflow_native_authority.js";
import {platformOperationAuthorityDigest} from "../platform/operations/platform_operation_project_authority.js";
import {intersectPlatformPrincipal} from "../platform/identity/access/platform_principal_authority.js";
import {createWorkflowRun,retryWorkflowRun,type WorkflowInvocationResult} from "./workflow_run_transitions.js";
import type {WorkflowRunCheckpoint,WorkflowInvocationCommand,WorkflowJson} from "./workflow_run_model.js";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import { isDeepStrictEqual } from "node:util";
import type { WorkflowDefinition, WorkflowRunSummary, WorkflowVersionRecord } from "#shared/workflow-orchestration";
import type { PlatformExecutionCursor } from "../platform/executions/platform_execution_kernel.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { PlatformProjectError } from "../platform/projects/model/platform_project_errors.js";
import type { WorkflowCatalogService, WorkflowProjectScope } from "./workflow_catalog_service.js";
import { resolveWorkflowProjectAccess, type WorkflowExecutionAccess } from "./workflow_execution_access.js";
import { WorkflowRunError, workflowRunCanCancel, workflowRunCanRetry, workflowRequesterReviewAllowed, workflowActor, workflowIdentifier, workflowJson, workflowRunDefinition, workflowToken } from "./workflow_run_model.js";
import type { WorkflowRunStore, WorkflowRunView } from "./workflow_run_store.js";
import { workflowRunProgress } from "./workflow_run_progress.js";

export interface ExecutionServices extends WorkflowNativeAuthorityServices {
  nativeOperations?:NativeWorkflowOperationProvider;
  executionEnabled?:(scope:WorkflowProjectScope)=>boolean;
  authorizeOutput?:(scope:WorkflowProjectScope,checkpoint:WorkflowRunCheckpoint,nodeId:string,output:WorkflowJson,receipt:WorkflowOutputReceipt,access:PlatformObjectSetAccessRequest)=>Promise<void>;
  auth: PlatformAuthService;
  projects: PlatformProjectService;
  store: Pick<WorkflowRunStore, "get" | "create" | "decide" | "list" | "cancel" | "retry">;
  catalog: Pick<WorkflowCatalogService, "getVersion">;
  /** Current dependency versions/resources/roles, resolved by a trusted server adapter. */
  authorizeDefinition: (scope: WorkflowProjectScope, definition: WorkflowDefinition, access: WorkflowExecutionAccess) => Promise<void>;
  now?: () => string;
}
export interface WorkflowStartRequest { workflowId: string; version: number; idempotencyKey: string; input: unknown }

/** Authenticated callers supply actor IDs from the verified session, never from the request body. */
export class WorkflowExecutionService {
  private readonly childClosure=new AsyncLocalStorage<boolean>();
  readonly tasks:WorkflowTaskService;
  constructor(private readonly services: ExecutionServices) {
    if (typeof services.authorizeDefinition !== "function") throw new WorkflowRunError("execution_authority_unavailable");
    this.tasks=new WorkflowTaskService(services,{
      start:(scope,actor,request,options)=>this.startNative(scope,actor,request,options,request),
      result:(scope,actor,runId,options)=>this.readResultNative(scope,actor,runId,options),
      cancel:(scope,actor,runId,revision,options)=>this.cancelNative(scope,actor,runId,revision,options)
    });
  }
  /** Used by the internal driver before each node, including branches and approval waits. */
  async authorizeRequester(scope: WorkflowProjectScope,checkpoint:WorkflowRunCheckpoint,phase:"transition"|"dispatch"|"commit"|"control"="transition"):Promise<WorkflowNativeInvocationOptions> {
    const options=await restoreWorkflowNativeAuthority(this.services,scope,checkpoint,phase==="control"?"control":"use");
    let access:WorkflowExecutionAccess;
    try {access=await resolveWorkflowProjectAccess(scope,checkpoint.requesterId,"write",this.services,undefined,options);}catch(error){if(error instanceof PlatformProjectError&&[403,404,410].includes(error.status))throw new WorkflowRunError(error.status===410?"project_archived":"project_forbidden");throw error;}
    const version=await this.services.catalog.getVersion(scope,checkpoint.workflowId,checkpoint.workflowVersion);
    if(!version)throw new WorkflowRunError("workflow_version_unavailable");
    const definition=workflowRunDefinition(version,checkpoint);
    if(phase!=="control"){this.runPermissions(definition,access);if(!checkpoint.nativeIntent||phase==="dispatch")await this.services.authorizeDefinition({...scope},structuredClone(definition),access);}
    if(phase==="dispatch") {
      const node=definition.nodes.find(node=>node.id===checkpoint.nodeId);
      if(node?.kind==="logic"||node?.kind==="operation") {
        for(const ref of Object.values(node.inputs))if(ref.source==="step")await this.authorizeNodeOutput(scope,checkpoint,ref.nodeId,options.access,new Set());
      }
    }
    await restoreWorkflowNativeAuthority(this.services,scope,checkpoint,phase==="control"?"control":"use");return options;
  }
  async authorizeInvocationResult(scope:WorkflowProjectScope,checkpoint:WorkflowRunCheckpoint,command:WorkflowInvocationCommand,outcome:WorkflowInvocationResult):Promise<void> {
    const options=await this.authorizeRequester(scope,checkpoint,checkpoint.cancellationRequestedAt&&checkpoint.nativeIntent?"control":"commit");
    if(outcome.ok&&outcome.outputReceipt) {
      if(outcome.outputReceipt.nodeId!==command.nodeId||outcome.outputReceipt.invocationId!==command.id
        ||outcome.outputReceipt.inputsSha256!==platformOperationAuthorityDigest(command.inputs)||outcome.outputReceipt.outputsSha256!==platformOperationAuthorityDigest(outcome.output))throw new WorkflowRunError("output_receipt_mismatch");
      if(outcome.outputReceipt.kind==="operation")await this.authorizeOperationOutput(scope,checkpoint,outcome.outputReceipt,workflowJson(outcome.output,256000,24),options.access);
      else {if(!this.services.authorizeOutput)throw new WorkflowRunError("result_authority_unavailable");await this.services.authorizeOutput(scope,checkpoint,command.nodeId,workflowJson(outcome.output),outcome.outputReceipt,options.access);}
    }
    await restoreWorkflowNativeAuthority(this.services,scope,checkpoint,checkpoint.cancellationRequestedAt&&checkpoint.nativeIntent?"control":"use");
  }
  async start(scope: WorkflowProjectScope, actorId: string, request: WorkflowStartRequest,options?:WorkflowNativeInvocationOptions): Promise<WorkflowRunSummary> {
    assertWorkflowNativeAction(options,"start");return this.startNative(scope,actorId,request,options);
  }
  private async startNative(scope:WorkflowProjectScope,actorId:string,request:WorkflowStartRequest,options?:WorkflowNativeInvocationOptions,task?:WorkflowTaskRequest):Promise<WorkflowRunSummary> {
    scope = { ...scope };
    this.dispatchEnabled(scope);
    request = { workflowId: request.workflowId, version: request.version, idempotencyKey: request.idempotencyKey, input: workflowJson(request.input, 256_000, 24) };
    const access = await resolveWorkflowProjectAccess(scope, actorId, "write", this.services,undefined,options);
    workflowIdentifier(request.workflowId); workflowActor(request.idempotencyKey);
    if (request.idempotencyKey.length > 128 || !Number.isSafeInteger(request.version) || request.version < 1) throw new WorkflowRunError("invalid_start_request");
    const input = workflowJson(request.input, 256_000, 24);
    const publication = await this.services.catalog.getVersion(scope, request.workflowId, request.version);
    if (!publication) throw new WorkflowRunError("workflow_version_unavailable");
    const version = structuredClone(publication);
    const definition = workflowRunDefinition(version);
    if(task){assertWorkflowTaskPublication(version);if(version.digest!==task.expectedDefinitionDigest)throw new WorkflowRunError("publication_mismatch");}
    if (definition.id !== request.workflowId || definition.projectId !== scope.projectId || version.version !== request.version) throw new WorkflowRunError("publication_mismatch");
    this.runPermissions(definition, access);
    const runId = `run-${workflowToken(scope.organizationId, scope.spaceId, scope.projectId, actorId, request.idempotencyKey)}`;
    const match = async (run: WorkflowRunView) => {
      options=await this.ownerOptions(scope,run.checkpoint,options,true);
      const checkpoint = run.checkpoint;
      if (checkpoint.requesterId !== actorId || checkpoint.workflowId !== request.workflowId || checkpoint.workflowVersion !== request.version || checkpoint.definitionDigest !== version.digest || !isDeepStrictEqual(checkpoint.input, input)) throw new WorkflowRunError("idempotency_conflict");
      return summary(run, false, undefined, true);
    };
    const existing = await this.services.store.get(scope, runId);
    if (existing) return match(existing);
    await this.services.authorizeDefinition({ ...scope }, structuredClone(definition), access);
    this.runPermissions(definition, await resolveWorkflowProjectAccess(scope, actorId, "write", this.services,undefined,options));
    const checkpoint=createWorkflowRun(version,runId,actorId,input,this.now());
    const authority=await captureWorkflowNativeAuthority(this.services,checkpoint,options!);
    try {
      const created=await this.services.store.create(scope,version,runId,actorId,input,this.now(),authority,async()=>{this.dispatchEnabled(scope);await this.authorizeRequester(scope,{...checkpoint,schemaVersion:2,authority});await this.ownerOptions(scope,{...checkpoint,schemaVersion:2,authority},options,true);await resolveWorkflowProjectAccess(scope,actorId,"write",this.services,undefined,options);});
      await this.ownerOptions(scope,created.checkpoint,options,true);
      await resolveWorkflowProjectAccess(scope,actorId,"write",this.services,undefined,options);
      return summary(created,false,undefined,true);
    }
    catch (error) {
      if (!(error instanceof WorkflowRunError) || error.code !== "revision_conflict") throw error;
      const winner = await this.services.store.get(scope, runId);
      if (!winner) throw error;
      return match(winner);
    }
  }
  async get(scope: WorkflowProjectScope, actorId: string, runId: string,options?:WorkflowNativeInvocationOptions): Promise<WorkflowRunSummary> {
    scope = { ...scope };
    const access = await resolveWorkflowProjectAccess(scope, actorId, "read", this.services,undefined,options);
    const run = await this.require(scope, runId);
    const versions = new Map<string, Promise<WorkflowVersionRecord | null>>();
    const canDecide = await this.reviewer(scope, actorId, run, true, versions,undefined,options);
    if (run.checkpoint.requesterId !== actorId && !canDecide) throw new WorkflowRunError("run_forbidden");
    const canWrite=this.callerCanWrite(access,options);
    let owner=false;
    if(run.checkpoint.requesterId===actorId&&canWrite) {
      try {await this.ownerOptions(scope,run.checkpoint,options,true,"control");owner=true;}catch { /* A safe summary does not delegate control. */ }
    }
    const result=await this.describe(scope,run,Boolean(canDecide)&&canWrite&&Boolean(this.services.executionEnabled?.(scope)),versions,true,owner);
    await resolveWorkflowProjectAccess(scope,actorId,"read",this.services,undefined,options);
    const finalAccess=await resolveWorkflowProjectAccess(scope,actorId,"read",this.services,undefined,options);
    if(!this.callerCanWrite(finalAccess,options)){result.canCancel=false;result.canRetry=false;result.canDecide=false;}
    result.canRetry&&=Boolean(this.services.executionEnabled?.(scope));
    if(owner) {try {await this.ownerOptions(scope,run.checkpoint,options,true,"control");}catch {result.canCancel=false;result.canRetry=false;}}
    if(canDecide&&!await this.reviewer(scope,actorId,run,true,versions,undefined,options))throw new WorkflowRunError("reviewer_forbidden");
    return result;
  }
  async list(scope: WorkflowProjectScope, actorId: string, view: "mine" | "reviews", limit: number, cursor?: PlatformExecutionCursor,options?:WorkflowNativeInvocationOptions) {
    scope = { ...scope };
    if ((view !== "mine" && view !== "reviews") || !Number.isInteger(limit) || limit < 1 || limit > 100) throw new WorkflowRunError("invalid_run_page");
    const access = await resolveWorkflowProjectAccess(scope, actorId, "read", this.services,undefined,options);
    let roles: string[] = [];
    let administrator = false;
    if (view === "reviews") {
      if (!this.services.auth.resolveHumanObjectSecurityPrincipal) throw new WorkflowRunError("reviewer_authority_unavailable");
      const human = await this.services.auth.resolveHumanObjectSecurityPrincipal(actorId, scope);
      if (!human || human.id !== actorId || human.source !== "verified_session" || !human.roles?.length) return { items: [], canStart: this.callerCanWrite(access,options)&&Boolean(this.services.executionEnabled?.(scope)) };
      roles = intersectPlatformPrincipal(human,access.principal).roles;
      administrator = roles.includes("platform-admin") && Boolean(access.principal.permissions?.includes("platform.admin"));
    }
    const page = await this.services.store.list(scope, { limit, cursor, ...(view === "mine" ? { requesterId: actorId } : { approvalOnly: true }) });
    const eligible = page.runs.filter(run => view === "mine" || ((run.checkpoint.requesterId !== actorId || administrator) && run.checkpoint.approval?.roleIds.some(role => roles.includes(role))));
    const versions = new Map<string, Promise<WorkflowVersionRecord | null>>();
    const described = await Promise.all(eligible.map(async run => {
      const reviewer = view === "reviews" ? await this.reviewer(scope, actorId, run, true, versions,undefined,options) : null;
      if (view === "reviews" && !reviewer) return null;
      let canControl=false;
      if(run.checkpoint.requesterId===actorId&&this.callerCanWrite(access,options)) {
        try {await this.ownerOptions(scope,run.checkpoint,options,true,"control");canControl=true;}catch { /* Summary remains readable without execution delegation. */ }
      }
      const result=await this.describe(scope,run,Boolean(reviewer)&&this.callerCanWrite(access,options)&&Boolean(this.services.executionEnabled?.(scope)),versions,false,canControl);
      result.canRetry&&=Boolean(this.services.executionEnabled?.(scope));return result;
    }));
    const items = described.filter((run): run is WorkflowRunSummary => run !== null);
    const finalAccess=await resolveWorkflowProjectAccess(scope,actorId,"read",this.services,undefined,options);
    if(!this.callerCanWrite(finalAccess,options))for(const item of items){item.canCancel=false;item.canRetry=false;item.canDecide=false;}
    if(!this.services.executionEnabled?.(scope))for(const item of items){item.canRetry=false;item.canDecide=false;}
    return { items, nextCursor: page.nextCursor, canStart: this.callerCanWrite(finalAccess,options)&&Boolean(this.services.executionEnabled?.(scope)) };
  }
  async decide(scope: WorkflowProjectScope, actorId: string, runId: string, expectedRevision: number, approvalId: string, outcome: "approved" | "rejected",options?:WorkflowNativeInvocationOptions): Promise<WorkflowRunSummary> {
    scope = { ...scope };assertWorkflowNativeAction(options,"decide");this.dispatchEnabled(scope);
    await resolveWorkflowProjectAccess(scope, actorId, "write", this.services,undefined,options);
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1 || expectedRevision >= Number.MAX_SAFE_INTEGER || !["approved", "rejected"].includes(outcome)) throw new WorkflowRunError("invalid_decision");
    workflowActor(approvalId);
    const run = await this.require(scope, runId), reviewer = await this.reviewer(scope, actorId, run, true,undefined,undefined,options);
    if (!reviewer) throw new WorkflowRunError("reviewer_forbidden");
    if (run.revision !== expectedRevision || run.checkpoint.approval?.id !== approvalId) throw new WorkflowRunError("approval_conflict");
    const publication = await this.services.catalog.getVersion(scope, run.checkpoint.workflowId, run.checkpoint.workflowVersion);
    if (!publication) throw new WorkflowRunError("workflow_version_unavailable");
    const version = structuredClone(publication);
    workflowRunDefinition(version, run.checkpoint);
    await this.authorizeRequester(scope,run.checkpoint);
    await resolveWorkflowProjectAccess(scope, actorId, "write", this.services,undefined,options);
    const currentReviewer = await this.reviewer(scope, actorId, run, true, undefined, version,options);
    if (!currentReviewer) throw new WorkflowRunError("reviewer_forbidden");
    const decided = await this.services.store.decide(scope, runId, expectedRevision, version, approvalId, { id: actorId, ...currentReviewer },outcome,this.now(),async()=>{this.dispatchEnabled(scope);await requireWorkflowNativeCaller(scope,actorId,options,true);await resolveWorkflowProjectAccess(scope,actorId,"write",this.services,undefined,options);if(!await this.reviewer(scope,actorId,run,true,undefined,version,options))throw new WorkflowRunError("reviewer_forbidden");await this.authorizeRequester(scope,run.checkpoint);});
    await requireWorkflowNativeCaller(scope,actorId,options,true);
    return summary(decided, false, version, run.checkpoint.requesterId === actorId);
  }
  async cancel(scope: WorkflowProjectScope, actorId: string, runId: string, expectedRevision: number,options?:WorkflowNativeInvocationOptions): Promise<WorkflowRunSummary> {
    assertWorkflowNativeAction(options,"cancel");return this.cancelNative(scope,actorId,runId,expectedRevision,options);
  }
  private async cancelNative(scope:WorkflowProjectScope,actorId:string,runId:string,expectedRevision:number,options?:WorkflowNativeInvocationOptions):Promise<WorkflowRunSummary> {
    scope = { ...scope };
    await resolveWorkflowProjectAccess(scope, actorId, "write", this.services,undefined,options);
    const run = await this.controlRun(scope, actorId, runId, expectedRevision);
    options=await this.ownerOptions(scope,run.checkpoint,options,true,"control");
    if (run.checkpoint.cancellationRequestedAt && ["cancel_requested", "canceled"].includes(run.checkpoint.status)) return summary(run, false, undefined, true);
    await resolveWorkflowProjectAccess(scope, actorId, "write", this.services,undefined,options);
    const canceled=await this.services.store.cancel(scope,runId,expectedRevision,this.now(),async()=>{await this.ownerOptions(scope,run.checkpoint,options,true,"control");await resolveWorkflowProjectAccess(scope,actorId,"write",this.services,undefined,options);});
    await this.ownerOptions(scope,canceled.checkpoint,options,true,"control");
    return summary(canceled,false,undefined,true);
  }
  async retry(scope: WorkflowProjectScope, actorId: string, runId: string, expectedRevision: number,options?:WorkflowNativeInvocationOptions): Promise<WorkflowRunSummary> {
    scope = { ...scope };assertWorkflowNativeAction(options,"retry");this.dispatchEnabled(scope);
    const access = await resolveWorkflowProjectAccess(scope, actorId, "write", this.services,undefined,options);
    const run = await this.controlRun(scope, actorId, runId, expectedRevision);
    options=await this.ownerOptions(scope,run.checkpoint,options,true);
    if (!workflowRunCanRetry(run.checkpoint)) throw new WorkflowRunError("retry_conflict");
    const publication = await this.services.catalog.getVersion(scope, run.checkpoint.workflowId, run.checkpoint.workflowVersion);
    if (!publication) throw new WorkflowRunError("workflow_version_unavailable");
    const version = structuredClone(publication), definition = workflowRunDefinition(version, run.checkpoint);
    this.runPermissions(definition, access);
    await this.services.authorizeDefinition({ ...scope }, structuredClone(definition), access);
    this.runPermissions(definition, await resolveWorkflowProjectAccess(scope, actorId, "write", this.services,undefined,options));
    const next=retryWorkflowRun(version,run.checkpoint,this.now());
    const authority=await captureWorkflowNativeAuthority(this.services,next,options!,run.checkpoint.authority!.initialOrigin);
    const retried=await this.services.store.retry(scope,runId,expectedRevision,version,this.now(),authority,async()=>{this.dispatchEnabled(scope);await this.ownerOptions(scope,{...next,schemaVersion:2,authority},options,true);await this.authorizeRequester(scope,{...next,schemaVersion:2,authority});});
    await this.ownerOptions(scope,retried.checkpoint,options,true);
    return summary(retried,false,version,true);
  }
  async readResult(scope:WorkflowProjectScope,actorId:string,runId:string,options?:WorkflowNativeInvocationOptions,selection?:WorkflowResultSelection):Promise<WorkflowBusinessResult> {
    assertWorkflowNativeAction(options,"result");return this.readResultNative(scope,actorId,runId,options,selection);
  }
  private async readResultNative(scope:WorkflowProjectScope,actorId:string,runId:string,options?:WorkflowNativeInvocationOptions,selection?:WorkflowResultSelection):Promise<WorkflowBusinessResult> {
    await resolveWorkflowProjectAccess(scope,actorId,"read",this.services,undefined,options);
    const run=await this.require(scope,runId);
    if(run.checkpoint.requesterId!==actorId||run.checkpoint.status!=="completed")throw new WorkflowRunError("result_forbidden");
    const caller=await this.ownerOptions(scope,run.checkpoint,options);
    const beforeProofs=new Set<string>();
    for(const nodeId of Object.keys(run.checkpoint.outputs))await this.authorizeNodeOutput(scope,run.checkpoint,nodeId,caller.access,new Set(),beforeProofs);
    const fresh=await this.require(scope,runId);
    if(fresh.revision!==run.revision||platformOperationAuthorityDigest(fresh.checkpoint.outputs)!==platformOperationAuthorityDigest(run.checkpoint.outputs))throw new WorkflowRunError("revision_conflict");
    await this.ownerOptions(scope,run.checkpoint,options);
    await resolveWorkflowProjectAccess(scope,actorId,"read",this.services,undefined,options);
    const afterProofs=new Set<string>();
    for(const nodeId of Object.keys(run.checkpoint.outputs))await this.authorizeNodeOutput(scope,run.checkpoint,nodeId,caller.access,new Set(),afterProofs);
    await this.ownerOptions(scope,run.checkpoint,options);
    return projectWorkflowBusinessResult(run.checkpoint,selection);
  }
  private async authorizeNodeOutput(scope:WorkflowProjectScope,checkpoint:WorkflowRunCheckpoint,nodeId:string,access:PlatformObjectSetAccessRequest,seen:Set<string>,verified=new Set<string>(),nativeReads?:ReadonlyMap<string,NativeWorkflowOutputReadSession>):Promise<void> {
    if(verified.has(nodeId))return;
    if(seen.has(nodeId))throw new WorkflowRunError("output_receipt_mismatch");seen.add(nodeId);
    const receipt=checkpoint.outputReceipts?.[nodeId],output=checkpoint.outputs[nodeId];
    if(!receipt||!Object.hasOwn(checkpoint.outputs,nodeId))throw new WorkflowRunError("result_authority_unavailable");
    if(receipt.workflowRunId!==checkpoint.runId||receipt.nodeId!==nodeId||platformOperationAuthorityDigest(output)!==receipt.outputsSha256)throw new WorkflowRunError("output_receipt_mismatch");
    const version=await this.services.catalog.getVersion(scope,checkpoint.workflowId,checkpoint.workflowVersion);
    if(!version)throw new WorkflowRunError("workflow_version_unavailable");const definition=workflowRunDefinition(version,checkpoint),node=definition.nodes.find(node=>node.id===nodeId);
    if(!node||(node.kind!=="logic"&&node.kind!=="agent"&&node.kind!=="operation"))throw new WorkflowRunError("output_receipt_mismatch");
    for(const ref of Object.values(node.inputs))if(ref.source==="step")await this.authorizeNodeOutput(scope,checkpoint,ref.nodeId,access,new Set(seen),verified,nativeReads);
    if(node.kind==="operation"){if(receipt.kind!=="operation")throw new WorkflowRunError("output_receipt_mismatch");await this.authorizeOperationOutput(scope,checkpoint,receipt,output,access,nativeReads?.get(nodeId));}
    else{if(!this.services.authorizeOutput)throw new WorkflowRunError("result_authority_unavailable");await this.services.authorizeOutput(scope,checkpoint,nodeId,output,receipt,access);}verified.add(nodeId);
  }
  /** Provider callback for actual native workers; the returned parent floor is applied by the closed delegate. */
  async authorizeNativeChild(selection:Readonly<NativeWorkflowCredentialSelection>,access:PlatformObjectSetAccessRequest,purpose:NativeWorkflowCredentialPurpose):Promise<PlatformPrincipal>{
    const {principal,checkpoint,node}=await resolveWorkflowNativeChildAuthority(this.services,selection,access,purpose);
    const dependencies=Object.values(node.inputs).filter(ref=>ref.source==="step");
    // No intervening IO follows these paths. The witness already ended with fresh canonical and Project checks.
    if(purpose==="control"||this.childClosure.getStore()||!dependencies.length)return principal;
    await this.childClosure.run(true,async()=>{
      const scope={organizationId:access.organizationId!,spaceId:access.spaceId!,projectId:selection.projectId};
      const project={...access,principal};delete project.resourceId;delete project.resourceType;copyPlatformModelAccessContext(access,project);
      for(let pass=0;pass<2;pass++){const verified=new Set<string>();for(const ref of dependencies)if(ref.source==="step")await this.authorizeNodeOutput(scope,checkpoint,ref.nodeId,project,new Set(),verified);}
    });
    return authorizeWorkflowNativeChild(this.services,selection,access,purpose);
  }
  private async authorizeOperationOutput(scope:WorkflowProjectScope,checkpoint:WorkflowRunCheckpoint,receipt:WorkflowOperationOutputReceipt,output:WorkflowJson,access:PlatformObjectSetAccessRequest,read?:NativeWorkflowOutputReadSession){
    const provider=this.services.nativeOperations;if(!provider||provider.apiName!==receipt.selection.operation.apiName||receipt.workflowRunId!==checkpoint.runId||receipt.outputsSha256!==platformOperationAuthorityDigest(output)||receipt.nativeRunId!==receipt.binding.job.jobId)throw new WorkflowRunError("result_authority_unavailable");
    if(read){await read.authorizeOutput(output,receipt.projection);return;}
    const context=await provider.context(access,receipt.selection,"read");await provider.authorizeOutput(context,receipt.binding,output,receipt.projection);
  }
  async readNativeOutput(scope:WorkflowProjectScope,actorId:string,runId:string,nodeId:string,projection:WorkflowOperationProjection,options?:WorkflowNativeInvocationOptions):Promise<WorkflowNativeOutputRead>{
    assertWorkflowNativeAction(options,"native-result");projection=normalizeWorkflowOperationProjection(projection);
    await resolveWorkflowProjectAccess(scope,actorId,"read",this.services,undefined,options);const run=await this.require(scope,runId),receipt=run.checkpoint.outputReceipts?.[nodeId];
    if(run.checkpoint.requesterId!==actorId||!receipt||receipt.kind!=="operation"||receipt.projection.kind!==projection.kind)throw new WorkflowRunError("result_forbidden");
    const caller=await this.ownerOptions(scope,run.checkpoint,options);
    const provider=this.services.nativeOperations;if(!provider)throw new WorkflowRunError("result_authority_unavailable");
    const context=await provider.context(caller.access,receipt.selection,"read",options?.signal);
    const read=await provider.openOutputRead?.(context,receipt.binding);
    // Only this node can use this owner-issued, request-local session. Dependency
    // receipts retain their independent native authorization and both source passes.
    const nativeReads=read?new Map([[nodeId,read]]):undefined;
    try {
      await this.authorizeNodeOutput(scope,run.checkpoint,nodeId,caller.access,new Set(),new Set(),nativeReads);
      const snapshot=read?await read.read(projection):await provider.read(context,receipt.binding,projection);
      const output=snapshot.data===undefined?undefined:workflowJson(snapshot.data,256000,24,true);
      if(output!==undefined){if(read)await read.authorizeOutput(output,projection);else await provider.authorizeOutput(context,receipt.binding,output,projection);}
      const current=await this.require(scope,runId);
      if(platformOperationAuthorityDigest(current.checkpoint.outputReceipts?.[nodeId])!==platformOperationAuthorityDigest(receipt))throw new WorkflowRunError("output_receipt_mismatch");
      await this.ownerOptions(scope,current.checkpoint,options);
      await this.authorizeNodeOutput(scope,current.checkpoint,nodeId,caller.access,new Set(),new Set(),nativeReads);
      // No previously materialized payload is read again here: the owner must
      // reopen current canonical/source/native/parent authority after the IO above.
      await read?.revalidate();options?.signal?.throwIfAborted();
      return {runId,nodeId,job:snapshot.job,status:snapshot.status,...(output!==undefined?{output,outputSha256:platformOperationAuthorityDigest(output)}:{}),...(snapshot.isError?{isError:true}:{})};
    } finally {read?.close();}
  }
  private async controlRun(scope: WorkflowProjectScope, actorId: string, runId: string, expectedRevision: number): Promise<WorkflowRunView> {
    workflowIdentifier(runId);
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1 || expectedRevision >= Number.MAX_SAFE_INTEGER) throw new WorkflowRunError("invalid_run_revision");
    const run = await this.require(scope, runId);
    if (run.checkpoint.requesterId !== actorId) throw new WorkflowRunError("run_forbidden");
    if (run.revision !== expectedRevision) throw new WorkflowRunError("revision_conflict");
    return run;
  }
  private async require(scope: WorkflowProjectScope, runId: string) {
    const run = await this.services.store.get(scope, runId);
    if (!run) throw new WorkflowRunError("run_not_found");
    return run;
  }
  private async reviewer(scope: WorkflowProjectScope, actorId: string, run: WorkflowRunView, strict: boolean, versions?: Map<string, Promise<WorkflowVersionRecord | null>>, publication?: WorkflowVersionRecord,options?:WorkflowNativeInvocationOptions): Promise<{ roleIds: string[]; permissions: string[] } | null> {
    const approval = run.checkpoint.approval;
    if (run.checkpoint.status !== "waiting_approval" || !approval) return null;
    if (!this.services.auth.resolveHumanObjectSecurityPrincipal) {
      if (actorId === run.checkpoint.requesterId) return null;
      if (strict) throw new WorkflowRunError("reviewer_authority_unavailable");
      return null;
    }
    let definition: WorkflowDefinition | undefined;
    if (actorId === run.checkpoint.requesterId) {
      const key = JSON.stringify([run.checkpoint.workflowId, run.checkpoint.workflowVersion]);
      const pending = publication ? Promise.resolve(publication) : versions?.get(key) ?? this.services.catalog.getVersion(scope, run.checkpoint.workflowId, run.checkpoint.workflowVersion);
      versions?.set(key, pending);
      const version = await pending;
      if (!version) return null;
      definition = workflowRunDefinition(version, run.checkpoint);
      if (approval.nodeId !== run.checkpoint.nodeId) return null;
    }
    const human = await this.services.auth.resolveHumanObjectSecurityPrincipal(actorId, { organizationId: scope.organizationId, spaceId: scope.spaceId });
    if (!human || human.id !== actorId || human.source !== "verified_session" || !approval.roleIds.some(role => human.roles?.includes(role))) return null;
    const caller=await requireWorkflowNativeCaller(scope,actorId,options);
    const bounded=intersectPlatformPrincipal(human,caller.access.principal!);
    const reviewer = { roleIds: [...(bounded.roles ?? [])], permissions: [...(bounded.permissions ?? [])] };
    if (definition && !workflowRequesterReviewAllowed(definition, approval.nodeId, reviewer)) return null;
    return reviewer;
  }
  private async ownerOptions(scope:WorkflowProjectScope,checkpoint:WorkflowRunCheckpoint,options:WorkflowNativeInvocationOptions|undefined,write=false,purpose:"read"|"use"|"control"=write?"use":"read"):Promise<WorkflowNativeInvocationOptions> {
    const bounded=await requireWorkflowNativeOwner(this.services,scope,checkpoint,options,write,purpose);
    await resolveWorkflowProjectAccess(scope,checkpoint.requesterId,write?"write":"read",this.services,undefined,bounded);return bounded;
  }
  private callerCanWrite(access:WorkflowExecutionAccess,options?:WorkflowNativeInvocationOptions){return access.canWrite&&access.principal.source==="verified_session"&&Boolean(options)&&!platformModelAccessHasAdditionalAuthority(options!.access);}
  private dispatchEnabled(scope:WorkflowProjectScope){if(!this.services.executionEnabled?.(scope))throw new WorkflowRunError("execution_authority_unavailable");}
  private now() { return this.services.now?.() ?? new Date().toISOString(); }
  private async describe(scope: WorkflowProjectScope, run: WorkflowRunView, canDecide: boolean, versions?: Map<string, Promise<WorkflowVersionRecord | null>>, includeProgress = false, canControl = false) {
    const key = JSON.stringify([run.checkpoint.workflowId, run.checkpoint.workflowVersion]);
    const pending = versions?.get(key) ?? this.services.catalog.getVersion(scope, run.checkpoint.workflowId, run.checkpoint.workflowVersion);
    versions?.set(key, pending);
    const version = await pending;
    if (version) workflowRunDefinition(version, run.checkpoint);
    const result = summary(run, canDecide, version ?? undefined, canControl);
    if (includeProgress && version) result.progress = workflowRunProgress(run.checkpoint, version.definition);
    return result;
  }
  private runPermissions(definition: WorkflowDefinition, access: WorkflowExecutionAccess) {
    for (const node of definition.nodes) if ((node.kind === "agent" || node.kind === "logic") && !access.principal.permissions?.includes(`${node.kind}.run`)) throw new WorkflowRunError("execution_forbidden");
  }
}

/** Explicit allowlist: never spread a persisted envelope or its business payloads into a public response. */
function summary(run: WorkflowRunView, canDecide: boolean, version?: WorkflowVersionRecord, canControl = false): WorkflowRunSummary {
  const checkpoint = run.checkpoint;
  const approvalNode = version?.definition.nodes.find(node => node.id === checkpoint.approval?.nodeId && node.id === checkpoint.nodeId && node.kind === "approval");
  return {
    runId: checkpoint.runId, projectId: checkpoint.projectId, workflowId: checkpoint.workflowId, workflowVersion: checkpoint.workflowVersion,
    requesterId: checkpoint.requesterId, revision: run.revision, status: checkpoint.status, nodeId: checkpoint.nodeId,
    attempt: checkpoint.attempt ?? 1, canCancel: canControl && workflowRunCanCancel(checkpoint), canRetry: canControl && workflowRunCanRetry(checkpoint),
    ...(checkpoint.cancellationRequestedAt ? { cancellationRequestedAt: checkpoint.cancellationRequestedAt } : {}),
    ...(checkpoint.cancellationCompletedAt ? { cancellationCompletedAt: checkpoint.cancellationCompletedAt } : {}),
    createdAt: checkpoint.createdAt, updatedAt: checkpoint.updatedAt, canDecide,
    ...(version ? { workflowTitle: version.definition.title, nodeLabel: version.definition.nodes.find(node => node.id === checkpoint.nodeId)?.label } : {}),
    ...(checkpoint.finishedAt ? { finishedAt: checkpoint.finishedAt } : {}), ...(checkpoint.retryAt ? { retryAt: checkpoint.retryAt } : {}),
    ...(checkpoint.errorCode ? { errorCode: checkpoint.errorCode } : {}),
    ...(checkpoint.approval ? { approval: { id: checkpoint.approval.id, nodeId: checkpoint.approval.nodeId, requestedAt: checkpoint.approval.requestedAt, ...(approvalNode?.kind === "approval" ? { mode: approvalNode.allowRequesterReview ? "administrator_single" as const : "independent" as const } : {}), ...(approvalNode?.kind === "approval" && approvalNode.instructions?.trim() ? { instructions: approvalNode.instructions } : {}) } } : {})
  };
}
