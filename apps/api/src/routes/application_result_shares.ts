import {createHash,randomUUID} from "node:crypto";
import type {IncomingMessage,ServerResponse} from "node:http";
import {z} from "zod";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE} from "#shared/applications";
import {APPLICATION_RESULT_SHARE_LIMITS,type ApplicationResultShareLease,type ApplicationResultShareScope} from "../core/persistence/platform_application_result_share_persistence.js";
import type {PlatformPersistenceService} from "../core/persistence/platform_persistence_service.js";
import {persistenceNamespace} from "../core/persistence/platform_persistence_helpers.js";
import {createInMemoryPlatformRateLimitService,type PlatformRateLimitService} from "../core/limits/platform_rate_limit.js";
import type {PlatformAuthService} from "../platform/identity/platform_auth.js";
import type {PlatformProjectService} from "../platform/projects/platform_project_contract.js";
import type {ApplicationResultShareCapability} from "../platform/applications/sharing/application_result_share_capability.js";
import {applicationResultShareTokenHash,applicationResultShareTokenMatches,createApplicationResultShareSecretGate,createApplicationResultShareToken,verifyApplicationResultShareToken} from "../platform/applications/sharing/application_result_share_access.js";
import {hashPlatformAuthRecoveryAnswer,verifyPlatformAuthPassword} from "../platform/identity/credentials/platform_auth_password.js";
import {sendJson} from "../http/http.js";
import {HttpRouteError,matchRoutePath,readJsonBodyWithLimitAndSchema} from "../http/route_helpers.js";
import {requireRouteProjectAccess} from "./access/route_project_access.js";
import {freeApplicationPublication} from "../platform/applications/publication/free_application_publication.js";
import {APPLICATION_RESULT_SHARE_IMAGE_LIMITS,createApplicationResultShareImageGate} from "../platform/applications/sharing/application_result_share_image.js";

export interface ApplicationResultShareRouteContext {
  auth?:PlatformAuthService; projects?:PlatformProjectService; persistence?:PlatformPersistenceService; persistenceNamespace?:string;
  capabilities:ApplicationResultShareCapability[]; rateLimits?:PlatformRateLimitService;
  /** Injected only by focused tests; production uses the existing persistent session secret and clock. */
  secret?:string; now?:()=>number;
}
const identifier=z.string().trim().min(1).max(200);
const createSchema=z.object({capability:z.string().regex(/^[a-z][a-z0-9-]{0,79}$/u),reference:z.record(z.string(),z.unknown()),title:z.string().trim().min(1).max(120),
  expiresAt:z.string().datetime(),password:z.string().min(12).max(256).optional()}).strict();
