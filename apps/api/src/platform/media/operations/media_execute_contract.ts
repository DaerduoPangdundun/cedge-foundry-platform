import {MEDIA_EXECUTE_OPERATION} from "../platform_media_contract.js";
import {mediaArtifactSchema,mediaJobReferenceSchema as job,mediaJobSchema,mediaOperationInput} from "./media_operation_contract.js";

export {MEDIA_EXECUTE_OPERATION};
export const MEDIA_COMPLETION_PROVIDER="platform.media.speech.completion.v1";
export const MEDIA_COMPLETION_VERSION="1.0.0";
const id={type:"string",minLength:1,maxLength:128},sha={type:"string",pattern:"^[a-f0-9]{64}$"};
const integer=(maximum=32*1024*1024)=>({type:"integer",minimum:0,maximum});
const closed=(properties:Record<string,unknown>,required=Object.keys(properties))=>({type:"object",additionalProperties:false,properties,required});
const continuation=closed({operation:{const:"platform.media.artifact.read-chunk.v1"},arguments:closed({jobId:id,modelId:id,modelRevision:sha,
  offset:integer(),limit:{const:196608}})});
export const mediaTaskAudioResultSchema=closed({kind:{const:"audio_byte_window"},artifact:mediaArtifactSchema,offset:integer(),returnedBytes:integer(196608),totalBytes:integer(),
  contentBase64:{type:"string",maxLength:262144},eof:{type:"boolean"},nextOffset:{oneOf:[integer(),{type:"null"}]},continuation:{oneOf:[continuation,{type:"null"}]}});
export const mediaTaskCompletionSchema={oneOf:(["succeeded","failed","interrupted"] as const).map(outcome=>closed({
  phase:{const:"completed"},outcome:{const:outcome},job:{...job,properties:{...job.properties,status:{const:outcome==="succeeded"?"completed":outcome}}},
  modelId:id,modelRevision:sha,providerStopConfirmed:outcome==="succeeded"?{const:true}:{type:"boolean"},
  ...(outcome==="succeeded"?{result:mediaTaskAudioResultSchema}:{failure:closed({code:{type:"string",pattern:"^[a-z][a-z0-9_]{0,127}$"}})})
}))};
export const mediaExecuteInputSchema=mediaOperationInput("submit");
export const mediaExecuteOutputSchema={oneOf:[closed({phase:{const:"admitted"},job,build:mediaJobSchema}),mediaTaskCompletionSchema]};
