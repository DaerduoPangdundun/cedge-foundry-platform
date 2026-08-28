import assert from "node:assert/strict";
import test from "node:test";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const schema = readConsolidatedBaselineModule("83_marketplace_storage_convergence.sql");

test("Marketplace installation payload schema bounds current-state rows", () => {
  assert.match(schema, /platform_marketplace_installations_payload_size_chk[\s\S]*octet_length\(payload::text\) <= 1048576/u);
  assert.match(schema, /platform_marketplace_installations_payload_identity_chk[\s\S]*payload ->> 'installationId' = installation_id/u);
  assert.match(schema, /payload ->> 'productId' = product_id/u);
  assert.match(schema, /payload ->> 'status' = status/u);
});
