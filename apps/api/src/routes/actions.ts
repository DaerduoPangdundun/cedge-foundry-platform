import {sendJson} from "../http/http.js";
import {ActionPrincipalIneligibleError} from "../actions/validation/action_principal_assignment_service.js";
import {parseActionPrincipalAssignment} from "#shared/actions";
import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformActionService,
  PlatformControlPanelService,
  PlatformFoundryConfigService,
  PlatformIdentityService,
  PlatformModelStudioService,
  PlatformObjectService,
  PlatformOntologyService
} from "../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import { matchRoutePath } from "../http/route_helpers.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import type { DeveloperApplicationService } from "../platform/developer-applications/developer_application_service.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import { requireRoutePermission, requireRouteUser } from "./route_auth.js";
import { requireRouteProjectAccess } from "./access/route_project_access.js";
import {
  rejectApplicationTokenForUnsupportedRoute,
  requestHasApplicationToken
} from "./applications/application_restrictions.js";
import type { PlatformActionScheduleService } from "../actions/execution/action_side_effect_dispatcher.js";
import type { ActionAttachmentService } from "../actions/attachments/action_attachment_service.js";
import type { ActionMediaService } from "../actions/attachments/action_media_service.js";
import type { PlatformActionTestRunService } from "../actions/test-run/action_test_run_service.js";
import { handleActionMediaRoutes } from "./actions/action_media_routes.js";
import { handleActionScheduleRoutes } from "./actions/action_schedule_routes.js";
import { handleActionTrainingLabelRoutes } from "./actions/action_training_label_routes.js";
import { handleActionRegistryRoutes } from "./actions/action_registry_routes.js";
import { actionScopeFromUrl } from "./actions/action_route_common.js";

interface ActionRouteContext {
  logic?: Pick<import("../core/runtime/platform_runtime_services.js").PlatformLogicService, "getRun">;
  actionPrincipals?: import("../actions/validation/action_principal_assignment_service.js").ActionPrincipalAssignmentService;
  actions: PlatformActionService;
  controlPanel?: PlatformControlPanelService;
  foundryConfig?: PlatformFoundryConfigService;
  objects?: PlatformObjectService;
  identity?: PlatformIdentityService;
  modelStudio?: PlatformModelStudioService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
  persistence?: PlatformPersistenceService;
  developerApplications?: DeveloperApplicationService;
  attachments?: ActionAttachmentService;
  media?: ActionMediaService;
  schedules?: PlatformActionScheduleService;
  ontology?: PlatformOntologyService;
  actionTestRuns?: PlatformActionTestRunService;
  namespace?: string;
}

export async function handleActionRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ActionRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/action-types")
    && !url.pathname.startsWith("/api/action-validations")
    && !url.pathname.startsWith("/api/action-attachments")
    && !url.pathname.startsWith("/api/action-schedules")
    && !url.pathname.startsWith("/api/media-sets")) {
    return false;
  }
  await requireRouteUser(request, context.auth);
  const actionTenant = await requireActionScopeAccess(request, url, context);
  const applicationValidationRoute = matchRoutePath(url, "/api/action-types/:actionTypeId/validate");
  if (requestHasApplicationToken(request) && !(request.method === "POST" && applicationValidationRoute)) {
    rejectApplicationTokenForUnsupportedRoute(request, "application token can only validate selected Action types");
  }

  const principalRoute = matchRoutePath(url, "/api/action-types/:actionTypeId/parameters/:parameterId/principals");
  if (request.method === "GET" && principalRoute) {
    const projectId = url.searchParams.get("projectId");
    const objectId = url.searchParams.get("objectId");
    if (!projectId || !objectId || !actionTenant.organizationId || !actionTenant.spaceId || !context.actionPrincipals || !context.auth) {
      sendJson(response, {error: "Assignment candidates require project, object and identity services"}, 400); return true;
    }
    const scope = {projectId, organizationId: actionTenant.organizationId, spaceId: actionTenant.spaceId};
    const action = await context.actionPrincipals.definition(principalRoute.actionTypeId, scope);
    const config = parseActionPrincipalAssignment(action.principalAssignment, action.parameters.map(parameter => parameter.id));
    if (config.principalParameterId !== principalRoute.parameterId) {sendJson(response, {error: "Principal parameter not found"}, 404); return true;}
    const user = await requireRoutePermission(request, context.auth, config.assignerPermission);
    const cursorUsername = url.searchParams.get("cursorUsername") ?? undefined;
    const cursorUserId = url.searchParams.get("cursorUserId") ?? undefined;
    if (Boolean(cursorUsername) !== Boolean(cursorUserId)) {sendJson(response, {error: "Complete directory cursor required"}, 400); return true;}
    const directory = await context.auth.listUsers(user, {limit: 25, cursorUsername, cursorUserId});
    const items: {userId: string; displayName: string}[] = [];
    for (const candidate of directory.items) {
      try {
        await context.actionPrincipals.validateRecipient(action, scope, user.userId, candidate.userId, objectId);
        items.push({userId: candidate.userId, displayName: candidate.displayName || candidate.username});
      } catch (error) {if (!(error instanceof ActionPrincipalIneligibleError)) throw error;}
    }
    sendJson(response, {items, page: directory.page}); return true;
  }
  if (await handleActionMediaRoutes(request, response, url, context, actionTenant)) return true;
  if (await handleActionScheduleRoutes(request, response, url, context, actionTenant)) return true;
  if (await handleActionTrainingLabelRoutes(request, response, url, context, actionTenant)) return true;
  if (await handleActionRegistryRoutes(request, response, url, context, actionTenant)) return true;

  return false;
}

async function requireActionScopeAccess(
  request: IncomingMessage,
  url: URL,
  context: ActionRouteContext
): Promise<PlatformTenantScope> {
  const scope = actionScopeFromUrl(url);
  if (scope.scope === "all") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "platform admin permission is required for full action registry scope"
    );
  }
  if (scope.projectId) {
    const access = await requireRouteProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope,
      mode: "read",
      area: "action registry"
    });
    return {
      organizationId: access.organizationId,
      spaceId: access.spaceId
    };
  }
  return {};
}
