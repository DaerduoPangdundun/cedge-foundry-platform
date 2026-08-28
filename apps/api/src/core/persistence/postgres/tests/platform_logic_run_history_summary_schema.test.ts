import assert from "node:assert/strict";
import test from "node:test";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const schema = readConsolidatedBaselineModule("82_data_execution_storage_convergence.sql");

test("Logic run history summary owns a narrow keyset index", () => {
  assert.match(schema, /platform_executions_logic_history_summary_keyset_idx/);
  assert.match(schema, /organization_id[\s\S]*space_id[\s\S]*namespace[\s\S]*kind_id[\s\S]*execution_id/);
  assert.match(schema, /include \(project_id, resource_id, metadata\)/);
  assert.match(schema, /where kind_id in \('platform\.logic\.run', 'platform\.logic\.eval-run'\)/);
  assert.doesNotMatch(schema, /include \([^)]*body/);
});
