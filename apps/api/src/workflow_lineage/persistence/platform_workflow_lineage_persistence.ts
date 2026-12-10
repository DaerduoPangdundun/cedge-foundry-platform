import type {
  WorkflowLineageRelationships,
  WorkflowLineageSettings,
  WorkflowLineageRelationshipHistoryItem,
  WorkflowLineageRelationshipRecord
} from "#shared/workflow-lineage";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { WorkflowLineageStorageScope } from "./workflow_lineage_scope.js";
import type { PlatformMaterializationJobCompleteOperation } from "../../core/persistence/platform_materialization_persistence.js";

export interface PlatformWorkflowLineageRelationshipState {
  version: 1;
  runtimeId: string;
  organizationId?: string;
  spaceId?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  relationshipId: string;
  state: "active" | "deleted";
  relationship?: WorkflowLineageRelationshipRecord;
  updatedAt: string;
  updatedBy?: string;
  deletedAt?: string;
}

export interface PlatformWorkflowLineageRemovedEdgeState {
  version: 1;
  runtimeId: string;
  organizationId?: string;
  spaceId?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  edgeId: string;
  state: "active" | "inactive";
  updatedAt: string;
  updatedBy?: string;
}

export interface PlatformWorkflowLineageSettingsRecord extends WorkflowLineageSettings {
  version: 1;
  runtimeId: string;
  organizationId?: string;
  spaceId?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
}

export interface PlatformWorkflowLineageRelationshipsSnapshot extends WorkflowLineageRelationships {
  version: 1;
  runtimeId: string;
  organizationId?: string;
  spaceId?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
}

export interface WorkflowLineageSettingsUpsertOperation extends PlatformTenantScope {
  kind: "workflow-lineage.settings.upsert";
  namespace: string;
  settings: PlatformWorkflowLineageSettingsRecord;
}

export interface WorkflowLineageRelationshipsSnapshotUpsertOperation extends PlatformTenantScope {
  kind: "workflow-lineage.relationships.upsert";
  namespace: string;
  snapshot: PlatformWorkflowLineageRelationshipsSnapshot;
  /** Opaque row version observed by the reader. Null requires a first insert. */
  expectedSnapshotVersion?: string | null;
}

export interface PlatformWorkflowLineageStatePageCursor {
  updatedAt: string;
  id: string;
}

export interface PlatformWorkflowLineageStatePageOptions {
  limit?: number;
  cursor?: PlatformWorkflowLineageStatePageCursor;
}

export interface PlatformWorkflowLineageRelationshipStatePage {
  states: PlatformWorkflowLineageRelationshipState[];
  nextCursor?: PlatformWorkflowLineageStatePageCursor;
}

export interface PlatformWorkflowLineageRemovedEdgeStatePage {
  states: PlatformWorkflowLineageRemovedEdgeState[];
  nextCursor?: PlatformWorkflowLineageStatePageCursor;
}

export interface PlatformWorkflowLineageOverlayCompactionOptions {
  updatedAtThrough: string;
  expectedSnapshotVersion?: string;
  limit?: number;
  audit: {
    runtimeId: string;
    compactedAt: string;
    compactedBy: string;
  };
  prepareCompletion?: (result: PlatformWorkflowLineageOverlayCompactionResult) => PlatformMaterializationJobCompleteOperation;
}

export interface PlatformWorkflowLineageOverlayCompactionResult {
  relationshipRowsDeleted: number;
  removedEdgeRowsDeleted: number;
  updatedAtThrough: string;
}

export interface PlatformWorkflowLineagePersistence {
  withRelationshipReadSnapshot?<T>(tenantScope: PlatformTenantScope, read: () => Promise<T>): Promise<T>;
  getSettings(
    namespace: string,
    runtimeId: string,
    tenantScope?: PlatformTenantScope
  ): Promise<PlatformWorkflowLineageSettingsRecord | null>;
  getRelationshipsSnapshot(
    namespace: string,
    runtimeId: string,
    tenantScope?: PlatformTenantScope
  ): Promise<PlatformWorkflowLineageRelationshipsSnapshot | null>;
  getRelationshipsSnapshotHead?(
    namespace: string,
    runtimeId: string,
    tenantScope?: PlatformTenantScope
  ): Promise<{ snapshot: PlatformWorkflowLineageRelationshipsSnapshot | null; version: string | null }>;
  getRelationshipState?(
    namespace: string,
    runtimeId: string,
    relationshipId: string,
    tenantScope?: PlatformTenantScope
  ): Promise<PlatformWorkflowLineageRelationshipState | null>;
  listCompactedRelationshipStates?(
    namespace: string,
    runtimeId: string,
    tenantScope: PlatformTenantScope,
    filters: { from?: string; to?: string; relationType?: string; limit: number }
  ): Promise<PlatformWorkflowLineageRelationshipState[]>;
  listRelationshipStates(
    namespace: string,
    runtimeId: string,
    tenantScope?: PlatformTenantScope,
    limit?: number
  ): Promise<PlatformWorkflowLineageRelationshipState[]>;
  listRemovedEdgeStates(
    namespace: string,
    runtimeId: string,
    tenantScope?: PlatformTenantScope,
    limit?: number
  ): Promise<PlatformWorkflowLineageRemovedEdgeState[]>;
  listRelationshipStatesPage?(
    namespace: string,
    runtimeId: string,
    tenantScope?: PlatformTenantScope,
    options?: PlatformWorkflowLineageStatePageOptions
  ): Promise<PlatformWorkflowLineageRelationshipStatePage>;
  listRemovedEdgeStatesPage?(
    namespace: string,
    runtimeId: string,
    tenantScope?: PlatformTenantScope,
    options?: PlatformWorkflowLineageStatePageOptions
  ): Promise<PlatformWorkflowLineageRemovedEdgeStatePage>;
  compactRelationshipOverlays?(
    namespace: string,
    runtimeId: string,
    tenantScope: WorkflowLineageStorageScope,
    options: PlatformWorkflowLineageOverlayCompactionOptions
  ): Promise<PlatformWorkflowLineageOverlayCompactionResult>;
  listRelationshipHistory(
    namespace: string,
    runtimeId: string,
    relationshipId: string,
    tenantScope?: PlatformTenantScope,
    limit?: number
  ): Promise<WorkflowLineageRelationshipHistoryItem[]>;
}
