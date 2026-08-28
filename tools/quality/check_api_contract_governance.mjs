import { promises as fs } from "node:fs";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildPlatformOpenApiDocument, generatedModule, openApiCoverageErrors } from "./generate_platform_openapi.mjs";

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export function apiContractGovernanceErrors({ files, packageJson }) {
  const errors = [];
  const helper = files["apps/api/src/http/route_helpers.ts"] ?? "";
  for (const token of ["readJsonValue", "readJsonBodyWithSchema", "z.ZodType", "INVALID_REQUEST_SCHEMA", "MAX_JSON_REQUEST_BODY_BYTES", "readBody(request, MAX_JSON_REQUEST_BODY_BYTES)"]) {
    if (!helper.includes(token)) errors.push(`apps/api/src/http/route_helpers.ts: missing request contract token ${token}`);
  }
  const productionEntries = Object.entries(files).filter(([file]) => !/\.test\.(?:[cm]?[jt]sx?)$/u.test(file));
  const apiProductionEntries = productionEntries.filter(([file]) => file.startsWith("apps/api/src/"));
  const legacyRequestBodyParserPattern = /\b(?:readJsonBody(?:WithLimit)?|readJsonObjectBody)\b/gu;
  for (const [file, source] of apiProductionEntries) {
    if (file === "apps/api/src/platform/logic/function_deployment_worker_http_server.ts") continue;
    if (legacyRequestBodyParserPattern.test(source)) {
      errors.push(`${file}: legacy request body parser is forbidden; bind the route to an explicit runtime schema`);
    }
    legacyRequestBodyParserPattern.lastIndex = 0;
  }
  for (const [file, source] of apiProductionEntries) {
    if (file !== "apps/api/src/http/route_helpers.ts" && file !== "apps/api/src/routes/mcp.ts" && source.includes("readJsonValue")) {
      errors.push(`${file}: arbitrary JSON values are reserved for the MCP batch protocol`);
    }
  }
  const authRoute = files["apps/api/src/routes/auth.ts"] ?? "";
  if ((authRoute.match(/readJsonBodyWithSchema\(/gu)?.length ?? 0) < 10) {
    errors.push("apps/api/src/routes/auth.ts: high-risk authentication bodies must use runtime schemas");
  }
  const authSchemas = files["apps/api/src/routes/auth_request_schemas.ts"] ?? "";
  for (const token of ["z.strictObject", "satisfies z.ZodType", "platformAuthLoginRequestSchema", "platformAuthChangePasswordRequestSchema"]) {
    if (!authSchemas.includes(token)) errors.push(`apps/api/src/routes/auth_request_schemas.ts: missing compile-time/runtime binding ${token}`);
  }
  if (packageJson?.dependencies?.zod !== "4.4.3") {
    errors.push("package.json: zod must remain pinned to the audited 4.4.3 runtime schema release");
  }
  const versioning = files["apps/api/src/http/api_versioning.ts"] ?? "";
  for (const token of [
    'PLATFORM_API_VERSION = "v1"',
    'PLATFORM_API_EXTERNAL_PREFIX = `/api/${PLATFORM_API_VERSION}`',
    "UNVERSIONED_OPERATIONAL_PATHS",
    "return null",
    'code: "API_VERSION_REQUIRED"'
  ]) {
    if (!versioning.includes(token)) errors.push(`apps/api/src/http/api_versioning.ts: missing fail-closed API version token ${token}`);
  }
  const app = files["apps/api/src/http/app.ts"] ?? "";
  for (const token of ["resolvePlatformApiUrl(requestedUrl)", "platformApiVersionRequiredResponse()", "reply.status(410)"]) {
    if (!app.includes(token)) errors.push(`apps/api/src/http/app.ts: missing versioned API ingress token ${token}`);
  }
  const webApi = files["apps/foundry-web/src/shared/api.ts"] ?? "";
  for (const token of [
    'PLATFORM_API_EXTERNAL_PREFIX = "/api/v1"',
    "platformApiPath(path)",
    "fetch(platformApiPath(path)"
  ]) {
    if (!webApi.includes(token)) errors.push(`apps/foundry-web/src/shared/api.ts: missing versioned API client token ${token}`);
  }
  const sdk = files["packages/sdk/src/index.ts"] ?? "";
  for (const token of [
    'PLATFORM_API_EXTERNAL_PREFIX = "/api/v1"',
    "platformApiPath(path)",
    "platformApiPath(appendQuery(path",
    "openApi(): Promise<PlatformOpenApiDocument>",
    'this.request("/api/openapi.json")'
  ]) {
    if (!sdk.includes(token)) errors.push(`packages/sdk/src/index.ts: missing versioned API client token ${token}`);
  }
  const connectorAgentClient = files["apps/connectors/src/agent_platform_client.ts"] ?? "";
  const connectorAgentProxy = files["apps/connectors/src/agent_proxy.ts"] ?? "";
  if (!connectorAgentClient.includes('"/api/v1/data-connection/agents"')) {
    errors.push("apps/connectors/src/agent_platform_client.ts: connector control traffic must use /api/v1");
  }
  if (!connectorAgentProxy.includes('url.pathname = "/api/v1/data-connection/agent-proxy/tunnel"')) {
    errors.push("apps/connectors/src/agent_proxy.ts: connector tunnel traffic must use /api/v1");
  }
  const pythonOsdk = files["packages/osdk-generator/src/python.ts"] ?? "";
  const javaOsdk = files["packages/osdk-generator/src/java.ts"] ?? "";
  if (!pythonOsdk.includes('"/api/v1/objects/query"') || pythonOsdk.includes('"/api/objects/query"')) {
    errors.push("packages/osdk-generator/src/python.ts: generated Python clients must use /api/v1");
  }
  if (!javaOsdk.includes('"/api/v1/objects/query?') || javaOsdk.includes('"/api/objects/query?')) {
    errors.push("packages/osdk-generator/src/java.ts: generated Java clients must use /api/v1");
  }
  const functionWorker = files["apps/api/src/platform/logic/function_deployment_worker_docker_runtime.ts"] ?? "";
  for (const token of ['target.pathname.startsWith("/api/v1/")', '"/api/v1/logic/runtime-broker"']) {
    if (!functionWorker.includes(token)) errors.push(`function deployment worker: missing versioned API token ${token}`);
  }
  const openApiRoute = files["apps/api/src/http/platform_openapi.ts"] ?? "";
  for (const token of ["PLATFORM_OPENAPI_DOCUMENT", "PLATFORM_OPENAPI_SHA256", "requireRouteUser(request, auth)"]) {
    if (!openApiRoute.includes(token)) errors.push(`apps/api/src/http/platform_openapi.ts: missing governed OpenAPI token ${token}`);
  }
  const routeRegistry = files["apps/api/src/http/platform_route_registry.ts"] ?? "";
  if (!routeRegistry.includes('route("openapi"') || !routeRegistry.includes('["/api/openapi.json"]')) {
    errors.push("apps/api/src/http/platform_route_registry.ts: generated OpenAPI route must remain registered");
  }
  const externalClientEntries = productionEntries.filter(([file]) => (
    file.startsWith("tools/")
    || file.startsWith("deployment/")
    || file === "apps/connectors/src/agent_platform_client.ts"
    || file === "apps/connectors/src/agent_proxy.ts"
  )
    && file !== "tools/quality/check_api_contract_governance.mjs"
    && !file.toLowerCase().includes("simulation")
    && !file.startsWith("tools/architecture_checks/"));
  const unversionedBusinessApiPattern = /(?:fetch|EventSource|WebSocket|Request|request|requestJson|requestStatus|apiRequest|platformRequestJson|platformSessionRequestJson|platformSessionRequest)\s*\([^\r\n]{0,240}\/api\/(?!v1\/|health\b|ready\b)/gu;
  for (const [file, source] of externalClientEntries) {
    if (unversionedBusinessApiPattern.test(source)) {
      errors.push(`${file}: external platform business traffic must use /api/v1`);
    }
    unversionedBusinessApiPattern.lastIndex = 0;
  }
  return errors;
}

async function sourceFilesUnder(relativeRoot) {
  const files = {};
  async function visit(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name);
      const normalizedPath = path.replaceAll("\\", "/");
      if (entry.isDirectory()) {
        if (!normalizedPath.includes("/deployment/map-tiles/.go")) await visit(path);
      }
      else if (/\.(?:tsx?|mjs|cjs|js|sh|ps1|ya?ml)$/u.test(entry.name)) {
        const relativePath = path.slice(workspaceRoot.length + 1).replaceAll("\\", "/");
        if (!relativePath.includes("deployment/map-tiles/.go/")) files[relativePath] = await fs.readFile(path, "utf8");
      }
    }
  }
  await visit(resolve(workspaceRoot, relativeRoot));
  return files;
}

