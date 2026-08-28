import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const schema = readConsolidatedBaselineModule("zz_generated_join_edge_store.sql").toLowerCase();

describe("generated join edge store schema", () => {
  it("uses paged active edges and mutation-only candidates", () => {
    assert.match(schema, /primary key \(\s*organization_id, space_id, namespace, project_id, resource_id,\s*from_value, to_value\s*\)/u);
    assert.match(schema, /operation text not null check \(operation in \('upsert', 'delete'\)\)/u);
    assert.match(schema, /content_digest text not null/u);
    assert.doesNotMatch(schema, /content_base64|candidate_file|csv_snapshot/u);
  });

  it("seals candidate mutations and forces tenant isolation on every table", () => {
    assert.match(schema, /platform_guard_generated_join_candidate_mutation/u);
    for (const table of [
      "platform_ontology_generated_join_edge_heads",
      "platform_ontology_generated_join_edges",
      "platform_ontology_generated_join_edge_candidates",
      "platform_ontology_generated_join_edge_candidate_mutations"
    ]) {
      assert.match(schema, new RegExp(`alter table ${table} force row level security;`, "u"));
      assert.match(schema, new RegExp(`create policy ${table}_tenant`, "u"));
    }
  });

  it("keeps a bounded retirement access path for terminal candidate history", () => {
    assert.match(schema, /platform_ontology_generated_join_edge_candidates_retention_idx/u);
    assert.match(schema, /where status in \('activated', 'discarded'\)/u);
  });
});
