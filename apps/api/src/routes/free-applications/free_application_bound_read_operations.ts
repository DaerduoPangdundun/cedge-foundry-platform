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
export async function handleFreeApplicationBoundReadRoutes(request:IncomingMessage,response:ServerResponse,url:URL,context:FreeApplicationContext){
 const catalog=matchRoutePath(url,"/api/free-apps/:resourceId/read-operations/catalog"),call=matchRoutePath(url,"/api/free-apps/:resourceId/read-operations/call"),route=catalog??call;
 if(!route)return false;
 if(requestHasApplicationToken(request))throw new HttpRouteError("Read aliases require the original verified session.",403);
 if(request.method!==(catalog?"GET":"POST"))throw new HttpRouteError("Read method not allowed.",405);
 const service=context.readConsumer;if(!service)throw new HttpRouteError("Published read consumer is unavailable.",503);
 const projectId=url.searchParams.get("projectId")??"",version=Number(url.searchParams.get("version")),artifactSha256=url.searchParams.get("artifactSha256")??"",published=Boolean(call||url.searchParams.has("version")||url.searchParams.has("artifactSha256"));
 if(!projectId||published&&(!Number.isSafeInteger(version)||version<1||!/^[a-f0-9]{64}$/u.test(artifactSha256)))throw new HttpRouteError("An exact application publication is required.",400);
 const authorized=await requireRouteProjectAccess(request,{...context,scope:{projectId,resourceId:route.resourceId,resourceType:PLATFORM_FREE_APPLICATION_RESOURCE_TYPE},mode:published?"read":"write",area:"published application read"});
 const access=await nativeApplicationRouteAccess(request,context,authorized,projectId,route.resourceId,!published),controller=new AbortController(),abort=()=>controller.abort(new Error("Read request disconnected.")),close=()=>{if(!response.writableEnded)abort();};
 request.once("aborted",abort);response.once("close",close);response.setHeader("Cache-Control","private, no-store");
 try{const scope={projectId,applicationResourceId:route.resourceId,version,artifactSha256,access,signal:controller.signal};
  if(request.method==="GET"&&catalog){
   const result=published?await service.publishedCatalog(scope):await service.catalog(access,{sourceResourceId:url.searchParams.get("sourceResourceId")??""});
   controller.signal.throwIfAborted();sendJson(response,result);return true;
  }
  if(request.method==="POST"&&call){
   const input=await readJsonBodyWithLimitAndSchema(request,131072,callSchema),result=await service.call(scope,input);
   controller.signal.throwIfAborted();sendJson(response,result);return true;
  }
  throw new HttpRouteError("Read method not allowed.",405);
 }finally{request.off("aborted",abort);response.off("close",close);}
}
