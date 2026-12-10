import {createRouteAipModelAccess} from "../http/route_aip_model_access.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  SqlStudioCapabilities,
  SqlStudioAiSuggestionRequest,
  SqlStudioExecuteRequest,
  SqlStudioOntologyFunctionPublishRequest,
  SqlStudioWorkspaceResponse,
  SqlStudioWorksheetDraftStageRequest,
  SqlStudioWorksheetSaveRequest
} from "#shared/sql-studio";
import { sendJson } from "../http/http.js";
import { HttpRouteError, readJsonBodyWithSchema, sendRouteError } from "../http/route_helpers.js";
import { requestIdSchema, requestPositiveIntegerSchema, requestRequiredTextSchema, requestStrictObject } from "../http/request_schema.js";
import type { PlatformSqlStudioService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import {
  PLATFORM_PERMISSION_SQL_DOWNLOAD,
  PLATFORM_PERMISSION_SQL_PREVIEW,
  PLATFORM_PERMISSION_SQL_READ,
  PLATFORM_PERMISSION_SQL_WORKSHEET_READ,
  PLATFORM_PERMISSION_SQL_WORKSHEET_WRITE
} from "../platform/identity/platform_auth.js";
import { projectContextFiltersFromUrl } from "../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import {
  requireRouteProjectAccess,
  type RouteProjectAccessMode,
  type RouteProjectAccessResult
} from "./access/route_project_access.js";
import {
  requireRouteSessionUser,
  sessionHasPlatformPermission
} from "./route_auth.js";

