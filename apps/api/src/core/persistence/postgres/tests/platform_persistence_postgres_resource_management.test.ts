import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ResourceManagementSummaryResponse } from "#shared/resource-management";
import { createPostgresPlatformResourceManagementPersistence } from "../domains/platform_persistence_postgres_resource_management.js";
import type { ResourceManagementSummarySnapshot } from "../../../../platform/resource-management/platform_resource_management_persistence.js";

describe("PostgresPlatformResourceManagementPersistence", () => {
  it("stores latest resource summary snapshots and compacts stale snapshots through bounded deletes", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("select snapshot_id, generated_at, project_count")) {
          return {
            rows: [{
              snapshot_id: "summary-latest",
              generated_at: "2026-06-19T00:00:00.000Z",
              project_count: 2,
              resource_count: 5,
              payload: summaryPayload("summary-latest")
            }],
            rowCount: 1
          };
        }
        if (sql.includes("is_latest = true") && sql.includes("select snapshot_id")) {
          return { rows: [{ snapshot_id: "summary-latest" }], rowCount: 1 };
        }
        if (sql.includes("skip locked")) {
          return { rows: [{ snapshot_id: "summary-old-1" }, { snapshot_id: "summary-old-2" }], rowCount: 2 };
        }
        if (sql.includes("delete from platform_resource_management_summary_snapshots")) {
          return { rows: [], rowCount: 2 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = createPostgresPlatformResourceManagementPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const snapshot: ResourceManagementSummarySnapshot = {
      snapshotId: "summary-latest",
      generatedAt: "2026-06-19T00:00:00.000Z",
      projectCount: 2,
      resourceCount: 5,
      summary: summaryPayload("summary-latest")
    };
    await persistence.replaceSummarySnapshot?.("foundry-platform", snapshot, {
      actor: "worker-one",
      tenant: { organizationId: "platform", spaceId: "platform-default" }
    });
    const latest = await persistence.getLatestSummarySnapshot?.("foundry-platform", {
      organizationId: "platform",
      spaceId: "platform-default"
    });
    const compacted = await persistence.compactSummarySnapshots?.("foundry-platform", {
      organizationId: "platform",
      spaceId: "platform-default",
      retainSnapshots: 3,
      limit: 5
    });

    assert.equal(latest?.snapshotId, "summary-latest");
    assert.equal(latest?.projectCount, 2);
    const latestUpdate = queries.find((query) => query.sql.includes("set is_latest = false"));
    assert.ok(latestUpdate);
    assert.deepEqual(latestUpdate.params, ["platform", "platform-default", "foundry-platform"]);
    const insert = queries.find((query) => query.sql.includes("insert into platform_resource_management_summary_snapshots"));
    assert.ok(insert);
    assert.equal(insert.params?.[3], "summary-latest");
    assert.equal(insert.params?.[8], "worker-one");
    const staleSelect = queries.find((query) => query.sql.includes("skip locked"));
    assert.ok(staleSelect);
    assert.match(staleSelect.sql, /row_number\(\) over/);
    assert.match(staleSelect.sql, /snapshot_rank > \$5/);
    assert.match(staleSelect.sql, /limit \$6/);
    assert.deepEqual(staleSelect.params, [
      "platform",
      "platform-default",
      "foundry-platform",
      "summary-latest",
      3,
      5
    ]);
    const deletion = queries.find((query) => query.sql.includes("delete from platform_resource_management_summary_snapshots"));
    assert.ok(deletion);
    assert.match(deletion.sql, /snapshot_id = any\(\$4::text\[\]\)/);
    assert.deepEqual(deletion.params?.[3], ["summary-old-1", "summary-old-2"]);
    assert.deepEqual(compacted, {
      latestSnapshotId: "summary-latest",
      retainedSnapshots: 3,
      staleSnapshotIds: ["summary-old-1", "summary-old-2"],
      snapshotRowsDeleted: 2
    });
  });

  it("reads and writes Resource Management records through dedicated tables instead of generic records", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_resource_management_aip_usage")) {
          return { rows: [{ payload: aipUsageRecord() }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = createPostgresPlatformResourceManagementPersistence({
      connect: async () => client
    } as never, async () => undefined);

    await persistence.upsertAipUsage("foundry-platform", aipUsageRecord(), {
      actor: "resource-admin",
      tenant: { organizationId: "org-one", spaceId: "space-one" }
    });
    const listed = await persistence.listAipUsage("foundry-platform", {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-a",
      modelId: "gpt-a",
      limit: 25
    });

    assert.equal(listed[0]?.usageId, "aip-usage-one");
    const allSql = queries.map((query) => query.sql).join("\n");
    assert.match(allSql, /insert into platform_resource_management_aip_usage/);
    assert.match(allSql, /from platform_resource_management_aip_usage/);
    assert.match(allSql, /insert into platform_events/);
    assert.doesNotMatch(allSql, /platform_records/);
    const listQuery = queries.find((query) => query.sql.includes("from platform_resource_management_aip_usage"));
    assert.ok(listQuery);
    assert.match(listQuery.sql, /project_id = \$4/);
    assert.match(listQuery.sql, /model_id = \$5/);
    assert.match(listQuery.sql, /limit \$6/);
    assert.deepEqual(listQuery.params, [
      "org-one",
      "space-one",
      "foundry-platform",
      "project-a",
      "gpt-a",
      25
    ]);
  });
});

function aipUsageRecord() {
  return {
    usageId: "aip-usage-one",
    recordedAt: "2026-06-19T00:00:00.000Z",
    projectId: "project-a",
    modelId: "gpt-a",
    requestCount: 2,
    promptTokens: 100,
    completionTokens: 50,
    totalTokens: 150,
    rateLimitHits: 0
  };
}

function summaryPayload(_snapshotId: string): ResourceManagementSummaryResponse {
  return {
    ok: true,
    kind: "resource_management_summary",
    generatedAt: "2026-06-19T00:00:00.000Z",
    inventory: {
      projects: 2,
      resources: 5,
      activeResources: 4,
      draftResources: 1,
      archivedResources: 0,
      files: 0
    },
    projectRecords: [],
    projects: [],
    resourceRows: [],
    usageAccounts: [],
    projectLabels: [],
    resourceTypes: [],
    aip: null,
    aipUsage: { status: "missing", records: [], totals: { requests: 0, totalTokens: 0, rateLimitHits: 0 } },
    usageCost: { status: "missing", records: [], totalCostUsd: 0, byMetric: [] },
    budgets: { status: "missing", budgets: [] },
    anomalyDetection: { status: "missing", detectors: [] },
    resourceQueues: { status: "missing", queues: [] },
    signals: []
  } as unknown as ResourceManagementSummaryResponse;
}
