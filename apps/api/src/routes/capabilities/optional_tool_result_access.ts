import type {IncomingMessage} from "node:http";
import type {ToolResultRecord} from "#shared";
import type {PlatformToolSourceAuthorityServices} from "../../core/runtime/platform_runtime_tool_provider.js";
import {HttpRouteError} from "../../http/route_helpers.js";
import {optionalToolResultSourceAuthority} from "../../platform/applications/capabilities/optional_tool_result_source_authority.js";
import {ToolResultSourceAccessError} from "../../platform/applications/capabilities/tool_result_source_authority.js";
import {requireRouteSessionUser, routeSessionTenantScope} from "../route_auth.js";

export async function requireOptionalToolResultSourceAccess(request: IncomingMessage, context: PlatformToolSourceAuthorityServices,
  record: ToolResultRecord): Promise<void> {
  try {
    const authority = optionalToolResultSourceAuthority(context, record.tool.name);
    if (!authority) return;
    const provenance = authority.inspect(context, record);
    const session = await requireRouteSessionUser(request, context.auth);
    await authority.authorize(context, record, {
      actor: session.user.userId, ...routeSessionTenantScope(session), projectId: record.projectId ?? "",
      applicationResourceId: provenance.applicationResourceId
    });
  } catch (error) {
    if (error instanceof ToolResultSourceAccessError) throw new HttpRouteError(error.message, error.status);
    throw error;
  }
}
