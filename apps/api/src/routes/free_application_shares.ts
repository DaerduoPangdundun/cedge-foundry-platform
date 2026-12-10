import {randomBytes,randomUUID,createHash} from "node:crypto";
import type {IncomingMessage,ServerResponse} from "node:http";
import {z} from "zod";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE} from "#shared/applications";
import type {FreeApplicationRouteContext} from "./free_applications.js";
import type {ApplicationResultShareLease} from "../core/persistence/platform_application_result_share_persistence.js";
import {persistenceNamespace} from "../core/persistence/platform_persistence_helpers.js";
import {requireRouteProjectAccess} from "./access/route_project_access.js";
import {matchRoutePath,readJsonBodyWithLimitAndSchema,HttpRouteError} from "../http/route_helpers.js";
import {sendJson} from "../http/http.js";
import {createInMemoryPlatformRateLimitService,type PlatformRateLimitService} from "../core/limits/platform_rate_limit.js";
import {applicationResultShareTokenHash,createApplicationResultShareToken,verifyApplicationResultShareToken,applicationResultShareTokenMatches} from "../platform/applications/sharing/application_result_share_access.js";
import {FREE_APPLICATION_SHARE_CAPABILITY,loadFreeApplicationShareAuthority,unavailablePublicApplication} from "../platform/applications/sharing/free_application_share_authority.js";
import {executePublicApplicationRequest,type PublicApplicationSession} from "../http/free_application_share_gateway.js";
import {freeApplicationFrameContentSecurityPolicy} from "../platform/applications/publication/free_application_build.js";

type Context=FreeApplicationRouteContext&{rateLimits?:PlatformRateLimitService;secret?:string;now?:()=>number};
type Session=PublicApplicationSession&{lease:ApplicationResultShareLease};
const createSchema=z.object({title:z.string().trim().min(1).max(120),expiresAt:z.string().datetime()}).strict();
const openSchema=z.object({token:z.string().min(1).max(2048)}).strict();
const requestSchema=z.object({method:z.enum(["GET","POST","PUT","DELETE"]),path:z.string().min(1).max(4096),body:z.unknown().optional()}).strict();
const summary=(lease:ApplicationResultShareLease)=>({shareId:lease.shareId,title:lease.title,createdAt:lease.createdAt,expiresAt:lease.expiresAt,
  ...(lease.revokedAt?{revokedAt:lease.revokedAt}:{})});

