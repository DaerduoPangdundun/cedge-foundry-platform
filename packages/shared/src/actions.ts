export type {ActionAttachmentReference, ActionAttachmentUploadResponse, ActionMediaUploadReference, ActionMediaReference, ActionMediaUploadResponse} from "./domains/actions/action_media.js";
export type {WriteExecutionOutboxListResponse} from './domains/actions/action_outbox_list_response.js';
export type { WriteExecutionOutboxDrainRequest, WriteExecutionOutboxDrainSummary, WriteExecutionOutboxDrainResponse, WriteExecutionOutboxRetryRequest, WriteExecutionOutboxRetryResponse, WriteExecutionRevertRequest, WriteExecutionRevertResponse } from './domains/actions/action_outbox_responses.js';
import type {
  AgentAuditResult,
  AgentRiskLevel,
  ToolboxId
} from "./index.js";
import type { SearchResultKind } from "./evidence.js";
import type {
  OntologyObjectTypeId,
  OntologyPropertyTypeClass
} from "./ontology.js";
import type {
  ActionParameterConstraintsDefinition,
  ActionParameterInputMode,
  ActionParameterType,
  ActionParameterVisibility,
  ActionStructFieldType,
  ActionStructParameterFieldDefinition
} from "./domains/actions/action_parameter_contracts.js";
import type {
  ActionDataConnectionExecutorBinding,
  ActionWebhookOutputDefinition
} from "./domains/actions/action_execution_contracts.js";
import type {
  ModelStudioFramework,
  ModelStudioRuntimeExecutionMode,
  ModelStudioRuntimeStatus,
  ModelStudioSchemaField,
  ModelStudioTaskType
} from "./models.js";
import type { SimulationRunProfileBinding } from "./simulation.js";
import { failedDataConnectionWebhookRequiresReview } from "./domains/data-connection/data_connection_operations.js";
import type {
  ActionCreatedLinkReference,
  ActionCreatedObjectReference,
  WriteExecutorDryRunResult,
  WriteExecutorExecutionResult,
  WriteExecutorMutationAudit,
  WriteExecutorMutationAuditOutcome,
  WriteExecutorMutationFailureKind,
  WriteExecutorPreflightPlan,
  WriteExecutorPreflightResult,
  WriteExecutorRollbackPlan,
  WriteExecutorRollbackStatus,
  WriteOperation
} from "./domains/actions/action_write_executor.js";

export type {
  ActionCreatedLinkReference,
  ActionCreatedObjectReference,
  WriteExecutorDryRunResult,
  WriteExecutorExecutionResult,
  WriteExecutorMutationAudit,
  WriteExecutorMutationAuditOutcome,
  WriteExecutorMutationFailureKind,
  WriteExecutorPreflightPlan,
  WriteExecutorPreflightResult,
  WriteExecutorRollbackPlan,
  WriteExecutorRollbackStatus,
  WriteOperation
} from "./domains/actions/action_write_executor.js";
export type {
  ActionParameterConstraintsDefinition,
  ActionParameterInputMode,
  ActionParameterType,
  ActionParameterVisibility,
  ActionStructFieldType,
  ActionStructParameterFieldDefinition
} from "./domains/actions/action_parameter_contracts.js";
export type {
  ActionDataConnectionExecutorBinding,
  ActionWebhookOutputDefinition,
  ActionWebhookOutputType
} from "./domains/actions/action_execution_contracts.js";

export type WriteProposalStatus = "draft" | "approved" | "rejected" | "withdrawn" | "executed" | "failed" | "reverted";

/** Canonical identity text shared by native idempotency and read-only proposal lookup. */
export function actionProposalIdempotencyIdentityText(input: {
  organizationId: string; spaceId: string; projectId: string; actor: string;
  actionTypeId?: string; key: string;
}): string {
  return JSON.stringify({
    ...(input.actionTypeId !== undefined ? { actionTypeId: input.actionTypeId } : {}),
    actor: input.actor, key: input.key, organizationId: input.organizationId,
    projectId: input.projectId, spaceId: input.spaceId
  });
}
export type ActionTypeId = string;
export type ActionTypeOperation = WriteOperation | (string & {});
export type ActionValidationPhase = "proposal" | "approval" | "dry_run" | "execute";
export { parseActionLogicEvidencePolicy } from "./domains/actions/action_logic_evidence.js";
export type { ActionLogicEvidencePolicy, ActionLogicEvidenceReference, ActionLogicEvidenceReceipt, ActionLogicEvidenceCheckRequest, ActionLogicEvidenceCheckResponse } from "./domains/actions/action_logic_evidence.js";

/** Immutable Simulation evidence that a governed decision proposal may cite. */
export interface ActionSimulationEvidenceReference {
  candidateRunId: string;
  baselineRunId?: string;
  eventIds: string[];
  metricIds: string[];
  profileBinding: SimulationRunProfileBinding;
}
export type ActionEffectKind =
  | "validate"
  | "create"
  | "update"
  | "delete"
  | "link"
  | "create_link"
  | "delete_link"
  | "create_interface"
  | "update_interface"
  | "delete_interface"
  | "create_interface_link"
  | "delete_interface_link"
  | "function"
  | "upload"
  | "notify"
  | "webhook"
  | "schedule"
  | "audit"
  | "blocked";
export type ActionExecutionMode = "proposal_only" | "dry_run_only" | "executor_v0" | "blocked";

export interface ActionTypeProjectBinding {
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  source?: string;
}

export interface ActionParameterDefinition {
  id: string;
  label: string;
  type: ActionParameterType;
  required: boolean;
  description?: string;
  enumValues?: string[];
  /** Attachment parameters may accept a list only when the backing property also allows multiple values. */
  allowMultiple?: boolean;
  /** Required for media_reference parameters and resolved from a governed Media Set binding. */
  mediaSourceRid?: string;
  objectType?: OntologyObjectTypeId;
  interfaceId?: string;
  allowedObjectTypeIds?: OntologyObjectTypeId[];
  structTypeId?: string;
  structFields?: ActionStructParameterFieldDefinition[];
  secret?: boolean;
  inputMode?: ActionParameterInputMode;
  visibility?: ActionParameterVisibility;
  defaultValue?: ActionParameterDefaultValueDefinition;
  constraints?: ActionParameterConstraintsDefinition;
  overrides?: ActionParameterOverrideDefinition[];
  dropdown?: ActionParameterDropdownDefinition;
  typeClasses?: OntologyPropertyTypeClass[];
}

/** String timestamps use a governed temporal marker and canonical UTC wire values. */
export function actionParameterIsTimestamp(parameter: Partial<Pick<ActionParameterDefinition, "type" | "typeClasses">>): boolean {
  return parameter.type === "string" && parameter.typeClasses?.some(value => value.kind === "temporal" && value.name === "timestamp") === true;
}

export function isCanonicalActionTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}

export interface ActionParameterDefaultValueDefinition {
  kind: "static" | "object_property" | "current_user" | "current_time" | "current_object";
  value?: unknown;
  objectParameterId?: string;
  propertyId?: string;
}

export interface ActionParameterOverrideDefinition {
  id: string;
  /** Expression trees are authoritative whenever version is expression-v1. */
  version?: "expression-v1";
  when?: ActionSubmissionGroupDefinition;
  /** @deprecated Derived first condition retained while stored definitions migrate. */
  condition: ActionSubmissionConditionDefinition;
  required?: boolean;
  visibility?: ActionParameterVisibility;
  inputMode?: ActionParameterInputMode;
  defaultValue?: ActionParameterDefaultValueDefinition;
  constraints?: ActionParameterConstraintsDefinition;
}

export function actionParameterOverrideRoot(
  override: ActionParameterOverrideDefinition
): ActionSubmissionGroupDefinition {
  if (override.version === "expression-v1" && override.when) return override.when;
  return {
    id: `${override.id}-when`,
    kind: "group",
    operator: "all",
    children: [{ kind: "condition", condition: override.condition, failureMessage: "" }],
    failureMessage: ""
  };
}

export function actionParameterOverrideConditions(
  override: ActionParameterOverrideDefinition
): ActionSubmissionConditionDefinition[] {
  return actionSubmissionGroupConditions(actionParameterOverrideRoot(override));
}

export interface ActionParameterDropdownFilterDefinition {
  id: string;
  propertyId: string;
  /** Values within one property filter are ORed; separate filters are ANDed. */
  values: ActionSubmissionValueDefinition[];
}

export interface ActionParameterDropdownDefinition {
  source: "object_set";
  objectTypeId: OntologyObjectTypeId;
  /** Required for non-object parameters; omitted when each option is an object reference. */
  valuePropertyId?: string;
  filters?: ActionParameterDropdownFilterDefinition[];
}

export interface ActionParameterOption {
  value: unknown;
  label: string;
  objectTypeId?: OntologyObjectTypeId;
  objectId?: string;
}

