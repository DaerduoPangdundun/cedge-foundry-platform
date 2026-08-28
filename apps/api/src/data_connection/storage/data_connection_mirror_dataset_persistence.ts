import type {
  DataConnectionMirroredDatasetRowEventListFilters,
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirroredDatasetRowListFilters,
  DataConnectionMirroredDatasetRowRecord
} from "#shared/data-connection";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";

export interface DataConnectionMirroredDatasetRowCursor {
  updatedAt: string;
  rowId: string;
}

export interface DataConnectionMirroredDatasetRowFilters
  extends DataConnectionProjectScope, DataConnectionMirroredDatasetRowListFilters {}

export interface DataConnectionMirroredDatasetRowEventFilters
  extends DataConnectionProjectScope, DataConnectionMirroredDatasetRowEventListFilters {}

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
  listRowEvents(
    namespace: string,
    limit?: number,
    filters?: DataConnectionMirroredDatasetRowEventFilters
  ): Promise<DataConnectionMirroredDatasetRowEventRecord[]>;
}
