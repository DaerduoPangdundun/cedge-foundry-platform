import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelProjectionPublishReceipt,
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import type {
  WorkflowLineageRelationshipDeleteRequest,
  WorkflowLineageRelationshipHistoryResponse,
  WorkflowLineageRelationshipMutation,
  WorkflowLineageRelationshipQuery,
  WorkflowLineageRelationshipsResponse,
  WorkflowLineageResponse,
  WorkflowLineageRunHistoryQuery,
  WorkflowLineageRunHistoryResponse,
  WorkflowLineageSecurityAnalysisResponse,
  WorkflowLineageSecurityPrincipal,
  WorkflowLineageSettingsResponse,
  WorkflowLineageSettingsSaveRequest
} from "#shared/workflow-lineage";
import type { PlatformMaterializationJobCompleteOperation } from "../core/persistence/platform_materialization_persistence.js";
import type { PlatformProjectContextFilters } from "../platform/projects/access/project_context_filtering.js";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";

export interface PlatformWorkflowLineageUser {
  userId: string;
  username: string;
  displayName?: string;
  roles?: string[];
  permissions: string[];
}

export interface PlatformWorkflowLineageMutationContext {
  locale: string;
  scope?: PlatformProjectContextFilters & PlatformTenantScope;
  actor?: string;
  user?: PlatformWorkflowLineageUser;
}

export interface PlatformWorkflowLineageProjectionRebuildResult {
  ok: true;
  kind: "workflow_lineage_projection_rebuild";
  generatedAt: string;
  runtimeId: string;
  storageRuntimeId: string;
  snapshotId: string;
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
  activeView: PlatformDatasetKernelActiveView;
  relationshipCount: number;
  removedEdgeCount: number;
  updatedAt: string;
  updatedBy?: string;
}

export interface PlatformWorkflowLineageProjectionCompactResult {
  ok: true;
  kind: "workflow_lineage_projection_compaction";
  generatedAt: string;
  runtimeId: string;
  storageRuntimeId: string;
  snapshotId: string;
  relationshipRowsDeleted: number;
  removedEdgeRowsDeleted: number;
  updatedAtThrough: string;
}

export interface PlatformWorkflowLineageProjectionRebuildOptions {
  actor?: string;
  prepareCompletion?: (result: Omit<PlatformWorkflowLineageProjectionRebuildResult, "publishReceipt" | "activeView">) =>
    PlatformMaterializationJobCompleteOperation;
}

export interface PlatformWorkflowLineageProjectionCompactOptions {
  actor?: string;
  limit?: number;
  prepareCompletion?: (result: PlatformWorkflowLineageProjectionCompactResult) => PlatformMaterializationJobCompleteOperation;
}

export type PlatformWorkflowLineageReadScope = PlatformProjectContextFilters & PlatformTenantScope & {
  actor?: string;
  canViewActionType?: (actionTypeId: string) => boolean;
};

export interface PlatformWorkflowLineageService {
  lineage(locale: string, scope?: PlatformWorkflowLineageReadScope, artifactResourceId?: string): Promise<WorkflowLineageResponse>;
  runHistory?(
    query?: WorkflowLineageRunHistoryQuery,
    scope?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<WorkflowLineageRunHistoryResponse>;
  settings?(
    locale: string,
    scope?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<WorkflowLineageSettingsResponse>;
  securityAnalysis?(
    locale: string,
    principal: WorkflowLineageSecurityPrincipal,
    scope?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<WorkflowLineageSecurityAnalysisResponse>;
  relationshipHistory(
    relationshipId: string,
    limit?: number,
    scope?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<WorkflowLineageRelationshipHistoryResponse>;
  relationships(
    query?: WorkflowLineageRelationshipQuery,
    scope?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<WorkflowLineageRelationshipsResponse>;
  saveSettings(
    request: WorkflowLineageSettingsSaveRequest,
    user?: PlatformWorkflowLineageUser,
    scope?: PlatformProjectContextFilters & PlatformTenantScope,
    locale?: string
  ): Promise<WorkflowLineageSettingsResponse>;
  upsertRelationship(
    request: WorkflowLineageRelationshipMutation,
    context: PlatformWorkflowLineageMutationContext
  ): Promise<WorkflowLineageRelationshipsResponse>;
  deleteRelationship(
    relationshipId: string,
    request: WorkflowLineageRelationshipDeleteRequest,
    context: PlatformWorkflowLineageMutationContext
  ): Promise<WorkflowLineageRelationshipsResponse>;
  rebuildProjection?(
    scope?: PlatformProjectContextFilters & PlatformTenantScope,
    options?: PlatformWorkflowLineageProjectionRebuildOptions
  ): Promise<PlatformWorkflowLineageProjectionRebuildResult>;
  compactProjection?(
    scope?: PlatformProjectContextFilters & PlatformTenantScope,
    options?: PlatformWorkflowLineageProjectionCompactOptions
  ): Promise<PlatformWorkflowLineageProjectionCompactResult>;
}
