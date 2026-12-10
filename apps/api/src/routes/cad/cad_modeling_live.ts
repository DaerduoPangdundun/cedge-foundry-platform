import type {IncomingMessage,ServerResponse} from "node:http";
import {once} from "node:events";
import {setTimeout as delay} from "node:timers/promises";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import type {PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import type {PlatformOperationContext} from "../../platform/operations/platform_operation_registry.js";
import {PlatformOperationError} from "../../platform/operations/platform_operation_registry.js";
import {cadModelingLiveStore} from "../../platform/cad/modeling/cad_modeling_live.js";
import {cadTimingRoot,cadTimingSpan} from "../../platform/cad/cad_timing.js";
import {createRouteAipModelAccess} from "../../http/route_aip_model_access.js";
import {bindPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";
import {resolvePlatformOperationProjectAuthority} from "../../platform/operations/platform_operation_project_authority.js";
import {HttpRouteError,routeErrorStatus,sendRouteError} from "../../http/route_helpers.js";
import {logPlatformHttpError} from "../../http/platform_http_observability.js";
import {sendJson} from "../../http/http.js";
import {requireRouteSessionUser,routeSessionTenantScope} from "../route_auth.js";
import {rejectApplicationTokenForUnsupportedRoute} from "../applications/application_restrictions.js";

export interface CadModelingLiveRouteContext {auth?:PlatformAuthService;projects?:PlatformProjectService;liveOwner?:object}
const streams=new WeakMap<object,{total:number;bySession:Map<string,number>}>();
const sequence=(value:string|null|undefined)=>{
  if(value===null||value===undefined)return undefined;
  if(!/^\d{1,12}$/u.test(value)||!Number.isSafeInteger(Number(value)))throw new HttpRouteError("Invalid live-view sequence.",400);
  return Number(value);
};

/** A live-view link is a locator. Every delivery uses a fresh primary session,
 * its current project/file ACL, and the creating MCP operation's live authority. */
export async function handleCadModelingLiveRoutes(request:IncomingMessage,response:ServerResponse,url:URL,services:CadModelingLiveRouteContext):Promise<boolean>{
  if(!url.pathname.startsWith("/api/cad/modeling/live/"))return false;
  response.setHeader("Cache-Control","no-store");
  const cancelled=new AbortController(),signal=cancelled.signal;
  const disconnected=()=>cancelled.abort();response.once("close",disconnected);
  let releaseStream:(()=>void)|undefined;
  try{
    rejectApplicationTokenForUnsupportedRoute(request);
    const session=await requireRouteSessionUser(request,services.auth);
    if(session.principal?.source!=="verified_session")throw new HttpRouteError("A primary platform session is required to view live CAD.",403);
    if(request.method!=="GET"){response.setHeader("Allow","GET");throw new HttpRouteError("method not allowed",405);}
    const match=/^\/api\/cad\/modeling\/live\/([a-f0-9-]{36})(\/events)?$/u.exec(url.pathname);
    if(!match)throw new HttpRouteError("Invalid live modeling view.",400);
    for(const key of url.searchParams.keys())if(!["projectId","afterSequence"].includes(key)||url.searchParams.getAll(key).length!==1)
      throw new HttpRouteError("Live CAD requires one exact project scope.",400);
    const projectId=url.searchParams.get("projectId"),id=match[1]!;
    if(!projectId||projectId.length>320)throw new HttpRouteError("Live CAD requires projectId.",400);
    let cursor=sequence(url.searchParams.get("afterSequence"));
    const eventCursor=sequence(typeof request.headers["last-event-id"]==="string"?request.headers["last-event-id"]:undefined);
    if(eventCursor!==undefined)cursor=Math.max(cursor??0,eventCursor);
    if(!services.liveOwner)throw new HttpRouteError("CAD live views are unavailable.",503);
    const live=cadModelingLiveStore(services.liveOwner),scope=live.getScope(id),tenant=routeSessionTenantScope(session);
    if(!scope||scope.actor!==session.user.userId||scope.organizationId!==tenant.organizationId||scope.spaceId!==tenant.spaceId||scope.projectId!==projectId)
      throw new HttpRouteError("Live CAD view is unavailable.",404);
    const original=createRouteAipModelAccess(request,services.auth!,session);
    const viewer={...tenant,actor:session.user.userId,projectId,...(scope.resourceId?{resourceId:scope.resourceId,resourceType:scope.resourceType}:{})};
    const assertViewer=async()=>{
      signal.throwIfAborted();
      const principal=await cadTimingSpan("live.viewer.principal",()=>original.resolvePrincipal(viewer.actor,tenant));
      if(!principal)throw new HttpRouteError("Live CAD viewer authority is unavailable.",403);
      const access={...tenant,projectId,...(scope.resourceId?{resourceId:scope.resourceId,resourceType:scope.resourceType}:{}),principal,mode:"read" as const};
      bindPlatformModelAccessContext(access,original);
      const context:PlatformOperationContext={...tenant,actor:viewer.actor,access,signal,surface:"http"};
      await cadTimingSpan("live.viewer.projectAcl",()=>resolvePlatformOperationProjectAuthority({projects:()=>services.projects,auth:()=>services.auth},context,
        {mode:"read",requireResource:Boolean(scope.resourceId),requireActiveResource:true,resourceTypes:["upload-files"],allowedPrincipalSources:["verified_session"]}));
      signal.throwIfAborted();
    };
    const read=async(includeModel:boolean)=>cadTimingRoot("live.read",async()=>{
      await assertViewer();const value=await cadTimingSpan("live.originalRead",()=>live.read(id,viewer,cursor,includeModel));await assertViewer();return value;
    });
    if(!match[2]){sendJson(response,await read(true));return true;}
    let budget=streams.get(services.liveOwner);
    if(!budget){budget={total:0,bySession:new Map()};streams.set(services.liveOwner,budget);}
    if(budget.total>=32||(budget.bySession.get(id)??0)>=4)throw new HttpRouteError("Live CAD viewer capacity reached; retry after closing another view.",429);
    budget.total++;budget.bySession.set(id,(budget.bySession.get(id)??0)+1);
    releaseStream=()=>{budget!.total--;const count=(budget!.bySession.get(id)??1)-1;if(count)budget!.bySession.set(id,count);else budget!.bySession.delete(id);};
    const first=await read(false);
    response.writeHead(200,{"Content-Type":"text/event-stream; charset=utf-8","X-Accel-Buffering":"no","X-Content-Type-Options":"nosniff"});
    const write=async(text:string)=>{if(!response.write(text))await once(response,"drain",{signal});};
    const deliver=async(value:typeof first)=>{
      const next=value.session.sequence;
      if(next!==cursor){await write(`id: ${next}\nevent: update\ndata: ${JSON.stringify(value)}\n\n`);cursor=next;}
      else await write(": authorized-heartbeat\n\n");
    };
    await deliver(first);
    const until=Date.now()+30000;
    while(!signal.aborted&&Date.now()<until){await delay(1000,undefined,{signal});await deliver(await read(false));}
    if(!response.destroyed)response.end();
  }catch(error){
    if(!response.destroyed&&!response.writableEnded){
      if(response.headersSent){
        const status=routeErrorStatus(error);
        if(status>=500&&!signal.aborted)logPlatformHttpError(error,{surface:"cad_modeling_live"});
        response.end(`event: unavailable\ndata: ${JSON.stringify({status,message:"Live CAD authority or service is unavailable. Reopen the current authorized link."})}\n\n`);
      }else if(error instanceof PlatformOperationError)sendJson(response,{ok:false,error:error.code,message:error.message},error.status);
      else sendRouteError(response,error);
    }
  }finally{releaseStream?.();response.off("close",disconnected);}
  return true;
}
