import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformOperationIdentity,PlatformOperationJobAdmission} from "#shared/platform-operations";
import type {WorkflowNativeOperationCatalog} from "#shared/workflow-orchestration";
import type {PlatformOperationContext} from "./platform_operation_registry.js";
import type {PlatformOperationTaskBinding,PlatformOperationTaskSnapshot} from "./platform_operation_completion_contract.js";
import type {NativeWorkflowCredentialPurpose,NativeWorkflowCredentialSelection} from "./platform_operation_native_workflow_credential.js";
export type NativeWorkflowOutputSelection={kind:"png_window";offset?:number;limit?:number}|{kind:"native_index";startOrdinal?:number;limit?:number;kinds?:Array<"vector"|"text"|"image"|"clip"|"context">;text?:string};
export interface NativeWorkflowDefinitionBinding {operation:Omit<PlatformOperationIdentity,"generation">;target:NativeWorkflowCredentialSelection["target"];requestPins:Record<string,string|number|boolean|null>}
export interface NativeWorkflowNativeAdmission {admission:PlatformOperationJobAdmission;binding:PlatformOperationTaskBinding}
/** One owner-issued call only. No persistence, serialized grant or cross-request cache. */
export interface NativeWorkflowOutputReadSession {
 read(projection:NativeWorkflowOutputSelection):Promise<PlatformOperationTaskSnapshot>;
 authorizeOutput(output:unknown,projection:NativeWorkflowOutputSelection):Promise<void>;
 revalidate():Promise<void>;
 close():void;
}
/** Internal provider, not an MCP transport or a second execution queue. */
export interface NativeWorkflowOperationProvider {
 apiName:string;
 context(parentAccess:PlatformObjectSetAccessRequest,selection:NativeWorkflowCredentialSelection,purpose:NativeWorkflowCredentialPurpose,signal?:AbortSignal):Promise<PlatformOperationContext>;
 catalog(parentAccess:PlatformObjectSetAccessRequest,query?:{resourceId?:string;branchName?:string}):Promise<WorkflowNativeOperationCatalog>;
 validateBinding(parentAccess:PlatformObjectSetAccessRequest,binding:NativeWorkflowDefinitionBinding):Promise<void>;
 validateNode(context:PlatformOperationContext,input:Readonly<Record<string,unknown>>):Promise<void>;
 admit(context:PlatformOperationContext,input:Readonly<Record<string,unknown>>):Promise<NativeWorkflowNativeAdmission>;
 recover(context:PlatformOperationContext,input:Readonly<Record<string,unknown>>):Promise<(NativeWorkflowNativeAdmission&{access:PlatformObjectSetAccessRequest})|null>;
 read(context:PlatformOperationContext,binding:Readonly<PlatformOperationTaskBinding>,projection:NativeWorkflowOutputSelection):Promise<PlatformOperationTaskSnapshot>;
 openOutputRead?(context:PlatformOperationContext,binding:Readonly<PlatformOperationTaskBinding>):Promise<NativeWorkflowOutputReadSession>;
 cancel(context:PlatformOperationContext,binding:Readonly<PlatformOperationTaskBinding>):Promise<void>;
 authorizeOutput(context:PlatformOperationContext,binding:Readonly<PlatformOperationTaskBinding>,output:unknown,projection:NativeWorkflowOutputSelection):Promise<void>;
}
