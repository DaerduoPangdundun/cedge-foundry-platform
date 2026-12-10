import {registerProjectReadConnectionService} from "./access/platform_project_read_connection.js";
import {createProjectCommandPorts} from "./commands/platform_project_command_service.js";
import {registerProjectAuthorityMetadataService, assertProjectAuthorityMetadataAccess} from "./access/platform_project_authority_metadata_snapshot.js";
import { assertProjectLifecycleOperation, guardPlatformProjectLifecycle } from "./lifecycle/platform_project_lifecycle.js";
import { createHash, randomUUID } from "node:crypto";
import {createPlatformProjectRecord} from './model/platform_project_creation.js';
import { validateProjectResourceParentFolder } from "./resources/platform_project_resource_hierarchy.js";
import { projectResourceReadExclusions } from "./resources/platform_project_resource_read_access.js";
import { withProjectResourceMutationLock } from "./resources/platform_project_resource_mutation_lock.js";
import { platformGeneratedJoinTableContract } from "../../ontology/maintenance/platform_ontology_generated_join_table_maintenance.js";
import { readGeneratedJoinEdgeSnapshot } from "../../ontology/storage/platform_ontology_generated_join_edge_snapshot.js";
import { AGENT_LIFECYCLE_RESOURCE_RENAME } from "./platform_project_contract.js";
import {
  createProjectResourceUpdatePreparer,
  projectResourceUpdateOperations,
  type PreparedProjectResourceUpdate
} from "./resources/platform_project_resource_updates.js";
import {
  CODE_REPOSITORY_RESOURCE_TYPE,
  DATA_PIPELINE_RESOURCE_TYPE,
  MODEL_RESOURCE_TYPE,
  MODEL_TRAINING_JOB_RESOURCE_TYPE,
  RUNTIME_NOTEPAD_RESOURCE_TYPE,
  SQL_STUDIO_PROJECT,
  type PlatformProjectDefinition
} from "#shared";
import {
  INTERNAL_PLATFORM_PROJECT_DEFINITION,
  isInternalPlatformProjectId
} from "./lifecycle/platform_project_infrastructure.js";
import type {
  PlatformProjectCreateRequest,
  PlatformProjectListResponse,
  PlatformProjectMemberDeleteRequest,
  PlatformProjectMemberListResponse,
  PlatformProjectMemberRecord,
  PlatformProjectMemberUpdateRequest,
  PlatformProjectOntologyResourceAccessPolicy,
  PlatformProjectOntologyResourceAccessPolicyResult,
  PlatformProjectOntologyResourceAccessUpdateRequest,
  PlatformProjectOntologyResourceKind,
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectResourceAction,
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceFileCompactionResponse,
  PlatformProjectResourceFileContentResponse,
  PlatformProjectResourceFileBranchCreateRequest,
  PlatformProjectResourceFileBranchListResponse,
  PlatformProjectResourceFileBranchResponse,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceFileResponse,
  PlatformProjectResourceKind,
  PlatformProjectResourceListResponse,
  PlatformProjectResourcePlacement,
  PlatformProjectResourceRecord,
  PlatformProjectResourceReleaseExecutionRecord,
  PlatformProjectResourceReleaseTransactionRecord,
  PlatformProjectResourceResponse,
  PlatformProjectResourceStatus,
  PlatformProjectResourceTypeActions,
  PlatformProjectResourceTypeDescriptor,
  PlatformProjectResourceTypeListResponse,
  PlatformProjectResourceUpdateRequest,
  PlatformProjectResponse,
  PlatformProjectUpdateRequest,
  PlatformProjectRole,
  PlatformProjectService,
  PlatformProjectStatus
} from "./platform_project_contract.js";
import {
  boundedProjectResourceFileListLimit,
  decodeProjectResourceFileBranchCursor,
  decodeProjectResourceFileCursor,
  decodeProjectResourceFileTransactionCursor,
  normalizeProjectResourceFileFallbackBranchNames,
  normalizeProjectResourceFileBranchName
} from "./files/platform_project_resource_file_persistence.js";
import {
  decodeProjectCursor,
  encodeProjectCursor,
  decodeProjectResourceCursor,
  encodeProjectResourceCursor,
  projectIsAfterCursor,
  projectResourceIsAfterCursor,
  type PlatformProjectCursor,
  type PlatformProjectOntologyResourceAccessStoredPolicy,
  type PlatformProjectOntologyResourceAccessTarget,
  type PlatformProjectResourceCursor
} from "./resources/platform_project_resource_persistence.js";
import {
  applyResourceUpdate,
  applyProjectUpdate,
  applyProjectMemberRemoval,
  applyProjectMemberUpdate,
  assertProjectMemberManagementPermission,
  assertProjectResourcePermission,
  assertSafeId,
  boundedLimit,
  buildResourceRecord,
  normalizeProjectMembers,
  normalizeProjectOntologyResourceAccess,
  normalizeProjectRole,
  normalizeResourceStatus,
  normalizeStatus,
  nowIso,
  projectActor,
  projectAccessPrincipalIds,
  projectHasMemberPrincipal,
  projectListResponse,
  projectMemberListResponse,
  projectPrincipalRole,
  projectResponse,
  resourceFileDeleteProjectionPlan,
  resourceFileReplaceProjectionPlan,
  resourceListResponse,
  resourceResponse,
  resourceWriteResponse,
  resourceTypeListResponse,
  textValue,
  withoutInlineResourceFiles,
  withoutResourceFileReferences
} from "./model/platform_project_model.js";
import { PlatformProjectError } from "./model/platform_project_errors.js";
import { freeApplicationPublicationRequiresManagement } from "./resources/platform_free_application_publication_guard.js";
import {
  assertProjectAccessElevation,
  projectAccessAuditEvidence,
  projectAccessIsElevated
} from "./access/platform_project_access_elevation.js";
import { createPlatformProjectResourceFileService } from "./files/platform_project_resource_file_service.js";
import {
  bindPipelineDatasetManifest,
  PIPELINE_DATASET_OUTPUT_COMMIT,
  pipelineDatasetOutputReceiptOperation
} from "./files/platform_project_pipeline_dataset_output.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformPersistenceTransaction } from "../../core/persistence/platform_persistence_primitives.js";
import {
  executePlatformDatasetKernelReadPlan,
  planPlatformDatasetKernelGovernedActiveViewRead,
  type PlatformDatasetKernelReadPlanResult
} from "../../core/persistence/platform_dataset_kernel_read_planner.js";
import {
  platformDatasetKernelProjectionPublishReceiptFromActiveView
} from "../../core/persistence/platform_dataset_kernel_projection_receipt.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import {
  PlatformPersistenceConflictError,
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformSavedObjectSetCursor } from "../objects/index/platform_object_index_persistence.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../tenancy/platform_tenant_scope.js";

const PROJECT_LIST_PAGE_LIMIT = 500;

function ontologyResourceAccessTargetKey(target: PlatformProjectOntologyResourceAccessTarget): string {
  return `${target.resourceKind}:${target.resourceId.trim().toLowerCase()}`;
}

function ontologyResourceAccessPolicyFromProject(
  project: PlatformProjectRecord,
  target: PlatformProjectOntologyResourceAccessTarget
): PlatformProjectOntologyResourceAccessPolicy {
  return project.ontologyResourceAccess?.find((candidate) =>
    ontologyResourceAccessTargetKey(candidate) === ontologyResourceAccessTargetKey(target)
  ) ?? {
    resourceKind: target.resourceKind,
    resourceId: target.resourceId,
    inheritance: "project",
    grants: []
  };
}

function projectWithNormalizedOntologyResourceAccess(
  project: PlatformProjectRecord,
  normalized: PlatformProjectOntologyResourceAccessStoredPolicy[]
): PlatformProjectRecord {
  if (!normalized.length) return project;
  const replacements = new Map(normalized.map((stored) => [
    ontologyResourceAccessTargetKey(stored.policy),
    stored.policy
  ]));
  const retained = (project.ontologyResourceAccess ?? []).filter((policy) =>
    !replacements.has(ontologyResourceAccessTargetKey(policy))
  );
  return { ...project, ontologyResourceAccess: [...retained, ...replacements.values()] };
}

function projectRecordWithEffectiveAccess(
  project: PlatformProjectRecord,
  options: PlatformProjectAccessOptions
): PlatformProjectRecord {
  const actor = textValue(options.actor);
  const actorGroups = options.actorGroups ?? [];
  if (!actor && !actorGroups.length) return project;
  const principal = { actor, groups: actorGroups };
  const principalIds = projectAccessPrincipalIds(principal);
  const role = projectPrincipalRole(project, principal);
  const matchedMemberPrincipalIds = project.members
    .filter((member) => principalIds.has(member.principalId) || principalIds.has(member.principalId.toLowerCase()))
    .map((member) => member.principalId);
  const platformPermission = Boolean(assertProjectAccessElevation(options));
  const publicRead = isBuiltInResourceProject(project.projectId);
  return {
    ...project,
    effectiveAccess: {
      role,
      source: platformPermission ? "platform_permission" : role ? "membership" : "public_read",
      matchedMemberPrincipalIds,
      canReadResources: platformPermission || Boolean(role) || publicRead,
      canWriteResources: platformPermission || role === "owner" || role === "member",
      canManageProject: platformPermission || role === "owner",
      canManageMembers: !isBuiltInResourceProject(project.projectId)
        && (platformPermission || role === "owner")
    }
  };
}

function compareProjectListRecords(left: PlatformProjectRecord, right: PlatformProjectRecord): number {
  return right.updatedAt.localeCompare(left.updatedAt) || right.projectId.localeCompare(left.projectId);
}

