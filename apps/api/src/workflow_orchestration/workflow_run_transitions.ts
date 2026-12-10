import {createWorkflowNativeIntent} from "./workflow_native_operation_model.js";
import type {WorkflowOutputReceipt} from "./workflow_native_authority.js";
import type { WorkflowDefinition, WorkflowNode, WorkflowValueRef, WorkflowVersionRecord } from "#shared/workflow-orchestration";
import { workflowRunCanCancel, workflowRunCanRetry, workflowRequesterReviewAllowed, WorkflowRunError, workflowActor, workflowIdentifier, workflowJson, workflowRunDefinition, workflowRunTime, workflowTime, workflowToken, type WorkflowInvocationCommand, type WorkflowJson, type WorkflowRunCheckpoint } from "./workflow_run_model.js";

export interface WorkflowRunTransition { checkpoint: WorkflowRunCheckpoint; invocation?: WorkflowInvocationCommand; changed: boolean }
export type WorkflowInvocationResult = ({ ok: true; output: unknown } | { ok: false; code: string; retryable: boolean; effect: "not_committed" | "unknown" | "completed" }) & { outputReceipt?:WorkflowOutputReceipt; execution?: { kind: "agent" | "logic" | "operation"; runId: string } };

export function createWorkflowRun(version: WorkflowVersionRecord, runId: string, requesterId: string, input: unknown, now: string): WorkflowRunCheckpoint {
  const definition = workflowRunDefinition(version); workflowIdentifier(runId); workflowActor(requesterId); workflowTime(now);
  return { schemaVersion: 1, runId, workflowId: definition.id, workflowVersion: version.version, definitionDigest: version.digest, projectId: definition.projectId, requesterId, status: "ready", nodeId: definition.entryNodeId, input: workflowJson(input, 256_000, 24), outputs: {}, attempts: {}, attempt: 1, createdAt: now, updatedAt: now, events: [] };
}

export function advanceWorkflowRun(version: WorkflowVersionRecord, current: WorkflowRunCheckpoint, now: string): WorkflowRunTransition {
  const definition = workflowRunDefinition(version, current), time = workflowRunTime(current, now), checkpoint = clone(current);
  if (checkpoint.status === "retry_wait") {
    if (!checkpoint.retryAt || time < workflowTime(checkpoint.retryAt)) return { checkpoint, changed: false };
    checkpoint.status = "ready"; delete checkpoint.retryAt;
  } else if (checkpoint.status !== "ready") return { checkpoint, changed: false };
  checkpoint.updatedAt = now;
  const node = definition.nodes.find(node => node.id === checkpoint.nodeId);
  if (!node) throw new WorkflowRunError("node_missing");
  if (node.kind === "end") {
    checkpoint.status = node.outcome; checkpoint.finishedAt = now;
    event(checkpoint, now, "ended", { outcome: node.outcome });
  } else if (node.kind === "approval") {
    checkpoint.status = "waiting_approval";
    checkpoint.approval = { id: workflowToken(checkpoint.runId, node.id, "approval"), nodeId: node.id, roleIds: [...node.reviewerRoleIds], requesterId: checkpoint.requesterId, requestedAt: now };
    event(checkpoint, now, "approval_requested");
  } else if (node.kind === "condition") {
    try {
      const outcome = compare(resolve(node.left, checkpoint), node.operator, node.right) ? "true" : "false";
      event(checkpoint, now, "condition_checked", { outcome }); move(definition, checkpoint, outcome, now);
    } catch (error) { if (!(error instanceof WorkflowRunError)) throw error; fail(checkpoint, now, error.code); }
  } else {
    const attempt = (Object.hasOwn(checkpoint.attempts, node.id) ? checkpoint.attempts[node.id] : 0) + 1;
    const base = checkpoint.retryBase?.nodeId === node.id ? checkpoint.retryBase.attempt : 0;
    if (attempt - base > (node.retry?.maxAttempts ?? 1)) { fail(checkpoint, now, "attempts_exhausted"); return { checkpoint, changed: true }; }
    let inputs: Record<string, WorkflowJson>;
    try { inputs = Object.fromEntries(Object.entries(node.inputs).map(([key, ref]) => [key, resolve(ref, checkpoint)])); }
    catch (error) { if (!(error instanceof WorkflowRunError)) throw error; fail(checkpoint, now, error.code); return { checkpoint, changed: true }; }
    const invocation: WorkflowInvocationCommand = { id: workflowToken(checkpoint.runId, node.id, attempt), nodeId: node.id, attempt, kind: node.kind, resourceId: node.kind==="operation"?node.target.resourceId:node.resourceId, version: node.kind==="operation"?node.operation.version:node.version, inputs };
    checkpoint.attempts = { ...checkpoint.attempts, [node.id]: attempt }; checkpoint.pendingInvocation = invocation; checkpoint.status = "invoking";
    if(node.kind==="operation")checkpoint.nativeIntent=createWorkflowNativeIntent(checkpoint,invocation,node);
    event(checkpoint, now, "invocation_started", { attempt, invocationId: invocation.id });
    try { workflowJson(checkpoint, 1_900_000); }
    catch { const rejected = clone(current); fail(rejected, now, "checkpoint_limit"); return { checkpoint: rejected, changed: true }; }
    return { checkpoint, invocation: structuredClone(invocation), changed: true };
  }
  return { checkpoint, changed: true };
}

