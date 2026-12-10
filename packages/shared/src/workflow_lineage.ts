import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelReadModel
} from "./platform_dataset_kernel.js";
import type {
  PlatformStorageKernelReadSurfaceContract
} from "./platform_storage_kernel.js";
import type { PlatformProjectRole } from "./projects.js";

// Large graphs need an overview scale that survives saving and reopening.
export const WORKFLOW_LINEAGE_MIN_ZOOM = 0.001;

export type WorkflowLineageNodeKind =
  | "branch"
  | "source"
  | "sync"
  | "ontology"
  | "action"
  | "toolbox"
  | "workshop"
  | "aip"
  | "model"
  | "output"
  | "draft";

export type WorkflowLineageStatus = "ready" | "partial" | "blocked" | "draft";
export type WorkflowLineageBranchState = "live" | "onBranch" | "changed";
export type WorkflowLineageActionRule =
  | "runs_function"
  | "creates_objects"
  | "modifies_objects"
  | "deletes_objects"
  | "combination";

export interface WorkflowLineageActionRuleMetadata {
  classification: WorkflowLineageActionRule;
  rules: Exclude<WorkflowLineageActionRule, "combination">[];
  sourceContract: "action_type_registry" | "ontology.action_type.draft";
}

export interface WorkflowLineagePropertyUsage {
  nodeId: string;
  nodeLabel: string;
  nodeKind: WorkflowLineageNodeKind;
  count: number;
  paths: string[];
  confidence: "declared" | "derived";
}

export interface WorkflowLineagePropertyProvenance {
  propertyId: string;
  label: string;
  type: string;
  required: boolean;
  sourceField?: string;
  sourceNodeIds: string[];
  sourceContract: string;
  usageCount: number;
  usages: WorkflowLineagePropertyUsage[];
}

export interface WorkflowLineageColumnReference {
  nodeId: string;
  columnId: string;
  label: string;
  type: string;
}

export interface WorkflowLineageColumnProvenance {
  output: WorkflowLineageColumnReference;
  inputs: WorkflowLineageColumnReference[];
  transformation: {
    kind: "identity" | "renamed" | "derived" | "unknown";
    expression?: string;
  };
  sourceContract: string;
  confidence: "declared" | "derived" | "unknown";
}

export interface WorkflowLineageObjectLinkUsage {
  nodeId: string;
  nodeLabel: string;
  nodeKind: WorkflowLineageNodeKind;
  paths: string[];
  confidence: "declared" | "derived";
  edited: boolean;
}

export interface WorkflowLineageObjectLinkDetails {
  linkTypeId: string;
  fromObjectTypeId: string;
  toObjectTypeId: string;
  cardinality: "one_to_one" | "one_to_many" | "many_to_one" | "many_to_many";
  description?: string;
  joinMethod?: string;
  sourceProperty?: string;
  targetProperty?: string;
  implemented: boolean;
  usageCount: number;
  usages: WorkflowLineageObjectLinkUsage[];
}

export interface WorkflowLineageNode {
  id: string;
  kind: WorkflowLineageNodeKind;
  label: string;
  subtitle: string;
  status: WorkflowLineageStatus;
  x: number;
  y: number;
  icon: string;
  branchState: WorkflowLineageBranchState;
  resourceId?: string;
  artifact?: {
    projectId: string;
    resourceType: string;
    createdAt?: string;
    updatedAt?: string;
    publication?: {
      executionId: string;
      transactionId: string;
      outputId?: string;
      dataBranchName?: string;
      materializedAt: string;
      rowCount: number;
      columns?: Array<{ key: string; label: string; type: string }>;
    };
    inputFile?: { fileId: string; sha256: string };
  };
  actionRule?: WorkflowLineageActionRuleMetadata;
  payload?: unknown;
  provenance: {
    sourceContract: string;
    confidence: "declared" | "derived" | "fallback";
    diagnostics: string[];
    properties?: WorkflowLineagePropertyProvenance[];
    columns?: WorkflowLineageColumnProvenance[];
  };
}

export type WorkflowLineageAipUsageMetric = "model_requests" | "token_usage";
export type WorkflowLineageAipUsageOutcome = "successful" | "attempted" | "rate_limited";

export interface WorkflowLineageAipUsagePoint {
  timestamp: string;
  successfulRequests: number;
  attemptedRequests: number;
  rateLimitedRequests: number;
  successfulTokens: number;
  attemptedTokens: number;
  rateLimitedTokens: number;
  tokens: number;
}

