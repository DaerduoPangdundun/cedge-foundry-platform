/** Project-owned task history contains sealed result references, never copied tool quantities. */
export interface FreeApplicationHistoryDrawing {
  id: string;
  name: string;
  sourceScope: "project_file" | "project";
  sourceResourceId?: string;
  fileId?: string;
  sourceSha256: string;
}

export interface FreeApplicationTaskSummary {
  taskId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt?: string;
  origin: "application" | "legacy_tool_result";
  primaryResultId: string;
  /** Explicitly saved conflict recovery draft; the original task remains unchanged. */
  draftOfTaskId?: string;
  drawing: FreeApplicationHistoryDrawing;
  descriptor: Record<string, unknown>;
  /** Response-only metadata: the original query has filters the current draft cannot reproduce. */
  repeatable?: boolean;
}

export interface FreeApplicationTaskResult {
  resultId: string;
  sha256: string;
  toolName: string;
  request: Record<string, unknown>;
  result: Record<string, unknown>;
}

export interface FreeApplicationTaskHistory extends FreeApplicationTaskSummary {
  applicationVersion: number;
  applicationArtifactSha256: string;
  agentId: string;
  agentResourceId: string;
  agentVersion: number;
  inspectionResultId?: string;
  resultRefs: Array<{ resultId: string; sha256: string }>;
}

export interface FreeApplicationSaveTaskRequest {
  taskId: string;
  title: string;
  primaryResultId: string;
  inspectionResultId?: string;
  resultIds: string[];
  descriptor: Record<string, unknown>;
  expectedUpdatedAt?: string;
  /** Creating a fork requires a new draft:<uuid> identity and the same sealed primary result. */
  draftOfTaskId?: string;
}

export interface FreeApplicationTaskPage {
  tasks: FreeApplicationTaskSummary[];
  page: { cursor: string | null; legacyCursor: string | null; mode?: "unified"; query?: string;
    limit?: number; offset?: number; total?: number; hasNext?: boolean };
}

/** Presence of query (including an empty string) opts into one authorized saved/legacy page. */
export interface FreeApplicationTaskQuery {query?: string; limit?: number; cursor?: string; legacyCursor?: string; page?: number;}

export interface FreeApplicationOpenedTask {
  task: FreeApplicationTaskHistory;
  results: FreeApplicationTaskResult[];
}
