import type {PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import {PlatformOperationError} from "../../operations/platform_operation_registry.js";
import {platformOperationAuthorityDigest} from "../../operations/platform_operation_project_authority.js";
import {FILE_UPLOAD_OPERATIONS,FILE_UPLOAD_OUTPUT_SCHEMA,FILE_UPLOAD_CHUNK_INPUT_BYTES,fileUploadInput,validateFileUploadInput,type FileUploadAction} from "./file_upload_contract.js";
import type {FileUploadService} from "./file_upload_service.js";
import {PlatformProjectFileQuotaError} from "../../../core/persistence/platform_persistence_helpers.js";

/** Native project-file writes accept original OAuth credentials, never application SDK grants. */
export function projectFileUploadOperationContributions(service:FileUploadService){
 const owner={kind:"platform" as const,id:"files",version:"1.0.0"};
 const operations=(Object.keys(FILE_UPLOAD_OPERATIONS) as FileUploadAction[]).map((action):PlatformOperationContribution=>({
  definition:{operationId:FILE_UPLOAD_OPERATIONS[action].replace(/\.v1$/,""),apiName:FILE_UPLOAD_OPERATIONS[action],owner,version:"1.0.0",
   title:`Project file upload ${action}`,description:"Programmatic upload for clients that can read exact file bytes and compute SHA-256. Use negotiated sequential 32 or 256 KiB chunks; status only reconciles an already-published upload. A chat attachment name, local path, or external URL does not supply the file bytes. If the chat host cannot transfer the attachment directly, ask the user to upload it to their selected Cedge project's Files area, then discover the uploaded file before parsing. Do not send file bytes through model text.",
   scope:"project",projectAccess:action==="status"?"read":"write",effect:action==="status"?"read":"execute",execution:"sync",resultAccess:"custom",requiredPermissions:[],allowedPrincipalSources:["verified_session","api_key","mcp_oauth"],surfaces:["http","mcp"],
   ...(action==="status"?{}:{nativeCommand:{provider:"platform.files.upload.v1",action,statuses:["completed"]}}),
   ...(action==="chunk"?{inputByteLimit:FILE_UPLOAD_CHUNK_INPUT_BYTES}:{}),
   inputSchema:fileUploadInput(action),outputSchema:FILE_UPLOAD_OUTPUT_SCHEMA},
  ...(action==="chunk"||action==="status"?{ephemeralDelivery:()=>true}:{}),
  isReady:()=>service.ready(),
  authorize:async(input,context)=>{validateFileUploadInput(action,input,context.nativeUploadReceiptInputSha256!==undefined);await service.authorize(context);},
  execute:(input,context)=>safe(()=>service.call(action,input,context)),
  authorizeResult:async(input,data,context)=>safe(async()=>{
   if(action==="status"){await service.readReceipt(action,input,context);return;}
   const receipt=await service.readReceipt(action,input,context);
   if(platformOperationAuthorityDigest(receipt)!==platformOperationAuthorityDigest(data))throw new PlatformOperationError("file_upload_receipt_changed","Upload receipt does not match",409);
  })
 }));
 return {owner,operations};
}
async function safe<T>(work:()=>Promise<T>){try{return await work();}catch(error){
 if(error instanceof PlatformOperationError)throw error;
 if(error instanceof PlatformProjectFileQuotaError)throw new PlatformOperationError(error.code,error.message,error.status,{limitBytes:error.details.limitBytes});
 const status=(error as {status?:number})?.status;
 throw new PlatformOperationError("file_upload_unavailable","Upload or its current authorization is unavailable",status&&status>=400&&status<=599?status:503);
}}
