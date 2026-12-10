export type SqlStudioColumnType =
  | "string"
  | "boolean"
  | "long"
  | "double"
  | "date"
  | "timestamp"
  | "array"
  | "map"
  | "struct";
export type SqlStudioValue =
  | string
  | number
  | boolean
  | null
  | SqlStudioValue[]
  | { [key: string]: SqlStudioValue };

export interface SqlStudioColumn {
  id: string;
  label: string;
  type: SqlStudioColumnType;
  comment?: string;
  nullable?: boolean;
}

export type SqlStudioTableFormat = "iceberg" | "parquet" | "avro";

export interface SqlStudioPartitionField {
  expression: string;
  alias?: string;
}

export interface SqlStudioSortField {
  columnId: string;
  direction: "asc" | "desc";
}

export interface SqlStudioWriteOrder {
  mode: "ordered" | "locallyOrdered" | "distributedByPartition" | "unordered";
  fields: SqlStudioSortField[];
}

export interface SqlStudioTableReference {
  name: string;
  type: "branch" | "tag";
  snapshotVersion: number;
  createdAt: string;
  updatedAt?: string;
  maxReferenceAgeDays?: number;
  minSnapshotsToKeep?: number;
  maxSnapshotAgeDays?: number;
}

export interface SqlStudioTableSnapshotSummary {
  currentVersion: number;
  snapshotCount: number;
  committedAt: string;
  references: SqlStudioTableReference[];
}

export interface SqlStudioTable {
  id: string;
  name: string;
  path: string;
  folder: "raw_data" | "analytics_tables" | "object_types";
  rid: string;
  columns: SqlStudioColumn[];
  rows: Array<Record<string, SqlStudioValue>>;
  createdAt: string;
  updatedAt: string;
  rowCount: number;
  rowCountMode?: "lower_bound";
  sizeLabel: string;
  tableFormat?: SqlStudioTableFormat;
  partitionExpressions?: string[];
  partitionFields?: SqlStudioPartitionField[];
  tableProperties?: Record<string, string>;
  writeOrder?: SqlStudioWriteOrder;
  identifierFields?: string[];
  inputs?: string[];
  sourceId?: string;
  resourceId?: string;
  syncId?: string;
  targetDatasetId?: string;
  targetObjectTypeId?: string;
  mirrorId?: string;
  lastRunId?: string;
  lastRunAt?: string;
  checkpointId?: string;
  checkpointCursor?: string;
  checkpointStatus?: string;
  checkpointUpdatedAt?: string;
  updatedVia?: string;
  snapshotSummary?: SqlStudioTableSnapshotSummary;
}

export interface SqlStudioTableSnapshot {
  tableId: string;
  version: number;
  committedAt: string;
  operation: "create" | "replace" | "alter" | "insert" | "update" | "delete";
  table: SqlStudioTable;
}

export interface SqlStudioTableResponse {
  ok: true;
  kind: "sql_studio_table";
  generatedAt: string;
  projectId: string;
  table: SqlStudioTable;
}

export interface SqlStudioWorksheet {
  id: string;
  name: string;
  scope: "private" | "project";
  ownerId?: string;
  location: string;
  sql: string;
  version: number;
  savedAt: string;
  versions: Array<{
    version: number;
    sql: string;
    savedAt: string;
  }>;
  staged?: {
    sql: string;
    stagedAt: string;
    baseVersion: number;
  };
}

export interface SqlStudioHistoryItem {
  id: string;
  label: string;
  status: "succeeded" | "running" | "failed";
  durationMs: number;
  startedAt: string;
  completedAt?: string;
  sql?: string;
  errorMessage?: string;
  worksheetId?: string;
  sourceTableId?: string;
  resultTableId?: string;
  buildId?: string;
}

export interface SqlStudioBuildRecord {
  id: string;
  datasetId: string;
  datasetName: string;
  status: "succeeded" | "running" | "failed";
  startedAt: string;
  completedAt: string;
  durationMs: number;
  stages: Array<{ id: string; label: string; status: "succeeded"; durationMs: number }>;
  comparison?: {
    baselineBuildId: string;
    durationDeltaMs: number;
    rowsChanged: number;
    schemaChanges: number;
  };
}

export interface SqlStudioWorkspaceResponse {
  ok: true;
  kind: "sql_studio_workspace";
  generatedAt: string;
  project: {
    id: string;
    name: string;
    path: string;
    owner: string;
  };
  folders: Array<{
    id: string;
    name: string;
    path: string;
    tables: SqlStudioTable[];
  }>;
  objectTypes?: SqlStudioTable[];
  worksheets: SqlStudioWorksheet[];
  history: SqlStudioHistoryItem[];
  builds: SqlStudioBuildRecord[];
  lineage: {
    nodes: Array<{ id: string; label: string; kind: "uploaded-dataset" | "transform" }>;
    edges: Array<{ id: string; from: string; to: string }>;
  };
  ai?: {
    model: SqlStudioAiModelSelection;
  };
  capabilities?: SqlStudioCapabilities;
}

export interface SqlStudioCapabilities {
  preview: boolean;
  query: boolean;
  download: boolean;
  worksheetRead: boolean;
  worksheetWrite: boolean;
}

