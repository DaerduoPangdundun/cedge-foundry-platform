import type {ProjectCommandPorts} from "./commands/platform_project_command_contract.js";
import type {ProjectObjectEditWrite, ProjectObjectEditCommit} from "./model/platform_project_object_edit_journal.js";
import type { PlatformFreeApplicationPublication, PlatformFreeApplicationPublishRequest } from "#shared/applications";
import type { PlatformGeneratedJoinEdgeSnapshot } from "../../ontology/storage/platform_ontology_generated_join_edge_persistence.js";
import type {
  PIPELINE_DATASET_OUTPUT_COMMIT,
  PipelineDatasetOutputCommit,
  PipelineDatasetOutputCommitEvidence,
  PipelineDatasetOutputFileWrite
} from "./files/platform_project_pipeline_dataset_output.js";
import type {
  PlatformProjectCreateRequest,
  PlatformProjectActivityItem,
  PlatformProjectActivityResponse,
  PlatformProjectEffectiveAccess,
  PlatformProjectListResponse,
  PlatformProjectMemberDeleteRequest,
  PlatformProjectMemberListResponse,
  PlatformProjectMemberUpdateRequest,
  PlatformProjectOntologyAccessResponse,
  PlatformProjectOntologyCapability,
  PlatformProjectOntologyResourceAccessPolicy,
  PlatformProjectOntologyResourceAccessResponse,
  PlatformProjectOntologyResourceInventoryResponse,
  PlatformProjectOntologyResourceAccessDecision,
  PlatformProjectOntologyResourceAccessReason,
  PlatformProjectOntologyResourceEffectiveAccess,
  PlatformProjectOntologyResourceAccessUpdateRequest,
  PlatformProjectOntologyResourceCapability,
  PlatformProjectOntologyResourceKind,
  PlatformProjectPrincipalDirectoryResponse,
  PlatformProjectPrincipalDirectoryQuery,
  PlatformProjectPrincipalRecord,
  PlatformProjectRecord,
  PlatformProjectResourceAction,
  PlatformProjectResourceArchiveRequest,
  PlatformProjectResourceFileBranchCreateRequest,
  PlatformProjectResourceFileBranchListResponse,
  PlatformProjectResourceFileBranchResponse,
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceFileAppendRequest,
  PlatformProjectResourceFileCandidateResponse,
  PlatformProjectResourceFileReplaceRequest,
  PlatformProjectResourceFileStageRequest,
  PlatformProjectResourceFileCompactionRequest,
  PlatformProjectResourceFileCompactionResponse,
  PlatformProjectResourceFileDatasetKernelReadDiagnostic,
  PlatformProjectResourceFileLookupResponse,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceFileResponse,
  PlatformProjectResourceFileTransactionResponse,
  PlatformProjectResourceFileWriteResponse,
  PlatformProjectResourceListResponse,
  PlatformProjectResourcePlacement,
  PlatformProjectResourceRecord,
  PlatformProjectResourceReference,
  PlatformProjectResourceReleaseCreateRequest,
  PlatformProjectResourceReleaseExecutionAction,
  PlatformProjectResourceReleaseExecutionRecord,
  PlatformProjectResourceReleaseListResponse,
  PlatformProjectResourceReleasePublishRequest,
  PlatformProjectResourceReleaseRollbackRecord,
  PlatformProjectResourceReleaseRollbackRequest,
  PlatformProjectResourceReleaseTransactionRecord,
  PlatformProjectResourceReleaseResponse,
  PlatformProjectResourceReleaseValidationRequest,
  PlatformProjectResourceReleaseValidationResponse,
  PlatformProjectResourceResponse,
  PlatformProjectResourceTypeListResponse,
  PlatformProjectResourceUpdateRequest,
  PlatformProjectResponse,
  PlatformProjectUpdateRequest
} from "#shared/projects";
import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";

export type PlatformProjectFreeApplicationPublishRequest = PlatformProjectAccessOptions & {
  expectedUpdatedAt: string;
  sourceTransactionCommittedAt: string;
  publication: Omit<PlatformFreeApplicationPublication, "artifact" | "publishedAt" | "publishedBy">;
  artifact: { html: string; sha256: string };
};

