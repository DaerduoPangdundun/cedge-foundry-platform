import type { DataConnectionOperationRecord } from "#shared/data-connection";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import {
  DATA_CONNECTION_AUDIT_AREA,
  DataConnectionAuditStoreError,
  writeDataConnectionAuditBatch
} from "./audit_store.js";
import {
  dataConnectionOperationsRoot
} from "./paths.js";
import type {
  DataConnectionOperationPage,
  DataConnectionOperationPageOptions
} from "./data_connection_audit_persistence.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";

export interface DataConnectionOperationStore {
  root: string;
  write(operation: DataConnectionOperationRecord, scope?: DataConnectionProjectScope): Promise<void>;
  listPage(options?: DataConnectionOperationPageOptions): Promise<DataConnectionOperationPage>;
}

export interface DataConnectionOperationStoreOptions {
  appRoot: string;
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
}

export function createDataConnectionOperationStore(options: DataConnectionOperationStoreOptions): DataConnectionOperationStore {
  const storage = options.storage ?? {};
  return {
    root: dataConnectionOperationsRoot(options.appRoot, storage),
    write: (operation, scope = {}) =>
      writeDataConnectionOperation(options.appRoot, operation, scope, storage, options.persistence),
    listPage: (pageOptions = {}) =>
      listStoredDataConnectionOperationsPage(options.appRoot, storage, options.persistence, pageOptions)
  };
}

async function writeDataConnectionOperation(
  _appRoot: string,
  operation: DataConnectionOperationRecord,
  scope: DataConnectionProjectScope,
  storage: PlatformStorageOptions,
  persistence?: PlatformPersistenceService
): Promise<void> {
  const namespace = storage.namespace?.trim() || "default";
  await writeDataConnectionAuditBatch({
    storage,
    persistence,
    errorContext: "Persist Data Connection operation",
    operations: dataConnectionOperationWriteOperations(namespace, operation, scope)
  });
}

export function dataConnectionOperationWriteOperations(
  namespace: string,
  operation: DataConnectionOperationRecord,
  scope: DataConnectionProjectScope
): PlatformPersistenceWriteOperation[] {
  const tenant = {
    ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
    ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
  };
  return [
    {
      kind: "data-connection.operation.upsert",
      namespace,
      ...tenant,
      operation
    },
    {
      kind: "event.append",
      event: {
        namespace,
        ...tenant,
        area: DATA_CONNECTION_AUDIT_AREA,
        eventType: "data_connection.operation.recorded",
        recordId: operation.operationId,
        payload: {
          operationId: operation.operationId,
          projectId: operation.projectId,
          resourceId: operation.resourceId,
          resourceType: operation.resourceType,
          operationType: operation.operationType,
          targetKind: operation.targetKind,
          targetId: operation.targetId,
          sourceId: operation.sourceId,
          status: operation.status,
          createdAt: operation.createdAt,
          finishedAt: operation.finishedAt
        }
      }
    }
  ];
}

export async function listStoredDataConnectionOperationsPage(
  _appRoot: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: DataConnectionOperationPageOptions
): Promise<DataConnectionOperationPage> {
  const namespace = storage.namespace?.trim() || "default";
  const audit = persistence?.dataConnectionAudit;
  if (!audit) {
    throw new DataConnectionAuditStoreError(
      "PostgreSQL Data Connection audit persistence is required for operation paging",
      503
    );
  }
  return audit.listOperationsPage(namespace, options);
}