export interface ActionParameterOptionsRequest {
  parameters?: Record<string, unknown>;
  query?: string;
  limit?: number;
}

export interface ActionParameterOptionsResponse {
  ok: true;
  kind: "action_parameter_options";
  generatedAt: string;
  actionTypeId: ActionTypeId;
  parameterId: string;
  options: ActionParameterOption[];
  truncated: boolean;
}

export type ActionSubmissionConditionOperator =
  | "is"
  | "is_not"
  | "includes"
  | "includes_any"
  | "less_than"
  | "less_than_or_equal"
  | "greater_than"
  | "greater_than_or_equal"
  | "matches";

export interface ActionSubmissionValueDefinition {
  source: "parameter" | "current_user" | "execution_context" | "static";
  parameterId?: string;
  propertyId?: string;
  userAttribute?: "id" | "group_ids" | "organization" | (string & {});
  executionContextAttribute?: "ontology_scenario";
  value?: unknown;
}

export interface ActionSubmissionConditionDefinition {
  id: string;
  left: ActionSubmissionValueDefinition;
  operator: ActionSubmissionConditionOperator;
  right: ActionSubmissionValueDefinition;
}

export interface ActionSubmissionConditionNodeDefinition {
  kind: "condition";
  condition: ActionSubmissionConditionDefinition;
  failureMessage: string;
}

export interface ActionSubmissionGroupDefinition {
  id: string;
  kind: "group";
  operator: "all" | "any" | "none";
  children: ActionSubmissionCriteriaNodeDefinition[];
  failureMessage: string;
}

export type ActionSubmissionCriteriaNodeDefinition =
  | ActionSubmissionConditionNodeDefinition
  | ActionSubmissionGroupDefinition;

export interface ActionSubmissionCriteriaDefinition {
  /** Expression trees are authoritative whenever version is expression-v1. */
  version?: "expression-v1";
  root?: ActionSubmissionGroupDefinition;
  /** @deprecated Derived flat projection retained while stored definitions migrate. */
  logic: "all" | "any";
  /** @deprecated Derived flat projection retained while stored definitions migrate. */
  conditions: ActionSubmissionConditionDefinition[];
  /** @deprecated Root fallback message retained while stored definitions migrate. */
  failureMessage: string;
  scope?: "organization" | "group" | "user";
  submitterMode?: "everyone_in_scope" | "specific_submitters" | "object_collaborators";
  submittingActions?: "visible_to_submitters" | "hidden";
}

export function actionSubmissionCriteriaRoot(
  criteria: ActionSubmissionCriteriaDefinition
): ActionSubmissionGroupDefinition {
  if (criteria.version === "expression-v1" && criteria.root) return criteria.root;
  return {
    id: "root",
    kind: "group",
    operator: criteria.logic,
    children: criteria.conditions.map((condition) => ({
      kind: "condition",
      condition,
      failureMessage: criteria.failureMessage
    })),
    failureMessage: criteria.failureMessage
  };
}

export function actionSubmissionCriteriaConditions(
  criteria: ActionSubmissionCriteriaDefinition | undefined
): ActionSubmissionConditionDefinition[] {
  if (!criteria) return [];
  if (criteria.version !== "expression-v1" || !criteria.root) return criteria.conditions;
  return actionSubmissionGroupConditions(criteria.root);
}

export function actionSubmissionGroupConditions(
  root: ActionSubmissionGroupDefinition
): ActionSubmissionConditionDefinition[] {
  const conditions: ActionSubmissionConditionDefinition[] = [];
  const visit = (node: ActionSubmissionCriteriaNodeDefinition) => {
    if (node.kind === "condition") conditions.push(node.condition);
    else node.children.forEach(visit);
  };
  root.children.forEach(visit);
  return conditions;
}

export interface ActionFormDefinition {
  layout: "form" | "table";
  contentOrder: string[];
  sections?: ActionFormSectionDefinition[];
}

export interface ActionFormSectionOverrideDefinition {
  id: string;
  condition: ActionSubmissionConditionDefinition;
  visibility?: ActionParameterVisibility;
  collapsed?: boolean;
}

export interface ActionFormSectionDefinition {
  id: string;
  title: string;
  description?: string;
  columns: 1 | 2;
  parameterIds: string[];
  secondColumnParameterIds?: string[];
  collapsible?: boolean;
  initiallyCollapsed?: boolean;
  visibility?: ActionParameterVisibility;
  overrides?: ActionFormSectionOverrideDefinition[];
}

export interface ActionValidationRuleDefinition {
  id: string;
  phase: ActionValidationPhase;
  severity: AgentRiskLevel;
  expression: string;
  message: string;
  requiredEvidence?: string[];
}

export interface ActionEffectDefinition {
  id: string;
  kind: ActionEffectKind;
  target: OntologyObjectTypeId;
  targetObjectTypeId?: OntologyObjectTypeId;
  description: string;
  endpoint?: string;
  objectParameterId?: string;
  propertyMappings?: ActionRulePropertyMappingDefinition[];
  link?: ActionLinkRuleConfiguration;
  interface?: ActionInterfaceRuleConfiguration;
  function?: ActionFunctionRuleConfiguration;
  webhook?: ActionWebhookEffectConfiguration;
  notification?: ActionNotificationEffectConfiguration;
  schedule?: ActionScheduleEffectConfiguration;
}

export interface ActionLinkRuleConfiguration {
  linkTypeId: string;
  sourceObjectTypeId: OntologyObjectTypeId;
  targetObjectTypeId: OntologyObjectTypeId;
  sourceObjectParameterId: string;
  targetObjectParameterId: string;
}

export interface ActionInterfaceRuleConfiguration {
  interfaceId: string;
  operation: "create" | "update" | "delete" | "create_link" | "delete_link";
  implementingObjectTypeIds: OntologyObjectTypeId[];
  interfaceReferenceParameterId?: string;
  objectTypeParameterId?: string;
  linkConstraintId?: string;
  sourceParameterId?: string;
  targetParameterId?: string;
}

export interface ActionFunctionRuleInputMappingDefinition {
  functionInputId: string;
  parameterId: string;
}

export interface ActionFunctionBatchFieldMappingDefinition {
  fieldId: string;
  parameterId: string;
}

export interface ActionFunctionBatchExecutionConfiguration {
  enabled: true;
  listInputId: string;
  itemMappings: ActionFunctionBatchFieldMappingDefinition[];
}

export interface ActionFunctionBatchCallItem {
  /** Stable caller identity used in immutable proposal and retry evidence. */
  itemId: string;
  /** Authoritative default-expanded parameters once prepared by the server. */
  parameters: Record<string, unknown>;
}

export interface ActionFunctionBatchCall {
  mode: "function_batch";
  items: ActionFunctionBatchCallItem[];
}

export interface ActionFunctionRuleConfiguration {
  functionId: string;
  version: string;
  versionRange?: string;
  autoUpgrade: boolean;
  inputMappings: ActionFunctionRuleInputMappingDefinition[];
  provenanceObjectTypeIds: OntologyObjectTypeId[];
  /** Published Function capability used to fail closed for branch external calls. */
  externalCalls?: boolean;
  batchExecution?: ActionFunctionBatchExecutionConfiguration;
}

export type ActionFunctionOntologyEdit =
  | {
      id: string;
      kind: "create_object";
      objectTypeId: OntologyObjectTypeId;
      objectId: string;
      properties: Record<string, unknown>;
    }
  | {
      id: string;
      kind: "update_object";
      objectTypeId: OntologyObjectTypeId;
      objectId: string;
      properties: Record<string, unknown>;
    }
  | {
      id: string;
      kind: "delete_object";
      objectTypeId: OntologyObjectTypeId;
      objectId: string;
    }
  | {
      id: string;
      kind: "create_link" | "delete_link";
      linkTypeId: string;
      source: {
        objectTypeId: OntologyObjectTypeId;
        objectId: string;
      };
      target: {
        objectTypeId: OntologyObjectTypeId;
        objectId: string;
      };
    };

/**
 * Immutable output contract for a governed Function-backed Action. A Function
 * run is not treated as an Ontology write unless it returns this plan and the
 * plan is accepted by the governed Action executor.
 */
export interface ActionFunctionOntologyEditPlan {
  version: "1";
  edits: ActionFunctionOntologyEdit[];
}

export interface ActionSideEffectInputMappingDefinition {
  inputId: string;
  value: ActionRulePropertyMappingDefinition["value"];
}

export interface ActionWebhookEffectConfiguration {
  webhookId: string;
  mode: "writeback" | "side_effect";
  inputMappings: ActionSideEffectInputMappingDefinition[];
  /** Typed JSON outputs exposed to rules after a successful writeback call. */
  outputSchema?: ActionWebhookOutputDefinition[];
  inputFunctionId?: string;
  /** Immutable saved Function version used to compute webhook inputs. */
  inputFunctionVersion?: string;
  /** Published capability declaration; required whenever inputFunctionId is set. */
  inputFunctionExternalCalls?: boolean;
}

