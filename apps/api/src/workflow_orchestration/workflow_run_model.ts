import type {WorkflowNativeIntent} from "./workflow_native_operation_model.js";
import type {WorkflowRunAuthority,WorkflowOutputReceipt} from "./workflow_native_authority.js";
import { createHash } from "node:crypto";
import type { WorkflowDefinition, WorkflowVersionRecord, WorkflowExecutionStatus } from "#shared/workflow-orchestration";
import { validateWorkflowDefinition } from "./workflow_definition_validation.js";

export type WorkflowJson = null | boolean | number | string | WorkflowJson[] | { [key: string]: WorkflowJson };
export type WorkflowRunStatus = WorkflowExecutionStatus;
export interface WorkflowInvocationCommand {
  id: string; nodeId: string; attempt: number; kind: "agent" | "logic" | "operation"; resourceId: string; version: string; inputs: Record<string, WorkflowJson>;
}
export interface WorkflowRunEvent { at: string; nodeId: string; type: string; attempt?: number; actorId?: string; outcome?: string; code?: string; invocationId?: string; externalRunId?: string; externalKind?: "agent" | "logic" | "operation" }
export interface WorkflowRunCheckpoint {
  schemaVersion: 1 | 2; authority?:WorkflowRunAuthority; outputReceipts?:Record<string,WorkflowOutputReceipt>; runId: string; projectId: string; workflowId: string; workflowVersion: number; definitionDigest: string; requesterId: string;
  status: WorkflowRunStatus; nodeId: string; input: WorkflowJson; outputs: Record<string, WorkflowJson>; attempts: Record<string, number>;
  pendingInvocation?: WorkflowInvocationCommand;
  nativeIntent?:WorkflowNativeIntent;
  attempt?: number;
  retryBase?: { nodeId: string; attempt: number };
  lastFailure?: { nodeId: string; attempt: number; retryable: boolean; effect: "not_committed" };
  cancellationRequestedAt?: string;
  cancellationCompletedAt?: string;
  approval?: { id: string; nodeId: string; roleIds: string[]; requesterId: string; requestedAt: string };
  retryAt?: string; errorCode?: string; createdAt: string; updatedAt: string; finishedAt?: string; events: WorkflowRunEvent[];
}
export class WorkflowRunError extends Error { constructor(readonly code: string) { super(code); } }
export const MAX_WORKFLOW_MANUAL_ATTEMPTS = 20;
export function workflowRunCanCancel(checkpoint: WorkflowRunCheckpoint): boolean {
  return !checkpoint.cancellationRequestedAt && ["ready", "invoking", "waiting_native", "waiting_approval", "retry_wait"].includes(checkpoint.status);
}
export function workflowRunCanRetry(checkpoint: WorkflowRunCheckpoint): boolean {
  const failure = checkpoint.lastFailure;
  return ["failed", "retry_wait"].includes(checkpoint.status) && !checkpoint.cancellationRequestedAt && !checkpoint.pendingInvocation
    && (checkpoint.attempt ?? 1) < MAX_WORKFLOW_MANUAL_ATTEMPTS && failure?.retryable === true && failure.effect === "not_committed"
    && failure.nodeId === checkpoint.nodeId && failure.attempt === checkpoint.attempts[checkpoint.nodeId] && !Object.hasOwn(checkpoint.outputs, checkpoint.nodeId);
}

