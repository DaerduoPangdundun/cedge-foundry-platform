import {renderFreeApplicationComparisonBatch,freeApplicationComparisonBatchRequestSchema} from "../platform/applications/documents/free_application_comparison_batch.js";
import {DrawingDocumentCapacityError} from "../presets/core/platform_core_runtime_drawing_document_worker.js";
import type {IncomingMessage,ServerResponse} from "node:http";
import type {ToolResultRecord} from "#shared";
import {z} from "zod";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE} from "#shared/applications";
import type {FreeApplicationRouteContext} from "./free_applications.js";
import {HttpRouteError,matchRoutePath,readJsonBodyWithLimitAndSchema} from "../http/route_helpers.js";
import {sendJson} from "../http/http.js";
import {requireRouteProjectAccess} from "./access/route_project_access.js";
import {authWithRouteSession,requireRouteSessionUser,routeSessionTenantScope} from "./route_auth.js";
import {freeApplicationPublication,resolveFreeApplicationBridge} from "../platform/applications/publication/free_application_publication.js";
import {requireDrawingDocumentResultSourceAccess} from "./capabilities/drawing_document_result_access.js";
import {requireOptionalToolResultSourceAccess} from "./capabilities/optional_tool_result_access.js";
import {requireReadonlyTaskResultSourceAccess} from "./capabilities/readonly_task_result_access.js";
import {requireDrawingGeoreferenceResultSourceAccess} from "./capabilities/drawing_georeference_result_access.js";
import {parseDrawingDocumentTextMatchRequest} from "../presets/core/platform_core_runtime_drawing_document_text_contract.js";
import {parseDrawingDocumentRevisionRequest} from "../presets/core/platform_core_runtime_drawing_document_revision_contract.js";
import {renderFreeApplicationDocumentRegion,freeApplicationDocumentRegionRequestSchema} from "../platform/applications/documents/free_application_document_region.js";
import {renderFreeApplicationComparisonRegion,freeApplicationComparisonRegionRequestSchema} from "../platform/applications/documents/free_application_comparison_region.js";
import {renderFreeApplicationPageDisplay,freeApplicationPageDisplayRequestSchema} from "../platform/applications/documents/free_application_page_display.js";
import {canonicalApplicationJson} from "../platform/applications/runtime/free_application_json.js";
import {createHash} from "node:crypto";
import {persistenceNamespace} from "../core/persistence/platform_persistence_helpers.js";
import {assertFreeApplicationTaskReferences,validateFreeApplicationHistoryResult} from "../platform/applications/capabilities/cad_review_history.js";
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};

