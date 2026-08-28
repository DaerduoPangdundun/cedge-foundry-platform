import assert from "node:assert/strict";
import test from "node:test";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

test("Object Security RLS is fail-closed across objects, links, locators, and spatial projections", async () => {
  const schema = readConsolidatedBaselineModule("zz_object_security_rls.sql");
  assert.match(schema, /current_setting\('foundry\.object_security_plan', true\)/);
  assert.match(schema, /platform_object_security_allows\(object_type_id, payload, data_source_id\)/);
  assert.match(schema, /platform_object_link_row_allows/);
  for (const table of [
    "platform_indexed_objects",
    "platform_active_indexed_objects",
    "platform_object_links",
    "platform_active_object_links",
    "platform_indexed_object_spatial_points",
    "platform_indexed_object_spatial_shapes",
    "platform_indexed_object_spatial_tracks"
  ]) {
    assert.match(schema, new RegExp(`create policy ${table}_object_select`));
  }
  assert.match(schema, /alter view platform_active_indexed_objects_view set \(security_invoker = true\)/);
  assert.match(schema, /alter function platform_effective_indexed_objects_by_keys[\s\S]*set row_security = on/);
  assert.match(schema, /reason":"trusted_maintenance/);
});
