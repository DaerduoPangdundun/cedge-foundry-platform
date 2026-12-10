import type { NativeOperationCredentialAdmission } from "../../operations/platform_operation_native_credential.js";
import {z} from "zod";
import {FreeApplicationTaskError as HttpRouteError} from "../tasks/free_application_task_error.js";
import type {PlatformOperationIdentity,PlatformOperationSurface} from "#shared/platform-operations";

export const FREE_APPLICATION_RESERVED_INPUT=new Set(["projectId","resourceId","resourceType","projectBinding","applicationBinding","taskBinding","agentId","actor","actorGroups","actorPermissions","actorMarkingIds","organizationId","spaceId","credentialActor","principal","toolConfig","toolBinding","cadToolConfiguration","toolConfiguration","toolConfigurations","unrestricted","elevation","sessionSourceAccess","sourceResourceId","sourceId","sourceTypeId"]);
const id=z.string().trim().min(1).max(200),jsonObject=z.record(z.string(),z.json());
export const freeApplicationJobRequestSchema=z.object({
  idempotencyKey:z.string().uuid(),title:z.string().trim().min(1).max(120),
  sources:z.array(z.object({fileId:id,sha256:z.string().regex(/^[a-f0-9]{64}$/u)}).strict()).max(8).default([]),
  steps:z.array(z.object({id:z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/u),tool:id,input:jsonObject,
    fallbackInput:jsonObject.optional()}).strict()).min(1).max(8),
  metadata:jsonObject.default({})
}).strict();
export type FreeApplicationJobRequest=z.infer<typeof freeApplicationJobRequestSchema>;
export type FreeApplicationJobScope={organizationId:string;spaceId:string;actor:string;projectId:string;applicationResourceId:string};
export type FreeApplicationJobResultRef={stepId:string;resultId:string;sha256:string};
export type FreeApplicationJob=FreeApplicationJobRequest&{
  schemaVersion:1|2;jobId:string;requestDigest:string;applicationVersion:number;applicationArtifactSha256:string;
  agentId:string;agentResourceId:string;agentVersion:number;
  status:"queued"|"running"|"completed"|"failed"|"canceled";stage:"queued"|"running"|"completed";
  currentStepId?:string;attempts:number;createdAt:string;updatedAt:string;resultRefs:FreeApplicationJobResultRef[];error?:string;
  /** Running cancellation is acknowledged durably before the current attempt stops. */
  cancellationRequestedAt?:string;cancellationCompletedAt?:string;
  /** Stable admission identity, never an HTTP connection or activation generation. */
  operationBinding?:{operation:Omit<PlatformOperationIdentity,"generation">;surface:PlatformOperationSurface};
  applicationAuthorityFingerprint?:string;
  /** Server-only original authority. Never project into public job/result DTOs. */
  nativeAdmission?:NativeOperationCredentialAdmission;
  currentOperationBinding?:NonNullable<FreeApplicationJob["operationBinding"]>;
  executionSafety?:"not_started"|"dispatching"|"unknown"|"completed";
};
export function assertFreeApplicationJobRequest(value:FreeApplicationJobRequest){
  if(new Set(value.steps.map(step=>step.id)).size!==value.steps.length||new Set(value.sources.map(source=>source.fileId)).size!==value.sources.length)throw new HttpRouteError("task step and source identifiers must be unique",422);
  const request={idempotencyKey:value.idempotencyKey,title:value.title,sources:value.sources,steps:value.steps,metadata:value.metadata};
  if(Buffer.byteLength(JSON.stringify(request))>16*1024)throw new HttpRouteError("application task request is too large",413);
  for(const step of value.steps)for(const input of [step.input,step.fallbackInput].filter(Boolean) as Record<string,unknown>[]){
    if(Object.keys(input).some(key=>FREE_APPLICATION_RESERVED_INPUT.has(key)))throw new HttpRouteError("application tool scope cannot be overridden",422);
    if(typeof input.fileId==="string"&&!value.sources.some(source=>source.fileId===input.fileId))throw new HttpRouteError("task file inputs must declare their source reference",422);
  }
}
