import type { LocalizedText } from "./ontology.js";
import type { PlatformProjectResourceRecord } from "./projects.js";
import type { PlatformSecretActor } from "./secrets.js";
import type { PlatformObjectFilterExpression } from "./objects.js";
import type { CalculationExpression } from "./calculation.js";
import type { CalculationCollectionDefinition } from "./domains/calculation/calculation_collection.js";
import type { CalculationJoinDefinition } from "./domains/calculation/calculation_join.js";
import type { CalculationAggregationDefinition } from "./calculation_aggregation.js";
import type { CalculationTableDefinition } from "./calculation_table.js";
import type { CalculationTextProjectionDefinition } from "./calculation_text_projection.js";
import type { ObjectSetOperationDefinition } from "./domains/objects/object_set_operations.js";
import type { LogicObjectQueryConfiguration } from "./domains/logic/logic_object_query.js";
import type { LogicParameterDefinition, LogicValueType } from "./domains/logic/logic_value_types.js";
import type { LogicFunctionTelemetry } from "./domains/logic/logic_monitoring.js";

export type {
  LogicObjectQueryConfiguration,
  LogicObjectSearchAroundConfiguration
} from "./domains/logic/logic_object_query.js";
export type {
  LogicParameterDefinition,
  LogicStructFieldDefinition,
  LogicValueType
} from "./domains/logic/logic_value_types.js";
export * from "./domains/logic/logic_monitoring.js";

import type {
  PlatformDatasetKernelReadModel,
  PlatformExecutionHistoryDatasetKernelReadDiagnostic
} from "./platform_dataset_kernel.js";

export type LogicFunctionId = string;
export type LogicBlockId = string;
export type LogicRunId = string;
export type LogicEvalSuiteId = string;
export type LogicEvalRunId = string;

export type LogicFunctionStatus = "draft" | "preview" | "beta" | "stable" | "deprecated";
export type LogicFunctionRuntimeKind =
  | "aip_logic"
  | "ontology_sql"
  | "typescript_v1"
  | "typescript_v2"
  | "python";
export type LogicFunctionDeploymentKind = "in_process" | "serverless" | "deployed";
export type LogicFunctionSnapshotMode = "default" | "disabled" | "enabled";
export type LogicFunctionRuntimeCapability =
  | "ontologyObjects"
  | "ontologyInterfaces"
  | "ontologyEdits"
  | "workshop"
  | "pipelineBuilder"
  | "functionsOnModels"
  | "semanticSearch"
  | "webhooks"
  | "externalApiCalls"
  | "serverlessExecution"
  | "deployedExecution"
  | "apiGateway"
  | "marketplace"
  | "bringYourOwnModel";
export type LogicExecutionMode = "read_only" | "proposal" | "auto_execute";
export type LogicFunctionExecutionScope = "user_scoped" | "project_scoped";
export interface LogicExecutionPrincipalAudit {
  kind: "user" | "project";
  principalId: string;
  projectId?: string;
}
export type LogicReviewPolicy = "none" | "proposal_required" | "approval_required";
export type LogicBlockKind = "use_llm" | "synthesize_speech" | "apply_action" | "execute_function" | "condition" | "loop" | "array_to_list" | "create_array" | "create_variable" | "query_objects";
export type LogicRunStatus = "queued" | "running" | "completed" | "blocked" | "failed";
export type LogicBlockRunStatus = "completed" | "proposed" | "skipped" | "blocked" | "failed";
export type LogicRunProblemSeverity = "info" | "warning" | "error";
export type LogicTraceEventKind = "run" | "block" | "tool" | "model" | "output";
export type LogicDraftStatus = "draft" | "validated" | "publish_ready";

export interface LogicToolBinding {
  toolName: string;
  toolboxId: string;
  permission: "read" | "write";
  reason: LocalizedText;
}

export interface LogicActionBinding {
  actionTypeId: string;
  mode: "proposal_only" | "dry_run" | "execute";
  reviewPolicy: LogicReviewPolicy;
  /**
   * Explicitly controls whether proposal-mode runs only return a preview or
   * submit a draft to the governed Proposal Service. The default is
   * preview_only so existing Functions remain side-effect free.
   */
  proposalPersistence?: "preview_only" | "persist";
}

export interface LogicOntologyBinding {
  objectTypeIds: string[];
  linkTypeIds?: string[];
  readPolicy: "current_user" | "service";
}

export interface LogicSemanticSearchConfiguration {
  objectSetId?: string;
  objectSetDisplayLabel?: string;
  propertyId?: string;
  returnedObjectCount?: number;
  queryRef?: string;
  /**
   * Optional fail-closed citation contract for governed knowledge retrieval.
   * Property identifiers are supplied by each Function/ontology binding; the
   * execution engine does not contain domain-specific field names or values.
   */
  citations?: LogicSemanticSearchCitationConfiguration;
}

export interface LogicSemanticSearchCitationConfiguration {
  documentIdPropertyId: string;
  chunkIdPropertyId: string;
  titlePropertyId: string;
  versionPropertyId: string;
  sourceUriPropertyId: string;
  citationLabelPropertyId: string;
  effectiveDatePropertyId?: string;
  checksumPropertyId?: string;
  statusPropertyId?: string;
  allowedStatusValues?: string[];
  sensitivityPropertyId?: string;
  allowedSensitivityValues?: string[];
  allowedSourceUriSchemes?: Array<"https" | "http">;
}

