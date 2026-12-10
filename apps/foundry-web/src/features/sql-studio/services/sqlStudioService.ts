import type {
  SqlStudioAiSuggestionRequest,
  SqlStudioAiSuggestionResponse,
  SqlStudioExecuteErrorResponse,
  SqlStudioExecuteResponse,
  SqlStudioOntologyFunctionPublishResponse,
  SqlStudioTableResponse,
  SqlStudioWorksheetDraftStageResponse,
  SqlStudioWorksheetSaveResponse,
  SqlStudioWorkspaceResponse
} from "#shared/sql-studio";
import { ApiError, apiGet, apiPost } from "../../../shared/api";

export function loadSqlStudioWorkspace(path: string): Promise<SqlStudioWorkspaceResponse> {
  return apiGet<SqlStudioWorkspaceResponse>(path);
}

export function loadSqlStudioTable(path: string): Promise<SqlStudioTableResponse> {
  return apiGet<SqlStudioTableResponse>(path);
}

export function executeSqlStudioQuery(
  path: string,
  request: {
    rowLimit?: number;
    sql: string;
    sourceMode?: "datasources" | "objectTypes";
    worksheetId?: string | null;
  },
  signal?: AbortSignal
): Promise<SqlStudioExecuteResponse> {
  return apiPost<SqlStudioExecuteResponse>(path, request, { signal });
}

export function workspaceFromSqlStudioExecutionError(
  error: unknown,
  currentWorkspace?: SqlStudioWorkspaceResponse | null
): SqlStudioWorkspaceResponse | null {
  if (!(error instanceof ApiError) || !isSqlStudioExecuteErrorResponse(error.body)) return null;
  return {
    ...error.body.workspace,
    capabilities: error.body.workspace.capabilities ?? currentWorkspace?.capabilities
  };
}

function isSqlStudioExecuteErrorResponse(value: unknown): value is SqlStudioExecuteErrorResponse {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Partial<SqlStudioExecuteErrorResponse>;
  return typeof candidate.error === "string"
    && candidate.workspace?.ok === true
    && candidate.workspace.kind === "sql_studio_workspace"
    && Array.isArray(candidate.workspace.history);
}

export function saveSqlStudioWorksheet(
  path: string,
  request: {
    id?: string;
    baseVersion?: number;
    location?: string;
    name: string;
    sql: string;
    scope: "private" | "project";
  }
): Promise<SqlStudioWorksheetSaveResponse> {
  return apiPost<SqlStudioWorksheetSaveResponse>(path, request);
}

export function stageSqlStudioWorksheetDraft(
  path: string,
  request: {
    worksheetId: string;
    sql: string;
    baseVersion: number;
  },
  signal?: AbortSignal
): Promise<SqlStudioWorksheetDraftStageResponse> {
  return apiPost<SqlStudioWorksheetDraftStageResponse>(path, request, { signal });
}

export function publishSqlStudioOntologyFunction(
  path: string,
  request: {
    worksheetId: string;
    worksheetVersion: number;
    name: string;
    apiName: string;
  }
): Promise<SqlStudioOntologyFunctionPublishResponse> {
  return apiPost<SqlStudioOntologyFunctionPublishResponse>(path, request);
}

export function requestSqlStudioAiSuggestion(
  path: string,
  request: SqlStudioAiSuggestionRequest
): Promise<SqlStudioAiSuggestionResponse> {
  return apiPost<SqlStudioAiSuggestionResponse>(path, request);
}
