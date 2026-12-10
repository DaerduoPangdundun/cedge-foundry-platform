import { createHash } from "node:crypto";
import type { PipelineDeploymentArtifact } from "#shared/pipeline";
import { PlatformPersistenceConflictError } from "../../../core/persistence/platform_persistence_helpers.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { projectAccessIsElevated } from "../access/platform_project_access_elevation.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceRecord
} from "../platform_project_contract.js";
import { PlatformProjectError } from "../model/platform_project_errors.js";
import {
  applyResourceUpdate,
  assertResourceFilesAvailable,
  assertSafeId,
  nextProjectUpdateTimestamp,
  projectActor,
  resourceFileAppendProjectionPlan,
  resourceFileReplaceProjectionPlan,
  withoutResourceFileReferences
} from "../model/platform_project_model.js";
import {
  appendedResourceFileNames,
  assertResourceProjectPermission,
  assertResourceProjectReadPermission,
  confirmedProjectResourceFileProjectionPublish,
  listAllResourceFileRecords,
  projectNamespace,
  projectTenant,
  readResourceRecord,
  requireProjectPersistence,
  requireProjectResourceFilePersistence,
  resourceFileCount,
  writeResourceRecordWithDatasetKernelProjection
} from "../model/platform_projects_helpers.js";
import { assertProjectResourceFileVisible } from "./platform_project_resource_file_access.js";
import { withProjectResourceFileBlobFence } from "./platform_project_resource_blobs.js";
import { normalizeUploadedProjectResourceFiles, projectResourceFileMetadata } from "./platform_project_resource_file_model.js";
import type { PlatformProjectResourceFileBlob } from "./platform_project_resource_file_persistence.js";

export interface PipelineDatasetOutputCommitEvidence {
  transactionId: string;
  requestSha256: string;
  result: Omit<PipelineDeploymentArtifact, "rows">;
  rowsSha256: string;
  previousTransactionId?: string;
}

export const PIPELINE_DATASET_OUTPUT_COMMIT = Symbol("Pipeline Dataset output commit");

export interface PipelineDatasetOutputCommit extends PipelineDatasetOutputCommitEvidence {
  version: 1;
  fileId: string;
  fileSha256: string;
}

export interface PipelineDatasetOutputFileWrite {
  expectedUpdatedAt: string;
  expectedFileHead?: { transactionId: string; committedAt: string };
  transactionType: "APPEND" | "SNAPSHOT";
  name: string;
  tags: string[];
  metadata: Record<string, unknown>;
  file: { fileName: string; mimeType: string; sizeBytes: number; content: Buffer };
  commit: PipelineDatasetOutputCommitEvidence;
}

export function pipelineDatasetManifestSha256(files: readonly PlatformProjectResourceFileRecord[]): string {
  const entries = files.map(({ fileId, fileName, sha256, sizeBytes }) => [fileId, fileName, sha256, sizeBytes] as const);
  entries.sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
  return createHash("sha256").update(JSON.stringify(entries)).digest("hex");
}

export function bindPipelineDatasetManifest(
  resource: PlatformProjectResourceRecord,
  files: readonly PlatformProjectResourceFileRecord[],
  transactionId: string
): PlatformProjectResourceRecord {
  return {
    ...resource,
    metadata: {
      ...resource.metadata,
      pipelineOutput: {
        ...(resource.metadata?.pipelineOutput as Record<string, unknown>),
        fileTransactionId: transactionId,
        fileManifestSha256: pipelineDatasetManifestSha256(files)
      }
    }
  };
}

export function pipelineDatasetOutputTransactionStream(projectId: string, resourceId: string): string {
  return `dataset:${encodeURIComponent(projectId)}:${encodeURIComponent(resourceId)}`;
}

function commitScope(storage: PlatformStorageOptions, access: PlatformProjectAccessOptions, projectId: string, resourceId: string) {
  return {
    namespace: projectNamespace(storage),
    ...projectTenant(access),
    area: "pipeline-dataset-outputs",
    stream: pipelineDatasetOutputTransactionStream(projectId, resourceId)
  };
}