export interface SqlStudioExecuteRequest {
  sql?: unknown;
  rowLimit?: unknown;
  timeoutMs?: unknown;
  sourceMode?: unknown;
  worksheetId?: unknown;
}

export const SQL_STUDIO_QUERY_ERROR_CODES = {
  unknownDataSource: "SQL_STUDIO_UNKNOWN_DATA_SOURCE",
  unknownField: "SQL_STUDIO_UNKNOWN_FIELD",
  unsupportedProjection: "SQL_STUDIO_UNSUPPORTED_PROJECTION",
  unsupportedFilter: "SQL_STUDIO_UNSUPPORTED_FILTER",
  unsupportedOrdering: "SQL_STUDIO_UNSUPPORTED_ORDERING",
  unsupportedPagination: "SQL_STUDIO_UNSUPPORTED_PAGINATION",
  unsupportedQueryShape: "SQL_STUDIO_UNSUPPORTED_QUERY_SHAPE",
  unsupportedStatement: "SQL_STUDIO_UNSUPPORTED_STATEMENT",
  invalidTransaction: "SQL_STUDIO_INVALID_TRANSACTION",
  writeConflict: "SQL_STUDIO_WRITE_CONFLICT",
  writeTargetReadOnly: "SQL_STUDIO_WRITE_TARGET_READ_ONLY",
  writeFormatReadOnly: "SQL_STUDIO_WRITE_FORMAT_READ_ONLY",
  alterFormatReadOnly: "SQL_STUDIO_ALTER_FORMAT_READ_ONLY",
  writeSchemaMismatch: "SQL_STUDIO_WRITE_SCHEMA_MISMATCH",
  invalidVersionReference: "SQL_STUDIO_INVALID_VERSION_REFERENCE",
  aiUnavailable: "SQL_STUDIO_AI_UNAVAILABLE",
  aiInvalidResponse: "SQL_STUDIO_AI_INVALID_RESPONSE"
} as const;

export type SqlStudioQueryErrorCode = typeof SQL_STUDIO_QUERY_ERROR_CODES[keyof typeof SQL_STUDIO_QUERY_ERROR_CODES];

export interface SqlStudioWorksheetSaveRequest {
  id?: unknown;
  baseVersion?: unknown;
  name?: unknown;
  location?: unknown;
  sql?: unknown;
  scope?: unknown;
}

export interface SqlStudioWorksheetDraftStageRequest {
  worksheetId?: unknown;
  sql?: unknown;
  baseVersion?: unknown;
}

export interface SqlStudioExecution {
  id: string;
  status: "succeeded";
  sql?: string;
  durationMs: number;
  startedAt: string;
  completedAt: string;
  rowLimit?: number;
  cached?: boolean;
  savedTable?: SqlStudioTable;
  build?: SqlStudioBuildRecord;
  transaction?: {
    statementCount: number;
    writeStatementCount: number;
    resultTableIds: string[];
  };
  result: SqlStudioTable;
}

export interface SqlStudioExecuteResponse {
  ok: true;
  kind: "sql_studio_execute";
  generatedAt: string;
  execution: SqlStudioExecution;
  workspace: SqlStudioWorkspaceResponse;
}

export interface SqlStudioExecuteErrorResponse {
  error: string;
  code?: SqlStudioQueryErrorCode;
  workspace: SqlStudioWorkspaceResponse;
}

export interface SqlStudioWorksheetSaveResponse {
  ok: true;
  kind: "sql_studio_worksheet_save";
  generatedAt: string;
  worksheet: SqlStudioWorksheet;
  workspace: SqlStudioWorkspaceResponse;
}

export interface SqlStudioWorksheetDraftStageResponse {
  ok: true;
  kind: "sql_studio_worksheet_draft_stage";
  generatedAt: string;
  worksheet: SqlStudioWorksheet;
  workspace: SqlStudioWorkspaceResponse;
}

export interface SqlStudioOntologyFunctionPublishRequest {
  worksheetId?: unknown;
  worksheetVersion?: unknown;
  name?: unknown;
  apiName?: unknown;
}

export interface SqlStudioOntologyFunctionPublishResponse {
  ok: true;
  kind: "sql_studio_ontology_function_publish";
  generatedAt: string;
  projectId: string;
  worksheetId: string;
  functionId: string;
  resourceId: string;
  apiName: string;
  version: string;
}

export interface SqlStudioAiModelSelection {
  id: string | null;
  label: string;
  provider?: string;
  model?: string;
  source: "aip-control" | "unavailable";
  usedLlm?: boolean;
  error?: string;
}

export interface SqlStudioAiSuggestionRequest {
  question?: unknown;
  sql?: unknown;
  sqlContext?: unknown;
  locale?: unknown;
  sourceMode?: unknown;
  history?: Array<{
    question?: unknown;
    summary?: unknown;
    sql?: unknown;
  }>;
  tables?: Array<{
    id?: unknown;
    name?: unknown;
    path?: unknown;
    columns?: Array<{ id?: unknown; label?: unknown; type?: unknown }>;
  }>;
}

export interface SqlStudioAiSuggestionResponse {
  ok: true;
  kind: "sql_studio_ai_suggestion";
  generatedAt: string;
  model: SqlStudioAiModelSelection;
  suggestion: {
    title: string;
    prompt: string[];
    summary: string;
    sql: string;
  };
}
