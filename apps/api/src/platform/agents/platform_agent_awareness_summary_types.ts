import type {
PlatformAgentDraftRecord,
PlatformAgentJobStatus
} from "#shared/agents";
import type {
CodeBuildRecord,
CodeChangeSummary,
CodeCheck,
CodeRepository
} from "#shared/code";
import type {
FoundryConfigDraftKind,
FoundryConfigDraftStatus,
FoundryConfigOntologyOverlayApprovalRecord,
FoundryConfigWorkspaceResponse
} from "#shared/foundry-config";
import type {
ResourceManagementAipUsageSummary,
ResourceManagementResourceQueueSummary
} from "#shared/resource-management";

import {
PLATFORM_AGENT_LIST_CODE_TOOL_NAME,
PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL_NAME,
PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL_NAME,
PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL_NAME,
PLATFORM_AGENT_LIST_PIPELINES_TOOL_NAME,
PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME,
PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME
} from "./platform_agent_awareness_tool_names.js";

export interface PlatformAgentAwarenessIdentity {
  userId?: string;
  username?: string;
  displayName?: string;
  organizationId?: string;
  spaceId?: string;
  teamId?: string;
  teamIds?: string[];
}

export interface PlatformAgentAwarenessResourceSummary {
  resourceId: string;
  name: string;
  kind: string;
  resourceType: string;
  status: string;
  section?: string;
  tags?: string[];
  fileCount?: number;
  fileNames?: string[];
}

export interface PlatformAgentAwarenessResourceTypeCount {
  resourceType: string;
  count: number;
  sections?: string[];
  statuses?: string[];
}

export interface PlatformAgentAwarenessProjectSummary {
  projectId: string;
  name?: string;
  description?: string;
  portfolio?: string;
  role?: string;
  status?: string;
  tags?: string[];
  currentAgentResourceId?: string;
  currentAgentResourceName?: string;
  totalResources?: number;
  resourceTypes?: PlatformAgentAwarenessResourceTypeCount[];
  resources?: PlatformAgentAwarenessResourceSummary[];
}

export interface PlatformAgentAwarenessResourceTypeSummary {
  id: string;
  category: string;
  createMode: string;
  resourceKind?: string;
  section?: string;
  keywords?: string[];
}

export interface PlatformAgentAwarenessObjectProviderSummary {
  providerId: string;
  objectTypeId: string;
  dataSourceId: string;
  mode: string;
  primaryKey: string;
  displayField: string;
  linkCount: number;
}

export interface PlatformAgentAwarenessObjectProviderCatalogSummary {
  source: typeof PLATFORM_AGENT_LIST_OBJECT_PROVIDERS_TOOL_NAME;
  scope: "visible_projects";
  projectIds: string[];
  providerCount: number;
  objectTypeCount: number;
  dataSourceCount: number;
  linkCount: number;
  modes: Record<string, number>;
  providers: PlatformAgentAwarenessObjectProviderSummary[];
}

export interface PlatformAgentAwarenessSearchResult {
  id: string;
  kind: string;
  title: string;
  context?: string;
  score?: number;
  text?: string;
}

export interface PlatformAgentAwarenessSearchPreview {
  label: string;
  query: string;
  scope: "account" | "current_project";
  results: PlatformAgentAwarenessSearchResult[];
}

export interface PlatformAgentAwarenessGlobalIndexGroup {
  kind: string;
  count: number;
  results: PlatformAgentAwarenessSearchResult[];
}

export interface PlatformAgentAwarenessGlobalIndex {
  source: typeof PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME;
  scope: "account";
  resultCount: number;
  groups: PlatformAgentAwarenessGlobalIndexGroup[];
}

export interface PlatformAgentAwarenessLongTurnMemoryDatasetSummary {
  datasetId: string;
  title: string;
  documents: number;
  chunks: number;
  embedded: number;
  updatedAt: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  indexId?: string;
}

export interface PlatformAgentAwarenessLongTurnMemorySummary {
  source: typeof PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL_NAME;
  scope: "visible_projects";
  projectIds: string[];
  datasetCount: number;
  chunkCount: number;
  datasets: PlatformAgentAwarenessLongTurnMemoryDatasetSummary[];
}

