import type {
ActionTypeDefinition
} from "#shared/actions";
import type {
PlatformAgentDraftRecord
} from "#shared/agents";
import type {
PlatformApplicationSummary
} from "#shared/applications";
import type { LogicFunctionDefinition } from "#shared/logic";
import type {
McpToolSurfaceRecord
} from "#shared/mcp";
import type {
PlatformModelAsset
} from "#shared/model-resources";
import type {
ModelStudioModelRecord,
ModelStudioModelVersionRecord,
ModelStudioTrainingJobRecord,
ModelStudioWorkspaceResponse
} from "#shared/models";
import type {
SqlStudioBuildRecord,
SqlStudioHistoryItem,
SqlStudioTable,
SqlStudioWorksheet
} from "#shared/sql-studio";

import {
PLATFORM_AGENT_LIST_ACTION_TYPES_TOOL_NAME,
PLATFORM_AGENT_LIST_AGENTS_TOOL_NAME,
PLATFORM_AGENT_LIST_ANALYSIS_TOOL_NAME,
PLATFORM_AGENT_LIST_APPLICATIONS_TOOL_NAME,
PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL_NAME,
PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL_NAME,
PLATFORM_AGENT_LIST_MCP_TOOLS_TOOL_NAME,
PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL_NAME,
PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL_NAME,
PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL_NAME,
PLATFORM_AGENT_LIST_WORKSHOP_TOOL_NAME
} from "./platform_agent_awareness_tool_names.js";

import type {
PlatformAgentAwarenessProjectSummary,
PlatformAgentAwarenessResourceTypeSummary
} from "./platform_agent_awareness_summary_types.js";

export interface PlatformAgentAwarenessAgentCatalogAgentSummary {
  agentId: string;
  name: string;
  description?: string;
  agentType: PlatformAgentDraftRecord["agentType"];
  status: PlatformAgentDraftRecord["status"];
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentDraftRecord["resourceType"];
  locationPath: string;
  model: string;
  version: number;
  updatedAt: string;
  updatedBy: string;
  toolCount: number;
  toolNames: string[];
  variableCount: number;
  objectSetCount: number;
  knowledgeSourceCount: number;
  publishedAt?: string;
  publishedBy?: string;
  publishedFunctionId?: string;
}

export interface PlatformAgentAwarenessAgentCatalogSummary {
  source: typeof PLATFORM_AGENT_LIST_AGENTS_TOOL_NAME;
  scope: "visible_projects";
  projectIds: string[];
  totalAgents: number;
  agentCount: number;
  publishedCount: number;
  draftCount: number;
  agents: PlatformAgentAwarenessAgentCatalogAgentSummary[];
}

export interface PlatformAgentAwarenessLogicParameterSummary {
  id: string;
  label: string;
  type: string;
  required: boolean;
  objectTypeId?: string;
}

export interface PlatformAgentAwarenessLogicFunctionSummary {
  functionId: string;
  title: string;
  description?: string;
  status: LogicFunctionDefinition["status"];
  version: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  inputCount: number;
  outputCount: number;
  inputs: PlatformAgentAwarenessLogicParameterSummary[];
  outputs: PlatformAgentAwarenessLogicParameterSummary[];
  objectTypeIds: string[];
  publicationSurfaces: string[];
  executionMode: LogicFunctionDefinition["execution"]["defaultMode"];
  reviewPolicy: LogicFunctionDefinition["execution"]["reviewPolicy"];
  toolNames: string[];
  actionTypeIds: string[];
  tags: string[];
  updatedAt: string;
}

export interface PlatformAgentAwarenessLogicFunctionCatalogSummary {
  source: typeof PLATFORM_AGENT_LIST_LOGIC_FUNCTIONS_TOOL_NAME;
  scope: "visible_projects";
  projectIds: string[];
  totalFunctions: number;
  functionCount: number;
  functions: PlatformAgentAwarenessLogicFunctionSummary[];
}

export interface PlatformAgentAwarenessApplicationSummary {
  applicationId: string;
  title: string;
  description: string;
  producer: PlatformApplicationSummary["producer"];
  producerAppId: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  status: PlatformApplicationSummary["status"];
  version: number;
  publishedAt: string;
  publishedBy: string;
  updatedAt?: string;
  sourceKind: PlatformApplicationSummary["source"]["kind"];
  sourceRoute: string;
  capabilityId: PlatformApplicationSummary["source"]["capabilityId"];
  objectTypeIds: string[];
  savedObjectSetIds: string[];
  actionTypeIds: string[];
  toolNames: string[];
  counts: PlatformApplicationSummary["counts"];
  assetReferenceCount: number;
  accessMode?: NonNullable<PlatformApplicationSummary["access"]>["mode"];
}