export interface ActionNotificationRecipientDefinition {
  source: "static" | "parameter" | "object_parameter_property" | "current_user" | "function";
  userIds?: string[];
  groupIds?: string[];
  parameterId?: string;
  objectParameterId?: string;
  objectPropertyId?: string;
  functionId?: string;
}

export {parseActionReminder} from "./domains/actions/action_reminder.js";
export type {ActionReminderDefinition} from "./domains/actions/action_reminder.js";

export interface ActionNotificationEffectConfiguration {
  reminder?: import("./domains/actions/action_reminder.js").ActionReminderDefinition;
  recipients: ActionNotificationRecipientDefinition[];
  subject?: string;
  body?: string;
  link?: string;
  linkLabel?: string;
  contentFunctionId?: string;
}

export interface ActionScheduleEffectConfiguration {
  /** Project-scoped schedule RID selected during Action authoring. */
  scheduleRid: string;
  parameterMappings: Array<{
    scheduleParameterId: string;
    value: ActionRulePropertyMappingDefinition["value"];
  }>;
}

export interface ActionRulePropertyMappingDefinition {
  propertyId: string;
  structFieldMappings?: Array<{
    propertyFieldId: string;
    parameterFieldId: string;
  }>;
  value: {
    source:
      | "parameter"
      | "object_parameter_property"
      | "static"
      | "current_user"
      | "current_time"
      | "writeback_response"
      | "schedule_run_rid";
    parameterId?: string;
    objectParameterId?: string;
    objectPropertyId?: string;
    /** Earlier writeback webhook whose JSON response supplies this value. */
    webhookEffectId?: string;
    /** Non-empty path within the writeback webhook JSON response. */
    outputPath?: string[];
    scheduleEffectId?: string;
    value?: unknown;
  };
}

export interface ActionScheduleRunRidReference {
  kind: "action_schedule_run_rid";
  scheduleEffectId: string;
}

export interface ActionOntologyBinding {
  primaryObjectType: OntologyObjectTypeId;
  affectedObjectTypes: OntologyObjectTypeId[];
  effectObjectTypes: OntologyObjectTypeId[];
}

export interface ActionInterfaceExecutionResolution {
  effectId: string;
  interfaceId: string;
  operation: ActionInterfaceRuleConfiguration["operation"];
  concreteObjectTypeId?: OntologyObjectTypeId;
  concreteObjectId?: string;
  concreteTargetObjectTypeId?: OntologyObjectTypeId;
  concreteTargetObjectId?: string;
  linkConstraintId?: string;
  concreteLinkTypeIds?: string[];
  concreteLinkBackings?: Array<{
    linkTypeId: string;
    backingObjectTypeId: OntologyObjectTypeId;
    backingObjectId?: string;
    sourcePropertyId: string;
    targetPropertyId: string;
  }>;
  propertyMappings: Array<{
    interfacePropertyId: string;
    objectPropertyId: string;
  }>;
}

export interface ActionAuthorizationDefinition {
  allowedRoles?: string[];
  allowedGroups?: string[];
  approvalRoles?: string[];
  approvalGroups?: string[];
  deniedRoles?: string[];
  /**
   * Optional Action-level security envelope. Read security is an upper bound
   * on marked input data; write security is the minimum boundary that every
   * resulting object must satisfy.
   */
  accessConstraints?: ActionAccessConstraintsDefinition;
  /** @deprecated Use accessConstraints.read and accessConstraints.write. */
  requiredActorMarkings?: string[];
  /** @deprecated Use accessConstraints.read and accessConstraints.write. */
  allowedObjectMarkings?: string[];
  /** @deprecated Use accessConstraints.read and accessConstraints.write. */
  blockedObjectMarkings?: string[];
  /** @deprecated Action definitions cannot grant mandatory markings; use the verified principal markingIds. */
  actorMarkingGrants?: Array<{
    marking: string;
    roles?: string[];
    groups?: string[];
    permissions?: string[];
  }>;
  notes?: string[];
}

export interface ActionSecurityBoundaryDefinition {
  classification: {
    mode: "all" | "any";
    markingIds: string[];
  };
  mandatoryMarkingIds: string[];
  organizationIds: string[];
}

export interface ActionAccessConstraintsDefinition {
  enabled: true;
  version: "read-write-v1";
  read: ActionSecurityBoundaryDefinition;
  write: ActionSecurityBoundaryDefinition;
}

const ACTION_PRINCIPAL_AUTHORIZATION_FIELDS = [
  "allowedGroups",
  "approvalGroups"
] as const satisfies ReadonlyArray<keyof ActionAuthorizationDefinition>;

export function actionAuthorizationUsesPrincipalConstraints(
  authorization?: ActionAuthorizationDefinition
): boolean {
  return ACTION_PRINCIPAL_AUTHORIZATION_FIELDS.some((field) =>
    Array.isArray(authorization?.[field]) && authorization[field]!.length > 0
  );
}

export function actionAuthorizationUsesSecurityConstraints(
  authorization?: ActionAuthorizationDefinition
): boolean {
  return Boolean(
    authorization?.accessConstraints
    || authorization?.requiredActorMarkings?.length
    || authorization?.allowedObjectMarkings?.length
    || authorization?.blockedObjectMarkings?.length
  );
}

export interface ActionActorContext {
  user?: string;
  roles?: string[];
  markings?: string[];
}

export interface ActionModelBindingDefinition {
  modelId: string;
  modelVersion: string;
  contractDigest: string;
  resultObjectTypeId?: OntologyObjectTypeId;
}

export interface ActionPreflightEvidenceRuleDefinition {
  id: string;
  propertyId: string;
  allowedValues: string[];
  emptyPropertyIds?: string[];
  readyMessage: string;
  blockedMessage: string;
}

export interface ActionPreflightTrainingContractDefinition {
  labelObjectTypeId: OntologyObjectTypeId;
  labelPropertyId: string;
  labelContractVersion: string;
  allowedLabelValues: string[];
  labelIdPropertyId: string;
  sourceObjectIdPropertyId: string;
  contractVersionPropertyId: string;
  workflowStatusPropertyId: string;
  approvedWorkflowStatus: string;
  proposerPropertyId: string;
  reviewerPropertyId: string;
  evidenceDigestPropertyId: string;
  evidenceSnapshotPropertyId: string;
  sourceObjectUpdatedAtPropertyId: string;
  reviewedAtPropertyId: string;
  approvedLabelDataset?: {
    resourceId: string;
    fileName: string;
    format: "csv";
    derivedDatasets?: {
      version: string;
      partitionStrategy: "stratified_source_object_hash";
      partitionSalt: string;
      featurePropertyIds: string[];
      evaluationPercent: number;
      minimumRecordsPerLabelPerPartition: number;
      training: {
        resourceId: string;
        fileName: string;
        format: "csv";
      };
      evaluation: {
        resourceId: string;
        fileName: string;
        format: "csv";
      };
      modelStudioTraining?: {
        resourceId: string;
        name: string;
        taskType: ModelStudioTaskType;
        framework: ModelStudioFramework;
        trainSplit: number;
        validationSplit: number;
        schema: ModelStudioSchemaField[];
      };
    };
  };
  minimumLabeledRecords: number;
  minimumDistinctLabelValues: number;
}

export interface ActionPreflightDefinition {
  id: string;
  version: string;
  objectParameterId: string;
  evidencePropertyIds: string[];
  evidenceRules?: ActionPreflightEvidenceRuleDefinition[];
  model?: {
    required: boolean;
    resultObjectTypeId?: OntologyObjectTypeId;
    training?: ActionPreflightTrainingContractDefinition;
  };
}

export {parseActionAgentInput} from "./domains/actions/action_agent_input.js";
export type {ActionAgentInputDefinition} from "./domains/actions/action_agent_input.js";
export {parseActionAgentLifecycle} from "./domains/actions/action_agent_lifecycle.js";
export type {ActionAgentLifecycleDefinition} from "./domains/actions/action_agent_lifecycle.js";

export {parseActionAutomation} from "./domains/actions/action_automation.js";
export type {ActionAutomationDefinition} from "./domains/actions/action_automation.js";

export {parseActionPrincipalAssignment} from "./domains/actions/action_principal_assignment.js";
export type {ActionPrincipalAssignmentDefinition} from "./domains/actions/action_principal_assignment.js";

