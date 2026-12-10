import type {IncomingMessage} from "node:http";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import {mcpToolDefinitionFromSurface} from "#shared/mcp-protocol";
import type {McpRouteContext} from "../mcp/mcp_context.js";
import {requireRouteSessionUser} from "../route_auth.js";
import {requireRouteProjectAccess} from "../access/route_project_access.js";
import {routeObjectSetAccessRequest} from "../access/route_object_set_principal.js";
import {projectContextFiltersFromUrl} from "../../platform/projects/access/project_context_filtering.js";
import {requestHasApplicationToken} from "../applications/application_restrictions.js";
import {hasMcpOAuthRequest,hasMcpFullAccountRequest,authorizeMcpOAuthOperation} from "../mcp_oauth_access.js";
import {bindToolRouteModelAccess} from "./tool_model_access.js";
import {HttpRouteError} from "../../http/route_helpers.js";
import {platformMcpOperationSurface} from "../../platform/mcp/platform_mcp_projection.js";
import type {PlatformMcpTasksExchange} from "../../platform/mcp/tasks/platform_mcp_tasks_protocol.js";

/** Request-owned original credential: public task IDs never establish identity or target scope. */
export function authorizedMcpTasksExchange(request:IncomingMessage,url:URL,context:McpRouteContext):PlatformMcpTasksExchange|undefined {
  if(!context.mcpTasks||!context.tools?.operations||!context.auth||requestHasApplicationToken(request)||hasMcpOAuthRequest(request)&&!hasMcpFullAccountRequest(request))return undefined;
  const filters=projectContextFiltersFromUrl(url);
  if(!filters.projectId)return undefined;
  const forbidden=():never=>{throw new HttpRouteError("Native Tasks require their original primary credential and current project authority",403);};
  async function authorize(mode:"read"|"write",signal?:AbortSignal) {
    signal?.throwIfAborted();
    if(requestHasApplicationToken(request)||hasMcpOAuthRequest(request)&&!hasMcpFullAccountRequest(request))return forbidden();
    const session=await requireRouteSessionUser(request,context.auth);
    if(!["verified_session","api_key","mcp_oauth"].includes(session.principal?.source??""))return forbidden();
    await requireRouteProjectAccess(request,{auth:context.auth,projects:context.projects,scope:filters,mode,area:"native MCP Tasks"});
    signal?.throwIfAborted();return session;
  }
  async function currentAccess(signal?:AbortSignal,mode:"read"|"write"="read"):Promise<PlatformObjectSetAccessRequest> {
    const session=await authorize(mode,signal),access=await routeObjectSetAccessRequest(request,url,mode==="write"?"use":"read",context);
    if(access.principal?.id!==session.user.userId||!["verified_session","api_key","mcp_oauth"].includes(access.principal.source??""))return forbidden();
    bindToolRouteModelAccess(request,context.auth,session,access,async()=>{await authorize(mode,signal);});
    signal?.throwIfAborted();return access;
  }
  return context.mcpTasks.exchange({
    refreshAccess:currentAccess,
    authorizeOperation:async(identity,input,access,signal)=>{
      await authorize(input===undefined?"read":"write",signal);
      await authorizeMcpOAuthOperation(request,identity,input,url);
      context.tools!.operations!.assertTaskContract(identity,access,"mcp");
       await context.tools!.operations!.authorizeTaskScope(identity,access,{surface:"mcp",signal});
      signal?.throwIfAborted();
    },
    toolOutputSchema:async(name,access,signal)=>{
      await authorize("write",signal);
      const registry=context.tools!.operations!,entry=registry.listTaskContracts(access,"mcp").find(value=>value.identity.apiName===name&&(value.canAdmit||value.canRecover));
      if(!entry)return forbidden();
      await registry.authorizeTaskScope(entry.identity,access,{surface:"mcp",signal});
      const tool=platformMcpOperationSurface(entry,access);
      await authorize("write",signal);registry.assertTaskContract(entry.identity,access,"mcp");signal?.throwIfAborted();
      return mcpToolDefinitionFromSurface(tool).outputSchema;
    }
  });
}