export interface PlatformAgentAwarenessDataConnectionSourceSummary {
  id: string;
  name: string;
  kind: string;
  status: string;
  runtime: string;
  system: string;
  authMode: string;
  healthStatus?: string;
  capabilities: string[];
  syncIds: string[];
  agentIds: string[];
  webhookIds: string[];
}

export interface PlatformAgentAwarenessDataConnectionSyncSummary {
  id: string;
  sourceId: string;
  name: string;
  mode: string;
  status: string;
  target: string;
  schedule: string;
  blockers: string[];
}

export interface PlatformAgentAwarenessDataConnectionCatalogSummary {
  source: typeof PLATFORM_AGENT_LIST_DATA_CONNECTIONS_TOOL_NAME;
  scope: "visible_projects";
  projectIds: string[];
  registryCount: number;
  sourceCount: number;
  sourceInstanceCount: number;
  syncCount: number;
  agentCount: number;
  webhookCount: number;
  readyCount: number;
  partialCount: number;
  blockedCount: number;
  plannedCount: number;
  configurationConfigured: boolean;
  configurationModes: string[];
  validationOk: boolean;
  credentialStorage: string;
  writebackPolicy: string;
  sources: PlatformAgentAwarenessDataConnectionSourceSummary[];
  syncs: PlatformAgentAwarenessDataConnectionSyncSummary[];
  gaps: string[];
  nextActions: string[];
}

export interface PlatformAgentAwarenessPipelineGraphNodeSummary {
  id: string;
  kind: string;
  label: string;
  status: string;
  sourceId?: string;
  syncId?: string;
  target?: string;
  confidence: string;
}

export interface PlatformAgentAwarenessPipelineGraphEdgeSummary {
  id: string;
  from: string;
  to: string;
  status: string;
  relationType: string;
  confidence: string;
}

export interface PlatformAgentAwarenessPipelineGraphSummary {
  projectId?: string;
  nodeCount: number;
  edgeCount: number;
  sources: number;
  syncs: number;
  outputs: number;
  joins: number;
  trainedModels: number;
  nodes: PlatformAgentAwarenessPipelineGraphNodeSummary[];
  edges: PlatformAgentAwarenessPipelineGraphEdgeSummary[];
  outputTargets: string[];
  diagnostics: string[];
}

export interface PlatformAgentAwarenessPipelineCatalogSummary {
  source: typeof PLATFORM_AGENT_LIST_PIPELINES_TOOL_NAME;
  scope: "visible_projects";
  projectIds: string[];
  graphCount: number;
  nodeCount: number;
  edgeCount: number;
  sourceCount: number;
  syncCount: number;
  outputCount: number;
  joinCount: number;
  trainedModelCount: number;
  graphs: PlatformAgentAwarenessPipelineGraphSummary[];
}

export interface PlatformAgentAwarenessFoundryConfigDraftSummary {
  draftId: string;
  kind: FoundryConfigDraftKind;
  title: string;
  status: FoundryConfigDraftStatus;
  revision?: number;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  updatedAt: string;
  createdBy: string;
  validationOk?: boolean;
  validationErrors: number;
  validationWarnings: number;
  reviewRequested: boolean;
  reviewChangeTicket?: string;
  publishedAt?: string;
  publishedVersion?: string;
}

export interface PlatformAgentAwarenessFoundryConfigWorkspaceSummary {
  projectId?: string;
  draftCount: number;
  summary: FoundryConfigWorkspaceResponse["summary"];
  latestPublishedVersion?: string;
  latestPublishedAt?: string;
  capabilities: string[];
  nextActions: string[];
}

export interface PlatformAgentAwarenessFoundryConfigApprovalSummary {
  approvalId: string;
  status: FoundryConfigOntologyOverlayApprovalRecord["status"];
  approvedAt: string;
  approvedBy: string;
  changeTicket?: string;
  artifactId: string;
  digestVerified: boolean;
  signatureVerified: boolean;
  overlays: number;
  importedAt?: string;
  imported?: number;
  warnings: string[];
}

