import type { PlatformPersistenceStatus } from "./platform_persistence_primitives.js";
import type { PlatformPersistenceScaleEvidenceStatus } from "./platform_persistence_scale_evidence.js";
import type { PlatformPersistenceAdvisoryLockSummary } from "./platform_persistence_advisory_lock.js";

export interface PlatformPersistenceHealthResponse {
  ok: boolean;
  status: PlatformPersistenceStatus;
}

export interface PlatformPersistenceRecordUsage {
  namespace: string;
  area: string;
  recordType: string;
  records: number;
  latestUpdatedAt?: string;
}

export interface PlatformPersistenceValueUsage {
  namespace: string;
  area: string;
  values: number;
  latestUpdatedAt?: string;
}

export interface PlatformPersistenceEventUsage {
  namespace: string;
  area: string;
  eventType: string;
  events: number;
  latestCreatedAt?: string;
}

export interface PlatformPersistenceAssetGraphUsage {
  namespace: string;
  runtimeId: string;
  snapshots: number;
  nodes: number;
  edges: number;
  latestSnapshotId?: string;
  latestPersistedAt?: string;
}

export interface PlatformPersistenceWorkflowLineageUsage {
  namespace: string;
  runtimeId: string;
  relationshipRows: number;
  activeRelationships: number;
  deletedRelationships: number;
  removedEdgeRows: number;
  activeRemovedEdges: number;
  latestUpdatedAt?: string;
}

export interface PlatformPersistenceOntologyDefinitionUsage {
  namespace: string;
  status: string;
  definitionType: string;
  definitions: number;
  latestPublishedAt?: string;
}

export interface PlatformPersistenceProjectResourceUsage {
  namespace: string;
  projectId: string;
  resourceType: string;
  status: string;
  resources: number;
  latestUpdatedAt?: string;
}

export interface PlatformPersistenceLogicDraftUsage {
  namespace: string;
  projectId?: string;
  status: string;
  drafts: number;
  latestUpdatedAt?: string;
}

export interface PlatformPersistenceProjectResourceFileUsage {
  namespace: string;
  files: number;
  bytes: number;
  latestCreatedAt?: string;
}

export interface PlatformPersistenceSchemaBaselineLifecycleModule {
  version: string;
  filename: string;
  checksum: string;
  lifecycle: "active" | "retired" | "unregistered";
  health: "ready" | "drift";
  databaseStatus: string;
  appliedAt?: string;
  completedAt?: string;
  retiredAt?: string;
  reason?: string;
}

export interface PlatformPersistenceSchemaBaselineLifecycle {
  status: "ready" | "drift";
  activeModules: number;
  retiredModules: number;
  retiredInDatabase: number;
  unregisteredModules: number;
  driftedModules: number;
  modules: PlatformPersistenceSchemaBaselineLifecycleModule[];
}

export interface PlatformPersistenceSummaryResponse {
  ok: boolean;
  generatedAt: string;
  status: PlatformPersistenceStatus;
  totals: {
    records: number;
    values: number;
    events: number;
    schemaBaselineModules: number;
    assetGraphSnapshots: number;
    assetGraphNodes: number;
    assetGraphEdges: number;
    workflowLineageRelationshipRows: number;
    workflowLineageRemovedEdgeRows: number;
    ontologyDefinitions: number;
    projectResources: number;
    logicDrafts: number;
    projectResourceFiles: number;
    projectResourceFileBytes: number;
  };
  records: PlatformPersistenceRecordUsage[];
  values: PlatformPersistenceValueUsage[];
  events: PlatformPersistenceEventUsage[];
  assetGraphs: PlatformPersistenceAssetGraphUsage[];
  workflowLineage: PlatformPersistenceWorkflowLineageUsage[];
  ontologyDefinitions: PlatformPersistenceOntologyDefinitionUsage[];
  projectResources: PlatformPersistenceProjectResourceUsage[];
  logicDrafts: PlatformPersistenceLogicDraftUsage[];
  projectResourceFiles: PlatformPersistenceProjectResourceFileUsage[];
  schemaBaseline: string[];
  schemaBaselineLifecycle?: PlatformPersistenceSchemaBaselineLifecycle;
  scaleEvidence?: PlatformPersistenceScaleEvidenceStatus;
  advisoryLocks?: PlatformPersistenceAdvisoryLockSummary;
  connectionPool?: {
    scope: "process";
    max: number;
    total: number;
    idle: number;
    waiting: number;
    connectionTimeoutMs: number;
    configurationSource: "default" | "environment" | "mixed";
  };
}
