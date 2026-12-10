import type {IncomingMessage} from "node:http";
import type {ToolResultRecord} from "#shared";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import type {PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import {HttpRouteError} from "../../http/route_helpers.js";
import {requireRouteSessionUser, routeSessionTenantScope} from "../route_auth.js";
import {authorizeToolResultProjectFileSourceAccess, assertToolResultProjectFileSourceServices, ToolResultSourceAccessError,
  type ToolResultProjectFileSource} from "../../platform/applications/capabilities/tool_result_source_authority.js";
export type {ToolResultProjectFileSource} from "../../platform/applications/capabilities/tool_result_source_authority.js";
export type ToolResultSourceAccessContext = {auth?: PlatformAuthService; projects?: PlatformProjectService};
/** HTTP supplies the verified identity; current grants and source seals are resolved by the domain guard. */
export async function requireToolResultProjectFileSourceAccess(request: IncomingMessage,
  context: ToolResultSourceAccessContext, record: ToolResultRecord, sources: ToolResultProjectFileSource[],
  options: {allowedResourceIds?: readonly string[]} = {}) {
  try {
    assertToolResultProjectFileSourceServices(context, record, sources);
    const session = await requireRouteSessionUser(request, context.auth);
    return await authorizeToolResultProjectFileSourceAccess(context,
      {actor: session.user.userId, ...routeSessionTenantScope(session)}, record, sources, options);
  } catch (error) {
    if (error instanceof ToolResultSourceAccessError) throw new HttpRouteError(error.message, error.status);
    throw error;
  }
}