export type PlatformProjectResourceFileReplacement = PlatformProjectResourceFileReplaceRequest & PlatformProjectAccessOptions & {
  objectEdit?: ProjectObjectEditWrite;
  freeApplicationSource?: {
    expectedHead?: { transactionId: string; committedAt: string };
    draft?: PlatformFreeApplicationPublishRequest | null;
  };
};

export type {
  PlatformProjectCreateRequest,
  PlatformProjectActivityItem,
  PlatformProjectActivityResponse,
  PlatformProjectEffectiveAccess,
  PlatformProjectListResponse,
  PlatformProjectMemberDeleteRequest,
  PlatformProjectMemberListResponse,
  PlatformProjectMemberRecord,
  PlatformProjectMemberUpdateRequest,
  PlatformProjectOntologyAccessResponse,
  PlatformProjectOntologyCapability,
  PlatformProjectOntologyResourceAccessPolicy,
  PlatformProjectOntologyResourceAccessResponse,
  PlatformProjectOntologyResourceInventoryResponse,
  PlatformProjectOntologyResourceAccessDecision,
  PlatformProjectOntologyResourceAccessReason,
  PlatformProjectOntologyResourceEffectiveAccess,
  PlatformProjectOntologyResourceAccessUpdateRequest,
  PlatformProjectOntologyResourceCapability,
  PlatformProjectOntologyResourceKind,
  PlatformProjectPrincipalDirectoryResponse,
  PlatformProjectPrincipalDirectoryQuery,
  PlatformProjectPrincipalRecord,
  PlatformProjectRecord,
  PlatformProjectResourceAction,
  PlatformProjectResourceArchiveRequest,
  PlatformProjectResourceCreateMode,
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceFileAppendRequest,
  PlatformProjectResourceFileCandidateResponse,
  PlatformProjectResourceFileReplaceRequest,
  PlatformProjectResourceFileStageRequest,
  PlatformProjectResourceFileCompactionRequest,
  PlatformProjectResourceFileCompactionResponse,
  PlatformProjectResourceFileBranchCreateRequest,
  PlatformProjectResourceFileBranchListResponse,
  PlatformProjectResourceFileBranchRecord,
  PlatformProjectResourceFileBranchResponse,
  PlatformProjectResourceFileListResponse,
  PlatformProjectResourceFileLookupResponse,
  PlatformProjectResourceFileMetadata,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceFileResponse,
  PlatformProjectResourceFileDatasetKernelReadDiagnostic,
  PlatformProjectResourceFileWriteResponse,
  PlatformProjectResourceFileStorageKernelMetadata,
  PlatformProjectResourceFileStorageReadSurfaceContract,
  PlatformProjectResourceFileStorageReadSurfaceSource,
  PlatformProjectResourceFileTransactionRecord,
  PlatformProjectResourceFileTransactionResponse,
  PlatformProjectResourceKind,
  PlatformProjectResourceListResponse,
  PlatformProjectResourcePlacement,
  PlatformProjectResourceRecord,
  PlatformProjectResourceReference,
  PlatformProjectResourceReleaseCreateRequest,
  PlatformProjectResourceReleaseExecutionAction,
  PlatformProjectResourceReleaseExecutionOutcome,
  PlatformProjectResourceReleaseExecutionRecord,
  PlatformProjectResourceReleaseListResponse,
  PlatformProjectResourceReleasePublishRequest,
  PlatformProjectResourceReleaseRollbackRecord,
  PlatformProjectResourceReleaseRollbackRequest,
  PlatformProjectResourceReleaseTransactionRecord,
  PlatformProjectResourceReleaseResponse,
  PlatformProjectResourceReleaseValidationRequest,
  PlatformProjectResourceReleaseValidationResponse,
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
  PlatformProjectStorageRecord,
  PlatformProjectStatus
} from "#shared/projects";

export interface PlatformProjectResourceFileContentResponse {
  file: PlatformProjectResourceFileRecord;
  content: Buffer;
}

export interface PlatformProjectResourceFileStreamResponse {
  file: PlatformProjectResourceFileRecord;
  contentStream: AsyncIterable<Buffer>;
}

