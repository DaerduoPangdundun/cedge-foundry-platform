import type {IncomingMessage} from "node:http";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {FreeApplicationContext} from "../../platform/applications/runtime/free_application_context.js";
import type {FreeApplicationJobScope} from "../../platform/applications/jobs/free_application_job_contract.js";
import type {FreeApplicationNativeInvocationOptions} from "../../platform/applications/jobs/free_application_job_authority.js";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE} from "#shared/applications";
import {FREE_APPLICATION_TASK_OPERATIONS} from "../../platform/applications/tasks/free_application_task_contract.js";
import {HttpRouteError} from "../../http/route_helpers.js";
import {requireRouteSessionUser} from "../route_auth.js";
import {requireRouteProjectAccess} from "../access/route_project_access.js";
import {bindToolRouteModelAccess} from "../capabilities/tool_model_access.js";

/** Native App routes carry the actual request capability, never actor-only JSON, into the same domain queue. */
export async function freeApplicationTaskInvocation(request: IncomingMessage, context: Pick<FreeApplicationContext, "auth" | "projects" | "tools">,
  scope: FreeApplicationJobScope, action: keyof typeof FREE_APPLICATION_TASK_OPERATIONS, surface: "http" | "mcp" = "http"): Promise<FreeApplicationNativeInvocationOptions> {
  const mode = ["submit", "retry", "cancel"].includes(action) ? "write" : "read";
  const projectScope = {projectId: scope.projectId, resourceId: scope.applicationResourceId, resourceType: PLATFORM_FREE_APPLICATION_RESOURCE_TYPE};
  const session = await requireRouteSessionUser(request, context.auth);
  if (!session.principal || !["verified_session", "api_key"].includes(session.principal.source ?? "")) {
    throw new HttpRouteError("Application tasks require an original primary platform credential", 403);
  }
  async function current() {
    const value = await requireRouteProjectAccess(request, {auth: context.auth, projects: context.projects, scope: projectScope, mode, area: "free application tasks"});
    if (value.actor !== scope.actor || value.organizationId !== scope.organizationId || value.spaceId !== scope.spaceId
      || value.principalSource !== session.principal!.source) throw new HttpRouteError("Application task credential scope changed", 403);
    return value;
  }
  const original = await current();
  const access: PlatformObjectSetAccessRequest = {organizationId: scope.organizationId, spaceId: scope.spaceId, ...projectScope,
    scope: "project", mode: "use", principal: original.principal};
  bindToolRouteModelAccess(request, context.auth, session, access, async () => {await current();});
  const entry = context.tools?.operations?.list(access, surface).find(value => value.definition.apiName === FREE_APPLICATION_TASK_OPERATIONS[action]);
  if (!entry) throw new HttpRouteError("The current application task operation is unavailable", 409);
  const {generation: _generation, ...operation} = entry.identity;
  return {access, operation, surface};
}
