import assert from "node:assert/strict";
import test from "node:test";
import type { PlatformApplicationWorkbenchRecord } from "#shared/applications";
import {
  APPLICATION_WORKBENCH_RESOURCE_KIND,
  applicationWorkbenchResourceId,
  upsertPostgresApplicationWorkbench,
  upsertPostgresApplicationWorkbenches
} from "../domains/platform_persistence_postgres_application_workbench.js";

const updatedAt = "2026-07-17T03:00:00.000Z";

test("Application Workbench writes one project-scoped resource and immutable version", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const record = workbenchRecord("app-a");
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (!sql.includes("with saved as")) return { rows: [], rowCount: 0 };
      return {
        rows: [{
          organization_id: "org-a",
          space_id: "space-a",
          namespace: "foundry-platform",
          resource_id: applicationWorkbenchResourceId(record.applicationId),
          kind_id: APPLICATION_WORKBENCH_RESOURCE_KIND,
          project_id: record.projectId,
          name: record.title,
          status: "draft",
          schema_version: 1,
          revision: 1,
          body: record,
          metadata: {},
          created_at: record.updatedAt,
          created_by: record.updatedBy,
          updated_at: record.updatedAt,
          updated_by: record.updatedBy,
          archived_at: null
        }],
        rowCount: 1
      };
    }
  };

  await upsertPostgresApplicationWorkbench(client as never, {
    kind: "application-workbench.upsert",
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-platform",
    record
  });

  const sql = queries.map((query) => query.sql).join("\n");
  assert.match(sql, /insert into platform_resource_kinds/);
  assert.match(sql, /insert into platform_resources/);
  assert.match(sql, /insert into platform_resource_versions/);
  assert.doesNotMatch(sql, /platform_application_workbench_apps/);
});

test("Application Workbench bulk writes use the shared resource-kernel batch", async () => {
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
  await upsertPostgresApplicationWorkbenches(client as never, ["app-a", "app-b"].map((applicationId) => ({
    kind: "application-workbench.upsert" as const,
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-platform",
    record: workbenchRecord(applicationId)
  })));

  const writes = queries.filter((query) => query.sql.includes("with input_rows as"));
  assert.equal(writes.length, 1);
  assert.match(writes[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
  const rows = JSON.parse(String(writes[0]?.params?.[0])) as Array<{ kind_id: string; resource_id: string }>;
  assert.deepEqual(rows.map((row) => row.kind_id), [
    APPLICATION_WORKBENCH_RESOURCE_KIND,
    APPLICATION_WORKBENCH_RESOURCE_KIND
  ]);
  assert.deepEqual(rows.map((row) => row.resource_id), [
    "application-workbench/app-a",
    "application-workbench/app-b"
  ]);
});

function workbenchRecord(applicationId: string): PlatformApplicationWorkbenchRecord {
  return {
    applicationId,
    title: `Workbench ${applicationId}`,
    description: "Resource-kernel test",
    projectId: "project-a",
    status: "draft",
    icon: "applications",
    template: "custom",
    routePath: `/applications/${applicationId}`,
    previewUrl: `/applications/${applicationId}/preview`,
    createdAt: updatedAt,
    createdBy: "admin",
    updatedAt,
    updatedBy: "admin",
    draftVersion: 1,
    version: 0,
    references: {
      ontologyObjectTypes: [],
      savedObjectSets: [],
      actionTypes: [],
      tools: []
    },
    bindings: []
  };
}
