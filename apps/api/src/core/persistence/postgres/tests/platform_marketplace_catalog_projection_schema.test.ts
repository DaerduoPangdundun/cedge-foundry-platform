import { test } from "node:test";
import assert from "node:assert/strict";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const schema = readConsolidatedBaselineModule("83_marketplace_storage_convergence.sql");
const rls = schema;

test("Marketplace catalog projection has one current row per logical key and a source replacement index", () => {
  assert.match(schema, /create table platform_marketplace_catalog_projection[\s\S]*?primary key \(organization_id, space_id, namespace, entry_kind, entry_id\)/u);
  assert.match(schema, /create index platform_marketplace_catalog_projection_source_idx[\s\S]*?source_record_id\)/u);
  assert.match(schema, /create table platform_marketplace_catalog_projection_state[\s\S]*?ready boolean not null default false/u);
  assert.match(schema, /platform_marketplace_catalog_projection_payload_size_chk[\s\S]*?octet_length\(payload::text\) <= 262144/u);
});

test("Marketplace catalog projection tables are tenant-isolated", () => {
  assert.match(rls, /create policy platform_marketplace_catalog_projection_tenant_isolation on platform_marketplace_catalog_projection/u);
  assert.match(rls, /create policy platform_marketplace_catalog_projection_state_tenant_isolation on platform_marketplace_catalog_projection_state/u);
  assert.match(rls, /alter table platform_marketplace_catalog_projection force row level security/u);
  assert.match(rls, /alter table platform_marketplace_catalog_projection_state force row level security/u);
});
