import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const schema = readConsolidatedBaselineModule("71_ontology_control_plane.sql");
const reset = readConsolidatedBaselineModule("00_reset_and_schema_status.sql");
const manifest = JSON.parse(readFileSync(new URL("../../../../../schema/baseline/manifest.json", import.meta.url), "utf8")) as {
  modules: string[];
  retiredModules: Array<{ filename: string }>;
};

test("ontology control plane owns immutable versions, an active pointer, and durable health observations", () => {
  for (const table of [
    "platform_ontology_versions",
    "platform_ontology_active_versions",
    "platform_ontology_health_observations"
  ]) {
    assert.match(schema, new RegExp(`create table ${table}\\b`));
    assert.match(schema, new RegExp(`create policy ${table}_tenant_isolation on ${table}`));
    assert.match(schema, new RegExp(`alter table ${table} force row level security`));
    assert.match(reset, new RegExp(`\\b${table}\\b`));
  }
  assert.match(schema, /content_hash text not null/);
  assert.match(schema, /foreign key \(organization_id, space_id, namespace, parent_version_id\)/);
  assert.match(schema, /primary key \(organization_id, space_id, namespace\)/);
  assert.match(schema, /status in \('open', 'acknowledged', 'resolved', 'waived'\)/);
  assert.ok(manifest.modules.includes("30_base_database_control_planes.sql"));
  assert.ok(manifest.retiredModules.some((entry) => entry.filename === "71_ontology_control_plane.sql"));
});