export { PlatformProjectError } from "./model/platform_project_errors.js";
export type {
  PlatformProjectCreateRequest,
  PlatformProjectListResponse,
  PlatformProjectMemberDeleteRequest,
  PlatformProjectMemberListResponse,
  PlatformProjectMemberRecord,
  PlatformProjectMemberUpdateRequest,
  PlatformProjectRecord,
  PlatformProjectResourceAction,
  PlatformProjectResourceCreateMode,
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceFileCompactionResponse,
  PlatformProjectResourceFileBranchCreateRequest,
  PlatformProjectResourceFileBranchListResponse,
  PlatformProjectResourceFileBranchRecord,
  PlatformProjectResourceFileBranchResponse,
  PlatformProjectResourceFileContentResponse,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceFileResponse,
  PlatformProjectResourceKind,
  PlatformProjectResourceListResponse,
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse,
  PlatformProjectResourceStatus,
  PlatformProjectResourceTypeActions,
  PlatformProjectResourceTypeCategory,
  PlatformProjectResourceTypeDescriptor,
  PlatformProjectResourceTypeListResponse,
  PlatformProjectResourceUpdateRequest,
  PlatformProjectResponse,
  PlatformProjectUpdateRequest,
  PlatformProjectRole,
  PlatformProjectService,
  PlatformProjectStatus
} from "./platform_project_contract.js";

import {
  PROJECTS_AREA,
  assertResourceProjectPermission,
  assertResourceProjectReadPermission,
  isBuiltInResourceProject,
  boundedProjectResourceSearchTotalLimit,
  builtInProjectResourceRecords as sharedBuiltInProjectResourceRecords,
  confirmedProjectResourceFileProjectionPublish,
  convergeBuiltInProjectCatalog,
  isUserVisibleProject,
  listAllResourceFileRecords,
  listPersistedResourceRecords,
  mergeBuiltInProjects,
  mergeProjectResources,
  normalizedProjectSearchProjectIds,
  projectNamespace,
  projectResourceFileDeleteTransactionId,
  projectResourceFileSnapshotTransactionId,
  projectTenant,
  projectVisibleToActor,
  readManageableProjectForMembers,
  readManageableProjectForUpdate,
  readProjectRecord,
  readResourceRecord as readPersistedOrBuiltInResourceRecord,
  requireProjectPersistence,
  requireProjectResourcePersistence,
  deletedProjectResourceRecord,
  resourceDeleteOperations,
  resourceTombstoneDeleteOperations,
  resourceFileCount,
  resourceMatchesSearchQuery,
  resourceWriteOperations,
  searchPersistedResourceRecords,
  writeProjectRecord,
  writeResourceRecord,
  writeResourceRecordWithDatasetKernelProjection
} from "./model/platform_projects_helpers.js";
import { DEFAULT_PROJECT_RESOURCE_TYPES } from "./resources/platform_project_resource_types.js";
import { createProjectMapCopy } from "./resources/platform_project_map_copy.js";
import { assertMarketplaceProjectMutationAllowed } from "./resources/platform_project_marketplace_lock.js";
export { DEFAULT_PROJECT_RESOURCE_TYPES } from "./resources/platform_project_resource_types.js";
export { convergeBuiltInProjectCatalog };

const SQL_STUDIO_PROJECT_LOCATION = `/${SQL_STUDIO_PROJECT.projectName}`;

function projectResourceVisibleForStatus(
  resource: PlatformProjectResourceRecord,
  status: PlatformProjectResourceStatus | null
): boolean {
  if (resource.status === "deleted") return false;
  return status ? resource.status === status : resource.status !== "archived";
}

function normalizedResourcePlacement(value: unknown): PlatformProjectResourcePlacement | null {
  const placement = textValue(value);
  if (!placement) return null;
  if (placement === "files" || placement === "autosaved" || placement === "reference") return placement;
  throw new PlatformProjectError("invalid project resource placement", 400);
}

function normalizedResourceReferenceKind(value: unknown): "file" | "external" | null {
  const kind = textValue(value);
  if (!kind) return null;
  if (kind === "file" || kind === "external") return kind;
  throw new PlatformProjectError("invalid project resource reference kind", 400);
}

function projectResourceVisibleForPlacement(
  resource: PlatformProjectResourceRecord,
  placement: PlatformProjectResourcePlacement | null,
  referenceKind: "file" | "external" | null
): boolean {
  const resourcePlacement = resource.placement ?? "files";
  if (placement && resourcePlacement !== placement) return false;
  if (referenceKind && (resourcePlacement !== "reference" || resource.reference?.kind !== referenceKind)) return false;
  return true;
}

function builtInProjectResourceIdSet(projectId: string): Set<string> {
  return new Set(builtInProjectResourceRecords(projectId).map((resource) => resource.resourceId));
}

function projectResourceVisibleForAccess(
  resource: PlatformProjectResourceRecord,
  options: PlatformProjectAccessOptions,
  builtInResourceIds: Set<string> = builtInProjectResourceIdSet(resource.projectId)
): boolean {
  if (!isBuiltInResourceProject(resource.projectId)) return true;
  if (builtInResourceIds.has(resource.resourceId)) return true;
  return projectAccessIsElevated(options, "resource.read", {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceType: resource.resourceType
  });
}

function assertProjectResourceVisibleForAccess(
  resource: PlatformProjectResourceRecord,
  options: PlatformProjectAccessOptions
): void {
  if (!projectResourceVisibleForAccess(resource, options)) {
    throw new PlatformProjectError("resource not found", 404);
  }
}

function projectFileReferenceResourceId(sourceProjectId: string, sourceResourceId: string): string {
  const digest = createHash("sha256")
    .update(`${sourceProjectId}\u0000${sourceResourceId}`)
    .digest("hex")
    .slice(0, 32);
  return `project-file-reference-${digest}`;
}

function projectResourceReferenceCreateRequest(
  request: PlatformProjectResourceCreateRequest & PlatformProjectAccessOptions
): PlatformProjectResourceCreateRequest & PlatformProjectAccessOptions {
  const reference = request.reference;
  if (
    request.placement !== "reference"
    || !reference
    || typeof reference !== "object"
    || Array.isArray(reference)
    || (reference as { kind?: unknown }).kind !== "file"
  ) {
    return request;
  }
  return {
    ...request,
    kind: "file",
    resourceType: "file",
    sourceUrl: undefined,
    files: undefined,
    fileNames: undefined,
    fileCount: undefined,
    metadata: undefined
  };
}