/** A saved task grants only its exact durable reference, under today's App/source authority. */
async function authorizeSavedCadArtifact(request:IncomingMessage,url:URL,context:FreeApplicationRouteContext,
  route:{resourceId:string;taskId:string;resultId:string},sha256:string,artifactIndex:number){
  const current=await authorizeFreeApplicationResult(request,url,context,route,sha256,true),identity=current.authorityIdentity;
  const agent=identity.bridge.agent,store=context.persistence?.freeApplicationHistory;
  if(!agent||!store)throw new HttpRouteError("saved CAD artifact authorization is unavailable",503);
  const scope={organizationId:identity.organizationId,spaceId:identity.spaceId,actor:identity.actor!,projectId:current.stored.projectId!,
    applicationResourceId:route.resourceId,agentId:agent.agentId,agentResourceId:agent.resourceId};
  const task=await store.getTask(persistenceNamespace(context.persistenceNamespace),scope,route.taskId);
  if(!task||task.taskId!==route.taskId||task.agentId!==agent.agentId||task.agentResourceId!==agent.resourceId)
    throw new HttpRouteError("saved CAD reference is outside this application's task scope",404);
  const positive=(value:unknown):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>0;
  const digest=(value:unknown):value is string=>typeof value==="string"&&value.length===64&&/^[a-f0-9]{64}$/u.test(value);
  const binding=object(object(current.stored.input).applicationBinding);
  if(binding.resourceId!==route.resourceId)throw new HttpRouteError("saved CAD result belongs to another application",404);
  if(!positive(binding.version)||binding.version>identity.version||!positive(task.applicationVersion)||task.applicationVersion>identity.version
    ||!digest(task.applicationArtifactSha256)||!positive(task.agentVersion)||task.agentVersion>agent.version)
    throw new HttpRouteError("saved CAD execution publication is unavailable",409);
  if(!Array.isArray(task.resultRefs)||!task.resultRefs.length||task.resultRefs.length>128
    ||task.resultRefs.some(ref=>!ref||typeof ref.resultId!=="string"||!ref.resultId||ref.resultId.length>200||!digest(ref.sha256))
    ||new Set(task.resultRefs.map(ref=>ref.resultId)).size!==task.resultRefs.length)
    throw new HttpRouteError("saved task has ambiguous sealed references",409);
  const references=task.resultRefs.filter(ref=>ref.resultId===route.resultId);
  if(references.length!==1)throw new HttpRouteError("result is not a durable reference of this saved task",404);
  if(references[0]!.sha256!==sha256)throw new HttpRouteError("saved task result seal changed",409);
  try{assertFreeApplicationTaskReferences(task);}catch(error){
    if(error instanceof HttpRouteError)throw error;
    throw new HttpRouteError("saved task metadata is invalid",422);
  }
  if(current.stored.tool.name!=="agent.cad")throw new HttpRouteError("saved CAD scene is unavailable",404);
  const configured=identity.bridge.publicConfiguration?.drawings;
  const drawingIds=Array.isArray(configured)?configured.flatMap(value=>typeof object(value).id==="string"?[String(object(value).id)]:[]):[];
  const drawing=validateFreeApplicationHistoryResult(current.stored,scope,identity.bridge.resourceIds,drawingIds,sha256,identity.bridge.tools);
  if(drawing.sourceScope!=="project_file")throw new HttpRouteError("saved CAD scene requires a current project-file source seal",422);
  if(!task.drawing||["id","sourceScope","sourceResourceId","fileId","sourceSha256"].some(key=>
    task.drawing[key as keyof typeof drawing]!==drawing[key as keyof typeof drawing]))throw new HttpRouteError("saved task drawing identity changed",409);
  const artifacts=current.result.artifacts,artifact=Array.isArray(artifacts)?object(artifacts[artifactIndex]):{},payload=object(artifact.payload);
  if(!["cad_scene","cad_partial_scene"].includes(String(artifact.kind))||artifact.encoding!=="gzip")
    throw new HttpRouteError("saved CAD scene artifact is unavailable",404);
  if(payload.kind!=="tool_result_artifact"||payload.mediaType!=="application/gzip"||!digest(payload.sha256)
    ||!positive(payload.sizeBytes)||payload.sizeBytes>256*1024*1024)
    throw new HttpRouteError("saved CAD scene payload seal is invalid",409);
  return {scope,payload:structuredClone(payload),snapshot:canonicalApplicationJson({authority:identity,record:current.stored,task})};
}

/** No task marking, result rewriting, regeneration, or legacy publication fallback. */
export async function readSavedFreeApplicationCadArtifact(request:IncomingMessage,url:URL,context:FreeApplicationRouteContext,
  route:{resourceId:string;taskId:string;resultId:string;artifactIndex:string},signal?:AbortSignal){
  const artifactIndex=Number(route.artifactIndex),sha256=url.searchParams.get("sha256");
  if(!Number.isSafeInteger(artifactIndex)||artifactIndex<0||artifactIndex>1000||String(artifactIndex)!==route.artifactIndex
    ||typeof sha256!=="string"||sha256.length!==64||!/^[a-f0-9]{64}$/u.test(sha256)
    ||[...url.searchParams.keys()].some(key=>!["projectId","version","sha256"].includes(key)||url.searchParams.getAll(key).length!==1))
    throw new HttpRouteError("invalid saved CAD artifact reference",400);
  signal?.throwIfAborted();
  const before=await authorizeSavedCadArtifact(request,url,context,route,sha256,artifactIndex);
  signal?.throwIfAborted();
  const artifact=await context.tools!.getResultArtifact?.(route.resultId,artifactIndex,{organizationId:before.scope.organizationId,
    spaceId:before.scope.spaceId,projectId:before.scope.projectId,resourceId:before.scope.agentResourceId,resourceType:"runtime-agent"});
  signal?.throwIfAborted();
  if(!artifact)throw new HttpRouteError("saved CAD scene payload is unavailable",404);
  const after=await authorizeSavedCadArtifact(request,url,context,route,sha256,artifactIndex);
  signal?.throwIfAborted();
  if(before.snapshot!==after.snapshot)throw new HttpRouteError("saved CAD authority or reference changed during artifact read",409);
  if(!Buffer.isBuffer(artifact.content)||artifact.sha256!==before.payload.sha256||artifact.sizeBytes!==before.payload.sizeBytes
    ||artifact.mediaType!==before.payload.mediaType||artifact.content.length!==before.payload.sizeBytes
    ||createHash("sha256").update(artifact.content).digest("hex")!==before.payload.sha256)
    throw new HttpRouteError("saved CAD scene payload integrity changed",409);
  return artifact;
}