export function completeWorkflowInvocation(version: WorkflowVersionRecord, current: WorkflowRunCheckpoint, invocationId: string, result: WorkflowInvocationResult, now: string): WorkflowRunCheckpoint {
  const definition = workflowRunDefinition(version, current); workflowRunTime(current, now);
  const checkpoint = clone(current), invocation = checkpoint.pendingInvocation;
  const node = definition.nodes.find(node => node.id === checkpoint.nodeId);
  if (!["invoking", "waiting_native", "cancel_requested"].includes(checkpoint.status) || !invocation || invocation.id !== invocationId || !node || (node.kind !== "agent" && node.kind !== "logic" && node.kind!=="operation") || invocation.nodeId !== node.id) throw new WorkflowRunError("invocation_conflict");
  checkpoint.updatedAt = now;
  if (result.execution) {
    if (result.execution.kind !== node.kind || typeof result.execution.runId !== "string" || !result.execution.runId.trim() || result.execution.runId.trim() !== result.execution.runId || result.execution.runId.length > 512) return interruptWorkflowRun(checkpoint, "execution_identity_mismatch", now);
    event(checkpoint, now, "execution_recorded", { externalRunId: result.execution.runId, externalKind: result.execution.kind, invocationId });
  }
  if (result.ok) {
    let output: WorkflowJson;
    try { output = workflowJson(result.output, 256_000, 24); }
    catch { return interruptWorkflowRun(checkpoint, "invalid_output", now); }
    checkpoint.outputs = { ...checkpoint.outputs, [node.id]: output };
    if(result.outputReceipt) {
      const receipt=result.outputReceipt;
      if(receipt.workflowRunId!==checkpoint.runId||receipt.nodeId!==node.id||receipt.invocationId!==invocationId
        ||receipt.nativeRunId!==result.execution?.runId||receipt.kind!==node.kind)throw new WorkflowRunError("output_receipt_mismatch");
      checkpoint.outputReceipts={...checkpoint.outputReceipts,[node.id]:structuredClone(receipt)};
    }
    if(node.kind==="operation")event(checkpoint,now,"native_completed",{invocationId});
    event(checkpoint, now, "invocation_completed", { attempt: invocation.attempt, invocationId });
    delete checkpoint.pendingInvocation; delete checkpoint.nativeIntent; delete checkpoint.errorCode; delete checkpoint.lastFailure;
    if (checkpoint.cancellationRequestedAt) finishCancellation(checkpoint, now);
    else move(definition, checkpoint, "success", now);
    try { workflowJson(checkpoint, 1_900_000); }
    catch { return interruptWorkflowRun({ ...current, events: checkpoint.events }, "checkpoint_limit", now); }
  } else {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(result.code)) throw new WorkflowRunError("invalid_error_code");
    if (result.effect === "unknown" || result.effect==="completed"&&node.kind!=="operation") {if(node.kind==="operation")delete checkpoint.lastFailure;return interruptWorkflowRun(checkpoint, result.code, now);}
    if(node.kind==="operation"&&result.code==="native_child_canceled")event(checkpoint,now,"native_canceled",{invocationId});
    event(checkpoint, now, "invocation_failed", { attempt: invocation.attempt, invocationId, code: result.code });
    delete checkpoint.pendingInvocation; delete checkpoint.nativeIntent;
    checkpoint.errorCode = result.code;
    if(result.effect==="not_committed")checkpoint.lastFailure = { nodeId: node.id, attempt: invocation.attempt, retryable: result.retryable === true, effect: "not_committed" };
    else delete checkpoint.lastFailure;
    const base = checkpoint.retryBase?.nodeId === node.id ? checkpoint.retryBase.attempt : 0;
    if (checkpoint.cancellationRequestedAt) finishCancellation(checkpoint, now);
    else if (result.retryable === true && result.effect==="not_committed" && invocation.attempt - base < (node.retry?.maxAttempts ?? 1)) {
      checkpoint.status = "retry_wait"; checkpoint.retryAt = new Date(workflowTime(now) + (node.retry?.backoffMs ?? 0)).toISOString();
      event(checkpoint, now, "retry_scheduled", { attempt: invocation.attempt, code: result.code });
    } else move(definition, checkpoint, "failure", now);
  }
  return checkpoint;
}

