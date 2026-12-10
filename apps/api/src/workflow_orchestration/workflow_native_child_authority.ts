import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformPrincipal} from "#shared/identity";
import type {WorkflowNode} from "#shared/workflow-orchestration";
import type {WorkflowRunCheckpoint} from "./workflow_run_model.js";
import type {NativeWorkflowCredentialSelection,NativeWorkflowCredentialPurpose} from "../platform/operations/platform_operation_native_workflow_credential.js";
import {platformOperationAuthorityDigest as hash} from "../platform/operations/platform_operation_project_authority.js";
import {copyPlatformModelAccessContext} from "../platform/model-resources/platform_model_access_context.js";
import type {ExecutionServices} from "./workflow_execution_service.js";
import {requireWorkflowNativeOwner} from "./workflow_native_authority.js";
import {resolveWorkflowProjectAccess} from "./workflow_execution_access.js";
import {resolveWorkflowInvocationInputs} from "./workflow_run_transitions.js";
import {WorkflowRunError,workflowRunDefinition,workflowToken} from "./workflow_run_model.js";
import {assertWorkflowNativeIntent,nativeIntentSha} from "./workflow_native_operation_model.js";
export interface WorkflowNativeChildAuthorityWitness {
 principal:PlatformPrincipal;
 checkpoint:WorkflowRunCheckpoint;
 node:Extract<WorkflowNode,{kind:"operation"}>;
}
/** Request-local evidence from the final parent/canonical/Project checks, never a reusable grant. */
export async function resolveWorkflowNativeChildAuthority(services:ExecutionServices,selection:Readonly<NativeWorkflowCredentialSelection>,sourceAccess:PlatformObjectSetAccessRequest,purpose:NativeWorkflowCredentialPurpose):Promise<WorkflowNativeChildAuthorityWitness>{
 const scope={organizationId:sourceAccess.organizationId!,spaceId:sourceAccess.spaceId!,projectId:selection.projectId};
 if(!scope.organizationId||!scope.spaceId||sourceAccess.projectId!==scope.projectId||sourceAccess.resourceId!==selection.target.resourceId||sourceAccess.resourceType!==selection.target.resourceType)throw new WorkflowRunError("native_child_forbidden");
 const run=await services.store.get(scope,selection.runId),checkpoint=run?.checkpoint;
 if(!checkpoint||!checkpoint.authority||checkpoint.schemaVersion!==2||checkpoint.workflowId!==selection.workflowId||checkpoint.workflowVersion!==selection.workflowVersion||checkpoint.definitionDigest!==selection.definitionDigest)throw new WorkflowRunError("native_child_forbidden");
 const projectAccess={...sourceAccess};delete projectAccess.resourceId;delete projectAccess.resourceType;copyPlatformModelAccessContext(sourceAccess,projectAccess);
 const options=await requireWorkflowNativeOwner(services,scope,checkpoint,{access:projectAccess,origin:checkpoint.authority.origin},purpose!=="read",purpose);
 const access=await resolveWorkflowProjectAccess(scope,checkpoint.requesterId,purpose==="read"?"read":"write",services,undefined,options);
 const version=await services.catalog.getVersion(scope,checkpoint.workflowId,checkpoint.workflowVersion);if(!version)throw new WorkflowRunError("workflow_version_unavailable");
 const definition=workflowRunDefinition(version,checkpoint),node=definition.nodes.find(node=>node.id===selection.nodeId);
 if(!node||node.kind!=="operation"||hash(node.operation)!==hash(selection.operation)||hash(node.target)!==hash(selection.target))throw new WorkflowRunError("native_child_mismatch");
 const intent=checkpoint.nativeIntent,receipt=checkpoint.outputReceipts?.[selection.nodeId],pending=intent&&hash(intent.selection)===hash(selection);
 if(pending){
  assertWorkflowNativeIntent(checkpoint,intent);
  if(selection.parentAuthorityFingerprint!==hash(checkpoint.authority)||selection.parentExpiresAt!==new Date(checkpoint.authority.admission.expiresAt).toISOString())throw new WorkflowRunError("native_parent_authority_changed");
  if(purpose==="use"&&(!["invoking","waiting_native"].includes(checkpoint.status)||checkpoint.cancellationRequestedAt||!intent.admissionStarted))throw new WorkflowRunError("native_parent_not_dispatchable");
  if(purpose==="control"&&(checkpoint.status!=="cancel_requested"||!checkpoint.cancellationRequestedAt))throw new WorkflowRunError("native_parent_control_forbidden");
  if(purpose==="read"&&!["invoking","waiting_native","cancel_requested"].includes(checkpoint.status))throw new WorkflowRunError("native_child_forbidden");
 }else{
  if(purpose!=="read"||!receipt||receipt.kind!=="operation"||hash(receipt.selection)!==hash(selection)||receipt.workflowRunId!==checkpoint.runId||receipt.nodeId!==node.id||receipt.invocationId!==selection.invocationId||!Object.hasOwn(checkpoint.outputs,node.id)||hash(checkpoint.outputs[node.id])!==receipt.outputsSha256)throw new WorkflowRunError("native_child_forbidden");
 }
 const inputs=resolveWorkflowInvocationInputs(node,checkpoint),request={...inputs,...node.requestPins,idempotencyKey:`wf-${workflowToken(checkpoint.runId,node.id,selection.invocationId,String(selection.runAttempt))}`};
 if(hash(request)!==selection.requestSha256)throw new WorkflowRunError("native_request_mismatch");
 const {intentSha256,...base}=selection;if(nativeIntentSha(base,node.output)!==intentSha256)throw new WorkflowRunError("native_intent_mismatch");
 const latest=await services.store.get(scope,checkpoint.runId);if(!latest)throw new WorkflowRunError("run_not_found");
 // Heartbeats and ordinary child polling are not a grant change. Recheck semantic parent evidence instead of revision equality.
 const final=latest.checkpoint;
 assertCurrentParent(final);
 const finalOptions=await requireWorkflowNativeOwner(services,scope,final,options,purpose!=="read",purpose);
 const finalAccess=await resolveWorkflowProjectAccess(scope,checkpoint.requesterId,purpose==="read"?"read":"write",services,undefined,finalOptions);
 if(!finalAccess.objectAccess.principal)throw new WorkflowRunError("native_child_forbidden");
 // Project and canonical resolution above contain IO. A cancellation or a new authority floor
 // committed during that IO must not escape inside an otherwise current principal witness.
 const head=await services.store.get(scope,checkpoint.runId);if(!head)throw new WorkflowRunError("run_not_found");
 assertCurrentParent(head.checkpoint);
 if(hash(head.checkpoint.authority)!==hash(final.authority))throw new WorkflowRunError("native_parent_authority_changed");
 const currentRequest={...resolveWorkflowInvocationInputs(node,head.checkpoint),...node.requestPins,idempotencyKey:request.idempotencyKey};
 if(hash(currentRequest)!==selection.requestSha256)throw new WorkflowRunError("native_request_mismatch");
 return {principal:finalAccess.objectAccess.principal,checkpoint:head.checkpoint,node};
 function assertCurrentParent(current:WorkflowRunCheckpoint):void {
  const intent=current.nativeIntent,receipt=current.outputReceipts?.[selection.nodeId];
  const sameIntent=intent&&hash(intent.selection)===hash(selection)&&hash(intent.request)===selection.requestSha256;
  const sameReceipt=receipt?.kind==="operation"&&hash(receipt.selection)===hash(selection)&&Object.hasOwn(current.outputs,selection.nodeId)&&receipt.outputsSha256===hash(current.outputs[selection.nodeId]);
  if(current.workflowId!==selection.workflowId||current.workflowVersion!==selection.workflowVersion||current.definitionDigest!==selection.definitionDigest||(purpose==="read"?!sameIntent&&!sameReceipt:!sameIntent))throw new WorkflowRunError("native_parent_changed");
  if(sameIntent&&(hash(current.authority)!==selection.parentAuthorityFingerprint||new Date(current.authority!.admission.expiresAt).toISOString()!==selection.parentExpiresAt))throw new WorkflowRunError("native_parent_authority_changed");
  if(purpose==="use"&&(!["invoking","waiting_native"].includes(current.status)||current.cancellationRequestedAt||!intent?.admissionStarted))throw new WorkflowRunError("native_parent_not_dispatchable");
  if(purpose==="control"&&(current.status!=="cancel_requested"||!current.cancellationRequestedAt))throw new WorkflowRunError("native_parent_control_forbidden");
  if(purpose==="read"&&sameIntent&&!sameReceipt&&!["invoking","waiting_native","cancel_requested"].includes(current.status))throw new WorkflowRunError("native_child_forbidden");
 }
}
/** Native child workers reopen a committed parent capability, never a client run/node declaration. */
export async function authorizeWorkflowNativeChild(services:ExecutionServices,selection:Readonly<NativeWorkflowCredentialSelection>,sourceAccess:PlatformObjectSetAccessRequest,purpose:NativeWorkflowCredentialPurpose):Promise<PlatformPrincipal>{
 return (await resolveWorkflowNativeChildAuthority(services,selection,sourceAccess,purpose)).principal;
}
