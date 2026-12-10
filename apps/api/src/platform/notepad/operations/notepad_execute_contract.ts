import {NOTEPAD_EXECUTE_OPERATION,NOTEPAD_RESULT_WINDOW_OPERATION,NOTEPAD_RESULT_WINDOW_BYTES} from "../../../notepad_ai/jobs/platform_notepad_ai_task_ports.js";
import {notepadOperationInput} from "./notepad_operation_contract.js";
export {NOTEPAD_EXECUTE_OPERATION,NOTEPAD_RESULT_WINDOW_OPERATION};
export const NOTEPAD_COMPLETION_PROVIDER="platform.notepad.ai.completion.v1";
const id={type:"string",minLength:1,maxLength:200},sha={type:"string",pattern:"^[a-f0-9]{64}$"},date={type:"string",format:"date-time"};
const integer=(max=Number.MAX_SAFE_INTEGER)=>({type:"integer",minimum:0,maximum:max});
const closed=(properties:Record<string,unknown>,required=Object.keys(properties))=>({type:"object",additionalProperties:false,properties,required});
export const notepadTaskJobSchema=closed({provider:{const:"platform.notepad-ai.v1"},jobId:id,status:{enum:["queued","running","completed","failed","interrupted","cancel_requested","canceled"]},attempt:{const:1},
 createdAt:date,updatedAt:date,cancellationRequestedAt:date,cancellationCompletedAt:date},["provider","jobId","status","attempt","createdAt","updatedAt"]);
const document=closed({documentId:id,version:date,sha256:sha});
const continuation=closed({operation:{const:NOTEPAD_RESULT_WINDOW_OPERATION},arguments:closed({documentId:id,jobId:id,resultSha256:sha,offset:integer(),limit:{const:NOTEPAD_RESULT_WINDOW_BYTES}})});
export const notepadResultWindowSchema=closed({kind:{const:"writing_proposal_json_window"},job:notepadTaskJobSchema,document,requiresReview:{const:true},sha256:sha,encoding:{const:"utf-8"},
 offset:integer(),returnedBytes:integer(NOTEPAD_RESULT_WINDOW_BYTES),totalBytes:integer(),contentBase64:{type:"string",maxLength:262144},eof:{type:"boolean"},
 nextOffset:{oneOf:[integer(),{type:"null"}]},continuation:{oneOf:[continuation,{type:"null"}]}});
export const notepadTaskCompletionSchema={oneOf:[closed({phase:{const:"completed"},outcome:{const:"succeeded"},job:notepadTaskJobSchema,result:notepadResultWindowSchema}),
 ...["failed","interrupted"].map(outcome=>closed({phase:{const:"completed"},outcome:{const:outcome},job:notepadTaskJobSchema,failure:closed({code:{const:outcome==="failed"?"notepad_pre_dispatch_failure":"notepad_dispatch_outcome_unavailable"}})}))]};
export const notepadExecuteInputSchema=notepadOperationInput("submit");
export const notepadExecuteOutputSchema={oneOf:[closed({phase:{const:"admitted"},job:notepadTaskJobSchema}),notepadTaskCompletionSchema]};
export const notepadResultWindowInputSchema=closed({documentId:id,jobId:id,resultSha256:sha,offset:integer(),limit:{type:"integer",minimum:1,maximum:NOTEPAD_RESULT_WINDOW_BYTES}},["documentId","jobId","resultSha256","offset"]);
