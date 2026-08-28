import assert from "node:assert/strict";
import test from "node:test";
import {
  matchesPlatformObjectPropertyFilters,
  normalizePlatformObjectPropertyFilters,
  validatePlatformObjectPropertyFilters
} from "./object_property_filters.js";

test("normalizes legacy and structured object property filters", () => {
  assert.deepEqual(normalizePlatformObjectPropertyFilters({
    state: "Released",
    port: ["SGSIN", "SGSIN", "MYTPP"],
    name: { operator: "starts_with", value: "Jolly" }
  }), [
    { propertyId: "state", operator: "equals", value: "released" },
    { propertyId: "port", operator: "in", value: ["sgsin", "mytpp"] },
    { propertyId: "name", operator: "starts_with", value: "jolly" }
  ]);
});

test("matches supported object property filter operators", () => {
  const properties = { state: "Released", name: "Jolly Rover", active: true };
  assert.equal(matchesPlatformObjectPropertyFilters(properties, {
    state: "Released",
    name: { operator: "contains", value: "Rover" },
    active: { operator: "not_equals", value: false }
  }), true);
  assert.equal(matchesPlatformObjectPropertyFilters(properties, {
    name: { operator: "starts_with", value: "Rover" }
  }), false);
  assert.deepEqual(normalizePlatformObjectPropertyFilters({ state: [] }), [{
    propertyId: "state",
    operator: "in",
    value: []
  }]);
  assert.equal(matchesPlatformObjectPropertyFilters(properties, { state: [] }), false);
});

test("matches numeric, date, timestamp, and property-presence filters", () => {
  const properties = {
    count: 12,
    serviceDate: "2026-07-27",
    observedAt: "2026-07-27T08:00:00.000Z",
    nullable: null
  };
  assert.equal(matchesPlatformObjectPropertyFilters(properties, {
    count: { operator: "gte", value: 10 },
    serviceDate: { operator: "lt", value: "2026-08-01" },
    observedAt: { operator: "gt", value: "2026-07-27T07:59:59.000Z" },
    nullable: { operator: "not_has_property" }
  }), true);
  assert.equal(matchesPlatformObjectPropertyFilters(properties, {
    missing: { operator: "has_property" }
  }), false);
  assert.equal(matchesPlatformObjectPropertyFilters(properties, {
    count: { operator: "lt", value: 10 }
  }), false);
});

test("matches official token filters with deterministic punctuation and ordering semantics", () => {
  const properties = {
    description: "Fresh banana pudding from the big apple tree",
    aliases: ["banana_pudding", "Michael Smith"]
  };
  assert.equal(matchesPlatformObjectPropertyFilters(properties, {
    description: { operator: "phrase", value: "fresh banana" },
    aliases: {
      operator: "fuzzy_match_all_tokens",
      value: "Mikhael Smitt",
      fuzziness: 2
    }
  }), true);
  assert.equal(matchesPlatformObjectPropertyFilters(properties, {
    description: { operator: "phrase_prefix", value: "fresh ban" }
  }), true);
  assert.equal(matchesPlatformObjectPropertyFilters(properties, {
    description: { operator: "prefix_on_last_token", value: "big app" }
  }), true);
  assert.equal(matchesPlatformObjectPropertyFilters(properties, {
    description: { operator: "match_any_token", value: "deer pudding" }
  }), true);
  assert.equal(matchesPlatformObjectPropertyFilters(properties, {
    description: { operator: "match_all_tokens", value: "tree big" }
  }), true);
  assert.equal(matchesPlatformObjectPropertyFilters(properties, {
    description: {
      operator: "fuzzy_match_any_token",
      value: "bananna",
      fuzziness: 1
    }
  }), true);
  assert.equal(matchesPlatformObjectPropertyFilters(properties, {
    aliases: { operator: "phrase", value: "banana" }
  }), false);
  assert.equal(matchesPlatformObjectPropertyFilters(properties, {
    description: { operator: "phrase", value: "banana fresh" }
  }), false);
});

test("rejects malformed object property filters", () => {
  assert.match(validatePlatformObjectPropertyFilters({
    "unsafe.property": "x"
  }) ?? "", /property id is invalid/);
  assert.match(validatePlatformObjectPropertyFilters({
    state: { operator: "unknown", value: "x" }
  }) ?? "", /filter is invalid/);
  assert.match(validatePlatformObjectPropertyFilters({
    state: { operator: "has_property", value: true }
  }) ?? "", /filter is invalid/);
  assert.match(validatePlatformObjectPropertyFilters({
    state: { operator: "phrase", value: "ready", fuzziness: 1 }
  }) ?? "", /filter is invalid/);
  assert.match(validatePlatformObjectPropertyFilters({
    state: { operator: "fuzzy_match_any_token", value: "ready", fuzziness: 3 }
  }) ?? "", /filter is invalid/);
  assert.match(validatePlatformObjectPropertyFilters({
    state: {
      operator: "match_all_tokens",
      value: Array.from({ length: 65 }, (_, index) => `token${index}`).join(" ")
    }
  }) ?? "", /filter is invalid/);
});