interface SqlStudioRouteContext {
  sqlStudio: PlatformSqlStudioService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

const sqlStudioSourceModeSchema = z.enum(["datasources", "objectTypes"]);
const sqlStudioExecuteRequestSchema = requestStrictObject({
  sql: z.string().max(1_048_576).optional(),
  rowLimit: requestPositiveIntegerSchema.max(10_000).optional(),
  timeoutMs: requestPositiveIntegerSchema.max(120_000).optional(),
  sourceMode: sqlStudioSourceModeSchema.optional(),
  worksheetId: requestIdSchema.optional()
}) satisfies z.ZodType<SqlStudioExecuteRequest>;
const sqlStudioWorksheetSaveRequestSchema = requestStrictObject({
  id: requestIdSchema.optional(),
  baseVersion: requestPositiveIntegerSchema.optional(),
  name: requestRequiredTextSchema.max(512).optional(),
  location: requestRequiredTextSchema.max(2_048).optional(),
  sql: z.string().max(1_048_576).optional(),
  scope: z.enum(["private", "project"]).optional()
}) satisfies z.ZodType<SqlStudioWorksheetSaveRequest>;
const sqlStudioWorksheetDraftStageRequestSchema = requestStrictObject({
  worksheetId: requestIdSchema.optional(),
  sql: z.string().max(1_048_576).optional(),
  baseVersion: requestPositiveIntegerSchema.optional()
}) satisfies z.ZodType<SqlStudioWorksheetDraftStageRequest>;
const sqlStudioOntologyFunctionPublishRequestSchema = requestStrictObject({
  worksheetId: requestIdSchema.optional(),
  worksheetVersion: requestPositiveIntegerSchema.optional(),
  name: requestRequiredTextSchema.max(512).optional(),
  apiName: z.string().trim().regex(/^[a-z][A-Za-z0-9]{0,98}$/u).optional()
}) satisfies z.ZodType<SqlStudioOntologyFunctionPublishRequest>;
const sqlStudioAiSuggestionRequestSchema = requestStrictObject({
  question: requestRequiredTextSchema.optional(),
  sql: z.string().max(1_048_576).optional(),
  sqlContext: z.string().max(1_048_576).optional(),
  locale: requestRequiredTextSchema.max(64).optional(),
  sourceMode: sqlStudioSourceModeSchema.optional(),
  history: z.array(requestStrictObject({
    question: requestRequiredTextSchema.optional(),
    summary: requestRequiredTextSchema.optional(),
    sql: z.string().max(1_048_576).optional()
  })).max(100).optional(),
  tables: z.array(requestStrictObject({
    id: requestIdSchema.optional(),
    name: requestRequiredTextSchema.max(512).optional(),
    path: requestRequiredTextSchema.max(2_048).optional(),
    columns: z.array(requestStrictObject({
      id: requestIdSchema.optional(),
      label: requestRequiredTextSchema.max(512).optional(),
      type: requestIdSchema.optional()
    })).max(10_000).optional()
  })).max(1_000).optional()
}) satisfies z.ZodType<SqlStudioAiSuggestionRequest>;

export async function handleSqlStudioRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: SqlStudioRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/sql-studio")) {
    return false;
  }

  try {
    const filters = projectContextFiltersFromUrl(url);

    if (request.method === "GET" && url.pathname === "/api/sql-studio") {
      const access = await requireSqlStudioProjectAccess(request, context, url, "read");
      const capabilities = await requireSqlStudioCapabilities(request, context.auth);
      const workspace = sqlStudioWorkspaceForCapabilities(await context.sqlStudio.workspace({
        ...filters,
        ...sqlStudioAccessFilters(access)
      }), capabilities);
      sendJson(response, url.searchParams.get("view") === "summary"
        ? sqlStudioWorkspaceSummary(workspace)
        : workspace);
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/sql-studio/table") {
      const tableId = url.searchParams.get("tableId")?.trim();
      if (!tableId) throw new HttpRouteError("sql studio tableId is required", 400);
      const access = await requireSqlStudioProjectAccess(request, context, url, "read");
      const capabilities = await requireSqlStudioCapabilities(request, context.auth);
      requireSqlQueryCapability(capabilities, 1000);
      const workspace = await context.sqlStudio.workspace({
        ...filters,
        ...sqlStudioAccessFilters(access)
      });
      const table = workspace.folders.flatMap((folder) => folder.tables).find((candidate) => candidate.id === tableId);
      if (!table) throw new HttpRouteError(`sql studio table ${tableId} was not found`, 404);
      sendJson(response, {
        ok: true,
        kind: "sql_studio_table",
        generatedAt: workspace.generatedAt,
        projectId: workspace.project.id,
        table
      });
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/sql-studio/execute") {
      const body = await readJsonBodyWithSchema(request, sqlStudioExecuteRequestSchema);
      const access = await requireSqlStudioProjectAccess(request, context, url, sqlStudioExecuteAccessMode(body));
      const capabilities = await requireSqlStudioCapabilities(request, context.auth);
      requireSqlExecuteCapability(body, capabilities);
      const rawResult = await context.sqlStudio.execute(body, {
        ...filters,
        ...sqlStudioAccessFilters(access)
      });
      const result = {
        ...rawResult,
        workspace: sqlStudioWorkspaceForCapabilities(rawResult.workspace, capabilities)
      };
      sendJson(response, url.searchParams.get("view") === "summary"
        ? { ...result, workspace: sqlStudioWorkspaceSummary(result.workspace) }
        : result);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/sql-studio/worksheets") {
      const body = await readJsonBodyWithSchema(request, sqlStudioWorksheetSaveRequestSchema);
      const access = await requireSqlStudioProjectAccess(request, context, url, "write");
      const capabilities = await requireSqlStudioCapabilities(request, context.auth);
      requireSqlWorksheetWrite(capabilities);
      const rawResult = await context.sqlStudio.saveWorksheet(body, {
        ...filters,
        ...sqlStudioAccessFilters(access)
      });
      const result = {
        ...rawResult,
        workspace: sqlStudioWorkspaceForCapabilities(rawResult.workspace, capabilities)
      };
      sendJson(response, url.searchParams.get("view") === "summary"
        ? { ...result, workspace: sqlStudioWorkspaceSummary(result.workspace) }
        : result);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/sql-studio/worksheet-drafts") {
      const body = await readJsonBodyWithSchema(request, sqlStudioWorksheetDraftStageRequestSchema);
      const access = await requireSqlStudioProjectAccess(request, context, url, "write");
      const capabilities = await requireSqlStudioCapabilities(request, context.auth);
      requireSqlWorksheetWrite(capabilities);
      const rawResult = await context.sqlStudio.stageWorksheetDraft(body, {
        ...filters,
        ...sqlStudioAccessFilters(access)
      });
      const result = {
        ...rawResult,
        workspace: sqlStudioWorkspaceForCapabilities(rawResult.workspace, capabilities)
      };
      sendJson(response, url.searchParams.get("view") === "summary"
        ? { ...result, workspace: sqlStudioWorkspaceSummary(result.workspace) }
        : result);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/sql-studio/ontology-functions") {
      const body = await readJsonBodyWithSchema(request, sqlStudioOntologyFunctionPublishRequestSchema);
      const access = await requireSqlStudioProjectAccess(request, context, url, "write");
      const capabilities = await requireSqlStudioCapabilities(request, context.auth);
      requireSqlWorksheetWrite(capabilities);
      sendJson(response, await context.sqlStudio.publishOntologyFunction(body, {
        ...filters,
        ...sqlStudioAccessFilters(access)
      }), 201);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/sql-studio/ai") {
      const body = await readJsonBodyWithSchema(request, sqlStudioAiSuggestionRequestSchema);
      const access = await requireSqlStudioProjectAccess(request, context, url, "read");
      const capabilities = await requireSqlStudioCapabilities(request, context.auth);
      requireSqlAiCapability(body, capabilities);
      sendJson(response, await context.sqlStudio.aiSuggestion(body, {
        ...filters,
        ...sqlStudioAccessFilters(access),
        modelAccess:createRouteAipModelAccess(request,context.auth!,await requireRouteSessionUser(request,context.auth))
      }));
      return true;
    }

    sendJson(response, { error: "sql studio endpoint not found" }, 404);
    return true;
  } catch (error) {
    sendRouteError(response, url.searchParams.get("view") === "summary"
      ? sqlStudioSummaryRouteError(error)
      : error);
    return true;
  }
}