export function pipelineDatasetOutputReceiptOperation(
  storage: PlatformStorageOptions,
  access: PlatformProjectAccessOptions,
  resource: PlatformProjectResourceRecord,
  files: PlatformProjectResourceFileBlob[],
  commit: PipelineDatasetOutputCommitEvidence,
  transactionType: PipelineDatasetOutputFileWrite["transactionType"]
): PlatformPersistenceWriteOperation {
  assertSafeId(commit.transactionId, "invalid Pipeline Dataset output transaction id");
  const file = files[0];
  if (resource.resourceType !== "dataset" || resource.metadata?.source !== "pipeline-output" || files.length !== 1 || !file) {
    throw new PlatformProjectError("Pipeline Dataset output commits require exactly one Dataset output file", 400);
  }
  const payload: PipelineDatasetOutputCommit = {
    ...commit,
    version: 1,
    fileId: file.fileId,
    fileSha256: file.sha256
  };
  return {
    kind: "transaction.append",
    transaction: {
      ...commitScope(storage, access, resource.projectId, resource.resourceId),
      transactionId: commit.transactionId,
      transactionType,
      payload,
      createdAt: resource.updatedAt,
      createdBy: resource.updatedBy
    }
  };
}

interface DatasetOutputContext {
  appRoot: string;
  storage: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
}

export async function readPipelineDatasetOutputCommit(
  context: DatasetOutputContext,
  projectId: string,
  resourceId: string,
  transactionId: string,
  options: PlatformProjectAccessOptions
): Promise<PipelineDatasetOutputCommit | null> {
  const { appRoot, storage, persistence } = context;
  assertSafeId(projectId, "invalid project id");
  assertSafeId(resourceId, "invalid resource id");
  assertSafeId(transactionId, "invalid Pipeline Dataset output transaction id");
  if (!projectAccessIsElevated(options, "resource.files.read", { projectId, resourceId })) {
    await assertResourceProjectReadPermission(appRoot, projectId, options.actor, options.actorGroups, storage, persistence, options, resourceId);
  }
  const database = requireProjectPersistence(persistence);
  if (!database.listTransactions) throw new PlatformProjectError("Pipeline Dataset output receipt storage is unavailable", 503);
  const scope = commitScope(storage, options, projectId, resourceId);
  const rows = await database.listTransactions<PipelineDatasetOutputCommit>({ ...scope, transactionId, limit: 2 });
  if (!rows.length) return null;
  const saved = rows[0];
  const commit = saved?.payload;
  const fileStore = requireProjectResourceFilePersistence(database);
  if (rows.length !== 1 || !commit || commit.version !== 1 || commit.transactionId !== transactionId
    || saved.transactionId !== transactionId || saved.organizationId !== scope.organizationId
    || saved.spaceId !== scope.spaceId || saved.namespace !== scope.namespace || saved.area !== scope.area
    || saved.stream !== scope.stream || !/^[a-f0-9]{64}$/.test(commit.fileSha256)
    || commit.result?.datasetResourceId !== resourceId || !fileStore.getFileStorageReferenceAtTransaction) {
    throw new PlatformProjectError("Pipeline Dataset output receipt is incomplete", 409);
  }
  const file = await fileStore.getFileStorageReferenceAtTransaction(scope.namespace, projectId, resourceId, transactionId, commit.fileId, scope);
  if (!file || file.projectId !== projectId || file.resourceId !== resourceId || file.fileId !== commit.fileId
    || file.sha256 !== commit.fileSha256) {
    throw new PlatformProjectError("Pipeline Dataset output receipt no longer has its committed file manifest", 409);
  }
  return commit;
}

