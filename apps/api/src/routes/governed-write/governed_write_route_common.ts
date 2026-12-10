import type { IncomingMessage } from "node:http";
import type {
  ActionInterfaceExecutionResolution,
  ActionTypeDefinition
} from "#shared/actions";
import type {
  PlatformObjectSetPrincipal,
  PlatformProjectService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { projectContextFiltersFromUrl } from "../../platform/projects/access/project_context_filtering.js";
import { requireRouteProjectAccess, type RouteProjectAccessMode } from "../access/route_project_access.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import { actionOntologyResourceTargets } from "../../actions/execution/action_ontology_resource_targets.js";
import {
  governedActionExecutionAccess,
  type GovernedActionExecutionAccessReadiness
} from "../../actions/execution/governed_action_execution_access.js";
import { requireRouteOntologyProjectResourcesViewAccess } from "../ontology/ontology_project_access.js";
import {bindActionEvidenceAccess} from "../../actions/authority/action_evidence_context.js";
import {nativeObjectSourceRouteReadAccessRequest} from "../capabilities/native_object_source_access.js";

export { governedActionExecutionAccess, type GovernedActionExecutionAccessReadiness };

export interface GovernedWriteScopeContext {
  auth?: PlatformAuthService;
  projects?: PlatformProjectService;
}

export async function governedWriteProjectScope(
  request: IncomingMessage,
  url: URL,
  context: GovernedWriteScopeContext,
  mode: RouteProjectAccessMode
) {
  const filters = projectContextFiltersFromUrl(url);
  const access = await requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope: filters,
    mode,
    area: "governed write"
  });
  return bindActionEvidenceAccess({
    ...filters,
    ...access.accessOptions,
    ...(access.actor ? { actor: access.actor, requestedBy: access.actor } : {}),
    ...(access.actorGroups ? { actorGroups: access.actorGroups } : {})
  },()=>nativeObjectSourceRouteReadAccessRequest(request,url,context));
}

export async function requireGovernedActionExecutionAccess(options: {
  projectId?: string;
  actionTypeId?: string;
  principal: PlatformObjectSetPrincipal;
  persistence?: PlatformPersistenceService;
  tenant?: PlatformTenantScope;
}): Promise<void> {
  const readiness = await governedActionExecutionAccess(options);
  if (!readiness.ready) throw new HttpRouteError(readiness.message, 403);
}

export async function requireGovernedActionOntologyResourceViewAccess(
  request: IncomingMessage,
  options: {
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
    scope: {
      projectId?: string;
      resourceId?: string;
      resourceType?: string;
      organizationId?: string;
      spaceId?: string;
    };
    actionType: ActionTypeDefinition;
    interfaceResolutions?: ActionInterfaceExecutionResolution[];
  }
): Promise<void> {
  await requireRouteOntologyProjectResourcesViewAccess(request, {
    auth: options.auth,
    projects: options.projects,
    scope: options.scope,
    area: "Action execution",
    resources: actionOntologyResourceTargets(options.actionType, options.interfaceResolutions)
  });
}
