import {RUNTIME_NOTEPAD_RESOURCE_TYPE} from "#shared/notepad";
import {createNativeOperationCredentialAuthority} from "../../operations/platform_operation_native_credential.js";
import {resolvePlatformOperationProjectAuthority} from "../../operations/platform_operation_project_authority.js";
import type {PlatformOperationContext} from "../../operations/platform_operation_registry.js";
import {createManagedNotepadAiJobService} from "../../../notepad_ai/jobs/platform_notepad_ai_job_service.js";
import type {NotepadAiNativeOrigin} from "../../../notepad_ai/jobs/platform_notepad_ai_native_authority.js";
import {notepadDocumentError} from "../../../notepad/documents/platform_notepad_document_authority.js";
import type {NotepadOperationServices} from "./notepad_operations.js";

/** Request-owned native authority shared by ordinary and standard Tasks calls. */
export async function resolveNotepadOperationAuthority(services:NotepadOperationServices,context:PlatformOperationContext,input:Readonly<Record<string,unknown>>,write=false,requireResource=false){
 const current=await resolvePlatformOperationProjectAuthority(services,context,{mode:write?"write":"read",requireResource,resourceTypes:[RUNTIME_NOTEPAD_RESOURCE_TYPE],
  allowedPrincipalSources:write?["verified_session"]:["verified_session","api_key","mcp_oauth"]});
 if(current.resource&&(!input.documentId||input.documentId!==current.resource.resourceId))throw notepadDocumentError();
 if(current.resource&&!["active","draft"].includes(current.resource.status))throw notepadDocumentError();
 const persistence=services.persistence(),scope={namespace:services.namespace(),organizationId:current.organizationId,spaceId:current.spaceId};
 const jobService=persistence?createManagedNotepadAiJobService({persistence,projects:services.projects()!,appRoot:services.appRoot(),
  resolvePrincipal:(actor,tenant)=>services.auth()!.resolveObjectSecurityPrincipal!(actor,tenant),
  credentials:createNativeOperationCredentialAuthority({appRoot:services.appRoot(),namespace:services.namespace(),auth:()=>services.auth()}),
  operations:()=>services.operations?.(),workerAvailable:()=>services.workerAvailable()}):undefined;
 let origin:NotepadAiNativeOrigin|undefined;
 if(context.operation&&(context.surface==="http"||context.surface==="mcp")){const{generation:_generation,...identity}=context.operation;origin={kind:"operation",identity,surface:context.surface};}
 return {...current,origin,scope,projectId:current.project!.projectId,documentId:String(input.documentId??""),jobService};
}
export type ResolvedNotepadOperationAuthority=Awaited<ReturnType<typeof resolveNotepadOperationAuthority>>;
