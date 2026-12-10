import type { OntologyObjectTypeId } from "../../ontology.js";

export type WriteOperation =
  | "create_document"
  | "update_document"
  | "delete_document"
  | "create_part"
  | "delete_part"
  | "update_bom"
  | "import_content"
  | "create_capa"
  | "unknown";

export interface WriteExecutorDryRunResult {
  ok: boolean;
  checkedAt: string;
  executorName: string;
  operation: WriteOperation;
  method?: string;
  endpoint?: string;
  payloadPreview?: unknown;
  preflight?: WriteExecutorPreflightPlan;
  blockers: string[];
  warnings: string[];
  realWriteEnabled: boolean;
  mutationSubmitted: boolean;
  /** True only when dry-run submitted a result-producing external call. */
  externalCallSubmitted?: boolean;
}

export interface WriteExecutorPreflightPlan {
  required: boolean;
  objectNumber?: string;
  objectId?: string;
  expectedVersion?: string;
  expectedState?: string;
  lookupEndpoint?: string;
  checks: string[];
}

export interface WriteExecutorPreflightResult extends WriteExecutorPreflightPlan {
  ok: boolean;
  checkedAt: string;
  blockers: string[];
  warnings: string[];
  currentVersion?: string;
  currentState?: string;
  responsePreview?: unknown;
}

export type WriteExecutorMutationAuditOutcome =
  | "blocked_before_submit"
  | "submitted"
  | "succeeded"
  | "failed";

export type WriteExecutorMutationFailureKind =
  | "windchill_version_conflict"
  | "windchill_checkout_conflict"
  | "windchill_bom_usage_missing"
  | "windchill_validation_error"
  | "windchill_transport_unknown"
  | "windchill_server_error"
  | "windchill_unknown_failure";

export type WriteExecutorRollbackStatus =
  | "not_required"
  | "manual_review_required"
  | "not_available";

export interface WriteExecutorRollbackPlan {
  required: boolean;
  status: WriteExecutorRollbackStatus;
  reason: string;
  suggestedAction?: string;
  evidence: string[];
}

export interface WriteExecutorMutationAudit {
  auditId: string;
  submittedAt: string;
  completedAt?: string;
  outcome: WriteExecutorMutationAuditOutcome;
  method: string;
  endpoint: string;
  payloadPreview?: unknown;
  preflightOk?: boolean;
  responseStatus?: number;
  responseStatusText?: string;
  responsePreview?: unknown;
  failureKind?: WriteExecutorMutationFailureKind;
  rollback: WriteExecutorRollbackPlan;
  retryGuidance?: string[];
  notes: string[];
}

export interface ActionCreatedObjectReference {
  /** Stable edit identifier from the immutable Function Ontology edit plan. */
  editId: string;
  objectTypeId: OntologyObjectTypeId;
  /** Authoritative identifier returned by the governed write target. */
  objectId: string;
}

export interface ActionCreatedLinkReference {
  /** Stable Action effect identifier from the immutable proposal. */
  effectId: string;
  linkTypeId: string;
  source: {
    objectTypeId: OntologyObjectTypeId;
    objectId: string;
  };
  target: {
    objectTypeId: OntologyObjectTypeId;
    objectId: string;
  };
  /** Authoritative backing-object identity returned by the governed connector. */
  backingObjectTypeId: OntologyObjectTypeId;
  backingObjectId: string;
}

export interface WriteExecutorExecutionResult {
  ok: boolean;
  executed: boolean;
  startedAt?: string;
  executedAt: string;
  executorName: string;
  operation: WriteOperation;
  mutationSubmitted: boolean;
  retryable: boolean;
  externalReviewRequired?: true;
  blockers: string[];
  warnings: string[];
  preflight?: WriteExecutorPreflightResult;
  mutationAudit?: WriteExecutorMutationAudit;
  responsePreview?: unknown;
  createdObjects?: ActionCreatedObjectReference[];
  createdLinks?: ActionCreatedLinkReference[];
}
