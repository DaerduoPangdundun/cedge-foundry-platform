import type {
  SqlStudioBuildRecord,
  SqlStudioHistoryItem,
  SqlStudioTable,
  SqlStudioTableReference,
  SqlStudioTableSnapshot,
  SqlStudioWorksheet
} from "#shared/sql-studio";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export interface SqlStudioWorkspaceStateRecord {
  projectId: string;
  updatedAt: string;
  savedWorksheets: SqlStudioWorksheet[];
  worksheetDrafts?: SqlStudioPersistedWorksheetDraft[];
  savedResultTables?: SqlStudioTable[];
  tableSnapshots?: SqlStudioTableSnapshot[];
  tableReferences?: Array<SqlStudioTableReference & { tableId: string }>;
  savedBuilds?: SqlStudioBuildRecord[];
  /** Legacy single-result fields retained for persisted workspace migration. */
  savedResultTable: SqlStudioTable | null;
  savedBuild: SqlStudioBuildRecord | null;
}

export interface SqlStudioPersistedWorksheetDraft {
  actor: string;
  worksheetId: string;
  sql: string;
  stagedAt: string;
  baseVersion: number;
}

export interface SqlStudioHistoryAppendOperation extends PlatformTenantScope {
  kind: "sql-studio.history.append";
  namespace: string;
  projectId: string;
  item: SqlStudioHistoryItem;
}

export interface SqlStudioWorkspaceStateUpsertOperation extends PlatformTenantScope {
  kind: "sql-studio.workspace-state.upsert";
  namespace: string;
  state: SqlStudioWorkspaceStateRecord;
}

export interface PlatformSqlStudioPersistence {
  getWorkspaceState(
    namespace: string,
    projectId: string,
    tenant?: PlatformTenantScope
  ): Promise<SqlStudioWorkspaceStateRecord | null>;
  listHistory(
    namespace: string,
    projectId: string,
    tenant?: PlatformTenantScope
  ): Promise<SqlStudioHistoryItem[]>;
}
