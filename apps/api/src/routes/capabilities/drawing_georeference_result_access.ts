import type {IncomingMessage} from "node:http";
import type {ToolResultRecord} from "#shared";
import {drawingGeoreferenceSourceFingerprint,parseDrawingGeoreferenceRegistration,parseDrawingGeoreferenceSource} from "#shared/applications";
import type {PlatformToolService} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformAgentStudioService} from "../../platform/agents/platform_agent_contract.js";
import {HttpRouteError} from "../../http/route_helpers.js";
import {canonicalApplicationJson} from "../../platform/applications/runtime/free_application_json.js";
import {DRAWING_GEOREFERENCE_TOOL_NAME,DrawingGeoreferenceAccessError,DrawingGeoreferenceUnavailableError,loadDrawingGeoreferenceOrigin,resolveDrawingGeoreferenceAuthority,
  type DrawingGeoreferenceFileSource} from "../../platform/applications/capabilities/drawing_georeference_authority.js";
import {requireToolResultProjectFileSourceAccess,type ToolResultSourceAccessContext} from "./tool_result_source_access.js";

const object=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const validSha=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/u.test(v);
const validId=(v:unknown):v is string=>typeof v==="string"&&v.length>0&&v.length<=200&&v.trim()===v;
export type DrawingGeoreferenceResultAccessContext=ToolResultSourceAccessContext&{
  agents?:Pick<PlatformAgentStudioService,"getPublishedApp">;tools?:Pick<PlatformToolService,"getResult">;
};
/** Optional capability guard for getResult, artifact and application-result open. No original file bytes are read. */
export async function requireDrawingGeoreferenceResultSourceAccess(request:IncomingMessage,context:DrawingGeoreferenceResultAccessContext,record:ToolResultRecord):Promise<void>{
  if(record.tool.name!==DRAWING_GEOREFERENCE_TOOL_NAME)return;
  const unavailable=()=>new HttpRouteError("The drawing map registration or its current source binding is unavailable.",409);
  const input=object(record.input),result=object(record.result),origin=object(result.origin),source=object(result.source),binding=object(input.applicationBinding);
  // Failed runs may still have private anchors in their request. They cannot be durably reopened as a presentation.
  if(result.ok!==true||result.kind!=="drawing_georeference"||result.schemaVersion!==1||result.status!=="manual_registration"||result.quantityEligible!==false||result.independentAccuracyVerified!==false
    ||record.resourceType!=="runtime-agent"||source.sourceScope!=="project_file"||source.projectId!==record.projectId||!validSha(source.sourceSha256)
    ||origin.resultId!==input.resultId||origin.sha256!==input.expectedResultSha256||source.sourceSha256!==input.expectedSourceSha256
    ||!Array.isArray(result.sources)||result.sources.length!==1)throw unavailable();
  const ref=object(result.sources[0]);
  if(!validId(ref.resourceId)||!validId(ref.fileId)||!validSha(ref.sha256)
    ||ref.sizeBytes!==undefined&&(typeof ref.sizeBytes!=="number"||!Number.isSafeInteger(ref.sizeBytes)||ref.sizeBytes<1)
    ||ref.resourceId!==source.resourceId||ref.fileId!==source.fileId||ref.sha256!==source.sourceSha256)throw unavailable();
  if(!context.tools?.getResult||!context.agents?.getPublishedApp||!context.auth?.resolveObjectSecurityPrincipal||!context.projects)throw new HttpRouteError("Drawing map source reauthorization is unavailable.",503);
  const references:DrawingGeoreferenceFileSource[]=[{resourceId:ref.resourceId,fileId:ref.fileId,sha256:ref.sha256,...(ref.sizeBytes===undefined?{}:{sizeBytes:ref.sizeBytes as number})}];
  const access=await requireToolResultProjectFileSourceAccess(request,context,record,references);
  if(input.actor!==access.actor)throw new HttpRouteError("The drawing map registration belongs to another actor.",404);
  const services={projects:()=>context.projects,agents:()=>context.agents,auth:()=>context.auth,getResult:context.tools.getResult.bind(context.tools)};
  try{
    const authority=await resolveDrawingGeoreferenceAuthority({projectId:record.projectId!,actor:access.actor!,access,binding,agentId:input.agentId,agentResourceId:record.resourceId,resourceType:record.resourceType},services);
    if(canonicalApplicationJson(result.application)!==canonicalApplicationJson(authority.application))throw unavailable();
    const original=await loadDrawingGeoreferenceOrigin(authority,services,{resultId:String(origin.resultId),sha256:String(origin.sha256),sourceSha256:String(source.sourceSha256)});
    if(origin.toolName!==original.record.tool.name||canonicalApplicationJson(references[0])!==canonicalApplicationJson(original.file)
      ||canonicalApplicationJson(result.previewArtifact??null)!==canonicalApplicationJson(original.previewArtifact??null))throw unavailable();
    const bindingSource=parseDrawingGeoreferenceSource({sourceSha256:source.sourceSha256,coordinateFrame:source.coordinateFrame});
    if(drawingGeoreferenceSourceFingerprint(bindingSource)!==drawingGeoreferenceSourceFingerprint(original.source))throw unavailable();
    const registration=parseDrawingGeoreferenceRegistration(result.registration,original.source),requested=parseDrawingGeoreferenceRegistration(input.registration,original.source);
    if(canonicalApplicationJson(registration)!==canonicalApplicationJson(requested))throw unavailable();
  }catch(error){if(error instanceof HttpRouteError)throw error;if(error instanceof DrawingGeoreferenceAccessError)throw new HttpRouteError(error.message,error.statusCode);
    if(error instanceof DrawingGeoreferenceUnavailableError)throw new HttpRouteError(error.message,503);throw unavailable();}
}
