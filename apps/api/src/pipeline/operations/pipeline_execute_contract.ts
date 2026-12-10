import type {PipelineBuildSummary} from "../builds/pipeline_build_service.js";
import type {PipelineDeploymentRecord} from "#shared/pipeline";
import type {PlatformOperationJobRef} from "#shared/platform-operations";
import {pipelineError} from "../core/pipeline_execution_authority.js";
export const PIPELINE_EXECUTE_OPERATION="platform.pipeline.build.execute.v1";
export const PIPELINE_COMPLETION_PROVIDER="platform.pipeline.build.completion.v1";
export const PIPELINE_COMPLETION_VERSION="1.0.0";
export const PIPELINE_COMPLETION_MAX_BYTES=384*1024;
const jobKeys=["provider","jobId","status","attempt","createdAt","updatedAt","cancellationRequestedAt","cancellationCompletedAt"];
export const pipelineTaskJob=(build:PipelineBuildSummary)=>Object.fromEntries(Object.entries(build).filter(([key])=>jobKeys.includes(key))) as unknown as PlatformOperationJobRef;
const object=(properties:Record<string,unknown>,required=Object.keys(properties))=>({type:"object",properties,required,additionalProperties:false});
const text={type:"string"},integer={type:"integer",minimum:0},bool={type:"boolean"};
export interface PipelineTaskOutput {datasetResourceId:string;datasetName:string;rowCount:number;materializedAt:string;preview:{rows:string[][];columns:Array<{key:string;label:string;type:string}>;rowLimit:20;columnLimit:200;truncated:boolean;delivery:"included"|"omitted_for_budget"}}
export type PipelineTaskTerminalBuild=Omit<PipelineBuildSummary,"canCancel"|"canRetry">;
const terminalBuild=(build:PipelineBuildSummary):PipelineTaskTerminalBuild=>{const {canCancel:_cancel,canRetry:_retry,...fixed}=build;return fixed;};
export interface PipelineTaskCompletion {phase:"completed";outcome:"succeeded"|"failed";job:PlatformOperationJobRef;build:PipelineTaskTerminalBuild;outputs:PipelineTaskOutput[];outputLimit:100;outputsMayBeTruncated:boolean;error?:{code:string;nativeStatus:string;requiresReconciliation:boolean}}
export function pipelineExecuteSchemas(jobSchema:Record<string,unknown>,buildSchema:Record<string,unknown>) {
 const properties={...(buildSchema.properties as Record<string,unknown>??{})};delete properties.canCancel;delete properties.canRetry;
 const terminalSchema={...buildSchema,properties,required:Array.isArray(buildSchema.required)?buildSchema.required.filter(key=>key!=="canCancel"&&key!=="canRetry"):[]};
 const output=object({datasetResourceId:text,datasetName:text,rowCount:integer,materializedAt:text,preview:object({rows:{type:"array",maxItems:20,items:{type:"array",maxItems:200,items:text}},columns:{type:"array",maxItems:200,items:object({key:text,label:text,type:text})},rowLimit:{const:20},columnLimit:{const:200},truncated:bool,delivery:{enum:["included","omitted_for_budget"]}})});
 const success=object({phase:{const:"completed"},outcome:{const:"succeeded"},job:jobSchema,build:terminalSchema,outputLimit:{const:100},outputsMayBeTruncated:bool,outputs:{type:"array",maxItems:100,items:output}});
 const failure=object({phase:{const:"completed"},outcome:{const:"failed"},job:jobSchema,build:terminalSchema,outputLimit:{const:100},outputsMayBeTruncated:bool,outputs:{type:"array",maxItems:0},error:object({code:text,nativeStatus:{enum:["failed","interrupted"]},requiresReconciliation:bool})});
 const admission=object({phase:{const:"admitted"},job:jobSchema,build:buildSchema});
 return {admission,completion:{oneOf:[success,failure]},output:{oneOf:[admission,success,failure]}};
}
export function projectPipelineTaskCompletion(build:PipelineBuildSummary,deployment?:PipelineDeploymentRecord):PipelineTaskCompletion {
 const job=pipelineTaskJob(build);
 if(build.status!=="completed") {
  if(!["failed","interrupted"].includes(build.status))throw pipelineError("Pipeline has no terminal business result.",409);
  return {phase:"completed",outcome:"failed",job,build:terminalBuild(build),outputs:[],outputLimit:100,outputsMayBeTruncated:false,error:{code:build.errorCode??"native_build_failed",nativeStatus:build.status,requiresReconciliation:build.status==="interrupted"}};
 }
 if(!deployment||deployment.status!=="succeeded"||deployment.executionId!==build.executionId)throw pipelineError("Pipeline native completion receipt changed.",409);
 const outputs=(deployment.artifacts??[]).map((artifact):PipelineTaskOutput=>{
  if(!artifact.datasetResourceId)throw pipelineError("This output kind has no governed Dataset completion port.",422);
  const columns=artifact.columns.slice(0,200).map(({key,label,type})=>({key,label,type})),rows=artifact.rows.slice(0,20).map(row=>row.slice(0,200));
  return {datasetResourceId:artifact.datasetResourceId,datasetName:artifact.datasetName,rowCount:artifact.rowCount,materializedAt:artifact.materializedAt,preview:{rows,columns,rowLimit:20,columnLimit:200,truncated:artifact.rowCount>rows.length||artifact.columns.length>=200,delivery:"included"}};
 });
 const result:PipelineTaskCompletion={phase:"completed",outcome:"succeeded",job,build:terminalBuild(build),outputs,outputLimit:100,outputsMayBeTruncated:outputs.length>=100};
 if(Buffer.byteLength(JSON.stringify(result))>PIPELINE_COMPLETION_MAX_BYTES)for(const output of outputs)output.preview={rows:[],columns:[],rowLimit:20,columnLimit:200,truncated:true,delivery:"omitted_for_budget"};
 if(Buffer.byteLength(JSON.stringify(result))>PIPELINE_COMPLETION_MAX_BYTES)throw pipelineError("Pipeline completion descriptors exceed the bounded public budget.",413);
 return result;
}
