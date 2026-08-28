import type { ActionTypeId } from "./actions.js";
import type { OntologyObjectTypeId } from "./ontology.js";
import type {
  AgentAuditResult,
  AgentRiskLevel,
  ToolboxId,
  ToolResultRef
} from "./index.js";

export type AiReadinessStatus = "ready" | "partial" | "blocked";

export interface AiDesignLayer {
  id: string;
  title: string;
  status: AiReadinessStatus;
  summary: string;
  metrics: Record<string, string | number | boolean>;
  evidence: string[];
}

export interface AiScenarioOntologyBinding {
  primaryObjectType?: OntologyObjectTypeId;
  objectTypeIds: OntologyObjectTypeId[];
  linkTypeIds?: string[];
  actionTypeIds?: ActionTypeId[];
}

export interface AiScenario {
  id: string;
  title: string;
  status: AiReadinessStatus;
  riskLevel: AgentRiskLevel;
  writeCapable: boolean;
  ontology: AiScenarioOntologyBinding;
  requiredToolboxes: ToolboxId[];
  requiredTools: string[];
  workflow: string[];
  currentGaps: string[];
  nextAction: string;
}

export interface AiDesignResponse {
  ok: boolean;
  generatedAt: string;
  designVersion: string;
  summary: {
    objects: number;
    objectLinks: number;
    sourceConnectors: number;
    domainExtensions: number;
    documents: number;
    documentsWithPrimaryContent: number;
    parts: number;
    bomUses: number;
    containers: number;
    toolboxes: number;
    tools: number;
    auditSessions: number;
    proposals: number;
    executions: number;
    toolResults: number;
    scenarioRuns: number;
    capaPackages: number;
    memoryEntries: number;
    memoryProposals: number;
    memorySkills: number;
    actionTypes: number;
    executorV0ActionTypes: number;
    blockedActionTypes: number;
    actionValidations: number;
    ontologyBoundScenarios: number;
    approvalGateConfigured: boolean;
    realWritesEnabled: boolean;
  };
  layers: AiDesignLayer[];
  scenarios: AiScenario[];
  nextBuildPriorities: string[];
  guardrails: string[];
}

export type AiScenariosResponse = Pick<AiDesignResponse, "ok" | "generatedAt" | "designVersion" | "scenarios">;

export interface AiScenarioResponse {
  ok: boolean;
  generatedAt: string;
  designVersion: string;
  scenario?: AiScenario;
}

export type AiScenarioRunStatus = "completed" | "partial" | "blocked";
export type AiScenarioRunStepStatus = "completed" | "failed" | "skipped";

export type AiScenarioRunExecutionTargetKind = "free_text" | "saved_object_set";

export interface AiScenarioRunFreeTextTarget {
  kind: "free_text";
  target: string;
}

export interface AiScenarioRunSavedObjectPreview {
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

export interface AiScenarioRunSavedObjectSetTarget {
  kind: "saved_object_set";
  savedObjectSetId: string;
  objectTypeId?: OntologyObjectTypeId;
  name?: string;
  total: number;
  objectIdPreview: string[];
  objectPreview?: AiScenarioRunSavedObjectPreview[];
  membershipVersion?: string;
  savedAt?: string;
  securityPolicyId?: string;
}

export type AiScenarioRunExecutionTarget =
  | AiScenarioRunFreeTextTarget
  | AiScenarioRunSavedObjectSetTarget;

export type AiScenarioRunTargetValidationSeverity = "error" | "warning";
export type AiScenarioRunTargetValidationField = "scenario" | "target" | "savedObjectSet" | "objectType" | "securityPolicy";

export interface AiScenarioRunTargetValidationIssue {
  severity: AiScenarioRunTargetValidationSeverity;
  field: AiScenarioRunTargetValidationField;
  id?: string;
  message: string;
}

export interface AiScenarioRunTargetValidationResult {
  ok: boolean;
  generatedAt: string;
  target: string;
  executionTarget: AiScenarioRunExecutionTarget;
  summary: {
    targetKind: AiScenarioRunExecutionTargetKind;
    savedObjectSetBound: boolean;
    errors: number;
    warnings: number;
  };
  issues: AiScenarioRunTargetValidationIssue[];
}

export interface AiScenarioRunRequest {
  scenarioId: string;
  target?: string;
  savedObjectSetId?: string;
  executionTarget?: AiScenarioRunExecutionTarget;
  payload?: Record<string, unknown>;
  persist?: boolean;
}

export interface AiScenarioRunStep {
  id: string;
  label: string;
  tool?: string;
  toolboxId?: ToolboxId;
  input?: unknown;
  status: AiScenarioRunStepStatus;
  ontology?: AiScenarioRunStepOntologyTrace;
  resultSummary?: string;
  resultRef?: ToolResultRef;
  resultPreview?: unknown;
  error?: string;
}

export interface AiScenarioRunStepOntologyTrace {
  objectTypeIds: OntologyObjectTypeId[];
  linkTypeIds?: string[];
  actionTypeIds?: ActionTypeId[];
}

export interface AiScenarioRunOntologyTrace extends AiScenarioOntologyBinding {
  toolNames: string[];
  completedToolNames: string[];
  resultRefs: string[];
}

export interface AiScenarioRunRecord {
  runId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  organizationId?: string;
  spaceId?: string;
  requestedBy?: string;
  createdAt: string;
  completedAt: string;
  mode: "scenario_run";
  scenarioId: string;
  scenarioTitle: string;
  target: string;
  executionTarget?: AiScenarioRunExecutionTarget;
  status: AiScenarioRunStatus;
  riskLevel: AgentRiskLevel;
  writeCapable: boolean;
  ontology: AiScenarioRunOntologyTrace;
  selectedToolboxes: ToolboxId[];
  steps: AiScenarioRunStep[];
  report: {
    summary: string;
    findings: string[];
    nextActions: string[];
    resultRefs: string[];
  };
}

export interface AiScenarioRunsResponse {
  runs: AiScenarioRunRecord[];
}

export interface AiScenarioRunRecordResponse {
  run: AiScenarioRunRecord;
}

export interface AiScenarioRunResponse {
  run: AiScenarioRunRecord;
  audit: AgentAuditResult;
  validation?: AiScenarioRunTargetValidationResult;
}
