import {z} from "zod";
import {drawingGeoreferenceSourceFingerprint,parseDrawingGeoreferenceRegistration} from "#shared/applications";
import type {PlatformToolRun} from "../../core/runtime/platform_runtime_services.js";
import {projectAccessFromAgentInput,projectIdFromAgentInput,recordValue,toolCall} from "./platform_core_runtime_tool_helpers.js";
import {PLATFORM_AGENT_GEOREFERENCE_DRAWING_TOOL as TOOL} from "./platform_core_runtime_drawing_georeference_descriptor.js";
import {DrawingGeoreferenceAccessError,DrawingGeoreferenceUnavailableError,drawingGeoreferenceOriginIdentity,loadDrawingGeoreferenceOrigin,resolveDrawingGeoreferenceAuthority,
  type DrawingGeoreferenceServices} from "../../platform/applications/capabilities/drawing_georeference_authority.js";
import {DrawingGeoreferenceProjectionError,projectDrawingGeoreference} from "../../platform/applications/capabilities/drawing_georeference_projection.js";

const sha=z.string().regex(/^[a-f0-9]{64}$/u);
export const drawingGeoreferenceRequestSchema=z.object({resultId:z.string().uuid(),expectedResultSha256:sha,expectedSourceSha256:sha,registration:z.unknown()}).strict();
export async function createDrawingGeoreferenceToolRun(input:unknown,services:DrawingGeoreferenceServices,options:{signal?:AbortSignal}={}):Promise<PlatformToolRun>{
  const completed=(result:Record<string,unknown>,summary:string):PlatformToolRun=>({tool:TOOL,call:toolCall(TOOL,input,summary),result});
  let stage:"authority"|"registration"|"revalidation"="authority";
  try{
    options.signal?.throwIfAborted();const raw=recordValue(input),request=drawingGeoreferenceRequestSchema.parse({resultId:raw.resultId,expectedResultSha256:raw.expectedResultSha256,expectedSourceSha256:raw.expectedSourceSha256,registration:raw.registration});
    if(Buffer.byteLength(JSON.stringify(request))>16*1024)throw new DrawingGeoreferenceAccessError("The georeferencing request exceeds its bounded state contract.",413);
    const initial=projectAccessFromAgentInput(input),projectId=projectIdFromAgentInput(input);
    if(!projectId||!initial.actor||raw.actor!==initial.actor)throw new DrawingGeoreferenceAccessError("Georeferencing requires the server-authenticated application actor.",403);
    const scope={projectId,actor:initial.actor,access:initial,binding:raw.applicationBinding,agentId:raw.agentId,agentResourceId:raw.resourceId,resourceType:raw.resourceType};
    const authority=await resolveDrawingGeoreferenceAuthority(scope,services),reference={resultId:request.resultId,sha256:request.expectedResultSha256,sourceSha256:request.expectedSourceSha256};
    const origin=await loadDrawingGeoreferenceOrigin(authority,services,reference);
    stage="registration";let registration;
    try{registration=parseDrawingGeoreferenceRegistration(request.registration,origin.source);}catch(error){throw new DrawingGeoreferenceAccessError(error instanceof Error?error.message:"Invalid drawing registration.",422);}
    const projection=projectDrawingGeoreference(registration);
    stage="revalidation";options.signal?.throwIfAborted();const current=await resolveDrawingGeoreferenceAuthority(scope,services),fresh=await loadDrawingGeoreferenceOrigin(current,services,reference);
    if(JSON.stringify(current.application)!==JSON.stringify(authority.application)||drawingGeoreferenceOriginIdentity(fresh)!==drawingGeoreferenceOriginIdentity(origin)
      ||drawingGeoreferenceSourceFingerprint(registration.source)!==drawingGeoreferenceSourceFingerprint(fresh.source))throw new DrawingGeoreferenceAccessError("The drawing source, page or application publication changed during registration.");
    const result={ok:true,kind:"drawing_georeference",schemaVersion:1,status:"manual_registration",projectId,application:authority.application,
      origin:{resultId:origin.record.resultId,sha256:origin.record.sha256,toolName:origin.record.tool.name},sources:[origin.file],
      source:{sourceScope:"project_file",projectId,resourceId:origin.file.resourceId,fileId:origin.file.fileId,fileName:origin.fileName,...origin.source},
      registration,...projection,...(origin.previewArtifact?{previewArtifact:origin.previewArtifact}:{}),quantityEligible:false,independentAccuracyVerified:false,
      guidance:"Manual anchor fit only. Residuals describe agreement with the supplied anchors, not independent survey accuracy. The map image uses four-corner display placement; projectionSampling compares a 5x5 grid with bilinear Mercator corner interpolation and does not measure browser rendering error. No source region, length unit or engineering quantity is inferred. Source, page/frame or application/Agent publication changes require a new registration."};
    if(Buffer.byteLength(JSON.stringify(result))>32*1024)throw new DrawingGeoreferenceAccessError("The map presentation exceeds its bounded result contract.",413);
    return completed(result,"Registered a sealed drawing page using explicit user anchors and CRS for map review.");
  }catch(error){if(options.signal?.aborted)throw error;
    const known=error instanceof DrawingGeoreferenceAccessError||error instanceof DrawingGeoreferenceUnavailableError||error instanceof DrawingGeoreferenceProjectionError;
    return completed({ok:false,kind:"drawing_georeference",status:error instanceof DrawingGeoreferenceUnavailableError?"unavailable":stage==="revalidation"?"access_changed":"rejected",
      error:error instanceof z.ZodError?"The georeferencing request violates its bounded contract.":known?error.message:stage==="registration"?"The anchors do not define a supported, non-degenerate drawing registration.":"The current drawing or application authorization is unavailable.",
      quantityEligible:false,independentAccuracyVerified:false},"Drawing map registration did not produce an authorized presentation.");
  }
}
