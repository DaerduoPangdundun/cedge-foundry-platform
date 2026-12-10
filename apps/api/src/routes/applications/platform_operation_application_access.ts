import type { IncomingMessage } from "node:http";
import type { DeveloperApplicationOperationBinding, DeveloperApplicationVerifiedContext } from "#shared/developer-applications";
import type { PlatformOperationIdentity } from "#shared/platform-operations";
import { isReadOnlyPlatformOperation, platformOperationTargetResourceScope } from "#shared/platform-operations";
import type { PlatformToolService } from "../../core/runtime/platform_runtime_services.js";
import type { ApplicationRestrictionRouteContext } from "./application_restrictions.js";
import { requireApplicationRestriction, requestHasApplicationToken, rejectApplicationTokenForUnsupportedRoute } from "./application_restrictions.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import { canonicalApplicationJson } from "../../platform/applications/runtime/free_application_json.js";
import { HttpRouteError, routeErrorStatus } from "../../http/route_helpers.js";

export type OperationApplicationRouteContext = ApplicationRestrictionRouteContext & { tools?: PlatformToolService };

/** Context authentication is separate from a particular operation grant; legacy manifests yield no grants. */
export async function applicationOperationCatalog(request: IncomingMessage, url: URL, context: OperationApplicationRouteContext) {
  if (!requestHasApplicationToken(request)) return null;
  if (!context.developerApplications) rejectApplicationTokenForUnsupportedRoute(request, "Application operation authorization is unavailable");
  const projectId = projectContextFiltersFromUrl(url).projectId;
  if (!projectId) throw new HttpRouteError("Application SDK operations require an explicit project", 403);
  return requireApplicationRestriction(request, { operation: "platform.operations.discover", projectId }, context);
}

function inScope(binding: DeveloperApplicationOperationBinding, url: URL): boolean {
  const scope = projectContextFiltersFromUrl(url);
  const target = platformOperationTargetResourceScope(binding.target);
  return target.resourceId === scope.resourceId && target.resourceType === scope.resourceType;
}

/** Discovery is permitted if any current exact target of this API remains authorized. */
export async function authorizeOperationApplicationCatalogEntry(request: IncomingMessage, url: URL, context: OperationApplicationRouteContext,
  name: string, catalog: DeveloperApplicationVerifiedContext): Promise<boolean> {
  for (const binding of catalog.operationBindings ?? []) {
    if (binding.operation.apiName !== name || !inScope(binding, url)) continue;
    const args = binding.requestPins ?? (binding.target.kind === "data_connection_source" ? { sourceId: binding.target.sourceId } : {});
    try {
      await requireOperationApplicationAccess(request, url, context, name, args, { catalog });
      return true;
    } catch (error) { if (![403, 404, 409, 410].includes(routeErrorStatus(error))) throw error; }
  }
  return false;
}

/** Select a server-held exact binding, never a client-provided authority envelope. */
export async function requireOperationApplicationAccess(request: IncomingMessage, url: URL, context: OperationApplicationRouteContext,
  name: string, input: unknown, options: { catalog?: DeveloperApplicationVerifiedContext | null; identity?: PlatformOperationIdentity } = {})
  : Promise<DeveloperApplicationOperationBinding | null> {
  if (!requestHasApplicationToken(request)) return null;
  const definition = context.tools?.operations?.describe(name);
  if (!definition?.sdk || !isReadOnlyPlatformOperation(definition)) {
    throw new HttpRouteError("This operation has no supported application SDK grant", 403);
  }
  const catalog = options.catalog ?? await applicationOperationCatalog(request, url, context);
  const args = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const binding = catalog?.operationBindings?.find((binding) => {
    if (binding.operation.apiName !== name || !inScope(binding, url) || binding.target.kind !== definition.sdk!.target) return false;
    if (definition.sdk!.authority) {
      if (!binding.authoritySnapshot || binding.requestPins === undefined || binding.publication) return false;
      if (Object.entries(binding.requestPins).some(([key, value]) => !Object.hasOwn(args, key) || canonicalApplicationJson(args[key]) !== canonicalApplicationJson(value))) return false;
    } else if (binding.authoritySnapshot || binding.requestPins !== undefined) return false;
    if (!definition.sdk!.authority && binding.target.kind === "data_connection_source" && args.sourceId !== binding.target.sourceId) return false;
    if (options.identity) {
      const { generation: _generation, ...stable } = options.identity;
      if (canonicalApplicationJson(stable) !== canonicalApplicationJson(binding.operation)) return false;
    }
    if (binding.publication?.kind === "workshop") return (args.draftId === undefined || args.draftId === binding.publication.draftId)
      && (args.version === undefined || args.version === binding.publication.version)
      && (args.payloadSha256 === undefined || args.payloadSha256 === binding.publication.payloadSha256);
    return !binding.publication || (args.expectedApplicationVersion === undefined || args.expectedApplicationVersion === binding.publication.version)
      && (args.expectedArtifactSha256 === undefined || args.expectedArtifactSha256 === binding.publication.artifactSha256);
  });
  if (!binding) throw new HttpRouteError("Application SDK does not permit this operation and exact target", 403);
  await reauthorizeOperationApplicationBinding(request, url, context, binding);
  return binding;
}

export async function reauthorizeOperationApplicationBinding(request: IncomingMessage, url: URL, context: OperationApplicationRouteContext,
  operationBinding: DeveloperApplicationOperationBinding): Promise<void> {
  const projectId = projectContextFiltersFromUrl(url).projectId;
  if (!projectId) throw new HttpRouteError("Application SDK operations require an explicit project", 403);
  await requireApplicationRestriction(request, { operation: "platform.operation", projectId, operationBinding }, context);
}