export interface ActionTypeDefinition {
  logicEvidence?: import("./domains/actions/action_logic_evidence.js").ActionLogicEvidencePolicy;
  principalAssignment?: import("./domains/actions/action_principal_assignment.js").ActionPrincipalAssignmentDefinition;
  automation?: import("./domains/actions/action_automation.js").ActionAutomationDefinition;
  id: ActionTypeId;
  version: string;
  title: string;
  description: string;
  icon?: string;
  iconColor?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  projectBinding?: ActionTypeProjectBinding;
  operation: ActionTypeOperation;
  objectTypes: OntologyObjectTypeId[];
  ontology: ActionOntologyBinding;
  riskLevel: AgentRiskLevel;
  executionMode: ActionExecutionMode;
  approvalRequired: boolean;
  /** Administrator-reviewed intake policy carried by the published Action definition. */
  automaticIntakePolicy?: { policyId: string; submitterPrincipalId: string };
  /** Input mapping only; this does not authorize or trigger an Agent invocation. */
  agentInput?: import("./domains/actions/action_agent_input.js").ActionAgentInputDefinition;
  agentLifecycle?: import("./domains/actions/action_agent_lifecycle.js").ActionAgentLifecycleDefinition;
  realWriteEnvironmentFlag: string;
  parameters: ActionParameterDefinition[];
  form?: ActionFormDefinition;
  /** Legacy persisted form order retained while existing drafts migrate to form.contentOrder. */
  formContentOrder?: string[];
  submissionCriteria?: ActionSubmissionCriteriaDefinition;
  branching?: ActionBranchingPolicy;
  revertButtonAfterSubmission?: boolean;
  monitoring?: ActionMonitoringDefinition;
  validationRules: ActionValidationRuleDefinition[];
  effects: ActionEffectDefinition[];
  requiredToolboxes: ToolboxId[];
  modelBinding?: ActionModelBindingDefinition;
  preflight?: ActionPreflightDefinition;
  authorization?: ActionAuthorizationDefinition;
  executor?: ActionExecutorDefinition;
  guardrails: string[];
}

export interface ActionBranchingPolicy {
  webhooks?: "disabled" | "enabled";
  functionsWithExternalCalls?: "blocked" | "enabled";
  notifications?: "disabled" | "branch_owner" | "default_recipients";
}

export interface ActionBranchExecutionContext {
  branchName: string;
  branchOwnerId: string;
  projectId: string;
  indexedObjectTypeIds: OntologyObjectTypeId[];
  resolvedAt: string;
}

export interface ActionBranchSideEffectEvidence {
  suppressedEffectIds: string[];
  reroutedNotificationEffectIds: string[];
  webhooksEnabled: boolean;
  notificationMode: "disabled" | "branch_owner" | "default_recipients";
}

export interface ActionInlineEditEligibilityIssue {
  code:
    | "not_single_object_update"
    | "missing_object_parameter"
    | "object_type_mismatch"
    | "missing_current_object_default"
    | "missing_object_property_default"
    | "invalid_property_mapping"
    | "side_effect_not_supported"
    | "linked_submission_criteria_not_supported";
  message: string;
  parameterId?: string;
  effectId?: string;
}

export interface ActionInlineEditEligibility {
  eligible: boolean;
  actionTypeId: ActionTypeId;
  objectTypeId?: OntologyObjectTypeId;
  objectParameterId?: string;
  effectId?: string;
  editablePropertyIds: string[];
  issues: ActionInlineEditEligibilityIssue[];
}

export function actionInlineEditEligibility(
  actionType: ActionTypeDefinition
): ActionInlineEditEligibility {
  const issues: ActionInlineEditEligibilityIssue[] = [];
  const objectEffects = actionType.effects.filter((effect) => effect.kind === "update");
  const unsupportedEffects = actionType.effects.filter((effect) => effect.kind !== "update");
  if (objectEffects.length !== 1 || actionType.effects.length !== 1) {
    issues.push({
      code: "not_single_object_update",
      message: "Inline edits require exactly one update rule and no additional effects."
    });
  }
  for (const effect of unsupportedEffects) {
    issues.push({
      code: effect.kind === "notify" || effect.kind === "webhook" || effect.kind === "schedule"
        ? "side_effect_not_supported"
        : "not_single_object_update",
      message: `Inline edits do not support '${effect.kind}' effects.`,
      effectId: effect.id
    });
  }
  const effect = objectEffects[0];
  const objectParameterId = effect?.objectParameterId?.trim();
  const objectParameter = objectParameterId
    ? actionType.parameters.find((parameter) => parameter.id === objectParameterId)
    : undefined;
  if (!objectParameterId || !objectParameter || objectParameter.type !== "object_ref") {
    issues.push({
      code: "missing_object_parameter",
      message: "Inline edits require an object reference parameter on the update rule.",
      ...(effect ? { effectId: effect.id } : {})
    });
  }
  const objectTypeId = effect?.targetObjectTypeId?.trim()
    || effect?.target?.trim()
    || objectParameter?.objectType?.trim();
  if (
    objectParameter
    && objectTypeId
    && objectParameter.objectType
    && objectParameter.objectType !== objectTypeId
  ) {
    issues.push({
      code: "object_type_mismatch",
      message: `Update rule target '${objectTypeId}' does not match object parameter type '${objectParameter.objectType}'.`,
      parameterId: objectParameter.id,
      ...(effect ? { effectId: effect.id } : {})
    });
  }
  if (objectParameter && objectParameter.defaultValue?.kind !== "current_object") {
    issues.push({
      code: "missing_current_object_default",
      message: `Object parameter '${objectParameter.id}' must default to the current object.`,
      parameterId: objectParameter.id
    });
  }
  for (const parameter of actionType.parameters) {
    if (parameter.id === objectParameterId) continue;
    const definition = parameter.defaultValue;
    if (
      definition?.kind !== "object_property"
      || definition.objectParameterId !== objectParameterId
      || !definition.propertyId?.trim()
    ) {
      issues.push({
        code: "missing_object_property_default",
        message: `Parameter '${parameter.id}' must default from a property of '${objectParameterId ?? "the current object"}'.`,
        parameterId: parameter.id
      });
    }
  }
  const editablePropertyIds: string[] = [];
  for (const mapping of effect?.propertyMappings ?? []) {
    const parameter = mapping.value.parameterId
      ? actionType.parameters.find((candidate) => candidate.id === mapping.value.parameterId)
      : undefined;
    if (
      mapping.value.source !== "parameter"
      || !parameter
      || parameter.id === objectParameterId
      || parameter.defaultValue?.kind !== "object_property"
      || parameter.defaultValue.objectParameterId !== objectParameterId
      || parameter.defaultValue.propertyId !== mapping.propertyId
    ) {
      issues.push({
        code: "invalid_property_mapping",
        message: `Property '${mapping.propertyId}' must map from a parameter defaulting to that property on the current object.`,
        ...(parameter ? { parameterId: parameter.id } : {}),
        ...(effect ? { effectId: effect.id } : {})
      });
      continue;
    }
    editablePropertyIds.push(mapping.propertyId);
  }
  if (effect && !effect.propertyMappings?.length) {
    issues.push({
      code: "invalid_property_mapping",
      message: "Inline edits require at least one property mapping.",
      effectId: effect.id
    });
  }
  const objectParameters = new Set(actionType.parameters
    .filter((parameter) => parameter.type === "object_ref" || parameter.type === "interface_ref")
    .map((parameter) => parameter.id));
  const linkedCriteriaParameter = actionSubmissionCriteriaConditions(actionType.submissionCriteria)
    .flatMap((condition) => [condition.left, condition.right])
    .find((value) =>
      value.source === "parameter"
      && Boolean(value.parameterId)
      && value.parameterId !== objectParameterId
      && objectParameters.has(value.parameterId!)
    );
  if (linkedCriteriaParameter?.parameterId) {
    issues.push({
      code: "linked_submission_criteria_not_supported",
      message: `Inline edits cannot use submission criteria that read linked object parameter '${linkedCriteriaParameter.parameterId}'.`,
      parameterId: linkedCriteriaParameter.parameterId
    });
  }
  return {
    eligible: issues.length === 0,
    actionTypeId: actionType.id,
    ...(objectTypeId ? { objectTypeId } : {}),
    ...(objectParameterId ? { objectParameterId } : {}),
    ...(effect ? { effectId: effect.id } : {}),
    editablePropertyIds: [...new Set(editablePropertyIds)],
    issues
  };
}

export interface ActionInlineEditBatchRow {
  rowId: string;
  objectId: string;
  /** Partial user input on request; authoritative default-expanded parameters once prepared. */
  parameters: Record<string, unknown>;
  /** Resolved object-property writes, populated only by the governed server preparation path. */
  fields?: Record<string, unknown>;
}

export interface ActionInlineEditBatch {
  mode: "inline_edit";
  objectTypeId?: OntologyObjectTypeId;
  objectParameterId?: string;
  effectId?: string;
  rows: ActionInlineEditBatchRow[];
}

export type ActionMonitoringSeverity = "info" | "warning" | "critical";

