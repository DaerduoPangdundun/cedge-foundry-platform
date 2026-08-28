import assert from "node:assert/strict";
import test from "node:test";
import { postgresObjectPropertyFilterPredicates } from "./platform_object_property_filter_sql.js";

test("compiles structured object property filters with parameterized property ids", () => {
  const params: unknown[] = ["tenant"];
  const predicates = postgresObjectPropertyFilterPredicates({
    state: "Released",
    name: { operator: "starts_with", value: "Jolly_" },
    active: { operator: "not_equals", value: false },
    port: ["SGSIN", "MYTPP"]
  }, params);
  assert.deepEqual(predicates, [
    "property_text ->> $2 = $3",
    "property_text ->> $4 like $5 escape '\\'",
    "(property_text ? $6 and property_text ->> $6 <> $7)",
    "property_text ->> $8 = any($9::text[])"
  ]);
  assert.deepEqual(params, [
    "tenant",
    "state",
    "released",
    "name",
    "jolly\\_%",
    "active",
    "false",
    "port",
    ["sgsin", "mytpp"]
  ]);
});

test("compiles numeric ranges, ordered strings, and property presence without unsafe casts", () => {
  const params: unknown[] = [];
  const predicates = postgresObjectPropertyFilterPredicates({
    count: { operator: "gte", value: 10 },
    observedAt: { operator: "lt", value: "2026-07-28T00:00:00.000Z" },
    course: { operator: "has_property" },
    nullable: { operator: "not_has_property" }
  }, params);

  assert.match(predicates[0]!, /case when .*::numeric end\) >= \$2::numeric/);
  assert.equal(predicates[1], "property_text ->> $3 < $4");
  assert.equal(
    predicates[2],
    "(property_text ? $5 and property_text -> $5 <> 'null'::jsonb)"
  );
  assert.equal(
    predicates[3],
    "(not (property_text ? $6) or property_text -> $6 = 'null'::jsonb)"
  );
  assert.deepEqual(params, [
    "count",
    10,
    "observedAt",
    "2026-07-28T00:00:00.000Z",
    "course",
    "nullable"
  ]);
});

test("compiles token filters against raw scalar and array property values", () => {
  const params: unknown[] = [];
  const predicates = postgresObjectPropertyFilterPredicates({
    description: { operator: "phrase_prefix", value: "Fresh ban" },
    aliases: {
      operator: "fuzzy_match_all_tokens",
      value: "Mikhael Smitt",
      fuzziness: 2
    }
  }, params, "objects.property_text", "objects.payload -> 'properties'");

  assert.equal(predicates.length, 2);
  assert.match(predicates[0]!, /platform_object_text_filter_matches/);
  assert.match(predicates[0]!, /objects\.payload -> 'properties' -> \$1/);
  assert.match(predicates[1]!, /objects\.payload -> 'properties' -> \$5/);
  assert.deepEqual(params, [
    "description",
    "phrase_prefix",
    "fresh ban",
    -1,
    "aliases",
    "fuzzy_match_all_tokens",
    "mikhael smitt",
    2
  ]);
});