export function createFreeApplicationSharingHandler(context:Context){
  const sessions=new Map<string,Session>(),now=context.now??Date.now;
  const limits=context.rateLimits??createInMemoryPlatformRateLimitService({maxEntries:5000});
  const namespace=persistenceNamespace(context.persistenceNamespace);
  async function rate(response:ServerResponse,key:string,limit:number){
    const result=await limits.consume(`public-free-app:${key}`,{limit,windowSeconds:60});
    if(!result.allowed){response.setHeader("Retry-After",String(result.retryAfterSeconds));throw new HttpRouteError("Too many shared application requests. Try again shortly.",429);}
  }
  async function authorize(session:Session){
    if(session.expiresAt<=now())throw unavailablePublicApplication();
    const fresh=await context.persistence!.applicationResultShares!.getLease(namespace,session.lease.scope,session.shareId);
    if(!fresh||fresh.revokedAt||Date.parse(fresh.expiresAt)<=now()||fresh.tokenSha256!==session.lease.tokenSha256)throw unavailablePublicApplication();
    return loadFreeApplicationShareAuthority(context,fresh.scope,fresh,false);
  }
  return async(request:IncomingMessage,response:ServerResponse,url:URL):Promise<boolean>=>{
    const collection=matchRoutePath(url,"/api/free-apps/:resourceId/application-shares"),revoke=matchRoutePath(url,"/api/free-apps/:resourceId/application-shares/:shareId/revoke");
    const open=matchRoutePath(url,"/api/public/application-shares/:shareId/open"),rpc=matchRoutePath(url,"/api/public/application-shares/:shareId/request"),artifact=matchRoutePath(url,"/api/public/application-shares/:shareId/artifact");
    const image=matchRoutePath(url,"/api/public/application-shares/:shareId/artifacts/:resultId/:index");
    const route=collection??revoke??open??rpc??artifact??image;if(!route)return false;
    response.setHeader("Cache-Control","no-store, max-age=0");response.setHeader("Referrer-Policy","no-referrer");
    response.setHeader("X-Content-Type-Options","nosniff");response.setHeader("Cross-Origin-Resource-Policy","same-origin");
    if(!(collection&&["GET","POST"].includes(request.method??""))&&!((artifact||image)&&request.method==="GET")
      &&!((revoke||open||rpc)&&request.method==="POST"))throw new HttpRouteError("Application share method not allowed.",405);
    const store=context.persistence?.applicationResultShares;if(!store)throw new HttpRouteError("Durable application sharing is unavailable.",503);
    if(open&&request.method==="POST"){
      await rate(response,`open:${request.socket?.remoteAddress??"unknown"}`,20);
      const body=await readJsonBodyWithLimitAndSchema(request,4096,openSchema);
      const locator=verifyApplicationResultShareToken(body.token,open.shareId,context.secret);
      if(!locator||locator.namespace!==namespace)throw unavailablePublicApplication();
      const lease=await store.getLease(namespace,locator,open.shareId);
      if(!lease||lease.capability!==FREE_APPLICATION_SHARE_CAPABILITY||lease.revokedAt||Date.parse(lease.expiresAt)<=now()
        ||!applicationResultShareTokenMatches(body.token,lease.tokenSha256))throw unavailablePublicApplication();
      const authority=await loadFreeApplicationShareAuthority(context,lease.scope,lease);
      for(const [key,value] of sessions)if(value.expiresAt<=now())sessions.delete(key);
      const cookie=/\bfapp_guest=([A-Za-z0-9_-]{43})(?:;|$)/u.exec(request.headers.cookie??"")?.[1];
      let session=cookie?sessions.get(cookie):undefined;
      if(!session||session.shareId!==lease.shareId||session.lease.tokenSha256!==lease.tokenSha256){
        if(sessions.size>=500)throw new HttpRouteError("Shared application capacity reached. Try again shortly.",429);
        const token=randomBytes(32).toString("base64url"),visitorId=randomUUID();
        session={token,visitorId,shareId:lease.shareId,lease,expiresAt:Math.min(now()+30*60*1000,Date.parse(lease.expiresAt)),
          namespace:`pub-app:${createHash("sha256").update(namespace).digest("hex").slice(0,16)}:${lease.shareId}:${visitorId}`,resultIds:new Set()};
        sessions.set(token,session);
      }
      const secure=(request.socket as typeof request.socket&{encrypted?:boolean}).encrypted||request.headers["x-forwarded-proto"]==="https";
      response.setHeader("Set-Cookie",`fapp_guest=${session.token}; Path=/api/public/application-shares/${lease.shareId}; HttpOnly; SameSite=Strict; Max-Age=${Math.max(0,Math.floor((session.expiresAt-now())/1000))}${secure?"; Secure":""}`);
      sendJson(response,{ok:true,kind:"public_free_application",share:summary(lease),launch:authority.launch,
        artifact:{version:authority.publication.version,sha256:authority.publication.artifact.sha256,html:authority.html},
        sessionToken:session.token,sessionExpiresAt:new Date(session.expiresAt).toISOString(),frameUrl:`/api/public/application-shares/${lease.shareId}/artifact`});return true;
    }
    if(rpc||artifact||image){
      // RPC requires an explicit bearer header. Cookies authorize iframe HTML
      // only, so a cross-site form cannot execute tools using ambient cookies.
      const token=rpc?/^Bearer ([A-Za-z0-9_-]{43})$/u.exec(request.headers.authorization??"")?.[1]
        :/\bfapp_guest=([A-Za-z0-9_-]{43})(?:;|$)/u.exec(request.headers.cookie??"")?.[1];
      const session=token?sessions.get(token):undefined;
      if(!session||session.shareId!==route.shareId)throw unavailablePublicApplication();
      await rate(response,`session:${session.token}`,60);
      const authority=await authorize(session);
      if(image&&request.method==="GET"){
        if(!/^\d{1,4}$/u.test(image.index)||!authority.bridge.agent)throw unavailablePublicApplication();
        const query=new URLSearchParams({projectId:authority.resource.projectId,resourceId:authority.bridge.agent.resourceId,resourceType:"runtime-agent"});
        const result=await executePublicApplicationRequest({request,context,session,authority,authorize:()=>authorize(session),method:"GET",
          path:`/api/tool-results/${encodeURIComponent(image.resultId)}/artifacts/${image.index}?${query}`});
        response.statusCode=result.status;response.setHeader("Content-Type",result.headers["content-type"]);
        for(const key of ["content-length","x-content-sha256"]){const value=result.headers[key];if(value!==undefined)response.setHeader(key,value);}
        response.setHeader("Content-Security-Policy","default-src 'none'; sandbox; frame-ancestors 'none'");
        if(!result.headers["content-type"].startsWith("image/"))response.setHeader("Content-Disposition","attachment");
        response.end(Buffer.from(result.body,"base64"));return true;
      }
      if(artifact&&request.method==="GET"){const code=await loadFreeApplicationShareAuthority(context,session.lease.scope,session.lease);await authorize(session);
        response.setHeader("Content-Type","text/html; charset=utf-8");response.setHeader("X-Frame-Options","SAMEORIGIN");
        response.setHeader("Content-Security-Policy",freeApplicationFrameContentSecurityPolicy(code.html));
        response.setHeader("X-Content-Sha256",authority.publication.artifact.sha256);response.end(code.html);return true;}
      if(rpc&&request.method==="POST"){
      const body=await readJsonBodyWithLimitAndSchema(request,300*1024,requestSchema);
      const result=await executePublicApplicationRequest({request,context,session,authority,authorize:()=>authorize(session),beforeRun:async()=>{
        const quota=await limits.consume(`public-free-app:execute:${session.shareId}`,{limit:20,windowSeconds:60});
        if(!quota.allowed)throw new HttpRouteError("Shared application execution rate exceeded. Try again shortly.",429);
      },...body});
      sendJson(response,result);return true;
      }
    }
    const owner=collection??revoke!;
    const access=await requireRouteProjectAccess(request,{...context,scope:{projectId:url.searchParams.get("projectId")??undefined,
      resourceId:owner.resourceId,resourceType:PLATFORM_FREE_APPLICATION_RESOURCE_TYPE},mode:"write",area:"application sharing"});
    const scope={organizationId:access.organizationId,spaceId:access.spaceId,projectId:access.resource!.projectId,applicationResourceId:owner.resourceId,actor:access.actor!};
    if(revoke&&request.method==="POST"){await readJsonBodyWithLimitAndSchema(request,1024,z.object({}).strict());
      const lease=await store.getLease(namespace,scope,revoke.shareId);
      if(lease?.capability!==FREE_APPLICATION_SHARE_CAPABILITY||!await store.revokeLease(namespace,scope,revoke.shareId,new Date(now()).toISOString()))throw unavailablePublicApplication();
      sendJson(response,{shareId:revoke.shareId,revoked:true});return true;}
    if(request.method==="GET"){sendJson(response,{shares:(await store.listLeases(namespace,scope)).filter(lease=>lease.capability===FREE_APPLICATION_SHARE_CAPABILITY).map(summary)});return true;}
    if(collection&&request.method==="POST"){
    await rate(response,`create:${scope.actor}:${scope.projectId}`,10);
    const body=await readJsonBodyWithLimitAndSchema(request,4096,createSchema),expires=Date.parse(body.expiresAt);
    if(expires-now()<60_000||expires-now()>30*24*60*60*1000)throw new HttpRouteError("Application links must expire between one minute and thirty days.",422);
    const authority=await loadFreeApplicationShareAuthority(context,scope);
    if(url.searchParams.get("version")!==String(authority.publication.version))throw new HttpRouteError("Application publication changed; reload before sharing.",409);
    const shareId=randomUUID(),token=createApplicationResultShareToken({...scope,namespace,shareId},context.secret);
    const lease:ApplicationResultShareLease={schemaVersion:1,shareId,scope,capability:FREE_APPLICATION_SHARE_CAPABILITY,
      // Persistence foreign keys refer to the canonical project-resource kernel,
      // while the public route/binding continues to use its project resource ID.
      reference:{slug:authority.publication.slug},referenceResourceId:`project-resource/${scope.projectId}/${scope.applicationResourceId}`,authority:authority.authority,title:body.title,
      createdAt:new Date(now()).toISOString(),expiresAt:body.expiresAt,tokenSha256:applicationResultShareTokenHash(token)};
    await store.createLease(namespace,lease);
    sendJson(response,{share:summary(lease),url:`/apps/${authority.publication.slug}?applicationShare=${shareId}#token=${encodeURIComponent(token)}`},201);return true;
    }
    return false;
  };
}