export type ActionMonitoringRuleDefinition =
  | {
      id: string;
      kind: "duration_p95";
      windowMinutes: number;
      thresholdMs: number;
      severity: ActionMonitoringSeverity;
      enabled: boolean;
    }
  | {
      id: string;
      kind: "failures";
      windowMinutes: number;
      thresholdCount: number;
      severity: ActionMonitoringSeverity;
      enabled: boolean;
    };

export interface ActionMonitoringDefinition {
  rules: ActionMonitoringRuleDefinition[];
}

export interface ActionExecutorDefinition {
  name: string;
  supported: boolean;
  revertSupported?: boolean;
  notes: string[];
  governedTaskId?: string;
  isolation?: "external_worker";
  dataConnection?: ActionDataConnectionExecutorBinding;
}

export type PublishedActionOverlayBinding = Pick<ActionTypeDefinition, "id" | "projectId" | "resourceId" | "resourceType">;

export interface ActionTypeRegistryResponse {
  ok: boolean;
  kind: "action_type_registry";
  generatedAt: string;
  version: string;
  summary: {
    actionTypes: number;
    executorV0Supported: number;
    blocked: number;
    approvalRequired: number;
    roleProtected: number;
    markingProtected: number;
  };
  actionTypes: ActionTypeDefinition[];
  /** Scoped identities of effective definitions served from published configuration. An empty list is authoritative. */
  publishedOverlayBindings?: PublishedActionOverlayBinding[];
  configuration: ActionTypeConfigurationStatus;
  governance: {
    configurable: boolean;
    versionedDefinitions: boolean;
    approvalRequiredForChanges: boolean;
    roleBasedAuthorization: boolean;
    markingBasedAuthorization: boolean;
    notes: string[];
  };
  gaps: string[];
  nextActions: string[];
}

export interface ActionTypeRegistryConfigurationRouteResponse {
  ok: boolean;
  generatedAt: string;
  version: string;
  configuration: ActionTypeRegistryResponse["configuration"];
  governance: ActionTypeRegistryResponse["governance"];
  gaps: string[];
  nextActions: string[];
}

export interface ActionTypeRegistryValidationRouteResponse {
  ok: boolean;
  generatedAt: string;
  version: string;
  validation: ActionTypeRegistryResponse["configuration"]["validation"];
  configured: boolean;
  mode: ActionTypeRegistryResponse["configuration"]["mode"];
  files: ActionTypeRegistryResponse["configuration"]["files"];
}

export interface ActionTypeRouteResponse {
  ok: true;
  generatedAt: string;
  actionType: ActionTypeDefinition;
}

export type ActionTypePreflightStatus = "blocked" | "ready_for_input" | "ready_for_review";
export type ActionTypePreflightGateStatus = "ready" | "warning" | "blocked";
export type ActionTypePreflightGateCategory =
  | "definition"
  | "target"
  | "evidence"
  | "model"
  | "authorization"
  | "execution";

export interface ActionTypePreflightGate {
  id: string;
  category: ActionTypePreflightGateCategory;
  status: ActionTypePreflightGateStatus;
  message: string;
  evidenceRefs: string[];
  missing: string[];
}

export interface ActionTypePreflightTargetSnapshot {
  objectTypeId: string;
  objectId: string;
  displayName?: string;
  updatedAt?: string;
  source?: {
    sourceSystem?: string;
    dataSourceId?: string;
    recordId?: string;
    providerId?: string;
    sourceInstanceId?: string;
    latestSyncSnapshotId?: string;
    providerVersion?: string;
  };
  properties: Record<string, unknown>;
  evidencePropertyIds: string[];
  missingEvidencePropertyIds: string[];
  snapshotDigest: string;
}

export interface ActionTypePreflightModelBinding {
  required: boolean;
  configured: boolean;
  bound: boolean;
  registryStatus:
    | "unconfigured"
    | "registry_unavailable"
    | "model_not_found"
    | "version_not_found"
    | "version_not_published"
    | "contract_mismatch"
    | "verified";
  modelId?: string;
  modelVersion?: string;
  contractDigest?: string;
  registryContractDigest?: string;
  resultObjectTypeId?: string;
  trainingReadiness?: ActionTypePreflightModelTrainingReadiness;
}

export interface ActionTypePreflightModelTrainingReadiness {
  runtimeStatus: ModelStudioRuntimeStatus | "unavailable";
  executionMode: ModelStudioRuntimeExecutionMode | "unavailable";
  trainingExecutionSupported: boolean;
  projectModels: number;
  publishedModels: number;
  trainingJobs: number;
  labelObjectTypeId: string;
  labelPropertyId: string;
  labelContractVersion: string;
  cohortRecords: number;
  labelRecords: number;
  validLabelRecords: number;
  invalidLabelRecords: number;
  conflictingLabelRecords: number;
  labeledRecords: number;
  unlabeledRecords: number;
  distinctLabelValues: number;
  labelValues: Record<string, number>;
  inputDatasetBound: boolean;
  evaluationDatasetBound: boolean;
  eligible: boolean;
  blockers: string[];
}

export interface ActionTypePreflightAuthorization {
  principalId?: string;
  allowedRoles: string[];
  principalRoles: string[];
  roleMatched: boolean;
  allowedGroups: string[];
  principalGroups: string[];
  groupMatched: boolean;
  requiredActorMarkings: string[];
  verifiedActorMarkings: string[];
  missingActorMarkings: string[];
}

export interface ActionTypePreflightRequestContract {
  readOnly: true;
  executable: false;
  approvalRequired: boolean;
  proposalOnly: boolean;
  objectParameterId?: string;
  requiredParameterIds: string[];
  prefilledParameters: Record<string, unknown>;
  missingParameterIds: string[];
  basisDigest: string;
  idempotencyKey: string;
  proposalKeyDerivation: "sha256(preflight_basis_digest + canonical_submitted_parameters)";
}

export interface ActionTypePreflightResponse {
  ok: true;
  kind: "action_type_preflight";
  generatedAt: string;
  status: ActionTypePreflightStatus;
  policy: {
    id: string;
    version: string;
    registered: boolean;
  };
  actionType: Pick<ActionTypeDefinition, "id" | "version" | "title" | "executionMode" | "approvalRequired" | "riskLevel">;
  target: ActionTypePreflightTargetSnapshot;
  model: ActionTypePreflightModelBinding;
  authorization: ActionTypePreflightAuthorization;
  requestContract: ActionTypePreflightRequestContract;
  gates: ActionTypePreflightGate[];
  blockers: string[];
  warnings: string[];
  nextActions: string[];
}

export interface ActionTrainingLabelApprovalCreateRequest {
  labelValue: string;
}

export interface ActionValidationListRouteResponse {
  validations: ActionTypeValidationAuditRecord[];
}

export interface ActionValidationDetailRouteResponse {
  validation: ActionTypeValidationAuditRecord;
}

export interface ActionTypeConfigurationFileStatus {
  path: string;
  loaded: boolean;
  bytes?: number;
  error?: string;
}

export interface ActionTypeConfigurationStatus {
  configured: boolean;
  root: string;
  mode: "configuration_required" | "configured_overlay";
  files: ActionTypeConfigurationFileStatus[];
  validation: {
    ok: boolean;
    errors: string[];
    warnings: string[];
  };
  review?: {
    owner?: string;
    approvedBy?: string;
    approvedAt?: string;
    changeTicket?: string;
    notes?: string[];
  };
}

export type ActionExecutionTargetKind = "free_text" | "saved_object_set";

export interface ActionFreeTextTarget {
  kind: "free_text";
  target: string;
}

export interface ActionSavedObjectPreview {
  objectTypeId: OntologyObjectTypeId;
  objectId: string;
  displayName?: string;
  /** Bounded execution-target fields only; not a full source object payload. */
  properties?: Record<string, unknown>;
  source?: {
    sourceSystem?: string;
    dataSourceId?: string;
    recordId?: string;
  };
}

export interface ActionSavedObjectSetTarget {
  kind: "saved_object_set";
  savedObjectSetId: string;
  objectTypeId?: OntologyObjectTypeId;
  name?: string;
  total: number;
  objectIdPreview: string[];
  objectPreview?: ActionSavedObjectPreview[];
  membershipVersion?: string;
  savedAt?: string;
  securityPolicyId?: string;
}

export type ActionExecutionTarget =
  | ActionFreeTextTarget
  | ActionSavedObjectSetTarget;

export type ActionTargetValidationSeverity = "error" | "warning";
export type ActionTargetValidationField = "actionType" | "target" | "savedObjectSet" | "objectType" | "securityPolicy";

export interface ActionTargetValidationIssue {
  severity: ActionTargetValidationSeverity;
  field: ActionTargetValidationField;
  id?: string;
  message: string;
}

