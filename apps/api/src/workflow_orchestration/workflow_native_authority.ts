import type {WorkflowOperationOutputReceipt} from "./workflow_native_operation_model.js";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformOperationIdentity} from "#shared/platform-operations";
import type {NativeOperationCredentialAuthority,NativeOperationCredentialAdmission,NativeOperationCredentialBinding} from "../platform/operations/platform_operation_native_credential.js";
import {copyPlatformModelAccessContext,bindPlatformModelAccessContext,capturePlatformModelAuthorityCredential,readPlatformModelAccessContext,platformModelAccessHasAdditionalAuthority} from "../platform/model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../platform/identity/access/platform_principal_authority.js";
import {platformOperationAuthorityDigest} from "../platform/operations/platform_operation_project_authority.js";
import {WorkflowRunError,type WorkflowRunCheckpoint} from "./workflow_run_model.js";

export type WorkflowNativeAction="start"|"execute"|"status"|"list"|"decide"|"cancel"|"retry"|"result"|"native-result"|"native-catalog";
export type WorkflowNativeOrigin={kind:"operation";identity:Omit<PlatformOperationIdentity,"generation">;surface:"http"|"mcp"}
  | {kind:"native_http";action:WorkflowNativeAction;version:"1.0.0"};
export interface WorkflowNativeInvocationOptions {access:PlatformObjectSetAccessRequest;origin:WorkflowNativeOrigin;signal?:AbortSignal}
export type WorkflowOutputReceipt=WorkflowLogicOutputReceipt|WorkflowOperationOutputReceipt;
export interface WorkflowLogicOutputReceipt {
  kind:"logic"; invocationId:string; nodeId:string; workflowRunId:string; functionId:string; functionVersion:string;
  definitionSha256:string; nativeRunId:string; outputsSha256:string; inputsSha256:string; nativeInputsSha256:string; projectId:string; resourceId:string; resourceType:string;
  artifact?:{buildId:string;artifactSha256:string}; sourceProofVersion:"logic-native-output-v1";
}
export type {WorkflowBusinessResult,WorkflowResultSelection} from "#shared/workflow-orchestration";
export interface WorkflowRunAuthority {admission:NativeOperationCredentialAdmission;binding:NativeOperationCredentialBinding;initialOrigin:WorkflowNativeOrigin;origin:WorkflowNativeOrigin}
export interface WorkflowNativeAuthorityServices {
  credentialAuthority?:NativeOperationCredentialAuthority;
  assertOperationContract?:(origin:WorkflowNativeOrigin,access:PlatformObjectSetAccessRequest,purpose?:"read"|"use"|"control")=>void|Promise<void>;
}
const hash=platformOperationAuthorityDigest;
export function workflowNativeBinding(checkpoint:WorkflowRunCheckpoint,authority:Pick<WorkflowRunAuthority,"initialOrigin"|"origin">):NativeOperationCredentialBinding {
  return {domain:"workflow",operation:authority.origin.kind==="operation"?authority.origin.identity.apiName:`native.workflow.${authority.origin.action}.v1`,projectId:checkpoint.projectId,
    request:{runId:checkpoint.runId,requesterId:checkpoint.requesterId,workflowId:checkpoint.workflowId,workflowVersion:checkpoint.workflowVersion,
      definitionDigest:checkpoint.definitionDigest,inputSha256:hash(checkpoint.input),attempt:checkpoint.attempt??1,initialOrigin:authority.initialOrigin,origin:authority.origin}};
}
export function assertWorkflowNativeAction(options:WorkflowNativeInvocationOptions|undefined,action:WorkflowNativeAction):void {
  if(!options)throw new WorkflowRunError("original_credential_forbidden");
  const permitted=options.origin.kind==="native_http"?action!=="execute"&&options.origin.action===action:action==="execute"?options.origin.identity.apiName==="platform.workflow.execute.v1"&&options.origin.identity.version==="1.0.0":["native-result","native-catalog"].includes(action)?options.origin.identity.apiName===(action==="native-result"?"platform.workflow.native.read-result.v1":"platform.workflow.native.catalog.v1")&&options.origin.identity.version==="1.0.0":(options.origin.identity.apiName===`platform.workflow.${action}.v1`&&options.origin.identity.version==="1.0.0")||(options.origin.identity.apiName===`platform.workflow.${action}.v2`&&options.origin.identity.version==="2.0.0");
  if(!permitted)throw new WorkflowRunError("original_credential_forbidden");
}
export async function assertWorkflowOrigin(services:WorkflowNativeAuthorityServices,origin:WorkflowNativeOrigin,access:PlatformObjectSetAccessRequest,purpose:"read"|"use"|"control"="use"):Promise<void> {
  if(origin?.kind==="operation") {if(!services.assertOperationContract)throw new WorkflowRunError("execution_authority_unavailable");await services.assertOperationContract(origin,access,purpose);}
  else if(origin?.kind!=="native_http"||origin.version!=="1.0.0"||!["start","status","list","decide","cancel","retry","result","native-result","native-catalog"].includes(origin.action))throw new WorkflowRunError("original_credential_forbidden");
}
export async function requireWorkflowNativeCaller(scope:{organizationId:string;spaceId:string;projectId:string},actorId:string,options:WorkflowNativeInvocationOptions|undefined,write=false):Promise<WorkflowNativeInvocationOptions> {
  if(!options||options.access.organizationId!==scope.organizationId||options.access.spaceId!==scope.spaceId||options.access.projectId!==scope.projectId
    ||options.access.resourceId||options.access.resourceType||options.access.principal?.id!==actorId)throw new WorkflowRunError("original_credential_forbidden");
  const consumer=readPlatformModelAccessContext(options.access);
  if(!consumer||consumer.actorId!==actorId||write&&(options.access.principal.source!=="verified_session"||platformModelAccessHasAdditionalAuthority(options.access)))throw new WorkflowRunError("original_credential_forbidden");
  let principal;
  try {principal=await consumer.resolvePrincipal(actorId,scope);}catch {throw new WorkflowRunError("original_credential_forbidden");}
  if(!principal||principal.id!==actorId)throw new WorkflowRunError("original_credential_forbidden");
  const access={...options.access,principal:intersectPlatformPrincipal(principal,options.access.principal)};copyPlatformModelAccessContext(options.access,access);
  return {...options,access};
}
export async function captureWorkflowNativeAuthority(services:WorkflowNativeAuthorityServices,checkpoint:WorkflowRunCheckpoint,options:WorkflowNativeInvocationOptions,initialOrigin=options.origin):Promise<WorkflowRunAuthority> {
  if(!services.credentialAuthority)throw new WorkflowRunError("execution_authority_unavailable");
  await requireWorkflowNativeCaller({organizationId:options.access.organizationId!,spaceId:options.access.spaceId!,projectId:checkpoint.projectId},checkpoint.requesterId,options,true);
  await assertWorkflowOrigin(services,initialOrigin,options.access);await assertWorkflowOrigin(services,options.origin,options.access);
  const base={initialOrigin:structuredClone(initialOrigin),origin:structuredClone(options.origin)},binding=workflowNativeBinding(checkpoint,base);
  try {const access={...options.access,mode:"use" as const};copyPlatformModelAccessContext(options.access,access);return {...base,binding,admission:await services.credentialAuthority.capture(access,binding)};}catch {throw new WorkflowRunError("original_credential_forbidden");}
}
export async function restoreWorkflowNativeAuthority(services:WorkflowNativeAuthorityServices,scope:{organizationId:string;spaceId:string;projectId:string},checkpoint:WorkflowRunCheckpoint,purpose:"read"|"use"|"control"="use"):Promise<WorkflowNativeInvocationOptions> {
  const authority=checkpoint.authority;
  if(!services.credentialAuthority)throw new WorkflowRunError("execution_authority_unavailable");
  if(checkpoint.schemaVersion!==2||!authority||authority.admission.actor!==checkpoint.requesterId||authority.admission.organizationId!==scope.organizationId
    ||authority.admission.spaceId!==scope.spaceId||checkpoint.projectId!==scope.projectId||hash(authority.binding)!==hash(workflowNativeBinding(checkpoint,authority)))throw new WorkflowRunError("original_credential_forbidden");
  let consumer;
  try {consumer=await services.credentialAuthority.resolve(authority.admission,authority.binding);}catch {throw new WorkflowRunError("original_credential_forbidden");}
  if(consumer.principal.id!==checkpoint.requesterId)throw new WorkflowRunError("original_credential_forbidden");
  const access=bindPlatformModelAccessContext({organizationId:scope.organizationId,spaceId:scope.spaceId,projectId:scope.projectId,mode:"use" as const,principal:consumer.principal},consumer,async()=>{
    const principal=await consumer.resolvePrincipal(checkpoint.requesterId,scope);if(!principal)throw new WorkflowRunError("original_credential_forbidden");
    return {reference:structuredClone(authority.admission.credential),principal,expiresAt:new Date(authority.admission.expiresAt).toISOString()};
  });
  await assertWorkflowOrigin(services,authority.initialOrigin,access,purpose);await assertWorkflowOrigin(services,authority.origin,access,purpose);
  return {access,origin:authority.origin};
}
export async function requireWorkflowNativeOwner(services:WorkflowNativeAuthorityServices,scope:{organizationId:string;spaceId:string;projectId:string},checkpoint:WorkflowRunCheckpoint,options:WorkflowNativeInvocationOptions|undefined,write=false,purpose:"read"|"use"|"control"=write?"use":"read"):Promise<WorkflowNativeInvocationOptions> {
  const caller=await requireWorkflowNativeCaller(scope,checkpoint.requesterId,options,write);const original=await restoreWorkflowNativeAuthority(services,scope,checkpoint,purpose);
  let captured;
  try {captured=await capturePlatformModelAuthorityCredential(caller.access);}catch {throw new WorkflowRunError("original_credential_forbidden");}
  if(!captured||hash(captured.reference)!==hash(checkpoint.authority!.admission.credential))throw new WorkflowRunError("original_credential_forbidden");
  const access={...caller.access,principal:intersectPlatformPrincipal(original.access.principal!,caller.access.principal!)};copyPlatformModelAccessContext(caller.access,access);
  return {...caller,access};
}
