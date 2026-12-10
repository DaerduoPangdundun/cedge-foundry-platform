import type {IncomingMessage} from "node:http";
import {z} from "zod";
import type {ToolResultRecord} from "#shared";
import type {DrawingDocumentStoredIndexManifest} from "@foundry-platform/drawing-document-engine";
import {isDeepStrictEqual} from "node:util";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import type {PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import type {PlatformAgentStudioService} from "../../platform/agents/platform_agent_contract.js";
import type {PlatformToolService} from "../../core/runtime/platform_runtime_services.js";
import {HttpRouteError} from "../../http/route_helpers.js";
import {requireRouteProjectAccess,type RouteProjectAccessResult} from "../access/route_project_access.js";
import {snapshotDrawingDocumentResult,sameDrawingDocumentResultSnapshot,sameDrawingDocumentManifestSnapshot} from "../../presets/core/drawing_document_result_snapshot.js";
import {parseDrawingDocumentTextMatchRequest,drawingDocumentTextMatchToolResultSchema,validateDrawingDocumentTextMatchToolResult,
  PDF_TEXT_MATCH_LIMITS,type DrawingDocumentTextMatchRequest,type DrawingDocumentTextMatchBinding,type DrawingDocumentTextMatchProfile,
  type DrawingDocumentTextProfileQualification,type DrawingDocumentTextMatchToolResult} from "../../presets/core/platform_core_runtime_drawing_document_text_contract.js";
import type {DrawingDocumentTextApplicationAuthority} from "../../presets/core/platform_core_runtime_drawing_document_text_source.js";

import type {DrawingDocumentTextDirectoryProducerQualification} from "../../presets/core/platform_core_runtime_drawing_document_text_directory.js";
export interface DrawingDocumentTextMatchesResultAccessContext {
  auth?:PlatformAuthService;projects?:PlatformProjectService;
  agents?:Pick<PlatformAgentStudioService,"getPublishedApp">;
  tools?:Pick<PlatformToolService,"getResult"|"getResultArtifact">;allowedSourceResourceIds?:readonly string[];
}
export interface DrawingDocumentTextMatchesIndexAccessSeal {
  origin:ToolResultRecord;filters:NonNullable<Parameters<PlatformToolService["getResult"]>[1]>;manifest:DrawingDocumentStoredIndexManifest;
}
export interface DrawingDocumentTextMatchesResultAccessDependencies {
  /** Inject the existing production guard. This module never imports it, so promotion creates no route import cycle. */
  requireIndexReferenceAccess:(request:IncomingMessage,context:DrawingDocumentTextMatchesResultAccessContext,record:ToolResultRecord,
    source:Record<string,unknown>,reference:Record<string,unknown>,expected:{manifestSha256:unknown;parserProfile:unknown;frame:unknown})=>Promise<DrawingDocumentTextMatchesIndexAccessSeal>;
  profileQualifications:readonly DrawingDocumentTextProfileQualification[];
  textDirectoryProducerQualifications?:readonly DrawingDocumentTextDirectoryProducerQualification[];
  projectionProfiles:readonly DrawingDocumentTextMatchProfile[];
  /** Current App publication/bridge + Agent capabilities, server-resolved independently of cached result JSON. */
  resolveCurrentApplicationAuthority?:(request:IncomingMessage,context:DrawingDocumentTextMatchesResultAccessContext,
    record:ToolResultRecord,access:RouteProjectAccessResult)=>Promise<DrawingDocumentTextApplicationAuthority|null>;
}
export interface DrawingDocumentTextMatchesResultAccessSeal extends DrawingDocumentTextMatchesIndexAccessSeal {
  request:DrawingDocumentTextMatchRequest;binding:DrawingDocumentTextMatchBinding;
}
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const id=(v:unknown):v is string=>typeof v==="string"&&v.length>0&&v.length<=200;
const sha=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/u.test(v);
const positive=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>0;
const unavailable=()=>new HttpRouteError("The sealed native text-match result or its current source/index/application authority is unavailable.",404);
const failureSchema=z.object({ok:z.literal(false),kind:z.literal("drawing_document"),operation:z.literal("search_matches"),
  code:z.string().min(1).max(128),error:z.string().min(1).max(4096),artifacts:z.tuple([]),quantityEligible:z.literal(false),requiresHumanReview:z.literal(true),
  retryable:z.boolean().optional(),retryAfterMs:z.number().int().min(1).max(60000).optional()}).strict();

/** Dedicated cached-result authorization. It never falls through to generic source-only checks. */
export async function requireDrawingDocumentTextMatchesResultAccess(request:IncomingMessage,context:DrawingDocumentTextMatchesResultAccessContext,
  value:ToolResultRecord,dependencies:DrawingDocumentTextMatchesResultAccessDependencies):Promise<DrawingDocumentTextMatchesResultAccessSeal|null>{
  let record:ToolResultRecord,original:Record<string,unknown>;
  try {record=snapshotDrawingDocumentResult(value);original=obj(record.input);}catch {throw unavailable();}
  const raw=obj(record.result);
  if(record.tool.name!=="agent.inspect_drawing_document"||original.operation!=="search_matches"||raw.operation!=="search_matches")throw unavailable();
  if(raw.ok===false){
    // Invalid input can legitimately create a failed run, so it need not parse
    // as a valid source request. Strict failure shape forbids hidden document,
    // match, native geometry or binary artifact content under an ok:false flag.
    if(Buffer.byteLength(JSON.stringify(raw))>8192||!failureSchema.safeParse(raw).success)throw unavailable();return null;
  }
  let reference:DrawingDocumentTextMatchRequest,body:DrawingDocumentTextMatchToolResult;
  try {
    reference=parseDrawingDocumentTextMatchRequest(original);
    if(Buffer.byteLength(JSON.stringify(raw))>PDF_TEXT_MATCH_LIMITS.responseBytes+8192)throw new Error("Result budget");
    body=drawingDocumentTextMatchToolResultSchema.parse(raw);
  }catch {throw unavailable();}
  if(!id(record.projectId)||!id(record.resourceId)||record.resourceType!=="runtime-agent"||!id(record.resultId)||!sha(record.sha256)
    ||!id(original.actor)||!id(original.agentId)||original.projectId!==undefined&&original.projectId!==record.projectId
    ||original.resourceId!==undefined&&original.resourceId!==record.resourceId||original.resourceType!==undefined&&original.resourceType!==record.resourceType)throw unavailable();
  if(!context.auth||!context.projects||!context.tools?.getResult||!context.tools.getResultArtifact)
    throw new HttpRouteError("The current native text-match result authorization service is unavailable.",503);
  const allowedResources=()=>{
    if(context.allowedSourceResourceIds!==undefined&&(!Array.isArray(context.allowedSourceResourceIds)||context.allowedSourceResourceIds.length>100
      ||context.allowedSourceResourceIds.some(v=>!id(v))))throw unavailable();
    return context.allowedSourceResourceIds===undefined?undefined:[...context.allowedSourceResourceIds];
  };
  const freshAccess=async()=>{
    const auth={...context.auth!,currentSession:context.auth!.currentSession.bind(context.auth)};
    const access=await requireRouteProjectAccess(request,{auth,projects:context.projects,scope:{projectId:record.projectId,resourceId:record.resourceId,resourceType:"runtime-agent"},mode:"read",area:"native text-match Agent"});
    if(access.actor!==original.actor||!access.resource||access.resource.projectId!==record.projectId||access.resource.resourceId!==record.resourceId)throw unavailable();
    return access;
  };
  const firstAccess=await freshAccess(),filters={projectId:record.projectId,resourceId:record.resourceId,resourceType:record.resourceType,
    organizationId:firstAccess.organizationId,spaceId:firstAccess.spaceId};
  const resolveApp=async(access:RouteProjectAccessResult)=>{
    if(original.applicationBinding===undefined)return null;
    if(!dependencies.resolveCurrentApplicationAuthority)throw unavailable();
    let application;try {application=await dependencies.resolveCurrentApplicationAuthority(request,context,record,access);}catch {throw unavailable();}
    const binding=obj(original.applicationBinding);
    if(!application||application.resourceId!==binding.resourceId||!positive(binding.version)||!positive(application.version)||application.version<binding.version
      ||!sha(application.artifactSha256)||application.agentId!==original.agentId||application.agentResourceId!==record.resourceId
      ||!positive(application.agentVersion)||!Array.isArray(application.sourceResourceIds)||application.sourceResourceIds.length>100
      ||application.sourceResourceIds.some(v=>!id(v)))throw unavailable();
    try {return snapshotDrawingDocumentResult(application);}catch {throw unavailable();}
  };
  const initialAllowed=allowedResources(),application=await resolveApp(firstAccess);
  const getOrigin=async()=>{
    let origin;try {origin=await context.tools!.getResult(reference.indexResultId,filters);}catch {throw unavailable();}
    if(!origin||origin.resultId!==reference.indexResultId||origin.sha256!==reference.indexResultSha256||origin.projectId!==record.projectId
      ||origin.resourceId!==record.resourceId||origin.resourceType!==record.resourceType)throw unavailable();
    try {return snapshotDrawingDocumentResult(origin);}catch {throw unavailable();}
  };
  const preliminary=await getOrigin(),originResult=obj(preliminary.result),originSource=obj(originResult.source),originIndex=obj(originResult.index),originPage=obj(originResult.page);
  if(originResult.ok!==true||originResult.kind!=="drawing_document"||originResult.operation!=="index"||!id(originSource.resourceId)
    ||initialAllowed&&!initialAllowed.includes(originSource.resourceId)||application&&!application.sourceResourceIds.includes(originSource.resourceId))throw unavailable();
  // All expected source/frame/parser/manifest values are from the independently
  // scoped origin. They become authority only after the injected guard verifies
  // the actual origin manifest bytes and rechecks current source/index access.
  const originExpected={manifestSha256:originIndex.manifestSha256,parserProfile:originIndex.parserProfile,frame:originPage.coordinateFrame};
  const guardedContext={...context,allowedSourceResourceIds:initialAllowed,
    auth:{...context.auth,currentSession:context.auth.currentSession.bind(context.auth)}};
  const guard=async()=>{
    let seal;try {seal=await dependencies.requireIndexReferenceAccess(request,guardedContext,record,originSource,{...reference},originExpected);}catch(error){
      if(error instanceof HttpRouteError&&error.status===503)throw error;throw unavailable();}
    if(!sameDrawingDocumentResultSnapshot(seal.origin,preliminary))throw unavailable();return seal;
  };
  const sealed=await guard(),manifest=sealed.manifest;
  if(!manifest.summary.complete||!manifest.summary.textComplete||manifest.header.sourceSha256!==reference.expectedSourceSha256
    ||manifest.header.pageNumber!==reference.pageNumber)throw unavailable();
  const qualification=dependencies.profileQualifications.find(v=>v.parserProfile===manifest.header.parserProfile),profile=dependencies.projectionProfiles.find(v=>v.sha256===body.textMatches.profile.sha256);
  if(!qualification||qualification.parserVersion!==manifest.header.parserVersion||qualification.indexSchema!==manifest.header.schemaVersion
    ||qualification.textOrder!=="native-rawdict-line-span-part-order"||qualification.coordinatePolicy!=="original-page-rotation-y-up-round6"||!profile)throw unavailable();
  const sourceFields=["sourceScope","projectId","resourceId","fileId","fileName","sourceSha256","sizeBytes"];
  const source=Object.fromEntries(sourceFields.map(key=>[key,originSource[key]])) as unknown as DrawingDocumentTextMatchToolResult["source"];
  const binding={sourceSha256:manifest.header.sourceSha256,pageNumber:manifest.header.pageNumber,parserProfile:manifest.header.parserProfile,
    pageFingerprint:manifest.coordinateFrame.pageFingerprint,indexResultId:sealed.origin.resultId,indexResultSha256:sealed.origin.sha256,indexManifestSha256:String(originIndex.manifestSha256)};
  // Pooled storage retains the qualified native-v1 header, but never inherits a v1 text-directory grant.
  if(manifest.schemaVersion==="drawing-document-index.v2"&&(reference.searchMode!==undefined||originIndex.nativeTextDirectory!==undefined))throw unavailable();
  try {validateDrawingDocumentTextMatchToolResult(body,{...(manifest.schemaVersion==="drawing-document-index.v1"?{manifest}:{}),originDirectoryDescriptor:originIndex.nativeTextDirectory,textDirectoryProducerQualifications:dependencies.textDirectoryProducerQualifications,request:reference,binding,canonicalFrame:manifest.coordinateFrame,summary:manifest.summary,
    profileQualifications:dependencies.profileQualifications,projectionProfile:profile,source});}catch {throw unavailable();}
  const latestAccess=await freshAccess();
  if(latestAccess.organizationId!==firstAccess.organizationId||latestAccess.spaceId!==firstAccess.spaceId
    ||!sameDrawingDocumentResultSnapshot(await resolveApp(latestAccess),application)||!sameDrawingDocumentResultSnapshot(allowedResources(),initialAllowed))throw unavailable();
  // Reopen the same immutable manifest/source after the local DTO check and
  // App/Agent reauthorization. Geometry chunks and PDF bytes remain unopened.
  const finalSeal=await guard();
  if(finalSeal.manifest.schemaVersion!==manifest.schemaVersion||!(manifest.schemaVersion==="drawing-document-index.v1"
    ? finalSeal.manifest.schemaVersion==="drawing-document-index.v1"&&sameDrawingDocumentManifestSnapshot(finalSeal.manifest,manifest)
    : isDeepStrictEqual(finalSeal.manifest,manifest)))throw unavailable();
  let current;try {current=await context.tools.getResult(record.resultId,filters);}catch {throw unavailable();}
  if(!current||!sameDrawingDocumentResultSnapshot(current,record)||!sameDrawingDocumentResultSnapshot(value,record)
    ||!sameDrawingDocumentResultSnapshot(await getOrigin(),preliminary))throw unavailable();
  return {...finalSeal,request:reference,binding};
}
