import assert from "node:assert/strict";
import test from "node:test";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

test("Marketplace installation storage owns compact digest metadata", () => {
  const schema = readConsolidatedBaselineModule("83_marketplace_storage_convergence.sql");
  assert.match(schema, /add column if not exists content_digest_entry text/u);
  assert.match(schema, /marketplace-installation:fnv1a128/u);
  assert.match(schema, /validate constraint platform_marketplace_installations_digest_entry_chk/u);
  assert.doesNotMatch(schema, /update platform_marketplace_installations/u);
});
