export const MEDIA_OPERATIONS={models:"platform.media.models.v1",model:"platform.media.model.v1",submit:"platform.media.speech.submit.v1",status:"platform.media.speech.status.v1",
  cancel:"platform.media.speech.cancel.v1",artifact:"platform.media.artifact.inspect.v1",chunk:"platform.media.artifact.read-chunk.v1"};
export type MediaOperationAction=keyof typeof MEDIA_OPERATIONS;
const id={type:"string",minLength:1,maxLength:128},sha={type:"string",pattern:"^[a-f0-9]{64}$"},positive={type:"integer",minimum:1,maximum:Number.MAX_SAFE_INTEGER-1};
const object=(properties:Record<string,unknown>,required=Object.keys(properties))=>({type:"object",additionalProperties:false,required,properties});
const pins={modelId:id,modelRevision:sha};
export const mediaJobReferenceSchema=object({provider:{const:"platform.media.v1"},jobId:id,status:{enum:["queued","running","cancel_requested","canceled","completed","failed","interrupted"]},
  attempt:positive,createdAt:{type:"string",format:"date-time"},updatedAt:{type:"string",format:"date-time"}});
export const mediaJobSchema=object({job:mediaJobReferenceSchema,revision:positive,...pins,artifactId:id},["job","revision","modelId","modelRevision"]);
export const mediaModelSchema=object({...pins,displayName:{type:"string",maxLength:200},kind:{const:"speech"},formats:{type:"array",maxItems:6,items:{enum:["mp3","opus","aac","flac","wav","pcm"]}}});
export const mediaArtifactSchema=object({artifactId:id,kind:{const:"audio"},contentType:{type:"string",minLength:1,maxLength:255},sizeBytes:{type:"integer",minimum:0,maximum:32*1024*1024},sha256:sha,...pins});
export function mediaOperationInput(action:MediaOperationAction) {
  if(action==="models")return object({});
  if(action==="model")return object(pins);
  if(action==="submit")return object({...pins,input:{type:"string",minLength:1,maxLength:20000},idempotencyKey:id,voice:id,
    responseFormat:{enum:["mp3","opus","aac","flac","wav","pcm"]},speed:{type:"number",minimum:0.25,maximum:4}},["modelId","modelRevision","input","idempotencyKey"]);
  const common={...pins,jobId:id};
  return action==="cancel"?object({...common,expectedRevision:positive}):action==="chunk"?object({...common,offset:{type:"integer",minimum:0,maximum:32*1024*1024},
    limit:{type:"integer",minimum:1,maximum:192*1024}},["modelId","modelRevision","jobId","offset"]):object(common);
}
export function mediaOperationOutput(action:MediaOperationAction) {
  if(action==="models")return object({items:{type:"array",maxItems:100,items:mediaModelSchema},catalogSha256:sha});
  if(action==="model")return mediaModelSchema;
  if(action==="artifact")return mediaArtifactSchema;
  if(action==="chunk")return object({...mediaArtifactSchema.properties,offset:{type:"integer",minimum:0},nextOffset:{type:"integer",minimum:0},eof:{type:"boolean"},contentBase64:{type:"string",maxLength:262144}});
  return mediaJobSchema;
}
