import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const schema = readConsolidatedBaselineModule("91_ontology_resource_access_policies.sql");
const schemaApply = readFileSync(
  new URL("../../../../../../../tools/database/apply_foundry_platform_db_schema.mjs", import.meta.url),
  "utf8"
);
const manifest = JSON.parse(readFileSync(
  new URL("../../../../../schema/baseline/manifest.json", import.meta.url),
  "utf8"
)) as { modules: string[]; retiredModules: Array<{ filename: string }> };

test("Ontology resource ACL schema is capability-based, tenant-isolated, and online-migratable", () => {
  for (const table of [
    "platform_project_ontology_resource_access_policies",
    "platform_project_ontology_resource_access_grants"
  ]) {
    assert.match(schema, new RegExp(`create table ${table}\\b`));
    assert.match(schemaApply, new RegExp(`"${table}"`));
    assert.match(schema, new RegExp(`create policy ${table}_tenant_isolation[\\s\\S]+on ${table}`));
    assert.match(schema, new RegExp(`alter table ${table} force row level security`));
  }
  assert.match(schema, /revision bigint not null default 1/);
  assert.match(schema, /resource_id_key text generated always as \(lower\(resource_id\)\) stored/);
  assert.match(schema, /principal_id_key text generated always as \(lower\(principal_id\)\) stored/);
  assert.match(schema, /primary key \(organization_id, space_id, namespace, project_id, resource_kind, resource_id_key\)/);
  assert.match(schema, /principal_id text not null/);
  assert.match(schema, /capability text not null/);
  assert.match(schema, /ontology\.object-security\.manage/);
  assert.match(schema, /on update cascade on delete cascade/);
  assert.doesNotMatch(schema, /jsonb_array_elements|ontologyResourceAccess/);
  assert.doesNotMatch(schema, /role_id|group_id/);
  assert.doesNotMatch(schema, /update\s+platform_projects|delete\s+from\s+platform_projects/i);
  assert.ok(manifest.modules.includes("50_base_database_governance.sql"));
  assert.ok(manifest.retiredModules.some((entry) => entry.filename === "91_ontology_resource_access_policies.sql"));
});
