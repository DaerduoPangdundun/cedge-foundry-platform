import { createHash, randomUUID } from "node:crypto";
import {
  CODE_REPOSITORY_RESOURCE_TYPE,
  DATA_PIPELINE_RESOURCE_TYPE,
  HONG_KONG_SCHOOL_PROJECT,
  MODEL_RESOURCE_TYPE,
  MODEL_TRAINING_JOB_RESOURCE_TYPE,
  OFFICIAL_DEMO_PROJECT,
  OFFICIAL_DEMO_PROJECT_ID,
  RUNTIME_NOTEPAD_RESOURCE_TYPE,
  SINGAPORE_MARITIME_OPERATIONS_PROJECT,
  SQL_STUDIO_PROJECT,
  type PlatformProjectDefinition
} from "#shared";
import {
  INTERNAL_PLATFORM_PROJECT_DEFINITION,
  isInternalPlatformProjectId
} from "./platform_project_infrastructure.js";
import {
  isOfficialDemoBuiltInFileResource,
  officialDemoProjectResourceRecords,
  officialDemoResourceFileMetadata,
  officialDemoResourceFileRecordsForResource,
  readOfficialDemoResourceFileContent
} from "./platform_project_official_demo.js";
import type {
  PlatformProjectCreateRequest,
  PlatformProjectListResponse,
  PlatformProjectMemberDeleteRequest,
  PlatformProjectMemberListResponse,
  PlatformProjectMemberRecord,
  PlatformProjectMemberUpdateRequest,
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
  PlatformProjectResourceFileStorageKernelMetadata,
  PlatformProjectResourceFileTransactionResponse,
  PlatformProjectResourceKind,
  PlatformProjectResourceListResponse,
  PlatformProjectResourceRecord,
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
  normalizeProjectResourceFileBranchName,
  type PlatformProjectResourceFileBlob,
  type PlatformProjectResourceFileBranchListOptions,
  type PlatformProjectResourceFileBranchListPage,
  type PlatformProjectResourceFileBranchCreateOptions,
  type PlatformProjectResourceFileListOptions,
  type PlatformProjectResourceFileListPage,
  type PlatformProjectResourceFileStorageManifest,
  type PlatformProjectResourceFileTransactionListOptions,
  type PlatformProjectResourceFileTransactionListPage
} from "./platform_project_resource_file_persistence.js";
import {
  decodeProjectResourceCursor,
  type PlatformProjectResourceListFilters
} from "./platform_project_resource_persistence.js";
import { platformProjectResourceFileWriteOperations } from "./platform_project_resource_file_operations.js";
import {
  assertProjectResourceFileContentIntegrity,
  maxUploadedProjectResourceFileBytes,
  normalizeUploadedProjectResourceFiles,
  projectResourceFileMetadata
} from "./platform_project_resource_file_model.js";
import {
  applyResourceUpdate,
  applyProjectUpdate,
  applyProjectMemberRemoval,
  applyProjectMemberUpdate,
  assertProjectMemberManagementPermission,
  assertProjectResourcePermission,
  assertResourceFilesAvailable,
  assertSafeId,
  boundedLimit,
  buildProjectRecord,
  buildResourceRecord,
  normalizeProjectMembers,
  normalizeProjectRole,
  normalizeResourceStatus,
  normalizeStatus,
  nowIso,
  projectActor,
  projectHasMemberPrincipal,
  projectListResponse,
  projectMemberListResponse,
  projectResponse,
  resourceFileBranchListResponse,
  resourceFileBranchResponse,
  resourceFileAppendProjectionPlan,
  resourceFileCompactionProjectionPlan,
  resourceFileDeleteProjectionPlan,
  resourceFileReplaceProjectionPlan,
  resourceFileCompactionResponse,
  resourceFileListResponse,
  resourceFileWriteResponse,
  resourceFileTransactionListResponse,
  resourceListResponse,
  resourceResponse,
  resourceWriteResponse,
  resourceTypeListResponse,
  textValue,
  withoutInlineResourceFiles,
  withoutResourceFileReferences
} from "./platform_project_model.js";
import { PlatformProjectError } from "./platform_project_errors.js";
import {
  projectAccessAuditEvidence,
  projectAccessIsElevated
} from "./platform_project_access_elevation.js";
import { assertMarketplaceProjectMutationAllowed } from "./platform_project_marketplace_lock.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import {
  executePlatformDatasetKernelReadPlan,
  planPlatformDatasetKernelGovernedActiveViewRead,
  type PlatformDatasetKernelReadPlanResult
} from "../../core/persistence/platform_dataset_kernel_read_planner.js";
import {
  type PlatformDatasetKernelProjectionPublishResult
} from "../../core/persistence/platform_dataset_kernel_projection_writer.js";
import {
  platformDatasetKernelProjectionPublishReceiptFromActiveView
} from "../../core/persistence/platform_dataset_kernel_projection_receipt.js";
import {
  commitPlatformDatasetKernelProjectionWriteBatch
} from "../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import {
  PlatformPersistenceConflictError,
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../core/persistence/platform_persistence_helpers.js";
import { createPlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import {
  platformTenantScope,
  type ResolvedPlatformTenantScope
} from "../tenancy/platform_tenant_scope.js";
import { stageProjectResourceFileBlobsWithStore } from "./platform_project_resource_blob_staging.js";

export { PlatformProjectError } from "./platform_project_errors.js";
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

export const PROJECTS_AREA = "projects";
export const PROJECT_RESOURCE_FILE_BLOB_COLLECTION = "project-resource-files";
export const PROJECT_RESOURCE_FILE_NAME_SUMMARY_LIMIT = 25;
const PROJECT_RESOURCE_FILE_COMPLETE_SCAN_LIMIT = 10_000;
const PROJECT_RESOURCE_FILE_COMPLETE_SCAN_PAGE_LIMIT = 1_000;
const PROJECT_RESOURCE_FILE_BLOB_CLEANUP_SCAN_LIMIT = 50_000;
export const PROJECT_RESOURCE_SEARCH_MAX_TOTAL_LIMIT = 250000;
export const PROJECT_RECORD_TYPE = "project";
export const PROJECT_RESOURCE_RECORD_TYPE = "project-resource";
export const BUILT_IN_PROJECT_CREATED_AT = "2026-05-24T00:00:00.000Z";
export const BUILT_IN_PROJECT_ACTOR = "platform-admin";
export type ProjectTenantScope = Pick<
  PlatformProjectAccessOptions,
  "organizationId" | "spaceId" | "actor" | "actorGroups" | "unrestricted" | "elevation"
>;
export type ConfirmedProjectResourceFileProjectionPublish = {
  publishReceipt: NonNullable<PlatformDatasetKernelProjectionPublishResult["receipt"]>;
  activeView: NonNullable<PlatformDatasetKernelProjectionPublishResult["activeView"]>;
};
export type ProjectResourceFileListScope = ProjectTenantScope & {
  limit?: number;
  cursor?: string | null;
  endTransactionId?: string | null;
  branchName?: string | null;
  fallbackBranchNames?: readonly (string | null | undefined)[];
};
export type ProjectResourceFileTransactionListScope = ProjectTenantScope & { limit?: number; cursor?: string | null };
export type ProjectResourceFileBranchListScope = ProjectTenantScope & { limit?: number; cursor?: string | null };
export const BUILT_IN_PROJECT_DEFINITIONS = [
  OFFICIAL_DEMO_PROJECT,
  SQL_STUDIO_PROJECT,
  INTERNAL_PLATFORM_PROJECT_DEFINITION
];
export const CONVERGED_PROJECT_DEFINITIONS = [
  INTERNAL_PLATFORM_PROJECT_DEFINITION,
  HONG_KONG_SCHOOL_PROJECT,
  SINGAPORE_MARITIME_OPERATIONS_PROJECT
];
export const USER_VISIBLE_BUILT_IN_PROJECT_DEFINITIONS = [
  OFFICIAL_DEMO_PROJECT,
  SQL_STUDIO_PROJECT
];
export const USER_VISIBLE_CONVERGED_PROJECT_DEFINITIONS = [
  HONG_KONG_SCHOOL_PROJECT,
  SINGAPORE_MARITIME_OPERATIONS_PROJECT
];
export const BUILT_IN_RESOURCE_PROJECT_IDS = new Set(BUILT_IN_PROJECT_DEFINITIONS.map((project) => project.projectId));
export const USER_VISIBLE_BUILT_IN_PROJECT_IDS = new Set(USER_VISIBLE_BUILT_IN_PROJECT_DEFINITIONS.map((project) => project.projectId));
export type BuiltInProjectResourceResolver = (projectId: string) => PlatformProjectResourceRecord[];

export function projectResourceFileCompactionTransactionId(): string {
  return `project-file-compact-${randomUUID()}`;
}

export function projectResourceFileAppendTransactionId(): string {
  return `project-file-append-${randomUUID()}`;
}

export function projectResourceFileSnapshotTransactionId(): string {
  return `project-file-snapshot-${randomUUID()}`;
}

export function projectResourceFileDeleteTransactionId(): string {
  return `project-file-delete-${randomUUID()}`;
}

export function projectNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

export function projectTenant(scope: ProjectTenantScope = {}): ResolvedPlatformTenantScope {
  return platformTenantScope(scope);
}

export function projectResourceFileListOptions(scope: ProjectResourceFileListScope = {}): PlatformProjectResourceFileListOptions {
  const cursor = textValue(scope.cursor);
  const endTransactionId = textValue(scope.endTransactionId);
  const branchName = textValue(scope.branchName);
  let fallbackBranchNames: string[] = [];
  if (cursor) {
    try {
      decodeProjectResourceFileCursor(cursor);
    } catch {
      throw new PlatformProjectError("invalid resource file cursor", 400);
    }
  }
  if (endTransactionId) assertSafeId(endTransactionId, "invalid resource file transaction id");
  if (branchName) {
    try {
      normalizeProjectResourceFileBranchName(branchName);
      fallbackBranchNames = normalizeProjectResourceFileFallbackBranchNames(scope.fallbackBranchNames ?? []);
    } catch {
      throw new PlatformProjectError("invalid resource file branch name", 400);
    }
  } else if (scope.fallbackBranchNames?.some((branch) => textValue(branch))) {
    throw new PlatformProjectError("resource file fallback branches require a branch name", 400);
  }
  return {
    ...projectTenant(scope),
    limit: boundedProjectResourceFileListLimit(scope.limit),
    ...(cursor ? { cursor } : {}),
    ...(endTransactionId ? { endTransactionId } : {}),
    ...(branchName ? { branchName } : {}),
    ...(fallbackBranchNames.length ? { fallbackBranchNames } : {})
  };
}

export function projectResourceFileTransactionListOptions(
  scope: ProjectResourceFileTransactionListScope = {}
): PlatformProjectResourceFileTransactionListOptions {
  const cursor = textValue(scope.cursor);
  if (cursor) {
    try {
      decodeProjectResourceFileTransactionCursor(cursor);
    } catch {
      throw new PlatformProjectError("invalid resource file transaction cursor", 400);
    }
  }
  return {
    ...projectTenant(scope),
    limit: boundedProjectResourceFileListLimit(scope.limit),
    ...(cursor ? { cursor } : {})
  };
}

export function projectResourceFileBranchListOptions(
  scope: ProjectResourceFileBranchListScope = {}
): PlatformProjectResourceFileBranchListOptions {
  const cursor = textValue(scope.cursor);
  if (cursor) {
    try {
      decodeProjectResourceFileBranchCursor(cursor);
    } catch {
      throw new PlatformProjectError("invalid resource file branch cursor", 400);
    }
  }
  return {
    ...projectTenant(scope),
    limit: boundedProjectResourceFileListLimit(scope.limit),
    ...(cursor ? { cursor } : {})
  };
}

export function projectResourceFileBranchCreateOptions(
  request: PlatformProjectResourceFileBranchCreateRequest & ProjectTenantScope
): PlatformProjectResourceFileBranchCreateOptions {
  const transactionId = textValue(request.transactionId);
  const parentBranchName = textValue(request.parentBranchName);
  let branchName: string;
  try {
    branchName = normalizeProjectResourceFileBranchName(request.branchName);
    if (parentBranchName) normalizeProjectResourceFileBranchName(parentBranchName);
  } catch {
    throw new PlatformProjectError("invalid resource file branch name", 400);
  }
  if (transactionId) assertSafeId(transactionId, "invalid resource file transaction id");
  return {
    ...projectTenant(request),
    branchName,
    createdBy: projectActor(request.actor),
    ...(transactionId ? { transactionId } : {}),
    ...(parentBranchName ? { parentBranchName } : {})
  };
}

export function builtInProjectRecord(definition: PlatformProjectDefinition): PlatformProjectRecord {
  const createdAt = definition.createdAt ?? BUILT_IN_PROJECT_CREATED_AT;
  const createdBy = definition.createdBy ?? BUILT_IN_PROJECT_ACTOR;
  const updatedAt = definition.updatedAt ?? createdAt;
  const updatedBy = definition.updatedBy ?? createdBy;
  return {
    projectId: definition.projectId,
    name: definition.projectName,
    description: definition.description,
    portfolio: definition.portfolio,
    role: "owner",
    status: "active",
    icon: definition.kind === "system" ? "cog" : "folder-open",
    createdAt,
    createdBy,
    updatedAt,
    updatedBy,
    tags: [...definition.tags],
    members: normalizeProjectMembers([], createdBy, createdAt),
    metadata: {
      source: "platform-project-definition",
      kind: definition.kind,
      defaultSection: definition.defaultSection,
      ...(definition.seedDatasetId ? { seedDatasetId: definition.seedDatasetId } : {}),
      ...(definition.workflowId ? { workflowId: definition.workflowId } : {})
    }
  };
}

export function builtInProjectRecordById(projectId: string): PlatformProjectRecord | null {
  const definition = [
    ...BUILT_IN_PROJECT_DEFINITIONS,
    HONG_KONG_SCHOOL_PROJECT,
    SINGAPORE_MARITIME_OPERATIONS_PROJECT
  ].find((project) => project.projectId === projectId);
  return definition ? builtInProjectRecord(definition) : null;
}

export function builtInProjectResourceRecords(projectId: string): PlatformProjectResourceRecord[] {
  if (projectId === OFFICIAL_DEMO_PROJECT_ID) return officialDemoProjectResourceRecords();
  return [];
}

export function mergeBuiltInProjects(projects: PlatformProjectRecord[]): PlatformProjectRecord[] {
  const seen = new Set(projects.map((project) => project.projectId));
  return [
    ...USER_VISIBLE_CONVERGED_PROJECT_DEFINITIONS
      .filter((definition) => !seen.has(definition.projectId))
      .map(builtInProjectRecord),
    ...projects
  ];
}

export async function convergeBuiltInProjectCatalog(
  persistence: PlatformPersistenceService,
  storage: PlatformStorageOptions = {},
  tenantScope: ProjectTenantScope = {}
): Promise<void> {
  const namespace = projectNamespace(storage);
  const tenant = projectTenant(tenantScope);
  const projectPersistence = requireProjectResourcePersistence(requireProjectPersistence(persistence));
  await persistence.ready();
  const missingProjects: PlatformProjectRecord[] = [];
  for (const definition of CONVERGED_PROJECT_DEFINITIONS) {
    const existing = await projectPersistence.getProject(namespace, definition.projectId, tenant);
    if (!existing) missingProjects.push(builtInProjectRecord(definition));
  }
  if (!missingProjects.length) return;
  await persistence.writeBatch(missingProjects.map((project) => ({
    kind: "project.upsert" as const,
    namespace,
    ...tenant,
    expectedUpdatedAt: null,
    project
  })));
}

export function isUserVisibleProject(project: PlatformProjectRecord): boolean {
  return !isInternalPlatformProjectId(project.projectId) && project.metadata?.kind !== "system";
}

export function projectVisibleToActor(
  project: PlatformProjectRecord,
  actor: string | undefined,
  actorGroups: string[] = []
): boolean {
  const principal = projectAccessPrincipal(actor, actorGroups);
  if (!principal) return true;
  if (USER_VISIBLE_BUILT_IN_PROJECT_IDS.has(project.projectId)) return true;
  if (isInternalPlatformProjectId(project.projectId) || project.metadata?.kind === "system") return false;
  return projectHasMemberPrincipal(project, principal);
}

export function projectAccessPrincipal(actor: string | undefined, actorGroups: string[] = []): { actor?: string; groups?: string[] } | undefined {
  const principalActor = textValue(actor);
  const groups = actorGroups.map(textValue).filter((value): value is string => Boolean(value));
  if (!principalActor && !groups.length) return undefined;
  return {
    ...(principalActor ? { actor: principalActor } : {}),
    ...(groups.length ? { groups } : {})
  };
}

export function hydrateProjectRecord(project: PlatformProjectRecord): PlatformProjectRecord {
  const createdBy = textValue(project.createdBy) ?? "platform-admin";
  const createdAt = textValue(project.createdAt) ?? nowIso();
  return {
    ...project,
    role: normalizeProjectRole(project.role) ?? "owner",
    members: normalizeProjectMembers(project.members, createdBy, createdAt)
  };
}

export function requireProjectPersistence(
  persistence?: PlatformPersistenceService
): PlatformPersistenceService {
  if (!persistence) {
    throw new PlatformProjectError("PostgreSQL persistence is required for Project storage", 503);
  }
  return persistence;
}

export function requireProjectResourceFilePersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["projectResourceFiles"]> {
  if (!persistence.projectResourceFiles) {
    throw new PlatformProjectError("PostgreSQL project resource file persistence is required for Project resource files", 503);
  }
  return persistence.projectResourceFiles;
}

export function requireProjectResourcePersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["projectResources"]> {
  if (!persistence.projectResources) {
    throw new PlatformProjectError("PostgreSQL project persistence is required for Project storage", 503);
  }
  return persistence.projectResources;
}

export async function projectResourceFileDatasetKernelRead(
  persistence: PlatformPersistenceService | undefined,
  storage: PlatformStorageOptions,
  projectId: string,
  resourceId: string,
  options: ProjectResourceFileListScope
): Promise<ProjectResourceFileDatasetKernelRead | undefined> {
  if (options.endTransactionId || options.branchName || typeof persistence?.listRecords !== "function") return undefined;
  const readPlan = planPlatformDatasetKernelGovernedActiveViewRead(
    {
      datasetId: projectResourceFileDatasetId(projectId, resourceId),
      projectId,
      resourceId
    },
    {
      namespace: projectNamespace(storage),
      ...projectTenant(options),
      limit: 1
    },
    { proofMode: "projection_head" }
  );
  const readResult = await executePlatformDatasetKernelReadPlan(persistence, readPlan);
  return {
    ...(readResult.read.status === "ready" ? { activeView: readResult.read.activeView } : {}),
    kernelRead: projectResourceFileDatasetKernelReadDiagnostic(readResult)
  };
}

export interface ProjectResourceFileDatasetKernelRead {
  activeView?: PlatformDatasetKernelActiveView;
  kernelRead: NonNullable<PlatformProjectResourceFileStorageKernelMetadata["kernelRead"]>;
}

export function projectResourceFileDatasetKernelReadDiagnostic(
  result: PlatformDatasetKernelReadPlanResult
): NonNullable<PlatformProjectResourceFileStorageKernelMetadata["kernelRead"]> {
  return {
    kind: "project_resource_file_dataset_kernel_read_diagnostic",
    datasetId: result.plan.dataset.datasetId,
    planId: result.plan.planId,
    status: result.read.status,
    recommendedAction: result.recommendedAction,
    ...(result.failedProofStep ? { failedProofStep: result.failedProofStep } : {}),
    ...(result.read.activeView?.transactionId ? { activeViewTransactionId: result.read.activeView.transactionId } : {}),
    ...(result.read.ledgerTransactionId ? { ledgerTransactionId: result.read.ledgerTransactionId } : {})
  };
}

export async function writeResourceRecordWithDatasetKernelProjection(
  options: {
    appRoot: string;
    resource: PlatformProjectResourceRecord;
    eventType: string;
    storage?: PlatformStorageOptions;
    persistence?: PlatformPersistenceService;
    uploadedFiles?: PlatformProjectResourceFileBlob[];
    deleteFiles?: boolean;
    tenantScope?: ProjectTenantScope;
    fileWriteMode?: "append" | "replace";
    fileTransaction: { transactionId: string; committedAt: string };
    writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
    expectedUpdatedAt?: string | null;
    additionalOperations?: readonly PlatformPersistenceWriteOperation[];
  }
): Promise<PlatformDatasetKernelProjectionPublishResult> {
  const storage = options.storage ?? {};
  const uploadedFiles = options.uploadedFiles ?? [];
  const deleteFiles = options.deleteFiles ?? false;
  const tenantScope = options.tenantScope ?? {};
  const persistenceService = requireProjectPersistence(options.persistence);
  try {
    requireProjectResourceFilePersistence(persistenceService);
    const namespace = projectNamespace(storage);
    const tenant = projectTenant(tenantScope);
    const stagedFiles = await stageProjectResourceFileBlobs(
      options.appRoot,
      storage,
      uploadedFiles,
      options.resource.projectId,
      options.resource.resourceId,
      tenantScope
    );
    const operations = [
      ...resourceWriteOperations(
        options.resource,
        options.eventType,
        storage,
        stagedFiles,
        deleteFiles,
        tenantScope,
        options.fileWriteMode ?? "replace",
        options.fileTransaction,
        options.expectedUpdatedAt
      ),
      ...(options.additionalOperations ?? [])
    ];
    return await commitPlatformDatasetKernelProjectionWriteBatch(persistenceService, operations, options.writeProjection, {
      namespace,
      ...tenant
    });
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist platform project resource");
    throw error;
  }
}

export function confirmedProjectResourceFileProjectionPublish(
  result: PlatformDatasetKernelProjectionPublishResult,
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel
): ConfirmedProjectResourceFileProjectionPublish {
  const activeView = result.activeView;
  if (!activeView) {
    throw new PlatformProjectError("DatasetKernel projection did not publish an active view for project resource file writes", 500);
  }
  const publishReceipt = result.receipt?.activeView
    ? result.receipt
    : platformDatasetKernelProjectionPublishReceiptFromActiveView(
      writeProjection,
      activeView,
      result.receipt?.status ?? "published"
    );
  if (!publishReceipt) {
    throw new PlatformProjectError("DatasetKernel projection did not publish an active view for project resource file writes", 500);
  }
  return {
    publishReceipt,
    activeView
  };
}

export function projectResourceFileDatasetId(projectId: string, resourceId: string): string {
  return `project-resource:${projectId}:${resourceId}`;
}

export async function writeProjectRecord(
  _appRoot: string,
  project: PlatformProjectRecord,
  eventType: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: ProjectTenantScope = {},
  expectedUpdatedAt?: string | null
): Promise<void> {
  projectAccessIsElevated(tenantScope, "project.manage", { projectId: project.projectId });
  const persistenceService = requireProjectPersistence(persistence);
  try {
    const namespace = projectNamespace(storage);
    const tenant = projectTenant(tenantScope);
    const authorization = projectAccessAuditEvidence(tenantScope, "project.manage", { projectId: project.projectId });
    await persistenceService.writeBatch([
      {
        kind: "project.upsert",
        namespace,
        ...tenant,
        project,
        ...(expectedUpdatedAt !== undefined ? { expectedUpdatedAt } : {})
      },
      {
        kind: "event.append",
        event: {
          namespace,
          ...tenant,
          area: PROJECTS_AREA,
          eventType,
          recordId: project.projectId,
          payload: {
            event: eventType,
            projectId: project.projectId,
            name: project.name,
            portfolio: project.portfolio,
            status: project.status,
            updatedAt: project.updatedAt,
            updatedBy: project.updatedBy,
            ...(authorization ? { authorization } : {})
          }
        }
      }
    ]);
  } catch (error) {
    if (error instanceof PlatformPersistenceConflictError) {
      throw new PlatformProjectError("project changed before atomic write; reload and retry", 409);
    }
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist platform project");
    throw error;
  }
}

export function resourceWriteOperations(
  resource: PlatformProjectResourceRecord,
  eventType: string,
  storage: PlatformStorageOptions = {},
  uploadedFiles: PlatformProjectResourceFileBlob[] = [],
  deleteFiles = false,
  tenantScope: ProjectTenantScope = {},
  fileWriteMode: "append" | "replace" = "replace",
  fileTransaction?: { transactionId: string; committedAt: string },
  expectedUpdatedAt?: string | null
): PlatformPersistenceWriteOperation[] {
  const resourceTarget = {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceType: resource.resourceType
  };
  projectAccessIsElevated(tenantScope, "resource.write", resourceTarget);
  const namespace = projectNamespace(storage);
  const tenant = projectTenant(tenantScope);
  const authorization = projectAccessAuditEvidence(tenantScope, "resource.write", resourceTarget);
  const fileOperations = platformProjectResourceFileWriteOperations({
    deleteFiles,
    files: uploadedFiles,
    namespace,
    ...tenant,
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    supportsResourceFilePersistence: true,
    ...(deleteFiles ? { deletedBy: resource.updatedBy } : {}),
    ...(fileTransaction ? fileTransaction : {}),
    writeMode: fileWriteMode
  });
  return [
    {
      kind: "project-resource.upsert",
      namespace,
      ...tenant,
      resource: withoutInlineResourceFiles(resource),
      ...(expectedUpdatedAt !== undefined ? { expectedUpdatedAt } : {})
    },
    ...fileOperations,
    {
      kind: "event.append",
      event: {
        namespace,
        ...tenant,
        area: PROJECTS_AREA,
        eventType,
        recordId: resource.resourceId,
        payload: {
          event: eventType,
          projectId: resource.projectId,
          resourceId: resource.resourceId,
          resourceType: resource.resourceType,
          kind: resource.kind,
          status: resource.status,
          updatedAt: resource.updatedAt,
          updatedBy: resource.updatedBy,
          ...(authorization ? { authorization } : {})
        }
      }
    }
  ];
}

export function resourceDeleteOperations(
  resource: PlatformProjectResourceRecord,
  actor: string,
  storage: PlatformStorageOptions = {},
  tenantScope: ProjectTenantScope = {},
  deletedAt = nowIso()
): PlatformPersistenceWriteOperation[] {
  const resourceTarget = {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceType: resource.resourceType
  };
  projectAccessIsElevated(tenantScope, "resource.delete", resourceTarget);
  const namespace = projectNamespace(storage);
  const tenant = projectTenant(tenantScope);
  const authorization = projectAccessAuditEvidence(tenantScope, "resource.delete", resourceTarget);
  return [
    ...resourceHardDeleteOperations(resource, storage, tenantScope),
    {
      kind: "event.append",
      event: {
        namespace,
        ...tenant,
        area: PROJECTS_AREA,
        eventType: "project.resource.permanently_deleted",
        recordId: resource.resourceId,
        payload: {
          event: "project.resource.permanently_deleted",
          projectId: resource.projectId,
          resourceId: resource.resourceId,
          resourceType: resource.resourceType,
          kind: resource.kind,
          status: resource.status,
          deletedAt,
          deletedBy: actor,
          ...(authorization ? { authorization } : {})
        }
      }
    }
  ];
}

function resourceHardDeleteOperations(
  resource: Pick<PlatformProjectResourceRecord, "projectId" | "resourceId">,
  storage: PlatformStorageOptions = {},
  tenantScope: ProjectTenantScope = {}
): PlatformPersistenceWriteOperation[] {
  const namespace = projectNamespace(storage);
  const tenant = projectTenant(tenantScope);
  return [{
    kind: "project-resource.delete",
    namespace,
    ...tenant,
    projectId: resource.projectId,
    resourceId: resource.resourceId
  }];
}

export function deletedProjectResourceRecord(
  resource: PlatformProjectResourceRecord,
  actor: string,
  deletedAt = nowIso()
): PlatformProjectResourceRecord {
  return withoutResourceFileReferences({
    ...resource,
    status: "deleted",
    updatedAt: deletedAt,
    updatedBy: actor,
    metadata: {
      ...(resource.metadata ?? {}),
      deleted: true,
      deletedAt,
      deletedBy: actor,
      tombstone: true
    }
  });
}

export function resourceTombstoneDeleteOperations(
  resource: PlatformProjectResourceRecord,
  actor: string,
  storage: PlatformStorageOptions = {},
  tenantScope: ProjectTenantScope = {},
  deleteExisting = false,
  deletedAt = nowIso()
): PlatformPersistenceWriteOperation[] {
  const resourceTarget = {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceType: resource.resourceType
  };
  projectAccessIsElevated(tenantScope, "resource.delete", resourceTarget);
  const namespace = projectNamespace(storage);
  const tenant = projectTenant(tenantScope);
  const authorization = projectAccessAuditEvidence(tenantScope, "resource.delete", resourceTarget);
  const tombstone = deletedProjectResourceRecord(resource, actor, deletedAt);
  return [
    ...(deleteExisting ? resourceHardDeleteOperations(resource, storage, tenantScope) : []),
    {
      kind: "project-resource.upsert",
      namespace,
      ...tenant,
      resource: tombstone
    },
    {
      kind: "event.append",
      event: {
        namespace,
        ...tenant,
        area: PROJECTS_AREA,
        eventType: "project.resource.permanently_deleted",
        recordId: resource.resourceId,
        payload: {
          event: "project.resource.permanently_deleted",
          projectId: resource.projectId,
          resourceId: resource.resourceId,
          resourceType: resource.resourceType,
          kind: resource.kind,
          status: "deleted",
          deletedAt,
          deletedBy: actor,
          ...(authorization ? { authorization } : {})
        }
      }
    }
  ];
}

export async function writeResourceRecord(
  appRoot: string,
  resource: PlatformProjectResourceRecord,
  eventType: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  uploadedFiles: PlatformProjectResourceFileBlob[] = [],
  deleteFiles = false,
  tenantScope: ProjectTenantScope = {},
  fileWriteMode: "append" | "replace" = "replace",
  fileTransaction?: { transactionId: string; committedAt: string },
  expectedUpdatedAt?: string | null
): Promise<void> {
  const persistenceService = requireProjectPersistence(persistence);
  try {
    if (uploadedFiles.length || deleteFiles) {
      requireProjectResourceFilePersistence(persistenceService);
    }
    const namespace = projectNamespace(storage);
    const stagedFiles = await stageProjectResourceFileBlobs(
      appRoot,
      storage,
      uploadedFiles,
      resource.projectId,
      resource.resourceId,
      tenantScope
    );
    await persistenceService.writeBatch(resourceWriteOperations(
      resource,
      eventType,
      storage,
      stagedFiles,
      deleteFiles,
      tenantScope,
      fileWriteMode,
      fileTransaction,
      expectedUpdatedAt
    ));
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist platform project resource");
    throw error;
  }
}

export async function stageProjectResourceFileBlobs(
  appRoot: string,
  storage: PlatformStorageOptions,
  files: PlatformProjectResourceFileBlob[],
  projectId: string,
  resourceId: string,
  tenantScope: ProjectTenantScope = {}
): Promise<PlatformProjectResourceFileBlob[]> {
  if (!files.length) return files;
  assertSafeId(projectId, "invalid project id");
  assertSafeId(resourceId, "invalid resource id");
  const store = createPlatformBlobStore(appRoot, {
    ...storage,
    namespace: projectNamespace(storage)
  });
  const tenant = projectTenant(tenantScope);
  const collection = projectResourceFileBlobCollection(projectId, resourceId, tenantScope);
  return stageProjectResourceFileBlobsWithStore(store, collection, files, tenant);
}

export interface ProjectResourceFileBlobCleanupResult {
  activeManifestBlobRefs: number;
  deletedBlobRefs: string[];
  deletedBlobs: number;
  orphanCandidates: number;
  remainingBlobs: number;
  scannedBlobs: number;
}

function nextProjectResourceFilePaginationCursor(
  nextCursor: string | undefined,
  seenCursors: Set<string>,
  subject: string
): string | undefined {
  if (!nextCursor) return undefined;
  if (seenCursors.has(nextCursor)) {
    throw new Error(`${subject} pagination cursor did not advance`);
  }
  seenCursors.add(nextCursor);
  return nextCursor;
}

export async function cleanupProjectResourceFileOrphanBlobs(
  appRoot: string,
  projectId: string,
  resourceId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: ProjectTenantScope = {}
): Promise<ProjectResourceFileBlobCleanupResult> {
  assertSafeId(projectId, "invalid project id");
  assertSafeId(resourceId, "invalid resource id");
  const persistenceService = requireProjectPersistence(persistence);
  const filePersistence = requireProjectResourceFilePersistence(persistenceService);
  const namespace = projectNamespace(storage);
  const tenant = projectTenant(tenantScope);
  const store = createPlatformBlobStore(appRoot, storage);
  if (!store.listPage) {
    throw new Error("paginated platform blob listing is required for orphan cleanup");
  }
  const collection = projectResourceFileBlobCollection(projectId, resourceId, tenantScope);
  const activeBlobRefs = new Set<string>();
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  let filePageCount = 0;
  let scannedFileRecords = 0;
  do {
    filePageCount += 1;
    if (filePageCount > PROJECT_RESOURCE_FILE_COMPLETE_SCAN_PAGE_LIMIT) {
      throw new Error("project resource file blob cleanup exceeded the file page budget");
    }
    const page = await filePersistence.listFiles(namespace, projectId, resourceId, {
      ...tenant,
      limit: 500,
      ...(cursor ? { cursor } : {})
    });
    if (scannedFileRecords + page.files.length > PROJECT_RESOURCE_FILE_COMPLETE_SCAN_LIMIT) {
      throw new Error("project resource file blob cleanup exceeded the file record budget");
    }
    scannedFileRecords += page.files.length;
    for (const file of page.files) {
      const manifest = await filePersistence.getFileStorageReference?.(namespace, projectId, resourceId, file.fileId, tenant);
      const blobRef = manifest?.storage.kind === "blob-ref" ? manifest.storage.blobRef : undefined;
      if (blobRef) activeBlobRefs.add(blobRef);
    }
    cursor = nextProjectResourceFilePaginationCursor(
      page.nextCursor,
      seenCursors,
      "project resource file blob cleanup"
    );
  } while (cursor);

  const deletedBlobRefs: string[] = [];
  const orphanBlobRefs = new Set<string>();
  let scannedBlobs = 0;
  let blobPageCount = 0;
  cursor = undefined;
  seenCursors.clear();
  do {
    blobPageCount += 1;
    if (blobPageCount > PROJECT_RESOURCE_FILE_COMPLETE_SCAN_PAGE_LIMIT) {
      throw new Error("project resource file blob cleanup exceeded the blob page budget");
    }
    const page = await store.listPage({
      collection,
      limit: 500,
      ...(cursor ? { cursor } : {})
    });
    if (scannedBlobs + page.blobs.length > PROJECT_RESOURCE_FILE_BLOB_CLEANUP_SCAN_LIMIT) {
      throw new Error("project resource file blob cleanup exceeded the blob record budget");
    }
    for (const blob of page.blobs) {
      scannedBlobs += 1;
      if (!activeBlobRefs.has(blob.blobRef)) {
        orphanBlobRefs.add(blob.blobRef);
      }
    }
    cursor = nextProjectResourceFilePaginationCursor(
      page.nextCursor,
      seenCursors,
      "project resource file blob cleanup"
    );
  } while (cursor);
  for (const blobRef of orphanBlobRefs) {
    if (await store.delete(blobRef)) {
      deletedBlobRefs.push(blobRef);
    }
  }

  let remainingBlobs = 0;
  blobPageCount = 0;
  cursor = undefined;
  seenCursors.clear();
  do {
    blobPageCount += 1;
    if (blobPageCount > PROJECT_RESOURCE_FILE_COMPLETE_SCAN_PAGE_LIMIT) {
      throw new Error("project resource file blob cleanup verification exceeded the page budget");
    }
    const page = await store.listPage({
      collection,
      limit: 500,
      ...(cursor ? { cursor } : {})
    });
    if (remainingBlobs + page.blobs.length > PROJECT_RESOURCE_FILE_BLOB_CLEANUP_SCAN_LIMIT) {
      throw new Error("project resource file blob cleanup verification exceeded the record budget");
    }
    remainingBlobs += page.blobs.length;
    cursor = nextProjectResourceFilePaginationCursor(
      page.nextCursor,
      seenCursors,
      "project resource file blob cleanup verification"
    );
  } while (cursor);
  return {
    activeManifestBlobRefs: activeBlobRefs.size,
    deletedBlobRefs,
    deletedBlobs: deletedBlobRefs.length,
    orphanCandidates: orphanBlobRefs.size,
    remainingBlobs,
    scannedBlobs
  };
}

export function projectResourceFileBlobCollection(
  projectId: string,
  resourceId: string,
  tenantScope: ProjectTenantScope = {}
): string {
  assertSafeId(projectId, "invalid project id");
  assertSafeId(resourceId, "invalid resource id");
  const tenant = projectTenant(tenantScope);
  const scopeDigest = createHash("sha256")
    .update(JSON.stringify({
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId,
      projectId,
      resourceId
    }))
    .digest("hex")
    .slice(0, 24);
  return `${PROJECT_RESOURCE_FILE_BLOB_COLLECTION}-${scopeDigest}`;
}

export async function readProjectRecord(
  _appRoot: string,
  projectId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: ProjectTenantScope = {}
): Promise<PlatformProjectRecord | null> {
  return (await readProjectRecordForWrite(_appRoot, projectId, storage, persistence, tenantScope)).project;
}

export interface PlatformProjectRecordForWrite {
  project: PlatformProjectRecord | null;
  expectedUpdatedAt: string | null;
}

export async function readProjectRecordForWrite(
  _appRoot: string,
  projectId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: ProjectTenantScope = {}
): Promise<PlatformProjectRecordForWrite> {
  assertSafeId(projectId, "invalid project id");
  try {
    const persistenceService = requireProjectPersistence(persistence);
    const tenant = projectTenant(tenantScope);
    const projectPersistence = requireProjectResourcePersistence(persistenceService);
    const project = await projectPersistence.getProject(projectNamespace(storage), projectId, tenant);
    if (project?.projectId === projectId) {
      const hydrated = hydrateProjectRecord(project);
      return { project: hydrated, expectedUpdatedAt: hydrated.updatedAt };
    }
    return { project: builtInProjectRecordById(projectId), expectedUpdatedAt: null };
  } catch (error) {
    if (error instanceof PlatformProjectError) throw error;
    rethrowConfiguredPersistenceError(requireProjectPersistence(persistence), error, "Read platform project");
    throw error;
  }
}

export async function assertResourceProjectPermission(
  appRoot: string,
  projectId: string,
  actor: string,
  action: PlatformProjectResourceAction,
  actorGroups: string[] = [],
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: ProjectTenantScope = {}
): Promise<void> {
  assertSafeId(projectId, "invalid project id");
  const project = await readProjectRecord(appRoot, projectId, storage, persistence, tenantScope);
  if (!project) throw new PlatformProjectError("project not found", 404);
  if (action !== "read") {
    assertMarketplaceProjectMutationAllowed(project, tenantScope, projectId);
  }
  assertProjectResourcePermission(project, projectAccessPrincipal(actor, actorGroups) ?? actor, action);
}

export async function readManageableProjectForMembers(
  appRoot: string,
  projectId: string,
  actor: string,
  actorGroups: string[] = [],
  unrestricted = false,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: ProjectTenantScope = {}
): Promise<PlatformProjectRecordForWrite & { project: PlatformProjectRecord }> {
  assertSafeId(projectId, "invalid project id");
  if (BUILT_IN_RESOURCE_PROJECT_IDS.has(projectId)) {
    throw new PlatformProjectError("built-in project members cannot be managed", 403);
  }
  const writable = await readProjectRecordForWrite(appRoot, projectId, storage, persistence, tenantScope);
  const project = writable.project;
  if (!project) throw new PlatformProjectError("project not found", 404);
  if (!unrestricted) {
    assertProjectMemberManagementPermission(project, projectAccessPrincipal(actor, actorGroups) ?? actor);
  }
  return { ...writable, project };
}

export async function readManageableProjectForUpdate(
  appRoot: string,
  projectId: string,
  actor: string,
  actorGroups: string[] = [],
  unrestricted = false,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: ProjectTenantScope = {}
): Promise<PlatformProjectRecordForWrite & { project: PlatformProjectRecord }> {
  assertSafeId(projectId, "invalid project id");
  if (isInternalPlatformProjectId(projectId)) {
    throw new PlatformProjectError("system project cannot be managed", 403);
  }
  const writable = await readProjectRecordForWrite(appRoot, projectId, storage, persistence, tenantScope);
  const project = writable.project;
  if (!project) throw new PlatformProjectError("project not found", 404);
  if (project.metadata?.kind === "system") {
    throw new PlatformProjectError("system project cannot be managed", 403);
  }
  if (!unrestricted) {
    assertProjectMemberManagementPermission(project, projectAccessPrincipal(actor, actorGroups) ?? actor);
  }
  return { ...writable, project };
}

export async function assertResourceProjectReadPermission(
  appRoot: string,
  projectId: string,
  actor: string | undefined,
  actorGroups: string[] = [],
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: ProjectTenantScope = {}
): Promise<void> {
  const readActor = textValue(actor);
  const principal = projectAccessPrincipal(readActor, actorGroups);
  assertSafeId(projectId, "invalid project id");
  if (BUILT_IN_RESOURCE_PROJECT_IDS.has(projectId)) return;
  if (!principal) throw new PlatformProjectError("project resource read is forbidden", 403);
  const project = await readProjectRecord(appRoot, projectId, storage, persistence, tenantScope);
  if (!project) throw new PlatformProjectError("project not found", 404);
  assertProjectResourcePermission(project, principal, "read");
}

export async function readResourceRecord(
  _appRoot: string,
  projectId: string,
  resourceId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: ProjectTenantScope = {},
  resolveBuiltInProjectResourceRecords: BuiltInProjectResourceResolver = builtInProjectResourceRecords
): Promise<PlatformProjectResourceRecord | null> {
  assertSafeId(projectId, "invalid project id");
  assertSafeId(resourceId, "invalid resource id");
  const builtInResource = resolveBuiltInProjectResourceRecords(projectId).find((resource) => resource.resourceId === resourceId) ?? null;
  const persistenceService = requireProjectPersistence(persistence);
  try {
    const tenant = projectTenant(tenantScope);
    const projectPersistence = requireProjectResourcePersistence(persistenceService);
    const resource = await projectPersistence.getResource(projectNamespace(storage), projectId, resourceId, tenant);
    if (resource?.status === "deleted") return null;
    return resource?.projectId === projectId ? resource : builtInResource;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Read platform project resource");
    throw error;
  }
}

export async function listPersistedResourceRecords(
  persistence: PlatformPersistenceService,
  projectId: string,
  status: PlatformProjectResourceStatus | null,
  storage: PlatformStorageOptions = {},
  tenantScope: ProjectTenantScope = {},
  limit = 500,
  cursor?: string | null,
  readShape?: "directory",
  metadataKeys?: readonly string[],
  omitPayloadKeys?: readonly string[],
  placement?: string | null,
  referenceKind?: string | null
): Promise<PlatformProjectResourceRecord[]> {
  const tenant = projectTenant(tenantScope);
  const projectPersistence = requireProjectResourcePersistence(persistence);
  if (cursor) {
    try {
      decodeProjectResourceCursor(cursor);
    } catch {
      throw new PlatformProjectError("invalid project resource cursor", 400);
    }
  }
  const filters: PlatformProjectResourceListFilters = {
    status,
    limit,
    ...(cursor ? { cursor } : {}),
    ...(readShape ? { readShape } : {}),
    ...(metadataKeys ? { metadataKeys } : {}),
    ...(omitPayloadKeys ? { omitPayloadKeys } : {}),
    ...(placement ? { placement } : {}),
    ...(referenceKind ? { referenceKind } : {})
  };
  return projectPersistence.listResources(projectNamespace(storage), projectId, filters, tenant);
}

export async function searchPersistedResourceRecords(
  persistence: PlatformPersistenceService,
  filters: {
    cursor?: string | null;
    limit?: number;
    projectId?: string | null;
    projectIds?: readonly string[];
    query?: string | null;
    resourceType?: string | null;
    placement?: string | null;
    referenceKind?: string | null;
    status: PlatformProjectResourceStatus | null;
    readShape?: "directory";
    metadataKeys?: readonly string[];
    omitPayloadKeys?: readonly string[];
  },
  storage: PlatformStorageOptions = {},
  tenantScope: ProjectTenantScope = {}
): Promise<PlatformProjectResourceRecord[]> {
  const tenant = projectTenant(tenantScope);
  const projectPersistence = requireProjectResourcePersistence(persistence);
  if (projectPersistence.searchResources) {
    return projectPersistence.searchResources(projectNamespace(storage), filters, tenant);
  }
  return [];
}

export function mergeProjectResources(
  projected: PlatformProjectResourceRecord[],
  records: PlatformProjectResourceRecord[]
): PlatformProjectResourceRecord[] {
  const merged = new Map<string, PlatformProjectResourceRecord>();
  for (const resource of projected) merged.set(resource.resourceId, resource);
  for (const resource of records) merged.set(resource.resourceId, resource);
  return [...merged.values()];
}

export function resourceMatchesSearchQuery(resource: PlatformProjectResourceRecord, query: string): boolean {
  const terms = query.toLowerCase().split(/[^a-z0-9\u4e00-\u9fff]+/i).map((term) => term.trim()).filter(Boolean);
  if (!terms.length) return true;
  const haystack = [
    resource.name,
    resource.resourceId,
    resource.kind,
    resource.resourceType,
    resource.status,
    resource.section,
    resource.sourceUrl,
    ...(resource.tags ?? []),
    ...(resource.fileNames ?? []),
    safeJsonText(resource.metadata)
  ].filter(Boolean).join(" ").toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

export function safeJsonText(value: unknown): string {
  if (!value) return "";
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

export async function listResourceFileRecords(
  _appRoot: string,
  projectId: string,
  resourceId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: ProjectResourceFileListScope = {}
): Promise<PlatformProjectResourceFileListPage> {
  assertSafeId(projectId, "invalid project id");
  assertSafeId(resourceId, "invalid resource id");
  const officialDemoFiles = officialDemoResourceFileRecordsForResource(projectId, resourceId);
  if (officialDemoFiles) {
    const listOptions = projectResourceFileListOptions(tenantScope);
    const limit = listOptions.limit ?? boundedProjectResourceFileListLimit(undefined);
    return {
      files: officialDemoFiles.slice(0, limit),
      total: officialDemoFiles.length,
      limit
    };
  }
  const persistenceService = requireProjectPersistence(persistence);
  const filePersistence = requireProjectResourceFilePersistence(persistenceService);
  const listOptions = projectResourceFileListOptions(tenantScope);
  try {
    return await filePersistence.listFiles(projectNamespace(storage), projectId, resourceId, listOptions);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "List platform project resource files");
    throw error;
  }
}

export async function listAllResourceFileRecords(
  appRoot: string,
  projectId: string,
  resourceId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: ProjectResourceFileListScope = {}
): Promise<PlatformProjectResourceFileRecord[]> {
  const files: PlatformProjectResourceFileRecord[] = [];
  const seenCursors = new Set<string>();
  let cursor = textValue(tenantScope.cursor);
  let pageCount = 0;
  do {
    pageCount += 1;
    if (pageCount > PROJECT_RESOURCE_FILE_COMPLETE_SCAN_PAGE_LIMIT) {
      throw new Error("project resource file listing exceeded the page budget");
    }
    const page = await listResourceFileRecords(appRoot, projectId, resourceId, storage, persistence, {
      ...tenantScope,
      limit: 500,
      ...(cursor ? { cursor } : {})
    });
    if (files.length + page.files.length > PROJECT_RESOURCE_FILE_COMPLETE_SCAN_LIMIT) {
      throw new Error("project resource file listing exceeded the record budget");
    }
    files.push(...page.files);
    cursor = nextProjectResourceFilePaginationCursor(
      page.nextCursor,
      seenCursors,
      "project resource file listing"
    );
    if (cursor && files.length >= PROJECT_RESOURCE_FILE_COMPLETE_SCAN_LIMIT) {
      throw new Error("project resource file listing exceeded the record budget");
    }
  } while (cursor);
  return files;
}

export async function listResourceFileTransactionRecords(
  _appRoot: string,
  projectId: string,
  resourceId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: ProjectResourceFileTransactionListScope = {}
): Promise<PlatformProjectResourceFileTransactionListPage> {
  assertSafeId(projectId, "invalid project id");
  assertSafeId(resourceId, "invalid resource id");
  const persistenceService = requireProjectPersistence(persistence);
  const filePersistence = requireProjectResourceFilePersistence(persistenceService);
  if (!filePersistence.listTransactions) {
    throw new PlatformProjectError("project resource file transaction history is not available", 501);
  }
  const listOptions = projectResourceFileTransactionListOptions(tenantScope);
  try {
    return await filePersistence.listTransactions(projectNamespace(storage), projectId, resourceId, listOptions);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "List platform project resource file transactions");
    throw error;
  }
}

export async function listResourceFileBranchRecords(
  _appRoot: string,
  projectId: string,
  resourceId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: ProjectResourceFileBranchListScope = {}
): Promise<PlatformProjectResourceFileBranchListPage> {
  assertSafeId(projectId, "invalid project id");
  assertSafeId(resourceId, "invalid resource id");
  const persistenceService = requireProjectPersistence(persistence);
  const filePersistence = requireProjectResourceFilePersistence(persistenceService);
  if (!filePersistence.listBranches) {
    throw new PlatformProjectError("project resource file branches are not available", 501);
  }
  const listOptions = projectResourceFileBranchListOptions(tenantScope);
  try {
    return await filePersistence.listBranches(projectNamespace(storage), projectId, resourceId, listOptions);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "List platform project resource file branches");
    throw error;
  }
}

