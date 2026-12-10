import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "./http.js";
import { PLATFORM_OPENAPI_DOCUMENT, PLATFORM_OPENAPI_SHA256 } from "./platform_openapi.generated.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import { requireRouteUser } from "../routes/route_auth.js";

type PlatformOpenApiOperation = Readonly<Record<string, unknown>>;
type PlatformOpenApiPaths = Readonly<Record<string, Readonly<Record<string, PlatformOpenApiOperation>>>>;

export interface PlatformOpenApiExtension {
  paths: PlatformOpenApiPaths;
  dynamicPrefixes: readonly { file: string; matcher: string; pathPrefix: string }[];
}

interface PreparedPlatformOpenApi {
  document: Record<string, unknown>;
  sha256: string;
}

const coreInventory = { document: PLATFORM_OPENAPI_DOCUMENT, sha256: PLATFORM_OPENAPI_SHA256 };
const mutationMethods = new Set(["delete", "patch", "post", "put"]);

export function preparePlatformOpenApi(extension?: PlatformOpenApiExtension): PreparedPlatformOpenApi {
  if (!extension) return coreInventory;
  const core = PLATFORM_OPENAPI_DOCUMENT;
  for (const path of Object.keys(extension.paths)) {
    if (Object.hasOwn(core.paths, path)) throw new Error(`OpenAPI extension conflicts with core path ${path}.`);
  }
  const operations = Object.values(extension.paths).flatMap((path) => Object.entries(path));
  const mutations = operations.filter(([method]) => mutationMethods.has(method));
  const mutationsWithStatus = (status: string) => mutations.filter(([, operation]) =>
    operation["x-foundry-schema-status"] === status).length;
  const boundMutations = mutationsWithStatus("route-and-request-schema");
  const dynamicPrefixes = [...core["x-foundry-unresolved-dynamic-prefixes"], ...extension.dynamicPrefixes];
  const document = {
    ...core,
    paths: { ...core.paths, ...extension.paths },
    "x-foundry-generated-operation-count": core["x-foundry-generated-operation-count"] + operations.length,
    "x-foundry-mutation-operation-count": core["x-foundry-mutation-operation-count"] + mutations.length,
    "x-foundry-schema-bound-mutation-operation-count": core["x-foundry-schema-bound-mutation-operation-count"] + boundMutations,
    "x-foundry-schema-unbound-mutation-operation-count": core["x-foundry-schema-unbound-mutation-operation-count"] + mutations.length - boundMutations,
    "x-foundry-manual-request-parser-mutation-operation-count": core["x-foundry-manual-request-parser-mutation-operation-count"] + mutationsWithStatus("route-and-manual-request-parser"),
    "x-foundry-bounded-binary-mutation-operation-count": core["x-foundry-bounded-binary-mutation-operation-count"] + mutationsWithStatus("route-and-bounded-binary-body"),
    "x-foundry-unresolved-dynamic-prefix-count": dynamicPrefixes.length,
    "x-foundry-unresolved-dynamic-prefixes": dynamicPrefixes
  };
  const canonical = `${JSON.stringify(document, null, 2)}\n`;
  return { document, sha256: createHash("sha256").update(canonical).digest("hex") };
}

export async function handlePlatformOpenApiRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  auth: PlatformAuthService | undefined,
  inventory: PreparedPlatformOpenApi = coreInventory
): Promise<boolean> {
  if (request.method !== "GET" || url.pathname !== "/api/openapi.json") return false;
  await requireRouteUser(request, auth);
  response.setHeader("Cache-Control", "public, max-age=300, immutable");
  response.setHeader("ETag", `"${inventory.sha256}"`);
  sendJson(response, inventory.document);
  return true;
}