async function convergeProjectResourceReference(
  appRoot: string,
  destinationProjectId: string,
  resource: PlatformProjectResourceRecord,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceRecord> {
  if (resource.placement !== "reference" || !resource.reference) return resource;
  if (resource.reference.kind === "external") {
    if (!projectAccessIsElevated(options, "resource.write", {
      projectId: destinationProjectId,
      resourceId: resource.resourceId,
      resourceType: resource.resourceType
    })) {
      throw new PlatformProjectError("external project references are managed by platform applications", 403);
    }
    return resource;
  }

  const sourceProjectId = resource.reference.projectId;
  const sourceResourceId = resource.reference.resourceId;
  if (sourceProjectId === destinationProjectId) {
    throw new PlatformProjectError("project file reference source must be outside the destination project", 400);
  }
  if (!projectAccessIsElevated(options, "resource.read", {
    projectId: sourceProjectId,
    resourceId: sourceResourceId
  })) {
    await assertResourceProjectReadPermission(
      appRoot,
      sourceProjectId,
      options.actor,
      options.actorGroups,
      storage,
      persistence,
      options,
      sourceResourceId
    );
  }
  const source = await readResourceRecord(
    appRoot,
    sourceProjectId,
    sourceResourceId,
    storage,
    persistence,
    options
  );
  if (!source || source.status === "archived" || source.status === "deleted") {
    throw new PlatformProjectError("referenced project resource not found", 404);
  }
  if (source.kind === "folder" || source.placement === "reference") {
    throw new PlatformProjectError("project references must target a source file", 400);
  }
  const referenceResourceId = projectFileReferenceResourceId(sourceProjectId, sourceResourceId);
  const existing = await readResourceRecord(
    appRoot,
    destinationProjectId,
    referenceResourceId,
    storage,
    persistence,
    options
  );
  if (existing) {
    throw new PlatformProjectError("project file reference already exists", 409);
  }
  return {
    resourceId: referenceResourceId,
    projectId: destinationProjectId,
    name: source.name,
    kind: source.kind,
    resourceType: source.resourceType,
    status: "active",
    icon: source.icon,
    createdAt: resource.createdAt,
    createdBy: resource.createdBy,
    updatedAt: resource.updatedAt,
    updatedBy: resource.updatedBy,
    tags: source.tags,
    placement: "reference",
    reference: resource.reference,
    ...(source.section ? { section: source.section } : {}),
    ...(source.sourceUrl ? { sourceUrl: source.sourceUrl } : {})
  };
}

function sqlStudioProjectResourceRecord(input: {
  resourceId: string;
  name: string;
  kind?: PlatformProjectResourceKind;
  parentFolderId?: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  views?: number;
}): PlatformProjectResourceRecord {
  return {
    resourceId: input.resourceId,
    projectId: SQL_STUDIO_PROJECT.projectId,
    name: input.name,
    kind: input.kind ?? "folder",
    resourceType: input.kind === "file" ? "dataset" : "folder",
    status: "active",
    icon: input.kind === "file" ? "panel-table" : "folder-close",
    createdAt: input.createdAt,
    createdBy: input.createdBy,
    updatedAt: input.updatedAt,
    updatedBy: input.updatedBy,
    tags: [],
    metadata: {
      path: `${SQL_STUDIO_PROJECT_LOCATION}/${input.parentFolderId ? `${input.parentFolderId}/` : ""}${input.name}`,
      ...(input.parentFolderId ? { parentFolderId: input.parentFolderId } : {}),
      ...(typeof input.views === "number" ? { views: input.views } : {})
    }
  };
}

function builtInProjectResourceRecords(projectId: string): PlatformProjectResourceRecord[] {
  if (projectId === SQL_STUDIO_PROJECT.projectId) {
    return [
      sqlStudioProjectResourceRecord({
        resourceId: "j79-b6c2-f852825f41e7",
        name: "analytics_tables",
        createdAt: "2026-04-27T13:04:00.000Z",
        createdBy: "Platform sample data",
        updatedAt: "2026-04-29T13:31:50.000Z",
        updatedBy: "Platform",
        views: 4
      }),
      sqlStudioProjectResourceRecord({
        resourceId: "raw_data",
        name: "raw_data",
        createdAt: "2026-04-27T13:04:00.000Z",
        createdBy: "Platform sample data",
        updatedAt: "2026-04-27T13:04:33.000Z",
        updatedBy: "Platform sample data",
        views: 4
      }),
      ...[
        ["raw_data.clients", "clients", "2026-04-27T12:29:55.000Z"],
        ["raw_data.contracts", "contracts", "2026-04-27T12:29:54.000Z"],
        ["raw_data.employees", "employees", "2026-04-27T12:29:54.000Z"],
        ["raw_data.franchisees", "franchisees", "2026-04-27T12:29:54.000Z"],
        ["raw_data.incidents", "incidents", "2026-04-27T12:29:56.000Z"],
        ["raw_data.inspections", "inspections", "2026-04-27T12:30:02.000Z"],
        ["raw_data.service_visits", "service_visits", "2026-04-27T12:30:02.000Z"],
        ["raw_data.simulation_metadata", "simulation_metadata", "2026-04-27T12:30:02.000Z"]
      ].map(([resourceId, name, updatedAt]) => sqlStudioProjectResourceRecord({
        resourceId,
        name,
        kind: "file",
        parentFolderId: "raw_data",
        createdAt: updatedAt,
        createdBy: "Platform sample data",
        updatedAt,
        updatedBy: "Platform sample data"
      }))
    ];
  }
  return sharedBuiltInProjectResourceRecords(projectId);
}

async function listPersistedBuiltInResourceTombstones(
  persistenceService: PlatformPersistenceService,
  builtInResources: PlatformProjectResourceRecord[],
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope
): Promise<PlatformProjectResourceRecord[]> {
  if (!builtInResources.length) return [];
  const projectPersistence = requireProjectResourcePersistence(persistenceService);
  const namespace = projectNamespace(storage);
  const resources = await Promise.all(builtInResources.map((resource) =>
    projectPersistence.getResource(namespace, resource.projectId, resource.resourceId, tenant)
  ));
  return resources.filter((resource): resource is PlatformProjectResourceRecord => resource?.status === "deleted");
}

function readResourceRecord(
  appRoot: string,
  projectId: string,
  resourceId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: PlatformProjectAccessOptions = {}
): Promise<PlatformProjectResourceRecord | null> {
  return readPersistedOrBuiltInResourceRecord(
    appRoot,
    projectId,
    resourceId,
    storage,
    persistence,
    tenantScope,
    builtInProjectResourceRecords
  );
}

function assertValidResourceParentFolder(
  appRoot: string,
  resource: PlatformProjectResourceRecord,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: PlatformProjectAccessOptions,
  plannedResources?: ReadonlyMap<string, PlatformProjectResourceRecord>
): Promise<void> {
  return validateProjectResourceParentFolder(resource, async (parentFolderId) =>
    plannedResources?.get(parentFolderId)
    ?? readResourceRecord(appRoot, resource.projectId, parentFolderId, storage, persistence, options)
  );
}

function projectResourceReleaseExecutionStream(projectId: string): string {
  return `project-resource-releases:${projectId}`;
}

function projectResourceReleaseExecutionOperation(
  execution: PlatformProjectResourceReleaseExecutionRecord,
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope
): PlatformPersistenceWriteOperation {
  const transaction: PlatformPersistenceTransaction<PlatformProjectResourceReleaseExecutionRecord> = {
    namespace: projectNamespace(storage),
    area: PROJECTS_AREA,
    ...tenant,
    transactionId: execution.transactionId,
    stream: projectResourceReleaseExecutionStream(execution.projectId),
    transactionType: "UPDATE",
    subjectId: execution.releaseId,
    payload: execution,
    createdAt: execution.completedAt,
    createdBy: execution.actor
  };
  return { kind: "transaction.append", transaction };
}

function projectResourceReleaseExecutionValue(
  value: unknown,
  sequence?: number
): PlatformProjectResourceReleaseExecutionRecord | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const transactionId = textValue(record.transactionId);
  const releaseId = textValue(record.releaseId);
  const projectId = textValue(record.projectId);
  const action = record.action === "publish" || record.action === "rollback" ? record.action : null;
  const outcome = record.outcome === "committed" || record.outcome === "conflict" || record.outcome === "failed" ? record.outcome : null;
  const actor = textValue(record.actor);
  const approvalId = textValue(record.approvalId);
  const startedAt = textValue(record.startedAt);
  const completedAt = textValue(record.completedAt);
  const resourceIds = Array.isArray(record.resourceIds)
    ? record.resourceIds.map(textValue).filter((candidate): candidate is string => Boolean(candidate))
    : [];
  if (!transactionId || !releaseId || !projectId || !action || !outcome || record.mode !== "atomic"
    || !actor || !approvalId || !startedAt || !completedAt
    || typeof record.resourceCount !== "number" || typeof record.operationCount !== "number") {
    return null;
  }
  return {
    transactionId,
    releaseId,
    projectId,
    action,
    outcome,
    mode: "atomic",
    actor,
    approvalId,
    resourceIds,
    resourceCount: record.resourceCount,
    operationCount: record.operationCount,
    startedAt,
    completedAt,
    ...(Array.isArray(record.issues) ? { issues: record.issues as PlatformProjectResourceReleaseExecutionRecord["issues"] } : {}),
    ...(textValue(record.error) ? { error: textValue(record.error) } : {}),
    ...(typeof sequence === "number" ? { sequence } : {})
  };
}

function assertProjectResourceRenameAllowed(
  resource: PlatformProjectResourceRecord,
  request: PlatformProjectResourceUpdateRequest
): void {
  if (resource.resourceType === "runtime-agent" && request.name !== undefined && request.name.trim() !== resource.name) {
    throw new PlatformProjectError("runtime-agent names must be changed through the Agent lifecycle service", 409);
  }
}