const openSchema=z.object({token:z.string().min(1).max(2_048),password:z.string().max(256).optional()}).strict();
const emptySchema=z.object({}).strict();
const fallbackRateLimits=createInMemoryPlatformRateLimitService({maxEntries:5_000});
const secrets=createApplicationResultShareSecretGate(2);
const images=createApplicationResultShareImageGate();
export const applicationResultShareSummary=(lease:ApplicationResultShareLease)=>({shareId:lease.shareId,title:lease.title,createdAt:lease.createdAt,expiresAt:lease.expiresAt,passwordProtected:Boolean(lease.passwordHash),...(lease.revokedAt?{revokedAt:lease.revokedAt}:{})});
const unavailable=()=>new HttpRouteError("This shared result is unavailable, expired or its source access has changed.",404);
const active=(lease:ApplicationResultShareLease|null,now:number):lease is ApplicationResultShareLease=>Boolean(lease&&!lease.revokedAt&&Date.parse(lease.expiresAt)>now);
function secureHeaders(response:ServerResponse){
  response.setHeader("Cache-Control","no-store, max-age=0");response.setHeader("Referrer-Policy","no-referrer");
  response.setHeader("Content-Security-Policy","default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  response.setHeader("X-Content-Type-Options","nosniff");response.setHeader("Cross-Origin-Resource-Policy","same-origin");
}
async function consume(context:ApplicationResultShareRouteContext,response:ServerResponse,key:string,limit:number){
  const decision=await (context.rateLimits??fallbackRateLimits).consume(`application-result-share:${key}`,{limit,windowSeconds:60});
  if(!decision.allowed){response.setHeader("Retry-After",String(decision.retryAfterSeconds));throw new HttpRouteError("Too many result share requests. Try again shortly.",429);}
}

export async function handleApplicationResultShareRoutes(request:IncomingMessage,response:ServerResponse,url:URL,context:ApplicationResultShareRouteContext):Promise<boolean>{
  const collection=matchRoutePath(url,"/api/free-apps/:resourceId/result-shares"),revoke=matchRoutePath(url,"/api/free-apps/:resourceId/result-shares/:shareId/revoke"),publicOpen=matchRoutePath(url,"/api/public/result-shares/:shareId/open"),publicImage=matchRoutePath(url,"/api/public/result-shares/:shareId/image");
  const route=collection??revoke??publicOpen??publicImage;if(!route)return false;
  secureHeaders(response);
  if(!(collection&&["GET","POST"].includes(request.method??""))&&!((revoke||publicOpen||publicImage)&&request.method==="POST"))throw new HttpRouteError("result share method not allowed",405);
  const store=context.persistence?.applicationResultShares;if(!store)throw new HttpRouteError("durable result sharing is unavailable",503);
  const namespace=persistenceNamespace(context.persistenceNamespace),now=context.now??Date.now;
  const publicRoute=publicOpen??publicImage;
  if(publicRoute&&(publicOpen||publicImage)&&request.method==="POST"){
    // Login cookies do not participate in this path. A signed capability token alone locates a tenant-scoped lease.
    const remote=createHash("sha256").update(request.socket.remoteAddress??"unknown").digest("hex").slice(0,24);
    await consume(context,response,`public-ip:${remote}`,60);
    const body=await readJsonBodyWithLimitAndSchema(request,8*1_024,openSchema);
    const locator=verifyApplicationResultShareToken(body.token,publicRoute.shareId,context.secret);
    if(!locator||locator.namespace!==namespace)throw unavailable();
    const lease=await store.getLease(namespace,locator,publicRoute.shareId);
    if(!active(lease,now())||!applicationResultShareTokenMatches(body.token,lease.tokenSha256))throw unavailable();
    await consume(context,response,`public-password:${remote}:${publicRoute.shareId}`,10);
    if(lease.passwordHash&&(!body.password||!await secrets(()=>verifyPlatformAuthPassword(body.password!,lease.passwordHash!)))){
      sendJson(response,{ok:false,kind:"result_share_password",passwordRequired:true},401);return true;
    }
    const capability=context.capabilities.find(candidate=>candidate.id===lease.capability);if(!capability)throw unavailable();
    if(publicImage){
      if(!capability.readImage)throw unavailable();
      let reservation;
      try{reservation=images();}catch(error){response.setHeader("Retry-After","1");throw error;}
      response.once("finish",reservation.responseFinished);response.once("close",reservation.responseFinished);
      let sent=false;
      try{
        let image;try{image=await capability.readImage(lease);}catch{throw unavailable();}
        if(!Buffer.isBuffer(image.content)||image.mediaType!=="image/png"||!Number.isSafeInteger(image.sizeBytes)||image.sizeBytes<33||image.sizeBytes>APPLICATION_RESULT_SHARE_IMAGE_LIMITS.perImageBytes
          ||image.content.byteLength!==image.sizeBytes||! /^[a-f0-9]{64}$/u.test(image.sha256)||createHash("sha256").update(image.content).digest("hex")!==image.sha256)throw unavailable();
        const fresh=await store.getLease(namespace,locator,publicRoute.shareId);
        if(!active(fresh,now())||fresh.tokenSha256!==lease.tokenSha256||response.destroyed)throw unavailable();
        response.setHeader("Content-Type","image/png");response.setHeader("Content-Length",String(image.sizeBytes));response.setHeader("Content-Disposition",'inline; filename="shared-page.png"');response.setHeader("X-Content-SHA256",image.sha256);
        sent=true;response.end(image.content);return true;
      }finally{
        reservation.ioFinished();if(!sent)reservation.responseFinished();
        if(!sent){response.removeListener("finish",reservation.responseFinished);response.removeListener("close",reservation.responseFinished);}
      }
    }
    let view;
    try{view=await capability.open(lease);}catch{throw unavailable();}
    if(Buffer.byteLength(JSON.stringify(view))>APPLICATION_RESULT_SHARE_LIMITS.publicViewBytes)throw unavailable();
    const fresh=await store.getLease(namespace,locator,publicRoute.shareId);
    if(!active(fresh,now())||fresh.tokenSha256!==lease.tokenSha256)throw unavailable();
    sendJson(response,{ok:true,kind:"application_result_share",share:applicationResultShareSummary(fresh),view});return true;
  }
  const ownerRoute=collection??revoke!;
  const access=await requireRouteProjectAccess(request,{auth:context.auth,projects:context.projects,scope:{projectId:identifier.parse(url.searchParams.get("projectId")),resourceId:ownerRoute.resourceId,resourceType:PLATFORM_FREE_APPLICATION_RESOURCE_TYPE},
    mode:collection&&request.method==="POST"?"write":"read",area:"result sharing"});
  const scope:ApplicationResultShareScope={organizationId:access.organizationId,spaceId:access.spaceId,projectId:access.resource!.projectId,applicationResourceId:access.resource!.resourceId,actor:access.actor!};
  if(collection&&request.method==="GET"){sendJson(response,{shares:(await store.listLeases(namespace,scope)).map(applicationResultShareSummary)});return true;}
  if(revoke&&request.method==="POST"){await readJsonBodyWithLimitAndSchema(request,1_024,emptySchema);
    if(!await store.revokeLease(namespace,scope,revoke.shareId,new Date(now()).toISOString()))throw new HttpRouteError("result share not found",404);
    sendJson(response,{shareId:revoke.shareId,revoked:true});return true;
  }
  if(collection&&request.method==="POST"){
  const publication=freeApplicationPublication(access.resource!);
  if(!publication||url.searchParams.get("version")!==String(publication.version))throw new HttpRouteError("application publication changed; reload before sharing",409);
  await consume(context,response,`create:${scope.organizationId}:${scope.spaceId}:${scope.projectId}:${scope.applicationResourceId}:${scope.actor}`,10);
  const body=await readJsonBodyWithLimitAndSchema(request,24*1_024,createSchema),createdAt=new Date(now()).toISOString(),expiry=Date.parse(body.expiresAt),created=Date.parse(createdAt);
  if(expiry-created<60_000||expiry-created>APPLICATION_RESULT_SHARE_LIMITS.ttlMs)throw new HttpRouteError("result shares must expire between one minute and thirty days from creation",422);
  const capability=context.capabilities.find(candidate=>candidate.id===body.capability);if(!capability)throw new HttpRouteError("result sharing capability is unavailable",422);
  // Sharing is a separate explicit write; preparing the reference never changes the existing review or original results.
  const prepared=await capability.prepare(scope,body.reference);
  const shareId=randomUUID(),token=createApplicationResultShareToken({...scope,namespace,shareId},context.secret);
  const lease:ApplicationResultShareLease={schemaVersion:1,shareId,scope,capability:capability.id,...prepared,title:body.title,createdAt,expiresAt:new Date(expiry).toISOString(),tokenSha256:applicationResultShareTokenHash(token),
    ...(body.password?{passwordHash:await secrets(()=>hashPlatformAuthRecoveryAnswer(body.password!))}:{})};
  const creationView=await capability.open(lease); // Recheck the pinned revision/source after potentially expensive password hashing.
  if(Buffer.byteLength(JSON.stringify(creationView))>APPLICATION_RESULT_SHARE_LIMITS.publicViewBytes)throw new HttpRouteError("The selected review exceeds the public display limit; select fewer marks.",413);
  await store.createLease(namespace,lease);
  const query=new URLSearchParams({resultShare:shareId}),fragment=new URLSearchParams({token});
  sendJson(response,{share:applicationResultShareSummary(lease),url:`/foundry/?${query.toString()}#${fragment.toString()}`},201);return true;
  }
  return false;
}
