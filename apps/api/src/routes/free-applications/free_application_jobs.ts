import type {IncomingMessage,ServerResponse} from "node:http";
import {z} from "zod";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE} from "#shared/applications";
import type {FreeApplicationRouteContext} from "../free_applications.js";
import {HttpRouteError,matchRoutePath,readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import {sendJson} from "../../http/http.js";
import {requireRouteProjectAccess} from "../access/route_project_access.js";
import {rejectApplicationTokenForUnsupportedRoute} from "../applications/application_restrictions.js";
import {freeApplicationJobRequestSchema,type FreeApplicationJobScope} from "../../platform/applications/jobs/free_application_job_contract.js";
import {getFreeApplicationTaskService,publicFreeApplicationJob} from "../../platform/applications/tasks/free_application_task_service.js";
import {freeApplicationTaskInvocation} from "./free_application_task_invocation.js";
export {startFreeApplicationTaskWorker} from "../../platform/applications/tasks/free_application_task_service.js";

export async function handleFreeApplicationJobRoutes(request:IncomingMessage,response:ServerResponse,url:URL,context:FreeApplicationRouteContext):Promise<boolean>{
  const collection=matchRoutePath(url,"/api/free-apps/:resourceId/task-jobs"),open=matchRoutePath(url,"/api/free-apps/:resourceId/task-jobs/:jobId/open"),retry=matchRoutePath(url,"/api/free-apps/:resourceId/task-jobs/:jobId/retry"),cancel=matchRoutePath(url,"/api/free-apps/:resourceId/task-jobs/:jobId/cancel"),route=collection??open??retry??cancel;
  if(!route)return false;
  rejectApplicationTokenForUnsupportedRoute(request,"Application task SDK publication authorization is unavailable");
  response.setHeader("Cache-Control","private, no-store");
  if(!(collection&&["GET","POST"].includes(request.method??""))&&!((open||retry||cancel)&&request.method==="POST"))throw new HttpRouteError("application task method not allowed",405);
  const access=await requireRouteProjectAccess(request,{...context,scope:{projectId:url.searchParams.get("projectId")??undefined,resourceId:route.resourceId,resourceType:PLATFORM_FREE_APPLICATION_RESOURCE_TYPE},mode:request.method==="GET"||open?"read":"write",area:"free application tasks"});
  if(access.principalSource==="function_runtime")throw new HttpRouteError("Application tasks require a primary platform identity until durable Function delegation is available",403);
  const version=Number(url.searchParams.get("version"));
  if(!Number.isSafeInteger(version)||version<1)throw new HttpRouteError("application publication changed; reload the application",409);
  const scope:FreeApplicationJobScope={organizationId:access.organizationId,spaceId:access.spaceId,actor:access.actor!,projectId:access.resource!.projectId,applicationResourceId:access.resource!.resourceId};
  const service=getFreeApplicationTaskService(context),pin={expectedApplicationVersion:version};
  const invocation=await freeApplicationTaskInvocation(request,context,scope,collection?(request.method==="GET"?"list":"submit"):open?"results":retry?"retry":"cancel");
  if(collection&&request.method==="GET"){sendJson(response,{jobs:(await service.list(scope,pin,invocation)).map(publicFreeApplicationJob)});return true;}
  if(open&&request.method==="POST"){await readJsonBodyWithLimitAndSchema(request,1024,z.object({}).strict());const result=await service.open(scope,pin,open.jobId,invocation);sendJson(response,{job:publicFreeApplicationJob(result.job),results:result.results});return true;}
  if((retry||cancel)&&request.method==="POST"){await readJsonBodyWithLimitAndSchema(request,1024,z.object({}).strict());const job=retry?await service.retry(scope,pin,retry.jobId,invocation):await service.cancel(scope,pin,cancel!.jobId,invocation);sendJson(response,{job:publicFreeApplicationJob(job)},202);return true;}
  if(collection&&request.method==="POST"){
  const body=await readJsonBodyWithLimitAndSchema(request,16*1024,freeApplicationJobRequestSchema);
  sendJson(response,{job:publicFreeApplicationJob(await service.submit(scope,pin,body,invocation))},202);return true;
  }
  return false;
}
