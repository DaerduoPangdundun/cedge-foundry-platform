import type { IncomingMessage } from "node:http";
import type { PlatformActionRegistryScope } from "../../core/runtime/platform_runtime_services.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { RouteObjectSetPrincipalContext } from "../access/route_object_set_principal.js";
import { resolveRouteOntologyProjectResourceVisibility } from "../ontology/ontology_project_access.js";

export function actionScopeFromUrl(url: URL): PlatformActionRegistryScope {
  const filters = projectContextFiltersFromUrl(url);
  const scope = url.searchParams.get("scope")?.trim();
  return {
    ...filters,
    ...(scope === "all" || scope === "global" || scope === "project" ? { scope } : {})
  };
}

export async function actionTypeVisibleByOntologyResourceAccess(
  request: IncomingMessage,
  url: URL,
  context: RouteObjectSetPrincipalContext & { projects?: PlatformProjectService },
  actionTypeId: string,
  relatedObjectTypeIds: readonly string[] = []
): Promise<boolean> {
  const scope = actionScopeFromUrl(url);
  if (!scope.projectId) return true;
  const visibility = await resolveRouteOntologyProjectResourceVisibility(request, {
    auth: context.auth,
    projects: context.projects,
    scope,
    area: "action registry"
  });
  return visibility.canView({ resourceKind: "action_type", resourceId: actionTypeId })
    && relatedObjectTypeIds.every((resourceId) => visibility.canView({ resourceKind: "object_type", resourceId }));
}
