import {PlatformOperationError} from "../../operations/platform_operation_registry.js";
export const FILE_UPLOAD_CHUNK_BYTES=32768;
export const FILE_UPLOAD_LARGE_CHUNK_BYTES=256*1024;
export const FILE_UPLOAD_CHUNK_INPUT_BYTES=384*1024;
const MAX_BASE64_BYTES=4*Math.ceil(FILE_UPLOAD_LARGE_CHUNK_BYTES/3);
export const FILE_UPLOAD_MAX_BYTES=200*1024*1024;
export const FILE_UPLOAD_TTL_MS=24*60*60*1000;
export const FILE_UPLOAD_OPERATIONS={begin:"platform.files.upload.begin.v1",chunk:"platform.files.upload.chunk.v1",status:"platform.files.upload.status.v1",commit:"platform.files.upload.commit.v1",cancel:"platform.files.upload.cancel.v1"} as const;
export type FileUploadAction=keyof typeof FILE_UPLOAD_OPERATIONS;
export type FileUploadInput={uploadId?:string;fileName?:string;mimeType?:string;sizeBytes?:number;sha256?:string;idempotencyKey?:string;index?:number;contentBase64?:string;preferredChunkSizeBytes?:number};
export type UploadedFile={projectId:string;resourceId:string;fileId:string;fileName:string;sizeBytes:number;sha256:string};
export type FileUploadProgress={uploadId:string;fileName:string;mimeType:string;sizeBytes:number;sha256:string;chunkSizeBytes:number;chunkCount:number;nextChunkIndex:number;receivedBytes:number;expiresAt:string;status:"uploading"|"committing"|"completed"|"cancelled"|"expired"};
export type FileUploadResult={command?:{provider:"platform.files.upload.v1";action:string;receiptId:string;status:"completed";occurredAt:string};upload:FileUploadProgress;file?:UploadedFile};
export function uploadError(message:string,status=400):never {throw new PlatformOperationError(status===409?"file_upload_conflict":status===403||status===404?"file_upload_unavailable":"file_upload_invalid",message,status);}
const text={type:"string",minLength:1,maxLength:256},sha={type:"string",pattern:"^[a-f0-9]{64}$"};
export function fileUploadInput(action:FileUploadAction){return{type:"object",additionalProperties:false,required:action==="begin"?["fileName","mimeType","sizeBytes","sha256","idempotencyKey"]:action==="chunk"?["uploadId","index","contentBase64","sha256"]:["uploadId"],properties:action==="begin"?{
 fileName:{type:"string",minLength:1,maxLength:180},mimeType:{type:"string",minLength:1,maxLength:128},sizeBytes:{type:"integer",minimum:1,maximum:FILE_UPLOAD_MAX_BYTES},sha256:sha,idempotencyKey:{type:"string",pattern:"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$"},preferredChunkSizeBytes:{enum:[FILE_UPLOAD_CHUNK_BYTES,FILE_UPLOAD_LARGE_CHUNK_BYTES]}
}:{uploadId:text,...(action==="chunk"?{index:{type:"integer",minimum:0,maximum:6399},contentBase64:{type:"string",minLength:4,maxLength:MAX_BASE64_BYTES},sha256:sha}:{})}};}
export function validateFileUploadInput(action:FileUploadAction,input:FileUploadInput,compactedReceipt=false){
 if(!input||typeof input!=="object"||Array.isArray(input))uploadError("Invalid upload input");
 const keys=action==="begin"?["fileName","mimeType","sizeBytes","sha256","idempotencyKey"]:action==="chunk"
  ?["uploadId","index","sha256",...(compactedReceipt?[]:["contentBase64"])]:["uploadId"];
 if(keys.some(key=>!Object.hasOwn(input,key))||Object.keys(input).some(key=>!keys.includes(key)&&!(action==="begin"&&key==="preferredChunkSizeBytes")))uploadError("Invalid upload fields");
 if(action==="begin"&&input.preferredChunkSizeBytes!==undefined&&![FILE_UPLOAD_CHUNK_BYTES,FILE_UPLOAD_LARGE_CHUNK_BYTES].includes(input.preferredChunkSizeBytes))uploadError("Invalid preferred chunk size");
 if(action==="begin"){
  if(typeof input.fileName!=="string"||!/^[^/\\:\u0000-\u001f]{1,180}$/u.test(input.fileName)||/^\.{1,2}$/u.test(input.fileName)||input.fileName.trim()!==input.fileName)uploadError("A file name, not a local path, is required");
  if(typeof input.mimeType!=="string"||!/^[-+.A-Za-z0-9]+\/[-+.A-Za-z0-9]+$/u.test(input.mimeType)||input.mimeType.length>128||!Number.isSafeInteger(input.sizeBytes)||input.sizeBytes!<1||input.sizeBytes!>FILE_UPLOAD_MAX_BYTES||!validSha(input.sha256)||typeof input.idempotencyKey!=="string"||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(input.idempotencyKey))uploadError("Invalid upload size, digest or idempotency key");
 }else if(typeof input.uploadId!=="string"||!/^fup_[a-f0-9]{64}$/u.test(input.uploadId))uploadError("Invalid upload identity");
 if(action==="chunk"){
  if(!Number.isSafeInteger(input.index)||input.index!<0||input.index!>6399||!validSha(input.sha256))uploadError("Invalid chunk index or digest");
  if(!compactedReceipt&&(typeof input.contentBase64!=="string"||input.contentBase64.length>MAX_BASE64_BYTES
   ||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(input.contentBase64)||!input.contentBase64.length))uploadError("Invalid bounded base64 chunk");
 }
}
function validSha(value:unknown):value is string{return typeof value==="string"&&/^[a-f0-9]{64}$/u.test(value);}
export const FILE_UPLOAD_OUTPUT_SCHEMA={type:"object",additionalProperties:false,required:["upload"],properties:{command:{type:"object",additionalProperties:false,required:["provider","action","receiptId","status","occurredAt"],properties:{provider:{const:"platform.files.upload.v1"},action:text,receiptId:text,status:{const:"completed"},occurredAt:{type:"string",format:"date-time"}}},upload:{type:"object",additionalProperties:false,required:["uploadId","fileName","mimeType","sizeBytes","sha256","chunkSizeBytes","chunkCount","nextChunkIndex","receivedBytes","expiresAt","status"],properties:{uploadId:text,fileName:text,mimeType:text,sizeBytes:{type:"integer",minimum:1,maximum:FILE_UPLOAD_MAX_BYTES},sha256:sha,chunkSizeBytes:{enum:[FILE_UPLOAD_CHUNK_BYTES,FILE_UPLOAD_LARGE_CHUNK_BYTES]},chunkCount:{type:"integer",minimum:1,maximum:6400},nextChunkIndex:{type:"integer",minimum:0,maximum:6400},receivedBytes:{type:"integer",minimum:0,maximum:FILE_UPLOAD_MAX_BYTES},expiresAt:{type:"string",format:"date-time"},status:{enum:["uploading","committing","completed","cancelled","expired"]}}},file:{type:"object",additionalProperties:false,required:["projectId","resourceId","fileId","fileName","sizeBytes","sha256"],properties:{projectId:text,resourceId:text,fileId:text,fileName:text,sizeBytes:{type:"integer",minimum:1,maximum:FILE_UPLOAD_MAX_BYTES},sha256:sha}}}};