/** Reviewer identity and roles must come from current server-side authorization. */
export function decideWorkflowApproval(version: WorkflowVersionRecord, current: WorkflowRunCheckpoint, approvalId: string, reviewer: { id: string; roleIds: readonly string[]; permissions?: readonly string[] }, outcome: "approved" | "rejected", now: string): WorkflowRunCheckpoint {
  const definition = workflowRunDefinition(version, current); workflowActor(reviewer.id); workflowRunTime(current, now);
  const checkpoint = clone(current), approval = checkpoint.approval;
  if (checkpoint.status !== "waiting_approval" || !approval || approval.id !== approvalId || approval.nodeId !== checkpoint.nodeId) throw new WorkflowRunError("approval_conflict");
  if ((reviewer.id === checkpoint.requesterId && !workflowRequesterReviewAllowed(definition, checkpoint.nodeId, reviewer)) || !approval.roleIds.some(role => reviewer.roleIds.includes(role))) throw new WorkflowRunError("reviewer_forbidden");
  if (outcome !== "approved" && outcome !== "rejected") throw new WorkflowRunError("invalid_decision");
  event(checkpoint, now, "approval_decided", { actorId: reviewer.id, outcome });
  delete checkpoint.approval; move(definition, checkpoint, outcome, now);
  return checkpoint;
}

export function interruptWorkflowRun(current: WorkflowRunCheckpoint, code: string, now: string): WorkflowRunCheckpoint {
  const checkpoint = clone(current); workflowRunTime(current, now);
  checkpoint.status = "interrupted"; checkpoint.errorCode = code; checkpoint.updatedAt = now; checkpoint.finishedAt = now;
  event(checkpoint, now, "interrupted", { code }); return checkpoint;
}

/** Cooperative cancellation never claims an in-flight external invocation has stopped. */
export function cancelWorkflowRun(current: WorkflowRunCheckpoint, now: string): WorkflowRunCheckpoint {
  workflowRunTime(current, now);
  if (!workflowRunCanCancel(current)) throw new WorkflowRunError("cancel_conflict");
  const checkpoint = clone(current); checkpoint.cancellationRequestedAt = now; checkpoint.updatedAt = now;
  event(checkpoint, now, "cancel_requested");
  if (checkpoint.status === "invoking" || checkpoint.status==="waiting_native") checkpoint.status = "cancel_requested";
  else finishCancellation(checkpoint, now);
  return checkpoint;
}

