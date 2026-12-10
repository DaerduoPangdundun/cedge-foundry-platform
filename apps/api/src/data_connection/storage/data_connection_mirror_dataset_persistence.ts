import type {
  DataConnectionMirroredDatasetRowCursor,
  DataConnectionMirroredDatasetRowEventListFilters,
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirroredDatasetRowListFilters,
  DataConnectionMirroredDatasetRowRecord
} from "#shared/data-connection";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";

export type { DataConnectionMirroredDatasetRowCursor } from "#shared/data-connection";

export interface DataConnectionMirroredDatasetRowFilters
  extends DataConnectionProjectScope, DataConnectionMirroredDatasetRowListFilters {}

export interface DataConnectionMirroredDatasetRowEventFilters
  extends DataConnectionProjectScope, DataConnectionMirroredDatasetRowEventListFilters {}

export interface DataConnectionLegacyImportedRowEventScope extends PlatformTenantScope {
  mirrorId: string;
  eventIds: readonly string[];
}

export interface DataConnectionMirroredDatasetRowPageOptions {
  limit?: number;
  cursor?: DataConnectionMirroredDatasetRowCursor;
  filters?: DataConnectionMirroredDatasetRowFilters;
  activeOnly?: boolean;
}

export interface DataConnectionMirroredDatasetRowPage {
  rows: DataConnectionMirroredDatasetRowRecord[];
  limit: number;
  nextCursor?: DataConnectionMirroredDatasetRowCursor;
  summary?: {
    total: number;
    active: number;
    deleted: number;
    totalMode?: "exact" | "lower_bound";
  };
}

export type DataConnectionMirroredDatasetRowPageReader = (
  options?: DataConnectionMirroredDatasetRowPageOptions
) => Promise<DataConnectionMirroredDatasetRowPage>;

export interface DataConnectionMirrorDatasetPersistence {
  listRows(
    namespace: string,
    limit?: number,
    filters?: DataConnectionMirroredDatasetRowFilters
  ): Promise<DataConnectionMirroredDatasetRowRecord[]>;
  listRowsPage(
    namespace: string,
    options?: DataConnectionMirroredDatasetRowPageOptions
  ): Promise<DataConnectionMirroredDatasetRowPage>;
  /** All page reads in the callback see the same mirror heads and generation rows. */
  withRowsSnapshot?<T>(
    namespace: string,
    scope: PlatformTenantScope,
    read: (listRowsPage: DataConnectionMirroredDatasetRowPageReader) => Promise<T>
  ): Promise<T>;
  listRowEvents(
    namespace: string,
    limit?: number,
    filters?: DataConnectionMirroredDatasetRowEventFilters
  ): Promise<DataConnectionMirroredDatasetRowEventRecord[]>;
  readLegacyImportedRowEvents?(
    namespace: string,
    scope: DataConnectionLegacyImportedRowEventScope
  ): Promise<DataConnectionMirroredDatasetRowEventRecord[]>;
}
