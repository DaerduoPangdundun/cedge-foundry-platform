import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type {
  SqlStudioAiSuggestionResponse,
  SqlStudioAiSuggestionRequest,
  SqlStudioExecuteRequest,
  SqlStudioExecuteResponse,
  SqlStudioOntologyFunctionPublishResponse,
  SqlStudioOntologyFunctionPublishRequest,
  SqlStudioTable,
  SqlStudioWorksheetDraftStageRequest,
  SqlStudioWorksheetDraftStageResponse,
  SqlStudioWorksheetSaveRequest,
  SqlStudioWorksheetSaveResponse,
  SqlStudioWorkspaceResponse
} from "#shared/sql-studio";
import type { PlatformSqlStudioService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  PLATFORM_PERMISSION_SQL_DOWNLOAD,
  PLATFORM_PERMISSION_SQL_PREVIEW,
  PLATFORM_PERMISSION_SQL_READ,
  PLATFORM_PERMISSION_SQL_WORKSHEET_READ,
  PLATFORM_PERMISSION_SQL_WORKSHEET_WRITE
} from "../platform/identity/platform_auth.js";
import type { PlatformProjectContextFilters } from "../platform/projects/project_context_filtering.js";
import type {
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { handleSqlStudioRoutes, sqlStudioExecuteAccessMode } from "./sql_studio.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
}

interface SqlStudioCaptures {
  workspace: PlatformProjectContextFilters[];
  execute: Array<{ request: SqlStudioExecuteRequest; filters: PlatformProjectContextFilters }>;
  worksheets: Array<{ request: SqlStudioWorksheetSaveRequest; filters: PlatformProjectContextFilters }>;
  drafts: Array<{ request: SqlStudioWorksheetDraftStageRequest; filters: PlatformProjectContextFilters }>;
  functions: Array<{ request: SqlStudioOntologyFunctionPublishRequest; filters: PlatformProjectContextFilters }>;
  ai: Array<{ request: SqlStudioAiSuggestionRequest; filters: PlatformProjectContextFilters }>;
}