/** Retry resumes only the failed node, under the same publication and requester. */
export function retryWorkflowRun(version: WorkflowVersionRecord, current: WorkflowRunCheckpoint, now: string): WorkflowRunCheckpoint {
  const definition = workflowRunDefinition(version, current); workflowRunTime(current, now);
  const node = definition.nodes.find(node => node.id === current.nodeId);
  if (!workflowRunCanRetry(current) || !node || !["agent", "logic", "operation"].includes(node.kind)) throw new WorkflowRunError("retry_conflict");
  const checkpoint = clone(current); checkpoint.attempt = (checkpoint.attempt ?? 1) + 1;
  checkpoint.retryBase = { nodeId: checkpoint.nodeId, attempt: checkpoint.attempts[checkpoint.nodeId] };
  checkpoint.status = "ready"; checkpoint.updatedAt = now;
  delete checkpoint.finishedAt; delete checkpoint.retryAt; delete checkpoint.errorCode; delete checkpoint.lastFailure;
  event(checkpoint, now, "retry_requested", { attempt: checkpoint.attempt }); return checkpoint;
}

function finishCancellation(checkpoint: WorkflowRunCheckpoint, now: string): void {
  checkpoint.status = "canceled"; checkpoint.cancellationCompletedAt = now; checkpoint.finishedAt = now; checkpoint.updatedAt = now;
  delete checkpoint.approval; delete checkpoint.retryAt; delete checkpoint.pendingInvocation;
  event(checkpoint, now, "canceled");
}

function clone(checkpoint: WorkflowRunCheckpoint): WorkflowRunCheckpoint { return workflowJson(checkpoint) as unknown as WorkflowRunCheckpoint; }
function event(checkpoint: WorkflowRunCheckpoint, at: string, type: string, details: Partial<WorkflowRunCheckpoint["events"][number]> = {}) {
  if (checkpoint.events.length >= 5000) throw new WorkflowRunError("history_limit");
  checkpoint.events.push({ at, nodeId: checkpoint.nodeId, type, ...details });
}
function fail(checkpoint: WorkflowRunCheckpoint, now: string, code: string) {
  checkpoint.status = "failed"; checkpoint.errorCode = code; checkpoint.updatedAt = now; checkpoint.finishedAt = now;
  event(checkpoint, now, "failed", { code });
}
function move(definition: WorkflowDefinition, checkpoint: WorkflowRunCheckpoint, outcome: string, now: string) {
  const edge = definition.edges.find(edge => edge.from === checkpoint.nodeId && edge.outcome === outcome);
  if (!edge) { fail(checkpoint, now, outcome === "failure" ? checkpoint.errorCode ?? "invocation_failed" : "destination_missing"); return; }
  checkpoint.nodeId = edge.to; checkpoint.status = "ready"; checkpoint.updatedAt = now;
}
function resolve(ref: WorkflowValueRef, checkpoint: WorkflowRunCheckpoint): WorkflowJson {
  if (ref.source === "literal") return ref.value;
  let value: WorkflowJson;
  if (ref.source === "input") value = checkpoint.input;
  else { if (!Object.hasOwn(checkpoint.outputs, ref.nodeId)) throw new WorkflowRunError("step_output_missing"); value = checkpoint.outputs[ref.nodeId]; }
  for (const key of ref.path) {
    if (["__proto__", "prototype", "constructor"].includes(key) || !value || typeof value !== "object" || !Object.hasOwn(value, key)) throw new WorkflowRunError("value_path_missing");
    value = (value as Record<string, WorkflowJson>)[key];
  }
  return workflowJson(value, 256_000, 24);
}
function compare(left: WorkflowJson, operator: Extract<WorkflowNode, { kind: "condition" }>["operator"], right: WorkflowJson): boolean {
  if (left !== null && typeof left === "object") throw new WorkflowRunError("condition_scalar_required");
  if (operator === "eq") return left === right;
  if (operator === "neq") return left !== right;
  if (typeof left !== "number" || typeof right !== "number") throw new WorkflowRunError("condition_number_required");
  return operator === "gt" ? left > right : operator === "gte" ? left >= right : operator === "lt" ? left < right : left <= right;
}

/** The same native binding resolver used by dispatch and parent proof revalidation. */
export function resolveWorkflowInvocationInputs(node:Extract<WorkflowNode,{kind:"agent"|"logic"|"operation"}>,checkpoint:WorkflowRunCheckpoint):Record<string,WorkflowJson>{return Object.fromEntries(Object.entries(node.inputs).map(([key,value])=>[key,resolve(value,checkpoint)]));}
