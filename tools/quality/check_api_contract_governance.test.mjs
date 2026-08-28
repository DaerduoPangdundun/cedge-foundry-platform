import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { apiContractGovernanceErrors } from "./check_api_contract_governance.mjs";

const validFiles = {
  "apps/api/src/http/route_helpers.ts": "readJsonValue readJsonBodyWithSchema z.ZodType INVALID_REQUEST_SCHEMA MAX_JSON_REQUEST_BODY_BYTES readBody(request, MAX_JSON_REQUEST_BODY_BYTES)",
  "apps/api/src/routes/auth.ts": "readJsonBodyWithSchema(".repeat(10),
  "apps/api/src/routes/auth_request_schemas.ts": "z.strictObject satisfies z.ZodType platformAuthLoginRequestSchema platformAuthChangePasswordRequestSchema",
  "apps/api/src/routes/mcp.ts": "readJsonValue",
  "apps/api/src/http/api_versioning.ts": 'PLATFORM_API_VERSION = "v1" PLATFORM_API_EXTERNAL_PREFIX = `/api/${PLATFORM_API_VERSION}` UNVERSIONED_OPERATIONAL_PATHS return null code: "API_VERSION_REQUIRED"',
  "apps/api/src/http/app.ts": "resolvePlatformApiUrl(requestedUrl) platformApiVersionRequiredResponse() reply.status(410)",
  "apps/foundry-web/src/shared/api.ts": 'PLATFORM_API_EXTERNAL_PREFIX = "/api/v1" platformApiPath(path) fetch(platformApiPath(path)',
  "packages/sdk/src/index.ts": 'PLATFORM_API_EXTERNAL_PREFIX = "/api/v1" platformApiPath(path) platformApiPath(appendQuery(path openApi(): Promise<PlatformOpenApiDocument> this.request("/api/openapi.json")',
  "apps/connectors/src/agent_platform_client.ts": '"/api/v1/data-connection/agents"',
  "apps/connectors/src/agent_proxy.ts": 'url.pathname = "/api/v1/data-connection/agent-proxy/tunnel"',
  "packages/osdk-generator/src/python.ts": '"/api/v1/objects/query"',
  "packages/osdk-generator/src/java.ts": '"/api/v1/objects/query?',
  "apps/api/src/platform/logic/function_deployment_worker_docker_runtime.ts": 'target.pathname.startsWith("/api/v1/") "/api/v1/logic/runtime-broker"',
  "apps/api/src/http/platform_openapi.ts": "PLATFORM_OPENAPI_DOCUMENT PLATFORM_OPENAPI_SHA256 requireRouteUser(request, auth)",
  "apps/api/src/http/platform_route_registry.ts": 'route("openapi" ["/api/openapi.json"]',
  "tools/deployment/healthcheck.mjs": 'fetch(`${baseUrl}/api/v1/projects`); fetch(`${baseUrl}/api/health`);'
};

describe("API contract governance", () => {
  it("accepts bounded schema-backed request parsing", () => {
    assert.deepEqual(apiContractGovernanceErrors({
      files: validFiles,
      packageJson: { dependencies: { zod: "4.4.3" } }
    }), []);
  });

  it("rejects legacy request parsers and protocol escape-hatch spread", () => {
    const errors = apiContractGovernanceErrors({
      files: {
        ...validFiles,
        "apps/api/src/routes/unsafe.ts": "readJsonBody<unknown>(request); readJsonValue(request);"
      },
      packageJson: { dependencies: { zod: "4.4.3" } }
    });
    assert.equal(errors.length, 2);
  });

  it("rejects unversioned business calls from external clients", () => {
    const errors = apiContractGovernanceErrors({
      files: {
        ...validFiles,
        "tools/deployment/unsafe.mjs": 'fetch(`${baseUrl}/api/projects`);'
      },
      packageJson: { dependencies: { zod: "4.4.3" } }
    });
    assert.deepEqual(errors, ["tools/deployment/unsafe.mjs: external platform business traffic must use /api/v1"]);
  });
});
