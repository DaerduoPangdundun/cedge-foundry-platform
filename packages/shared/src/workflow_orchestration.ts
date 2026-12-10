import type {PlatformOperationIdentity,PlatformOperationSdkPinValue,PlatformOperationJobRef} from "./platform_operations.js";
/** Executable workflow definitions are separate from the read-only resource graph. */
export type WorkflowScalar = string | number | boolean | null;
export type WorkflowValueRef =
  | { source: "literal"; value: WorkflowScalar }
  | { source: "input"; path: string[] }
  | { source: "step"; nodeId: string; path: string[] };

type WorkflowNodeBase = { id: string; label: string };
type WorkflowInvocation = {
  resourceId: string;
  version: string;
  inputs: Record<string, WorkflowValueRef>;
  retry?: { maxAttempts: number; backoffMs: number };
};

export type WorkflowOperationTarget={kind:"project_resource";resourceId:string;resourceType:"upload-files"};
export type WorkflowOperationProjection={kind:"png_window";offset?:number;limit?:number}|{kind:"native_index";startOrdinal?:number;limit?:number;kinds?:Array<"vector"|"text"|"image"|"clip"|"context">;text?:string};
export interface WorkflowOperationBinding {operation:Omit<PlatformOperationIdentity,"generation">;target:WorkflowOperationTarget;requestPins:Record<string,PlatformOperationSdkPinValue>}
export interface WorkflowNativeOperationCatalogItem extends WorkflowOperationBinding {title:string;businessInputSchema:Record<string,unknown>;files:Array<{fileId:string;name:string;sourceSha256:string}>}
export interface WorkflowNativeOperationCatalog {items:WorkflowNativeOperationCatalogItem[]}
export type WorkflowNode = WorkflowNodeBase & (
  | ({ kind: "agent" } & WorkflowInvocation)
  | ({ kind: "logic" } & WorkflowInvocation)
  | ({kind:"operation";inputs:Record<string,WorkflowValueRef>;output:WorkflowOperationProjection;retry?:{maxAttempts:number;backoffMs:number}} & WorkflowOperationBinding)
  | { kind: "condition"; left: WorkflowValueRef; operator: "eq" | "neq" | "gt" | "gte" | "lt" | "lte"; right: WorkflowScalar }
  | { kind: "approval"; reviewerRoleIds: string[]; allowRequesterReview: boolean; instructions?: string }
  | { kind: "end"; outcome: "completed" | "rejected" }
);

export type WorkflowEdge = {
  from: string;
  to: string;
  outcome: "success" | "failure" | "true" | "false" | "approved" | "rejected";
};

export interface WorkflowDefinition {
  schemaVersion: 1;
  id: string;
  projectId: string;
  title: string;
  entryNodeId: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface WorkflowDefinitionProblem { code: string; path: string }

/** Drafts may contain unfinished nodes; publication requires full validation. */
export interface WorkflowDraftDefinition {
  schemaVersion: 1;
  id: string;
  projectId: string;
  title: string;
  entryNodeId: string;
  nodes: unknown[];
  edges: unknown[];
}

export interface WorkflowDraftRecord {
  revision: number;
  /** Present on draft reads. Null means no version has been published. */
  publishedVersion?: number | null;
  definition: WorkflowDraftDefinition;
  problems: WorkflowDefinitionProblem[];
  digest: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}
export interface WorkflowVersionRecord {
  version: number;
  definition: WorkflowDefinition;
  digest: string;
  publishedAt: string;
  publishedBy: string;
}
export interface WorkflowCatalogItem {
  workflowId: string;
  title: string;
  revision: number;
  publishedVersion: number | null;
  updatedAt: string;
  updatedBy: string;
}
export interface WorkflowCatalogPageResponse { ok: true; items: WorkflowCatalogItem[]; nextCursor: string | null }
export interface WorkflowDraftResponse { ok: true; draft: WorkflowDraftRecord }
export interface WorkflowVersionResponse { ok: true; version: WorkflowVersionRecord }

export type WorkflowExecutionStatus = "ready" | "invoking" | "waiting_native" | "waiting_approval" | "retry_wait" | "cancel_requested" | "canceled" | "completed" | "rejected" | "failed" | "interrupted";
export type WorkflowProgressKind = "native_admitted" | "native_waiting" | "native_completed" | "native_canceled" | "condition_checked" | "approval_requested" | "approval_decided" | "invocation_started" | "invocation_completed" | "invocation_failed" | "retry_scheduled" | "retry_requested" | "cancel_requested" | "canceled" | "ended" | "interrupted" | "failed";
export interface WorkflowProgressEntry {
  sequence: number; at: string; nodeId: string; nodeLabel: string; kind: WorkflowProgressKind;
  attempt?: number; outcome?: "true" | "false" | "approved" | "rejected" | "completed";
}
/** Public progress only. Business inputs/outputs and worker credentials are never included. */
export interface WorkflowRunSummary {
  workflowTitle?: string; nodeLabel?: string;
  runId: string; projectId: string; workflowId: string; workflowVersion: number; requesterId: string;
  revision: number; status: WorkflowExecutionStatus; nodeId: string;
  createdAt: string; updatedAt: string; finishedAt?: string; retryAt?: string; errorCode?: string;
  canDecide: boolean;
  /** Manual run window; invocation IDs remain monotonic across retries. */
  attempt: number;
  canCancel: boolean;
  canRetry: boolean;
  cancellationRequestedAt?: string;
  cancellationCompletedAt?: string;
  approval?: { id: string; nodeId: string; requestedAt: string; mode?: "independent" | "administrator_single"; instructions?: string };
  /** Detail reads only: bounded, explicitly projected progress, never raw audit events. */
  progress?: { entries: WorkflowProgressEntry[]; truncated: boolean };
}
export interface WorkflowRunPageResponse { ok: true; items: WorkflowRunSummary[]; nextCursor: string | null; executionEnabled: boolean }

export type WorkflowResultJson = null | boolean | number | string | WorkflowResultJson[] | {[key:string]:WorkflowResultJson};
export interface WorkflowResultSelection {nodeId?:string}
/** Native output content and its actual delivery window; a directory carries no business payload. */
export interface WorkflowBusinessResult {
  runId:string;
  workflowId:string;
  workflowVersion:number;
  definitionDigest:string;
  attempt:number;
  resultMode:"all"|"directory"|"node";
  nodes:Array<{nodeId:string;outputsSha256:string;bytes:number}>;
  completeOutputsSha256:string;
  outputs:Record<string,WorkflowResultJson>;
  outputsSha256:string;
}

export { validateWorkflowDefinition } from "./workflow_definition_validation.js";

/** A fresh native-source projection; never substitutes for the recorded workflow output hash. */
export interface WorkflowNativeOutputRead {runId:string;nodeId:string;job:PlatformOperationJobRef;status:"working"|"completed"|"cancelled";output?:WorkflowResultJson;outputSha256?:string;isError?:boolean}
