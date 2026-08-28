import type {
  WorkflowLineageRelationshipDeleteRequest,
  WorkflowLineageRelationshipMutation,
  WorkflowLineageRelationshipQuery,
  WorkflowLineageRelationshipSaveRequest,
  WorkflowLineageSettingsSaveRequest,
  WorkflowLineageRunHistoryQuery,
  WorkflowLineageRunHistoryStatus
} from "#shared/workflow-lineage";
import {
  normalizeWorkflowLineageRelationshipId,
  WorkflowLineageRelationshipsError
} from "../relationships/relationships.js";
import {
  WorkflowLineageSettingsError
} from "../settings/settings.js";

const MAX_WORKFLOW_LINEAGE_RELATIONSHIP_LIMIT = 5_000;
const MAX_WORKFLOW_LINEAGE_RUN_HISTORY_LIMIT = 500;

export function readWorkflowLineageSettingsSaveRequest(value: unknown): WorkflowLineageSettingsSaveRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new WorkflowLineageSettingsError("request body must be an object");
  }
  return value as WorkflowLineageSettingsSaveRequest;
}

export function readWorkflowLineageRelationshipSaveRequest(value: unknown): WorkflowLineageRelationshipSaveRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new WorkflowLineageRelationshipsError("request body must be an object");
  }
  return value as WorkflowLineageRelationshipSaveRequest;
}

export function readWorkflowLineageRelationshipDeleteRequest(value: unknown): WorkflowLineageRelationshipDeleteRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new WorkflowLineageRelationshipsError("request body must be an object");
  }
  return value as WorkflowLineageRelationshipDeleteRequest;
}

export function workflowLineageLocale(url: URL): string {
  return url.searchParams.get("locale") || "en-US";
}

export function relationshipMutationFromRequest(
  body: WorkflowLineageRelationshipSaveRequest
): WorkflowLineageRelationshipMutation {
  const relationship = body.relationship && typeof body.relationship === "object" && !Array.isArray(body.relationship)
    ? body.relationship
    : body;
  return {
    id: relationship.id ?? relationship.edgeId,
    edgeId: relationship.edgeId,
    from: relationship.from,
    to: relationship.to,
    label: relationship.label,
    relationType: relationship.relationType,
    branchState: relationship.branchState,
    expectedUpdatedAt: relationship.expectedUpdatedAt ?? body.expectedUpdatedAt
  };
}

export function relationshipIdFromPath(url: URL): string | null {
  const prefix = "/api/workflow-lineage/relationships/";
  if (!url.pathname.startsWith(prefix)) return null;
  const value = decodeURIComponent(url.pathname.slice(prefix.length));
  return value || null;
}

export function relationshipHistoryIdFromPath(url: URL): string | null {
  const prefix = "/api/workflow-lineage/relationships/";
  if (!url.pathname.startsWith(prefix)) return null;
  const historySuffix = "/history";
  if (!url.pathname.endsWith(historySuffix)) return null;
  const encodedId = url.pathname.slice(prefix.length, -historySuffix.length);
  if (!encodedId || encodedId.includes("/")) return null;
  return decodeURIComponent(encodedId) || null;
}

export function relationshipQueryFromUrl(url: URL): WorkflowLineageRelationshipQuery | undefined {
  if (!hasRelationshipQuery(url)) {
    return undefined;
  }
  return {
    from: textQueryParam(url, "from"),
    to: textQueryParam(url, "to"),
    relationType: textQueryParam(url, "relationType"),
    state: relationshipStateQueryParam(url),
    includeDeleted: booleanQueryParam(url, "includeDeleted"),
    limit: relationshipQueryLimit(url)
  };
}

export function relationshipQueryLimit(url: URL): number | undefined {
  const value = textQueryParam(url, "limit");
  if (!value) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new WorkflowLineageRelationshipsError("limit must be a positive integer");
  }
  if (parsed > MAX_WORKFLOW_LINEAGE_RELATIONSHIP_LIMIT) {
    throw new WorkflowLineageRelationshipsError(`limit must be at most ${MAX_WORKFLOW_LINEAGE_RELATIONSHIP_LIMIT}`);
  }
  return parsed;
}

