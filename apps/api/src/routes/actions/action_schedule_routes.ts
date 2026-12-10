import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, sendRouteError } from "../../http/route_helpers.js";
import type { PlatformActionScheduleService } from "../../actions/execution/action_side_effect_dispatcher.js";
import type { PlatformIdentityService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { routeObjectSetAccessRequest, routeObjectSetPrincipal } from "../access/route_object_set_principal.js";
import { actionScopeFromUrl } from "./action_route_common.js";

interface ActionScheduleRouteContext {
  auth?: PlatformAuthService;
  identity?: PlatformIdentityService;
  schedules?: PlatformActionScheduleService;
}

export async function handleActionScheduleRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ActionScheduleRouteContext,
  actionTenant: PlatformTenantScope
): Promise<boolean> {
  if (request.method !== "GET" || url.pathname !== "/api/action-schedules") return false;

  try {
    if (context.schedules?.providerKind !== "foundry_schedule" || !context.schedules.list) {
      throw new HttpRouteError("Project schedule catalog is unavailable", 503);
    }
    const scope = actionScopeFromUrl(url);
    if (!scope.projectId) throw new HttpRouteError("Schedule catalog requires projectId", 400);
    const access = await routeObjectSetAccessRequest(request, url, "read", context);
    const principal = access.principal ?? await routeObjectSetPrincipal(request, url, context);
    if (!principal.id || !actionTenant.organizationId || !actionTenant.spaceId) {
      throw new HttpRouteError("Schedule catalog requires verified principal and tenant scope", 403);
    }
    const schedules = await context.schedules.list({
      projectId: scope.projectId,
      organizationId: actionTenant.organizationId,
      spaceId: actionTenant.spaceId,
      actor: principal.id
    });
    if (schedules.some((schedule) =>
      schedule.source !== "foundry_schedule"
      || schedule.scope !== "project"
      || schedule.projectId !== scope.projectId
      || schedule.organizationId !== actionTenant.organizationId
      || schedule.spaceId !== actionTenant.spaceId
      || schedule.authorizedActorId !== principal.id
      || !schedule.catalogRevision.trim()
    )) {
      throw new HttpRouteError("Project schedule catalog returned unauthorized scope", 502);
    }
    sendJson(response, {
      ok: true,
      kind: "action_schedule_catalog",
      projectId: scope.projectId,
      schedules
    });
  } catch (error) {
    sendRouteError(response, error);
  }
  return true;
}