export interface ActionTargetValidationResult {
  ok: boolean;
  generatedAt: string;
  target: string;
  executionTarget: ActionExecutionTarget;
  summary: {
    targetKind: ActionExecutionTargetKind;
    savedObjectSetBound: boolean;
    errors: number;
    warnings: number;
  };
  issues: ActionTargetValidationIssue[];
}

export interface ActionTypeValidationRequest {
  operation?: WriteOperation;
  actionTypeId?: ActionTypeId;
  target?: string;
  savedObjectSetId?: string;
  executionTarget?: ActionExecutionTarget;
  targetValidation?: ActionTargetValidationResult;
  parameters?: Record<string, unknown>;
  evidenceRefs?: string[];
  evidencePackageRefs?: string[];
  actor?: ActionActorContext;
  objectMarkings?: string[];
  phase?: ActionValidationPhase;
}

export interface ActionEvidencePackageValidationSummary {
  ref: string;
  kind: "agent_evidence_package" | "capa_evidence_package" | "tool_result" | "unknown";
  found: boolean;
  title?: string;
  riskLevel?: AgentRiskLevel;
  evidenceCount?: number;
  confirmedFactCount?: number;
  gapCount?: number;
  affectedObjectCount?: number;
  satisfiedEvidence: string[];
  unresolvedEvidence: string[];
  source?: string;
  error?: string;
}

export interface ActionTypeValidationCheck {
  id: string;
  status: "ready" | "warning" | "blocked";
  severity: AgentRiskLevel;
  message: string;
  missingParameters: string[];
  missingEvidence: string[];
  missingRoles?: string[];
  missingMarkings?: string[];
}

export interface ActionTypeValidationResponse {
  ok: boolean;
  kind: "action_type_validation";
  validationId?: string;
  generatedAt: string;
  actionType: ActionTypeDefinition;
  phase: ActionValidationPhase;
  target?: string;
  executionTarget?: ActionExecutionTarget;
  targetValidation?: ActionTargetValidationResult;
  evidencePackages: ActionEvidencePackageValidationSummary[];
  checks: ActionTypeValidationCheck[];
  missingParameters: string[];
  missingEvidence: string[];
  blockedReasons: string[];
  warnings: string[];
  nextActions: string[];
  audit?: AgentAuditResult;
}

export interface ActionTypeValidationAuditRecord {
  validationId: string;
  createdAt: string;
  mode: "action_type_validation_audit";
  actionTypeId: ActionTypeId;
  actionTypeVersion: string;
  phase: ActionValidationPhase;
  target?: string;
  executionTarget?: ActionExecutionTarget;
  targetValidation?: ActionTargetValidationResult;
  ok: boolean;
  actor?: ActionActorContext;
  objectMarkings: string[];
  evidenceRefs: string[];
  evidencePackageRefs: string[];
  evidencePackages: ActionEvidencePackageValidationSummary[];
  missingParameters: string[];
  missingEvidence: string[];
  blockedReasons: string[];
  warnings: string[];
  checks: ActionTypeValidationCheck[];
}

export interface WriteProposalRequest {
  /** Reject a new submission when its published Action contract has changed. */
  expectedActionTypeVersion?: string;
  logicEvidence?: import("./domains/actions/action_logic_evidence.js").ActionLogicEvidenceReference;
  idempotencyKey?: string;
  /** @internal Assigned by the authenticated API boundary, never accepted in public JSON. */
  idempotencyRequestDigest?: string;
  question: string;
  actionTypeId?: ActionTypeId;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  organizationId?: string;
  spaceId?: string;
  requestedBy?: string;
  operation?: WriteOperation;
  target?: string;
  savedObjectSetId?: string;
  executionTarget?: ActionExecutionTarget;
  targetValidation?: ActionTargetValidationResult;
  interfaceResolutions?: ActionInterfaceExecutionResolution[];
  rationale?: string;
  simulationEvidence?: ActionSimulationEvidenceReference;
  /** User-selected branch name. The server replaces this with authoritative branchContext. */
  branchName?: string;
  branchContext?: ActionBranchExecutionContext;
  inlineEditBatch?: ActionInlineEditBatch;
  functionBatch?: ActionFunctionBatchCall;
  persist?: boolean;
  parameters?: {
    documentNumber?: string;
    documentId?: string;
    propertyName?: "Title" | "Comments" | "Description";
    value?: string;
    name?: string;
    title?: string;
    comments?: string;
    description?: string;
    contextId?: string;
    folderId?: string;
    partNumber?: string;
    partId?: string;
    parentNumber?: string;
    childNumber?: string;
    quantity?: number;
    unit?: string;
    traceCode?: string;
    bomAction?: "add_use" | "remove_use" | "update_quantity";
    filePath?: string;
    mimeType?: string;
    [key: string]: unknown;
  };
}

export type WriteProposalRequestLookupResponse = {
  kind: "write_proposal_request_lookup";
} & ({found: true; proposal: WriteProposalRecord} | {found: false; proposal: null});

export interface WriteProposalAction {
  id: string;
  /** Immutable rule kind used by executors to separate object edits from side effects. */
  ruleKind?: ActionEffectKind;
  /** Object-reference parameter that resolved this edit target, when applicable. */
  objectParameterId?: string;
  /** Ordered rule provenance when several object-update rules compile into one object edit. */
  sourceRuleIds?: string[];
  label: string;
  permission: "write";
  target: string;
  endpoint?: string;
  payloadPreview?: unknown;
  riskLevel: AgentRiskLevel;
}

export interface WriteShadowExecutionExpectedChange {
  actionId: string;
  label: string;
  target: string;
  payloadPreview?: unknown;
}

export interface WriteShadowExecutionRecord {
  shadowExecutionId: string;
  proposalId: string;
  mode: "shadow";
  status: "completed";
  recordedAt: string;
  recordedBy: string;
  inputDigest: string;
  actionTypeId?: ActionTypeId;
  actionTypeVersion?: string;
  candidateRunId?: string;
  baselineRunId?: string;
  eventIds: string[];
  expectedChanges: WriteShadowExecutionExpectedChange[];
  rationale?: string;
  approval: {
    approvedAt: string;
    approvedBy: string;
  };
  externalWriteSubmitted: false;
  externalWriteReason: string;
  actualOutcomeStatus: "not_observed";
}

export interface WriteShadowExecutionRequest {
  rationale?: string;
}

export interface WriteShadowExecutionResponse {
  proposal: WriteProposalRecord;
  shadowExecution: WriteShadowExecutionRecord;
  audit: AgentAuditResult;
}

export type WriteOutcomeObservationSourceKind =
  | "ontology_object_version"
  | "dataset_release"
  | "external_record";

export interface WriteOutcomeObservationSource {
  kind: WriteOutcomeObservationSourceKind;
  sourceId: string;
  sourceVersion: string;
  evidenceDigest: string;
  verification: "platform_verified" | "signer_attested";
}

export interface WriteOutcomeObservationMetric {
  metricId: string;
  semantics: string;
  value: number | string | boolean;
  unit?: string;
}

export interface WriteOutcomeObservationRecord {
  observationId: string;
  proposalId: string;
  shadowExecutionId: string;
  status: "observed";
  observedAt: string;
  recordedAt: string;
  recordedBy: string;
  measurementBasis: string;
  source: WriteOutcomeObservationSource;
  metrics: WriteOutcomeObservationMetric[];
  supersedesObservationId?: string;
  inputDigest: string;
  simulationDerived: false;
  actualOutcomeStatus: "observed";
}

export interface WriteOutcomeObservationRequest {
  observedAt: string;
  measurementBasis: string;
  source: Omit<WriteOutcomeObservationSource, "verification"> & {
    verification: "signer_attested" | "request_platform_verification";
  };
  metrics: WriteOutcomeObservationMetric[];
  supersedesObservationId?: string;
}

export interface WriteOutcomeObservationResponse {
  proposal: WriteProposalRecord;
  observation: WriteOutcomeObservationRecord;
  audit: AgentAuditResult;
}

export interface WriteOutcomeEvidenceSourceCandidate {
  kind: Exclude<WriteOutcomeObservationSourceKind, "external_record">;
  sourceId: string;
  sourceVersion: string;
  evidenceDigest: string;
  label: string;
  description: string;
  observedIdentity: {
    projectId?: string;
    resourceId?: string;
    objectTypeId?: string;
    objectId?: string;
    fileId?: string;
    indexedAt?: string;
    sizeBytes?: number;
  };
}

export interface WriteOutcomeEvidenceSourceCatalogResponse {
  ok: true;
  kind: "write_outcome_evidence_source_catalog";
  generatedAt: string;
  proposalId: string;
  projectId?: string;
  sourceKind: Exclude<WriteOutcomeObservationSourceKind, "external_record">;
  query?: string;
  total: number;
  candidates: WriteOutcomeEvidenceSourceCandidate[];
  diagnostics: string[];
}