export async function createResourceFileBranchRecord(
  projectId: string,
  resourceId: string,
  request: PlatformProjectResourceFileBranchCreateRequest & ProjectTenantScope,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService
) {
  assertSafeId(projectId, "invalid project id");
  assertSafeId(resourceId, "invalid resource id");
  const persistenceService = requireProjectPersistence(persistence);
  const filePersistence = requireProjectResourceFilePersistence(persistenceService);
  if (!filePersistence.createBranch) {
    throw new PlatformProjectError("project resource file branches are not available", 501);
  }
  const branchOptions = projectResourceFileBranchCreateOptions(request);
  const authorization = projectAccessAuditEvidence(request, "resource.files.write", { projectId, resourceId });
  try {
    const branch = await filePersistence.createBranch(projectNamespace(storage), projectId, resourceId, branchOptions);
    if (!branch) {
      throw new PlatformProjectError("resource file transaction not found", 404);
    }
    await persistenceService.writeBatch([{
      kind: "event.append",
      event: {
        namespace: projectNamespace(storage),
        ...projectTenant(request),
        area: PROJECTS_AREA,
        eventType: "project.resource.file.branch.created",
        recordId: resourceId,
        payload: {
          event: "project.resource.file.branch.created",
          projectId,
          resourceId,
          branchName: branch.branchName,
          transactionId: branch.transactionId,
          parentBranchName: branch.parentBranchName,
          createdAt: branch.createdAt,
          createdBy: branch.createdBy,
          ...(authorization ? { authorization } : {})
        }
      }
    }]);
    return branch;
  } catch (error) {
    if (error instanceof PlatformProjectError) throw error;
    rethrowConfiguredPersistenceError(persistenceService, error, "Create platform project resource file branch");
    throw error;
  }
}