export function createPlatformProjectService(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
): PlatformProjectService {
  const assertFreeApplicationPublicationAuthority = async (
    existing: PlatformProjectResourceRecord | null,
    next: PlatformProjectResourceRecord,
    request: PlatformProjectAccessOptions
  ): Promise<void> => {
    if (!freeApplicationPublicationRequiresManagement(existing, next)) return;
    await readManageableProjectForUpdate(
      appRoot, next.projectId, projectActor(request.actor), request.actorGroups,
      projectAccessIsElevated(request, "project.manage", { projectId: next.projectId }),
      storage, persistence, request
    );
  };
  const prepareResourceUpdate = createProjectResourceUpdatePreparer({
    appRoot,
    storage,
    persistence,
    readResource: (projectId, resourceId, options) => readResourceRecord(appRoot, projectId, resourceId, storage, persistence, options),
    assertRenameAllowed: assertProjectResourceRenameAllowed,
    assertPublicationAuthority: assertFreeApplicationPublicationAuthority
  });
  const normalizedOntologyResourceAccess = async (
    projectId: string,
    targets: readonly PlatformProjectOntologyResourceAccessTarget[],
    options: PlatformProjectAccessOptions
  ): Promise<PlatformProjectOntologyResourceAccessStoredPolicy[] | null> => {
    const persistenceService = requireProjectPersistence(persistence);
    const projectPersistence = requireProjectResourcePersistence(persistenceService);
    if (!projectPersistence.supportsOntologyResourceAccessPolicies
      || !projectPersistence.getOntologyResourceAccessPolicies
      || !await projectPersistence.supportsOntologyResourceAccessPolicies()) {
      return null;
    }
    try {
      return await projectPersistence.getOntologyResourceAccessPolicies(
        projectNamespace(storage),
        projectId,
        targets,
        projectTenant(options)
      );
    } catch (error) {
      rethrowConfiguredPersistenceError(persistenceService, error, "Read Ontology resource access policies");
      throw error;
    }
  };
  const service: PlatformProjectService = {
    copyMapResource: createProjectMapCopy(appRoot, storage, persistence, () => service),
    ...createProjectCommandPorts(appRoot,storage,persistence),
    listProjects: async (options = {}) => {
      const limit = boundedLimit(options.limit);
      const status = normalizeStatus(options.status);
      const cursorText = textValue(options.cursor);
      let cursor: PlatformProjectCursor | undefined;
      if (cursorText) {
        try {
          cursor = decodeProjectCursor(cursorText);
        } catch {
          throw new PlatformProjectError("invalid project cursor", 400);
        }
      }
      const actor = textValue(options.actor);
      const actorGroups = options.actorGroups ?? [];
      const unrestricted = projectAccessIsElevated(options, "project.read");
      const tenant = projectTenant(options);
      const projectsById = new Map<string, PlatformProjectRecord>();
      const seenCursors = new Set<string>();
      let persistenceCursor = cursorText;
      const persistenceService = requireProjectPersistence(persistence);
      const projectPersistence = requireProjectResourcePersistence(persistenceService);
      do {
        let page: PlatformProjectRecord[];
        try {
          page = await projectPersistence.listProjects(projectNamespace(storage), {
            status,
            limit: PROJECT_LIST_PAGE_LIMIT,
            ...(persistenceCursor ? { cursor: persistenceCursor } : {})
          }, tenant);
        } catch (error) {
          rethrowConfiguredPersistenceError(persistenceService, error, "List platform projects");
          throw error;
        }
        for (const project of mergeBuiltInProjects(page)
          .filter(isUserVisibleProject)
          .filter((project) => unrestricted || projectVisibleToActor(project, actor, actorGroups))
          .filter((project) => status ? project.status === status : project.status !== "archived")
          .filter((project) => !cursor || projectIsAfterCursor(project, cursor))
        ) {
          projectsById.set(project.projectId, project);
        }
        const orderedCandidates = Array.from(projectsById.values()).sort(compareProjectListRecords);
        const pageCutoff = orderedCandidates.length > limit ? orderedCandidates[limit - 1] : undefined;
        const lastPersistedProject = page[page.length - 1];
        const scannedPastPageCutoff = pageCutoff && lastPersistedProject
          ? compareProjectListRecords(lastPersistedProject, pageCutoff) >= 0
          : false;
        if ((orderedCandidates.length > limit && scannedPastPageCutoff) || page.length < PROJECT_LIST_PAGE_LIMIT) {
          persistenceCursor = undefined;
        } else {
          const nextCursor = page.at(-1) ? encodeProjectCursor(page[page.length - 1]) : undefined;
          if (!nextCursor) {
            persistenceCursor = undefined;
          } else if (seenCursors.has(nextCursor)) {
            throw new Error("project catalog pagination cursor did not advance");
          } else {
            seenCursors.add(nextCursor);
            persistenceCursor = nextCursor;
          }
        }
      } while (persistenceCursor);
      const orderedProjects = Array.from(projectsById.values())
        .filter(isUserVisibleProject)
        .filter((project) => unrestricted || projectVisibleToActor(project, actor, actorGroups))
        .filter((project) => status ? project.status === status : project.status !== "archived")
        .sort(compareProjectListRecords)
        .slice(0, limit + 1);
      const pageProjects = orderedProjects.slice(0, limit);
      const lastProject = pageProjects[pageProjects.length - 1];
      return projectListResponse(pageProjects.map((project) => projectRecordWithEffectiveAccess(project, options)), { limit,
        ...(orderedProjects.length > limit && lastProject ? { nextCursor: encodeProjectCursor(lastProject) } : {})
      });
    },
    getProject: async (projectId, options = {}) => {
      assertProjectAuthorityMetadataAccess(projectId, options);
      const project = await readProjectRecord(appRoot, projectId, storage, persistence, options);
      assertProjectAuthorityMetadataAccess(projectId, options);
      return projectResponse(project && (projectAccessIsElevated(options, "project.read", { projectId }) || projectVisibleToActor(project, textValue(options.actor), options.actorGroups))
        ? projectRecordWithEffectiveAccess(project, options)
        : null);
    },
    getOntologyResourceAccessPolicy: async (projectId, resourceKind, resourceId, options = {}) => {
      const actor = projectActor(options.actor);
      const writable = await readManageableProjectForUpdate(
        appRoot,
        projectId,
        actor,
        options.actorGroups,
        projectAccessIsElevated(options, "project.manage", { projectId }),
        storage,
        persistence,
        options
      );
      const target = { resourceKind, resourceId };
      const normalized = await normalizedOntologyResourceAccess(projectId, [target], options);
      const stored = normalized?.[0];
      return {
        project: projectWithNormalizedOntologyResourceAccess(writable.project, normalized ?? []),
        policy: stored?.policy ?? ontologyResourceAccessPolicyFromProject(writable.project, target),
        policyRevision: stored?.revision ?? null,
        ...(stored?.updatedAt ? { policyUpdatedAt: stored.updatedAt } : {})
      };
    },
    hydrateOntologyResourceAccess: async (project, resources, options = {}) => {
      if (!projectAccessIsElevated(options, "project.read", { projectId: project.projectId })
        && !projectVisibleToActor(project, textValue(options.actor), options.actorGroups)) {
        throw new PlatformProjectError("project not found", 404);
      }
      const normalized = await normalizedOntologyResourceAccess(project.projectId, resources, options);
      return projectWithNormalizedOntologyResourceAccess(project, normalized ?? []);
    },
    createProject: async (request) => {
      const project = await createPlatformProjectRecord(request, {
        read: projectId => readProjectRecord(appRoot, projectId, storage, persistence, request),
        insert: record => writeProjectRecord(appRoot, record, "project.created", storage, persistence, request, null)
      });
      return projectResponse(projectRecordWithEffectiveAccess(project, request));
    },
    updateProject: async (projectId, request) => {
      const actor = projectActor(request.actor);
      const writable = await readManageableProjectForUpdate(appRoot, projectId, actor, request.actorGroups, projectAccessIsElevated(request, "project.manage", { projectId }), storage, persistence, request);
      const project = writable.project;
      assertMarketplaceProjectMutationAllowed(project, request, projectId);
      const updated = applyProjectUpdate(project, request);
      await writeProjectRecord(appRoot, updated, "project.updated", storage, persistence, request, writable.expectedUpdatedAt);
      return projectResponse(projectRecordWithEffectiveAccess(updated, request));
    },
    updateOntologyResourceAccessPolicy: async (
      projectId: string,
      resourceKind: PlatformProjectOntologyResourceKind,
      resourceId: string,
      request: PlatformProjectOntologyResourceAccessUpdateRequest & PlatformProjectAccessOptions
    ) => {
      const actor = projectActor(request.actor);
      const writable = await readManageableProjectForUpdate(
        appRoot,
        projectId,
        actor,
        request.actorGroups,
        projectAccessIsElevated(request, "project.manage", { projectId }),
        storage,
        persistence,
        request
      );
      const project = writable.project;
      const policy = normalizeProjectOntologyResourceAccess([{
        resourceKind,
        resourceId,
        inheritance: request.inheritance,
        grants: request.grants ?? []
      }])[0]!;
      const normalized = await normalizedOntologyResourceAccess(projectId, [{ resourceKind, resourceId }], request);
      if (normalized !== null) {
        if (request.expectedPolicyRevision === undefined) {
          throw new PlatformProjectError("ontology resource access policy changed; reload and retry", 409);
        }
        const updatedAt = nowIso();
        const nextRevision = (request.expectedPolicyRevision ?? 0) + 1;
        const persistenceService = requireProjectPersistence(persistence);
        const tenant = projectTenant(request);
        const namespace = projectNamespace(storage);
        const authorization = projectAccessAuditEvidence(request, "project.manage", { projectId });
        try {
          await persistenceService.writeBatch([
            {
              kind: "project-ontology-resource-access.replace",
              namespace,
              ...tenant,
              projectId,
              policy,
              updatedAt,
              updatedBy: actor,
              expectedRevision: request.expectedPolicyRevision
            },
            {
              kind: "event.append",
              event: {
                namespace,
                ...tenant,
                area: PROJECTS_AREA,
                eventType: "project.ontology-resource-access.updated",
                recordId: projectId,
                payload: {
                  event: "project.ontology-resource-access.updated",
                  projectId,
                  resourceKind,
                  resourceId,
                  inheritance: policy.inheritance,
                  grantCount: policy.grants.length,
                  policyRevision: nextRevision,
                  updatedAt,
                  updatedBy: actor,
                  ...(authorization ? { authorization } : {})
                }
              }
            }
          ]);
        } catch (error) {
          if (error instanceof PlatformPersistenceConflictError) {
            throw new PlatformProjectError("ontology resource access policy changed; reload and retry", 409);
          }
          rethrowConfiguredPersistenceError(persistenceService, error, "Persist Ontology resource access policy");
          throw error;
        }
        return {
          project: projectWithNormalizedOntologyResourceAccess(project, [{
            policy,
            revision: nextRevision,
            updatedAt,
            updatedBy: actor
          }]),
          policy,
          policyRevision: nextRevision,
          policyUpdatedAt: updatedAt
        };
      }
      const ontologyResourceAccess = [
        ...(project.ontologyResourceAccess ?? []).filter((candidate) =>
          candidate.resourceKind !== policy.resourceKind || candidate.resourceId !== policy.resourceId
        ),
        policy
      ];
      const updated = applyProjectUpdate(project, {
        actor,
        ...(request.expectedProjectUpdatedAt ? { expectedUpdatedAt: request.expectedProjectUpdatedAt } : {}),
        ontologyResourceAccess
      });
      await writeProjectRecord(
        appRoot,
        updated,
        "project.ontology-resource-access.updated",
        storage,
        persistence,
        request,
        writable.expectedUpdatedAt
      );
      return {
        project: projectRecordWithEffectiveAccess(updated, request),
        policy,
        policyRevision: null,
        policyUpdatedAt: updated.updatedAt
      };
    },
    listProjectMembers: async (projectId, options = {}) => {
      const project = await readProjectRecord(appRoot, projectId, storage, persistence, options);
      if (!project || (!projectAccessIsElevated(options, "project.read", { projectId }) && !projectVisibleToActor(project, textValue(options.actor), options.actorGroups))) {
        throw new PlatformProjectError("project not found", 404);
      }
      return projectMemberListResponse(project.members);
    },
    updateProjectMember: async (projectId, principalId, request) => {
      const actor = projectActor(request.actor);
      const writable = await readManageableProjectForMembers(appRoot, projectId, actor, request.actorGroups, projectAccessIsElevated(request, "project.manage", { projectId }), storage, persistence, request);
      const project = writable.project;
      const updated = applyProjectMemberUpdate(project, principalId, request);
      await writeProjectRecord(appRoot, updated, "project.member.updated", storage, persistence, request, writable.expectedUpdatedAt);
      return projectResponse(projectRecordWithEffectiveAccess(updated, request));
    },
    removeProjectMember: async (projectId, principalId, request = {}) => {
      const actor = projectActor(request.actor);
      const writable = await readManageableProjectForMembers(appRoot, projectId, actor, request.actorGroups, projectAccessIsElevated(request, "project.manage", { projectId }), storage, persistence, request);
      const project = writable.project;
      const updated = applyProjectMemberRemoval(project, principalId, actor);
      await writeProjectRecord(appRoot, updated, "project.member.removed", storage, persistence, request, writable.expectedUpdatedAt);
      return projectResponse(projectRecordWithEffectiveAccess(updated, request));
    },
    listResourceTypes: async () => resourceTypeListResponse(DEFAULT_PROJECT_RESOURCE_TYPES),
    listResources: async (projectId, options = {}) => {
      assertSafeId(projectId, "invalid project id");
      const excludedResources: Record<string, string[]> = {};
      if (!projectAccessIsElevated(options, "resource.read", { projectId })) {
        const project = await assertResourceProjectReadPermission(appRoot, projectId, options.actor, options.actorGroups, storage, persistence, options);
        if (project) excludedResources[projectId] = projectResourceReadExclusions(project, options);
      }
      const limit = boundedLimit(options.limit);
      const status = normalizeResourceStatus(options.status) ?? null;
      const placement = normalizedResourcePlacement(options.placement);
      const referenceKind = normalizedResourceReferenceKind(options.referenceKind);
      if (referenceKind && placement && placement !== "reference") {
        throw new PlatformProjectError("referenceKind requires reference placement", 400);
      }
      const cursorText = textValue(options.cursor);
      let cursor: PlatformProjectResourceCursor | undefined;
      if (cursorText) {
        try {
          cursor = decodeProjectResourceCursor(cursorText);
        } catch {
          throw new PlatformProjectError("invalid project resource cursor", 400);
        }
      }
      const tenant = projectTenant(options);
      let resources: PlatformProjectResourceRecord[];
      const persistenceService = requireProjectPersistence(persistence);
      try {
        resources = await listPersistedResourceRecords(
          persistenceService,
          projectId,
          status,
          storage,
          tenant,
          limit + 1,
          cursorText,
          options.readShape,
          options.metadataKeys,
          options.omitPayloadKeys,
          placement,
          referenceKind,
          excludedResources
        );
        const builtInResources = builtInProjectResourceRecords(projectId);
        const builtInResourceIds = new Set(builtInResources.map((resource) => resource.resourceId));
        const deletedTombstones = await listPersistedBuiltInResourceTombstones(persistenceService, builtInResources, storage, tenant);
        const orderedResources = mergeProjectResources(builtInResources, [...resources, ...deletedTombstones])
          .filter((resource) => resource.projectId === projectId)
          .filter((resource) => !excludedResources[projectId]?.includes(resource.resourceId))
          .filter((resource) => projectResourceVisibleForStatus(resource, status))
          .filter((resource) => projectResourceVisibleForPlacement(resource, placement, referenceKind))
          .filter((resource) => projectResourceVisibleForAccess(resource, options, builtInResourceIds))
          .filter((resource) => !cursor || projectResourceIsAfterCursor(resource, cursor))
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.resourceId.localeCompare(left.resourceId));
        const pageResources = orderedResources.slice(0, limit);
        const hasMore = orderedResources.length > limit;
        const lastResource = pageResources[pageResources.length - 1];
        return resourceListResponse(pageResources, { limit,
          ...(hasMore && lastResource ? { nextCursor: encodeProjectResourceCursor(lastResource) } : {})
        });
      } catch (error) {
        rethrowConfiguredPersistenceError(persistenceService, error, "List platform project resources");
        throw error;
      }
    },
    getResource: async (projectId, resourceId, options = {}) => {
      assertProjectAuthorityMetadataAccess(projectId, options, resourceId);
      assertSafeId(projectId, "invalid project id");
      assertSafeId(resourceId, "invalid resource id");
      if (!projectAccessIsElevated(options, "resource.read", { projectId, resourceId })) {
        await assertResourceProjectReadPermission(appRoot, projectId, options.actor, options.actorGroups, storage, persistence, options, resourceId);
      }
      const resource = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, options);
      assertProjectAuthorityMetadataAccess(projectId, options, resourceId);
      if (!resource || resource.status === "archived" || resource.status === "deleted") throw new PlatformProjectError("resource not found", 404);
      assertProjectResourceVisibleForAccess(resource, options);
      return resourceResponse(resource);
    },
    readGeneratedJoinEdgeSnapshot: async (projectId, resourceId, maximumRows, options) => {
      const { resource } = await service.getResource!(projectId, resourceId, options);
      if (resource.status !== "active") throw new PlatformProjectError("Generated Join Table is not active", 409);
      platformGeneratedJoinTableContract(resource);
      const store = persistence?.ontologyGeneratedJoinEdges;
      if (!store) throw new PlatformProjectError("Generated Join Table edge storage is unavailable", 503);
      return readGeneratedJoinEdgeSnapshot(store, {
        namespace: projectNamespace(storage), projectId, resourceId, ...projectTenant(options)
      }, maximumRows);
    },
    authorizeResource: async (projectId, resourceId, action, options = {}) => {
      assertSafeId(projectId, "invalid project id");
      assertSafeId(resourceId, "invalid resource id");
      if (action === "read") {
        if (!projectAccessIsElevated(options, "resource.read", { projectId, resourceId })) {
          await assertResourceProjectReadPermission(appRoot, projectId, options.actor, options.actorGroups, storage, persistence, options, resourceId);
        }
      } else {
        const actor = projectActor(options.actor);
        if (!projectAccessIsElevated(options, "resource.write", { projectId, resourceId })) {
          await assertResourceProjectPermission(appRoot, projectId, actor, action, options.actorGroups, storage, persistence, options, resourceId);
        }
      }
      if (action !== "read" && action !== "delete") {
        const project = await readProjectRecord(appRoot, projectId, storage, persistence, options);
        if (!project) throw new PlatformProjectError("project not found", 404);
        assertProjectLifecycleOperation(project, "write");
      }
      const resource = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, options);
      if (!resource || resource.status === "archived" || resource.status === "deleted") {
        throw new PlatformProjectError("resource not found", 404);
      }
      assertProjectResourceVisibleForAccess(resource, options);
      return resourceResponse(resource);
    },
    searchResources: async (options = {}) => {
      const projectId = textValue(options.projectId);
      const requestedProjectIds = projectId ? [projectId] : normalizedProjectSearchProjectIds(options.projectIds);
      if (!requestedProjectIds.length) return resourceListResponse([]);
      for (const requestedProjectId of requestedProjectIds) {
        assertSafeId(requestedProjectId, "invalid project id");
      }
      const requestedLimitPerProject = options.limitPerProject === undefined ? undefined : boundedLimit(options.limitPerProject);
      const limit = requestedLimitPerProject && requestedProjectIds.length > 1
        ? boundedProjectResourceSearchTotalLimit(options.limit, requestedLimitPerProject * requestedProjectIds.length)
        : boundedLimit(options.limit);
      const status = normalizeResourceStatus(options.status) ?? null;
      const resourceType = textValue(options.resourceType);
      const placement = normalizedResourcePlacement(options.placement);
      const referenceKind = normalizedResourceReferenceKind(options.referenceKind);
      if (referenceKind && placement && placement !== "reference") {
        throw new PlatformProjectError("referenceKind requires reference placement", 400);
      }
      const query = textValue(options.query) ?? "";
      const cursorText = textValue(options.cursor);
      let cursor: PlatformProjectResourceCursor | undefined;
      if (cursorText) {
        if (!projectId || requestedLimitPerProject) {
          throw new PlatformProjectError("project resource cursor requires a single project resource search", 400);
        }
        try {
          cursor = decodeProjectResourceCursor(cursorText);
        } catch {
          throw new PlatformProjectError("invalid project resource cursor", 400);
        }
      }
      const tenant = projectTenant(options);
      const persistenceService = requireProjectPersistence(persistence);
      let projectIdsForSearch = requestedProjectIds;
      const excludedResources: Record<string, string[]> = {};
      const cursorPageLimit = projectId && requestedLimitPerProject === undefined ? limit + 1 : limit;
      if (projectId && !projectAccessIsElevated(options, "resource.read", { projectId })) {
        const project = await assertResourceProjectReadPermission(appRoot, projectId, options.actor, options.actorGroups, storage, persistence, options);
        if (project) excludedResources[projectId] = projectResourceReadExclusions(project, options);
      } else if (!projectId && !projectAccessIsElevated(options, "resource.read")) {
        try {
          const visibleProjectIds = new Set<string>();
          for (const requestedProjectId of requestedProjectIds) {
            const project = await readProjectRecord(appRoot, requestedProjectId, storage, persistence, options);
            if (
              project &&
              project.status === "active" &&
              isUserVisibleProject(project) &&
              projectVisibleToActor(project, textValue(options.actor), options.actorGroups)
            ) {
              visibleProjectIds.add(project.projectId);
              excludedResources[project.projectId] = projectResourceReadExclusions(project, options);
            }
          }
          projectIdsForSearch = requestedProjectIds.filter((requestedProjectId) => visibleProjectIds.has(requestedProjectId));
        } catch (error) {
          rethrowConfiguredPersistenceError(persistenceService, error, "Resolve visible project resource search scope");
          throw error;
        }
        if (!projectIdsForSearch.length) return resourceListResponse([]);
      }
      let resources: PlatformProjectResourceRecord[];
      try {
        resources = await searchPersistedResourceRecords(
          persistenceService,
          {
            ...(requestedLimitPerProject ? { limitPerProject: requestedLimitPerProject } : {}),
            ...(projectId ? { projectId } : { projectIds: projectIdsForSearch }),
            excludedResources,
            query,
            resourceType,
            placement,
            referenceKind,
            status,
            ...(options.readShape ? { readShape: options.readShape } : {}),
            ...(cursorText ? { cursor: cursorText } : {}),
            ...(options.metadataKeys ? { metadataKeys: options.metadataKeys } : {}),
            ...(options.omitPayloadKeys ? { omitPayloadKeys: options.omitPayloadKeys } : {}),
            limit: cursorPageLimit
          },
          storage,
          tenant
        );
        const builtInResources = projectIdsForSearch.flatMap((searchProjectId) => builtInProjectResourceRecords(searchProjectId));
        const builtInResourceIdsByProject = new Map(projectIdsForSearch.map((searchProjectId) => [
          searchProjectId,
          new Set(builtInProjectResourceRecords(searchProjectId).map((resource) => resource.resourceId))
        ]));
        const deletedTombstones = await listPersistedBuiltInResourceTombstones(persistenceService, builtInResources, storage, tenant);
        const searchableProjectIds = new Set(projectIdsForSearch);
        const orderedResources = mergeProjectResources(builtInResources, [...resources, ...deletedTombstones])
          .filter((resource) => searchableProjectIds.has(resource.projectId))
          .filter((resource) => !excludedResources[resource.projectId]?.includes(resource.resourceId))
          .filter((resource) => projectResourceVisibleForStatus(resource, status))
          .filter((resource) => projectResourceVisibleForPlacement(resource, placement, referenceKind))
          .filter((resource) => projectResourceVisibleForAccess(
            resource,
            options,
            builtInResourceIdsByProject.get(resource.projectId) ?? new Set()
          ))
          .filter((resource) => !resourceType || resource.resourceType === resourceType)
          .filter((resource) => resourceMatchesSearchQuery(resource, query))
          .filter((resource) => !cursor || projectResourceIsAfterCursor(resource, cursor))
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.resourceId.localeCompare(left.resourceId));
        const pageResources = orderedResources.slice(0, limit);
        const hasMore = orderedResources.length > limit;
        const lastResource = pageResources[pageResources.length - 1];
        return resourceListResponse(pageResources, { limit,
          ...(hasMore && lastResource ? { nextCursor: encodeProjectResourceCursor(lastResource) } : {})
        });
      } catch (error) {
        rethrowConfiguredPersistenceError(persistenceService, error, "Search platform project resources");
        throw error;
      }
    },
    createResource: async (projectId, request) => {
      const actor = projectActor(request.actor);
      const normalizedRequest = projectResourceReferenceCreateRequest({ ...request, actor });
      if (normalizedRequest.resourceType === "runtime-agent") {
        throw new PlatformProjectError("runtime-agent resources must be created through the Agent lifecycle service", 409);
      }
      const built = buildResourceRecord(projectId, normalizedRequest);
      const resource = await convergeProjectResourceReference(
        appRoot,
        projectId,
        built.resource,
        storage,
        persistence,
        request
      );
      const uploadedFiles = built.uploadedFiles;
      await assertFreeApplicationPublicationAuthority(null, resource, request);
      if (!projectAccessIsElevated(request, "resource.write", {
        projectId,
        resourceId: resource.resourceId,
        resourceType: resource.resourceType
      })) {
        await assertResourceProjectPermission(appRoot, projectId, resource.createdBy, "create", request.actorGroups, storage, persistence, request, resource.resourceId);
      }
      await assertValidResourceParentFolder(appRoot, resource, storage, persistence, request);
      const datasetOutputCommit = request[PIPELINE_DATASET_OUTPUT_COMMIT];
      const writtenResource = datasetOutputCommit
        ? bindPipelineDatasetManifest(resource, resource.files ?? [], datasetOutputCommit.transactionId)
        : resource;
      const additionalOperations = datasetOutputCommit
        ? [pipelineDatasetOutputReceiptOperation(storage, request, writtenResource, uploadedFiles, datasetOutputCommit, "SNAPSHOT")]
        : [];
      const fileTransaction = uploadedFiles.length
        ? { transactionId: datasetOutputCommit?.transactionId ?? projectResourceFileSnapshotTransactionId(), committedAt: resource.updatedAt }
        : undefined;
      const writeProjection = fileTransaction && resource.files?.length
        ? resourceFileReplaceProjectionPlan({
          projectId,
          resourceId: resource.resourceId,
          transactionId: fileTransaction.transactionId,
          committedAt: fileTransaction.committedAt,
          createdBy: resource.createdBy,
          files: resource.files
        })
        : undefined;
      if (!fileTransaction) {
        await writeResourceRecord(appRoot, resource, "project.resource.created", storage, persistence, [], false, request, "replace", undefined, null);
        return resourceResponse(resource);
      }
      if (!writeProjection) {
        throw new PlatformProjectError("DatasetKernel projection is required for project resource file writes", 500);
      }
      const projectionPublish = await writeResourceRecordWithDatasetKernelProjection({
        appRoot,
        resource: writtenResource,
        eventType: "project.resource.created",
        storage,
        persistence,
        uploadedFiles,
        tenantScope: request,
        fileWriteMode: "replace",
        fileTransaction,
        writeProjection,
        additionalOperations,
        expectedUpdatedAt: null
      });
      const confirmedProjectionPublish = confirmedProjectResourceFileProjectionPublish(projectionPublish, writeProjection);
      return resourceWriteResponse(writtenResource, {
        writeProjection,
        publishReceipt: confirmedProjectionPublish.publishReceipt,
        activeView: confirmedProjectionPublish.activeView
      });
    },
    getResourceCreateOperations: async (projectId, request) => {
      const actor = projectActor(request.actor);
      const normalizedRequest = projectResourceReferenceCreateRequest({ ...request, actor });
      const built = buildResourceRecord(projectId, normalizedRequest);
      const resource = await convergeProjectResourceReference(
        appRoot,
        projectId,
        built.resource,
        storage,
        persistence,
        request
      );
      const uploadedFiles = built.uploadedFiles;
      await assertFreeApplicationPublicationAuthority(null, resource, request);
      if (uploadedFiles.length) {
        throw new PlatformProjectError("atomic project resource creation does not support inline files", 400);
      }
      if (!projectAccessIsElevated(request, "resource.write", {
        projectId,
        resourceId: resource.resourceId,
        resourceType: resource.resourceType
      })) {
        await assertResourceProjectPermission(appRoot, projectId, resource.createdBy, "create", request.actorGroups, storage, persistence, request, resource.resourceId);
      }
      await assertValidResourceParentFolder(appRoot, resource, storage, persistence, request);
      return {
        resource,
        operations: resourceWriteOperations(
          resource,
          "project.resource.created",
          storage,
          [],
          false,
          request,
          "replace",
          undefined,
          null
        )
      };
    },
    getResourceBatchCreateOperations: async (projectId, requests) => {
      if (!requests.length) return { resources: [], operations: [] };
      if (requests.length > 5_000) {
        throw new PlatformProjectError("atomic project resource creation supports at most 5000 resources", 413);
      }
      const prepared: Array<{
        request: PlatformProjectResourceCreateRequest & PlatformProjectAccessOptions;
        resource: PlatformProjectResourceRecord;
      }> = [];
      for (const request of requests) {
        const actor = projectActor(request.actor);
        const normalizedRequest = projectResourceReferenceCreateRequest({ ...request, actor });
        const built = buildResourceRecord(projectId, normalizedRequest);
        const resource = await convergeProjectResourceReference(
          appRoot,
          projectId,
          built.resource,
          storage,
          persistence,
          request,
        );
        if (built.uploadedFiles.length) {
          throw new PlatformProjectError("atomic project resource batch creation does not support inline files", 400);
        }
        prepared.push({ request, resource });
      }
      const plannedResources = new Map<string, PlatformProjectResourceRecord>();
      for (const { resource } of prepared) {
        if (plannedResources.has(resource.resourceId)) {
          throw new PlatformProjectError("atomic project resource batch contains duplicate resource ids", 409);
        }
        plannedResources.set(resource.resourceId, resource);
      }
      const operations: PlatformPersistenceWriteOperation[] = [];
      for (const { request, resource } of prepared) {
        await assertFreeApplicationPublicationAuthority(null, resource, request);
        if (!projectAccessIsElevated(request, "resource.write", {
          projectId,
          resourceId: resource.resourceId,
          resourceType: resource.resourceType,
        })) {
          await assertResourceProjectPermission(
            appRoot,
            projectId,
            resource.createdBy,
            "create",
            request.actorGroups,
            storage,
            persistence,
            request,
            resource.resourceId,
          );
        }
        await assertValidResourceParentFolder(
          appRoot,
          resource,
          storage,
          persistence,
          request,
          plannedResources,
        );
        operations.push(...resourceWriteOperations(
          resource,
          "project.resource.created",
          storage,
          [],
          false,
          request,
          "replace",
          undefined,
          null,
        ));
      }
      return { resources: prepared.map(({ resource }) => resource), operations };
    },
    updateResource: async (projectId, resourceId, request) => {
      const prepare = () => prepareResourceUpdate(projectId, resourceId, request);
      const prepared = await prepare();
      const write = async ({ existing, resource, eventType }: PreparedProjectResourceUpdate) => {
        await assertValidResourceParentFolder(appRoot, resource, storage, persistence, request);
        await writeResourceRecord(
          appRoot,
          resource,
          eventType,
          storage,
          persistence,
          [],
          false,
          request,
          "replace",
          undefined,
          existing.updatedAt
        );
        return resourceResponse(resource);
      };
      if (prepared.existing.resourceType !== DATA_PIPELINE_RESOURCE_TYPE && prepared.resource.resourceType !== DATA_PIPELINE_RESOURCE_TYPE) {
        return write(prepared);
      }
      return withProjectResourceMutationLock(persistence, projectNamespace(storage), { ...request, projectId, resourceId },
        async () => write(await prepare()));
    },
    getResourceUpdateOperations: async (projectId, resourceId, request) => {
      const prepared = await prepareResourceUpdate(projectId, resourceId, request, request[AGENT_LIFECYCLE_RESOURCE_RENAME] === true);
      await assertValidResourceParentFolder(appRoot, prepared.resource, storage, persistence, request);
      return { resource: prepared.resource, operations: projectResourceUpdateOperations(prepared, storage, request) };
    },
    updateResourcesAtomically: async (projectId, updates, options = {}) => {
      assertSafeId(projectId, "invalid project id");
      if (!updates.length) throw new PlatformProjectError("atomic resource update requires at least one resource", 400);
      if (updates.length > 100) throw new PlatformProjectError("atomic resource update supports at most 100 resources", 400);
      const resourceIds = updates.map((update) => update.resourceId);
      if (new Set(resourceIds).size !== resourceIds.length) {
        throw new PlatformProjectError("atomic resource update contains duplicate resource ids", 400);
      }
      const persistenceService = requireProjectPersistence(persistence);
      const preparedUpdates: Array<{
        prepared: PreparedProjectResourceUpdate;
        request: PlatformProjectResourceUpdateRequest & PlatformProjectAccessOptions;
        plannedResources: Map<string, PlatformProjectResourceRecord>;
      }> = [];
      const plannedResourcesByTenant = new Map<string, Map<string, PlatformProjectResourceRecord>>();
      for (const update of updates) {
        const request = {
          ...update.request,
          ...options,
          actor: options.actor ?? update.request.actor
        };
        const prepared = await prepareResourceUpdate(projectId, update.resourceId, request);
        const tenantKey = JSON.stringify(projectTenant(request));
        let plannedResources = plannedResourcesByTenant.get(tenantKey);
        if (!plannedResources) {
          plannedResources = new Map();
          plannedResourcesByTenant.set(tenantKey, plannedResources);
        }
        plannedResources.set(prepared.resource.resourceId, prepared.resource);
        preparedUpdates.push({ prepared, request, plannedResources });
      }
      const operations: PlatformPersistenceWriteOperation[] = [];
      for (const { prepared, request, plannedResources } of preparedUpdates) {
        const { existing, resource } = prepared;
        // Archiving in place can retain a parent that this batch also archives.
        const archiveInPlace = resource.status === "archived"
          && resource.metadata?.parentFolderId === existing.metadata?.parentFolderId;
        await assertValidResourceParentFolder(appRoot, resource, storage, persistence, request, archiveInPlace ? undefined : plannedResources);
        operations.push(...projectResourceUpdateOperations(prepared, storage, request));
      }
      const resources = preparedUpdates.map(({ prepared }) => prepared.resource);
      const committedAt = nowIso();
      let transaction: PlatformProjectResourceReleaseTransactionRecord | undefined;
      if (options.execution) {
        transaction = {
          transactionId: options.execution.transactionId,
          releaseId: options.execution.releaseId,
          projectId,
          action: options.execution.action,
          outcome: "committed",
          mode: "atomic",
          actor: options.actor ?? "platform",
          approvalId: options.execution.approvalId,
          resourceIds,
          resourceCount: resources.length,
          operationCount: operations.length + 1 + (options.additionalOperations?.length ?? 0),
          startedAt: options.execution.startedAt,
          completedAt: committedAt,
          committedAt
        };
        operations.push(projectResourceReleaseExecutionOperation(
          transaction,
          storage,
          projectTenant(options)
        ));
      }
      if (options.additionalOperations) operations.push(...options.additionalOperations);
      await persistenceService.writeBatch(operations);
      return {
        resources,
        operationCount: operations.length,
        committedAt,
        ...(transaction ? { transaction } : {})
      };
    },
    listResourceReleaseExecutions: async (projectId, releaseId, options = {}) => {
      assertSafeId(projectId, "invalid project id");
      assertSafeId(releaseId, "invalid release id");
      if (!projectAccessIsElevated(options, "resource.release.read", { projectId })) {
        await assertResourceProjectReadPermission(appRoot, projectId, options.actor, options.actorGroups, storage, persistence, options);
      }
      const persistenceService = requireProjectPersistence(persistence);
      if (!persistenceService.listTransactions) {
        throw new PlatformProjectError("project resource release transaction history is unavailable", 503);
      }
      const transactions: PlatformPersistenceTransaction<PlatformProjectResourceReleaseExecutionRecord>[] = [];
      const seenSequences = new Set<number>();
      let afterSeq = 0;
      for (;;) {
        const page = await persistenceService.listTransactions<PlatformProjectResourceReleaseExecutionRecord>({
          namespace: projectNamespace(storage),
          area: PROJECTS_AREA,
          ...projectTenant(options),
          stream: projectResourceReleaseExecutionStream(projectId),
          subjectId: releaseId,
          afterSeq,
          limit: 1000
        });
        transactions.push(...page);
        if (page.length < 1000) break;
        const nextSequence = page.at(-1)?.transactionSeq;
        if (typeof nextSequence !== "number" || !Number.isSafeInteger(nextSequence) || nextSequence <= afterSeq || seenSequences.has(nextSequence)) {
          throw new PlatformProjectError("project resource release execution cursor did not advance", 503);
        }
        seenSequences.add(nextSequence);
        afterSeq = nextSequence;
      }
      return transactions
        .filter((candidate) => candidate.subjectId === releaseId)
        .map((candidate) => projectResourceReleaseExecutionValue(candidate.payload, candidate.transactionSeq))
        .filter((candidate): candidate is PlatformProjectResourceReleaseExecutionRecord => Boolean(candidate))
        .sort((left, right) => right.completedAt.localeCompare(left.completedAt) || right.transactionId.localeCompare(left.transactionId));
    },
    appendResourceReleaseExecution: async (projectId, execution, options = {}) => {
      assertSafeId(projectId, "invalid project id");
      assertSafeId(execution.releaseId, "invalid release id");
      if (execution.projectId !== projectId) {
        throw new PlatformProjectError("project resource release execution project does not match route", 400);
      }
      const actor = projectActor(options.actor ?? execution.actor);
      if (!projectAccessIsElevated(options, "resource.release.write", { projectId })) {
        await assertResourceProjectPermission(appRoot, projectId, actor, "update", options.actorGroups, storage, persistence, options);
      }
      const persistenceService = requireProjectPersistence(persistence);
      await persistenceService.writeBatch([
        projectResourceReleaseExecutionOperation(execution, storage, projectTenant(options))
      ]);
    },
    withResourceReleaseLock: async (projectId, releaseId, task, options = {}) => {
      assertSafeId(projectId, "invalid project id");
      assertSafeId(releaseId, "invalid release id");
      const persistenceService = requireProjectPersistence(persistence);
      if (!persistenceService.withAdvisoryLock) {
        throw new PlatformProjectError("project resource release execution lock is unavailable", 503);
      }
      const tenant = projectTenant(options);
      const lockKey = [
        projectNamespace(storage),
        tenant.organizationId,
        tenant.spaceId,
        "projects",
        "resource-release",
        projectId,
        releaseId
      ].join(":");
      return persistenceService.withAdvisoryLock(lockKey, task, { timeoutMs: 3_000 });
    },
    archiveResource: async (projectId, resourceId, request = {}) => {
      assertSafeId(projectId, "invalid project id");
      assertSafeId(resourceId, "invalid resource id");
      const actor = projectActor(request.actor);
      if (!projectAccessIsElevated(request, "resource.write", { projectId, resourceId })) {
        await assertResourceProjectPermission(appRoot, projectId, actor, "archive", request.actorGroups, storage, persistence, request, resourceId);
      }
      const existing = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, request);
      if (!existing) throw new PlatformProjectError("resource not found", 404);
      const deletedFiles = resourceFileCount(existing)
        ? (existing.files ?? await listAllResourceFileRecords(appRoot, projectId, resourceId, storage, persistence, request))
        : [];
      const resource = withoutResourceFileReferences(applyResourceUpdate(existing, {
        status: "archived",
        actor: request.actor
      }));
      const fileTransaction = deletedFiles.length
        ? { transactionId: projectResourceFileDeleteTransactionId(), committedAt: resource.updatedAt }
        : undefined;
      const writeProjection = fileTransaction
        ? resourceFileDeleteProjectionPlan({
          projectId,
          resourceId,
          transactionId: fileTransaction.transactionId,
          committedAt: fileTransaction.committedAt,
          deletedBy: resource.updatedBy,
          deletedFiles
        })
        : undefined;
      const dependentOperations = await dataConnectionSourceDependentArchiveOperations(
        projectId,
        existing,
        actor,
        storage,
        persistence,
        request
      );
      if (!fileTransaction) {
        await requireProjectPersistence(persistence).writeBatch([
          ...resourceWriteOperations(resource, "project.resource.archived", storage, [], false, request, "replace", undefined, existing.updatedAt),
          ...dependentOperations
        ]);
        return resourceResponse(resource);
      }
      if (!writeProjection) {
        throw new PlatformProjectError("DatasetKernel projection is required for project resource file writes", 500);
      }
      const projectionPublish = await writeResourceRecordWithDatasetKernelProjection({
        appRoot,
        resource,
        eventType: "project.resource.archived",
        storage,
        persistence,
        deleteFiles: Boolean(fileTransaction),
        tenantScope: request,
        fileWriteMode: "replace",
        fileTransaction,
        writeProjection,
        expectedUpdatedAt: existing.updatedAt,
        additionalOperations: dependentOperations
      });
      const confirmedProjectionPublish = confirmedProjectResourceFileProjectionPublish(projectionPublish, writeProjection);
      return resourceWriteResponse(resource, {
        writeProjection,
        publishReceipt: confirmedProjectionPublish.publishReceipt,
        activeView: confirmedProjectionPublish.activeView
      });
    },
    deleteResource: async (projectId, resourceId, request = {}) => {
      assertSafeId(projectId, "invalid project id");
      assertSafeId(resourceId, "invalid resource id");
      const actor = projectActor(request.actor);
      if (!projectAccessIsElevated(request, "resource.delete", { projectId, resourceId })) {
        await assertResourceProjectPermission(appRoot, projectId, actor, "delete", request.actorGroups, storage, persistence, request, resourceId);
      }
      const persistenceService = requireProjectPersistence(persistence);
      const projectPersistence = requireProjectResourcePersistence(persistenceService);
      const namespace = projectNamespace(storage);
      const tenant = projectTenant(request);
      try {
        const persisted = await projectPersistence.getResource(namespace, projectId, resourceId, tenant);
        const builtIn = builtInProjectResourceRecords(projectId).find((resource) => resource.resourceId === resourceId) ?? null;
        const existing = persisted ?? builtIn;
        if (!existing || existing.status === "deleted") throw new PlatformProjectError("resource not found", 404);
        if (existing.resourceType === "runtime-agent") {
          throw new PlatformProjectError("runtime-agent resources must be permanently deleted through the Agent lifecycle service", 409);
        }
        const deletedAt = nowIso();
        const deletedResource = deletedProjectResourceRecord(existing, actor, deletedAt);
        const dependentOperations = await dataConnectionSourceDependentArchiveOperations(
          projectId,
          existing,
          actor,
          storage,
          persistence,
          request
        );
        const savedObjectSetOperations = await projectResourceSavedObjectSetDeleteOperations(
          projectId,
          existing,
          storage,
          persistenceService,
          request,
          deletedAt,
        );
        const workshopDraftId = existing.resourceType === "runtime-workshop"
          && typeof existing.metadata?.draftId === "string"
          && existing.metadata.draftId.trim()
          ? existing.metadata.draftId.trim()
          : null;
        await persistenceService.writeBatch([
          ...dependentOperations,
          ...savedObjectSetOperations,
          ...(workshopDraftId ? [{
            kind: "workshop-draft.delete" as const,
            namespace,
            ...tenant,
            draftId: workshopDraftId,
            projectId,
            resourceId,
          }] : []),
          ...(builtIn
            ? resourceTombstoneDeleteOperations(existing, actor, storage, request, Boolean(persisted), deletedAt)
            : resourceDeleteOperations(existing, actor, storage, request, deletedAt))
        ]);
        return resourceResponse(deletedResource);
      } catch (error) {
        if (error instanceof PlatformProjectError) throw error;
        rethrowConfiguredPersistenceError(persistenceService, error, "Delete platform project resource");
        throw error;
      }
    },
    getResourceDeleteOperations: async (projectId, resourceId, request = {}) => {
      assertSafeId(projectId, "invalid project id");
      assertSafeId(resourceId, "invalid resource id");
      const actor = projectActor(request.actor);
      if (!projectAccessIsElevated(request, "resource.delete", { projectId, resourceId })) {
        await assertResourceProjectPermission(appRoot, projectId, actor, "delete", request.actorGroups, storage, persistence, request, resourceId);
      }
      const persistenceService = requireProjectPersistence(persistence);
      const projectPersistence = requireProjectResourcePersistence(persistenceService);
      const namespace = projectNamespace(storage);
      const tenant = projectTenant(request);
      const persisted = await projectPersistence.getResource(namespace, projectId, resourceId, tenant);
      const builtIn = builtInProjectResourceRecords(projectId).find((resource) => resource.resourceId === resourceId) ?? null;
      const existing = persisted ?? builtIn;
      if (!existing || existing.status === "deleted") throw new PlatformProjectError("resource not found", 404);
      const deletedAt = nowIso();
      const dependentOperations = await dataConnectionSourceDependentArchiveOperations(
        projectId, existing, actor, storage, persistence, request
      );
      const savedObjectSetOperations = await projectResourceSavedObjectSetDeleteOperations(
        projectId, existing, storage, persistenceService, request, deletedAt
      );
      return {
        resource: deletedProjectResourceRecord(existing, actor, deletedAt),
        operations: [
          ...dependentOperations,
          ...savedObjectSetOperations,
          ...(builtIn
            ? resourceTombstoneDeleteOperations(existing, actor, storage, request, Boolean(persisted), deletedAt)
            : resourceDeleteOperations(existing, actor, storage, request, deletedAt))
        ]
      };
    },
    ...createPlatformProjectResourceFileService({ appRoot, storage, persistence })
  };
  const guarded = guardPlatformProjectLifecycle(service, (projectId, access) => readProjectRecord(appRoot, projectId, storage, persistence, access));
  registerProjectAuthorityMetadataService(guarded, persistence?.projectResources, projectNamespace(storage));
  registerProjectReadConnectionService(guarded, persistence?.projectResources);
  return guarded;
}