export function workflowLineageRunHistoryQueryFromUrl(url: URL): WorkflowLineageRunHistoryQuery {
  const query: WorkflowLineageRunHistoryQuery = {
    functionId: textQueryParam(url, "functionId"),
    resourceId: textQueryParam(url, "resourceId"),
    sourceExecutor: workflowLineageRunHistorySourceExecutorQueryParam(url),
    caller: textQueryParam(url, "caller"),
    status: workflowLineageRunHistoryStatusQueryParam(url),
    from: dateQueryParam(url, "from"),
    to: dateQueryParam(url, "to"),
    user: textQueryParam(url, "user"),
    minRuntimeMs: nonNegativeIntegerQueryParam(url, "minRuntimeMs"),
    maxRuntimeMs: nonNegativeIntegerQueryParam(url, "maxRuntimeMs"),
    version: textQueryParam(url, "version"),
    failureType: textQueryParam(url, "failureType"),
    limit: workflowLineageRunHistoryLimit(url)
  };
  if (query.from && query.to && Date.parse(query.from) > Date.parse(query.to)) {
    throw new WorkflowLineageSettingsError("from must be before or equal to to");
  }
  if (query.minRuntimeMs !== undefined && query.maxRuntimeMs !== undefined && query.minRuntimeMs > query.maxRuntimeMs) {
    throw new WorkflowLineageSettingsError("minRuntimeMs must be less than or equal to maxRuntimeMs");
  }
  return omitUndefined(query);
}

export function workflowLineageRunHistoryLimit(url: URL): number | undefined {
  const value = textQueryParam(url, "limit");
  if (!value) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > MAX_WORKFLOW_LINEAGE_RUN_HISTORY_LIMIT) {
    throw new WorkflowLineageSettingsError(`limit must be an integer between 1 and ${MAX_WORKFLOW_LINEAGE_RUN_HISTORY_LIMIT}`);
  }
  return parsed;
}

export function workflowLineageRouteErrorStatus(error: unknown): number {
  if (error instanceof WorkflowLineageSettingsError) return error.status;
  if (error instanceof WorkflowLineageRelationshipsError) return error.status;
  const status = error && typeof error === "object" && "status" in error
    ? (error as { status?: unknown }).status
    : undefined;
  return typeof status === "number" && status >= 400 && status < 600 ? status : 500;
}

export function normalizeWorkflowLineagePathRelationshipId(value: unknown): string {
  return normalizeWorkflowLineageRelationshipId(value);
}

function hasRelationshipQuery(url: URL): boolean {
  return ["from", "to", "relationType", "state", "includeDeleted", "limit"]
    .some((name) => url.searchParams.has(name));
}

function textQueryParam(url: URL, name: string): string | undefined {
  const value = url.searchParams.get(name)?.trim();
  return value || undefined;
}

function booleanQueryParam(url: URL, name: string): boolean | undefined {
  const value = url.searchParams.get(name);
  if (value === null) return undefined;
  return value === "" || value === "1" || value.toLowerCase() === "true";
}

function relationshipStateQueryParam(url: URL): "active" | "deleted" | undefined {
  const state = textQueryParam(url, "state");
  if (!state) return undefined;
  if (state === "active" || state === "deleted") return state;
  throw new WorkflowLineageRelationshipsError("state must be active or deleted");
}

function workflowLineageRunHistoryStatusQueryParam(url: URL): WorkflowLineageRunHistoryStatus | undefined {
  const status = textQueryParam(url, "status");
  if (!status) return undefined;
  if (status === "success" || status === "failure" || status === "running" || status === "blocked") return status;
  throw new WorkflowLineageSettingsError("status must be success, failure, running, or blocked");
}

function workflowLineageRunHistorySourceExecutorQueryParam(
  url: URL
): WorkflowLineageRunHistoryQuery["sourceExecutor"] {
  const sourceExecutor = textQueryParam(url, "sourceExecutor");
  if (!sourceExecutor) return undefined;
  if (sourceExecutor === "logic") return sourceExecutor;
  throw new WorkflowLineageSettingsError("sourceExecutor must be logic");
}

function dateQueryParam(url: URL, name: string): string | undefined {
  const value = textQueryParam(url, name);
  if (!value) return undefined;
  if (!Number.isFinite(Date.parse(value))) {
    throw new WorkflowLineageSettingsError(`${name} must be a valid ISO timestamp`);
  }
  return value;
}

function nonNegativeIntegerQueryParam(url: URL, name: string): number | undefined {
  const value = textQueryParam(url, name);
  if (!value) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new WorkflowLineageSettingsError(`${name} must be a non-negative integer`);
  }
  return parsed;
}

function omitUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}
