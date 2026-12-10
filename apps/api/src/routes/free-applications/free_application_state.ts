import type {IncomingMessage,ServerResponse} from "node:http";
import {z} from "zod";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE,assertFreeApplicationStateKey,assertFreeApplicationStateValue,type FreeApplicationStateScope} from "#shared/applications";
import type {FreeApplicationRouteContext} from "../free_applications.js";
import {persistenceNamespace} from "../../core/persistence/platform_persistence_helpers.js";
import {HttpRouteError,matchRoutePath,readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import {sendJson} from "../../http/http.js";
import {requireRouteProjectAccess} from "../access/route_project_access.js";
import {freeApplicationPublication,resolveFreeApplicationBridge} from "../../platform/applications/publication/free_application_publication.js";
import {createFreeApplicationStateStore} from "../../platform/applications/runtime/free_application_state.js";
export async function handleFreeApplicationStateRoutes(request:IncomingMessage,response:ServerResponse,url:URL,context:FreeApplicationRouteContext):Promise<boolean>{
  const route=matchRoutePath(url,"/api/free-apps/:resourceId/state/:key");if(!route)return false;
  if(!["GET","POST"].includes(request.method??""))throw new HttpRouteError("application state method not allowed",405);
  const access=await requireRouteProjectAccess(request,{...context,scope:{projectId:url.searchParams.get("projectId")??undefined,resourceId:route.resourceId,resourceType:PLATFORM_FREE_APPLICATION_RESOURCE_TYPE},mode:request.method==="GET"?"read":"write",area:"free application state"});
  const resource=access.resource!,publication=freeApplicationPublication(resource);
  if(resource.status!=="active"||!publication||url.searchParams.get("version")!==String(publication.version))throw new HttpRouteError("application publication changed; reload the application",409);
  await resolveFreeApplicationBridge({projects:context.projects!,agents:context.agents,projectId:resource.projectId,access:access.accessOptions,bridge:publication.bridge});
  try{assertFreeApplicationStateKey(route.key);}catch{throw new HttpRouteError("invalid application state key",400);}
  if(!context.auth?.resolveObjectSecurityPrincipal)throw new HttpRouteError("application state actor authorization is unavailable",503);
  const principal=await context.auth.resolveObjectSecurityPrincipal(access.actor!,{organizationId:access.organizationId,spaceId:access.spaceId});
  if(!principal||principal.id!==access.actor)throw new HttpRouteError("application state actor is unavailable",403);
  if(!context.persistence)throw new HttpRouteError("durable application state is unavailable",503);
  const scope:FreeApplicationStateScope={organizationId:access.organizationId,spaceId:access.spaceId,actor:access.actor!,projectId:resource.projectId,applicationResourceId:resource.resourceId};
  const state=createFreeApplicationStateStore({persistence:context.persistence,namespace:persistenceNamespace(context.persistenceNamespace)});
  response.setHeader("Cache-Control","private, no-store");
  if(request.method==="GET"){sendJson(response,await state.load(scope,route.key));return true;}
  const body=await readJsonBodyWithLimitAndSchema(request,52*1024,z.object({expectedRevision:z.number().int().nonnegative(),value:z.unknown()}).strict());
  try{assertFreeApplicationStateValue(body.value);}catch{throw new HttpRouteError("invalid or oversized application state value",413);}
  sendJson(response,await state.save(scope,{key:route.key,expectedRevision:body.expectedRevision,value:body.value}));return true;
}
