import assert from "node:assert/strict";
import test from "node:test";
import {
  PLATFORM_API_EXTERNAL_PREFIX,
  platformApiVersionRequiredResponse,
  resolvePlatformApiUrl
} from "./api_versioning.js";

test("maps the public v1 surface to the internal router without changing query state", () => {
  const result = resolvePlatformApiUrl(new URL("http://localhost/api/v1/projects?limit=25&cursor=next"));
  assert.equal(result?.kind, "versioned");
  assert.equal(result?.internalUrl.pathname, "/api/projects");
  assert.equal(result?.internalUrl.search, "?limit=25&cursor=next");
});

test("rejects legacy and malformed business API paths", () => {
  assert.equal(resolvePlatformApiUrl(new URL("http://localhost/api/projects")), null);
  assert.equal(resolvePlatformApiUrl(new URL("http://localhost/api/v10/projects")), null);
  assert.equal(resolvePlatformApiUrl(new URL("http://localhost/api/v1beta/projects")), null);
  assert.deepEqual(platformApiVersionRequiredResponse(), {
    error: `business API paths must use ${PLATFORM_API_EXTERNAL_PREFIX}`,
    code: "API_VERSION_REQUIRED",
    canonicalPrefix: "/api/v1"
  });
});

test("keeps only health and readiness outside the business version namespace", () => {
  for (const pathname of ["/api/health", "/api/ready"]) {
    const result = resolvePlatformApiUrl(new URL(`http://localhost${pathname}`));
    assert.equal(result?.kind, "operational");
    assert.equal(result?.internalUrl.pathname, pathname);
  }
  assert.equal(resolvePlatformApiUrl(new URL("http://localhost/api/auth/status")), null);
});