export type WriteDecisionReviewAssessment =
  | "confirmed"
  | "partially_confirmed"
  | "not_confirmed"
  | "inconclusive";

export interface WriteDecisionReviewRecord {
  reviewId: string;
  proposalId: string;
  shadowExecutionId: string;
  observationIds: string[];
  assessment: WriteDecisionReviewAssessment;
  findings: string[];
  rationale: string;
  reviewedAt: string;
  reviewedBy: string;
  inputDigest: string;
  independentReview: true;
  actualOutcomeStatus: "reviewed";
}

export interface WriteDecisionReviewRequest {
  observationIds: string[];
  assessment: WriteDecisionReviewAssessment;
  findings: string[];
  rationale: string;
}

export interface WriteDecisionReviewResponse {
  proposal: WriteProposalRecord;
  review: WriteDecisionReviewRecord;
  audit: AgentAuditResult;
}

export interface WriteProposalRecord {
  logicEvidence?: import("./domains/actions/action_logic_evidence.js").ActionLogicEvidenceReceipt;
  idempotency?: { keyDigest: string; requestDigest: string };
  proposalId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  organizationId?: string;
  spaceId?: string;
  requestedBy?: string;
  createdAt: string;
  status: WriteProposalStatus;
  mode: "write_proposed";
  riskLevel: AgentRiskLevel;
  title: string;
  question: string;
  operation: WriteOperation;
  actionTypeId?: ActionTypeId;
  actionTypeVersion?: string;
  branchContext?: ActionBranchExecutionContext;
  executorBinding?: ActionExecutorDefinition;
  realWriteEnvironmentFlag?: string;
  target: string;
  executionTarget?: ActionExecutionTarget;
  targetValidation?: ActionTargetValidationResult;
  interfaceResolutions?: ActionInterfaceExecutionResolution[];
  rationale: string;
  simulationEvidence?: ActionSimulationEvidenceReference;
  inlineEditBatch?: ActionInlineEditBatch;
  functionBatch?: ActionFunctionBatchCall;
  shadowExecution?: WriteShadowExecutionRecord;
  outcomeObservations?: WriteOutcomeObservationRecord[];
  decisionReviews?: WriteDecisionReviewRecord[];
  parameters?: {
    documentNumber?: string;
    documentId?: string;
    propertyName?: "Title" | "Comments" | "Description";
    value?: string;
    name?: string;
    title?: string;
    comments?: string;
    description?: string;
    contextId?: string;
    folderId?: string;
    partNumber?: string;
    partId?: string;
    parentNumber?: string;
    childNumber?: string;
    quantity?: number;
    unit?: string;
    traceCode?: string;
    bomAction?: "add_use" | "remove_use" | "update_quantity";
    [key: string]: unknown;
  };
  evidencePreview: Array<{
    kind: SearchResultKind;
    title: string;
    context: string;
  }>;
  actions: WriteProposalAction[];
  approvalRequired: true;
  approvalRoles?: string[];
  approvalGroups?: string[];
  separationOfDuties?: true;
  blockedReason: string;
  approvedAt?: string;
  approvedBy?: string;
  /** Machine decision evidence; approvedBy names the policy, never a fabricated human reviewer. */
  approvalPolicy?: {
    kind: "validated_intake";
    policyId: string;
    actionDigest: string;
    submitterPrincipalId: string;
  };
  approvalComment?: string;
  rejectedAt?: string;
  rejectedBy?: string;
  rejectionReason?: string;
  withdrawnAt?: string;
  withdrawnBy?: string;
  withdrawalReason?: string;
  dryRunAt?: string;
}

export interface WriteProposalObjectFocus {
  objectTypeId: OntologyObjectTypeId;
  objectId: string;
  objectReferenceParameterIdsByActionType: Record<ActionTypeId, string[]>;
}

export function writeProposalTargetsObjectFocus(
  proposal: WriteProposalRecord,
  focus: WriteProposalObjectFocus
): boolean {
  const executionTarget = proposal.executionTarget;
  if (executionTarget?.kind === "saved_object_set") {
    if (executionTarget.objectPreview?.some((object) => (
      object.objectTypeId === focus.objectTypeId
      && object.objectId === focus.objectId
    ))) {
      return true;
    }
    if (
      executionTarget.objectTypeId === focus.objectTypeId
      && executionTarget.objectIdPreview.includes(focus.objectId)
    ) {
      return true;
    }
  }
  const actionTypeId = proposal.actionTypeId;
  const parameterIds = actionTypeId
    ? focus.objectReferenceParameterIdsByActionType[actionTypeId] ?? []
    : [];
  if (!proposal.parameters || !parameterIds.length) return false;
  return parameterIds.some((parameterId) => {
    const value = proposal.parameters?.[parameterId];
    if (typeof value === "string") return value.trim() === focus.objectId;
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const reference = value as Record<string, unknown>;
    return reference.objectTypeId === focus.objectTypeId
      && reference.objectId === focus.objectId;
  });
}

export interface WriteProposalResponse {
  proposal: WriteProposalRecord;
  audit: AgentAuditResult;
}

export interface WriteProposalListResponse {
  proposals: WriteProposalRecord[];
}

/** Exact persisted-parameter filters; authorization still comes from project scope. */
export interface WriteProposalListQuery {
  actionTypeIds?: string[];
  parameterEquals?: Record<string, string>;
  before?: { createdAt: string; proposalId: string };
}

export interface WriteProposalDetailResponse {
  proposal: WriteProposalRecord;
}

export interface WriteProposalApprovalRequest {
  /** @deprecated Approval authority is derived from the verified principal; retained for older internal clients. */
  approvalSecret?: string;
  attestation?: "decide_as_current_principal";
  comment?: string;
}

export interface WriteProposalRejectRequest {
  attestation?: "decide_as_current_principal";
  reason: string;
}

export interface WriteProposalWithdrawRequest {
  attestation?: "withdraw_as_current_principal";
  reason: string;
}

export type WriteProposalApprovalReadinessCheckId =
  | "proposal_state"
  | "verified_identity"
  | "separation_of_duties"
  | "approval_role"
  | "approval_group";

export interface WriteProposalApprovalReadinessCheck {
  id: WriteProposalApprovalReadinessCheckId;
  status: "ready" | "blocked";
  message: string;
  required?: string[];
  matched?: string[];
}

export interface WriteProposalApprovalReadinessResponse {
  ok: true;
  kind: "write_proposal_approval_readiness";
  generatedAt: string;
  proposalId: string;
  projectId?: string;
  status: WriteProposalStatus;
  principal: {
    id?: string;
    verified: boolean;
  };
  authority: {
    approvalRoles: string[];
    approvalGroups: string[];
    separationOfDuties: boolean;
  };
  checks: WriteProposalApprovalReadinessCheck[];
  canDecide: boolean;
}

export interface WriteProposalParticipantPlan {
  minimumDistinctPrincipals: 3;
  minimumIndependentDecisionPrincipals: 2;
  remainingIndependentDecisionPrincipals: 0 | 1 | 2;
  requiredRoles: string[];
  requiredGroups: string[];
  knownParticipants: {
    requester?: string;
    approver?: string;
    shadowRecorder?: string;
    outcomeSigners: string[];
    decisionReviewers: string[];
  };
  constraints: {
    independentApproval: {
      mustDifferFrom: ["requester"];
    };
    decisionReview: {
      mustDifferFrom: ["requester", "approver", "shadow_recorder", "outcome_signer"];
    };
  };
}

export type WriteProposalApprovalTaskState = "ready" | "blocked" | "requester_conflict";

export interface WriteProposalApprovalTask {
  proposalId: string;
  title: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  actionTypeId?: string;
  requestedBy?: string;
  createdAt: string;
  state: WriteProposalApprovalTaskState;
  canDecide: boolean;
  blockedChecks: WriteProposalApprovalReadinessCheckId[];
  requiredRoles: string[];
  requiredGroups: string[];
  participantPlan: WriteProposalParticipantPlan;
}

export interface WriteProposalApprovalQueueResponse {
  ok: true;
  kind: "write_proposal_approval_queue";
  generatedAt: string;
  projectId?: string;
  principal: {
    id?: string;
    verified: boolean;
  };
  summary: {
    pending: number;
    ready: number;
    blocked: number;
    requesterConflicts: number;
  };
  tasks: WriteProposalApprovalTask[];
}

export type WriteProposalLifecycleStageStatus = "completed" | "ready" | "blocked" | "locked" | "terminal";

export interface WriteProposalLifecycleReadinessCheck {
  id: string;
  status: "ready" | "blocked";
  message: string;
}

export interface WriteProposalLifecycleReadinessStage {
  status: WriteProposalLifecycleStageStatus;
  canAct: boolean;
  checks: WriteProposalLifecycleReadinessCheck[];
}