export async function readResourceFileMetadata(
  _appRoot: string,
  projectId: string,
  resourceId: string,
  fileId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: ProjectTenantScope = {}
): Promise<PlatformProjectResourceFileRecord | null> {
  assertSafeId(projectId, "invalid project id");
  assertSafeId(resourceId, "invalid resource id");
  assertSafeId(fileId, "invalid file id");
  const officialDemoFile = officialDemoResourceFileMetadata(projectId, resourceId, fileId);
  if (officialDemoFile !== undefined) return officialDemoFile;
  const persistenceService = requireProjectPersistence(persistence);
  const filePersistence = requireProjectResourceFilePersistence(persistenceService);
  try {
    return await filePersistence.getFileMetadata(projectNamespace(storage), projectId, resourceId, fileId, projectTenant(tenantScope));
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Read platform project resource file metadata");
    throw error;
  }
}

export function projectResourceFileMetadataFromStorageManifest(
  file: PlatformProjectResourceFileStorageManifest
): PlatformProjectResourceFileRecord {
  const { storage: _storage, ...metadata } = file;
  return metadata;
}

export async function readResourceFileStorageManifest(
  _appRoot: string,
  projectId: string,
  resourceId: string,
  fileId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: ProjectTenantScope = {}
): Promise<PlatformProjectResourceFileStorageManifest | null> {
  assertSafeId(projectId, "invalid project id");
  assertSafeId(resourceId, "invalid resource id");
  assertSafeId(fileId, "invalid file id");
  const persistenceService = requireProjectPersistence(persistence);
  const filePersistence = requireProjectResourceFilePersistence(persistenceService);
  if (!filePersistence.getFileStorageReference) return null;
  try {
    return await filePersistence.getFileStorageReference(projectNamespace(storage), projectId, resourceId, fileId, projectTenant(tenantScope));
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Read platform project resource file storage reference");
    throw error;
  }
}

