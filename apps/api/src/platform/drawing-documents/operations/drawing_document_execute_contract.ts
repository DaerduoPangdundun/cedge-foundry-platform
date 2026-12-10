import {DRAWING_EXECUTE_OPERATION} from "../drawing_document_contract.js";
import {drawingJobReferenceSchema as job,drawingJobSchema as build,drawingSourceSchema as source,drawingOperationInput,drawingOperationOutput} from "./drawing_document_operation_contract.js";
export {DRAWING_EXECUTE_OPERATION};
export const DRAWING_COMPLETION_PROVIDER="platform.drawing-documents.completion.v1",DRAWING_COMPLETION_VERSION="1.0.0";
const id={type:"string",minLength:1,maxLength:256},sha={type:"string",pattern:"^[a-f0-9]{64}$"};
const integer=(maximum:number)=>({type:"integer",minimum:0,maximum});
const closed=(properties:Record<string,unknown>,required=Object.keys(properties))=>({type:"object",additionalProperties:false,properties,required});
const common={jobId:id,expectedCatalogSha256:sha,engineRevision:sha,branchName:id,transactionId:id};
const continuation=(kind:"png"|"index")=>closed({operation:{const:kind==="png"?"platform.drawing-documents.artifact.read-chunk.v1":"platform.drawing-documents.index.query.v1"},arguments:closed({...common,
  ...(kind==="png"?{offset:integer(6*1024*1024),limit:{const:196608}}:{expectedIndexSha256:sha,startOrdinal:integer(1e6),limit:{const:100}})})});
const nativeArtifact=drawingOperationOutput("artifact");
const png=closed({kind:{const:"png_byte_window"},artifact:{...nativeArtifact,properties:{...nativeArtifact.properties,mediaType:{const:"image/png"}}},
  offset:integer(6*1024*1024),returnedBytes:integer(196608),totalBytes:integer(6*1024*1024),contentBase64:{type:"string",maxLength:262144},eof:{type:"boolean"},
  nextOffset:{oneOf:[integer(6*1024*1024),{type:"null"}]},continuation:{oneOf:[continuation("png"),{type:"null"}]}});
const index=closed({kind:{const:"native_index_projection"},projection:drawingOperationOutput("query"),continuation:{oneOf:[continuation("index"),{type:"null"}]}});
export const drawingTaskCompletionSchema={oneOf:(["succeeded","failed","interrupted"] as const).map(outcome=>closed({
  phase:{const:"completed"},outcome:{const:outcome},job:{...job,properties:{...job.properties,status:{const:outcome==="succeeded"?"completed":outcome}}},
  action:{enum:["page","region","index"]},source,quantityEligible:{const:false},engineStopConfirmed:outcome==="succeeded"?{const:true}:{type:"boolean"},
  ...(outcome==="succeeded"?{result:{oneOf:[png,index]}}:{failure:closed({code:{enum:["authority_unavailable","unknown_outcome"]}})})
}))};
const pageInput=drawingOperationInput("page"),regionInput=drawingOperationInput("region");
export const drawingExecuteInputSchema={...closed({...pageInput.properties,region:regionInput.properties.region,action:{enum:["page","region","index"]}},[...pageInput.required,"action"]),
  oneOf:[
    {properties:{action:{const:"page"}},not:{required:["region"]}},
    {properties:{action:{const:"region"}},required:["region"]},
    {properties:{action:{const:"index"},rotation:{const:0}},not:{required:["region"]}}
  ]};
export const drawingExecuteOutputSchema={oneOf:[closed({phase:{const:"admitted"},job,build}),drawingTaskCompletionSchema]};
