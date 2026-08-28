import type {
  PlatformProjectResourceFileBlob,
  PlatformProjectResourceFilesAppendOperation,
  PlatformProjectResourceFilesCompactOperation,
  PlatformProjectResourceFilesDeleteOperation,
  PlatformProjectResourceFilesReplaceOperation,
  PlatformProjectResourceFilesStageOperation
} from "./platform_project_resource_file_persistence.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";

export type PlatformProjectResourceFileWriteOperation =
  | PlatformProjectResourceFilesAppendOperation
  | PlatformProjectResourceFilesCompactOperation
  | PlatformProjectResourceFilesDeleteOperation
  | PlatformProjectResourceFilesReplaceOperation
  | PlatformProjectResourceFilesStageOperation;

export interface PlatformProjectResourceFileOperationInput extends PlatformTenantScope {
  deleteFiles?: boolean;
  deletedBy?: string;
  files?: PlatformProjectResourceFileBlob[];
  namespace: string;
  projectId: string;
  resourceId: string;
  supportsResourceFilePersistence: boolean;
  transactionId?: string;
  committedAt?: string;
  writeMode?: "append" | "replace";
}

export function platformProjectResourceFileWriteOperations({
  deleteFiles = false,
  deletedBy,
  files = [],
  namespace,
  organizationId,
  projectId,
  resourceId,
  spaceId,
  supportsResourceFilePersistence,
  transactionId,
  committedAt,
  writeMode = "replace"
}: PlatformProjectResourceFileOperationInput): PlatformProjectResourceFileWriteOperation[] {
  if (!supportsResourceFilePersistence) return [];
  if (deleteFiles) {
    return [{
      kind: "project-resource-files.delete",
      namespace,
      ...(organizationId ? { organizationId } : {}),
      ...(spaceId ? { spaceId } : {}),
      projectId,
      resourceId,
      ...(transactionId ? { transactionId } : {}),
      ...(committedAt ? { committedAt } : {}),
      ...(deletedBy ? { deletedBy } : {})
    }];
  }
  if (!files.length) return [];
  if (writeMode === "append") {
    return [{
      kind: "project-resource-files.append",
      namespace,
      ...(organizationId ? { organizationId } : {}),
      ...(spaceId ? { spaceId } : {}),
      projectId,
      resourceId,
      ...(transactionId ? { transactionId } : {}),
      ...(committedAt ? { committedAt } : {}),
      files
    }];
  }
  return [{
    kind: "project-resource-files.replace",
    namespace,
    ...(organizationId ? { organizationId } : {}),
    ...(spaceId ? { spaceId } : {}),
    projectId,
    resourceId,
    ...(transactionId ? { transactionId } : {}),
    ...(committedAt ? { committedAt } : {}),
    files
  }];
}