async function projectResourceSavedObjectSetDeleteOperations(
  projectId: string,
  resource: PlatformProjectResourceRecord,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  request: PlatformProjectAccessOptions,
  deletedAt: string,
): Promise<PlatformPersistenceWriteOperation[]> {
  const store = persistence.objectIndex;
  if (!store) return [];
  const namespace = projectNamespace(storage);
  const tenant = projectTenant(request);
  const operations: PlatformPersistenceWriteOperation[] = [];
  const appendMatches = (objectSets: Awaited<ReturnType<typeof store.listSavedObjectSets>>) => {
    for (const objectSet of objectSets) {
      if (objectSet.projectId !== projectId
        || objectSet.resourceId !== resource.resourceId
        || objectSet.resourceType !== resource.resourceType) continue;
      operations.push(
        {
          kind: "saved-object-set.delete",
          namespace,
          ...tenant,
          objectSetId: objectSet.objectSetId,
          expectedMembershipVersion: objectSet.membershipVersion,
        },
        {
          kind: "event.append",
          event: {
            namespace,
            area: "objects",
            eventType: "objects.object_set.deleted",
            recordId: objectSet.objectSetId,
            ...tenant,
            payload: {
              at: deletedAt,
              event: "objects.object_set.deleted",
              objectSetId: objectSet.objectSetId,
              projectId,
              resourceId: resource.resourceId,
              resourceType: resource.resourceType,
              membershipVersion: objectSet.membershipVersion,
              reason: "project_resource_deleted",
            },
          },
        },
      );
    }
  };
  if (!store.listSavedObjectSetsPage) {
    appendMatches(await store.listSavedObjectSets(namespace, 500, tenant));
    return operations;
  }
  let cursor: PlatformSavedObjectSetCursor | undefined;
  do {
    const page = await store.listSavedObjectSetsPage(namespace, {
      ...tenant,
      limit: 500,
      ...(cursor ? { cursor } : {}),
    });
    appendMatches(page.objectSets);
    cursor = page.nextCursor;
  } while (cursor);
  return operations;
}

