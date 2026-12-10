import type {LogicFunctionDefinition,LogicFunctionRunRecord,LogicFunctionRunRequest,LogicExecutionMode} from "#shared/logic";
import type {PlatformLogicFunctionExecutionOptions} from "../../../core/runtime/services/platform_runtime_logic_service_options.js";
import type {StaticLogicServiceOptions} from "../support/platform_logic_service_options.js";
import {executeLogicRun,type LogicExecutionRuntime} from "./platform_logic_execution.js";
import {withFunctionExecutionTimeout} from "../functions/platform_logic_function_management.js";
import {logicRequestWithResolvedOntologyInputs} from "../models/platform_logic_ontology_inputs.js";
import {logicExecutionRequest,logicRunWithCaller,logicRunWithInputBindingAudit} from "./platform_logic_run_input_audit.js";
import {logicRunWithOntologyInputAudit} from "../support/platform_logic_ontology_input_audit.js";
import {withLogicNativeGraphOutput,publicNativeLogicRun} from "./platform_logic_native_output_proof.js";
import {withLogicGraphSourceAuthority} from "../access/platform_logic_graph_source_authority.js";
import {logicNativeOutputUnavailableReason,LogicResultAuthorityError} from "../access/platform_logic_result_authority.js";
import type {OntologyNativeSourceReceipt} from "../../../ontology/sources/ontology_object_source_authority.js";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformObjectService} from "../../../core/runtime/platform_runtime_services.js";
import {platformTenantScope,type PlatformTenantScope} from "../../tenancy/platform_tenant_scope.js";

/** Typed inputs, actual graph dispatch and output witness are one native source lease. Persist only after its final fences. */
export async function executeNativeLogicGraph(options:StaticLogicServiceOptions,definition:LogicFunctionDefinition,request:LogicFunctionRunRequest,
  mode:LogicExecutionMode,runOptions:PlatformLogicFunctionExecutionOptions,executionRuntime:LogicExecutionRuntime,functionsById:Map<string,LogicFunctionDefinition>,
  persist:(run:LogicFunctionRunRecord,tenant:PlatformTenantScope)=>Promise<void>) {
  const tenant=platformTenantScope(request);
  if(runOptions.capabilityMode==="pure"&&(mode!=="read_only"||logicNativeOutputUnavailableReason(definition)))throw new LogicResultAuthorityError();
  const invoke=async(sourceReceipt?:Readonly<OntologyNativeSourceReceipt>,sourceAccess?:PlatformObjectSetAccessRequest,sourceObjects?:PlatformObjectService)=>{
    const principal=sourceAccess?.principal??runOptions.principal,objectAccess=sourceAccess??runOptions.objectAccess;
    const executionRequest=await logicRequestWithResolvedOntologyInputs(definition,logicExecutionRequest(request),sourceObjects??options.objects,
      {tenant,principal,objectAccess,projectCredential:runOptions.projectCredential});
    const run=await withFunctionExecutionTimeout(definition,false,runOptions.signal,signal=>executeLogicRun(definition,executionRequest,mode,
      {...executionRuntime,objects:sourceObjects??executionRuntime.objects,modelAccess:runOptions.modelAccess,modelPrincipal:runOptions.modelPrincipal??(runOptions.principal?.id===request.actor?runOptions.principal:undefined),
        functionsById,signal,tenant,principal,objectAccess,projectCredential:runOptions.projectCredential}));
    const audited=logicRunWithCaller(logicRunWithInputBindingAudit(logicRunWithOntologyInputAudit(run,definition),request.inputBindings),runOptions.caller);
    return withLogicNativeGraphOutput(audited,request,definition,sourceReceipt);
  };
  const run=runOptions.capabilityMode==="pure"
    ?await withLogicGraphSourceAuthority(options,definition,request,runOptions.objectAccess,invoke):await invoke();
  await persist(run,tenant);return {ok:true as const,run:publicNativeLogicRun(run)};
}