export interface PlatformAgentAwarenessApplicationCatalogSummary {
  source: typeof PLATFORM_AGENT_LIST_APPLICATIONS_TOOL_NAME;
  scope: "visible_projects";
  projectIds: string[];
  totalApplications: number;
  applicationCount: number;
  workshopCount: number;
  agentCount: number;
  workbenchCount: number;
  objectTypeCount: number;
  savedObjectSetCount: number;
  actionTypeCount: number;
  toolCount: number;
  variableCount: number;
  widgetCount: number;
  assetReferenceCount: number;
  producers: PlatformApplicationSummary["producer"][];
  diagnostics: string[];
  applications: PlatformAgentAwarenessApplicationSummary[];
}

export interface PlatformAgentAwarenessWorkshopDraftSummary {
  draftId: string;
  appId: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  title: string;
  purpose: string;
  version: number;
  updatedAt: string;
  savedBy: string;
  canvasSectionCount: number;
  objectVariableCount: number;
  dataSourceCount: number;
  widgetCount: number;
  widgetKinds: Record<string, number>;
  objectTypeIds: string[];
  savedObjectSetIds: string[];
  actionIds: string[];
}

export interface PlatformAgentAwarenessWorkshopPublishedSummary {
  draftId: string;
  appId: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  title: string;
  purpose: string;
  publishedAt: string;
  publishedBy: string;
  draftVersion: number;
  version: number;
  notes: string;
  approvalId?: string;
  shareMode?: string;
  shareMemberCount?: number;
  auditEventCount: number;
  versionHistoryCount: number;
  validationOk?: boolean;
  validationErrorCount: number;
  validationWarningCount: number;
  canvasSectionCount: number;
  objectVariableCount: number;
  dataSourceCount: number;
  widgetCount: number;
  widgetKinds: Record<string, number>;
  objectTypeIds: string[];
  savedObjectSetIds: string[];
  actionIds: string[];
}

export interface PlatformAgentAwarenessWorkshopCatalogSummary {
  source: typeof PLATFORM_AGENT_LIST_WORKSHOP_TOOL_NAME;
  scope: "visible_projects";
  projectIds: string[];
  draftCount: number;
  publishedCount: number;
  appCount: number;
  validationErrorCount: number;
  validationWarningCount: number;
  widgetCount: number;
  objectVariableCount: number;
  dataSourceCount: number;
  actionCount: number;
  savedObjectSetCount: number;
  widgetKinds: Record<string, number>;
  drafts: PlatformAgentAwarenessWorkshopDraftSummary[];
  published: PlatformAgentAwarenessWorkshopPublishedSummary[];
}

export interface PlatformAgentAwarenessAnalysisObjectMetricSummary {
  projectId?: string;
  objectTypeId: string;
  label: string;
  category?: string;
  propertyCount: number;
  linkCount: number;
  implementedLinkCount: number;
  sourceCount: number;
  sampleCount: number;
  dataSourceIds: string[];
  queryPatternIds: string[];
  scenarioIds: string[];
  linkTypeIds: string[];
  objectSet?: {
    savedObjectSetId?: string;
    sourceObjectSetId: string;
    total: number;
    membershipVersion: string;
    securityPolicyId?: string;
  };
}

export interface PlatformAgentAwarenessAnalysisRelationshipMetricSummary {
  projectId?: string;
  linkTypeId: string;
  label: string;
  fromObjectTypeId: string;
  toObjectTypeId: string;
  cardinality?: string;
  implemented: boolean;
  sampleCount: number;
  dataSourceIds: string[];
  queryPatternIds: string[];
  scenarioIds: string[];
}

export interface PlatformAgentAwarenessAnalysisScenarioMetricSummary {
  projectId?: string;
  scenarioId: string;
  title: string;
  status?: string;
  riskLevel?: string;
  writeCapable: boolean;
  primaryObjectTypeId?: string;
  objectTypeIds: string[];
  linkTypeIds: string[];
  actionTypeIds: string[];
}

export interface PlatformAgentAwarenessAnalysisWorkspaceSummary {
  projectId?: string;
  ontologyVersion: string;
  generatedAt: string;
  objectTypes: number;
  relationships: number;
  scenarios: number;
  savedObjectSets: number;
  totalSamples: number;
  warningCount: number;
}