async function requireSqlStudioCapabilities(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined
): Promise<SqlStudioCapabilities> {
  const session = await requireRouteSessionUser(request, auth);
  const capabilities = {
    preview: sessionHasPlatformPermission(session, PLATFORM_PERMISSION_SQL_PREVIEW),
    query: sessionHasPlatformPermission(session, PLATFORM_PERMISSION_SQL_READ),
    download: sessionHasPlatformPermission(session, PLATFORM_PERMISSION_SQL_DOWNLOAD),
    worksheetRead: sessionHasPlatformPermission(session, PLATFORM_PERMISSION_SQL_WORKSHEET_READ),
    worksheetWrite: sessionHasPlatformPermission(session, PLATFORM_PERMISSION_SQL_WORKSHEET_WRITE)
  };
  return capabilities;
}

function requireSqlExecuteCapability(
  request: SqlStudioExecuteRequest,
  capabilities: SqlStudioCapabilities
): void {
  if (request.sourceMode === "objectTypes") return;
  if (sqlStudioExecuteAccessMode(request) === "write") {
    if (!capabilities.query) {
      throw new HttpRouteError("Query datasets using SQL permission is required", 403);
    }
    return;
  }
  const requestedLimit = typeof request.rowLimit === "number" ? request.rowLimit : 1000;
  requireSqlQueryCapability(capabilities, requestedLimit);
}

function requireSqlAiCapability(
  request: SqlStudioAiSuggestionRequest,
  capabilities: SqlStudioCapabilities
): void {
  if (request.sourceMode === "objectTypes") return;
  requireSqlQueryCapability(capabilities, 1000);
}

