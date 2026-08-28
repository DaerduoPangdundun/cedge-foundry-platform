import type {
  PlatformProjectResourceFileBranchRecord,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceFileStorageKernelMetadata,
  PlatformProjectResourceFileStorageReadSurfaceSource,
  PlatformProjectResourceFileTransactionRecord,
  PlatformProjectResourceFileTransactionType
} from "./projects.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelActiveViewMetadata,
  PlatformDatasetKernelActiveViewReadModel,
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelLineageReadModel,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelTransaction,
  PlatformDatasetKernelTransactionReadModel,
  PlatformDatasetKernelTransactionOperation
} from "./platform_dataset_kernel_core.js";
import {
  platformDatasetKernelActiveView,
  platformDatasetKernelActiveViewReadModelFromProvider,
  platformDatasetKernelActiveViewMetadataFromProvider,
  platformDatasetKernelLineageFromDataset,
  platformDatasetKernelLineageReadModelFromKernelMetadata,
  platformDatasetKernelSchemaGovernance,
  platformDatasetKernelTransactionFromProvider,
  platformDatasetKernelTransactionReadModelFromProvider
} from "./platform_dataset_kernel_runtime.js";
import { platformStorageKernelReadSurfaceContract } from "./platform_storage_kernel.js";
import { platformDatasetKernelFixedCollectionDigest } from "./platform_dataset_kernel_fixed_digest.js";

interface ProjectResourceFileReadSurfaceDescriptor {
  surfaceId: string;
  readerId: string;
}

const PROJECT_RESOURCE_FILE_READ_SURFACES: Record<
  PlatformProjectResourceFileStorageReadSurfaceSource,
  ProjectResourceFileReadSurfaceDescriptor
> = {
  project_resource_file_active_view: {
    surfaceId: "project-resource-files.active-view",
    readerId: "platform-projects.resource-files.list"
  },
  project_resource_file_transaction_log: {
    surfaceId: "project-resource-files.transaction-log",
    readerId: "platform-projects.resource-files.transactions"
  },
  project_resource_file_branch_lineage: {
    surfaceId: "project-resource-files.branch-lineage",
    readerId: "platform-projects.resource-files.branches"
  },
  project_resource_file_branch_view: {
    surfaceId: "project-resource-files.branch-view",
    readerId: "platform-projects.resource-files.branch"
  },
  project_resource_file_compaction_transaction: {
    surfaceId: "project-resource-files.compaction-transaction",
    readerId: "platform-projects.resource-files.compact"
  }
};

export function platformDatasetKernelProjectResourceFileStorageMetadata(input: {
  source: PlatformProjectResourceFileStorageReadSurfaceSource;
  generatedAt: string;
  activeView?: PlatformProjectResourceFileStorageKernelMetadata["activeView"];
  kernelRead?: PlatformProjectResourceFileStorageKernelMetadata["kernelRead"];
}): PlatformProjectResourceFileStorageKernelMetadata {
  const descriptor = PROJECT_RESOURCE_FILE_READ_SURFACES[input.source];
  return {
    readSurface: {
      ...platformStorageKernelReadSurfaceContract({
        ...descriptor,
        generatedAt: input.generatedAt
      }),
      source: input.source
    },
    ...(input.activeView ? { activeView: input.activeView } : {}),
    ...(input.kernelRead ? { kernelRead: input.kernelRead } : {})
  };
}

export function platformDatasetKernelProjectResourceFileWithActiveView<T extends {
  kernel?: object;
  storage?: PlatformProjectResourceFileStorageKernelMetadata;
}>(
  envelope: T,
  activeView: PlatformDatasetKernelActiveView | undefined
): T {
  if (!activeView) return envelope;
  const kernelCarriesActiveView = envelope.kernel && "activeView" in envelope.kernel;
  return {
    ...envelope,
    ...(kernelCarriesActiveView ? { kernel: { ...envelope.kernel, activeView } } : {}),
    ...(envelope.storage ? { storage: { ...envelope.storage, activeView } } : {})
  } as T;
}