export interface PlatformAgentAwarenessAnalysisCatalogSummary {
  source: typeof PLATFORM_AGENT_LIST_ANALYSIS_TOOL_NAME;
  scope: "visible_projects";
  projectIds: string[];
  workspaceCount: number;
  objectMetricCount: number;
  relationshipMetricCount: number;
  scenarioMetricCount: number;
  savedObjectSetCount: number;
  totalSamples: number;
  warningCount: number;
  workspaces: PlatformAgentAwarenessAnalysisWorkspaceSummary[];
  objects: PlatformAgentAwarenessAnalysisObjectMetricSummary[];
  relationships: PlatformAgentAwarenessAnalysisRelationshipMetricSummary[];
  scenarios: PlatformAgentAwarenessAnalysisScenarioMetricSummary[];
  warnings: string[];
}

export interface PlatformAgentAwarenessSqlStudioTableSummary {
  projectId?: string;
  tableId: string;
  name: string;
  folder: SqlStudioTable["folder"];
  path: string;
  rid: string;
  columnCount: number;
  rowCount: number;
  sizeLabel: string;
  updatedAt: string;
  inputs: string[];
  updatedVia?: string;
  columns: Array<{
    id: string;
    label: string;
    type: string;
  }>;
}

export interface PlatformAgentAwarenessSqlStudioWorksheetSummary {
  projectId?: string;
  worksheetId: string;
  name: string;
  scope: SqlStudioWorksheet["scope"];
  location: string;
  version: number;
  savedAt: string;
  sqlPreview: string;
}

export interface PlatformAgentAwarenessSqlStudioHistorySummary {
  projectId?: string;
  historyId: string;
  label: string;
  status: SqlStudioHistoryItem["status"];
  durationMs: number;
  startedAt: string;
  completedAt?: string;
  worksheetId?: string;
  sourceTableId?: string;
  resultTableId?: string;
  buildId?: string;
}

export interface PlatformAgentAwarenessSqlStudioBuildSummary {
  projectId?: string;
  buildId: string;
  datasetId: string;
  datasetName: string;
  status: SqlStudioBuildRecord["status"];
  durationMs: number;
  stageCount: number;
}

export interface PlatformAgentAwarenessSqlStudioWorkspaceSummary {
  projectId?: string;
  projectName: string;
  projectPath: string;
  owner: string;
  generatedAt: string;
  folderCount: number;
  tableCount: number;
  worksheetCount: number;
  historyCount: number;
  buildCount: number;
  lineageNodeCount: number;
  lineageEdgeCount: number;
}

export interface PlatformAgentAwarenessSqlStudioCatalogSummary {
  source: typeof PLATFORM_AGENT_LIST_SQL_STUDIO_TOOL_NAME;
  scope: "visible_projects";
  projectIds: string[];
  workspaceCount: number;
  tableCount: number;
  rawTableCount: number;
  analyticsTableCount: number;
  worksheetCount: number;
  historyCount: number;
  buildCount: number;
  lineageNodeCount: number;
  lineageEdgeCount: number;
  workspaces: PlatformAgentAwarenessSqlStudioWorkspaceSummary[];
  tables: PlatformAgentAwarenessSqlStudioTableSummary[];
  worksheets: PlatformAgentAwarenessSqlStudioWorksheetSummary[];
  history: PlatformAgentAwarenessSqlStudioHistorySummary[];
  builds: PlatformAgentAwarenessSqlStudioBuildSummary[];
  lineage: {
    nodes: Array<{ projectId?: string; id: string; label: string; kind: string }>;
    edges: Array<{ projectId?: string; id: string; from: string; to: string }>;
  };
}

export interface PlatformAgentAwarenessModelStudioMetricSummary {
  id: string;
  label: string;
  value: number;
  unit?: string;
  direction?: string;
}

export interface PlatformAgentAwarenessModelStudioWorkspaceSummary {
  projectId?: string;
  generatedAt: string;
  runtimeStatus: ModelStudioWorkspaceResponse["runtime"]["status"];
  runtimeEndpoint?: string;
  runtimeIsolation: ModelStudioWorkspaceResponse["runtime"]["isolation"];
  defaultFrameworks: ModelStudioWorkspaceResponse["runtime"]["defaultFrameworks"];
  artifactRoot: string;
  runtimeDiagnosticCount: number;
  models: number;
  publishedModels: number;
  trainingJobs: number;
  runningJobs: number;
  failedJobs: number;
  nextActionCount: number;
}