export function workflowTime(value: string): number {
  const time = Date.parse(value); if (!Number.isFinite(time)) throw new WorkflowRunError("invalid_time"); return time;
}
export function workflowRunTime(checkpoint: WorkflowRunCheckpoint, now: string): number {
  const time = workflowTime(now);
  if (time < workflowTime(checkpoint.updatedAt)) throw new WorkflowRunError("clock_moved_backwards");
  return time;
}
export function workflowIdentifier(value: string): void { if (typeof value !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(value)) throw new WorkflowRunError("invalid_run_id"); }
export function workflowActor(value: string): void { if (typeof value !== "string" || !value.trim() || value.trim() !== value || value.length > 512) throw new WorkflowRunError("invalid_actor"); }
export function workflowToken(...parts: Array<string | number>): string { return createHash("sha256").update(JSON.stringify(parts)).digest("hex"); }
export function workflowDefinitionDigest(definition: WorkflowDefinition): string {
  const canonical = (value: unknown): string => Array.isArray(value) ? `[${value.map(canonical).join(",")}]` : value && typeof value === "object" ? `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(",")}}` : JSON.stringify(value);
  return createHash("sha256").update(canonical(definition)).digest("hex");
}
export function workflowRunDefinition(version: WorkflowVersionRecord, checkpoint?: WorkflowRunCheckpoint): WorkflowDefinition {
  const validated = validateWorkflowDefinition(version.definition);
  if (!Number.isSafeInteger(version.version) || version.version < 1 || !validated.definition || workflowDefinitionDigest(validated.definition) !== version.digest) throw new WorkflowRunError("invalid_publication");
  if (checkpoint && (![1,2].includes(checkpoint.schemaVersion) || checkpoint.workflowId !== version.definition.id || checkpoint.workflowVersion !== version.version || checkpoint.projectId !== version.definition.projectId || checkpoint.definitionDigest !== version.digest)) throw new WorkflowRunError("publication_mismatch");
  return validated.definition;
}

/** Strict bounded JSON, including sparse arrays and accessors; no JSON coercion. */
export function workflowJson(value: unknown, maxBytes = 2_000_000, maxDepth = 32, omitUndefinedProperties = false): WorkflowJson {
  let visited = 0, bytes = 0;
  const ancestors = new Set<object>();
  function check(item: unknown, depth: number): void {
    if (++visited > 50_000 || depth > maxDepth) throw new WorkflowRunError("payload_limit");
    if (typeof item === "string") { bytes += Buffer.byteLength(item, "utf8"); if (bytes > maxBytes) throw new WorkflowRunError("payload_limit"); return; }
    if (item === null || typeof item === "boolean" || (typeof item === "number" && Number.isFinite(item))) return;
    if (!item || typeof item !== "object" || ancestors.has(item) || (!Array.isArray(item) && Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null)) throw new WorkflowRunError("invalid_payload");
    ancestors.add(item);
    if (Object.getOwnPropertySymbols(item).length) throw new WorkflowRunError("invalid_payload");
    const descriptors = Object.getOwnPropertyDescriptors(item);
    if (Object.values(descriptors).some(field => field.get || field.set)) throw new WorkflowRunError("invalid_payload");
    if (Array.isArray(item)) {
      if (Object.keys(item).some(key => !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= item.length)) throw new WorkflowRunError("invalid_payload");
      for (const child of item) check(child, depth + 1);
    }
    else for (const [key, field] of Object.entries(descriptors)) { if (!field.enumerable) throw new WorkflowRunError("invalid_payload"); if (field.value === undefined && omitUndefinedProperties) continue; check(key, depth + 1); check(field.value, depth + 1); }
    ancestors.delete(item);
  }
  check(value, 0);
  const serialized = JSON.stringify(value);
  if (Buffer.byteLength(serialized, "utf8") > maxBytes) throw new WorkflowRunError("payload_limit");
  return JSON.parse(serialized) as WorkflowJson;
}

/** Opt-in policy from the fixed publication, with current human authority supplied by the service. */
export function workflowRequesterReviewAllowed(definition: WorkflowDefinition, nodeId: string, reviewer: { roleIds: readonly string[]; permissions?: readonly string[] }): boolean {
  const node = definition.nodes.find(node => node.id === nodeId && node.kind === "approval");
  return node?.kind === "approval" && node.allowRequesterReview === true && node.reviewerRoleIds.includes("platform-admin") && reviewer.roleIds.includes("platform-admin") && Boolean(reviewer.permissions?.includes("platform.admin"));
}
