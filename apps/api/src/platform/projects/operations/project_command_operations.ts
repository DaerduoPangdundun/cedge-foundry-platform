import type {PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import {PlatformOperationError} from "../../operations/platform_operation_registry.js";
import {platformOperationAuthorityDigest} from "../../operations/platform_operation_project_authority.js";
import {PROJECT_OPERATION_OWNER,type ProjectOperationServices} from "./project_operation_contract.js";
import {validateProjectCommandInput} from "../commands/platform_project_command_service.js";
import type {ProjectCommandAction,ProjectCommandInput} from "../commands/platform_project_command_contract.js";
export const PROJECT_COMMAND_OPERATIONS={"metadata.update":"platform.projects.metadata.update.v1",archive:"platform.projects.archive.v1",restore:"platform.projects.restore.v1"} as const;
const key={type:"string",pattern:"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$"},time={type:"string",format:"date-time"};
const output={type:"object",additionalProperties:false,required:["command","project"],properties:{
  command:{type:"object",additionalProperties:false,required:["provider","action","receiptId","status","occurredAt"],properties:{provider:{const:"platform.projects.command.v1"},action:{enum:["metadata.update","archive","restore"]},receiptId:{type:"string",maxLength:128},status:{const:"completed"},occurredAt:time}},
  project:{type:"object",additionalProperties:false,required:["projectId","name","status","updatedAt"],properties:{projectId:{type:"string",maxLength:512},name:{type:"string",minLength:1},description:{type:"string"},status:{enum:["active","archived"]},updatedAt:time}}
}};
export function projectCommandOperationContributions(services:ProjectOperationServices):PlatformOperationContribution[] {
  return (Object.keys(PROJECT_COMMAND_OPERATIONS) as ProjectCommandAction[]).map(action=>({
    definition:{operationId:PROJECT_COMMAND_OPERATIONS[action].replace(/\.v1$/,""),apiName:PROJECT_COMMAND_OPERATIONS[action],version:"1.0.0",owner:PROJECT_OPERATION_OWNER,
      title:`Project ${action}`,description:"Commit an exact native project head and durable command receipt atomically. Same key requires the same body and original credential; an unknown outcome is recovered only from its signed receipt.",
      scope:"project",projectAccess:"write",effect:"execute",execution:"sync",resultAccess:"custom",requiredPermissions:[],allowedPrincipalSources:["verified_session","api_key","mcp_oauth"],surfaces:["http","mcp"],
      nativeCommand:{provider:"platform.projects.command.v1",action,statuses:["completed"]},
      inputSchema:{type:"object",additionalProperties:false,required:["idempotencyKey","expectedUpdatedAt"],properties:{idempotencyKey:key,expectedUpdatedAt:time,
        ...(action==="metadata.update"?{name:{type:"string",minLength:1,maxLength:256},description:{type:["string","null"],maxLength:10000}}:{})},
        ...(action==="metadata.update"?{anyOf:[{required:["name"]},{required:["description"]}]}:{})},outputSchema:output},
    isReady:()=>Boolean(services.auth()?.resolveModelAuthorityCredential && services.projects()?.executeCommand && services.projects()?.readCommandReceipt),
    // Actual owner authorization occurs before both native receipt lookup and every commit CAS.
    authorize:async(input,context)=>{
      validateProjectCommandInput(action,input as unknown as ProjectCommandInput);
      if(!context.access.projectId || context.access.resourceId || context.access.resourceType || context.access.principal?.id!==context.actor)
        throw new PlatformOperationError("project_command_scope_forbidden","Project command requires its exact native project scope.",403);
    },
    execute:async(input,context)=>{
      const projects=services.projects();if(!projects?.executeCommand)throw new PlatformOperationError("project_command_unavailable","Native project commands are unavailable.",503);
      return commandPolicy(()=>projects.executeCommand!(context.access.projectId!,action,input as unknown as ProjectCommandInput,context.access));
    },
    authorizeResult:async(input,data,context)=>{
      const projects=services.projects();if(!projects?.readCommandReceipt)throw new PlatformOperationError("project_command_unavailable","Native project receipts are unavailable.",503);
      const current=await commandPolicy(()=>projects.readCommandReceipt!(context.access.projectId!,action,input as unknown as ProjectCommandInput,context.access));
      if(platformOperationAuthorityDigest(current)!==platformOperationAuthorityDigest(data))throw new PlatformOperationError("project_command_receipt_changed","Native project receipt does not match.",409);
    }
  }));
}
async function commandPolicy<T>(work:()=>Promise<T>):Promise<T>{
  try{return await work();}catch(error){
    if(error instanceof PlatformOperationError)throw error;
    const candidate=(error as {status?:number})?.status;
    const status=typeof candidate==="number" && candidate>=400 && candidate<=599 ? candidate : 503;
    throw new PlatformOperationError(status===409?"project_command_conflict":status===400?"project_command_invalid":"project_command_unavailable","Native project command or its current authority is unavailable.",status);
  }
}