export interface PlatformAgentAwarenessModelStudioModelSummary {
  projectId?: string;
  modelId: string;
  name: string;
  description?: string;
  status: ModelStudioModelRecord["status"];
  taskType: ModelStudioModelRecord["taskType"];
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  resourceId?: string;
  resourceName?: string;
  latestVersionId?: string;
  latestVersionStatus?: ModelStudioModelVersionRecord["status"];
  latestFramework?: ModelStudioModelVersionRecord["framework"];
  versionCount: number;
  consumerCount: number;
  consumerKinds: string[];
  latestMetrics: PlatformAgentAwarenessModelStudioMetricSummary[];
}

export interface PlatformAgentAwarenessModelStudioVersionSummary {
  projectId?: string;
  modelId: string;
  modelName: string;
  versionId: string;
  status: ModelStudioModelVersionRecord["status"];
  framework: ModelStudioModelVersionRecord["framework"];
  createdAt: string;
  createdBy: string;
  adapterKind: ModelStudioModelVersionRecord["adapter"]["kind"];
  adapterEntrypoint: string;
  inputFieldCount: number;
  outputFieldCount: number;
  metrics: PlatformAgentAwarenessModelStudioMetricSummary[];
  trainingJobId?: string;
}

export interface PlatformAgentAwarenessModelStudioTrainingJobSummary {
  projectId?: string;
  jobId: string;
  name: string;
  status: ModelStudioTrainingJobRecord["status"];
  taskType: ModelStudioTrainingJobRecord["taskType"];
  framework: ModelStudioTrainingJobRecord["framework"];
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  resourceId?: string;
  resourceName?: string;
  inputDatasetId: string;
  inputDatasetName: string;
  inputDatasetProjectId?: string;
  inputRowCount?: number;
  targetColumn: string;
  featureCount: number;
  trainSplit: number;
  validationSplit: number;
  metrics: PlatformAgentAwarenessModelStudioMetricSummary[];
  outputModelId?: string;
  outputVersionId?: string;
  runtimeJobRef?: string;
  runtimeArtifactUri?: string;
  diagnosticCount: number;
}

export interface PlatformAgentAwarenessModelStudioCatalogSummary {
  source: typeof PLATFORM_AGENT_LIST_MODEL_STUDIO_TOOL_NAME;
  scope: "visible_projects";
  projectIds: string[];
  workspaceCount: number;
  modelCount: number;
  publishedModelCount: number;
  versionCount: number;
  trainingJobCount: number;
  runningJobCount: number;
  failedJobCount: number;
  runtimeConfiguredCount: number;
  workspaces: PlatformAgentAwarenessModelStudioWorkspaceSummary[];
  models: PlatformAgentAwarenessModelStudioModelSummary[];
  versions: PlatformAgentAwarenessModelStudioVersionSummary[];
  trainingJobs: PlatformAgentAwarenessModelStudioTrainingJobSummary[];
  nextActions: string[];
}

export interface PlatformAgentAwarenessModelAssetSummary {
  assetId: string;
  displayName: string;
  kind: PlatformModelAsset["kind"];
  provider: PlatformModelAsset["provider"];
  providerModel: string;
  capabilities: PlatformModelAsset["capabilities"];
  status: PlatformModelAsset["status"];
  scope: PlatformModelAsset["scope"];
  experimental: boolean;
  endpointIds: string[];
  bindingIds: string[];
  vectorIndexIds: string[];
  updatedAt: string;
}

export interface PlatformAgentAwarenessModelEndpointSummary {
  endpointId: string;
  assetId: string;
  protocol: string;
  provider: string;
  authMode: string;
  apiBase?: string;
  apiPath?: string;
  requestFormat?: string;
  credentialRefCount: number;
  status: string;
}

export interface PlatformAgentAwarenessModelBindingSummary {
  bindingId: string;
  capability: string;
  assetId: string;
  endpointId: string;
  default: boolean;
  scope: PlatformModelAsset["scope"];
}

export interface PlatformAgentAwarenessVectorIndexSummary {
  indexId: string;
  displayName: string;
  embeddingAssetId: string;
  embeddingEndpointId: string;
  vectorStore: string;
  collectionName: string;
  dimension?: number;
  distanceMetric?: string;
  scope: PlatformModelAsset["scope"];
}