export interface PlatformAgentAwarenessFoundryConfigCatalogSummary {
  source: typeof PLATFORM_AGENT_LIST_FOUNDRY_CONFIG_TOOL_NAME;
  scope: "visible_projects";
  projectIds: string[];
  workspaceCount: number;
  draftCount: number;
  draftStatusCounts: Record<FoundryConfigDraftStatus, number>;
  draftKindCounts: Record<FoundryConfigDraftKind, number>;
  validationErrorCount: number;
  validationWarningCount: number;
  reviewRequestedCount: number;
  approvalCount: number;
  importedApprovalCount: number;
  workspaces: PlatformAgentAwarenessFoundryConfigWorkspaceSummary[];
  drafts: PlatformAgentAwarenessFoundryConfigDraftSummary[];
  approvals: PlatformAgentAwarenessFoundryConfigApprovalSummary[];
  nextActions: string[];
}

export interface PlatformAgentAwarenessCodeBranchSummary {
  name: string;
  current: boolean;
  protected: boolean;
  ahead: number;
  behind: number;
  lastCommitAt?: string;
}

export interface PlatformAgentAwarenessCodeCheckSummary {
  checkId: string;
  name: string;
  status: CodeCheck["status"];
  category: CodeCheck["category"];
  target: string;
  errors: number;
  warnings: number;
}

export interface PlatformAgentAwarenessCodeBuildSummary {
  buildId: string;
  status: CodeBuildRecord["status"];
  branch: string;
  requestedAt: string;
  requestedBy: string;
  errors: number;
  warnings: number;
}

export interface PlatformAgentAwarenessCodeRepositorySummary {
  repoId: string;
  name: string;
  branch: string;
  kind?: CodeRepository["kind"];
  status?: CodeRepository["status"];
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  languages: string[];
  updatedAt: string;
  branchCount: number;
  checkCount: number;
  failingCheckCount: number;
  buildCount: number;
  failedBuildCount: number;
  changedFileCount: number;
  dirty: boolean;
  lineageNodeCount: number;
  lineageEdgeCount: number;
  transformCount: number;
  diagnosticCount: number;
  branches: PlatformAgentAwarenessCodeBranchSummary[];
  checks: PlatformAgentAwarenessCodeCheckSummary[];
  builds: PlatformAgentAwarenessCodeBuildSummary[];
  changedFiles: Array<{
    path: string;
    status: CodeChangeSummary["files"][number]["status"];
    language: string;
  }>;
  transforms: Array<{
    transformId: string;
    name: string;
    path: string;
    inputs: string[];
    outputs: string[];
  }>;
}

export interface PlatformAgentAwarenessCodeCatalogSummary {
  source: typeof PLATFORM_AGENT_LIST_CODE_TOOL_NAME;
  scope: "visible_projects";
  projectIds: string[];
  repositoryCount: number;
  branchCount: number;
  checkCount: number;
  failingCheckCount: number;
  buildCount: number;
  failedBuildCount: number;
  changedFileCount: number;
  dirtyRepositoryCount: number;
  lineageNodeCount: number;
  lineageEdgeCount: number;
  transformCount: number;
  diagnosticCount: number;
  repositories: PlatformAgentAwarenessCodeRepositorySummary[];
}

export interface PlatformAgentAwarenessWorkflowLineageResourceSummary {
  id: string;
  name: string;
  kind: string;
  status: string;
  change: string;
  summary: string;
}

export interface PlatformAgentAwarenessWorkflowLineageRelationshipSummary {
  id: string;
  from: string;
  to: string;
  relationType: string;
  label?: string;
  branchState?: string;
}

export interface PlatformAgentAwarenessWorkflowLineageSummary {
  scope: "current_project";
  workflowName: string;
  nodeCount: number;
  edgeCount: number;
  relationshipCount: number;
  changedCount: number;
  blockedCount: number;
  partialCount: number;
  branchResources: PlatformAgentAwarenessWorkflowLineageResourceSummary[];
  relationships: PlatformAgentAwarenessWorkflowLineageRelationshipSummary[];
  diagnostics?: string[];
}

export interface PlatformAgentAwarenessResourceManagementModelSummary {
  modelId: string;
  label: string;
  requests: number;
  totalTokens: number;
  rateLimitHits: number;
}

export interface PlatformAgentAwarenessResourceManagementUsageRecordSummary {
  usageId: string;
  recordedAt: string;
  projectId: string;
  modelId: string;
  requests: number;
  totalTokens: number;
  rateLimitHits: number;
  resourceId?: string;
  resourceType?: string;
  userId?: string;
}

export interface PlatformAgentAwarenessResourceManagementQueueSummary {
  queueId: string;
  name: string;
  type: string;
  limit: number;
  used: number;
  queued: number;
  utilization: number;
  defaultQueue: boolean;
  projectIds: string[];
  computeGroup?: string;
}