const DATA_CONNECTION_SOURCE_RESOURCE_TYPE = "data-connection-source";
const DATA_CONNECTION_SYNC_CONFIGURATION_RESOURCE_TYPE = "data-connection-sync-configuration";

async function dataConnectionSourceDependentArchiveOperations(
  projectId: string,
  sourceResource: PlatformProjectResourceRecord,
  actor: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  request: PlatformProjectAccessOptions
): Promise<PlatformPersistenceWriteOperation[]> {
  if (sourceResource.resourceType !== DATA_CONNECTION_SOURCE_RESOURCE_TYPE) return [];
  const persistenceService = requireProjectPersistence(persistence);
  const resources = await listPersistedResourceRecords(persistenceService, projectId, null, storage, request);
  const dependents = resources.filter((resource) => (
    resource.status !== "archived"
    && resource.resourceType === DATA_CONNECTION_SYNC_CONFIGURATION_RESOURCE_TYPE
    && dataConnectionSyncConfigurationSourceId(resource) === sourceResource.resourceId
  ));
  return dependents.flatMap((dependent) => {
    const archived = applyResourceUpdate(dependent, {
      status: "archived",
      actor
    });
    return resourceWriteOperations(
      archived,
      "project.resource.archived",
      storage,
      [],
      false,
      request,
      "replace",
      undefined,
      dependent.updatedAt
    );
  });
}

function dataConnectionSyncConfigurationSourceId(resource: PlatformProjectResourceRecord): string | undefined {
  const metadata = resource.metadata as {
    configuration?: { sourceId?: unknown };
    sourceId?: unknown;
  } | undefined;
  const sourceId = metadata?.configuration?.sourceId ?? metadata?.sourceId;
  return typeof sourceId === "string" ? sourceId : undefined;
}