export interface PlatformAgentAwarenessModelResourceCatalogSummary {
  source: typeof PLATFORM_AGENT_LIST_MODEL_RESOURCES_TOOL_NAME;
  scope: "platform";
  assetCount: number;
  endpointCount: number;
  bindingCount: number;
  vectorIndexCount: number;
  objectProjectionRecordCount: number;
  chatModelCount: number;
  embeddingModelCount: number;
  enabledModelCount: number;
  defaultBindingCount: number;
  providers: string[];
  assets: PlatformAgentAwarenessModelAssetSummary[];
  endpoints: PlatformAgentAwarenessModelEndpointSummary[];
  bindings: PlatformAgentAwarenessModelBindingSummary[];
  vectorIndexes: PlatformAgentAwarenessVectorIndexSummary[];
}

export interface PlatformAgentAwarenessActionTypeSummary {
  actionTypeId: string;
  title: string;
  description?: string;
  operation: string;
  objectTypeIds: string[];
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  parameterCount: number;
  requiredParameters: string[];
  effectKinds: string[];
  executionMode: ActionTypeDefinition["executionMode"];
  executorSupported: boolean;
  approvalRequired: boolean;
  roleProtected: boolean;
  markingProtected: boolean;
  riskLevel: ActionTypeDefinition["riskLevel"];
}

export interface PlatformAgentAwarenessActionTypeCatalogSummary {
  source: typeof PLATFORM_AGENT_LIST_ACTION_TYPES_TOOL_NAME;
  scope: "visible_projects";
  projectIds: string[];
  totalActionTypes: number;
  actionTypeCount: number;
  approvalRequiredCount: number;
  executorV0SupportedCount: number;
  blockedCount: number;
  roleProtectedCount: number;
  markingProtectedCount: number;
  actionTypes: PlatformAgentAwarenessActionTypeSummary[];
}

export interface PlatformAgentAwarenessMcpToolSummary {
  toolId: string;
  name: string;
  title: string;
  kind: McpToolSurfaceRecord["kind"];
  sourceKind: McpToolSurfaceRecord["source"]["kind"];
  sourceId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  permission: McpToolSurfaceRecord["governance"]["permission"];
  approvalRequired: boolean;
  destructive: boolean;
  inputCount: number;
  outputCount: number;
  objectTypeIds: string[];
  endpointPaths: string[];
}

export interface PlatformAgentAwarenessMcpToolCatalogSummary {
  source: typeof PLATFORM_AGENT_LIST_MCP_TOOLS_TOOL_NAME;
  scope: "visible_projects";
  projectIds: string[];
  totalTools: number;
  toolCount: number;
  ontologyObjectQueryCount: number;
  ontologyActionCount: number;
  logicFunctionCount: number;
  agentFunctionCount: number;
  runtimeToolCount: number;
  readOnlyCount: number;
  writeCapableCount: number;
  tools: PlatformAgentAwarenessMcpToolSummary[];
}

export interface PlatformAgentAwarenessAssetGraphKindCount {
  kind: string;
  count: number;
}

export interface PlatformAgentAwarenessAssetGraphNodeSummary {
  id: string;
  kind: string;
  sourceId: string;
  label: string;
  source: string;
  status?: string;
  route?: string;
  visibility?: string;
}

export interface PlatformAgentAwarenessAssetGraphEdgeSummary {
  id: string;
  from: string;
  to: string;
  kind: string;
  source: string;
  label?: string;
  required?: boolean;
}

export interface PlatformAgentAwarenessAssetGraphSummary {
  source: typeof PLATFORM_AGENT_LIST_ASSET_GRAPH_TOOL_NAME;
  scope: "visible_projects";
  projectIds: string[];
  runtimeId: string;
  nodeCount: number;
  edgeCount: number;
  validationOk: boolean;
  validationErrorCount: number;
  validationWarningCount: number;
  visibilityMode?: string;
  hiddenNodeCount?: number;
  hiddenEdgeCount?: number;
  topNodeKinds: PlatformAgentAwarenessAssetGraphKindCount[];
  topEdgeKinds: PlatformAgentAwarenessAssetGraphKindCount[];
  nodes: PlatformAgentAwarenessAssetGraphNodeSummary[];
  edges: PlatformAgentAwarenessAssetGraphEdgeSummary[];
  diagnostics: string[];
}

export interface PlatformAgentAwarenessAccountSummary {
  visibleProjectCount: number;
  projects: PlatformAgentAwarenessProjectSummary[];
  resourceTypeCatalog?: PlatformAgentAwarenessResourceTypeSummary[];
}