export async function commitPipelineDatasetOutputFiles(
  context: DatasetOutputContext,
  projectId: string,
  resourceId: string,
  request: PipelineDatasetOutputFileWrite & PlatformProjectAccessOptions
): Promise<void> {
  const { appRoot, storage, persistence } = context;
  assertSafeId(projectId, "invalid project id");
  assertSafeId(resourceId, "invalid resource id");
  const actor = projectActor(request.actor);
  const target = { projectId, resourceId, resourceType: "dataset" };
  if (!projectAccessIsElevated(request, "resource.files.write", target)
    || !projectAccessIsElevated(request, "resource.write", target)) {
    await assertResourceProjectPermission(appRoot, projectId, actor, "update", request.actorGroups, storage, persistence, request, resourceId);
  }
  const existing = await readResourceRecord(appRoot, projectId, resourceId, storage, persistence, request);
  if (!existing || existing.updatedAt !== request.expectedUpdatedAt) {
    throw new PlatformPersistenceConflictError(`project resource ${resourceId} changed before Pipeline Dataset output write`);
  }
  assertProjectResourceFileVisible(existing, request);
  assertResourceFilesAvailable(existing);
  if (existing.resourceType !== "dataset") {
    throw new PlatformProjectError("Pipeline output files require a Dataset resource", 409);
  }

  const updated = withoutResourceFileReferences(applyResourceUpdate(existing, {
    actor,
    name: request.name,
    kind: "file",
    status: "active",
    icon: "panel-table",
    section: "datasetPreview",
    tags: request.tags,
    metadata: request.metadata
  }));
  const at = request.expectedFileHead
    ? nextProjectUpdateTimestamp(request.expectedFileHead.committedAt, updated.updatedAt)
    : updated.updatedAt;
  const transactionId = request.commit.transactionId;
  const uploadedFiles = normalizeUploadedProjectResourceFiles([request.file], projectId, resourceId, actor, at);
  const changedFiles = uploadedFiles.map(projectResourceFileMetadata);
  const append = request.transactionType === "APPEND";
  const existingFiles = append ? await listAllResourceFileRecords(appRoot, projectId, resourceId, storage, persistence, request) : [];
  if (append && existingFiles.length !== resourceFileCount(existing)) {
    throw new PlatformPersistenceConflictError("Pipeline Dataset resource and active file counts differ");
  }
  const activeViewFiles = [...existingFiles, ...changedFiles];
  const resource = bindPipelineDatasetManifest({
    ...updated,
    updatedAt: at,
    fileCount: activeViewFiles.length,
    fileNames: append ? appendedResourceFileNames(existing, changedFiles) : changedFiles.map((file) => file.fileName)
  }, activeViewFiles, transactionId);
  const projection = { projectId, resourceId, transactionId, committedAt: at, createdBy: actor };
  const writeProjection = append
    ? resourceFileAppendProjectionPlan({ ...projection, appendedFiles: changedFiles, activeViewFiles })
    : resourceFileReplaceProjectionPlan({ ...projection, files: changedFiles });
  const expectedHead = request.expectedFileHead;
  const blobScope = { namespace: projectNamespace(storage), projectId, resourceId, ...projectTenant(request) };
  const result = await withProjectResourceFileBlobFence(persistence, blobScope, () =>
    writeResourceRecordWithDatasetKernelProjection({
      appRoot,
      resource,
      eventType: append ? "project.resource.files.appended" : "project.resource.files.replaced",
      storage,
      persistence,
      uploadedFiles,
      tenantScope: request,
      fileWriteMode: append ? "append" : "replace",
      fileTransaction: {
        transactionId,
        committedAt: at,
        ...(expectedHead ? {
          expectedSourceTransactionId: expectedHead.transactionId,
          expectedSourceTransactionCommittedAt: expectedHead.committedAt
        } : {})
      },
      writeProjection,
      additionalOperations: [pipelineDatasetOutputReceiptOperation(storage, request, resource, uploadedFiles, request.commit, request.transactionType)],
      expectedUpdatedAt: request.expectedUpdatedAt
    })
  );
  confirmedProjectResourceFileProjectionPublish(result, writeProjection);
}
