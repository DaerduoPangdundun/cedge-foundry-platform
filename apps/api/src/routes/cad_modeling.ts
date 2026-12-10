import type {IncomingMessage,ServerResponse} from "node:http";
import {createHash} from "node:crypto";
import type {PlatformAuthService} from "../platform/identity/platform_auth.js";
import type {PlatformProjectService} from "../platform/projects/platform_project_contract.js";
import type {PlatformOperationContext} from "../platform/operations/platform_operation_registry.js";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {CadEnginePort} from "../platform/cad/cad_contract.js";
import {createRouteAipModelAccess} from "../http/route_aip_model_access.js";
import {bindPlatformModelAccessContext,copyPlatformModelAccessContext} from "../platform/model-resources/platform_model_access_context.js";
import {resolvePlatformOperationProjectAuthority} from "../platform/operations/platform_operation_project_authority.js";
import {createConfiguredCadEngine} from "../platform/cad/transport/platform_cad_engine.js";
import {createCadModelingGateway} from "../platform/cad/modeling/cad_modeling_gateway.js";
import {cadModelingPreviewSchema,cadModelingSourceSchema,cadModelingFromSourceSchema,CadModelingGatewayError} from "../platform/cad/modeling/cad_modeling_contract.js";
import {readBuffer,sendJson} from "../http/http.js";
import {HttpRouteError,readJsonBodyWithSchema,sendRouteError} from "../http/route_helpers.js";
import {requireRouteSessionUser,routeSessionTenantScope} from "./route_auth.js";
import {rejectApplicationTokenForUnsupportedRoute} from "./applications/application_restrictions.js";
import {handleCadModelingLiveRoutes} from "./cad/cad_modeling_live.js";
import {requestCadImportedStep} from "../platform/cad/transport/platform_cad_modeling_transport.js";
import {packStepViewport} from "../platform/mcp/platform_mcp_step_viewport.js";

export interface CadModelingRouteContext {projects?:PlatformProjectService;auth?:PlatformAuthService;engine?:CadEnginePort;liveOwner?:object}
const paths=new Set(["/api/cad/modeling","/api/cad/modeling/preview","/api/cad/modeling/source","/api/cad/modeling/from-source","/api/cad/modeling/step-preview"]);

async function modelAccess(request:IncomingMessage,url:URL,services:CadModelingRouteContext,signal:AbortSignal,
  mode:"read"|"write",sourceRequired:boolean){
  const session=await requireRouteSessionUser(request,services.auth);
  if(session.principal?.source!=="verified_session")throw new HttpRouteError("Native CAD modeling requires a verified platform session.",403);
  const tenant=routeSessionTenantScope(session),original=createRouteAipModelAccess(request,services.auth!,session);
  for(const key of url.searchParams.keys())if(!["projectId","resourceId","resourceType"].includes(key)||url.searchParams.getAll(key).length!==1)
    throw new HttpRouteError("CAD modeling requires an exact project resource scope.",400);
  const projectId=url.searchParams.get("projectId")?.trim(),resourceId=url.searchParams.get("resourceId")?.trim(),resourceType=url.searchParams.get("resourceType")?.trim();
  if(!projectId||projectId.length>320||Boolean(resourceId)!==Boolean(resourceType)||resourceId&&resourceId.length>320
    ||resourceType&&resourceType!=="upload-files"||sourceRequired&&!resourceId)
    throw new HttpRouteError("CAD modeling requires projectId and, for source modeling, an upload-files resourceId/resourceType.",400);
  const principal=await original.resolvePrincipal(session.user.userId,tenant);
  if(!principal)throw new HttpRouteError("CAD modeling authority is unavailable.",403);
  const access:PlatformObjectSetAccessRequest={...tenant,projectId,...(resourceId?{resourceId,resourceType}:{}),principal,mode:mode==="write"?"use":"read"};
  bindPlatformModelAccessContext(access,original);
  const context:PlatformOperationContext={...tenant,actor:session.user.userId,access,signal,surface:"http"};
  const options={mode,requireResource:sourceRequired,requireActiveResource:true,resourceTypes:["upload-files"],allowedPrincipalSources:["verified_session"] as const};
  const domain={projects:()=>services.projects,auth:()=>services.auth};
  const authority=await resolvePlatformOperationProjectAuthority(domain,context,options);
  const assertCurrent=async()=>{
    signal.throwIfAborted();
    const current=await original.resolvePrincipal(context.actor,tenant);
    if(!current)throw new HttpRouteError("CAD modeling authority is unavailable.",403);
    const freshAccess={...access,principal:current};copyPlatformModelAccessContext(access,freshAccess);
    const fresh=await resolvePlatformOperationProjectAuthority(domain,{...context,access:freshAccess},options);
    if(fresh.fingerprint!==authority.fingerprint)throw new HttpRouteError("CAD modeling project or session authority changed; refresh the source.",409);
    signal.throwIfAborted();
  };
  await assertCurrent();return {context,assertCurrent};
}