function requireSqlQueryCapability(capabilities: SqlStudioCapabilities, requestedLimit: number): void {
  if (requestedLimit > 1000 && !capabilities.query) {
    throw new HttpRouteError("Query datasets using SQL permission is required for previews above 1,000 rows", 403);
  }
  if (!capabilities.preview && !capabilities.query) {
    throw new HttpRouteError("Preview or Query datasets using SQL permission is required", 403);
  }
}

function requireSqlWorksheetWrite(capabilities: SqlStudioCapabilities): void {
  if (!capabilities.worksheetWrite) {
    throw new HttpRouteError("Write SQL worksheets permission is required", 403);
  }
}

function sqlStudioWorkspaceForCapabilities(
  workspace: SqlStudioWorkspaceResponse,
  capabilities: SqlStudioCapabilities
): SqlStudioWorkspaceResponse {
  const canReadDatasetRows = capabilities.preview || capabilities.query;
  return {
    ...workspace,
    capabilities,
    folders: canReadDatasetRows
      ? workspace.folders
      : workspace.folders.map((folder) => ({
          ...folder,
          tables: folder.tables.map((table) => ({
            ...table,
            rows: []
          }))
        })),
    worksheets: capabilities.worksheetRead ? workspace.worksheets : []
  };
}

function sqlStudioAccessFilters(access: RouteProjectAccessResult) {
  return {
    ...access.accessOptions,
    ...(access.actor ? { actor: access.actor } : {}),
    principal: access.principal
  };
}

export function sqlStudioExecuteAccessMode(request: SqlStudioExecuteRequest): RouteProjectAccessMode {
  if (typeof request.sql !== "string") return "write";
  const sql = request.sql
    .replace(/^\s*(?:(?:--[^\r\n]*(?:\r?\n|$))|(?:\/\*[\s\S]*?\*\/))*/u, "")
    .trimStart();
  return /^(?:select|with)\b/iu.test(sql) ? "read" : "write";
}

export function sqlStudioWorkspaceSummary(workspace: SqlStudioWorkspaceResponse): SqlStudioWorkspaceResponse {
  return {
    ...workspace,
    objectTypes: workspace.objectTypes?.map((objectType) => ({
      ...objectType,
      rows: []
    })),
    folders: workspace.folders.map((folder) => ({
      ...folder,
      tables: folder.tables.map((table) => ({
        ...table,
        rows: []
      }))
    }))
  };
}

function sqlStudioSummaryRouteError(error: unknown): unknown {
  if (!error || typeof error !== "object" || !("details" in error)) return error;
  const details = (error as { details?: unknown }).details;
  if (!details || typeof details !== "object" || Array.isArray(details)) return error;
  const workspace = (details as Record<string, unknown>).workspace;
  if (!isSqlStudioWorkspaceResponse(workspace)) return error;
  (details as Record<string, unknown>).workspace = sqlStudioWorkspaceSummary(workspace);
  return error;
}

function isSqlStudioWorkspaceResponse(value: unknown): value is SqlStudioWorkspaceResponse {
  if (!value || typeof value !== "object") return false;
  const workspace = value as Partial<SqlStudioWorkspaceResponse>;
  return workspace.kind === "sql_studio_workspace"
    && Array.isArray(workspace.folders)
    && workspace.folders.every((folder) => Boolean(folder)
      && typeof folder === "object"
      && Array.isArray(folder.tables));
}

async function requireSqlStudioProjectAccess(
  request: IncomingMessage,
  context: SqlStudioRouteContext,
  url: URL,
  mode: RouteProjectAccessMode
) {
  const filters = projectContextFiltersFromUrl(url);
  if (!filters.projectId) {
    throw new HttpRouteError(`sql studio ${mode} access requires projectId`, 400);
  }
  return requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope: filters,
    mode,
    area: "sql studio"
  });
}