export function platformDatasetKernelTransactionFromProjectResourceFile(
  transaction: PlatformProjectResourceFileTransactionRecord,
  options: {
    datasetId?: string;
    resourceType?: string;
    schemaGovernance?: PlatformDatasetKernelSchemaGovernance;
    lineage?: PlatformDatasetKernelLineageContract;
  } = {}
): PlatformDatasetKernelTransaction {
  const dataset = {
    datasetId: options.datasetId ?? platformProjectResourceDatasetId(transaction.projectId, transaction.resourceId),
    projectId: transaction.projectId,
    resourceId: transaction.resourceId,
    ...(options.resourceType ? { resourceType: options.resourceType } : {})
  };
  return platformDatasetKernelTransactionFromProvider("project_resource_files", {
    transactionId: transaction.transactionId,
    dataset,
    operation: platformDatasetKernelTransactionOperation(transaction.transactionType),
    status: transaction.status,
    committedAt: transaction.committedAt,
    createdAt: transaction.createdAt,
    actor: transaction.createdBy ?? "system:project_resource_files",
    source: {
      sourceId: platformProjectResourceDatasetId(transaction.projectId, transaction.resourceId),
      sourceSystem: "project_resource_files",
      runId: transaction.transactionId
    },
    metrics: {
      fileCount: transaction.fileCount,
      rowCount: transaction.fileCount
    },
    ...(options.schemaGovernance ? { schemaGovernance: options.schemaGovernance } : {}),
    lineage: options.lineage ?? platformDatasetKernelLineageFromProjectResourceFileTransaction(transaction, dataset)
  });
}

export function platformDatasetKernelTransactionFromProjectResourceFileCompaction(input: {
  projectId: string;
  resourceId: string;
  transactionId: string;
  committedAt: string;
  createdBy?: string;
  fileCount: number;
  resourceType?: string;
  schemaGovernance?: PlatformDatasetKernelSchemaGovernance;
}): PlatformDatasetKernelTransaction {
  const dataset = {
    datasetId: platformProjectResourceDatasetId(input.projectId, input.resourceId),
    projectId: input.projectId,
    resourceId: input.resourceId,
    ...(input.resourceType ? { resourceType: input.resourceType } : {})
  };
  return platformDatasetKernelTransactionFromProvider("project_resource_files", {
    transactionId: input.transactionId,
    dataset,
    operation: "compact",
    status: "committed",
    committedAt: input.committedAt,
    createdAt: input.committedAt,
    actor: input.createdBy ?? "system:project_resource_files",
    source: {
      sourceId: dataset.datasetId,
      sourceSystem: "project_resource_files",
      runId: input.transactionId
    },
    metrics: {
      fileCount: input.fileCount,
      rowCount: input.fileCount
    },
    ...(input.schemaGovernance ? { schemaGovernance: input.schemaGovernance } : {}),
    lineage: platformDatasetKernelLineageFromProjectResourceFileCompaction(input, dataset)
  });
}

export function platformDatasetKernelLineageFromProjectResourceFileTransaction(
  transaction: PlatformProjectResourceFileTransactionRecord,
  dataset: PlatformDatasetKernelDatasetRef = {
    datasetId: platformProjectResourceDatasetId(transaction.projectId, transaction.resourceId),
    projectId: transaction.projectId,
    resourceId: transaction.resourceId
  }
): PlatformDatasetKernelLineageContract {
  return platformDatasetKernelLineageFromDataset({
    dataset,
    upstream: [{
      provider: "project_resource_files",
      sourceId: dataset.datasetId,
      sourceSystem: "project_resource_files",
      runId: transaction.transactionId
    }],
    evidence: [`project-resource-file-transaction:${transaction.transactionId}`]
  });
}

function platformDatasetKernelLineageFromProjectResourceFileCompaction(
  input: Pick<
    Parameters<typeof platformDatasetKernelTransactionFromProjectResourceFileCompaction>[0],
    "projectId" | "resourceId" | "transactionId"
  >,
  dataset: PlatformDatasetKernelDatasetRef
): PlatformDatasetKernelLineageContract {
  return platformDatasetKernelLineageFromDataset({
    dataset,
    upstream: [{
      provider: "project_resource_files",
      sourceId: dataset.datasetId,
      sourceSystem: "project_resource_files",
      runId: input.transactionId
    }],
    evidence: [`project-resource-file-compaction:${input.projectId}:${input.resourceId}:${input.transactionId}`]
  });
}