export interface WriteProposalLifecycleReadinessResponse {
  ok: true;
  kind: "write_proposal_lifecycle_readiness";
  generatedAt: string;
  proposalId: string;
  projectId?: string;
  proposalStatus: WriteProposalStatus;
  principal: {
    id?: string;
    verified: boolean;
  };
  participantPlan: WriteProposalParticipantPlan;
  stages: {
    independentApproval: WriteProposalLifecycleReadinessStage;
    shadowExecution: WriteProposalLifecycleReadinessStage;
    actualOutcome: WriteProposalLifecycleReadinessStage;
    decisionReview: WriteProposalLifecycleReadinessStage;
  };
  nextAction:
    | "independent_approval"
    | "shadow_execution"
    | "actual_outcome"
    | "decision_review"
    | "none";
}

export type WriteProposalWithdrawalReadinessCheckId =
  | "proposal_state"
  | "verified_identity"
  | "requester_identity";

export interface WriteProposalWithdrawalReadinessCheck {
  id: WriteProposalWithdrawalReadinessCheckId;
  status: "ready" | "blocked";
  message: string;
}

export interface WriteProposalWithdrawalReadinessResponse {
  ok: true;
  kind: "write_proposal_withdrawal_readiness";
  generatedAt: string;
  proposalId: string;
  projectId?: string;
  status: WriteProposalStatus;
  principal: {
    id?: string;
    verified: boolean;
  };
  requestedBy?: string;
  checks: WriteProposalWithdrawalReadinessCheck[];
  canWithdraw: boolean;
}

export interface WriteProposalTransitionResponse {
  proposal: WriteProposalRecord;
  audit: AgentAuditResult;
}

export interface DryRunValidation {
  ok: boolean;
  checkedAt: string;
  summary: string;
  liveBomRows?: number;
  documentId?: string;
  documentNumber?: string;
  error?: string;
}

export interface DryRunStep {
  id: string;
  label: string;
  method: string;
  endpoint: string;
  target: string;
  blocked: boolean;
  payloadPreview?: unknown;
  notes: string[];
}

export interface WriteDryRunResponse {
  proposalId: string;
  createdAt: string;
  mode: "dry_run";
  executionTarget?: ActionExecutionTarget;
  targetValidation?: ActionTargetValidationResult;
  ok: boolean;
  blockedReason?: string;
  validation: DryRunValidation;
  steps: DryRunStep[];
  audit: AgentAuditResult;
}

export interface WriteExecutionRequest {
  /** Legacy explicit confirmation. Prefer verified-principal attestation. */
  approvalSecret?: string;
  attestation?: "execute_as_current_principal";
  confirmRealWrite?: boolean;
}

export type WriteExecutionOutboxStatus =
  | "blocked"
  | "waiting_enablement"
  | "waiting_executor"
  | "ready_for_retry"
  | "executed"
  | "failed"
  | "reverted";

export type ActionSideEffectExecutionPhase = "pre_object_write" | "post_object_write";
export type ActionSideEffectExecutionStatus = "succeeded" | "failed";

export interface ActionSideEffectDispatchResult {
  ok: boolean;
  completedAt: string;
  dispatcherName: string;
  retryable: boolean;
  externalReviewRequired?: true;
  blockers: string[];
  warnings: string[];
  outputPreview?: unknown;
}

export interface ActionSideEffectExecutionRecord extends ActionSideEffectDispatchResult {
  effectId: string;
  effectKind: "webhook" | "notify" | "schedule";
  phase: ActionSideEffectExecutionPhase;
  /** Monotonic attempt number for this effect and phase within the immutable outbox. */
  attempt?: number;
  startedAt: string;
  status: ActionSideEffectExecutionStatus;
  failureVisibleToUser: boolean;
}

export interface ActionNotificationInboxRecord {
  notificationId: string;
  outboxId: string;
  proposalId: string;
  actionTypeId?: string;
  recipientUserIds: string[];
  recipientGroupIds: string[];
  subject: string;
  body: string;
  link?: string;
  linkLabel?: string;
  deliveredAt: string;
}

export interface ActionNotificationInboxResponse {
  ok: true;
  kind: "action_notification_inbox";
  generatedAt: string;
  notifications: ActionNotificationInboxRecord[];
  page: {
    limit: number;
    nextCursor: string | null;
  };
}

export interface WriteExecutionSideEffectPlan {
  actionTypeVersion?: string;
  writeback?: ActionEffectDefinition;
  preEffects?: ActionEffectDefinition[];
  postEffects: ActionEffectDefinition[];
}

export interface ActionScheduleRunRecord {
  effectId: string;
  scheduleRid: string;
  scheduleRunRid: string;
  startedAt: string;
}

export interface WriteExecutorRevertVersionCheck {
  supported: boolean;
  latestEditVerified: boolean;
  expectedVersion?: string;
  currentVersion?: string;
  evidence: string[];
}

export interface WriteExecutorRevertResult {
  ok: boolean;
  reverted: boolean;
  /** False certifies that no object mutation was submitted. */
  mutationSubmitted?: boolean;
  revertedAt: string;
  executorName: string;
  operation: WriteOperation;
  blockers: string[];
  warnings: string[];
  versionCheck: WriteExecutorRevertVersionCheck;
  sideEffectsReverted: false;
  responsePreview?: unknown;
}

export interface WriteExecutionRevertPolicy {
  enabledAtSubmission: boolean;
  actionTypeVersion?: string;
  executorSupportedAtExecution: boolean;
  sideEffectsReverted: false;
}

export interface WriteExecutionOutboxInterruptedDispatch {
  startedAt: string;
  fence: number;
}

export interface WriteExecutionRevertDispatch {
  dispatchId: string;
  startedAt: string;
}

export interface WriteExecutionOutboxRecord {
  outboxId: string;
  proposalId: string;
  requestedBy?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  organizationId?: string;
  spaceId?: string;
  operation: WriteOperation;
  actionTypeId?: ActionTypeId;
  actionTypeVersion?: string;
  branchContext?: ActionBranchExecutionContext;
  branchSideEffects?: ActionBranchSideEffectEvidence;
  executorBinding?: ActionExecutorDefinition;
  realWriteEnvironmentFlag?: string;
  status: WriteExecutionOutboxStatus;
  attempt: number;
  maxAttempts: number;
  createdAt: string;
  updatedAt: string;
  nextRetryAt?: string;
  blockedReason?: string;
  readinessBlockers: string[];
  readinessWarnings: string[];
  realWriteEnabled: boolean;
  executorAttached: boolean;
  executorDryRun?: WriteExecutorDryRunResult;
  executorExecution?: WriteExecutorExecutionResult;
  interruptedDispatch?: WriteExecutionOutboxInterruptedDispatch;
  sideEffectPlan?: WriteExecutionSideEffectPlan;
  sideEffectExecutions?: ActionSideEffectExecutionRecord[];
  scheduleRuns?: ActionScheduleRunRecord[];
  revertPolicy?: WriteExecutionRevertPolicy;
  revertDispatch?: WriteExecutionRevertDispatch;
  executorRevert?: WriteExecutorRevertResult;
}

export function writeExecutionOutboxRequiresExternalReview(outbox: WriteExecutionOutboxRecord): boolean {
  const execution = outbox.executorExecution;
  if (outbox.interruptedDispatch || execution?.externalReviewRequired
    || (execution?.mutationSubmitted && execution.mutationAudit?.rollback.status === "manual_review_required")) return true;
  const lastEffect = outbox.sideEffectExecutions?.at(-1);
  if (!execution || execution.mutationSubmitted || outbox.status !== "failed" || lastEffect?.phase !== "pre_object_write" || lastEffect.effectKind !== "webhook"
    || lastEffect.ok || lastEffect.completedAt !== execution.executedAt) return false;
  const result = lastEffect.outputPreview as { webhookDispatch?: { dryRun?: unknown; deliveryOutcome?: unknown; statusCode?: unknown } } | undefined;
  const dispatch = result?.webhookDispatch;
  return dispatch?.dryRun === false && failedDataConnectionWebhookRequiresReview(dispatch.deliveryOutcome, dispatch.statusCode);
}

export interface WriteExecutionResult {
  outbox?: WriteExecutionOutboxRecord;
  executorDryRun?: WriteExecutorDryRunResult;
  executorExecution?: WriteExecutorExecutionResult;
}
export type { WriteExecutionOutboxAlertListResponse, WriteExecutionOutboxAlertRecord } from "./write-execution-outbox-alerts.js";

export interface WriteExecutionResponse {
  proposalId: string;
  createdAt: string;
  mode: "execute";
  executionTarget?: ActionExecutionTarget;
  targetValidation?: ActionTargetValidationResult;
  ok: boolean;
  realWriteEnabled: boolean;
  executed: boolean;
  blockedReason?: string;
  validation: DryRunValidation;
  steps: DryRunStep[];
  audit: AgentAuditResult;
  result?: WriteExecutionResult;
}
