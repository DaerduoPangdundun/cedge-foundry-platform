import type {PlatformOperationOwner} from "#shared/platform-operations";
import {PlatformOperationError,type PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import type {DrawingDocumentOperationServices} from "./drawing_document_operations.js";
import {drawingExecuteInputSchema,drawingExecuteOutputSchema} from "./drawing_document_execute_contract.js";
import {DRAWING_APPLICATION_EXECUTE_OPERATION,DRAWING_JOB_PROVIDER,type DrawingJobRequest,type DrawingPublicJob} from "../drawing_document_contract.js";
export {DRAWING_APPLICATION_EXECUTE_OPERATION};

/** Separate App identity: none of the twelve existing HTTP/MCP definitions is broadened. */
export function drawingDocumentApplicationOperation(services:DrawingDocumentOperationServices,owner:PlatformOperationOwner):PlatformOperationContribution {
  const native=()=>{const value=services.drawingDocuments();if(!value)throw new PlatformOperationError("drawing_application_unavailable","Published application PDF work is unavailable.",503);return value;};
  return {definition:{operationId:DRAWING_APPLICATION_EXECUTE_OPERATION.replace(/\.v1$/u,""),apiName:DRAWING_APPLICATION_EXECUTE_OPERATION,version:"1.0.0",owner,
    title:"Run a published application's PDF task",description:"Admit an exact published application PDF page, region or index under the original primary credential and native source authority.",
    scope:"project",resourceRequired:true,resourceTypes:["upload-files"],projectAccess:"write",resultAccess:"custom",requiredPermissions:[],
    surfaces:["application"],allowedPrincipalSources:["verified_session"],effect:"compute",execution:"job",job:{provider:DRAWING_JOB_PROVIDER,action:"submit"},
    inputSchema:structuredClone(drawingExecuteInputSchema),outputSchema:structuredClone(drawingExecuteOutputSchema.oneOf[0])},
    isReady:()=>Boolean(services.drawingDocuments()?.applicationDelegationAvailable?.()&&services.auth?.()?.resolveObjectSecurityPrincipal),
    authorize:async(_input,context)=>native().authorize(context,true),
    admit:async(input,context)=>{const build=await native().submit(context,input as unknown as DrawingJobRequest);return {phase:"admitted",job:build.job,build};},
    authorizeResult:async(input,data,context)=>{
      const value=data as {phase?:unknown;job?:DrawingPublicJob["job"];build?:DrawingPublicJob}|null;
      if(value?.phase!=="admitted"||!value.job||value.build?.job.jobId!==value.job.jobId)throw new PlatformOperationError("drawing_application_result_unavailable","The native application admission is unavailable.",409);
      await native().taskBinding(context,value.job,input as unknown as DrawingJobRequest);
    }};
}