export function platformDatasetKernelActiveViewFromProjectResourceFiles(
  files: PlatformProjectResourceFileRecord[],
  options: {
    generatedAt: string;
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    branchName?: string;
    resolvedBranchName?: string;
    transactionId?: string;
    transactionCommittedAt?: string;
    viewId?: string;
  } = { generatedAt: new Date(0).toISOString() }
): PlatformDatasetKernelActiveView {
  const firstFile = files[0];
  const projectId = options.projectId ?? firstFile?.projectId;
  const resourceId = options.resourceId ?? firstFile?.resourceId;
  const datasetId = projectId && resourceId
    ? platformProjectResourceDatasetId(projectId, resourceId)
    : "project-resource:unknown";
  const branchName = options.resolvedBranchName ?? options.branchName;
  return platformDatasetKernelActiveView({
    dataset: {
      datasetId,
      ...(projectId ? { projectId } : {}),
      ...(resourceId ? { resourceId } : {}),
      ...(options.resourceType ? { resourceType: options.resourceType } : {})
    },
    viewId: options.viewId ?? `project-resource-files:active-view:${datasetId}${branchName ? `:${branchName}` : ""}`,
    ...(options.transactionId ? { transactionId: options.transactionId } : {}),
    ...(options.transactionCommittedAt ? { transactionCommittedAt: options.transactionCommittedAt } : {}),
    ...(branchName ? { branchName } : {}),
    fileCount: files.length,
    rowCount: files.length,
    contentDigest: projectResourceFilesContentDigest(files),
    schemaDigest: projectResourceFilesSchemaDigest(files, {
      projectId,
      resourceId,
      resourceType: options.resourceType
    }),
    generatedAt: options.generatedAt
  });
}

export function platformDatasetKernelSchemaGovernanceFromProjectResourceFiles(
  files: PlatformProjectResourceFileRecord[],
  options: {
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    schemaVersion?: string;
  } = {}
): PlatformDatasetKernelSchemaGovernance {
  const firstFile = files[0];
  const projectId = options.projectId ?? firstFile?.projectId;
  const resourceId = options.resourceId ?? firstFile?.resourceId;
  const fieldFingerprint = projectResourceFilesSchemaFingerprint(files);
  const datasetId = projectId && resourceId
    ? platformProjectResourceDatasetId(projectId, resourceId)
    : "project-resource:unknown";
  return platformDatasetKernelSchemaGovernance({
    schemaDigest: projectResourceFilesSchemaDigest(files, options),
    schemaVersion: options.schemaVersion ?? "project-resource-files.v1",
    fieldFingerprint,
    reviewState: "project_resource_files_schema_tracked",
    changeStatus: "unchanged",
    evidence: files.length
      ? [`project-resource-file-schema:${fieldFingerprint}`]
      : [`project-resource-file-schema:${datasetId}:empty`]
  });
}

export function platformDatasetKernelLineageFromProjectResourceFiles(
  files: PlatformProjectResourceFileRecord[],
  activeView: PlatformDatasetKernelActiveView
): PlatformDatasetKernelLineageContract {
  return platformDatasetKernelLineageFromDataset({
    dataset: activeView.dataset,
    upstream: files.length ? [{
      provider: "project_resource_files" as const,
      sourceId: activeView.dataset.datasetId,
      sourceSystem: "project_resource_files"
    }] : [],
    evidence: files.length ? [activeView.contentDigest ?? projectResourceFilesContentDigest(files)] : []
  });
}

export function platformDatasetKernelReadModelFromProjectResourceFiles(
  files: PlatformProjectResourceFileRecord[],
  options: NonNullable<Parameters<typeof platformDatasetKernelActiveViewFromProjectResourceFiles>[1]>
): PlatformDatasetKernelActiveViewReadModel {
  const activeView = platformDatasetKernelActiveViewFromProjectResourceFiles(files, options);
  const schemaGovernance = platformDatasetKernelSchemaGovernanceFromProjectResourceFiles(files, options);
  return platformDatasetKernelActiveViewReadModelFromProvider("project_resource_files", {
    generatedAt: options.generatedAt,
    activeView,
    schemaGovernance,
    lineage: platformDatasetKernelLineageFromProjectResourceFiles(files, activeView)
  });
}

export function platformDatasetKernelMetadataFromProjectResourceFileBranch(
  branch: PlatformProjectResourceFileBranchRecord,
  options: { generatedAt: string }
): PlatformDatasetKernelActiveViewMetadata {
  const activeView = platformDatasetKernelActiveViewFromProjectResourceFiles([], {
    generatedAt: options.generatedAt,
    projectId: branch.projectId,
    resourceId: branch.resourceId,
    branchName: branch.branchName,
    resolvedBranchName: branch.branchName,
    ...(branch.transactionId ? { transactionId: branch.transactionId } : {}),
    ...(branch.transactionCommittedAt ? { transactionCommittedAt: branch.transactionCommittedAt } : {})
  });
  return platformDatasetKernelActiveViewMetadataFromProvider("project_resource_files", {
    activeView,
    lineage: platformDatasetKernelLineageFromProjectResourceFileBranch(branch, activeView.dataset)
  });
}

