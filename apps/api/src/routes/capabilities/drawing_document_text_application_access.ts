import type {IncomingMessage} from "node:http";
import type {ToolResultRecord} from "#shared";
import type {PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import type {PlatformAgentStudioService} from "../../platform/agents/platform_agent_contract.js";
import type {RouteProjectAccessResult} from "../access/route_project_access.js";
import type {DrawingDocumentTextApplicationAuthority} from "../../presets/core/platform_core_runtime_drawing_document_text_source.js";
import {HttpRouteError} from "../../http/route_helpers.js";
import {freeApplicationPublication} from "../../platform/applications/publication/free_application_publication.js";
import {bindVerifiedAgentObjectAccess} from "../../platform/agents/access/platform_agent_object_access.js";
import {restrictDrawingDocumentApplicationScope} from "../../presets/core/drawing_document_application_scope.js";

export type DrawingDocumentTextApplicationReadContext = {
  auth?: PlatformAuthService; projects?: PlatformProjectService;
  agents?: Pick<PlatformAgentStudioService, "getPublishedApp">;
};
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const id=(value:unknown):value is string=>typeof value==="string"&&value.length>0&&value.length<=200&&value.trim()===value;
const unavailable=()=>new HttpRouteError("The native text result's current application authority is unavailable.",404);

/** Current read grants may authorize older immutable App provenance; this never rewrites a stored version or artifact seal. */
export async function resolveCurrentDrawingDocumentTextApplicationAuthority(_request:IncomingMessage,
  context:DrawingDocumentTextApplicationReadContext,record:ToolResultRecord,access:RouteProjectAccessResult
):Promise<DrawingDocumentTextApplicationAuthority|null>{
  const input=object(record.input),binding=object(input.applicationBinding);
  if(input.applicationBinding===undefined)return null;
  if(!id(record.projectId)||!id(record.resourceId)||record.resourceType!=="runtime-agent"
    ||!id(binding.resourceId)||!Number.isSafeInteger(binding.version)||Number(binding.version)<1
    ||!id(input.agentId)||!id(access.actor)||input.actor!==access.actor||access.principal.id!==access.actor)
    throw unavailable();
  if(!context.projects?.getResource||!context.agents?.getPublishedApp||!context.auth?.resolveObjectSecurityPrincipal)
    throw new HttpRouteError("Native text publication reauthorization services are unavailable.",503);
  const resource=(await context.projects.getResource(record.projectId,binding.resourceId,access.accessOptions)).resource;
  const publication=resource&&freeApplicationPublication(resource);
  if(!resource||resource.status!=="active"||resource.projectId!==record.projectId||resource.resourceId!==binding.resourceId
    ||resource.resourceType!=="runtime-free-application"||!publication
    ||publication.bridge?.agent?.agentId!==input.agentId||publication.bridge.agent.resourceId!==record.resourceId)
    throw unavailable();
  // Only this route's fresh authenticated principal/tenant and the independently
  // loaded current publication enter the private server access symbol.
  const current=bindVerifiedAgentObjectAccess({projectId:record.projectId,resourceId:record.resourceId,resourceType:"runtime-agent",
    actor:access.actor,agentId:input.agentId,applicationBinding:{resourceId:resource.resourceId,version:publication.version}},
    {projectId:record.projectId,organizationId:access.organizationId,spaceId:access.spaceId,mode:"read",principal:access.principal});
  const scope=await restrictDrawingDocumentApplicationScope(current,{projects:()=>context.projects,
    agents:()=>context.agents,auth:()=>context.auth},async()=>{throw unavailable();});
  await scope.revalidate();
  if(!scope.application||!scope.allowedResourceIds)throw unavailable();
  return {...scope.application,sourceResourceIds:[...scope.allowedResourceIds]};
}