export interface PlatformProjectAccessOptions {
  actor?: string;
  actorGroups?: string[];
  /** Server-verified account permissions; never accepted from request bodies. */
  actorPermissions?: string[];
  /** Server-verified security markings; never accepted from request bodies. */
  actorMarkingIds?: string[];
  organizationId?: string;
  spaceId?: string;
  /** Required audit evidence for elevated project access. */
  elevation?: PlatformProjectAccessElevation;
  /** @deprecated Use only together with elevation; naked boolean elevation is rejected at governed boundaries. */
  unrestricted?: boolean;
}

/** Agent Studio uses this marker when it plans a draft and resource rename in the same transaction. */
export const AGENT_LIFECYCLE_RESOURCE_RENAME = Symbol("project.resource.agent-lifecycle-rename");

export type PlatformProjectAccessElevation =
  | {
      kind: "platform_permission";
      principalId: string;
      permission: "project.manage" | "platform.admin";
      reason: "project.manage" | "platform.admin";
    }
  | {
      kind: "service";
      serviceId: string;
      reason: string;
      scope:
        | { kind: "tenant" }
        | { kind: "project"; projectId: string }
        | { kind: "resource"; projectId: string; resourceId: string; resourceType?: string };
    };

export interface PlatformProjectResourceAtomicUpdate {
  resourceId: string;
  request: PlatformProjectResourceUpdateRequest;
}

export interface PlatformProjectResourceCreateOperationsResult {
  resource: PlatformProjectResourceRecord;
  operations: PlatformPersistenceWriteOperation[];
}

export interface PlatformProjectResourceDeleteOperationsResult {
  resource: PlatformProjectResourceRecord;
  operations: PlatformPersistenceWriteOperation[];
}

export interface PlatformProjectResourceBatchCreateOperationsResult {
  resources: PlatformProjectResourceRecord[];
  operations: PlatformPersistenceWriteOperation[];
}

export interface PlatformProjectResourceAtomicUpdateResult {
  resources: PlatformProjectResourceRecord[];
  operationCount: number;
  committedAt: string;
  transaction?: PlatformProjectResourceReleaseTransactionRecord;
}

export interface PlatformProjectResourceAtomicExecutionContext {
  transactionId: string;
  releaseId: string;
  action: PlatformProjectResourceReleaseExecutionAction;
  approvalId: string;
  startedAt: string;
}

export interface PlatformProjectResourceAtomicUpdateOptions extends PlatformProjectAccessOptions {
  execution?: PlatformProjectResourceAtomicExecutionContext;
  /** Trusted internal operations committed in the same persistence transaction as the resource bundle. */
  additionalOperations?: PlatformPersistenceWriteOperation[];
}

export interface PlatformProjectOntologyResourceAccessPolicyResult {
  project: PlatformProjectRecord;
  policy: PlatformProjectOntologyResourceAccessPolicy;
  policyRevision: number | null;
  policyUpdatedAt?: string;
}