export interface PlatformAgentAwarenessResourceManagementSummary {
  scope: "visible_projects";
  projectIds: string[];
  aipUsage: {
    status: ResourceManagementAipUsageSummary["status"];
    requests: number;
    totalTokens: number;
    rateLimitHits: number;
    projectCount: number;
    resourceCount: number;
    userCount: number;
    modelCount: number;
    topModels: PlatformAgentAwarenessResourceManagementModelSummary[];
    recentRecords: PlatformAgentAwarenessResourceManagementUsageRecordSummary[];
  };
  resourceQueues: {
    status: ResourceManagementResourceQueueSummary["status"];
    queueCount: number;
    totalQueueCount: number;
    queues: PlatformAgentAwarenessResourceManagementQueueSummary[];
  };
}

export interface PlatformAgentAwarenessResourceFileRecordSummary {
  fileId: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  createdAt: string;
  createdBy: string;
  mimeType?: string;
}

export interface PlatformAgentAwarenessResourceFileResourceSummary {
  projectId: string;
  resourceId: string;
  resourceName: string;
  resourceType: string;
  totalFiles: number;
  files: PlatformAgentAwarenessResourceFileRecordSummary[];
}

export interface PlatformAgentAwarenessResourceFilesSummary {
  scope: "visible_resources";
  scannedResourceCount: number;
  resourceCount: number;
  totalFileCount: number;
  resources: PlatformAgentAwarenessResourceFileResourceSummary[];
}

export interface PlatformAgentAwarenessRuntimeRunSummary {
  runId: string;
  status: string;
  createdAt: string;
  model: string;
  provider?: string;
  providerCalls?: number;
  totalTokens?: number;
  estimatedCostUsd?: number;
  toolCallCount: number;
}

export interface PlatformAgentAwarenessRuntimeJobSummary {
  jobId: string;
  jobType: string;
  status: PlatformAgentJobStatus;
  queuedAt: string;
  updatedAt: string;
  priority: number;
  attempts: number;
  maxAttempts: number;
  trigger?: string;
  stage?: string;
  currentStepId?: string;
  harnessRunId?: string;
  runId?: string;
  error?: string;
}

export interface PlatformAgentAwarenessRuntimeHarnessSuiteSummary {
  suiteId: string;
  name: string;
  status: string;
  updatedAt: string;
  caseCount: number;
  scheduled: boolean;
  nextRunAt?: string;
  lastJobId?: string;
  lastHarnessStatus?: string;
}

export interface PlatformAgentAwarenessRuntimeHarnessRunSummary {
  harnessRunId: string;
  status: string;
  createdAt: string;
  total: number;
  passed: number;
  failed: number;
  providerCalls?: number;
  totalTokens?: number;
  estimatedCostUsd?: number;
}

export interface PlatformAgentAwarenessRuntimeStateSummary {
  scope: "current_agent";
  agentId: string;
  status: PlatformAgentDraftRecord["status"];
  version: number;
  model: string;
  publishedAt?: string;
  publishedBy?: string;
  publishedFunctionId?: string;
  toolCount: number;
  knowledgeSourceCount: number;
  objectSetCount: number;
  recentRuns: {
    total: number;
    runs: PlatformAgentAwarenessRuntimeRunSummary[];
  };
  jobs: {
    total: number;
    queued: number;
    running: number;
    completed: number;
    failed: number;
    canceled: number;
    jobs: PlatformAgentAwarenessRuntimeJobSummary[];
  };
  harness: {
    suiteTotal: number;
    activeSuites: number;
    scheduledSuites: number;
    suites: PlatformAgentAwarenessRuntimeHarnessSuiteSummary[];
    runTotal: number;
    recentRuns: PlatformAgentAwarenessRuntimeHarnessRunSummary[];
  };
  providerUsage?: {
    status: string;
    provider: string;
    model: string;
    windowCount: number;
    maxUsageRatio: number;
    limitingReason?: string;
  };
  runtimeBudgetPolicy?: {
    configured: boolean;
    hasDefaultBudget: boolean;
    hasMaximumBudget: boolean;
    updatedAt?: string;
    updatedBy?: string;
  };
}

export * from "./platform_agent_awareness_product_summary_types.js";
