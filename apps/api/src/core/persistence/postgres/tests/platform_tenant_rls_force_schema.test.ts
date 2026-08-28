import assert from "node:assert/strict";
import test from "node:test";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const tenantPolicies = readConsolidatedBaselineModule("99_row_level_security.sql");
const schema = [
  tenantPolicies,
  readConsolidatedBaselineModule("zz_tenant_rls_force_convergence.sql"),
  readConsolidatedBaselineModule("zz_object_security_rls.sql")
].join("\n");

test("every table with a tenant RLS policy enables and forces row-level security", () => {
  const policyTables = new Set(Array.from(
    tenantPolicies.matchAll(/create policy\s+\S+\s+on\s+(\S+)/gi),
    (match) => match[1]!.replace(/;$/, "")
  ));
  assert.ok(policyTables.size > 100, "expected the complete tenant RLS policy set");

  for (const table of policyTables) {
    assert.match(schema, new RegExp(`alter table ${table} enable row level security;`, "i"));
    assert.match(schema, new RegExp(`alter table ${table} force row level security;`, "i"));
  }
});

test("Object Index rows retain tenant policy, ENABLE RLS, and FORCE RLS", () => {
  assert.match(schema, /create policy platform_indexed_objects_tenant_isolation on platform_indexed_objects/i);
  assert.match(schema, /alter table platform_indexed_objects enable row level security;/i);
  assert.match(schema, /alter table platform_indexed_objects force row level security;/i);
});