export function localBlobStoreForProjectFiles(appRoot: string, storage: PlatformStorageOptions = {}) {
  return createPlatformBlobStore(appRoot, {
    ...storage,
    namespace: projectNamespace(storage)
  });
}


export function appendedResourceFileNames(
  resource: PlatformProjectResourceRecord,
  files: PlatformProjectResourceFileRecord[]
): string[] | undefined {
  const names = Array.from(new Set([
    ...(resource.fileNames ?? []),
    ...files.map((file) => file.fileName)
  ].map(textValue).filter((value): value is string => Boolean(value))));
  return names.length ? names.slice(0, PROJECT_RESOURCE_FILE_NAME_SUMMARY_LIMIT) : undefined;
}

export function normalizedProjectSearchProjectIds(values: readonly string[] | undefined): string[] {
  return Array.from(new Set((values ?? [])
    .map((value) => value.trim())
    .filter(Boolean)
  ));
}

export function boundedProjectResourceSearchTotalLimit(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Math.max(1, Math.min(Number.isFinite(parsed) ? Math.floor(parsed) : fallback, PROJECT_RESOURCE_SEARCH_MAX_TOTAL_LIMIT));
}

export function appendedResourceFileCount(
  resource: PlatformProjectResourceRecord,
  appendedFiles: PlatformProjectResourceFileRecord[]
): number {
  return resourceFileCount(resource) + appendedFiles.length;
}

