import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { summarizeDatabaseSecurity } from "./check_foundry_platform_db_security.mjs";

const safeRole = {
  rolname: "foundry_platform_app",
  rolsuper: false,
  rolcreatedb: false,
  rolcreaterole: false,
  rolreplication: false,
  rolbypassrls: false,
  owned_platform_relations: 0
};

const safeTenantSearchFunctions = [
  "platform_count_indexed_object_types_by_source_prefix",
  "platform_search_global_document_candidates_like",
  "platform_search_indexed_object_keys_all",
  "platform_search_indexed_object_keys_fuzzy",
  "platform_search_indexed_object_keys_like",
  "platform_search_indexed_object_keys_regex",
  "platform_search_project_resource_candidates_like"
].map((proname) => ({
  proname,
  prosecdef: true,
  proconfig: ["search_path=pg_catalog, public", "row_security=off"],
  owner_matches_object_table: true,
  runtime_execute: true,
  public_execute: false
}));

test("database security summary accepts a least-privilege runtime with complete RLS", () => {
  const summary = summarizeDatabaseSecurity({
    role: safeRole,
    expectedRuntimeRole: "foundry_platform_app",
    tenantTables: [{ relname: "platform_resources", relrowsecurity: true, relforcerowsecurity: true, policy_count: 1 }],
    tenantSearchFunctions: safeTenantSearchFunctions,
    observability: {
      extension_installed: true,
      shared_preload_libraries: "pg_stat_statements",
      track_io_timing: true,
      track_wal_io_timing: true
    },
    requireObservability: true
  });
  assert.equal(summary.ok, true);
  assert.deepEqual(summary.issues, []);
});

test("database security summary permits ENABLE-only RLS on measured search projections", () => {
  const summary = summarizeDatabaseSecurity({
    role: safeRole,
    expectedRuntimeRole: "foundry_platform_app",
    tenantTables: [{
      relname: "platform_global_search_documents",
      relrowsecurity: true,
      relforcerowsecurity: false,
      policy_count: 1
    }],
    tenantSearchFunctions: safeTenantSearchFunctions,
    observability: {
      extension_installed: true,
      shared_preload_libraries: "pg_stat_statements",
      track_io_timing: true,
      track_wal_io_timing: true
    },
    requireObservability: true
  });
  assert.equal(summary.ok, true);
  assert.deepEqual(summary.tenantRls.gaps, []);
});

test("database security summary recognizes PostgreSQL on/off settings", () => {
  const summary = summarizeDatabaseSecurity({
    role: safeRole,
    expectedRuntimeRole: "foundry_platform_app",
    tenantTables: [],
    tenantSearchFunctions: safeTenantSearchFunctions,
    observability: {
      extension_installed: true,
      shared_preload_libraries: "auto_explain, pg_stat_statements",
      track_io_timing: "on",
      track_wal_io_timing: "on"
    },
    requireObservability: true
  });
  assert.equal(summary.observability.ready, true);
});

test("database security summary reports superuser, FORCE RLS, and observability gaps", () => {
  const summary = summarizeDatabaseSecurity({
    role: { ...safeRole, rolsuper: true, owned_platform_relations: 4 },
    expectedRuntimeRole: "foundry_platform_app",
    tenantTables: [{ relname: "platform_resources", relrowsecurity: true, relforcerowsecurity: false, policy_count: 1 }],
    tenantSearchFunctions: safeTenantSearchFunctions,
    observability: { extension_installed: false, shared_preload_libraries: "", track_io_timing: false },
    requireObservability: true
  });
  assert.equal(summary.ok, false);
  assert.deepEqual(summary.issues, [
    "runtime-role-not-least-privilege",
    "tenant-rls-gap",
    "database-observability-unavailable"
  ]);
});

test("database security summary rejects unsafe tenant search function posture", () => {
  const summary = summarizeDatabaseSecurity({
    role: safeRole,
    expectedRuntimeRole: "foundry_platform_app",
    tenantTables: [],
    tenantSearchFunctions: safeTenantSearchFunctions.map((entry) => entry.proname === "platform_search_indexed_object_keys_like"
      ? { ...entry, public_execute: true }
      : entry),
    observability: {},
    requireObservability: false
  });

  assert.equal(summary.ok, false);
  assert.deepEqual(summary.issues, ["tenant-search-function-gap"]);
  assert.deepEqual(summary.tenantSearchFunctions.gaps, ["platform_search_indexed_object_keys_like"]);
});

test("spatial and retained replay governance tables converge to FORCE tenant RLS", () => {
  const modulePath = fileURLToPath(new URL(
    "../../apps/api/schema/baseline/81_database_hardening.sql",
    import.meta.url
  ));
  const sql = readFileSync(modulePath, "utf8");
  for (const table of [
    "platform_indexed_object_spatial_points",
    "platform_pipeline_event_replay_governance_alerts",
    "platform_pipeline_event_replay_governance_runs",
    "platform_pipeline_event_replay_governance_statuses"
  ]) {
    assert.match(sql, new RegExp(table));
  }
  assert.match(sql, /alter table %I force row level security/);
  assert.match(sql, /organization_id = platform_current_organization_id\(\)/);
  assert.match(sql, /space_id = platform_current_space_id\(\)/);
  assert.match(sql, /to_regclass\(format\('public\.%I'/);
});

test("spatial shape projection keeps the force-RLS hardening additive", () => {
  const modulePath = fileURLToPath(new URL(
    "../../apps/api/schema/baseline/86_pipeline_project_search_convergence.sql",
    import.meta.url
  ));
  const sql = readFileSync(modulePath, "utf8");
  assert.match(sql, /alter table platform_indexed_object_spatial_shapes force row level security/);
});

test("Object Index tenant search functions keep fixed owner SQL and fail-closed grants", () => {
  const modulePath = fileURLToPath(new URL(
    "../../apps/api/schema/baseline/84_object_index_query_convergence.sql",
    import.meta.url
  ));
  const anchor = readFileSync(modulePath, "utf8").toLowerCase();
  const sql = anchor.match(
    /-- begin absorbed module: 89_object_index_tenant_search_functions\.sql\n([\s\S]*?)-- end absorbed module: 89_object_index_tenant_search_functions\.sql/u
  )?.[1] ?? "";
  assert.ok(sql);

  assert.equal((sql.match(/security definer/g) ?? []).length, 4);
  assert.equal((sql.match(/set row_security = off/g) ?? []).length, 4);
  assert.equal((sql.match(/set search_path = pg_catalog, public/g) ?? []).length, 4);
  assert.equal((sql.match(/revoke all on function platform_search_indexed_object_keys_/g) ?? []).length, 4);
  assert.match(sql, /organization_id = public\.platform_current_organization_id\(\)/);
  assert.match(sql, /space_id = public\.platform_current_space_id\(\)/);
  assert.doesNotMatch(sql, /\bexecute\s+format\s*\(|\bformat\s*\(/);
  assert.doesNotMatch(sql, /target_organization_id|target_space_id/);
});
