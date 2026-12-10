import {assertWorkflowNativeIntent,type WorkflowNativeIntent} from "./workflow_native_operation_model.js";
import {platformOperationAuthorityDigest as nativeHash} from "../platform/operations/platform_operation_project_authority.js";
import type {WorkflowRunAuthority} from "./workflow_native_authority.js";
import { randomUUID } from "node:crypto";
import type { WorkflowVersionRecord } from "#shared/workflow-orchestration";
import type { PlatformExecutionCursor, PlatformExecutionKernelPersistence, PlatformExecutionRecord, PlatformExecutionUpsert } from "../platform/executions/platform_execution_kernel.js";
import type { WorkflowProjectScope } from "./workflow_catalog_service.js";
import { MAX_WORKFLOW_MANUAL_ATTEMPTS, WorkflowRunError, workflowActor, workflowIdentifier, workflowJson, workflowRunTime, workflowTime, type WorkflowInvocationCommand, type WorkflowRunCheckpoint } from "./workflow_run_model.js";
import { advanceWorkflowRun, completeWorkflowInvocation, createWorkflowRun, decideWorkflowApproval, interruptWorkflowRun, cancelWorkflowRun, retryWorkflowRun, type WorkflowInvocationResult } from "./workflow_run_transitions.js";

const kindId = "workflow.orchestration-run";
interface WorkflowLease { token: string; workerId: string; until: string }
interface WorkflowRunEnvelope { checkpoint: WorkflowRunCheckpoint; lease?: WorkflowLease }
/** Internal worker view. Never serialize worker lease tokens to a browser. */
export interface WorkflowRunView { revision: number; checkpoint: WorkflowRunCheckpoint; lease?: WorkflowLease }
const statuses = ["ready", "invoking", "waiting_native", "waiting_approval", "retry_wait", "cancel_requested", "canceled", "completed", "rejected", "failed", "interrupted"];

