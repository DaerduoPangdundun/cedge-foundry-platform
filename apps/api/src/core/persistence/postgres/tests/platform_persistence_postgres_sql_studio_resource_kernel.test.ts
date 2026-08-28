import assert from "node:assert/strict";
import test from "node:test";
import {
  SQL_STUDIO_WORKSPACE_RESOURCE_KIND,
  sqlStudioWorkspaceResourceId,
  upsertPostgresSqlStudioWorkspaceState,
  upsertPostgresSqlStudioWorkspaceStates
} from "../domains/platform_persistence_postgres_sql_studio.js";

const updatedAt = "2026-07-17T00:00:00.000Z";

test("SQL Studio workspace writes one project-scoped resource and immutable version", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const state = workspaceState("project-a");
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (!sql.includes("with saved as")) return { rows: [], rowCount: 0 };
      return {
        rows: [{
          organization_id: "org-a",
          space_id: "space-a",
          namespace: "foundry-platform",
          resource_id: sqlStudioWorkspaceResourceId(state.projectId),
          kind_id: SQL_STUDIO_WORKSPACE_RESOURCE_KIND,
          project_id: state.projectId,
          name: `SQL Studio workspace ${state.projectId}`,
          status: "active",
          schema_version: 3,
          revision: 1,
          body: state,
          metadata: {},
          created_at: updatedAt,
          created_by: null,
          updated_at: updatedAt,
          updated_by: null,
          archived_at: null
        }],
        rowCount: 1
      };
    }
  };

  await upsertPostgresSqlStudioWorkspaceState(client as never, {
    kind: "sql-studio.workspace-state.upsert",
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-platform",
    state
  });

  const sql = queries.map((query) => query.sql).join("\n");
  assert.match(sql, /insert into platform_resource_kinds/);
  assert.match(sql, /insert into platform_resources/);
  assert.match(sql, /insert into platform_resource_versions/);
  assert.doesNotMatch(sql, /platform_sql_studio_workspace_state/);
});

test("SQL Studio workspace bulk writes preserve one recordset statement per tenant namespace", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("insert into platform_resource_versions") && params?.[0]) {
        return { rows: [], rowCount: JSON.parse(String(params[0])).length };
      }
      return { rows: [], rowCount: 0 };
    }
  };
  await upsertPostgresSqlStudioWorkspaceStates(client as never, ["project-a", "project-b"].map((projectId) => ({
    kind: "sql-studio.workspace-state.upsert" as const,
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-platform",
    state: workspaceState(projectId)
  })));

  const writes = queries.filter((query) => query.sql.includes("with input_rows as"));
  assert.equal(writes.length, 1);
  assert.match(writes[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
  assert.match(writes[0]?.sql ?? "", /insert into platform_resources/);
  assert.match(writes[0]?.sql ?? "", /insert into platform_resource_versions/);
  const rows = JSON.parse(String(writes[0]?.params?.[0])) as Array<{ resource_id: string; project_id: string }>;
  assert.deepEqual(rows.map((row) => row.resource_id), [
    "sql-studio/workspace/project-a",
    "sql-studio/workspace/project-b"
  ]);
  assert.doesNotMatch(writes[0]?.sql ?? "", /platform_sql_studio_workspace_state/);
});

function workspaceState(projectId: string) {
  return {
    projectId,
    updatedAt,
    savedWorksheets: [],
    savedResultTable: null,
    savedBuild: null
  };
}