export function resourceFileCount(resource: PlatformProjectResourceRecord): number {
  return typeof resource.fileCount === "number"
    ? resource.fileCount
    : resource.fileNames?.length ?? resource.files?.length ?? 0;
}

export async function readResourceFileContent(
  appRoot: string,
  projectId: string,
  resourceId: string,
  fileId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope: ProjectTenantScope = {}
): Promise<PlatformProjectResourceFileContentResponse | null> {
  assertSafeId(projectId, "invalid project id");
  assertSafeId(resourceId, "invalid resource id");
  assertSafeId(fileId, "invalid file id");
  const officialDemoContent = await readOfficialDemoResourceFileContent(appRoot, projectId, resourceId, fileId);
  if (officialDemoContent !== undefined) {
    if (!officialDemoContent) return null;
    assertProjectResourceFileContentIntegrity(officialDemoContent.file, officialDemoContent.content);
    return officialDemoContent;
  }
  const persistenceService = requireProjectPersistence(persistence);
  const filePersistence = requireProjectResourceFilePersistence(persistenceService);
  const storageManifest = await readResourceFileStorageManifest(appRoot, projectId, resourceId, fileId, storage, persistence, tenantScope);
  if (storageManifest?.storage.kind === "blob-ref") {
    const blobRef = storageManifest.storage.blobRef;
    if (!blobRef) throw new PlatformProjectError("resource file blob reference is missing", 500);
    const maxFileBytes = maxUploadedProjectResourceFileBytes();
    if (!Number.isSafeInteger(storageManifest.sizeBytes) || storageManifest.sizeBytes < 0 || storageManifest.sizeBytes > maxFileBytes) {
      throw new PlatformProjectError("resource file integrity check failed", 500);
    }
    const content = await readExactProjectResourceFileBlob(
      localBlobStoreForProjectFiles(appRoot, storage).stream(blobRef),
      storageManifest.sizeBytes,
      maxFileBytes
    );
    assertProjectResourceFileContentIntegrity(storageManifest, content);
    return { file: projectResourceFileMetadataFromStorageManifest(storageManifest), content };
  }
  let file: PlatformProjectResourceFileBlob | null = null;
  try {
    file = await filePersistence.readFile(projectNamespace(storage), projectId, resourceId, fileId, projectTenant(tenantScope));
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Read platform project resource file");
    throw error;
  }
  if (!file) return null;
  assertProjectResourceFileContentIntegrity(file, file.content);
  return { file: projectResourceFileMetadata(file), content: file.content };
}