export interface PlatformProjectService extends ProjectCommandPorts {
  listProjects(options?: { limit?: number; status?: string | null; cursor?: string | null } & PlatformProjectAccessOptions): Promise<PlatformProjectListResponse>;
  getProject(projectId: string, options?: PlatformProjectAccessOptions): Promise<PlatformProjectResponse>;
  createProject(request: PlatformProjectCreateRequest & PlatformProjectAccessOptions): Promise<PlatformProjectResponse>;
  updateProject?(
    projectId: string,
    request: PlatformProjectUpdateRequest & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResponse>;
  getOntologyResourceAccessPolicy?(
    projectId: string,
    resourceKind: PlatformProjectOntologyResourceKind,
    resourceId: string,
    options?: PlatformProjectAccessOptions
  ): Promise<PlatformProjectOntologyResourceAccessPolicyResult>;
  hydrateOntologyResourceAccess?(
    project: PlatformProjectRecord,
    resources: Array<{ resourceKind: PlatformProjectOntologyResourceKind; resourceId: string }>,
    options?: PlatformProjectAccessOptions
  ): Promise<PlatformProjectRecord>;
  updateOntologyResourceAccessPolicy?(
    projectId: string,
    resourceKind: PlatformProjectOntologyResourceKind,
    resourceId: string,
    request: PlatformProjectOntologyResourceAccessUpdateRequest & PlatformProjectAccessOptions
  ): Promise<PlatformProjectOntologyResourceAccessPolicyResult>;
  listProjectMembers(projectId: string, options?: PlatformProjectAccessOptions): Promise<PlatformProjectMemberListResponse>;
  updateProjectMember(
    projectId: string,
    principalId: string,
    request: PlatformProjectMemberUpdateRequest & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResponse>;
  removeProjectMember(
    projectId: string,
    principalId: string,
    request?: PlatformProjectMemberDeleteRequest & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResponse>;
  listResourceTypes(): Promise<PlatformProjectResourceTypeListResponse>;
  listResources(
    projectId: string,
    options?: {
      limit?: number;
      status?: string | null;
      cursor?: string | null;
      placement?: string | null;
      referenceKind?: string | null;
      readShape?: "directory";
      metadataKeys?: readonly string[];
      omitPayloadKeys?: readonly string[];
    } & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceListResponse>;
  getResource?(
    projectId: string,
    resourceId: string,
    options?: PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceResponse>;
  authorizeResource?(
    projectId: string,
    resourceId: string,
    action: PlatformProjectResourceAction,
    options?: PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceResponse>;
  searchResources?(
    options?: {
      limit?: number;
      limitPerProject?: number;
      projectId?: string | null;
      projectIds?: readonly string[];
      query?: string | null;
      resourceType?: string | null;
      status?: string | null;
      placement?: string | null;
      referenceKind?: string | null;
      cursor?: string | null;
      readShape?: "directory";
      metadataKeys?: readonly string[];
      omitPayloadKeys?: readonly string[];
    } & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceListResponse>;
  createResource(
    projectId: string,
    request: PlatformProjectResourceCreateRequest & PlatformProjectAccessOptions & {
      [PIPELINE_DATASET_OUTPUT_COMMIT]?: PipelineDatasetOutputCommitEvidence;
    }
  ): Promise<PlatformProjectResourceResponse>;
  copyMapResource?(
    projectId: string,
    sourceResourceId: string,
    request: { name: string; mapState: Record<string, unknown> } & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceResponse>;
  getResourceCreateOperations?(
    projectId: string,
    request: PlatformProjectResourceCreateRequest & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceCreateOperationsResult>;
  /** Atomically plans a hierarchy whose parent folders may be created in the same batch. */
  getResourceBatchCreateOperations?(
    projectId: string,
    requests: Array<PlatformProjectResourceCreateRequest & PlatformProjectAccessOptions>
  ): Promise<PlatformProjectResourceBatchCreateOperationsResult>;
  updateResource(
    projectId: string,
    resourceId: string,
    request: PlatformProjectResourceUpdateRequest & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceResponse>;
  getResourceUpdateOperations?(
    projectId: string,
    resourceId: string,
    request: PlatformProjectResourceUpdateRequest & PlatformProjectAccessOptions & {
      [AGENT_LIFECYCLE_RESOURCE_RENAME]?: true;
    }
  ): Promise<{ resource: PlatformProjectResourceRecord; operations: PlatformPersistenceWriteOperation[] }>;
  updateResourcesAtomically?(
    projectId: string,
    updates: PlatformProjectResourceAtomicUpdate[],
    options?: PlatformProjectResourceAtomicUpdateOptions
  ): Promise<PlatformProjectResourceAtomicUpdateResult>;
  listResourceReleaseExecutions?(
    projectId: string,
    releaseId: string,
    options?: PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceReleaseExecutionRecord[]>;
  appendResourceReleaseExecution?(
    projectId: string,
    execution: PlatformProjectResourceReleaseExecutionRecord,
    options?: PlatformProjectAccessOptions
  ): Promise<void>;
  withResourceReleaseLock?<T>(
    projectId: string,
    releaseId: string,
    task: () => Promise<T>,
    options?: PlatformProjectAccessOptions
  ): Promise<T>;
  archiveResource(
    projectId: string,
    resourceId: string,
    request?: PlatformProjectResourceArchiveRequest & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceResponse>;
  deleteResource?(
    projectId: string,
    resourceId: string,
    request?: PlatformProjectResourceArchiveRequest & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceResponse>;
  /** Plans a permanent resource deletion for composition into a caller-owned transaction. */
  getResourceDeleteOperations?(
    projectId: string,
    resourceId: string,
    request?: PlatformProjectResourceArchiveRequest & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceDeleteOperationsResult>;
  /** Current metadata only; preserves resource-file authorization without a content stream or list proof envelope. */
  getResourceFileMetadata?(
    projectId: string,
    resourceId: string,
    fileId: string,
    options?: PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceFileRecord | null>;
  listResourceFiles(
    projectId: string,
    resourceId: string,
    options?: {
      limit?: number;
      cursor?: string;
      endTransactionId?: string;
      branchName?: string;
      fallbackBranchNames?: readonly (string | null | undefined)[];
    } & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceFileResponse>;
  listResourceFileBranches?(
    projectId: string,
    resourceId: string,
    options?: { limit?: number; cursor?: string } & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceFileBranchListResponse>;
  createResourceFileBranch?(
    projectId: string,
    resourceId: string,
    request: PlatformProjectResourceFileBranchCreateRequest & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceFileBranchResponse>;
  listResourceFileTransactions?(
    projectId: string,
    resourceId: string,
    options?: { limit?: number; cursor?: string } & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceFileTransactionResponse>;
  findResourceFileBySha256?(
    projectId: string,
    sha256: string,
    options?: PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceFileLookupResponse>;
  appendResourceFiles?(
    projectId: string,
    resourceId: string,
    request: PlatformProjectResourceFileAppendRequest & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceFileWriteResponse>;
  /** Commits the sealed build and its publication record in the owning file transaction. */
  commitFreeApplicationPublication?(
    projectId: string,
    resourceId: string,
    request: PlatformProjectFreeApplicationPublishRequest
  ): Promise<PlatformFreeApplicationPublication>;
  /** Internal Pipeline Dataset writer. File bytes, active manifest, resource metadata and receipt commit together. */
  commitPipelineDatasetOutputFiles?(
    projectId: string,
    resourceId: string,
    request: PipelineDatasetOutputFileWrite & PlatformProjectAccessOptions
  ): Promise<void>;
  readPipelineDatasetOutputCommit?(
    projectId: string,
    resourceId: string,
    transactionId: string,
    options: PlatformProjectAccessOptions
  ): Promise<PipelineDatasetOutputCommit | null>;
  readGeneratedJoinEdgeSnapshot?(
    projectId: string,
    resourceId: string,
    maximumRows: number,
    options: PlatformProjectAccessOptions
  ): Promise<PlatformGeneratedJoinEdgeSnapshot>;
  replaceResourceFiles?(
    projectId: string,
    resourceId: string,
    request: PlatformProjectResourceFileReplacement
  ): Promise<PlatformProjectResourceFileWriteResponse>;
  getResourceObjectEditCommit?(
    projectId:string, resourceId:string, idempotencyKey:string, options:PlatformProjectAccessOptions
  ):Promise<ProjectObjectEditCommit | null>;
  listResourceObjectEditCommits?(
    projectId:string, resourceId:string, options:PlatformProjectAccessOptions & {afterSequence?:number}
  ):Promise<import("./model/platform_project_object_edit_journal.js").ProjectObjectEditJournalEntry[]>;
  stageResourceFiles?(
    projectId: string,
    resourceId: string,
    request: PlatformProjectResourceFileStageRequest & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceFileCandidateResponse>;
  compactResourceFiles?(
    projectId: string,
    resourceId: string,
    request?: PlatformProjectResourceFileCompactionRequest & PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceFileCompactionResponse>;
  readResourceFile(
    projectId: string,
    resourceId: string,
    fileId: string,
    options?: PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceFileContentResponse>;
  readResourceFileAtTransaction?(
    projectId: string,
    resourceId: string,
    transactionId: string,
    fileId: string,
    options?: PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceFileContentResponse>;
  streamResourceFile?(
    projectId: string,
    resourceId: string,
    fileId: string,
    options?: PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceFileStreamResponse>;
  streamResourceFileAtTransaction?(
    projectId: string,
    resourceId: string,
    transactionId: string,
    fileId: string,
    options?: PlatformProjectAccessOptions
  ): Promise<PlatformProjectResourceFileStreamResponse>;
}
