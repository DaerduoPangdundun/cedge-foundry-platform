import type {PlatformOperationOwner} from "#shared/platform-operations";
import {PlatformOperationError,type PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import type {DrawingDocumentOperationServices} from "./drawing_document_operations.js";
import {drawingExecuteInputSchema,drawingExecuteOutputSchema} from "./drawing_document_execute_contract.js";
import {DRAWING_WORKFLOW_EXECUTE_OPERATION,DRAWING_JOB_PROVIDER,type DrawingJobRequest,type DrawingPublicJob} from "../drawing_document_contract.js";
export {DRAWING_WORKFLOW_EXECUTE_OPERATION};

/** Separate Workflow identity: none of the thirteen existing HTTP/MCP/App definitions is broadened. */
export function drawingDocumentWorkflowOperation(services:DrawingDocumentOperationServices,owner:PlatformOperationOwner):PlatformOperationContribution {
  const native=()=>{const value=services.drawingDocuments();if(!value)throw new PlatformOperationError("drawing_workflow_unavailable","Workflow PDF work is unavailable.",503);return value;};
  return {definition:{operationId:DRAWING_WORKFLOW_EXECUTE_OPERATION.replace(/\.v1$/u,""),apiName:DRAWING_WORKFLOW_EXECUTE_OPERATION,version:"1.0.0",owner,
    title:"Run a workflow invocation’s PDF task",description:"Admit an exact Workflow PDF page, region or index under the original primary credential and native source authority.",
    scope:"project",resourceRequired:true,resourceTypes:["upload-files"],projectAccess:"write",resultAccess:"custom",requiredPermissions:[],
    surfaces:["workflow"],allowedPrincipalSources:["verified_session"],effect:"compute",execution:"job",job:{provider:DRAWING_JOB_PROVIDER,action:"submit"},
    inputSchema:structuredClone(drawingExecuteInputSchema),outputSchema:structuredClone(drawingExecuteOutputSchema.oneOf[0])},
    isReady:()=>Boolean(services.drawingDocuments()?.workflowDelegationAvailable?.()&&services.auth?.()?.resolveObjectSecurityPrincipal),
    authorize:async(_input,context)=>native().authorize(context,true),
    admit:async(input,context)=>{const build=await native().submit(context,input as unknown as DrawingJobRequest);return {phase:"admitted",job:build.job,build};},
    authorizeResult:async(input,data,context)=>{
      const value=data as {phase?:unknown;job?:DrawingPublicJob["job"];build?:DrawingPublicJob}|null;
      if(value?.phase!=="admitted"||!value.job||value.build?.job.jobId!==value.job.jobId)throw new PlatformOperationError("drawing_workflow_result_unavailable","The native Workflow admission is unavailable.",409);
      await native().taskBinding(context,value.job,input as unknown as DrawingJobRequest);
    }};
}