/** Existing synchronous App receipts share the App-open authority, never project membership alone. */
export async function authorizeFreeApplicationBoundToolResult(request:IncomingMessage,context:FreeApplicationRouteContext,record:ToolResultRecord):Promise<unknown>{
  const binding=object(object(record.input).applicationBinding);
  if(typeof binding.resourceId!=="string"||!binding.resourceId||binding.resourceId.length>200||!Number.isSafeInteger(binding.version)||Number(binding.version)<1||!record.projectId)
    throw new HttpRouteError("application result execution binding is unavailable",404);
  const snapshot=canonicalApplicationJson(record),url=new URL(request.url??"/","http://platform.local");
  url.searchParams.set("projectId",record.projectId);url.searchParams.set("version",String(binding.version));
  const authorized=await authorizeFreeApplicationResult(request,url,context,{resourceId:binding.resourceId,resultId:record.resultId},record.sha256,true);
  if(canonicalApplicationJson(authorized.stored)!==snapshot)throw new HttpRouteError("application result seal changed",409);
  // Preserve the native sealed DTO used by existing synchronous preview clients.
  // The caller removes execution configuration from input without changing the sealed business payload.
  return authorized.result;
}

/** Reauthorizes an actor's sealed reference after queue eviction; no input or private tool configuration is exposed. */
export async function handleFreeApplicationResultRoutes(request:IncomingMessage,response:ServerResponse,url:URL,context:FreeApplicationRouteContext):Promise<boolean>{
  const savedArtifactRoute=matchRoutePath(url,"/api/free-apps/:resourceId/tasks/:taskId/results/:resultId/artifacts/:artifactIndex");
  if(savedArtifactRoute){
    response.setHeader("Cache-Control","private, no-store");
    if(request.method!=="GET")throw new HttpRouteError("saved CAD artifact method not allowed",405);
    const controller=new AbortController(),abort=()=>controller.abort(),close=()=>{if(!response.writableEnded)abort();};
    request.once("aborted",abort);response.once("close",close);
    try{
      const artifact=await readSavedFreeApplicationCadArtifact(request,url,context,{resourceId:savedArtifactRoute.resourceId!,taskId:savedArtifactRoute.taskId!,
        resultId:savedArtifactRoute.resultId!,artifactIndex:savedArtifactRoute.artifactIndex!},controller.signal);
      controller.signal.throwIfAborted();response.statusCode=200;
      response.setHeader("Content-Type",artifact.mediaType);response.setHeader("Content-Length",String(artifact.sizeBytes));
      response.setHeader("X-Content-Sha256",artifact.sha256);response.setHeader("X-Content-Type-Options","nosniff");response.end(artifact.content);
    }catch(error){if(!controller.signal.aborted)throw error;}
    finally{request.removeListener("aborted",abort);response.removeListener("close",close);}
    return true;
  }
  const openRoute=matchRoutePath(url,"/api/free-apps/:resourceId/results/:resultId/open");
  const regionRoute=matchRoutePath(url,"/api/free-apps/:resourceId/results/:resultId/region-preview");
  const comparisonRegionRoute=matchRoutePath(url,"/api/free-apps/:resourceId/results/:resultId/comparison-region-preview");
  const comparisonBatchRoute=matchRoutePath(url,"/api/free-apps/:resourceId/results/:resultId/comparison-region-batch-preview");
  const pageDisplayRoute=matchRoutePath(url,"/api/free-apps/:resourceId/results/:resultId/page-display-preview");
  const route=openRoute??regionRoute??comparisonRegionRoute??comparisonBatchRoute??pageDisplayRoute;if(!route)return false;
  response.setHeader("Cache-Control","private, no-store");
  if(request.method!=="POST")throw new HttpRouteError("application result method not allowed",405);
  if(pageDisplayRoute){
    const body=await readJsonBodyWithLimitAndSchema(request,2048,freeApplicationPageDisplayRequestSchema);
    const controller=new AbortController(),abort=()=>controller.abort(new Error("The original-page display tile was closed."));
    const close=()=>{if(!response.writableEnded)abort();};request.once("aborted",abort);response.once("close",close);
    try{
      const preview=await renderFreeApplicationPageDisplay({request:body,resultId:route.resultId,signal:controller.signal,
        authorize:async()=>{const auth=context.auth?{...context.auth,currentSession:context.auth.currentSession.bind(context.auth)}:undefined;
          return authorizeFreeApplicationResult(request,url,{...context,auth},{resourceId:route.resourceId!,resultId:route.resultId!},body.sha256,true);}});
      controller.signal.throwIfAborted();const metadata=JSON.stringify(preview.metadata);
      if(metadata.length>4096||!/^[\x20-\x7e]+$/u.test(metadata))throw new HttpRouteError("page display metadata exceeds its bounded header",500);
      response.statusCode=200;response.setHeader("Content-Type","image/png");response.setHeader("Content-Length",String(preview.image.byteLength));
      response.setHeader("X-Content-Sha256",preview.metadata.pngSha256);response.setHeader("X-Document-Display-Metadata",metadata);
      response.setHeader("X-Content-Type-Options","nosniff");response.end(preview.image);return true;
    }catch(error){if(controller.signal.aborted)return true;
      if(["drawing_worker_busy","renderer_busy","requires_capacity"].includes(String(object(error).code))){response.setHeader("Retry-After","30");throw new HttpRouteError("The bounded original-page display renderer is busy.",503);}throw error;
    }finally{request.removeListener("aborted",abort);response.removeListener("close",close);}
  }
  if(comparisonBatchRoute){
    const body=await readJsonBodyWithLimitAndSchema(request,2048,freeApplicationComparisonBatchRequestSchema);
    const controller=new AbortController(),abort=()=>controller.abort(new Error("The comparison display batch was closed."));
    const close=()=>{if(!response.writableEnded)abort();};request.once("aborted",abort);response.once("close",close);
    try{
      const preview=await renderFreeApplicationComparisonBatch({request:body,resultId:route.resultId,signal:controller.signal,
        authorize:async()=>{const auth=context.auth?{...context.auth,currentSession:context.auth.currentSession.bind(context.auth)}:undefined;
          return authorizeFreeApplicationResult(request,url,{...context,auth},{resourceId:route.resourceId!,resultId:route.resultId!},body.sha256,true);}});
      controller.signal.throwIfAborted();const metadata=JSON.stringify(preview.metadata);
      if(metadata.length>8192||!/^[\x20-\x7e]+$/u.test(metadata))throw new DrawingDocumentCapacityError("The comparison display batch exceeds its fixed public metadata budget.");
      response.statusCode=200;response.setHeader("Content-Type","application/octet-stream");response.setHeader("Content-Length",String(preview.image.byteLength));
      response.setHeader("X-Content-Sha256",preview.metadata.contentSha256);response.setHeader("X-Comparison-Region-Batch-Metadata",metadata);
      response.setHeader("X-Content-Type-Options","nosniff");response.end(preview.image);return true;
    }catch(error){if(controller.signal.aborted)return true;
      if(error instanceof DrawingDocumentCapacityError&&error.code==="requires_capacity"){
        response.setHeader("X-Comparison-Batch-Fallback","single-tile");response.setHeader("X-Content-Type-Options","nosniff");
        sendJson(response,{error:{code:"comparison_batch_requires_single_tiles",message:"Use the existing single-tile display within its original capacity."}},413);return true;
      }
      if(["drawing_worker_busy","renderer_busy"].includes(String(object(error).code))){response.setHeader("Retry-After","30");throw new HttpRouteError("The bounded comparison display renderer is busy.",503);}
      throw error;
    }finally{request.removeListener("aborted",abort);response.removeListener("close",close);}
  }
  if(comparisonRegionRoute){
    const body=await readJsonBodyWithLimitAndSchema(request,2048,freeApplicationComparisonRegionRequestSchema);
    const controller=new AbortController(),abort=()=>controller.abort(new Error("The comparison display tile was closed."));
    const close=()=>{if(!response.writableEnded)abort();};
    request.once("aborted",abort);response.once("close",close);
    try{
      const preview=await renderFreeApplicationComparisonRegion({request:body,resultId:route.resultId,signal:controller.signal,
        authorize:async()=>{const auth=context.auth?{...context.auth,currentSession:context.auth.currentSession.bind(context.auth)}:undefined;
          return authorizeFreeApplicationResult(request,url,{...context,auth},{resourceId:route.resourceId!,resultId:route.resultId!},body.sha256,true);}});
      controller.signal.throwIfAborted();const metadata=JSON.stringify(preview.metadata);
      if(metadata.length>8192||!/^[\x20-\x7e]+$/u.test(metadata))throw new HttpRouteError("comparison display metadata exceeds its bounded header",500);
      response.statusCode=200;response.setHeader("Content-Type","application/octet-stream");response.setHeader("Content-Length",String(preview.image.byteLength));
      response.setHeader("X-Content-Sha256",preview.metadata.contentSha256);response.setHeader("X-Comparison-Region-Metadata",metadata);
      response.setHeader("X-Content-Type-Options","nosniff");response.end(preview.image);return true;
    }catch(error){if(controller.signal.aborted)return true;
      if(["drawing_worker_busy","renderer_busy","requires_capacity"].includes(String(object(error).code))){response.setHeader("Retry-After","30");throw new HttpRouteError("The bounded comparison display renderer is busy.",503);}
      throw error;
    }finally{request.removeListener("aborted",abort);response.removeListener("close",close);}
  }
  if(regionRoute){
    const body=await readJsonBodyWithLimitAndSchema(request,2048,freeApplicationDocumentRegionRequestSchema);
    const controller=new AbortController(),abort=()=>controller.abort(new Error("The document region preview was closed."));
    const close=()=>{if(!response.writableEnded)abort();};
    request.once("aborted",abort);response.once("close",close);
    try{
      const preview=await renderFreeApplicationDocumentRegion({request:body,resultId:route.resultId,signal:controller.signal,
        authorize:async()=>{
          // A fresh auth service wrapper bypasses the request's cached session
          // at every post-read/render fence, as in native result retrieval.
          const auth=context.auth?{...context.auth,currentSession:context.auth.currentSession.bind(context.auth)}:undefined;
          return authorizeFreeApplicationResult(request,url,{...context,auth},{resourceId:route.resourceId!,resultId:route.resultId!},body.sha256,true);
        }});
      controller.signal.throwIfAborted();
      const metadata=JSON.stringify(preview.metadata);
      if(metadata.length>4096||!/^[\x20-\x7e]+$/u.test(metadata))throw new HttpRouteError("document region metadata exceeds its bounded header",500);
      response.statusCode=200;response.setHeader("Content-Type","image/png");response.setHeader("Content-Length",String(preview.image.byteLength));
      response.setHeader("X-Content-Sha256",preview.metadata.pngSha256);response.setHeader("X-Document-Region-Metadata",metadata);
      response.setHeader("X-Content-Type-Options","nosniff");response.end(preview.image);return true;
    }catch(error){
      if(controller.signal.aborted)return true;
      if(["drawing_worker_busy","renderer_busy","requires_capacity"].includes(String(object(error).code))){
        response.setHeader("Retry-After","30");throw new HttpRouteError("The bounded document renderer is busy. Try the region preview again shortly.",503);
      }
      throw error;
    }finally{request.removeListener("aborted",abort);response.removeListener("close",close);}
  }
  const {stored,result}=await authorizeFreeApplicationResult(request,url,context,{resourceId:route.resourceId!,resultId:route.resultId!},async()=>{
    const body=await readJsonBodyWithLimitAndSchema(request,1024,z.object({sha256:z.string().regex(/^[a-f0-9]{64}$/u)}).strict());return body.sha256;
  });
  const drawingDocumentTextRequest=result.operation==="search_matches"?parseDrawingDocumentTextMatchRequest(object(stored.input)):undefined;
  const drawingDocumentRevisionRequest=result.operation==="compare"?parseDrawingDocumentRevisionRequest(object(stored.input)):undefined;
  response.setHeader("Cache-Control","private, no-store");sendJson(response,{resultId:stored.resultId,sha256:stored.sha256,result:stored.result,
    ...(drawingDocumentTextRequest?{drawingDocumentTextRequest}:{}),...(drawingDocumentRevisionRequest?{drawingDocumentRevisionRequest}:{})});return true;
}

