import type {IncomingMessage,ServerResponse} from "node:http";
import {z} from "zod";
import type {FreeApplicationContext} from "../../platform/applications/runtime/free_application_context.js";
import {matchRoutePath,HttpRouteError,readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import {requestStrictObject,requestJsonObjectSchema} from "../../http/request_schema.js";
import {requestHasApplicationToken} from "../../http/application_token_header.js";
import {requireRouteProjectAccess} from "../access/route_project_access.js";
import {nativeApplicationRouteAccess} from "./free_application_native_operations.js";
import {sendJson} from "../../http/http.js";
const inputSchema=requestStrictObject({key:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,239}$/u),input:requestJsonObjectSchema});
const resultSchema=inputSchema.extend({result:requestJsonObjectSchema});
export async function handleFreeApplicationLogicRoutes(request:IncomingMessage,response:ServerResponse,url:URL,context:FreeApplicationContext){
 const call=matchRoutePath(url,"/api/free-apps/:resourceId/logic-operations/call"),catalog=matchRoutePath(url,"/api/free-apps/:resourceId/logic-operations/catalog"),resultRoute=matchRoutePath(url,"/api/free-apps/:resourceId/logic-operations/result"),route=call??catalog??resultRoute;if(!route)return false;
 if(requestHasApplicationToken(request))throw new HttpRouteError("Application computations require the original session without auxiliary SDK credentials.",403);
 if(request.method!==(catalog?"GET":"POST"))throw new HttpRouteError("Calculation method not allowed.",405);
 const service=context.logicConsumer;if(!service?.isReady())throw new HttpRouteError("Native application calculations are unavailable.",503);
 const projectId=url.searchParams.get("projectId")??"",version=Number(url.searchParams.get("version")),artifactSha256=url.searchParams.get("artifactSha256")??"";
 if(!projectId||!Number.isSafeInteger(version)||version<1||!/^[a-f0-9]{64}$/u.test(artifactSha256))throw new HttpRouteError("An exact application publication is required.",400);
 const authorized=await requireRouteProjectAccess(request,{...context,scope:{projectId,resourceId:route.resourceId,resourceType:"runtime-free-application"},mode:"read",area:"published application calculation"}),access=await nativeApplicationRouteAccess(request,context,authorized,projectId,route.resourceId,false);
 const controller=new AbortController(),abort=()=>controller.abort(new Error("Calculation request disconnected")),close=()=>{if(!response.writableEnded)abort();};request.once("aborted",abort);response.once("close",close);response.setHeader("Cache-Control","private, no-store");
 try{const scope={projectId,applicationResourceId:route.resourceId,version,artifactSha256,access,signal:controller.signal};
  if(request.method==="GET"&&catalog){sendJson(response,await service.publishedCatalog(scope));return true;}
  if(request.method==="POST"&&call){const input=await readJsonBodyWithLimitAndSchema(request,16384,inputSchema),result=await service.call(scope,input);controller.signal.throwIfAborted();sendJson(response,result);return true;}
  if(request.method==="POST"&&resultRoute){const body=await readJsonBodyWithLimitAndSchema(request,512*1024,resultSchema);await service.authorizeOutput(scope,{key:body.key,input:body.input},body.result);controller.signal.throwIfAborted();sendJson(response,body.result);return true;}
  throw new HttpRouteError("Calculation method not allowed.",405);
 }finally{request.off("aborted",abort);response.off("close",close);}
}