/** Native Foundry routes retain the platform session; CAD credentials exist only in the server HTTP transport. */
export async function handleCadModelingRoutes(request:IncomingMessage,response:ServerResponse,url:URL,services:CadModelingRouteContext):Promise<boolean>{
  if(await handleCadModelingLiveRoutes(request,response,url,services))return true;
  if(!paths.has(url.pathname))return false;
  response.setHeader("Cache-Control","no-store");
  const cancelled=new AbortController();
  const disconnected=()=>{if(!response.writableEnded)cancelled.abort();};response.once("close",disconnected);
  try{
    rejectApplicationTokenForUnsupportedRoute(request);
    const session=await requireRouteSessionUser(request,services.auth);
    if(session.principal?.source!=="verified_session")throw new HttpRouteError("Native CAD modeling requires a verified platform session.",403);
    const capability=url.pathname==="/api/cad/modeling";
    if(request.method!==(capability?"GET":"POST")){response.setHeader("Allow",capability?"GET":"POST");throw new HttpRouteError("method not allowed",405);}
    const gateway=createCadModelingGateway({projects:()=>services.projects,auth:()=>services.auth,engine:services.engine??createConfiguredCadEngine()});
    if(capability){
      if(url.searchParams.size)throw new HttpRouteError("CAD modeling capability discovery does not accept transport configuration.",400);
      const credential=createRouteAipModelAccess(request,services.auth!,session),tenant=routeSessionTenantScope(session);
      await credential.resolvePrincipal(session.user.userId,tenant);
      const result=await gateway.capabilities(cancelled.signal);
      await credential.resolvePrincipal(session.user.userId,tenant);
      sendJson(response,result.body,result.status);return true;
    }
    const contentType=String(request.headers["content-type"]??"").split(";",1)[0]?.trim().toLowerCase();
    if(url.pathname==="/api/cad/modeling/step-preview"){
      if(contentType!=="application/step")throw new HttpRouteError("STEP preview requires application/step.",415);
      const lease=await modelAccess(request,url,services,cancelled.signal,"read",false);
      const step=await readBuffer(request);
      if(step.subarray(0,13).toString("ascii")!=="ISO-10303-21;")throw new HttpRouteError("Expected a STEP exchange file.",422);
      const stepSha256=createHash("sha256").update(step).digest("hex");
      const {native}=await requestCadImportedStep(step,{operation:"review",stepSha256},cancelled.signal);
      if(native.stepSha256!==stepSha256)throw new CadModelingGatewayError("cad_step_digest","STEP preview source identity did not match.",502);
      const bodyIds=Array.isArray(native.components)?native.components.map(item=>item.id):[];
      const surfaceIds=Array.isArray(native.referenceSurfaces)?native.referenceSurfaces.map(item=>item.id):[];
      const asset=packStepViewport(native,bodyIds,surfaceIds);
      const nativeParts=native.parts;
      if(!asset||!Array.isArray(nativeParts))throw new CadModelingGatewayError("cad_step_viewport","STEP preview geometry is unavailable.",502);
      const parts=asset.mesh.groups.map((group,i)=>({name:group.id,color:group.surfaceColor??[.62,.71,.81],colorRanges:group.colorRanges,
        opacity:1,referenceSurface:group.referenceSurface,mesh:{vertices:nativeParts[i].vertices,triangles:nativeParts[i].triangles},edges3d:[],markings:[]}));
      await lease.assertCurrent();
      if(!response.destroyed)sendJson(response,{model:"STEP",fields:{},solids:bodyIds.length,views:{},parts,meshUnits:"m",
        parametersAvailable:false,stepSha256});
      return true;
    }
    if(contentType!=="application/json")
      throw new HttpRouteError("CAD modeling requires application/json.",415);
    const source=url.pathname!=="/api/cad/modeling/preview",read=url.pathname==="/api/cad/modeling/source";
    const lease=await modelAccess(request,url,services,cancelled.signal,read?"read":"write",source);
    const result=read?await gateway.source(lease.context,await readJsonBodyWithSchema(request,cadModelingSourceSchema),lease.assertCurrent)
      :source?await gateway.fromSource(lease.context,await readJsonBodyWithSchema(request,cadModelingFromSourceSchema),lease.assertCurrent)
      :await gateway.preview(await readJsonBodyWithSchema(request,cadModelingPreviewSchema),cancelled.signal,lease.assertCurrent);
    await lease.assertCurrent();if(!response.destroyed)sendJson(response,result);
  }catch(error){
    request.resume();
    if(!response.destroyed&&!response.writableEnded){
      if(error instanceof CadModelingGatewayError)sendJson(response,{ok:false,error:error.code,message:error.publicMessage},error.status);
      else sendRouteError(response,error);
    }
  }finally{response.off("close",disconnected);}
  return true;
}