export function platformDatasetKernelReadModelFromProjectResourceFileBranches(
  branches: PlatformProjectResourceFileBranchRecord[],
  options: { generatedAt: string }
): PlatformDatasetKernelLineageReadModel | undefined {
  const metadata = branches.map((branch) =>
    branch.kernel ?? platformDatasetKernelMetadataFromProjectResourceFileBranch(branch, options)
  );
  return platformDatasetKernelLineageReadModelFromKernelMetadata("project_resource_files", {
    generatedAt: options.generatedAt,
    metadata
  });
}

export function platformDatasetKernelReadModelFromProjectResourceFileTransactions(options: {
  generatedAt: string;
  transactions: PlatformDatasetKernelTransaction[];
}): PlatformDatasetKernelTransactionReadModel {
  return platformDatasetKernelTransactionReadModelFromProvider("project_resource_files", {
    generatedAt: options.generatedAt,
    transactions: options.transactions
  });
}

function platformDatasetKernelLineageFromProjectResourceFileBranch(
  branch: PlatformProjectResourceFileBranchRecord,
  dataset: PlatformDatasetKernelActiveView["dataset"]
): PlatformDatasetKernelLineageContract {
  return platformDatasetKernelLineageFromDataset({
    dataset,
    upstream: [{
      provider: "project_resource_files",
      sourceId: dataset.datasetId,
      sourceSystem: "project_resource_files",
      ...(branch.transactionId ? { runId: branch.transactionId } : {})
    }],
    evidence: [`project-resource-file-branch:${branch.projectId}:${branch.resourceId}:${branch.branchName}`]
  });
}

function platformDatasetKernelTransactionOperation(
  operation: PlatformProjectResourceFileTransactionType
): PlatformDatasetKernelTransactionOperation {
  switch (operation) {
    case "SNAPSHOT":
      return "snapshot";
    case "APPEND":
      return "append";
    case "UPDATE":
      return "update";
    case "DELETE":
      return "delete";
  }
}

function platformProjectResourceDatasetId(projectId: string, resourceId: string): string {
  return `project-resource:${projectId}:${resourceId}`;
}

function projectResourceFilesContentDigest(files: PlatformProjectResourceFileRecord[]): string {
  if (!files.length) return "project-resource-files:empty";
  return platformDatasetKernelFixedCollectionDigest("project-resource-files", projectResourceFileDigestEntries(files));
}

function* projectResourceFileDigestEntries(
  files: PlatformProjectResourceFileRecord[]
): Generator<unknown> {
  for (const file of files) yield [file.fileId, file.sha256];
}

function projectResourceFilesSchemaDigest(
  files: PlatformProjectResourceFileRecord[],
  options: {
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
  } = {}
): string {
  const firstFile = files[0];
  const projectId = options.projectId ?? firstFile?.projectId ?? "unknown";
  const resourceId = options.resourceId ?? firstFile?.resourceId ?? "unknown";
  return [
    "project-resource-files",
    projectId,
    resourceId,
    options.resourceType ?? "resource",
    projectResourceFilesSchemaFingerprint(files)
  ].join(":");
}

function projectResourceFilesSchemaFingerprint(files: PlatformProjectResourceFileRecord[]): string {
  if (!files.length) return "empty";
  return platformDatasetKernelFixedCollectionDigest(
    "project-resource-file-schema",
    projectResourceFileSchemaEntries(files)
  );
}

function* projectResourceFileSchemaEntries(
  files: PlatformProjectResourceFileRecord[]
): Generator<string> {
  for (const file of files) yield projectResourceFileSchemaEntry(file);
}

function projectResourceFileSchemaEntry(file: PlatformProjectResourceFileRecord): string {
  return [
    projectResourceFileExtension(file.fileName),
    file.mimeType ?? "application/octet-stream"
  ].join(":");
}

function projectResourceFileExtension(fileName: string): string {
  const extension = fileName.split(".").pop()?.trim().toLowerCase();
  return extension && extension !== fileName.toLowerCase() ? extension : "file";
}