async function main() {
  const [apiFiles, webFiles, sdkFiles, osdkGeneratorFiles, toolFiles, deploymentFiles, connectorAgentClient, connectorAgentProxy, packageJson] = await Promise.all([
    sourceFilesUnder("apps/api/src"),
    sourceFilesUnder("apps/foundry-web/src/shared"),
    sourceFilesUnder("packages/sdk/src"),
    sourceFilesUnder("packages/osdk-generator/src"),
    sourceFilesUnder("tools"),
    sourceFilesUnder("deployment"),
    fs.readFile(resolve(workspaceRoot, "apps/connectors/src/agent_platform_client.ts"), "utf8"),
    fs.readFile(resolve(workspaceRoot, "apps/connectors/src/agent_proxy.ts"), "utf8"),
    fs.readFile(resolve(workspaceRoot, "package.json"), "utf8").then(JSON.parse)
  ]);
  const files = {
    ...apiFiles,
    ...webFiles,
    ...sdkFiles,
    ...osdkGeneratorFiles,
    ...toolFiles,
    ...deploymentFiles,
    "apps/connectors/src/agent_platform_client.ts": connectorAgentClient,
    "apps/connectors/src/agent_proxy.ts": connectorAgentProxy
  };
  const errors = apiContractGovernanceErrors({ files, packageJson });
  const openApiDocument = await buildPlatformOpenApiDocument();
  errors.push(...openApiCoverageErrors(openApiDocument));
  const expectedOpenApi = generatedModule(openApiDocument);
  if (files["apps/api/src/http/platform_openapi.generated.ts"] !== expectedOpenApi) {
    errors.push("apps/api/src/http/platform_openapi.generated.ts: generated route inventory is stale");
  }
  if (errors.length) {
    console.error(`API contract governance errors:\n- ${errors.join("\n- ")}`);
    process.exitCode = 1;
    return;
  }
  console.log("API contract governance is valid (versioned clients, object envelopes, runtime schemas, and legacy parser bans enforced).");
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await main();
}
