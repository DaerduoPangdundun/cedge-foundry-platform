import type {WorkflowVersionRecord} from "#shared/workflow-orchestration";
import type {NativeWorkflowOperationProvider} from "../platform/operations/platform_operation_native_workflow_provider.js";
import {platformOperationAuthorityDigest as hash} from "../platform/operations/platform_operation_project_authority.js";
import type {WorkflowProjectScope} from "./workflow_catalog_service.js";
import type {WorkflowRunStore,WorkflowRunView} from "./workflow_run_store.js";
import type {WorkflowNativeInvocationOptions} from "./workflow_native_authority.js";
import type {WorkflowInvocationResult} from "./workflow_run_transitions.js";
import {WorkflowRunError,workflowJson} from "./workflow_run_model.js";
import {assertWorkflowNativeIntent,normalizeWorkflowOperationProjection,type WorkflowOperationOutputReceipt} from "./workflow_native_operation_model.js";
export interface WorkflowNativeDriveOptions {
 scope:WorkflowProjectScope;version:WorkflowVersionRecord;store:Pick<WorkflowRunStore,"beginNativeAdmission"|"waitNative"|"complete">;provider:NativeWorkflowOperationProvider;
 current():WorkflowRunView;token:string;signal:AbortSignal;now():string;requireLease():void;update(operation:()=>Promise<WorkflowRunView>):Promise<void>;
 authorize(phase:"transition"|"dispatch"|"commit"|"control"):Promise<WorkflowNativeInvocationOptions|void>;
 authorizeResult?(outcome:WorkflowInvocationResult):Promise<void>;
}
/** One bounded native-child observation under the existing Workflow lease. No polling timer or queue is created here. */
export async function driveWorkflowNativeOperation(o:WorkflowNativeDriveOptions):Promise<"waiting"|"continue"|"terminal">{
 const checkpoint=()=>o.current().checkpoint;
 const intent=()=>{const value=checkpoint().nativeIntent;if(!value)throw new WorkflowRunError("native_intent_required");assertWorkflowNativeIntent(checkpoint(),value);return value;};
 let currentIntent=structuredClone(intent());const projection=normalizeWorkflowOperationProjection(currentIntent.projection);
 const caller=await o.authorize(checkpoint().cancellationRequestedAt?"control":"transition");if(!caller)throw new WorkflowRunError("execution_authority_unavailable");
 let binding=currentIntent.binding;
 if(!binding){
  const recoveryContext=await o.provider.context(caller.access,currentIntent.selection,checkpoint().cancellationRequestedAt?"control":"read",o.signal);
  const recovered=await o.provider.recover(recoveryContext,currentIntent.request);
  if(recovered)binding=recovered.binding;
  else if(checkpoint().cancellationRequestedAt){
   if(!currentIntent.admissionStarted){await finish({ok:false,code:"cancelled_before_dispatch",retryable:false,effect:"not_committed"});return "terminal";}
   // An uncertain admission is not an acknowledged native stop. Only exact recovery can settle it.
   await wait();return "waiting";
  }else{
   await o.update(()=>o.store.beginNativeAdmission(o.scope,checkpoint().runId,o.current().revision,o.token,o.now(),async()=>{await o.authorize("dispatch");o.requireLease();}));
   currentIntent=structuredClone(intent());const admissionCaller=await o.authorize("dispatch");if(!admissionCaller)throw new WorkflowRunError("execution_authority_unavailable");
   const context=await o.provider.context(admissionCaller.access,currentIntent.selection,"use",o.signal);
   await o.provider.validateNode(context,currentIntent.request);o.signal.throwIfAborted();o.requireLease();
   const admitted=await o.provider.admit(context,currentIntent.request);binding=admitted.binding;
  }
 }
 o.signal.throwIfAborted();o.requireLease();
 if(Date.parse(binding.authorityExpiresAt)>Date.parse(currentIntent.selection.parentExpiresAt)||binding.target.kind!=="project_resource"||binding.target.resourceId!==currentIntent.selection.target.resourceId||binding.target.resourceType!==currentIntent.selection.target.resourceType)throw new WorkflowRunError("native_child_mismatch");
 currentIntent={...currentIntent,binding};
 // Persist the exact native handle before parent completion; a lost response uses the same committed intent/key.
 if(!intent().binding){await o.update(()=>o.store.waitNative(o.scope,checkpoint().runId,o.current().revision,o.token,{...currentIntent,nextPollAt:new Date(Date.parse(o.now())+1000).toISOString()},o.now(),async()=>{await o.authorize(checkpoint().cancellationRequestedAt?"control":"commit");o.requireLease();}));return "waiting";}
 const cancelling=Boolean(checkpoint().cancellationRequestedAt);
 const live=await o.authorize(cancelling?"control":"transition");if(!live)throw new WorkflowRunError("execution_authority_unavailable");
 if(cancelling){const context=await o.provider.context(live.access,currentIntent.selection,"control",o.signal);await o.provider.cancel(context,binding);currentIntent.cancelSent=true;}
 const readContext=await o.provider.context(live.access,currentIntent.selection,"read",o.signal),snapshot=await o.provider.read(readContext,binding,projection);
 if(snapshot.status==="working"){await wait();return "waiting";}
 if(snapshot.status==="cancelled"){await finish({ok:false,code:"native_child_canceled",retryable:false,effect:"completed",execution:{kind:"operation",runId:binding.job.jobId}});return checkpoint().status==="ready"?"continue":"terminal";}
 if(snapshot.status!=="completed")throw new WorkflowRunError("native_snapshot_invalid");
 if(snapshot.isError){const data=snapshot.data as {outcome?:string}|undefined;await finish({ok:false,code:data?.outcome==="interrupted"?"native_child_interrupted":"native_child_failed",retryable:false,effect:data?.outcome==="interrupted"?"unknown":"completed",execution:{kind:"operation",runId:binding.job.jobId}});return checkpoint().status==="ready"?"continue":"terminal";}
 const output=workflowJson(snapshot.data,256000,24,true),command=checkpoint().pendingInvocation!;
 const receipt:WorkflowOperationOutputReceipt={kind:"operation",sourceProofVersion:"workflow-native-operation-v1",workflowRunId:checkpoint().runId,nodeId:command.nodeId,invocationId:command.id,nativeRunId:binding.job.jobId,inputsSha256:hash(command.inputs),outputsSha256:hash(output),selection:structuredClone(currentIntent.selection),binding:structuredClone(binding),projection};
 await o.provider.authorizeOutput(readContext,binding,output,projection);
 await finish({ok:true,output,outputReceipt:receipt,execution:{kind:"operation",runId:binding.job.jobId}});return checkpoint().status==="ready"?"continue":"terminal";
 async function wait(){await o.update(()=>o.store.waitNative(o.scope,checkpoint().runId,o.current().revision,o.token,{...currentIntent,nextPollAt:new Date(Date.parse(o.now())+1000).toISOString()},o.now(),async()=>{await o.authorize(checkpoint().cancellationRequestedAt?"control":"commit");o.requireLease();}));}
 async function finish(outcome:WorkflowInvocationResult){const command=checkpoint().pendingInvocation!;await o.authorize(checkpoint().cancellationRequestedAt?"control":"commit");await o.authorizeResult?.(outcome);
  await o.update(()=>o.store.complete(o.scope,checkpoint().runId,o.current().revision,o.token,o.version,command.id,outcome,o.now(),async()=>{await o.authorize(checkpoint().cancellationRequestedAt?"control":"commit");await o.authorizeResult?.(outcome);o.requireLease();}));}
}
