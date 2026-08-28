import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { apiRouteEntryMatchesPath } from "./api_router.js";

describe("api router path prefix dispatch", () => {
  it("runs unprefixed route entries for plugin compatibility", () => {
    assert.equal(apiRouteEntryMatchesPath({}, "/api/anything"), true);
  });

  it("matches exact prefixes and nested paths", () => {
    const route = { pathPrefixes: ["/api/code"] };

    assert.equal(apiRouteEntryMatchesPath(route, "/api/code"), true);
    assert.equal(apiRouteEntryMatchesPath(route, "/api/code/repos"), true);
  });

  it("does not match adjacent path names", () => {
    const route = { pathPrefixes: ["/api/code"] };

    assert.equal(apiRouteEntryMatchesPath(route, "/api/codecs"), false);
    assert.equal(apiRouteEntryMatchesPath(route, "/api/codex/repos"), false);
  });
});
