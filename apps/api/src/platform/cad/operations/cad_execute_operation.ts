import type {PlatformOperationContribution,PlatformOperationContext} from "../../operations/platform_operation_registry.js";
import {PlatformOperationError} from "../../operations/platform_operation_registry.js";
import type {PlatformOperationCompletionProvider,PlatformOperationTaskBinding} from "../../operations/platform_operation_completion_contract.js";
import type {PlatformOperationOwner,PlatformOperationJobRef} from "#shared/platform-operations";
import type {CadJobRequest,CadTaskRequestPin} from "../cad_contract.js";
import {cadJobRef} from "../cad_contract.js";
import {cadDigest} from "../cad_source.js";
import type {CadOperationServices} from "./cad_operations.js";
import {projectCadTaskCompletion} from "../cad_completion_result.js";
import {CAD_EXECUTE_OPERATION,CAD_COMPLETION_PROVIDER,CAD_COMPLETION_VERSION,cadExecuteInputSchema,cadExecuteOutputSchema,cadTaskCompletionSchema} from "./cad_execute_contract.js";
const fail=(message="CAD task or its original source authority changed."):never=>{throw new PlatformOperationError("cad_task_unavailable",message,409);};
export function cadExecuteOperation(services:CadOperationServices,owner:PlatformOperationOwner):PlatformOperationContribution {
  const native=()=>{const value=services.cad();if(!value)return fail();return value;};
  async function bound(value:Readonly<PlatformOperationTaskBinding>,context:PlatformOperationContext){
    if(value.target.kind!=="project_resource"||value.target.resourceType!=="upload-files"||value.target.resourceId!==context.access.resourceId
      ||value.job.provider!=="platform.cad.v1"||Object.keys(value.value).some(key=>!["source","requestDigest","action","table","allowPartialDisplay"].includes(key)))return fail();
    const actual=await native().taskBinding(context,value.job,value.value as unknown as CadTaskRequestPin);
    if(actual.authorityExpiresAt!==value.authorityExpiresAt)return fail("CAD original admission expiry changed.");return actual;
  }
  const completion:PlatformOperationCompletionProvider={
    isReady:()=>Boolean(services.cad()?.taskBinding&&services.cad()?.taskResultWindow&&services.auth()?.resolveObjectSecurityPrincipal),
    recoverAdmission:async(input,context)=>{const value=await native().recoverTaskAdmission(context,input as unknown as CadJobRequest);
      return value===null?null:{admission:value.admission,access:value.authorityContext.access};},
    bind:async(input,admission,context)=>{const value=await native().taskBinding(context,admission.job,input as unknown as CadJobRequest);
      return {job:cadJobRef(value.build),target:{kind:"project_resource",resourceId:context.access.resourceId!,resourceType:"upload-files"},authorityExpiresAt:value.authorityExpiresAt,value:value.request as unknown as Readonly<Record<string,unknown>>};},
    read:async(binding,context)=>{const value=await bound(binding,context),job=cadJobRef(value.build);
      if(value.build.status==="canceled"){if(!value.build.engineStopConfirmed)return fail("CAD cancellation has no native stop confirmation.");return {job,status:"cancelled"};}
      if(["queued","running","cancel_requested"].includes(value.build.status))return {job,status:"working"};
      if(["failed","interrupted"].includes(value.build.status))return {job,status:"completed",isError:true,data:projectCadTaskCompletion(value.build)};
      if(value.build.status!=="completed")return fail();
      const takeoff=await native().readTakeoffOutcome?.(context,value.build.jobId);
      if(takeoff)return {job,status:"completed",data:projectCadTaskCompletion(takeoff.job,undefined,takeoff.takeoff)};
      const window=await native().taskResultWindow(context,binding.job,value.request,{offset:0,length:196608});
      return {job:window.job,status:"completed",data:projectCadTaskCompletion(value.build,window)};
    },
    cancel:async(binding,context)=>{const value=await bound(binding,context);if(!["queued","running","cancel_requested"].includes(value.build.status))return;
      await native().cancel(context,value.build.jobId,value.build.revision);}
  };
  return {definition:{operationId:CAD_EXECUTE_OPERATION.replace(/\.v1$/u,""),apiName:CAD_EXECUTE_OPERATION,version:"1.0.0",owner,
    title:"Execute a pinned CAD parser task",description:"For a DWG or DXF preview, use scene. If admitted, wait on the same jobId with platform.cad.jobs.wait_preview.v1, then call platform.cad.jobs.image.v1 on successful completion and show its PNG in the conversation. Use quantity_export for a measurement workbook, or table_snapshot with hvac_takeoff_inventory for a supported HVAC material workbook. Present the workbook summary and download link when ready.",
    scope:"project",resourceRequired:true,resourceTypes:["upload-files"],projectAccess:"write",resultAccess:"custom",requiredPermissions:[],allowedPrincipalSources:["verified_session","mcp_oauth"],
    surfaces:["http","mcp"],effect:"compute",execution:"job",job:{provider:"platform.cad.v1",action:"submit",completion:{provider:CAD_COMPLETION_PROVIDER,version:CAD_COMPLETION_VERSION,outputSchema:cadTaskCompletionSchema,maxTtlMs:3600000,retention:"native"}},
    inputSchema:cadExecuteInputSchema,outputSchema:cadExecuteOutputSchema},completion,
    isReady:()=>Boolean(services.cad()&&services.auth()?.resolveObjectSecurityPrincipal),
    authorize:async(input,context)=>{await native().read(context,{action:"files",expectedCatalogSha256:input.expectedCatalogSha256 as string|undefined,
      expectedUnitPolicySha256:input.expectedUnitPolicySha256 as string|undefined,expectedEngineRevision:input.expectedEngineRevision as string|undefined});},
    admit:async(input,context)=>{const build=await native().submit(context,input as unknown as CadJobRequest);return {phase:"admitted",job:cadJobRef(build),build};},
    authorizeResult:async(input,data,context)=>{
      if(!data||typeof data!=="object"||Array.isArray(data))return fail();const saved=data as {phase?:string;job?:PlatformOperationJobRef};if(!saved.job)return fail();
      const value=await native().taskBinding(context,saved.job,input as unknown as CadJobRequest);if(saved.phase==="admitted")return;
      if(saved.phase!=="completed")return fail();const binding:PlatformOperationTaskBinding={job:saved.job,target:{kind:"project_resource",resourceId:context.access.resourceId!,resourceType:"upload-files"},authorityExpiresAt:value.authorityExpiresAt,value:value.request as unknown as Readonly<Record<string,unknown>>};
      const current=await completion.read(binding,context);if(current.status!=="completed"||cadDigest(current.data)!==cadDigest(data))return fail("CAD completion changed before delivery.");
    }};
}