export type LogicIdentityResolutionNormalizer = "exact" | "trim_lowercase" | "email" | "digits";

export interface LogicIdentityResolutionSignalConfiguration {
  id: string;
  label?: string;
  sourceRef: string;
  targetPropertyId: string;
  normalizer: LogicIdentityResolutionNormalizer;
  weight: number;
  required?: boolean;
}

export interface LogicIdentityResolutionConfiguration {
  objectTypeId: string;
  signals: LogicIdentityResolutionSignalConfiguration[];
  matchedMinimumScore: number;
  candidateMinimumScore: number;
  uniqueMatchMargin: number;
  minimumMatchedSignals: number;
  maxCandidates: number;
  scanLimit: number;
}

export interface LogicGovernedMutationProposalConfiguration {
  /** Resolved identity result containing status and selectedObject.objectId. */
  identityRef: string;
  /** List of proposed changes produced by an input or an earlier block. */
  changesRef: string;
  /** Immutable communication evidence identifier. */
  evidenceIdRef: string;
  /** SHA-256 digest of the exact evidence version reviewed. */
  evidenceDigestRef: string;
  /** Exact HTTPS provenance of the evidence version. */
  sourceUriRef: string;
  /** Optional Action type to use after a reviewer accepts this proposal. */
  actionTypeId?: string;
  /** Tenant-approved target property ids; an empty allowlist is invalid. */
  allowedTargetFieldIds: string[];
  minimumChangeConfidence: number;
  maximumChanges: number;
  requireMatchedIdentity: boolean;
}

export const MCP_LOGIC_PUBLICATION_SURFACE = "mcp_server" as const;

export const LOGIC_PUBLICATION_SURFACES = [
  "object_action",
  "automate",
  "workshop",
  "api",
  "agent_tool",
  MCP_LOGIC_PUBLICATION_SURFACE
] as const;

export type LogicPublicationSurface = typeof LOGIC_PUBLICATION_SURFACES[number];

export function isLogicPublicationSurface(value: string): value is LogicPublicationSurface {
  return (LOGIC_PUBLICATION_SURFACES as readonly string[]).includes(value);
}

export interface LogicPublication {
  ontologySpaceId: string;
  objectTypeIds: string[];
  surfaces: LogicPublicationSurface[];
}

export interface LogicBlockDefinition {
  id: LogicBlockId;
  kind: LogicBlockKind;
  label: LocalizedText;
  description?: LocalizedText;
  inputRefs?: string[];
  outputKey?: string;
  prompt?: LocalizedText;
  model?: string;
  /** Versioned per-block model controls. Omitted values inherit the governed model registration. */
  llmConfiguration?: LogicLlmBlockConfiguration;
  /** References whose values contain OpenAI-compatible chat content parts for this LLM block. */
  contentInputRefs?: string[];
  /** Speech options used only by a synthesize_speech block. */
  speech?: import("./aip_control.js").AipSpeechSynthesisRequest;
  toolName?: string;
  functionId?: LogicFunctionId;
  actionTypeId?: string;
  /** Explicitly submit proposal-mode output to the governed Proposal Service. */
  actionProposalPersistence?: "preview_only" | "persist";
  condition?: string;
  parentBlockId?: LogicBlockId;
  parentPath?: "then" | "else" | "body";
  guardrails?: LocalizedText[];
  inputBindings?: Record<string, string>;
  loop?: LogicLoopConfiguration;
  semanticSearch?: LogicSemanticSearchConfiguration;
  /**
   * Deterministically resolves configured identity signals against a governed,
   * project-scoped Ontology object type. Domain fields and thresholds are
   * Function configuration rather than engine constants.
   */
  identityResolution?: LogicIdentityResolutionConfiguration;
  /**
   * Validates and packages evidence-bound field changes for human review. It
   * never persists or executes a mutation; Action and outbox services remain
   * the only governed write path.
   */
  governedMutationProposal?: LogicGovernedMutationProposalConfiguration;
  /**
   * Reads governed Ontology objects through the runtime object service.
   * Object types and property paths are Function configuration, never engine
   * constants, so the block can be reused across domains.
   */
  objectQuery?: LogicObjectQueryConfiguration;
  /**
   * Deterministic expression evaluated by an official Create variable block.
   * Inputs are resolved through `inputBindings` and exposed under `bindings`.
   */
  calculation?: CalculationExpression;
  /**
   * Human-editable source for a deterministic Create variable expression.
   * The runtime parses this source with the restricted calculation parser.
   */
  calculationSource?: string;
  /**
   * Deterministically evaluates one scalar expression per source record and
   * returns an identity-keyed primitive map. This is the reusable Function
   * contract consumed by Map function-based styling.
   */
  batchCalculation?: {
    sourceRef: string;
    identityPath: string;
    calculation?: CalculationExpression;
    calculationSource?: string;
  };
  /**
   * Deterministic one- or two-dimension aggregation evaluated by Create variable.
   * `sourceRef` resolves to a list of records from Function input or a prior block.
   */
  aggregation?: {
    sourceRef: string;
    definition: CalculationAggregationDefinition;
  };
  /**
   * Deterministic record-list filter/project/sort operation evaluated by Create variable.
   */
  table?: {
    sourceRef: string;
    definition: CalculationTableDefinition;
  };
  /**
   * Deterministic same-type Ontology ObjectSet algebra. Object identity and
   * object type paths are explicit Function configuration.
   */
  objectSetOperation?: {
    sourceRefs: string[];
    definition: ObjectSetOperationDefinition;
  };
  /**
   * Deterministic collection algebra executed by a published Create variable
   * block. Sources are declared Function inputs or prior block outputs.
   */
  collectionCalculation?: {
    sourceRefs: string[];
    definition: CalculationCollectionDefinition;
  };
  /**
   * Deterministically associates two record collections by explicit key paths.
   * This is the reusable Function-level bridge between independently queried
   * Ontology ObjectSets.
   */
  joinCalculation?: {
    leftSourceRef: string;
    rightSourceRef: string;
    definition: CalculationJoinDefinition;
  };
  /**
   * Deterministically renders configured record fields into text. All source,
   * collection and property paths are persisted in the Function definition.
   */
  textProjection?: {
    sourceRef: string;
    definition: CalculationTextProjectionDefinition;
  };
}

