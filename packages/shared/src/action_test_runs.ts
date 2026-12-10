import type { ActionFunctionOntologyEditPlan, ActionTypeId } from "./actions.js";

export type ActionTestRunStatus = "blocked" | "confirmation_required" | "ready";

export type ActionTestRunExternalCallKind =
  | "function"
  | "writeback_webhook"
  | "webhook_input_function";

export interface ActionTestRunExternalCall {
  /** Stable identifier included in the acknowledgement digest. */
  id: string;
  effectId: string;
  kind: ActionTestRunExternalCallKind;
  sourceId: string;
  purpose: string;
  requiredForResult: true;
  /** False means the definition cannot prove whether the Function leaves Foundry. */
  externalCallsDeclared: boolean;
}

export interface ActionTestRunSkippedEffect {
  effectId: string;
  kind: "side_effect_webhook" | "notification" | "schedule";
  reason: string;
}

export interface ActionTestRunCheck {
  id: "saved_definition" | "form_layout" | "current_user" | "submission_criteria" | "external_call_confirmation";
  status: "ready" | "blocked" | "confirmation_required";
  message: string;
}

export interface ActionTestRunRequest {
  definitionVersion: string;
  /** Pins a follow-up check or execution to the Action definition returned by the eligibility plan. */
  expectedDefinitionDigest?: string;
  parameters?: Record<string, unknown>;
  target?: string;
  savedObjectSetId?: string;
  acknowledgedExternalCallDigest?: string;
}

/**
 * Fail-closed plan for an Action Manager Test Run. `ready` means the request is
 * eligible for an execution engine; it never means that Ontology edits ran.
 */
export interface ActionTestRunPlanResponse {
  kind: "action_test_run_plan";
  generatedAt: string;
  actionTypeId: ActionTypeId;
  actionTypeVersion: string;
  definitionDigest: string;
  /** The server accepts expectedDefinitionDigest on a follow-up request. */
  supportsDefinitionDigestPin?: true;
  externalCallDigest: string;
  status: ActionTestRunStatus;
  currentPrincipalId?: string;
  ontologyEditsApplied: false;
  externalCallsExecuted: false;
  externalCalls: ActionTestRunExternalCall[];
  skippedPostEffects: ActionTestRunSkippedEffect[];
  checks: ActionTestRunCheck[];
  blockers: string[];
  warnings: string[];
  normalizedParameters: Record<string, unknown>;
}

export interface ActionTestRunResultBase {
  executorName: string;
  resultDigest: string;
  writebackCalls: ActionTestRunWritebackCallResult[];
}

export interface ActionTestRunFunctionResultPreview extends ActionTestRunResultBase {
  resultKind: "function_ontology_edit_plan";
  functionRunId: string;
  resolvedFunctionVersion: string;
  editPlanDigest: string;
  ontologyEditPlan: ActionFunctionOntologyEditPlan;
}

export interface ActionTestRunGovernedWriteResultPreview extends ActionTestRunResultBase {
  resultKind: "governed_write_plan";
  proposedChanges: {
    kind: "ontology_rules" | "data_connection_writeback" | "interface_data_connection_writeback";
    changeCount: number;
    payload: unknown;
  };
}

export type ActionTestRunResultPreview =
  | ActionTestRunFunctionResultPreview
  | ActionTestRunGovernedWriteResultPreview;

export interface ActionTestRunWritebackCallResult {
  effectId: string;
  webhookId: string;
  operationId: string;
  statusCode?: number;
  responseDigest: string;
  /** Visible only in the authorized execution response; durable evidence stores its digest. */
  responseBody?: unknown;
}

/**
 * Result of an actual Test Run computation. The Function may execute to
 * calculate its edit plan, but Ontology edits and post-effects are invariantly
 * disabled.
 */
export interface ActionTestRunExecutionResponse {
  kind: "action_test_run_execution";
  testRunId: string;
  startedAt: string;
  completedAt: string;
  status: "completed" | "blocked" | "failed";
  actionTypeId: ActionTypeId;
  actionTypeVersion: string;
  definitionDigest: string;
  externalCallDigest: string;
  currentPrincipalId: string;
  resultComputed: boolean;
  ontologyEditsApplied: false;
  externalCallsExecuted: boolean;
  postEffectsExecuted: false;
  skippedPostEffects: ActionTestRunSkippedEffect[];
  result?: ActionTestRunResultPreview;
  blockers: string[];
  warnings: string[];
  audit: {
    persisted: boolean;
    executorName?: string;
    externalCallConfirmationMatched: boolean;
    mutationSubmitted: boolean;
  };
}

/** Durable, tenant-scoped evidence. Parameter values and edit payloads are excluded. */
export interface ActionTestRunEvidenceRecord {
  testRunId: string;
  actionTypeId: ActionTypeId;
  actionTypeVersion: string;
  definitionDigest: string;
  externalCallDigest: string;
  currentPrincipalId: string;
  projectId: string;
  branchId?: string;
  resourceId?: string;
  resourceType?: string;
  organizationId: string;
  spaceId: string;
  status: ActionTestRunExecutionResponse["status"];
  startedAt: string;
  completedAt: string;
  resultComputed: boolean;
  ontologyEditsApplied: false;
  externalCallsExecuted: boolean;
  postEffectsExecuted: false;
  executorName?: string;
  functionRunId?: string;
  resolvedFunctionVersion?: string;
  editPlanDigest?: string;
  plannedEditCount?: number;
  resultDigest?: string;
  plannedChangeCount?: number;
  writebackCallCount?: number;
  writebackResponseDigests?: string[];
  blockers: string[];
  warnings: string[];
}

export interface ActionTestRunEvidenceListResponse {
  kind: "action_test_run_evidence_list";
  actionTypeId: ActionTypeId;
  definitionDigest?: string;
  records: ActionTestRunEvidenceRecord[];
}