export interface WorkflowLineageAipUsage {
  sourceContract: "logic.run_history";
  generatedAt: string;
  windowStart?: string;
  windowEnd?: string;
  runCount: number;
  successfulRuns: number;
  failedRuns: number;
  p95DurationMs?: number;
  modelIds: string[];
  successfulRequests: number;
  attemptedRequests: number;
  rateLimitedRequests: number;
  successfulTokens: number;
  attemptedTokens: number;
  rateLimitedTokens: number;
  tokens: number;
  series: WorkflowLineageAipUsagePoint[];
}

export interface WorkflowLineageEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  relationType: string;
  branchState?: WorkflowLineageBranchState;
  updatedAt?: string;
  updatedBy?: string;
  objectLink?: WorkflowLineageObjectLinkDetails;
  provenance: {
    sourceContract: string;
    confidence: "declared" | "derived" | "fallback";
  };
}

export interface WorkflowLineageRelationshipRecord {
  id: string;
  from: string;
  to: string;
  label?: string;
  relationType: string;
  branchState?: WorkflowLineageBranchState;
  updatedAt: string;
  updatedBy?: string;
}

export type WorkflowLineageRelationshipState = "active" | "deleted";

export interface WorkflowLineageRelationshipQuery {
  from?: string;
  to?: string;
  relationType?: string;
  state?: WorkflowLineageRelationshipState;
  includeDeleted?: boolean;
  limit?: number;
}

export interface WorkflowLineageRelationshipQueryRecord {
  id: string;
  state: WorkflowLineageRelationshipState;
  relationship?: WorkflowLineageRelationshipRecord;
  from?: string;
  to?: string;
  relationType?: string;
  label?: string;
  branchState?: WorkflowLineageBranchState;
  updatedAt: string;
  updatedBy?: string;
  deletedAt?: string;
}

export type WorkflowLineageRelationshipHistoryEventType =
  | "workflow-lineage.relationship.upserted"
  | "workflow-lineage.relationship.deleted";