export interface LogicLlmBlockConfiguration {
  /** Sampling temperature supported by the selected model provider. */
  temperature?: number;
  /** Maximum generated tokens for this block invocation. */
  maxTokens?: number;
  /** Optional per-block reasoning control for providers that expose it. */
  thinkingMode?: "enabled" | "disabled";
}

export interface LogicLoopConfiguration {
  collectionRef?: string;
  elementVariable?: string;
  indexVariable?: string;
  inputKind?: "list" | "array";
}

export interface LogicFunctionExecutionPolicy {
  /** Identity and run-history boundary. Missing values are treated as user_scoped. */
  scope?: LogicFunctionExecutionScope;
  defaultMode: LogicExecutionMode;
  allowedModes: LogicExecutionMode[];
  reviewPolicy: LogicReviewPolicy;
  auditLevel: "summary" | "block" | "full";
}

export type LogicFunctionRuntimeConfigurationSource = "default" | "version_override" | "inherited";

export interface LogicFunctionRuntimeConfiguration {
  timeoutMs?: number;
  memoryMb?: number;
  concurrency?: number;
  retryCount?: number;
  snapshotMode?: LogicFunctionSnapshotMode;
  source?: LogicFunctionRuntimeConfigurationSource;
  inheritedFromVersion?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface LogicFunctionRuntimeDescriptor {
  kind: LogicFunctionRuntimeKind;
  deployment: LogicFunctionDeploymentKind;
  language?: "typescript" | "python" | "aip_logic" | "ontology_sql";
  supportsConfiguration: boolean;
  configurableResources: Array<"timeout" | "memory" | "snapshot">;
  configurationInheritance?: {
    supported?: boolean;
    templateVersion?: string;
  };
  /**
   * Language-generation feature support from the official Functions contract.
   * This describes what the language runtime can support; `deployment` and
   * `isolated` still describe what this concrete Function is currently using.
   */
  capabilities?: Record<LogicFunctionRuntimeCapability, boolean>;
  isolated: boolean;
  telemetry?: {
    automaticRequestLog: boolean;
    automaticExecutionSpan: boolean;
    customLogs: boolean;
    customSpans: boolean;
    automaticOutboundRequestSpans: boolean;
    customMetrics: boolean;
  };
}

export interface LogicProjectBinding {
  projectId: string;
  resourceId: string;
  resourceType?: "runtime-logic" | string;
}

export interface LogicFunctionSourceReference {
  kind: "code_repository" | "aip_logic" | "sql_studio" | "generated" | "runtime";
  repositoryId?: string;
  repositoryName?: string;
  projectId?: string;
  resourceId?: string;
  filePath?: string;
  className?: string;
  language?: "typescript" | "python" | "aip_logic" | "ontology_sql";
  code?: string;
  /** Saved project worksheet revision used for a SQL Studio publication. */
  worksheetVersion?: number;
  /** Ontology spaces imported by this Code Repository for generated OSDK/query bindings. */
  ontologyImports?: string[];
  /**
   * Immutable executable selected when this Function version is published.
   * Runtime execution must resolve this exact build and digest; it must never
   * fall forward to the latest repository build.
   */
  artifact?: LogicFunctionArtifactReference;
}

export interface LogicFunctionArtifactReference {
  buildId: string;
  artifactSha256: string;
  entrypoint: string;
  functionName?: string;
}

export interface LogicFunctionDefinition {
  id: LogicFunctionId;
  familyId?: string;
  rid?: string;
  resourceScope?: "system" | "tenant" | "project";
  apiName?: string;
  visibility?: "visible" | "hidden";
  source?: LogicFunctionSourceReference;
  title: LocalizedText;
  description: LocalizedText;
  version: string;
  status: LogicFunctionStatus;
  inputs: LogicParameterDefinition[];
  outputs: LogicParameterDefinition[];
  blocks: LogicBlockDefinition[];
  toolBindings: LogicToolBinding[];
  actionBindings: LogicActionBinding[];
  ontologyBinding: LogicOntologyBinding;
  publication?: LogicPublication;
  execution: LogicFunctionExecutionPolicy;
  runtime?: LogicFunctionRuntimeDescriptor;
  runtimeConfiguration?: LogicFunctionRuntimeConfiguration;
  streaming?: boolean;
  platformSdk?: boolean;
  /** The immutable source declares a FunctionsResult return contract. */
  returnsResult?: boolean;
  /** Custom author-declared FunctionsError variants; infrastructure errors are implicit. */
  errorTypes?: LogicFunctionErrorType[];
  functionInterface?: {
    rid: string;
    version: string;
    decorator: string;
    inputs: string[];
    outputType: string;
  };
  evalSuiteIds: LogicEvalSuiteId[];
  tags: string[];
  projectBinding?: LogicProjectBinding;
  updatedAt: string;
}

export interface LogicFunctionInterfaceParameter {
  id: string;
  type: string;
  required: boolean;
}

export interface LogicFunctionInterfaceDefinition {
  id: string;
  rid: string;
  apiName: string;
  version: string;
  title: LocalizedText;
  description: LocalizedText;
  decorator: string;
  contractPackage: string;
  apiPackage: string;
  inputs: LogicFunctionInterfaceParameter[];
  output: LogicFunctionInterfaceParameter;
  errors: Array<{ name: string; valueType: string }>;
  valueTypeDependencies: Array<{ rid: string; version: string; name?: string }>;
}

export interface LogicFunctionErrorType {
  name: string;
  valueType: string;
}

export const FUNCTIONS_INFRASTRUCTURE_ERROR_NAMES = [
  "FunctionsTypeScriptExecutorService:CpuTimeoutError",
  "FunctionsTypeScriptExecutorService:WallTimeoutError",
  "FunctionsTypeScriptExecutorService:OutOfMemoryError",
  "FunctionsTypeScriptExecutorService:RuntimeError"
] as const;

export type FunctionsInfrastructureErrorName =
  typeof FUNCTIONS_INFRASTRUCTURE_ERROR_NAMES[number];

export interface LogicFunctionVersionRecord {
  functionId: LogicFunctionId;
  familyId: string;
  version: string;
  definition: LogicFunctionDefinition;
  runtimeConfiguration?: LogicFunctionRuntimeConfiguration;
  compatibility?: LogicFunctionVersionCompatibility;
  branch?: LogicFunctionBranchMetadata;
  release?: LogicFunctionReleaseMetadata;
  publishedAt: string;
  publishedBy: string;
}

export interface LogicFunctionReleaseMetadata {
  kind: "publish" | "rollback";
  sourceVersion?: string;
  reason?: string;
  buildId?: string;
  artifactSha256?: string;
}

export interface LogicFunctionBranchMetadata {
  branchName: string;
  versionTarget: string;
  baseMainVersion?: string;
  branchedPrerelease: true;
  rebaseRequired?: boolean;
  newerMainVersions?: string[];
  mergeReady?: boolean;
  mergeBlockedReasons?: LogicFunctionBranchMergeBlockReason[];
}

export type LogicFunctionBranchMergeBlockReason =
  | "rebase_required"
  | "version_target_published";

export interface LogicFunctionBranchOperationRequest {
  branchName: string;
  versionTarget: string;
}

export interface LogicFunctionBranchOperationResponse {
  ok: true;
  generatedAt: string;
  operation: "rebase" | "merge";
  functionId: LogicFunctionId;
  branchName: string;
  versionTarget: string;
  draft: LogicDraftRecord;
}

export interface LogicFunctionVersionCompatibility {
  comparedToVersion?: string;
  compatible: boolean;
  problems: string[];
}

export interface LogicFunctionVersionsResponse {
  ok: true;
  generatedAt: string;
  functionId: LogicFunctionId;
  versions: LogicFunctionVersionRecord[];
}

export interface LogicFunctionVersionResponse {
  ok: true;
  generatedAt: string;
  version: LogicFunctionVersionRecord;
}

export interface LogicEvalSuiteDefinition {
  id: LogicEvalSuiteId;
  functionId: LogicFunctionId;
  title: LocalizedText;
  status: "planned" | "active" | "passing" | "failing";
  cases: number;
  metrics: string[];
  evaluatorObjectives?: Record<string, import("./domains/logic/logic_eval_suites.js").LogicEvalEvaluatorObjective>;
  builtInEvaluators?: import("./domains/logic/logic_eval_suites.js").LogicEvalBuiltInEvaluatorBinding[];
  customEvaluators?: import("./domains/logic/logic_eval_suites.js").LogicEvalCustomEvaluatorBinding[];
  caseDefinitions?: LogicEvalCaseDefinition[];
  /** Governed case sources resolved against current authorization at run time. */
  objectSetCaseSources?: LogicEvalObjectSetCaseSource[];
  /** @deprecated Legacy persisted shape; services normalize this to objectSetCaseSources. */
  objectSetCaseSource?: LogicEvalObjectSetCaseSource;
  /**
   * Optional project Dataset receiving one JSONL record per case iteration.
   * This is valid only for project-scoped Function execution and is resolved
   * against current Project state whenever the suite is saved and run.
   */
  resultDataset?: LogicEvalResultDatasetBinding;
  lastRunAt?: string;
  projectId?: string;
  resourceId?: string;
  updatedAt?: string;
}

export interface LogicEvalResultDatasetBinding {
  projectId: string;
  resourceId: string;
  schemaVersion: "1";
}

export type LogicEvalObjectSetCaseValueMapping =
  | { kind: "object" }
  | { kind: "property"; propertyId: string }
  | {
      kind: "linked_object";
      linkTypeId: string;
      direction: "incoming" | "outgoing";
      linkedObjectTypeId: string;
    }
  | {
      kind: "linked_object_set";
      linkTypeId: string;
      direction: "incoming" | "outgoing";
      linkedObjectTypeId: string;
      limit: number;
    }
  | {
      kind: "linked_property";
      linkTypeId: string;
      direction: "incoming" | "outgoing";
      linkedObjectTypeId: string;
      propertyId: string;
    }
  | {
      kind: "linked_properties";
      linkTypeId: string;
      direction: "incoming" | "outgoing";
      linkedObjectTypeId: string;
      propertyId: string;
      limit: number;
    }
  | { kind: "static"; value: unknown };

export interface LogicEvalObjectSetCaseSource {
  /** Stable within the suite and included in generated case ids and run audit. */
  id: string;
  kind: "object_set";
  objectTypeId: string;
  filterExpression?: PlatformObjectFilterExpression;
  /** Maximum current objects materialized per run. */
  limit: number;
  /** Function input id to current ObjectSet row projection. */
  inputMappings: Record<string, LogicEvalObjectSetCaseValueMapping>;
  /** Expected-value column id to the same authorized current-row projection model. */
  expectedMappings?: Record<string, LogicEvalObjectSetCaseValueMapping>;
}

export type LogicEvalRunStatus = "running" | "passing" | "failing" | "blocked" | "failed";

export interface LogicEvalCaseDefinition {
  id: string;
  title: LocalizedText;
  input: Record<string, unknown>;
  /** Per-case expected values addressable by evaluator input mappings. */
  expected?: Record<string, unknown>;
  mode?: LogicExecutionMode;
  expectedStatus?: LogicRunStatus;
  requiredOutputKeys?: string[];
  expectedProblemCodes?: string[];
  expectedProposalRequired?: boolean;
  expectedAudit?: Partial<{
    toolCalls: number;
    actionProposals: number;
    llmBlocks: number;
  }>;
}

export type {
  LogicEvalBuiltInEvaluatorActualMapping,
  LogicEvalBuiltInEvaluatorBinding,
  LogicEvalBuiltInEvaluatorExpectedMapping,
  LogicEvalBuiltInEvaluatorOutputMapping,
  LogicEvalCustomEvaluatorBinding,
  LogicEvalCustomEvaluatorInputMapping,
  LogicEvalCustomEvaluatorOutputMapping,
  LogicEvalEvaluatorCatalogResponse,
  LogicEvalEvaluatorDefinition,
  LogicEvalEvaluatorObjective,
  LogicEvalSuiteCreateRequest,
  LogicEvalSuiteResponse,
  LogicEvalSuiteUpdateRequest
} from "./domains/logic/logic_eval_suites.js";
export {
  logicEvalBuiltInMetricIdForOutput,
  logicEvalBuiltInMetricIds
} from "./domains/logic/logic_eval_suites.js";

export interface LogicEvalSuiteRunRequest {
  suiteId: LogicEvalSuiteId;
  functionId?: LogicFunctionId;
  caseIds?: string[];
  iterations?: number;
  experiment?: LogicEvalExperimentRequest;
  projectId?: string;
  resourceId?: string;
  mode?: LogicExecutionMode;
  actor?: string;
  credentialActor?: PlatformSecretActor;
  dryRun?: boolean;
  organizationId?: string;
  spaceId?: string;
}

export interface LogicEvalExperimentRequest {
  name: string;
  /** Function input id to the candidate JSON values tested by grid search. */
  parameters: Record<string, unknown[]>;
}

export interface LogicEvalExperimentRunMetadata {
  experimentId: string;
  name: string;
  combinationIndex: number;
  combinationCount: number;
  /** Concrete Function input overrides used for this run. */
  parameters: Record<string, unknown>;
}

export interface LogicEvalCaseRunRecord {
  caseId: string;
  caseRunId?: string;
  iteration?: number;
  title: string;
  expected?: Record<string, unknown>;
  status: "passed" | "failed" | "blocked";
  functionRunId: LogicRunId;
  metrics: Record<string, boolean>;
  metricValues?: Record<string, boolean | number | null>;
  durationMs: number;
  problems: LogicRunProblem[];
}

export interface LogicEvalRunRecord {
  evalRunId: LogicEvalRunId;
  suiteId: LogicEvalSuiteId;
  functionId: LogicFunctionId;
  projectId?: string;
  resourceId?: string;
  status: LogicEvalRunStatus;
  /** Persisted at execution time; missing legacy values are private/user scoped. */
  executionScope?: LogicFunctionExecutionScope;
  /** Server-owned proof of the principal that executed the run. */
  executionPrincipal?: LogicExecutionPrincipalAudit;
  actor?: string;
  startedAt: string;
  completedAt?: string;
  mode: LogicExecutionMode;
  dryRun: boolean;
  experiment?: LogicEvalExperimentRunMetadata;
  caseSources?: Array<{
    sourceId: string;
    kind: "object_set";
    objectTypeId: string;
    generatedCases: number;
    resolution: "current_authorized_records";
  }>;
  /** @deprecated Legacy persisted run shape. */
  caseSource?: {
    kind: "object_set";
    objectTypeId: string;
    generatedCases: number;
    resolution: "current_authorized_records";
  };
  cases: LogicEvalCaseRunRecord[];
  summary: {
    total: number;
    passed: number;
    failed: number;
    blocked: number;
    metrics: Record<string, { passed: number; total: number }>;
  };
  problems: LogicRunProblem[];
}

export interface LogicEvalRunComparisonRequest {
  baselineEvalRunId: LogicEvalRunId;
  candidateEvalRunId: LogicEvalRunId;
}

export type LogicEvalCaseComparisonStatus =
  | "unchanged_passed"
  | "unchanged_failed"
  | "unchanged_blocked"
  | "recovered"
  | "regressed"
  | "new_passed"
  | "new_failed"
  | "new_blocked"
  | "removed"
  | "changed";

export interface LogicEvalMetricComparison {
  metric: string;
  baselinePassed: number;
  baselineTotal: number;
  candidatePassed: number;
  candidateTotal: number;
  passedDelta: number;
  totalDelta: number;
  passRateDelta: number;
}

export interface LogicEvalProblemCodeComparison {
  code: string;
  baselineCount: number;
  candidateCount: number;
  delta: number;
}

export interface LogicEvalCaseComparison {
  caseId: string;
  iteration?: number;
  title: string;
  status: LogicEvalCaseComparisonStatus;
  baselineStatus?: LogicEvalCaseRunRecord["status"];
  candidateStatus?: LogicEvalCaseRunRecord["status"];
  baselineFunctionRunId?: LogicRunId;
  candidateFunctionRunId?: LogicRunId;
  metricDeltas: LogicEvalMetricComparison[];
  problemCodes: {
    baseline: string[];
    candidate: string[];
    added: string[];
    removed: string[];
  };
}

export interface LogicEvalRunComparisonRecord {
  comparisonId: string;
  baselineEvalRunId: LogicEvalRunId;
  candidateEvalRunId: LogicEvalRunId;
  suiteId: LogicEvalSuiteId;
  functionId: LogicFunctionId;
  generatedAt: string;
  summary: {
    baselinePassed: number;
    baselineTotal: number;
    candidatePassed: number;
    candidateTotal: number;
    passedDelta: number;
    failedDelta: number;
    blockedDelta: number;
    passRateDelta: number;
    recoveredCases: number;
    regressedCases: number;
    newFailedCases: number;
    removedCases: number;
    unchangedCases: number;
    metricDeltas: LogicEvalMetricComparison[];
    problemCodeDeltas: LogicEvalProblemCodeComparison[];
  };
  cases: LogicEvalCaseComparison[];
}

export interface LogicRegistryResponse {
  ok: true;
  generatedAt: string;
  version: string;
  functions: LogicFunctionDefinition[];
  functionInterfaces?: LogicFunctionInterfaceDefinition[];
  evalSuites: LogicEvalSuiteDefinition[];
  gaps: string[];
  nextActions: string[];
}

export interface LogicFunctionRunRequest {
  functionId: LogicFunctionId;
  version?: string;
  versionRange?: string;
  branchName?: string;
  versionTarget?: string;
  input: Record<string, unknown>;
  /**
   * Governed server-side inputs resolved by the Logic route after actor,
   * tenant, project, and Function contract checks. Bound values replace the
   * matching input key for execution and are persisted only as an audit
   * summary, not as copied Ontology records.
   */
  inputBindings?: Record<string, LogicFunctionInputBinding>;
  mode?: LogicExecutionMode;
  actor?: string;
  credentialActor?: PlatformSecretActor;
  dryRun?: boolean;
  organizationId?: string;
  spaceId?: string;
}

/**
 * A verified resource that triggered a Logic execution. This is intentionally
 * carried out-of-band from the public request body so callers cannot claim a
 * different resource in run history.
 */
export interface LogicFunctionRunCaller {
  resourceId: string;
  resourceType: string;
  projectId?: string;
}

export type LogicFunctionInputBinding = LogicFunctionObjectQueryInputBinding;

export interface LogicFunctionObjectQueryInputBinding {
  kind: "object_query";
  objectTypeId: string;
  filterExpression?: PlatformObjectFilterExpression;
  /** Complete-result ceiling; exceeding it fails instead of truncating. */
  limit: number;
}

export interface LogicFunctionPreviewRequest {
  functionId?: LogicFunctionId;
  version?: string;
  branchName?: string;
  versionTarget?: string;
  function?: LogicFunctionDefinition;
  input: Record<string, unknown>;
  mode?: LogicExecutionMode;
  actor?: string;
  credentialActor?: PlatformSecretActor;
  dryRun?: boolean;
  organizationId?: string;
  spaceId?: string;
}

export interface LogicFunctionPublicationSurfacesUpdateRequest {
  surfaces: LogicPublicationSurface[];
  actor?: string;
}

export interface LogicFunctionRuntimeConfigurationUpdateRequest {
  timeoutMs?: number;
  memoryMb?: number;
  concurrency?: number;
  retryCount?: number;
  snapshotMode?: LogicFunctionSnapshotMode;
  inheritFromPreviousStable?: boolean;
  actor?: string;
}

export interface LogicFunctionRollbackRequest {
  sourceVersion: string;
  targetVersion: string;
  reason: string;
  actor?: string;
}

export interface LogicFunctionRollbackResponse {
  ok: true;
  generatedAt: string;
  functionId: LogicFunctionId;
  sourceVersion: string;
  targetVersion: string;
  draft: LogicDraftRecord;
}

export type LogicFunctionDeploymentDesiredState = "stopped" | "running";
export type LogicFunctionDeploymentObservedState =
  | "stopped"
  | "starting"
  | "running"
  | "stopping"
  | "failed";

export interface LogicFunctionDeploymentEnvironmentVariable {
  name: string;
  value?: string;
  secretRef?: string;
}

export interface LogicFunctionDeploymentConfiguration {
  cpuCores: number;
  gpuCount: number;
  memoryMb: number;
  minReplicas: number;
  maxReplicas: number;
  environment: LogicFunctionDeploymentEnvironmentVariable[];
}

export interface LogicFunctionDeploymentRecord {
  deploymentId: string;
  repositoryId: string;
  buildId: string;
  artifactSha256: string;
  functionVersions: Record<LogicFunctionId, string>;
  configuration: LogicFunctionDeploymentConfiguration;
  desiredState: LogicFunctionDeploymentDesiredState;
  observedState: LogicFunctionDeploymentObservedState;
  revision: number;
  runtimeId?: string;
  replicas?: number;
  failureCode?: string;
  failureMessage?: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface LogicFunctionDeploymentSaveRequest {
  version: string;
  start: boolean;
  configuration: LogicFunctionDeploymentConfiguration;
  actor?: string;
}

export interface LogicFunctionDeploymentResponse {
  ok: true;
  generatedAt: string;
  deployment: LogicFunctionDeploymentRecord;
}

export interface LogicTokenUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  limit?: number;
}

export interface LogicRunProblem {
  id: string;
  severity: LogicRunProblemSeverity;
  code: string;
  message: string;
  audience?: "user" | "operator";
  blockId?: LogicBlockId;
  details?: unknown;
}

export interface LogicBlockRunRecord {
  blockId: LogicBlockId;
  kind: LogicBlockKind;
  status: LogicBlockRunStatus;
  label?: string;
  summary: string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  inputPreview?: unknown;
  outputKey?: string;
  outputPreview?: unknown;
  tokenUsage?: LogicTokenUsage;
  diagnostics?: LogicRunProblem[];
  /** Server-owned reference to a nested isolated Function invocation. */
  nestedFunctionRun?: {
    runId: LogicRunId;
    functionId: LogicFunctionId;
    functionVersion?: string;
    status: LogicRunStatus;
    persisted: boolean;
  };
}

export interface LogicTraceEvent {
  id: string;
  kind: LogicTraceEventKind;
  label: string;
  status?: LogicBlockRunStatus | LogicRunStatus;
  blockId?: LogicBlockId;
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  lane?: string;
  detail?: string;
  inputPreview?: unknown;
  outputPreview?: unknown;
  tokenUsage?: LogicTokenUsage;
}

export interface LogicFunctionRunRecord {
  runId: LogicRunId;
  functionId: LogicFunctionId;
  functionVersion?: string;
  projectId?: string;
  resourceId?: string;
  status: LogicRunStatus;
  mode: LogicExecutionMode;
  /** Persisted at execution time; missing legacy values are private/user scoped. */
  executionScope?: LogicFunctionExecutionScope;
  /** Server-owned proof of the principal that executed the run. */
  executionPrincipal?: LogicExecutionPrincipalAudit;
  actor?: string;
  caller?: LogicFunctionRunCaller;
  startedAt: string;
  completedAt?: string;
  input: Record<string, unknown>;
  outputs: Record<string, unknown>;
  blocks: LogicBlockRunRecord[];
  trace: LogicTraceEvent[];
  telemetry?: LogicFunctionTelemetry;
  problems: LogicRunProblem[];
  proposalRequired: boolean;
  audit: {
    toolCalls: number;
    actionProposals: number;
    llmBlocks: number;
    ontologyInputs?: {
      parameterIds: string[];
      objectCount: number;
      resolution: "current_authorized_records";
    };
    /** Per-case Eval transaction; edits are visible only in-memory and discarded. */
    ontologyOverlay?: LogicEvalOntologyOverlayAudit;
  };
}

export interface LogicEvalOntologyOverlayAudit {
  transactionId: string;
  stagedEdits: number;
  createdObjects: number;
  updatedObjects: number;
  deletedObjects: number;
  createdLinks: number;
  deletedLinks: number;
  persistence: "discarded";
}

export interface LogicRunsResponse {
  ok: true;
  generatedAt: string;
  runs: LogicFunctionRunRecord[];
  kernel?: PlatformDatasetKernelReadModel;
  kernelRead?: PlatformExecutionHistoryDatasetKernelReadDiagnostic;
}

export interface LogicEvalRunsResponse {
  ok: true;
  generatedAt: string;
  evalRuns: LogicEvalRunRecord[];
  kernel?: PlatformDatasetKernelReadModel;
  kernelRead?: PlatformExecutionHistoryDatasetKernelReadDiagnostic;
}

export interface LogicEvalRunResponse {
  ok: true;
  evalRun: LogicEvalRunRecord;
  kernel?: PlatformDatasetKernelReadModel;
}

export interface LogicEvalRunComparisonResponse {
  ok: true;
  generatedAt: string;
  comparison: LogicEvalRunComparisonRecord;
  baseline: LogicEvalRunRecord;
  candidate: LogicEvalRunRecord;
  kernel?: PlatformDatasetKernelReadModel;
}

export interface LogicFunctionRunResponse {
  ok: true;
  run: LogicFunctionRunRecord;
  kernel?: PlatformDatasetKernelReadModel;
}

export interface LogicFunctionStreamChunk {
  index: number;
  value: unknown;
}

export interface LogicEvalSuiteRunResponse {
  ok: true;
  evalRun: LogicEvalRunRecord;
  functionRuns: LogicFunctionRunRecord[];
  resultDatasetWrite?: LogicEvalResultDatasetWriteReceipt;
  experiment?: {
    experimentId: string;
    name: string;
    parameterOptions: Record<string, unknown[]>;
    runs: LogicEvalRunRecord[];
  };
  kernel?: PlatformDatasetKernelReadModel;
}

export interface LogicEvalResultDatasetWriteReceipt {
  projectId: string;
  resourceId: string;
  schemaVersion: "1";
  fileName: string;
  rowCount: number;
  transactionId: string;
}

export interface LogicFunctionPreviewResponse {
  ok: true;
  preview: true;
  generatedAt: string;
  run: LogicFunctionRunRecord;
}

export interface LogicFunctionResponse {
  ok: true;
  generatedAt: string;
  function: LogicFunctionDefinition;
}

export interface LogicDraftRecord {
  draftId: string;
  projectId?: string;
  resourceId?: string;
  branch?: Omit<
    LogicFunctionBranchMetadata,
    "branchedPrerelease" | "rebaseRequired" | "newerMainVersions" | "mergeReady" | "mergeBlockedReasons"
  >;
  status: LogicDraftStatus;
  title: LocalizedText;
  definition: LogicFunctionDefinition;
  config?: Record<string, unknown>;
  inputDrafts?: Record<string, string>;
  validationProblems: LogicRunProblem[];
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  lastPreviewRunId?: LogicRunId;
  publishedFunctionId?: LogicFunctionId;
  publishedAt?: string;
  publishedBy?: string;
  archivedAt?: string;
  archivedBy?: string;
}

export interface LogicDraftUpsertRequest {
  /** Optional authoring CAS. These never grant execution or publication authority. */
  expectedAbsent?: boolean;
  expectedUpdatedAt?: string;
  expectedDraftSha256?: string;
  /** Allocate the next immutable main AIP Logic version on publication. */
  advanceAipLogicVersion?: boolean;
  draftId?: string;
  projectId?: string;
  resourceId?: string;
  branch?: Omit<
    LogicFunctionBranchMetadata,
    "branchedPrerelease" | "rebaseRequired" | "newerMainVersions" | "mergeReady" | "mergeBlockedReasons"
  >;
  status?: LogicDraftStatus;
  title?: LocalizedText;
  definition: LogicFunctionDefinition;
  config?: Record<string, unknown>;
  inputDrafts?: Record<string, string>;
  validationProblems?: LogicRunProblem[];
  actor?: string;
  lastPreviewRunId?: LogicRunId;
}

export interface ProjectLogicDraftRouteRequest extends LogicDraftUpsertRequest {
  resourceId?: string;
  resourceName?: unknown;
}

export interface LogicDraftDeleteRequest {
  actor?: string;
}

export interface LogicDraftResponse {
  ok: true;
  generatedAt: string;
  draft: LogicDraftRecord;
}

export interface LogicDraftDeleteResponse {
  ok: true;
  generatedAt: string;
  draft: LogicDraftRecord;
}

export interface ProjectLogicDraftResponse {
  ok: true;
  kind: "platform_project_logic";
  generatedAt: string;
  projectId: string;
  resource: PlatformProjectResourceRecord;
  draft: LogicDraftRecord;
}

export interface ProjectLogicListResponse {
  ok: true;
  kind: "platform_project_logic";
  generatedAt: string;
  projectId: string;
  resources: PlatformProjectResourceRecord[];
  drafts: LogicDraftRecord[];
}

export interface LogicDraftsResponse {
  ok: true;
  generatedAt: string;
  drafts: LogicDraftRecord[];
}
