import type {WorkflowVersionRecord} from "#shared/workflow-orchestration";
import type {WorkflowProjectScope} from "./workflow_catalog_service.js";
import type {ExecutionServices} from "./workflow_execution_service.js";
import type {WorkflowRunView} from "./workflow_run_store.js";
import {assertWorkflowNativeAction,requireWorkflowNativeOwner,type WorkflowNativeInvocationOptions} from "./workflow_native_authority.js";
import {resolveWorkflowProjectAccess} from "./workflow_execution_access.js";
import {platformOperationAuthorityDigest as hash} from "../platform/operations/platform_operation_project_authority.js";
import {WorkflowRunError,workflowRunDefinition} from "./workflow_run_model.js";
import {WORKFLOW_EXECUTE_OPERATION} from "./workflow_task_contract.js";

export function assertWorkflowTaskOrigin(options:WorkflowNativeInvocationOptions|undefined) {
  assertWorkflowNativeAction(options,"execute");
  if(options!.origin.kind!=="operation"||options!.origin.identity.apiName!==WORKFLOW_EXECUTE_OPERATION||options!.origin.identity.version!=="1.0.0")throw new WorkflowRunError("original_credential_forbidden");
}
export function assertWorkflowTaskPublication(version:WorkflowVersionRecord,view?:WorkflowRunView) {
  const definition=workflowRunDefinition(version,view?.checkpoint);
  if(definition.nodes.some(node=>node.kind==="agent"))throw new WorkflowRunError("task_agent_unsupported");
  return definition;
}
/** Same immutable original admission, not a safe summary or a stored actor. */
export async function authorizeWorkflowTaskView(services:ExecutionServices,scope:WorkflowProjectScope,actor:string,view:WorkflowRunView,options:WorkflowNativeInvocationOptions,purpose:"read"|"control") {
  assertWorkflowTaskOrigin(options);const cp=view.checkpoint,authority=cp.authority;
  if(cp.schemaVersion!==2||cp.requesterId!==actor||cp.projectId!==scope.projectId||(cp.attempt??1)!==1||!authority
    ||authority.initialOrigin.kind!=="operation"||authority.origin.kind!=="operation"
    ||hash(authority.initialOrigin)!==hash(authority.origin)||hash(authority.origin)!==hash(options.origin))throw new WorkflowRunError("task_admission_mismatch");
  const publication=await services.catalog.getVersion(scope,cp.workflowId,cp.workflowVersion);if(!publication)throw new WorkflowRunError("workflow_version_unavailable");
  assertWorkflowTaskPublication(publication,view);
  const bounded=await requireWorkflowNativeOwner(services,scope,cp,options,purpose==="control",purpose);
  await resolveWorkflowProjectAccess(scope,actor,purpose==="control"?"write":"read",services,undefined,bounded);
  const final=await requireWorkflowNativeOwner(services,scope,cp,bounded,purpose==="control",purpose);
  if(hash(final.access.principal)!==hash(bounded.access.principal))throw new WorkflowRunError("original_credential_forbidden");
  return final;
}
export async function assertWorkflowTaskHead(services:ExecutionServices,scope:WorkflowProjectScope,actor:string,view:WorkflowRunView,options:WorkflowNativeInvocationOptions,purpose:"read"|"control",allowProgress=false) {
  await authorizeWorkflowTaskView(services,scope,actor,view,options,purpose);
  const fresh=await services.store.get(scope,view.checkpoint.runId);
  const immutable=(item:WorkflowRunView)=>({authority:item.checkpoint.authority,runId:item.checkpoint.runId,requesterId:item.checkpoint.requesterId,workflowId:item.checkpoint.workflowId,workflowVersion:item.checkpoint.workflowVersion,definitionDigest:item.checkpoint.definitionDigest,input:item.checkpoint.input,attempt:item.checkpoint.attempt??1,createdAt:item.checkpoint.createdAt});
  if(!fresh||(allowProgress?hash(immutable(fresh))!==hash(immutable(view)):fresh.revision!==view.revision||hash(fresh.checkpoint)!==hash(view.checkpoint)))throw new WorkflowRunError("revision_conflict");
  const publication=await services.catalog.getVersion(scope,fresh.checkpoint.workflowId,fresh.checkpoint.workflowVersion);
  if(!publication)throw new WorkflowRunError("workflow_version_unavailable");assertWorkflowTaskPublication(publication,fresh);
  // No stored principal replaces the final original credential check after the last native store IO.
  return requireWorkflowNativeOwner(services,scope,fresh.checkpoint,options,purpose==="control",purpose);
}
