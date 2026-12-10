import type {PlatformOperationJobRef} from "#shared/platform-operations";
import {workflowOperationOutput,WORKFLOW_OPERATION_PROVIDER} from "./operations/workflow_operation_contract.js";
import {WorkflowRunError,workflowIdentifier,workflowActor,workflowJson,type WorkflowRunCheckpoint} from "./workflow_run_model.js";

export const WORKFLOW_EXECUTE_OPERATION="platform.workflow.execute.v1";
export const WORKFLOW_TASK_INPUT_MAX_BYTES=48*1024;
export interface WorkflowTaskRequest {workflowId:string;version:number;expectedDefinitionDigest:string;idempotencyKey:string;input:unknown}
export function workflowTaskRequest(input:Readonly<Record<string,unknown>>):WorkflowTaskRequest {
  if(Object.keys(input).some(key=>!["workflowId","version","expectedDefinitionDigest","idempotencyKey","input"].includes(key))||!Object.hasOwn(input,"input"))throw new WorkflowRunError("invalid_task_request");
  workflowIdentifier(input.workflowId as string);workflowActor(input.idempotencyKey as string);
  if(typeof input.idempotencyKey!=="string"||input.idempotencyKey.length>128||!Number.isSafeInteger(input.version)||(input.version as number)<1||typeof input.expectedDefinitionDigest!=="string"||!/^[a-f0-9]{64}$/u.test(input.expectedDefinitionDigest))throw new WorkflowRunError("invalid_task_request");
  const value=workflowJson(input.input,WORKFLOW_TASK_INPUT_MAX_BYTES,24,true);
  // The complete, actual UTF-8 JSON envelope also fits the unchanged Tasks transport cap.
  const request={workflowId:input.workflowId as string,version:input.version as number,expectedDefinitionDigest:input.expectedDefinitionDigest,idempotencyKey:input.idempotencyKey,input:value};
  if(Buffer.byteLength(JSON.stringify(request),"utf8")>64*1024)throw new WorkflowRunError("invalid_task_request");
  let nodes=0;const pending:unknown[]=[request];while(pending.length){const item=pending.pop();if(++nodes>15_000)throw new WorkflowRunError("invalid_task_request");if(item&&typeof item==="object")pending.push(...Object.values(item));}
  return request;
}
export function workflowTaskJob(checkpoint:WorkflowRunCheckpoint):PlatformOperationJobRef {
  const status=checkpoint.status==="ready"?"queued":checkpoint.status==="invoking"?"running":checkpoint.status==="waiting_native"||checkpoint.status==="waiting_approval"?"waiting":checkpoint.status;
  return {provider:WORKFLOW_OPERATION_PROVIDER,jobId:checkpoint.runId,status,attempt:checkpoint.attempt??1,createdAt:checkpoint.createdAt,updatedAt:checkpoint.updatedAt,
    ...(checkpoint.cancellationRequestedAt?{cancellationRequestedAt:checkpoint.cancellationRequestedAt}:{}),...(checkpoint.cancellationCompletedAt?{cancellationCompletedAt:checkpoint.cancellationCompletedAt}:{})};
}
const old:Record<string,unknown>=workflowOperationOutput("result").properties;
const id={type:"string",pattern:"^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$"};
export const workflowTaskInputSchema={type:"object",additionalProperties:false,required:["workflowId","version","expectedDefinitionDigest","idempotencyKey","input"],properties:{workflowId:id,version:{type:"integer",minimum:1,maximum:Number.MAX_SAFE_INTEGER-1},expectedDefinitionDigest:{type:"string",pattern:"^[a-f0-9]{64}$"},idempotencyKey:{type:"string",minLength:1,maxLength:128},input:{description:"JSON input: at most 49152 UTF-8 bytes, depth 24; complete request at most 15000 JSON nodes and 65536 UTF-8 bytes."}}};
const completed={type:"object",additionalProperties:false,required:["phase","outcome","job"],properties:{phase:{const:"completed"},outcome:{enum:["succeeded","failed","rejected","interrupted"]},job:old.job,result:old.result,failure:{type:"object",additionalProperties:false,required:["code"],properties:{code:{type:"string",minLength:1,maxLength:128}}}},oneOf:[{properties:{outcome:{const:"succeeded"}},required:["result"],not:{required:["failure"]}},{properties:{outcome:{enum:["failed","rejected","interrupted"]}},required:["failure"],not:{required:["result"]}}]};
export const workflowTaskCompletionSchema=completed;
export const workflowTaskOutputSchema={type:"object",oneOf:[{type:"object",additionalProperties:false,required:["phase","job"],properties:{phase:{const:"admitted"},job:old.job}},completed]};