/** Shared durable result authorization. Region previews repeat this fence before/after source reads and rendering. */
export async function authorizeFreeApplicationResult(request:IncomingMessage,url:URL,context:FreeApplicationRouteContext,
  route:{resourceId:string;resultId:string},reference:string|(()=>Promise<string>),freshPrincipal=false){
  let auth=context.auth,currentPrincipal:Awaited<ReturnType<NonNullable<NonNullable<typeof context.auth>["resolveObjectSecurityPrincipal"]>>>|undefined;
  if(freshPrincipal){
    if(!auth?.resolveObjectSecurityPrincipal)throw new HttpRouteError("application result authorization is unavailable",503);
    const session=await requireRouteSessionUser(request,auth),tenant=routeSessionTenantScope(session);
    currentPrincipal=await auth.resolveObjectSecurityPrincipal(session.user.userId,tenant);
    if(!currentPrincipal||currentPrincipal.id!==session.user.userId)throw new HttpRouteError("application result actor is unavailable",403);
    // Region-only: current service grants replace stale session grants at
    // every project/source fence. Ordinary open keeps its existing sequence.
    const grants={groups:currentPrincipal.groups??[],permissions:currentPrincipal.permissions??[],markingIds:currentPrincipal.markingIds??[]};
    auth=authWithRouteSession(auth,{...session,user:{...session.user,...grants},principal:{...session.principal,...grants}});
  }
  const access=await requireRouteProjectAccess(request,{...context,auth,scope:{projectId:url.searchParams.get("projectId")??undefined,resourceId:route.resourceId,resourceType:PLATFORM_FREE_APPLICATION_RESOURCE_TYPE},mode:"read",area:"free application result"});
  const resource=access.resource!,publication=freeApplicationPublication(resource);
  if(resource.status!=="active"||!publication||url.searchParams.get("version")!==String(publication.version))throw new HttpRouteError("application publication changed; reload the application",409);
  const bridge=await resolveFreeApplicationBridge({projects:context.projects!,agents:context.agents,projectId:resource.projectId,access:access.accessOptions,bridge:publication.bridge});
  if(!bridge.agent||!context.tools||!context.auth?.resolveObjectSecurityPrincipal)throw new HttpRouteError("application result authorization is unavailable",503);
  const principal=currentPrincipal??await context.auth.resolveObjectSecurityPrincipal(access.actor!,{organizationId:access.organizationId,spaceId:access.spaceId});
  if(!principal||principal.id!==access.actor)throw new HttpRouteError("application result actor is unavailable",403);
  const expectedSha256=typeof reference==="function"?await reference():reference;
  const stored=await context.tools.getResult(route.resultId,{organizationId:access.organizationId,spaceId:access.spaceId,projectId:resource.projectId,resourceId:bridge.agent.resourceId,resourceType:"runtime-agent"});
  const input=object(stored?.input),result=object(stored?.result);
  if(!stored||stored.resultId!==route.resultId||stored.projectId!==resource.projectId||stored.resourceId!==bridge.agent.resourceId||stored.resourceType!=="runtime-agent"||input.actor!==access.actor||input.agentId!==bridge.agent.agentId||object(input.applicationBinding).resourceId!==undefined&&object(input.applicationBinding).resourceId!==resource.resourceId||!bridge.tools.includes(stored.tool.name))throw new HttpRouteError("result reference is outside this application's authorized scope",404);
  if(stored.sha256!==expectedSha256||! /^[a-f0-9]{64}$/u.test(stored.sha256))throw new HttpRouteError("application result seal changed",409);
  if(result.ok===false)throw new HttpRouteError("application result is unsuccessful",422);
  await requireDrawingDocumentResultSourceAccess(request,{auth,projects:context.projects,agents:context.agents,tools:context.tools,allowedSourceResourceIds:bridge.resourceIds},stored);
  await requireOptionalToolResultSourceAccess(request,{auth,projects:context.projects,agents:context.agents,tools:context.tools},stored);
  await requireReadonlyTaskResultSourceAccess(request,{auth,projects:context.projects},stored);
  await requireDrawingGeoreferenceResultSourceAccess(request,{auth,projects:context.projects,agents:context.agents,tools:context.tools},stored);
  const fileSources:Array<{fileId:string;sha256:string;resourceId?:string}>=[];
  if(Array.isArray(input.sources)&&input.sources.some(item=>typeof object(item).fileId==="string")){
    const references=z.array(z.object({fileId:z.string().min(1).max(200),sha256:z.string().regex(/^[a-f0-9]{64}$/u)}).strict()).min(1).max(8).safeParse(input.sources);
    if(!references.success||new Set(references.data.map(source=>source.fileId)).size!==references.data.length)throw new HttpRouteError("application result source references are invalid",409);
    for(const reference of references.data){const sealedSource=Array.isArray(result.sources)?result.sources.map(object).find(source=>source.fileId===reference.fileId):undefined;
      if(sealedSource&&sealedSource.sha256!==reference.sha256)throw new HttpRouteError("application result source reference changed",409);
      fileSources.push({...reference,...(typeof sealedSource?.resourceId==="string"?{resourceId:sealedSource.resourceId}:{})});}
  }
  if(typeof input.fileId==="string"){
    const source=object(result.source),drawing=object(result.drawing),sha=source.sourceSha256??drawing.sourceSha256??input.expectedSourceSha256;
    if(typeof sha!=="string"||!/^[a-f0-9]{64}$/u.test(sha))throw new HttpRouteError("file result has no verified source identity",409);
    const sourceResourceId=source.resourceId??drawing.sourceResourceId;
    fileSources.push({fileId:input.fileId,sha256:sha,...(typeof sourceResourceId==="string"?{resourceId:sourceResourceId}:{})});
  }
  for(const reference of fileSources){let authorized=false;
    const sourceResourceId=reference.resourceId;
    if(typeof sourceResourceId==="string"&&!bridge.resourceIds.includes(sourceResourceId))throw new HttpRouteError("result source is outside this application's resources",403);
    if(typeof sourceResourceId==="string"){
      const projects=context.projects!,readMetadata=projects.getResourceFileMetadata;
      if(readMetadata!==undefined){
        if(typeof readMetadata!=="function")throw new HttpRouteError("application source metadata service is unavailable",503);
        const file=await readMetadata.call(projects,resource.projectId,sourceResourceId,reference.fileId,access.accessOptions);
        if(!file)throw new HttpRouteError("result source is outside this application's resources",403);
        if(file.projectId!==resource.projectId||file.resourceId!==sourceResourceId||file.fileId!==reference.fileId)
          throw new HttpRouteError("application result source file identity changed",409);
        if(file.sha256!==reference.sha256)throw new HttpRouteError("application result source file changed",409);
        continue;
      }
    }
    for(const resourceId of typeof sourceResourceId==="string"?[sourceResourceId]:bridge.resourceIds){let cursor:string|undefined;const cursors=new Set<string>();
      for(let count=0;count<20;count++){const page=await context.projects!.listResourceFiles(resource.projectId,resourceId,{...access.accessOptions,limit:200,cursor});const file=page.items.find(file=>file.fileId===reference.fileId);
        if(file){if(file.sha256!==reference.sha256)throw new HttpRouteError("application result source file changed",409);authorized=true;break;}cursor=page.page.nextCursor??undefined;
        if(!cursor)break;if(cursors.has(cursor))throw new HttpRouteError("application file directory repeated a cursor",409);cursors.add(cursor);if(count===19)throw new HttpRouteError("application file directory exceeds its bounded lookup",413);
      }if(authorized)break;
    }
    if(!authorized)throw new HttpRouteError("result source is outside this application's resources",403);
  }
  // Only this already-authorized operation's public DTO is returned. Runtime
  // identity, provider/tool configuration and credentials stay on the server.
  // The host retains this original execution request as an independent match
  // expectation, including after its bounded local result cache is evicted.
  return {stored,result,projects:context.projects!,access:access.accessOptions,
    authorityIdentity:structuredClone({actor:access.actor,organizationId:access.organizationId,spaceId:access.spaceId,
      resourceId:resource.resourceId,version:publication.version,artifactSha256:publication.artifact.sha256,bridge,
      principal:{id:principal.id,groups:principal.groups??[],permissions:principal.permissions??[],markingIds:principal.markingIds??[]}})};
}