describe("sql studio routes", () => {
  it("classifies read-only SQL independently from mutating statements", () => {
    assert.equal(sqlStudioExecuteAccessMode({ sql: "select * from service_visits" }), "read");
    assert.equal(sqlStudioExecuteAccessMode({ sql: "-- inspect\nWITH visits AS (SELECT 1) SELECT * FROM visits" }), "read");
    assert.equal(sqlStudioExecuteAccessMode({ sql: "/* publish */ CREATE TABLE visits_copy AS SELECT 1" }), "write");
    assert.equal(sqlStudioExecuteAccessMode({ sql: "INSERT INTO visits VALUES (1)" }), "write");
    assert.equal(sqlStudioExecuteAccessMode({} as SqlStudioExecuteRequest), "write");
  });

  it("enforces project membership before scoped SQL Studio reads and writes", async () => {
    const viewerCaptures = sqlStudioCaptures();
    await withSqlStudioApi(async ({ request }) => {
      const workspace = await request("/api/sql-studio?projectId=project-one");
      assert.equal(workspace.status, 200);
      assert.equal(workspace.body.kind, "sql_studio_workspace");
      assert.deepEqual(workspace.body.capabilities, sqlStudioCapabilities());
      assert.deepEqual(viewerCaptures.workspace[0], sqlStudioFilter("project-one", "viewer_user"));

      const summary = await request("/api/sql-studio?projectId=project-one&view=summary");
      assert.equal(summary.status, 200);
      const summaryTable = ((summary.body.folders as Array<{ tables: SqlStudioTable[] }>)[0]?.tables ?? [])[0];
      assert.equal(summaryTable?.rowCount, 1);
      assert.deepEqual(summaryTable?.rows, []);
      assert.deepEqual(viewerCaptures.workspace[1], sqlStudioFilter("project-one", "viewer_user"));

      const table = await request("/api/sql-studio/table?projectId=project-one&resourceId=resource-one&tableId=service_visits");
      assert.equal(table.status, 200);
      assert.equal(table.body.kind, "sql_studio_table");
      assert.equal(table.body.projectId, "project-one");
      assert.deepEqual((table.body.table as SqlStudioTable).rows, [{ id: "visit-1" }]);
      assert.deepEqual(viewerCaptures.workspace[2], {
        ...sqlStudioFilter("project-one", "viewer_user"),
        resourceId: "resource-one"
      });

      const unknownTable = await request("/api/sql-studio/table?projectId=project-one&tableId=unknown_table");
      assert.equal(unknownTable.status, 404);
      assert.equal(unknownTable.body.error, "sql studio table unknown_table was not found");

      const ai = await request("/api/sql-studio/ai?projectId=project-one", {
        method: "POST",
        body: {
          question: "Explain the current worksheet",
          sql: "select * from service_visits",
          sourceMode: "datasources",
          history: [{
            question: "Generate monthly visits SQL",
            summary: "Generated a monthly visit aggregation.",
            sql: "select visit_month, count(*) from visits group by visit_month"
          }]
        }
      });
      assert.equal(ai.status, 200);
      assert.equal(ai.body.kind, "sql_studio_ai_suggestion");
      assert.deepEqual(viewerCaptures.ai[0]?.filters, sqlStudioFilter("project-one", "viewer_user"));
      assert.deepEqual(viewerCaptures.ai[0]?.request, {
        question: "Explain the current worksheet",
        sql: "select * from service_visits",
        sourceMode: "datasources",
        history: [{
          question: "Generate monthly visits SQL",
          summary: "Generated a monthly visit aggregation.",
          sql: "select visit_month, count(*) from visits group by visit_month"
        }]
      });

      const readQuery = await request("/api/sql-studio/execute?projectId=project-one", {
        method: "POST",
        body: {
          sql: "select * from service_visits"
        }
      });
      assert.equal(readQuery.status, 200);
      assert.equal(viewerCaptures.execute.length, 1);
      assert.deepEqual(viewerCaptures.execute[0]?.filters, sqlStudioFilter("project-one", "viewer_user"));

      const blockedWrite = await request("/api/sql-studio/execute?projectId=project-one", {
        method: "POST",
        body: {
          sql: "create or replace table monthly_visits_summary as select * from service_visits"
        }
      });
      assert.equal(blockedWrite.status, 403);
      assert.equal(blockedWrite.body.error, "sql studio project write access is forbidden");
      assert.equal(viewerCaptures.execute.length, 1);
    }, {
      sqlStudio: sqlStudioService(viewerCaptures),
      auth: authService("viewer_user"),
      projects: projectService("viewer", "viewer_user")
    });

    const memberCaptures = sqlStudioCaptures();
    await withSqlStudioApi(async ({ request }) => {
      const executed = await request("/api/sql-studio/execute?projectId=project-one&view=summary", {
        method: "POST",
        body: {
          sql: "create or replace table monthly_visits_summary as select * from service_visits"
        }
      });
      assert.equal(executed.status, 200);
      assert.equal(executed.body.kind, "sql_studio_execute");
      assert.deepEqual(((executed.body.workspace as SqlStudioWorkspaceResponse).folders[0]?.tables ?? [])[0]?.rows, []);
      assert.deepEqual(((executed.body.execution as SqlStudioExecuteResponse["execution"]).result.rows), [{ id: "visit-1" }]);
      assert.deepEqual(memberCaptures.execute[0]?.filters, sqlStudioFilter("project-one", "member_user"));

      const saved = await request("/api/sql-studio/worksheets?projectId=project-one&view=summary", {
        method: "POST",
        body: {
          name: "Monthly Visits",
          sql: "select * from monthly_visits_summary",
          scope: "project"
        }
      });
      assert.equal(saved.status, 200);
      assert.equal(saved.body.kind, "sql_studio_worksheet_save");
      assert.deepEqual(((saved.body.workspace as SqlStudioWorkspaceResponse).folders[0]?.tables ?? [])[0]?.rows, []);
      assert.deepEqual(memberCaptures.worksheets[0]?.filters, sqlStudioFilter("project-one", "member_user"));

      const staged = await request("/api/sql-studio/worksheet-drafts?projectId=project-one&view=summary", {
        method: "POST",
        body: {
          worksheetId: "worksheet-route-test",
          sql: "select * from monthly_visits_summary where ready = true",
          baseVersion: 1
        }
      });
      assert.equal(staged.status, 200);
      assert.equal(staged.body.kind, "sql_studio_worksheet_draft_stage");
      assert.deepEqual(memberCaptures.drafts[0]?.filters, sqlStudioFilter("project-one", "member_user"));
    }, {
      sqlStudio: sqlStudioService(memberCaptures),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("rejects scoped SQL Studio access for non-members", async () => {
    const captures = sqlStudioCaptures();
    await withSqlStudioApi(async ({ request }) => {
      const response = await request("/api/sql-studio?projectId=project-one");
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "sql studio project access is forbidden");
      assert.equal(captures.workspace.length, 0);
    }, {
      sqlStudio: sqlStudioService(captures),
      auth: authService("outsider_user"),
      projects: projectService("viewer", "viewer_user")
    });
  });

  it("preserves the verified actor for unrestricted administrators", async () => {
    const captures = sqlStudioCaptures();
    await withSqlStudioApi(async ({ request }) => {
      const workspace = await request("/api/sql-studio?projectId=project-one");
      assert.equal(workspace.status, 200);
      assert.deepEqual(captures.workspace[0], {
        ...sqlStudioFilter("project-one", "admin_user", [PLATFORM_PERMISSION_PLATFORM_ADMIN]),
        unrestricted: true,
        elevation: {
          kind: "platform_permission",
          principalId: "admin_user",
          permission: "project.manage",
          reason: "project.manage"
        }
      });

      const executed = await request("/api/sql-studio/execute?projectId=project-one", {
        method: "POST",
        body: { sql: "select 1" }
      });
      assert.equal(executed.status, 200);
      assert.deepEqual(captures.execute[0]?.filters, {
        ...sqlStudioFilter("project-one", "admin_user", [PLATFORM_PERMISSION_PLATFORM_ADMIN]),
        unrestricted: true,
        elevation: {
          kind: "platform_permission",
          principalId: "admin_user",
          permission: "project.manage",
          reason: "project.manage"
        }
      });
    }, {
      sqlStudio: sqlStudioService(captures),
      auth: authService("admin_user", [PLATFORM_PERMISSION_PLATFORM_ADMIN]),
      projects: projectService("viewer", "member_user")
    });
  });

  it("enforces independent SQL preview, query, worksheet, and download operations", async () => {
    const previewCaptures = sqlStudioCaptures();
    await withSqlStudioApi(async ({ request }) => {
      const workspace = await request("/api/sql-studio?projectId=project-one");
      assert.equal(workspace.status, 200);
      assert.deepEqual(workspace.body.capabilities, sqlStudioCapabilities({
        query: false,
        download: false,
        worksheetRead: false,
        worksheetWrite: false
      }));
      assert.deepEqual(workspace.body.worksheets, []);

      const preview = await request("/api/sql-studio/execute?projectId=project-one", {
        method: "POST",
        body: { sql: "select 1", rowLimit: 1000 }
      });
      assert.equal(preview.status, 200);

      const previewAi = await request("/api/sql-studio/ai?projectId=project-one", {
        method: "POST",
        body: { question: "Explain this query", sourceMode: "datasources", sql: "select 1" }
      });
      assert.equal(previewAi.status, 200);

      const extendedPreview = await request("/api/sql-studio/execute?projectId=project-one", {
        method: "POST",
        body: { sql: "select 1", rowLimit: 10000 }
      });
      assert.equal(extendedPreview.status, 403);
      assert.equal(
        extendedPreview.body.error,
        "Query datasets using SQL permission is required for previews above 1,000 rows"
      );

      const save = await request("/api/sql-studio/worksheets?projectId=project-one", {
        method: "POST",
        body: { name: "Blocked", scope: "private", sql: "select 1" }
      });
      assert.equal(save.status, 403);
      assert.equal(save.body.error, "Write SQL worksheets permission is required");
    }, {
      sqlStudio: sqlStudioService(previewCaptures),
      auth: authService("preview_user", [PLATFORM_PERMISSION_SQL_PREVIEW]),
      projects: projectService("member", "preview_user")
    });

    const worksheetCaptures = sqlStudioCaptures();
    await withSqlStudioApi(async ({ request }) => {
      const workspace = await request("/api/sql-studio?projectId=project-one");
      assert.equal(workspace.status, 200);
      assert.deepEqual(workspace.body.capabilities, sqlStudioCapabilities({
        preview: false,
        query: false,
        download: false,
        worksheetWrite: false
      }));

      const execute = await request("/api/sql-studio/execute?projectId=project-one", {
        method: "POST",
        body: { sql: "select 1" }
      });
      assert.equal(execute.status, 403);
      assert.equal(execute.body.error, "Preview or Query datasets using SQL permission is required");

      const ai = await request("/api/sql-studio/ai?projectId=project-one", {
        method: "POST",
        body: { question: "Show rows", sourceMode: "datasources" }
      });
      assert.equal(ai.status, 403);
      assert.equal(ai.body.error, "Preview or Query datasets using SQL permission is required");
      assert.equal(worksheetCaptures.ai.length, 0);
    }, {
      sqlStudio: sqlStudioService(worksheetCaptures),
      auth: authService("worksheet_reader", [PLATFORM_PERMISSION_SQL_WORKSHEET_READ]),
      projects: projectService("viewer", "worksheet_reader")
    });

    const objectModeCaptures = sqlStudioCaptures();
    await withSqlStudioApi(async ({ request }) => {
      const workspace = await request("/api/sql-studio?projectId=project-one");
      assert.equal(workspace.status, 200);
      assert.deepEqual(workspace.body.capabilities, sqlStudioCapabilities({
        preview: false,
        query: false,
        download: false,
        worksheetRead: false,
        worksheetWrite: false
      }));
      const table = ((workspace.body.folders as Array<{ tables: SqlStudioTable[] }>)[0]?.tables ?? [])[0];
      assert.deepEqual(table?.rows, []);

      const objectQuery = await request("/api/sql-studio/execute?projectId=project-one", {
        method: "POST",
        body: {
          sourceMode: "objectTypes",
          sql: "SELECT * FROM object_type('ServiceVisit')"
        }
      });
      assert.equal(objectQuery.status, 200);

      const objectAi = await request("/api/sql-studio/ai?projectId=project-one", {
        method: "POST",
        body: {
          question: "List service visits",
          sourceMode: "objectTypes"
        }
      });
      assert.equal(objectAi.status, 200);

      const dataQuery = await request("/api/sql-studio/execute?projectId=project-one", {
        method: "POST",
        body: { sourceMode: "datasources", sql: "select 1" }
      });
      assert.equal(dataQuery.status, 403);
    }, {
      sqlStudio: sqlStudioService(objectModeCaptures),
      auth: authService("object_mode_user", []),
      projects: projectService("viewer", "object_mode_user")
    });
  });

  it("summarizes structured SQL execution error workspaces only when requested", async () => {
    const captures = sqlStudioCaptures();
    const service = sqlStudioService(captures);
    service.execute = async (_request, filters = {}) => {
      const error = new Error("unsupported query shape") as Error & {
        status: number;
        details: Record<string, unknown>;
      };
      error.status = 400;
      error.details = {
        code: "SQL_STUDIO_UNSUPPORTED_QUERY_SHAPE",
        workspace: workspaceResponse(filters)
      };
      throw error;
    };
    await withSqlStudioApi(async ({ request }) => {
      const summary = await request("/api/sql-studio/execute?projectId=project-one&view=summary", {
        method: "POST",
        body: { sql: "unsupported query" }
      });
      assert.equal(summary.status, 400);
      assert.equal(summary.body.error, "unsupported query shape");
      assert.equal(summary.body.code, "SQL_STUDIO_UNSUPPORTED_QUERY_SHAPE");
      assert.deepEqual(((summary.body.workspace as SqlStudioWorkspaceResponse).folders[0]?.tables ?? [])[0]?.rows, []);

      const full = await request("/api/sql-studio/execute?projectId=project-one", {
        method: "POST",
        body: { sql: "unsupported query" }
      });
      assert.equal(full.status, 400);
      assert.deepEqual(((full.body.workspace as SqlStudioWorkspaceResponse).folders[0]?.tables ?? [])[0]?.rows, [{ id: "visit-1" }]);
    }, {
      sqlStudio: service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("requires project scope for SQL Studio writes when auth is configured", async () => {
    const captures = sqlStudioCaptures();
    await withSqlStudioApi(async ({ request }) => {
      const response = await request("/api/sql-studio/worksheets", {
        method: "POST",
        body: {
          name: "Unscoped worksheet",
          sql: "select 1"
        }
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "sql studio write access requires projectId");
      assert.equal(captures.worksheets.length, 0);
    }, {
      sqlStudio: sqlStudioService(captures),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("requires project scope for SQL Studio reads when auth is configured", async () => {
    const captures = sqlStudioCaptures();
    await withSqlStudioApi(async ({ request }) => {
      const workspace = await request("/api/sql-studio");
      assert.equal(workspace.status, 400);
      assert.equal(workspace.body.error, "sql studio read access requires projectId");
      assert.equal(captures.workspace.length, 0);

      const ai = await request("/api/sql-studio/ai", { method: "POST", body: {} });
      assert.equal(ai.status, 400);
      assert.equal(ai.body.error, "sql studio read access requires projectId");
      assert.equal(captures.ai.length, 0);
    }, {
      sqlStudio: sqlStudioService(captures),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("publishes Ontology SQL Functions only through a scoped writable project session", async () => {
    const captures = sqlStudioCaptures();
    await withSqlStudioApi(async ({ request }) => {
      const response = await request("/api/sql-studio/ontology-functions?projectId=project-one", {
        method: "POST",
        body: {
          worksheetId: "worksheet-route-test",
          name: "Animals by type",
          apiName: "animalsByType"
        }
      });
      assert.equal(response.status, 201);
      assert.equal(response.body.kind, "sql_studio_ontology_function_publish");
      assert.deepEqual(captures.functions[0], {
        request: {
          worksheetId: "worksheet-route-test",
          name: "Animals by type",
          apiName: "animalsByType"
        },
        filters: sqlStudioFilter("project-one", "member_user")
      });
    }, {
      sqlStudio: sqlStudioService(captures),
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });
});

function sqlStudioFilter(
  projectId: string,
  actor: string,
  permissions: string[] = SQL_STUDIO_TEST_PERMISSIONS
): JsonObject {
  return {
    projectId,
    actor,
    organizationId: "platform",
    spaceId: "platform-default",
    actorPermissions: permissions,
    principal: {
      id: actor,
      displayName: actor,
      permissions,
      organizationIds: ["platform"],
      attributes: {
        userId: actor,
        organizationId: "platform",
        spaceId: "platform-default"
      },
      source: "verified_session"
    }
  };
}

function sqlStudioCapabilities(overrides: Partial<Record<
  "preview" | "query" | "download" | "worksheetRead" | "worksheetWrite",
  boolean
>> = {}): JsonObject {
  return {
    preview: true,
    query: true,
    download: true,
    worksheetRead: true,
    worksheetWrite: true,
    ...overrides
  };
}

async function withSqlStudioApi(
  run: (context: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  services: {
    sqlStudio: PlatformSqlStudioService;
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
  }
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleSqlStudioRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        services
      );
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run({
      request: async (path, options = {}) => {
        const hasBody = options.body !== undefined;
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: hasBody ? { "Content-Type": "application/json" } : undefined,
          body: hasBody ? JSON.stringify(options.body) : undefined
        });
        return {
          status: response.status,
          body: await response.json() as JsonObject
        };
      }
    });
  } finally {
    await close(server);
  }
}

function sqlStudioCaptures(): SqlStudioCaptures {
  return {
    workspace: [],
    execute: [],
    worksheets: [],
    drafts: [],
    functions: [],
    ai: []
  };
}

function sqlStudioService(captures: SqlStudioCaptures): PlatformSqlStudioService {
  return {
    workspace: async (filters = {}) => {
      captures.workspace.push(filters);
      return workspaceResponse(filters);
    },
    execute: async (request, filters = {}) => {
      captures.execute.push({ request, filters });
      return executeResponse(filters);
    },
    saveWorksheet: async (request, filters = {}) => {
      captures.worksheets.push({ request, filters });
      return worksheetSaveResponse(request, filters);
    },
    stageWorksheetDraft: async (request, filters = {}) => {
      captures.drafts.push({ request, filters });
      return worksheetDraftStageResponse(request, filters);
    },
    publishOntologyFunction: async (request, filters = {}): Promise<SqlStudioOntologyFunctionPublishResponse> => {
      captures.functions.push({ request, filters });
      return {
        ok: true,
        kind: "sql_studio_ontology_function_publish",
        generatedAt: "2026-06-05T00:00:00.000Z",
        projectId: filters.projectId ?? "project-one",
        worksheetId: typeof request.worksheetId === "string" ? request.worksheetId : "worksheet-route-test",
        functionId: "logic.published.sql-studio-route-test",
        resourceId: "resource-sql-studio-route-test",
        apiName: typeof request.apiName === "string" ? request.apiName : "routeFunction",
        version: "1.0.0"
      };
    },
    aiSuggestion: async (request, filters = {}) => {
      captures.ai.push({ request, filters });
      return aiSuggestionResponse();
    }
  };
}

function worksheetDraftStageResponse(
  request: SqlStudioWorksheetDraftStageRequest,
  filters: PlatformProjectContextFilters
): SqlStudioWorksheetDraftStageResponse {
  const sql = typeof request.sql === "string" ? request.sql : "";
  const worksheet = worksheetSaveResponse({
    name: "Route worksheet",
    sql: "select 1",
    scope: "private"
  }, filters).worksheet;
  return {
    ok: true,
    kind: "sql_studio_worksheet_draft_stage",
    generatedAt: "2026-06-05T00:00:00.000Z",
    worksheet: {
      ...worksheet,
      staged: {
        sql,
        stagedAt: "2026-06-05T00:00:01.000Z",
        baseVersion: 1
      }
    },
    workspace: workspaceResponse(filters)
  };
}

function workspaceResponse(filters: PlatformProjectContextFilters = {}): SqlStudioWorkspaceResponse {
  return {
    ok: true,
    kind: "sql_studio_workspace",
    generatedAt: "2026-06-05T00:00:00.000Z",
    project: {
      id: filters.projectId ?? "project-one",
      name: "Project One",
      path: "/Tests/Project One",
      owner: "owner_user"
    },
    folders: [{
      id: "raw_data",
      name: "raw_data",
      path: "/Tests/Project One/raw_data",
      tables: [sqlTable()]
    }],
    worksheets: [],
    history: [],
    builds: [],
    lineage: {
      nodes: [{ id: "service_visits", label: "service_visits", kind: "uploaded-dataset" }],
      edges: []
    }
  };
}

function executeResponse(filters: PlatformProjectContextFilters): SqlStudioExecuteResponse {
  return {
    ok: true,
    kind: "sql_studio_execute",
    generatedAt: "2026-06-05T00:00:00.000Z",
    execution: {
      id: "execution-route-test",
      status: "succeeded",
      durationMs: 10,
      startedAt: "2026-06-05T00:00:00.000Z",
      completedAt: "2026-06-05T00:00:00.010Z",
      result: sqlTable()
    },
    workspace: workspaceResponse(filters)
  };
}

function worksheetSaveResponse(
  request: SqlStudioWorksheetSaveRequest,
  filters: PlatformProjectContextFilters
): SqlStudioWorksheetSaveResponse {
  const name = typeof request.name === "string" ? request.name : "Route worksheet";
  const sql = typeof request.sql === "string" ? request.sql : "select 1";
  return {
    ok: true,
    kind: "sql_studio_worksheet_save",
    generatedAt: "2026-06-05T00:00:00.000Z",
    worksheet: {
      id: "worksheet-route-test",
      name,
      scope: request.scope === "project" ? "project" : "private",
      location: "analytics_tables",
      sql,
      version: 1,
      savedAt: "2026-06-05T00:00:00.000Z",
      versions: [{ version: 1, sql, savedAt: "2026-06-05T00:00:00.000Z" }]
    },
    workspace: workspaceResponse(filters)
  };
}

function aiSuggestionResponse(): SqlStudioAiSuggestionResponse {
  return {
    ok: true,
    kind: "sql_studio_ai_suggestion",
    generatedAt: "2026-06-05T00:00:00.000Z",
    model: {
      id: "deepseek-v4-pro",
      label: "DeepSeek V4 Pro",
      provider: "deepseek",
      model: "deepseek-chat",
      source: "aip-control",
      usedLlm: true
    },
    suggestion: {
      title: "Route suggestion",
      prompt: ["Summarize service visits."],
      summary: "Route test suggestion.",
      sql: "select * from service_visits"
    }
  };
}

function sqlTable(): SqlStudioTable {
  return {
    id: "service_visits",
    name: "service_visits",
    path: "/Tests/Project One/raw_data/service_visits",
    folder: "raw_data",
    rid: "ri.foundry.main.dataset.service_visits",
    columns: [{ id: "id", label: "id", type: "string" }],
    rows: [{ id: "visit-1" }],
    createdAt: "2026-06-04T00:00:00.000Z",
    updatedAt: "2026-06-05T00:00:00.000Z",
    rowCount: 1,
    sizeLabel: "1 KB"
  };
}

const SQL_STUDIO_TEST_PERMISSIONS = [
  PLATFORM_PERMISSION_SQL_PREVIEW,
  PLATFORM_PERMISSION_SQL_READ,
  PLATFORM_PERMISSION_SQL_DOWNLOAD,
  PLATFORM_PERMISSION_SQL_WORKSHEET_READ,
  PLATFORM_PERMISSION_SQL_WORKSHEET_WRITE
];

function authService(
  userId: string,
  permissions: string[] = SQL_STUDIO_TEST_PERMISSIONS
): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user: {
        userId,
        username: userId,
        displayName: userId,
        organizationId: "platform",
        defaultSpaceId: "platform-default",
        status: "active",
        roles: [],
        groups: [],
        permissions,
        createdAt: "2026-06-05T00:00:00.000Z",
        updatedAt: "2026-06-05T00:00:00.000Z"
      },
      principal: {
        id: userId,
        displayName: userId,
        roles: [],
        groups: [],
        permissions,
        source: "verified_session"
      },
      auth: {
        ok: true
      }
    })
  } as unknown as PlatformAuthService;
}

function projectService(role: PlatformProjectRole, memberUserId: string): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId, options = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-05T00:00:00.000Z",
      project: options.unrestricted || options.actor === memberUserId
        ? projectRecord(projectId, memberUserId, role)
        : null
    }),
    getResource: async (projectId, resourceId) => ({
      ok: true,
      kind: "platform_project_resource",
      generatedAt: "2026-06-05T00:00:00.000Z",
      resource: projectResource(projectId, resourceId)
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: async () => ({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "2026-06-05T00:00:00.000Z",
      total: 0,
      items: [],
      page: { limit: 100, nextCursor: null }}),
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  };
}

function projectResource(projectId: string, resourceId: string): PlatformProjectResourceRecord {
  return {
    resourceId,
    projectId,
    kind: "workspace",
    resourceType: "dataset",
    name: "Resource One",
    status: "active",
    icon: "database",
    tags: [],
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: "owner_user",
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: "owner_user",
    metadata: {}
  };
}

function projectRecord(projectId: string, memberUserId: string, role: PlatformProjectRole): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: "owner_user",
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: "owner_user",
    tags: [],
    members: [{
      principalId: memberUserId,
      role,
      addedAt: "2026-06-05T00:00:00.000Z",
      addedBy: "owner_user"
    }]
  };
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}