export async function readExactProjectResourceFileBlob(
  stream: AsyncIterable<Buffer>,
  expectedBytes: number,
  maxBytes: number
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of stream) {
    totalBytes += chunk.byteLength;
    if (totalBytes > expectedBytes || totalBytes > maxBytes) {
      throw new PlatformProjectError("resource file integrity check failed", 500);
    }
    chunks.push(chunk);
  }
  if (totalBytes !== expectedBytes) {
    throw new PlatformProjectError("resource file integrity check failed", 500);
  }
  return Buffer.concat(chunks, totalBytes);
}

export async function* verifiedProjectResourceFileBlobStream(
  stream: AsyncIterable<Buffer>,
  expectedBytes: number,
  maxBytes: number,
  expectedSha256: string
): AsyncIterable<Buffer> {
  if (
    !Number.isSafeInteger(expectedBytes)
    || expectedBytes < 0
    || !Number.isSafeInteger(maxBytes)
    || maxBytes < 0
    || expectedBytes > maxBytes
    || !/^[a-f0-9]{64}$/u.test(expectedSha256)
  ) {
    throw new PlatformProjectError("resource file integrity check failed", 500);
  }
  const digest = createHash("sha256");
  let totalBytes = 0;
  for await (const value of stream) {
    const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
    totalBytes += chunk.byteLength;
    if (totalBytes > expectedBytes || totalBytes > maxBytes) {
      throw new PlatformProjectError("resource file integrity check failed", 500);
    }
    digest.update(chunk);
    yield chunk;
  }
  if (totalBytes !== expectedBytes || digest.digest("hex") !== expectedSha256) {
    throw new PlatformProjectError("resource file integrity check failed", 500);
  }
}
