import type {SqlStudioExecution, SqlStudioTable} from "#shared/sql-studio";
export interface SqlStudioReadRequest {resourceIds?: string[]; previewOnly?: boolean}
export interface SqlStudioReadTable {resourceId: string; sourceId: string; revision: string; table: SqlStudioTable}
export interface SqlStudioReadSnapshot {projectId: string; revision: string; tables: SqlStudioReadTable[]}
export interface SqlStudioReadQueryRequest {sql: string; resourceIds: string[]; rowLimit?: number; timeoutMs?: number; expectedRevisions?: Record<string, string>}
export interface SqlStudioReadQueryResponse {revision: string; sources: Array<{resourceId: string; sourceId: string; revision: string}>; execution: SqlStudioExecution}