/** Callers must authorize the project and resolve immutable publications in the verified tenant. */
export class WorkflowRunStore {
  constructor(private readonly kernel: PlatformExecutionKernelPersistence, private readonly namespace: string) {
    if (typeof kernel.compareAndSetExecution !== "function") throw new WorkflowRunError("atomic_persistence_required");
    workflowActor(namespace);
  }
  /** Internal scheduler discovery in an explicitly configured tenant, never across tenants. */
  async discover(tenant: { organizationId: string; spaceId: string }, status: "ready" | "retry_wait" | "invoking" | "waiting_native" | "cancel_requested", cursor?: PlatformExecutionCursor, limit = 20) {
    workflowActor(tenant.organizationId); workflowActor(tenant.spaceId);
    if (!["ready", "retry_wait", "invoking", "waiting_native", "cancel_requested"].includes(status) || !Number.isInteger(limit) || limit < 1 || limit > 100) throw new WorkflowRunError("invalid_discovery");
    const page = await this.kernel.listExecutions<WorkflowRunEnvelope>({ organizationId: tenant.organizationId, spaceId: tenant.spaceId, namespace: this.namespace, kindId, status, cursor, limit });
    return { candidates: page.executions.map(record => {
      const checkpoint = record.body?.checkpoint;
      if (!checkpoint || ![1,2].includes(checkpoint.schemaVersion) || record.organizationId !== tenant.organizationId || record.spaceId !== tenant.spaceId || record.kindId !== kindId || record.status !== status || checkpoint.status !== status || !record.projectId || record.projectId !== checkpoint.projectId || record.executionId !== `workflow/run/${checkpoint.runId}`) throw new WorkflowRunError("corrupt_checkpoint");
      workflowIdentifier(checkpoint.runId); workflowActor(record.projectId);
      return { projectId: record.projectId, runId: checkpoint.runId, cursor: { updatedAt: record.updatedAt, executionId: record.executionId } };
    }), nextCursor: page.nextCursor };
  }
  async create(scope: WorkflowProjectScope, version: WorkflowVersionRecord, runId: string, requesterId: string, input: unknown, now: string, authority?:WorkflowRunAuthority,fence?:()=>Promise<void>): Promise<WorkflowRunView> {
    this.scope(scope);
    if (version.definition.projectId !== scope.projectId) throw new WorkflowRunError("project_mismatch");
    const checkpoint = createWorkflowRun(version, runId, requesterId, input, now);
    if(authority){checkpoint.schemaVersion=2;checkpoint.authority=structuredClone(authority);checkpoint.outputReceipts={};}
    return this.save(scope,null,checkpoint,undefined,requesterId,fence);
  }
  async get(scope: WorkflowProjectScope, runId: string): Promise<WorkflowRunView | null> {
    this.scope(scope); workflowIdentifier(runId);
    const record = await this.kernel.getExecution<WorkflowRunEnvelope>(this.namespace, `workflow/run/${runId}`, scope);
    if (!record || record.kindId !== kindId || record.projectId !== scope.projectId) return null;
    if (!record.body?.checkpoint || record.body.checkpoint.runId !== runId || record.body.checkpoint.projectId !== scope.projectId || ![1,2].includes(record.body.checkpoint.schemaVersion) || record.body.checkpoint.status !== record.status) throw new WorkflowRunError("corrupt_checkpoint");
    return this.view(record);
  }
  async list(scope: WorkflowProjectScope, options: { requesterId?: string; approvalOnly?: boolean; limit: number; cursor?: PlatformExecutionCursor }) {
    this.scope(scope);
    if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 100 || (!options.requesterId && !options.approvalOnly)) throw new WorkflowRunError("invalid_run_page");
    if (options.requesterId) workflowActor(options.requesterId);
    const page = await this.kernel.listExecutions<WorkflowRunEnvelope>({ organizationId: scope.organizationId, spaceId: scope.spaceId, projectId: scope.projectId, namespace: this.namespace, kindId, limit: options.limit, cursor: options.cursor,
      ...(options.approvalOnly ? { status: "waiting_approval" } : {}), ...(options.requesterId ? { bodyContains: { checkpoint: { requesterId: options.requesterId } } } : {}) });
    return { runs: page.executions.map(record => {
      const checkpoint = record.body?.checkpoint;
      if (!checkpoint || record.projectId !== scope.projectId || checkpoint.projectId !== scope.projectId || ![1,2].includes(checkpoint.schemaVersion) || record.executionId !== `workflow/run/${checkpoint.runId}` || record.kindId !== kindId || checkpoint.status !== record.status || (options.requesterId && checkpoint.requesterId !== options.requesterId) || (options.approvalOnly && checkpoint.status !== "waiting_approval")) throw new WorkflowRunError("corrupt_checkpoint");
      return this.view(record);
    }), nextCursor: page.nextCursor };
  }
  async claim(scope: WorkflowProjectScope, runId: string, workerId: string, now: string, leaseMs = 30_000): Promise<WorkflowRunView | null> {
    workflowActor(workerId); this.leaseDuration(leaseMs);
    const time = workflowTime(now), current = await this.get(scope, runId);
    if (!current || !["ready", "retry_wait", "invoking", "waiting_native", "cancel_requested"].includes(current.checkpoint.status)) return null;
    if (current.lease && workflowTime(current.lease.until) > time) return null;
    if (["invoking", "cancel_requested"].includes(current.checkpoint.status)&&!current.checkpoint.nativeIntent) {
      // A crashed worker may already have committed an external effect. Do not redispatch.
      try { await this.save(scope, current.revision, interruptWorkflowRun(current.checkpoint, "invocation_lease_expired", now)); }
      catch (error) { if (!(error instanceof WorkflowRunError) || error.code !== "revision_conflict") throw error; }
      return null;
    }
    if(current.checkpoint.nativeIntent)assertWorkflowNativeIntent(current.checkpoint,current.checkpoint.nativeIntent);
    if(current.checkpoint.status==="waiting_native"&&current.checkpoint.nativeIntent?.nextPollAt&&workflowTime(current.checkpoint.nativeIntent.nextPollAt)>time)return null;
    if (current.checkpoint.status === "retry_wait" && (!current.checkpoint.retryAt || workflowTime(current.checkpoint.retryAt) > time)) return null;
    const lease = { token: randomUUID(), workerId, until: new Date(time + leaseMs).toISOString() };
    try { return await this.save(scope, current.revision, { ...current.checkpoint, updatedAt: now }, lease); }
    catch (error) { if (error instanceof WorkflowRunError && error.code === "revision_conflict") return null; throw error; }
  }
  async advance(scope: WorkflowProjectScope, runId: string, expectedRevision: number, leaseToken: string, version: WorkflowVersionRecord, now: string,fence?:()=>Promise<void>): Promise<{ run: WorkflowRunView; invocation?: WorkflowInvocationCommand }> {
    const current = await this.require(scope, runId, expectedRevision); this.requireLease(current, leaseToken, now);
    const next = advanceWorkflowRun(version, current.checkpoint, now);
    if (!next.changed) return { run: current };
    const run = await this.save(scope, current.revision, next.checkpoint, this.continuedLease(next.checkpoint, current.lease),undefined,fence);
    // No invocation escapes to a worker until the invoking checkpoint is committed.
    return { run, ...(next.invocation ? { invocation: next.invocation } : {}) };
  }
  async complete(scope: WorkflowProjectScope, runId: string, expectedRevision: number, leaseToken: string, version: WorkflowVersionRecord, invocationId: string, result: WorkflowInvocationResult, now: string,fence?:()=>Promise<void>): Promise<WorkflowRunView> {
    for (let race = 0; race < 2; race++) {
      const current = await this.requireWorker(scope, runId, expectedRevision, leaseToken, now);
      const next = completeWorkflowInvocation(version, current.checkpoint, invocationId, result, now);
      try { return await this.save(scope, current.revision, next, this.continuedLease(next, current.lease),undefined,fence); }
      catch (error) { if (race || !(error instanceof WorkflowRunError) || error.code !== "revision_conflict") throw error; }
    }
    throw new WorkflowRunError("revision_conflict");
  }
  async beginNativeAdmission(scope:WorkflowProjectScope,runId:string,expectedRevision:number,token:string,now:string,fence?:()=>Promise<void>):Promise<WorkflowRunView>{
    const current=await this.requireWorker(scope,runId,expectedRevision,token,now),intent=current.checkpoint.nativeIntent;
    if(!intent||current.checkpoint.cancellationRequestedAt||intent.binding)throw new WorkflowRunError("native_admission_conflict");assertWorkflowNativeIntent(current.checkpoint,intent);
    return this.save(scope,current.revision,{...current.checkpoint,updatedAt:now,nativeIntent:{...intent,admissionStarted:true}},current.lease,undefined,fence);
  }
  async waitNative(scope:WorkflowProjectScope,runId:string,expectedRevision:number,token:string,intent:WorkflowNativeIntent,now:string,fence?:()=>Promise<void>):Promise<WorkflowRunView>{
    const current=await this.requireWorker(scope,runId,expectedRevision,token,now);const previous=current.checkpoint.nativeIntent;
    if(!previous||previous.selection.intentSha256!==intent.selection.intentSha256||nativeHash(previous.selection)!==nativeHash(intent.selection)||nativeHash(previous.request)!==nativeHash(intent.request)||nativeHash(previous.projection)!==nativeHash(intent.projection))throw new WorkflowRunError("native_intent_mismatch");
    if(previous.binding&&nativeHash(previous.binding)!==nativeHash(intent.binding))throw new WorkflowRunError("native_child_mismatch");
    const checkpoint=structuredClone(current.checkpoint);checkpoint.nativeIntent=structuredClone(intent);checkpoint.updatedAt=now;
    checkpoint.status=checkpoint.cancellationRequestedAt?"cancel_requested":"waiting_native";
    const first=!previous.binding&&Boolean(intent.binding);checkpoint.events.push({at:now,nodeId:checkpoint.nodeId,type:first?"native_admitted":"native_waiting",invocationId:intent.selection.invocationId});
    workflowJson(checkpoint,1900000);return this.save(scope,current.revision,checkpoint,undefined,undefined,fence);
  }
  async renew(scope: WorkflowProjectScope, runId: string, expectedRevision: number, leaseToken: string, now: string, leaseMs = 30_000): Promise<WorkflowRunView> {
    this.leaseDuration(leaseMs);
    for (let race = 0; race < 2; race++) {
      const current = await this.requireWorker(scope, runId, expectedRevision, leaseToken, now);
      try { return await this.save(scope, current.revision, { ...current.checkpoint, updatedAt: now }, { ...current.lease!, until: new Date(workflowTime(now) + leaseMs).toISOString() }); }
      catch (error) { if (race || !(error instanceof WorkflowRunError) || error.code !== "revision_conflict") throw error; }
    }
    throw new WorkflowRunError("revision_conflict");
  }
  async interrupt(scope: WorkflowProjectScope, runId: string, expectedRevision: number, leaseToken: string, code: string, now: string): Promise<WorkflowRunView> {
    const current = await this.require(scope, runId, expectedRevision); this.requireLease(current, leaseToken, now);
    return this.save(scope, current.revision, interruptWorkflowRun(current.checkpoint, code, now));
  }
  /** A ready checkpoint can be handed back without waiting for lease expiry. Never release an uncertain invocation. */
  async release(scope: WorkflowProjectScope, runId: string, expectedRevision: number, leaseToken: string, now: string): Promise<WorkflowRunView> {
    const current = await this.require(scope, runId, expectedRevision); this.requireLease(current, leaseToken, now);
    if (current.checkpoint.status !== "ready") throw new WorkflowRunError("run_not_releasable");
    return this.save(scope, current.revision, { ...current.checkpoint, updatedAt: now });
  }
  /** Roles must be resolved from the current authorization model, not supplied by a client. */
  async decide(scope: WorkflowProjectScope, runId: string, expectedRevision: number, version: WorkflowVersionRecord, approvalId: string, reviewer: { id: string; roleIds: readonly string[]; permissions?: readonly string[] }, outcome: "approved" | "rejected", now: string,fence?:()=>Promise<void>): Promise<WorkflowRunView> {
    const current = await this.require(scope, runId, expectedRevision);
    return this.save(scope, current.revision, decideWorkflowApproval(version, current.checkpoint, approvalId, reviewer, outcome, now), undefined,reviewer.id,fence);
  }
  async cancel(scope: WorkflowProjectScope, runId: string, expectedRevision: number, now: string,fence?:()=>Promise<void>): Promise<WorkflowRunView> {
    const current = await this.require(scope, runId, expectedRevision), next = cancelWorkflowRun(current.checkpoint, now);
    return this.save(scope,current.revision,next,this.continuedLease(next,current.lease),undefined,fence);
  }
  async retry(scope: WorkflowProjectScope, runId: string, expectedRevision: number, version: WorkflowVersionRecord, now: string, authority?:WorkflowRunAuthority,fence?:()=>Promise<void>): Promise<WorkflowRunView> {
    const current = await this.require(scope, runId, expectedRevision);
    const next=retryWorkflowRun(version,current.checkpoint,now);if(authority){next.schemaVersion=2;next.authority=structuredClone(authority);}
    return this.save(scope,current.revision,next,undefined,undefined,fence);
  }
  private scope(scope: WorkflowProjectScope) { for (const field of [scope.organizationId, scope.spaceId, scope.projectId]) workflowActor(field); }
  private leaseDuration(value: number) { if (!Number.isInteger(value) || value < 1000 || value > 120_000) throw new WorkflowRunError("invalid_lease"); }
  private requireLease(run: WorkflowRunView, token: string, now: string) {
    workflowRunTime(run.checkpoint, now);
    if (!run.lease || run.lease.token !== token || workflowTime(run.lease.until) <= workflowTime(now)) throw new WorkflowRunError("lease_conflict");
  }
  private continuedLease(checkpoint: WorkflowRunCheckpoint, lease?: WorkflowLease) { return ["ready", "invoking", "cancel_requested"].includes(checkpoint.status) ? lease : undefined; }
  private async requireWorker(scope: WorkflowProjectScope, runId: string, expectedRevision: number, token: string, now: string): Promise<WorkflowRunView> {
    const current = await this.get(scope, runId);
    if (!current) throw new WorkflowRunError("run_not_found");
    // The sole admissible external worker revision is the one CAS that records cancellation.
    // Its unchanged lease/invocation remains owned by this worker until the call actually settles.
    if (current.revision !== expectedRevision && !(current.revision === expectedRevision + 1
      && current.checkpoint.status === "cancel_requested" && current.checkpoint.pendingInvocation && current.checkpoint.cancellationRequestedAt)) throw new WorkflowRunError("revision_conflict");
    this.requireLease(current, token, now); return current;
  }
  private async require(scope: WorkflowProjectScope, runId: string, expectedRevision: number): Promise<WorkflowRunView> {
    const current = await this.get(scope, runId);
    if (!current) throw new WorkflowRunError("run_not_found");
    if (current.revision !== expectedRevision) throw new WorkflowRunError("revision_conflict");
    return current;
  }
  private async save(scope: WorkflowProjectScope, expectedRevision: number | null, checkpoint: WorkflowRunCheckpoint, lease?: WorkflowLease, actorId = checkpoint.requesterId,fence?:()=>Promise<void>): Promise<WorkflowRunView> {
    // Upgrade the durable tenant kind before every write, including controls on old runs.
    const currentKind = await this.kernel.getKind(this.namespace, kindId, scope);
    if (!currentKind || !statuses.every(status => currentKind.allowedStatuses.includes(status))
      || !["completed", "rejected", "failed", "interrupted", "canceled"].every(status => currentKind.terminalStatuses.includes(status))
      || currentKind.defaultMaxAttempts !== MAX_WORKFLOW_MANUAL_ATTEMPTS) await this.kernel.registerKind({ ...scope, namespace: this.namespace, kindId, displayName: "Business workflow", scope: "project", lifecycle: "run", allowedStatuses: statuses, terminalStatuses: ["completed", "rejected", "failed", "interrupted", "canceled"], defaultMaxAttempts: MAX_WORKFLOW_MANUAL_ATTEMPTS });
    const body = workflowJson({ checkpoint, ...(lease ? { lease } : {}) }) as unknown as WorkflowRunEnvelope;
    const input: PlatformExecutionUpsert<WorkflowRunEnvelope> = { ...scope, namespace: this.namespace, executionId: `workflow/run/${checkpoint.runId}`, kindId, status: checkpoint.status, attempt: checkpoint.attempt ?? 1, maxAttempts: MAX_WORKFLOW_MANUAL_ATTEMPTS, queuedAt: checkpoint.createdAt, startedAt: checkpoint.createdAt, ...(checkpoint.finishedAt ? { finishedAt: checkpoint.finishedAt } : {}), changedAt: checkpoint.updatedAt, changedBy: actorId, body, metadata: { workflowId: checkpoint.workflowId, workflowVersion: checkpoint.workflowVersion } };
    await fence?.();
    const saved = await this.kernel.compareAndSetExecution!(input, expectedRevision);
    if (!saved) throw new WorkflowRunError("revision_conflict");
    await fence?.();
    return this.view(saved);
  }
  private view(record: PlatformExecutionRecord<WorkflowRunEnvelope>): WorkflowRunView { return structuredClone({ revision: record.revision, checkpoint: record.body.checkpoint, ...(record.body.lease ? { lease: record.body.lease } : {}) }); }
}
