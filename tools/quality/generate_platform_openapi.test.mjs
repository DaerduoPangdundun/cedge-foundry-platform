import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractRouteOperations, generatedModule, openApiCoverageErrors } from "./generate_platform_openapi.mjs";

describe("platform OpenAPI generation", () => {
  it("extracts exact and parameterized executable route predicates", () => {
    const source = `
      const itemRoute = matchRoutePath(url, "/api/projects/:projectId/items/:itemId");
      if (request.method === "GET" && url.pathname === "/api/projects") return true;
      if (request.method === "DELETE" && itemRoute) return true;
    `;
    assert.deepEqual(extractRouteOperations("fixture.ts", source).operations, [
      { file: "fixture.ts", method: "GET", path: "/api/v1/projects" },
      { file: "fixture.ts", method: "DELETE", path: "/api/v1/projects/{projectId}/items/{itemId}" }
    ]);
  });

  it("discloses dynamic prefix dispatch instead of inventing operations", () => {
    const source = 'if (url.pathname.startsWith("/api/public/agent-lite/")) return true;';
    assert.deepEqual(extractRouteOperations("fixture.ts", source).dynamicPrefixes, [{
      file: "fixture.ts",
      matcher: "startsWith",
      pathPrefix: "/api/v1/public/agent-lite/"
    }]);
  });

  it("binds a route to the runtime request schema used by its executable branch", () => {
    const source = `
      if (request.method === "POST" && url.pathname === "/api/projects") {
        const body = await readJsonBodyWithLimitAndSchema(request, PROJECT_BODY_LIMIT, projectRequestSchema);
        return body;
      }
    `;
    assert.deepEqual(extractRouteOperations("fixture.ts", source).operations, [{
      file: "fixture.ts",
      method: "POST",
      path: "/api/v1/projects",
      requestSchema: "projectRequestSchema",
      requestBodyLimit: "PROJECT_BODY_LIMIT"
    }]);
  });

  it("distinguishes manual JSON parsing and bounded binary uploads", () => {
    assert.deepEqual(extractRouteOperations("manual.ts", `
      if (request.method === "POST" && url.pathname === "/api/manual") {
        return parse(await readBody(request));
      }
    `).operations[0], {
      file: "manual.ts", method: "POST", path: "/api/v1/manual", manualRequestBody: true
    });
    assert.deepEqual(extractRouteOperations("binary.ts", `
      if (request.method === "POST" && url.pathname === "/api/upload") {
        return readBoundedBinaryBody(request, MAX_BYTES, "upload");
      }
    `).operations[0], {
      file: "binary.ts", method: "POST", path: "/api/v1/upload", boundedBinaryBody: true
    });
  });

  it("generates deterministic immutable TypeScript output", () => {
    const document = { openapi: "3.1.0", paths: {} };
    assert.equal(generatedModule(document), generatedModule(structuredClone(document)));
    assert.match(generatedModule(document), /PLATFORM_OPENAPI_SHA256/);
  });

  it("ratchets unbound mutations and dynamic prefixes", () => {
    assert.deepEqual(openApiCoverageErrors({
      "x-foundry-schema-unbound-mutation-operation-count": 81,
      "x-foundry-unresolved-dynamic-prefix-count": 51
    }), []);
    assert.equal(openApiCoverageErrors({
      "x-foundry-schema-unbound-mutation-operation-count": 82,
      "x-foundry-unresolved-dynamic-prefix-count": 52
    }).length, 2);
  });
});
