import assert from "node:assert/strict";
import test from "node:test";
import {
  postgresObjectSearchCandidateSet,
  postgresObjectSearchPredicate
} from "./platform_object_search_sql.js";

test("compiles boolean object search expressions with stable parameters", () => {
  const params: unknown[] = ["platform", "platform-default"];
  const sql = postgresObjectSearchPredicate("\"yellow cab\" AND (Manhattan OR NOT Brooklyn)", params);

  assert.match(sql, /search_text like \$3 escape/);
  assert.match(sql, /search_text ~ \$4/);
  assert.match(sql, /not \(search_text ~ \$5\)/);
  assert.deepEqual(params, [
    "platform",
    "platform-default",
    "%yellow cab%",
    "(^|[^[:alnum:]_.])manhattan($|[^[:alnum:]_.])",
    "(^|[^[:alnum:]_.])brooklyn($|[^[:alnum:]_.])"
  ]);
});

test("compiles wildcard and fuzzy terms without interpolating query text", () => {
  const params: unknown[] = [];
  const sql = postgresObjectSearchPredicate("bro* OR quikc~", params);

  assert.match(sql, /search_text ~ \$1/);
  assert.match(sql, /word_similarity\(\$2, search_text\)/);
  assert.deepEqual(params, [
    "(^|[^[:alnum:]_.])bro[[:alnum:]_.]*($|[^[:alnum:]_.])",
    "quikc"
  ]);
});

test("compiles boolean search expressions into fixed tenant-search set functions", () => {
  const params: unknown[] = ["platform", "platform-default", "foundry-platform", "snapshot-1"];
  const sql = postgresObjectSearchCandidateSet(
    '"yellow cab" AND (Manhattan OR NOT bro*)',
    params,
    { namespaceParam: 3, snapshotParam: 4 }
  );

  assert.match(sql, /platform_search_indexed_object_keys_like\(\$3, \$4, \$5\)/);
  assert.match(sql, /intersect/);
  assert.match(sql, /platform_search_indexed_object_keys_regex\(\$3, \$4, \$6\)/);
  assert.match(sql, /union/);
  assert.match(sql, /platform_search_indexed_object_keys_all\(\$3, \$4\)/);
  assert.match(sql, /except/);
  assert.match(sql, /platform_search_indexed_object_keys_regex\(\$3, \$4, \$7\)/);
  assert.deepEqual(params, [
    "platform",
    "platform-default",
    "foundry-platform",
    "snapshot-1",
    "%yellow cab%",
    "(^|[^[:alnum:]_.])manhattan($|[^[:alnum:]_.])",
    "(^|[^[:alnum:]_.])bro[[:alnum:]_.]*($|[^[:alnum:]_.])"
  ]);
});

test("compiles fuzzy search through the fixed fuzzy candidate function", () => {
  const params: unknown[] = ["platform", "platform-default", "foundry-platform", "snapshot-1"];
  const sql = postgresObjectSearchCandidateSet("quikc~", params, {
    namespaceParam: 3,
    snapshotParam: 4
  });

  assert.equal(
    sql,
    "select object_key from platform_search_indexed_object_keys_fuzzy($3, $4, $5)"
  );
  assert.equal(params[4], "quikc");
});
