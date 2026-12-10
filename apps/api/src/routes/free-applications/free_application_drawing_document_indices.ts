import type {IncomingMessage,ServerResponse} from "node:http";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE} from "#shared/applications";
import type {FreeApplicationRouteContext} from "../free_applications.js";
import {HttpRouteError,matchRoutePath,readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import {sendJson} from "../../http/http.js";
import {requireRouteProjectAccess} from "../access/route_project_access.js";
import {authWithRouteSession,requireRouteSessionUser,routeSessionTenantScope} from "../route_auth.js";
import {freeApplicationPublication,resolveFreeApplicationBridge} from "../../platform/applications/publication/free_application_publication.js";
import {persistenceNamespace} from "../../core/persistence/platform_persistence_helpers.js";
import {authorizeFreeApplicationResult} from "../free_application_results.js";
import {freeApplicationDrawingDocumentIndexRequestSchema,listFreeApplicationDrawingDocumentIndices,type DrawingDocumentCatalogAuthority} from "../../platform/applications/documents/free_application_drawing_document_indices.js";

/** Read-only discovery of existing sealed indices; the ordinary result/manifest use flow remains independent. */
export async function handleFreeApplicationDrawingDocumentIndexRoutes(request:IncomingMessage,response:ServerResponse,url:URL,context:FreeApplicationRouteContext):Promise<boolean>{
  const route=matchRoutePath(url,"/api/free-apps/:resourceId/drawing-document-indices");if(!route)return false;
  response.setHeader("Cache-Control","private, no-store");
  if(request.method!=="POST")throw new HttpRouteError("Drawing index catalog method not allowed.",405);
  const body=await readJsonBodyWithLimitAndSchema(request,16384,freeApplicationDrawingDocumentIndexRequestSchema);
  const store=context.persistence?.freeApplicationHistory;
  if(!store?.listDrawingDocumentIndexCandidates||!context.tools)throw new HttpRouteError("The drawing index catalog service is unavailable.",503);
  const controller=new AbortController(),abort=()=>controller.abort(new Error("The drawing index catalog request was closed."));
  const close=()=>{if(!response.writableEnded)abort();};request.once("aborted",abort);response.once("close",close);
  const freshContext=()=>({...context,auth:context.auth?{...context.auth,currentSession:context.auth.currentSession.bind(context.auth)}:undefined});
  async function authorize():Promise<DrawingDocumentCatalogAuthority>{
    const fresh=freshContext();let auth=fresh.auth;
    if(!auth?.resolveObjectSecurityPrincipal)throw new HttpRouteError("Drawing index catalog authorization is unavailable.",503);
    const session=await requireRouteSessionUser(request,auth),tenant=routeSessionTenantScope(session);
    const principal=await auth.resolveObjectSecurityPrincipal(session.user.userId,tenant);
    if(!principal||principal.id!==session.user.userId)throw new HttpRouteError("Drawing index catalog actor is unavailable.",403);
    const grants={groups:principal.groups??[],permissions:principal.permissions??[],markingIds:principal.markingIds??[]};
    auth=authWithRouteSession(auth,{...session,user:{...session.user,...grants},principal:{...session.principal,...grants}});
    const access=await requireRouteProjectAccess(request,{...context,auth,scope:{projectId:url.searchParams.get("projectId")??undefined,
      resourceId:route!.resourceId,resourceType:PLATFORM_FREE_APPLICATION_RESOURCE_TYPE},mode:"read",area:"drawing index catalog"});
    const resource=access.resource!,publication=freeApplicationPublication(resource);
    if(resource.status!=="active"||!publication||url.searchParams.get("version")!==String(publication.version))throw new HttpRouteError("Application publication changed; reload the application.",409);
    const bridge=await resolveFreeApplicationBridge({projects:context.projects!,agents:context.agents,projectId:resource.projectId,access:access.accessOptions,bridge:publication.bridge});
    if(!bridge.agent||!bridge.tools.includes("agent.inspect_drawing_document"))throw new HttpRouteError("The drawing index catalog Agent is unavailable.",503);
    if(!bridge.resourceIds.includes(body.sourceResourceId))throw new HttpRouteError("The PDF source is outside the application's resources.",403);
    const sourceAccess=await requireRouteProjectAccess(request,{auth,projects:context.projects,scope:{projectId:resource.projectId,resourceId:body.sourceResourceId},mode:"read",area:"drawing index catalog source"});
    let cursor:string|undefined;const seen=new Set<string>();
    for(let page=0;page<20;page++){
      controller.signal.throwIfAborted();
      const files=await context.projects!.listResourceFiles(resource.projectId,body.sourceResourceId,{...sourceAccess.accessOptions,limit:200,...(cursor?{cursor}:{})});
      const file=files.items.find(x=>x.fileId===body.fileId);
      if(file){
        if(file.projectId!==resource.projectId||file.resourceId!==body.sourceResourceId||file.sha256!==body.expectedSourceSha256)
          throw new HttpRouteError("The drawing index catalog source changed.",409);
        if(!Number.isSafeInteger(file.sizeBytes)||file.sizeBytes<1||file.sizeBytes>32*1024*1024
          ||file.mimeType!=="application/pdf"&&!/\.pdf$/iu.test(file.fileName))throw new HttpRouteError("The source is outside the bounded PDF policy.",422);
        return {scope:{organizationId:access.organizationId,spaceId:access.spaceId,actor:access.actor!,projectId:resource.projectId,
          applicationResourceId:resource.resourceId,agentId:bridge.agent.agentId,agentResourceId:bridge.agent.resourceId},sourceSizeBytes:file.sizeBytes,
          identity:structuredClone({actor:access.actor,tenant,resourceId:resource.resourceId,version:publication.version,
            artifactSha256:publication.artifact.sha256,bridge,principal:{id:principal.id,...grants},source:file})};
      }
      const next=files.page.nextCursor??undefined;if(!next)throw new HttpRouteError("The drawing index catalog source is unavailable.",403);
      if(seen.has(next)||page===19)throw new HttpRouteError("The source directory exceeds its bounded lookup or repeats a cursor.",413);
      seen.add(next);cursor=next;
    }
    throw new HttpRouteError("The drawing index catalog source is unavailable.",403);
  }
  try{
    const result=await listFreeApplicationDrawingDocumentIndices(body,{authorize,signal:controller.signal,
      query:q=>store.listDrawingDocumentIndexCandidates!(persistenceNamespace(context.persistenceNamespace),q),
      open:async ref=>(await authorizeFreeApplicationResult(request,url,freshContext(),{resourceId:route.resourceId!,resultId:ref.resultId},ref.sha256,true)).stored,
      reread:(id,scope)=>context.tools!.getResult(id,{organizationId:scope.organizationId,spaceId:scope.spaceId,projectId:scope.projectId,
        resourceId:scope.agentResourceId,resourceType:"runtime-agent"})});
    controller.signal.throwIfAborted();sendJson(response,result);return true;
  }catch(error){if(controller.signal.aborted)return true;throw error;}
  finally{request.removeListener("aborted",abort);response.removeListener("close",close);}
}
