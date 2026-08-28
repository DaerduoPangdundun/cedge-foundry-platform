import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformPersistenceSchemaBaselineLifecycle,
  readPostgresPlatformPersistenceSummary
} from "../platform_persistence_postgres_summary.js";

describe("readPostgresPlatformPersistenceSummary", () => {
  it("scopes tenant-aware summary queries to the default platform tenant", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [] };
      },
      release: () => undefined
    };
    const pool = {
      connect: async () => client
    };

    await readPostgresPlatformPersistenceSummary(
      pool as never,
      { enabled: true, backend: "postgres", state: "ready" },
      "2026-06-06T00:00:00.000Z"
    );

    const tenantScopedTables = [
      "platform_record_summary",
      "platform_event_summary",
      "platform_asset_graph_summary",
      "platform_workflow_lineage_runtime_summary",
      "platform_ontology_definition_summary",
      "platform_project_resource_summary",
      "platform_logic_draft_summary",
      "platform_project_resource_file_summary"
    ];

    for (const table of tenantScopedTables) {
      const query = queries.find((item) => item.sql.includes(`from ${table}`));
      assert.ok(query, `missing summary query for ${table}`);
      assert.match(query.sql, /organization_id = \$1/);
      assert.match(query.sql, /space_id = \$2/);
      assert.deepEqual(query.params, ["platform", "platform-default"]);
    }
  });

  it("classifies active, retired, absent, and unregistered schema modules", () => {
    const lifecycle = platformPersistenceSchemaBaselineLifecycle({
      schemas: [{
        version: "10_active",
        filename: "10_active.sql",
        checksum: "active-checksum",
        sql: "select 1;"
      }],
      retiredModules: [{
        version: "20_retired",
        filename: "20_retired.sql",
        checksum: "retired-checksum",
        retiredAt: "2026-07-15",
        reason: "Historical module."
      }, {
        version: "21_retired_absent",
        filename: "21_retired_absent.sql",
        checksum: "absent-checksum",
        retiredAt: "2026-07-15",
        reason: "Not replayed on clean databases."
      }]
    }, [{
      version: "10_active",
      filename: "10_active.sql",
      checksum: "active-checksum",
      status: "applied"
    }, {
      version: "20_retired",
      filename: "20_retired.sql",
      checksum: "retired-checksum",
      status: "applied"
    }, {
      version: "99_unknown",
      filename: "99_unknown.sql",
      checksum: "unknown-checksum",
      status: "applied"
    }]);

    assert.equal(lifecycle.status, "drift");
    assert.equal(lifecycle.activeModules, 1);
    assert.equal(lifecycle.retiredModules, 2);
    assert.equal(lifecycle.retiredInDatabase, 1);
    assert.equal(lifecycle.unregisteredModules, 1);
    assert.equal(lifecycle.driftedModules, 1);
    assert.equal(lifecycle.modules.find((module) => module.version === "20_retired")?.lifecycle, "retired");
    assert.equal(lifecycle.modules.find((module) => module.version === "21_retired_absent")?.health, "ready");
    assert.equal(lifecycle.modules.find((module) => module.version === "99_unknown")?.health, "drift");
  });
});