export interface WorkflowLineageRelationshipHistoryItem {
  eventId?: string;
  eventType: WorkflowLineageRelationshipHistoryEventType;
  state: WorkflowLineageRelationshipState;
  runtimeId: string;
  relationshipId: string;
  relationship?: WorkflowLineageRelationshipRecord;
  relationshipCount?: number;
  removedEdgeCount?: number;
  relationshipExisted?: boolean;
  generatedEdgeRemoved?: boolean;
  createdAt: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface WorkflowLineageRelationships {
  relationships: WorkflowLineageRelationshipRecord[];
  removedEdgeIds: string[];
  updatedAt: string;
  updatedBy?: string;
}

export interface WorkflowLineageBranchResource {
  id: string;
  nodeId?: string;
  name: string;
  kind: string;
  status: WorkflowLineageStatus;
  change: string;
  owner: string;
  updatedAt: string;
  summary: string;
  payload?: unknown;
}

export interface WorkflowLineageHistoryItem {
  id: string;
  title: string;
  detail: string;
  status: WorkflowLineageStatus;
  createdAt: string;
}

export type WorkflowLineageRunHistoryStatus = "success" | "failure" | "running" | "blocked";

export interface WorkflowLineageRunHistoryQuery {
  functionId?: string;
  resourceId?: string;
  sourceExecutor?: WorkflowLineageRunHistorySourceExecutor;
  /** Canonical caller key: `${resourceType}:${resourceId}`. */
  caller?: string;
  status?: WorkflowLineageRunHistoryStatus;
  from?: string;
  to?: string;
  user?: string;
  minRuntimeMs?: number;
  maxRuntimeMs?: number;
  version?: string;
  failureType?: string;
  limit?: number;
}

/**
 * Source executors are deliberately enumerated from governed runtime contracts.
 * Logic is the only run-history source currently exposed by this runtime.
 */
export type WorkflowLineageRunHistorySourceExecutor = "logic";

export interface WorkflowLineageRunHistoryRecord {
  runId: string;
  functionId: string;
  functionVersion?: string;
  projectId?: string;
  resourceId?: string;
  status: WorkflowLineageRunHistoryStatus;
  mode: string;
  startedAt: string;
  completedAt?: string;
  timestamp: string;
  durationMs?: number;
  user?: string;
  caller?: {
    resourceId: string;
    resourceType: string;
    projectId?: string;
  };
  sourceExecutor: WorkflowLineageRunHistorySourceExecutor;
  failureType?: string;
}

export type WorkflowLineageRunHistoryFilterKey =
  | "status"
  | "timestamp"
  | "user"
  | "runtime"
  | "version"
  | "failureType"
  | "sourceExecutor"
  | "caller";

export interface WorkflowLineageRunHistoryCapabilities {
  sourceContracts: ["logic.run_history"];
  supportedFilters: WorkflowLineageRunHistoryFilterKey[];
  unsupportedFilters: Array<"caller">;
  /** Caller is sourced only from trusted internal resource wrappers today. */
  callerCoverage?: "partial" | "complete";
  retentionDays?: number;
}

export interface WorkflowLineageRunHistoryResponse {
  ok: true;
  kind: "workflow_lineage_run_history";
  generatedAt: string;
  runtimeId: string;
  projectId?: string;
  filters: WorkflowLineageRunHistoryQuery;
  runs: WorkflowLineageRunHistoryRecord[];
  total: number;
  truncated: boolean;
  capabilities: WorkflowLineageRunHistoryCapabilities;
  diagnostics: string[];
}

export interface WorkflowLineageResponse {
  ok: true;
  kind: "workflow_lineage";
  writeAllowed?: boolean;
  generatedAt: string;
  runtimeId: string;
  workflowName: string;
  settings: WorkflowLineageSettings;
  workspaceLabel: string;
  workspaceDescription: string;
  branchName: string;
  nodes: WorkflowLineageNode[];
  edges: WorkflowLineageEdge[];
  branchResources: WorkflowLineageBranchResource[];
  history: WorkflowLineageHistoryItem[];
  relationships: WorkflowLineageRelationships;
  stats: {
    resources: number;
    changed: number;
    blocked: number;
    partial: number;
  };
  provenance: {
    providers: string[];
    diagnostics: string[];
  };
  kernel?: PlatformDatasetKernelReadModel;
  storage?: WorkflowLineageStorageKernelMetadata;
}

export type WorkflowLineageGraphColorMode =
  | "nodeType"
  | "custom"
  | "ontologyStatus"
  | "ontologyPermission"
  | "resourcePermission"
  | "actionRule"
  | "usage"
  | "outOfDateFunctions"
  | "applicationViews"
  | "automationExpiration"
  | "lastModified"
  | "folder"
  | "project"
  | "functionsRepository"
  | "status"
  | "branch"
  | "modelRequests"
  | "tokenUsage";

export type WorkflowLineageOntologyPermission =
  | "owner"
  | "editor"
  | "viewer"
  | "platform_admin"
  | "no_access";

export type WorkflowLineageResourcePermission =
  | "owner"
  | "editor"
  | "viewer"
  | "discoverer"
  | "platform_admin"
  | "no_access";

export interface WorkflowLineageSecurityPrincipal {
  principalId: string;
  displayName: string;
  groups: string[];
  permissions: string[];
  projectRole: PlatformProjectRole | null;
}

export interface WorkflowLineageSecurityPermissionRecord {
  nodeId: string;
  resourceKind: "object_type" | "action_type";
  resourceId: string;
  inheritedFromProject: true;
  projectRole: PlatformProjectRole | null;
  effectivePermission: WorkflowLineageOntologyPermission;
}

export interface WorkflowLineageResourcePermissionRecord {
  nodeId: string;
  resourceId: string;
  inheritedFromProject: true;
  projectRole: PlatformProjectRole | null;
  effectivePermission: WorkflowLineageResourcePermission;
}

export interface WorkflowLineageSecurityAnalysisResponse {
  ok: true;
  kind: "workflow_lineage_security_analysis";
  generatedAt: string;
  projectId: string;
  principal: Pick<WorkflowLineageSecurityPrincipal, "principalId" | "displayName">;
  permissions: WorkflowLineageSecurityPermissionRecord[];
  resourcePermissions: WorkflowLineageResourcePermissionRecord[];
  summary: {
    resources: number;
    accessible: number;
    noAccess: number;
  };
}
export type WorkflowLineageGraphDependencyScope = "all" | "direct" | "upstream" | "downstream";
export type WorkflowLineageGraphResourceFilter = "all" | "objects" | "actions" | "issues" | "branch";

export interface WorkflowLineageTextNode {
  id: string;
  markdown: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

export interface WorkflowLineageCustomColorGroup {
  id: string;
  name: string;
  color: string;
  nodeIds: string[];
}

export interface WorkflowLineagePresentationFrame {
  id: string;
  name: string;
  colorMode: WorkflowLineageGraphColorMode;
  customColorGroups?: WorkflowLineageCustomColorGroup[];
  nodePositions: Record<string, { x: number; y: number }>;
  textNodes: WorkflowLineageTextNode[];
  viewport: { x: number; y: number; zoom: number };
}

export interface WorkflowLineageGraphState {
  version: 1 | 2 | 3 | 4;
  colorMode: WorkflowLineageGraphColorMode;
  customColorGroups?: WorkflowLineageCustomColorGroup[];
  dependencyScope: WorkflowLineageGraphDependencyScope;
  filter: WorkflowLineageGraphResourceFilter;
  leftCollapsed: boolean;
  nodePositions: Record<string, { x: number; y: number }>;
  previewCollapsed: boolean;
  rightCollapsed: boolean;
  selectedNodeIds: string[];
  memberNodeIds?: string[];
  hiddenNodeIds?: string[];
  viewport: { x: number; y: number; zoom: number };
  textNodes?: WorkflowLineageTextNode[];
  presentationFrames?: WorkflowLineagePresentationFrame[];
  activePresentationFrameId?: string;
}

export interface WorkflowLineageSettings {
  graph?: WorkflowLineageGraphState;
  /** Orders complete settings snapshots within the same workflow. */
  settingsRevision?: number;
  graphRevision?: string;
  nameRevision?: string;
  workflowName: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface WorkflowLineageSettingsResponse {
  ok: true;
  generatedAt: string;
  runtimeId: string;
  settings: WorkflowLineageSettings;
}

export interface WorkflowLineageRelationshipMutation {
  id?: string;
  edgeId?: string;
  from?: string;
  to?: string;
  label?: string;
  relationType?: string;
  branchState?: WorkflowLineageBranchState;
  expectedUpdatedAt?: string;
}

export interface WorkflowLineageRelationshipSaveRequest extends WorkflowLineageRelationshipMutation {
  relationship?: WorkflowLineageRelationshipMutation;
  actor?: string;
}

export interface WorkflowLineageRelationshipDeleteRequest {
  id?: string;
  edgeId?: string;
  expectedUpdatedAt?: string;
  actor?: string;
}

export interface WorkflowLineageRelationshipsResponse {
  ok: true;
  generatedAt: string;
  runtimeId: string;
  relationships: WorkflowLineageRelationships;
  query?: WorkflowLineageRelationshipQuery;
  relationshipRecords?: WorkflowLineageRelationshipQueryRecord[];
  kernel?: PlatformDatasetKernelReadModel;
  storage?: WorkflowLineageStorageKernelMetadata;
}

export type WorkflowLineageStorageReadSurfaceSource =
  | "workflow_lineage_graph"
  | "workflow_lineage_relationships";

export interface WorkflowLineageStorageReadSurfaceContract extends PlatformStorageKernelReadSurfaceContract {
  source: WorkflowLineageStorageReadSurfaceSource;
}

export interface WorkflowLineageStorageKernelMetadata {
  readSurface: WorkflowLineageStorageReadSurfaceContract;
  activeView?: PlatformDatasetKernelActiveView;
  kernelRead?: WorkflowLineageDatasetKernelReadDiagnostic;
}

export interface WorkflowLineageDatasetKernelReadDiagnostic {
  kind: "workflow_lineage_dataset_kernel_read_diagnostic";
  datasetId: string;
  planId: string;
  status: string;
  recommendedAction: string;
  failedProofStep?: string;
  activeViewTransactionId?: string;
  ledgerTransactionId?: string;
}

export interface WorkflowLineageRelationshipHistoryResponse {
  ok: true;
  generatedAt: string;
  runtimeId: string;
  relationshipId: string;
  history: WorkflowLineageRelationshipHistoryItem[];
}

export interface WorkflowLineageSettingsSaveRequest {
  graph?: WorkflowLineageGraphState;
  expectedGraphRevision?: string;
  expectedNameRevision?: string;
  workflowName?: string;
  name?: string;
  actor?: string;
}
