import type {IncomingMessage,ServerResponse} from "node:http";
import {z} from "zod";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE} from "#shared/applications";
import type {FreeApplicationContext} from "../../platform/applications/runtime/free_application_context.js";
import {matchRoutePath,HttpRouteError,readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import {requestStrictObject,requestJsonObjectSchema} from "../../http/request_schema.js";
import {requestHasApplicationToken} from "../../http/application_token_header.js";
import {requireRouteProjectAccess} from "../access/route_project_access.js";
import {nativeApplicationRouteAccess} from "./free_application_native_operations.js";
import {sendJson} from "../../http/http.js";
const callSchema=requestStrictObject({alias:z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u),input:requestJsonObjectSchema});
export async function handleFreeApplicationConnectorReadRoutes(request:IncomingMessage,response:ServerResponse,url:URL,context:FreeApplicationContext){
 const catalog=matchRoutePath(url,"/api/free-apps/:resourceId/connector-read-operations/catalog"),call=matchRoutePath(url,"/api/free-apps/:resourceId/connector-read-operations/call"),route=catalog??call;
 if(!route)return false;
 if(requestHasApplicationToken(request))throw new HttpRouteError("Connector aliases require the original verified session.",403);
 if(request.method!==(catalog?"GET":"POST"))throw new HttpRouteError("Connector read method not allowed.",405);
 const service=context.connectorReadConsumer;if(!service)throw new HttpRouteError("Published connector reads are unavailable.",503);
 const projectId=url.searchParams.get("projectId")??"",version=Number(url.searchParams.get("version")),artifactSha256=url.searchParams.get("artifactSha256")??"",published=Boolean(call||url.searchParams.has("version")||url.searchParams.has("artifactSha256"));
 const sourceResourceId=url.searchParams.get("sourceResourceId")??"",sourceId=url.searchParams.get("sourceId")??"";
 if(!projectId||published&&(!Number.isSafeInteger(version)||version<1||!/^[a-f0-9]{64}$/u.test(artifactSha256))||!published&&(!sourceResourceId||!sourceId)||published&&(sourceResourceId||sourceId))throw new HttpRouteError("An exact application publication or source authoring target is required.",400);
 const authorized=await requireRouteProjectAccess(request,{...context,scope:{projectId,resourceId:route.resourceId,resourceType:PLATFORM_FREE_APPLICATION_RESOURCE_TYPE},mode:published?"read":"write",area:"published application connector read"});
 const access=await nativeApplicationRouteAccess(request,context,authorized,projectId,route.resourceId,!published),controller=new AbortController(),abort=()=>controller.abort(new Error("Connector read disconnected.")),close=()=>{if(!response.writableEnded)abort();};
 request.once("aborted",abort);response.once("close",close);response.setHeader("Cache-Control","private, no-store");
 try{const scope={projectId,applicationResourceId:route.resourceId,version,artifactSha256,access,signal:controller.signal};
  if(request.method==="GET"&&catalog){const value=published?await service.publishedCatalog(scope):await service.catalog(access,{sourceResourceId,sourceId});controller.signal.throwIfAborted();sendJson(response,value);return true;}
  if(request.method==="POST"&&call){const input=await readJsonBodyWithLimitAndSchema(request,131072,callSchema),value=await service.call(scope,input);controller.signal.throwIfAborted();sendJson(response,value);return true;}
  throw new HttpRouteError("Connector read method not allowed.",405);
 }finally{request.off("aborted",abort);response.off("close",close);}
}
