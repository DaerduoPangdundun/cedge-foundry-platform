import assert from "node:assert/strict";
import test from "node:test";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const schema = readConsolidatedBaselineModule("86_pipeline_project_search_convergence.sql");

test("project resource branch pointers are constrained to durable transaction refs", () => {
  assert.match(schema, /create unique index if not exists platform_prf_tx_refs_pointer_integrity_idx/);
  assert.match(schema, /transaction_id, transaction_committed_at/);
  assert.match(schema, /foreign key \([\s\S]*transaction_id, transaction_committed_at[\s\S]*\)/);
  assert.match(schema, /references platform_project_resource_file_transaction_refs/);
  assert.match(schema, /on update restrict/);
  assert.match(schema, /on delete restrict/);
  assert.match(schema, /not valid/);
  assert.match(schema, /validate constraint platform_prf_branches_transaction_pointer_fk/);
});
