import type {WorkflowOperationBinding,WorkflowOperationProjection} from "#shared/workflow-orchestration";
import type {PlatformOperationTaskBinding} from "../platform/operations/platform_operation_completion_contract.js";
import type {NativeWorkflowCredentialSelection} from "../platform/operations/platform_operation_native_workflow_credential.js";
import {platformOperationAuthorityDigest as hash} from "../platform/operations/platform_operation_project_authority.js";
import {WorkflowRunError,workflowJson,workflowToken,type WorkflowRunCheckpoint,type WorkflowInvocationCommand,type WorkflowJson} from "./workflow_run_model.js";
export interface WorkflowNativeIntent {version:1;selection:NativeWorkflowCredentialSelection;request:Record<string,WorkflowJson>;projection:WorkflowOperationProjection;binding?:PlatformOperationTaskBinding;admissionStarted?:boolean;nextPollAt?:string;cancelSent?:boolean}
export interface WorkflowOperationOutputReceipt {kind:"operation";sourceProofVersion:"workflow-native-operation-v1";workflowRunId:string;nodeId:string;invocationId:string;nativeRunId:string;inputsSha256:string;outputsSha256:string;selection:NativeWorkflowCredentialSelection;binding:PlatformOperationTaskBinding;projection:WorkflowOperationProjection}
export function nativeIntentSha(selection:Omit<NativeWorkflowCredentialSelection,"intentSha256">,projection:WorkflowOperationProjection){return hash({selection,projection:normalizeWorkflowOperationProjection(projection)});}
export function createWorkflowNativeIntent(checkpoint:WorkflowRunCheckpoint,command:WorkflowInvocationCommand,node:WorkflowOperationBinding&{output:WorkflowOperationProjection}):WorkflowNativeIntent {
 const authority=checkpoint.authority;if(!authority||checkpoint.schemaVersion!==2)throw new WorkflowRunError("original_credential_forbidden");
 if(Object.hasOwn(command.inputs,"idempotencyKey"))throw new WorkflowRunError("operation_input_forbidden");
 for(const [key,value] of Object.entries(node.requestPins))if(Object.hasOwn(command.inputs,key)&&hash(command.inputs[key])!==hash(value))throw new WorkflowRunError("operation_pin_conflict");
 const request=workflowJson({...command.inputs,...node.requestPins,idempotencyKey:`wf-${workflowToken(checkpoint.runId,command.nodeId,command.id,String(checkpoint.attempt??1))}`},256000,24) as Record<string,WorkflowJson>;
 if(request.action==="index"&&node.output.kind!=="native_index"||["page","region"].includes(String(request.action))&&node.output.kind!=="png_window")throw new WorkflowRunError("native_projection_incompatible");
 const base={provider:"platform.workflow.native.v1" as const,projectId:checkpoint.projectId,workflowId:checkpoint.workflowId,workflowVersion:checkpoint.workflowVersion,definitionDigest:checkpoint.definitionDigest,runId:checkpoint.runId,nodeId:command.nodeId,invocationId:command.id,nodeAttempt:command.attempt,runAttempt:checkpoint.attempt??1,
  parentAuthorityFingerprint:hash(authority),parentExpiresAt:new Date(authority.admission.expiresAt).toISOString(),operation:structuredClone(node.operation),target:structuredClone(node.target),requestSha256:hash(request)};
 return {version:1,selection:{...base,intentSha256:nativeIntentSha(base,node.output)},request,projection:normalizeWorkflowOperationProjection(node.output)};
}
export function assertWorkflowNativeIntent(checkpoint:WorkflowRunCheckpoint,intent:WorkflowNativeIntent){
 const command=checkpoint.pendingInvocation,s=intent.selection,{intentSha256,...base}=s;
 if(intent.version!==1||!command||command.kind!=="operation"||s.runId!==checkpoint.runId||s.projectId!==checkpoint.projectId||s.workflowId!==checkpoint.workflowId||s.workflowVersion!==checkpoint.workflowVersion||s.definitionDigest!==checkpoint.definitionDigest||s.nodeId!==command.nodeId||s.invocationId!==command.id||s.nodeAttempt!==command.attempt||s.runAttempt!==(checkpoint.attempt??1)||s.requestSha256!==hash(intent.request)||intentSha256!==nativeIntentSha(base,intent.projection))throw new WorkflowRunError("native_intent_mismatch");
}

export function normalizeWorkflowOperationProjection(value:WorkflowOperationProjection):WorkflowOperationProjection {
 const png=value?.kind==="png_window";if(!png&&value?.kind!=="native_index")throw new WorkflowRunError("native_projection_invalid");
 const allowed=png?["kind","offset","limit"]:["kind","startOrdinal","limit","kinds","text"];
 if(Object.keys(value).some(key=>!allowed.includes(key)))throw new WorkflowRunError("native_projection_invalid");
 const limit=value.limit??(png?131072:100);if(!Number.isSafeInteger(limit)||limit<1||limit>(png?131072:100))throw new WorkflowRunError("native_projection_invalid");
 if(png){const offset=value.offset??0;if(!Number.isSafeInteger(offset)||offset<0||offset>6*1024*1024)throw new WorkflowRunError("native_projection_invalid");return {kind:"png_window",offset,limit};}
 const startOrdinal=value.startOrdinal??0;if(!Number.isSafeInteger(startOrdinal)||startOrdinal<0||startOrdinal>1000000||value.text!==undefined&&(typeof value.text!=="string"||!value.text.length||value.text.length>128)||value.kinds!==undefined&&(!Array.isArray(value.kinds)||value.kinds.length>5||value.kinds.some(kind=>!["vector","text","image","clip","context"].includes(kind))))throw new WorkflowRunError("native_projection_invalid");
 return {kind:"native_index",startOrdinal,limit,...(value.kinds?{kinds:[...value.kinds]}:{}),...(value.text!==undefined?{text:value.text}:{})};
}
