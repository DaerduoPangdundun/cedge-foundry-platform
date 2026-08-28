import assert from "node:assert/strict";
import test from "node:test";
import { matchesPlatformObjectSearch, parsePlatformObjectSearch } from "./object_search_syntax.js";

test("object search syntax defaults adjacent terms to OR and honors explicit AND", () => {
  assert.equal(matchesPlatformObjectSearch("yellow cab", ["yellow taxi"]), true);
  assert.equal(matchesPlatformObjectSearch("yellow AND cab", ["yellow taxi"]), false);
  assert.equal(matchesPlatformObjectSearch("yellow AND cab", ["yellow cab"]), true);
});

test("object search syntax supports phrases, negation, groups, wildcards, and fuzzy terms", () => {
  assert.equal(matchesPlatformObjectSearch("\"yellow cab\"", ["yellow cab in Manhattan"]), true);
  assert.equal(matchesPlatformObjectSearch("(yellow OR green) AND NOT Manhattan", ["green cab in Brooklyn"]), true);
  assert.equal(matchesPlatformObjectSearch("bro*", ["broadcasting"]), true);
  assert.equal(matchesPlatformObjectSearch("qu?ck", ["quick"]), true);
  assert.equal(matchesPlatformObjectSearch("quikc~", ["quick"]), true);
});

test("object search syntax rejects unsupported or incomplete expressions", () => {
  assert.deepEqual(parsePlatformObjectSearch("*smith"), {
    ok: false,
    code: "leading_wildcard_unsupported",
    message: "Leading wildcards are not supported in Object Explorer global search.",
    position: 0
  });
  assert.equal(parsePlatformObjectSearch("\"yellow cab").ok, false);
  assert.equal(parsePlatformObjectSearch("yellow AND").ok, false);
});
