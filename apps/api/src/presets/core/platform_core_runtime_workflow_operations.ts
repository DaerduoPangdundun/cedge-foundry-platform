import type {PlatformRuntimeServices} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import type {PlatformCoreRuntimeServiceOptions} from "./platform_core_runtime_model.js";
import {platformTenantScope} from "../../platform/tenancy/platform_tenant_scope.js";
import {createNativeOperationCredentialAuthority} from "../../platform/operations/platform_operation_native_credential.js";
import {WorkflowExecutionRuntime} from "../../workflow_orchestration/workflow_execution_runtime.js";
import {WorkflowRunStore} from "../../workflow_orchestration/workflow_run_store.js";
import {workflowSchedulerTenants} from "../../workflow_orchestration/workflow_run_scheduler.js";
import {workflowOperationContributions} from "../../workflow_orchestration/operations/workflow_operations.js";
import {workflowNativeOperationContributions} from "../../workflow_orchestration/operations/workflow_native_catalog_operation.js";
import type {WorkflowProjectScope} from "../../workflow_orchestration/workflow_catalog_service.js";

interface WorkflowHost {appRoot:string;namespace:string}
interface WorkflowComposition {
  services:PlatformRuntimeServices;
  auth?:PlatformAuthService;
  host?:WorkflowHost;
  runtime?:WorkflowExecutionRuntime;
  persistence?:PlatformRuntimeServices["persistence"];
  kernel?:NonNullable<PlatformRuntimeServices["persistence"]>["executions"];
  catalog?:PlatformRuntimeServices["workflowCatalog"];
}
const owners=new WeakMap<object,WorkflowComposition>();
const ownerKey=(services:PlatformRuntimeServices)=>services.tools?.operations??services.workflowCatalog??services;

/** A running native queue cannot acquire a different store or catalog through a service-bag clone. */
export function assertPlatformCoreWorkflowOwner(services:PlatformRuntimeServices):void {
  const state=owners.get(ownerKey(services));
  if(!state?.runtime)return;
  if(services.persistence!==state.persistence||services.persistence?.executions!==state.kernel
    ||services.workflowCatalog&&services.workflowCatalog!==state.catalog)
    throw Error("Workflow cannot silently replace its persistence or catalog owner");
  if(services.workflowExecution&&services.workflowExecution!==state.runtime)
    throw Error("The workflow registry already has a different native runtime owner");
}
function composition(services:PlatformRuntimeServices,auth?:PlatformAuthService):WorkflowComposition {
  assertPlatformCoreWorkflowOwner(services);
  const key=ownerKey(services);
  const state:WorkflowComposition=owners.get(key)??{services};
  if(auth&&state.auth&&state.auth!==auth&&state.runtime?.service())throw Error("A running workflow runtime cannot replace its primary identity owner");
  state.services=services;if(auth)state.auth=auth;
  owners.set(key,state);return state;
}

/** Actual catalog/execution ports determine readiness; no in-memory catalog is invented here. */
export function attachPlatformCoreWorkflowRuntime(services:PlatformRuntimeServices,options:PlatformCoreRuntimeServiceOptions,host?:WorkflowHost):void {
  const previous=owners.get(ownerKey(services));
  if(host&&(!host.appRoot.trim()||!host.namespace.trim()||previous?.host
    &&(previous.host.appRoot!==host.appRoot||previous.host.namespace!==host.namespace)))
    throw Error("Workflow host configuration conflicts with its existing registry owner");
  const state=composition(services);
  if(host){
    state.host={...host};
  }
  const {workflowCatalog,projects,persistence}=services;
  if(!state.runtime&&state.host&&workflowCatalog&&projects&&persistence?.executions){
    if(services.workflowExecution)throw Error("Workflow host cannot replace an independently configured runtime");
    const configured=state.host;
    const credentials=createNativeOperationCredentialAuthority({appRoot:configured.appRoot,namespace:configured.namespace,auth:()=>state.auth});
    const catalog=new Proxy(workflowCatalog,{get(_target,key){
      const current=state.services.workflowCatalog;if(!current)throw Error("The current workflow catalog is unavailable");
      const value=Reflect.get(current,key,current);return typeof value==="function"?value.bind(current):value;
    }});
    state.persistence=persistence;state.kernel=persistence.executions;state.catalog=workflowCatalog;
    state.runtime=new WorkflowExecutionRuntime(new WorkflowRunStore(persistence.executions,configured.namespace),catalog,
      ()=>{const current=state.services;if(!current.projects)throw Error("Current workflow project authority is unavailable");
        return {projects:current.projects,logic:current.logic,agents:current.agents,objects:current.objects,nativeOperations:current.workflowNativeOperations};},
      workflowSchedulerTenants(process.env.FOUNDRY_WORKFLOW_EXECUTION_TENANTS_JSON,
        platformTenantScope({organizationId:options.organizationId,spaceId:options.defaultSpaceId})),`${options.runtimeId}:workflow-worker`,
      auth=>{
        if(state.auth&&state.auth!==auth)throw Error("Workflow primary identity conflicts with its registry owner");
        state.auth=auth;
        return {credentialAuthority:credentials,assertOperationContract:(origin,access,purpose)=>{
          if(origin.kind==="operation"){
            const registry=state.services.tools?.operations;if(!registry)throw Error("Current workflow operation contracts are unavailable");
            if(purpose==="read"||purpose==="control")registry.assertResultOriginContract(origin.identity,access,origin.surface);
            else registry.assertContract(origin.identity,access,origin.surface);
          }
        }};
      });
  }
  if(state.runtime)services.workflowExecution=state.runtime;
  attachPlatformCoreWorkflowOperations(services);
}

/** Current primary identity and domain getters follow the actual registry owner across composition clones. */
export function attachPlatformCoreWorkflowOperations(services:PlatformRuntimeServices,auth?:PlatformAuthService):void {
  const state=composition(services,auth);
  if(state.runtime)services.workflowExecution=state.runtime;
  if(!services.tools?.operations||!services.workflowCatalog)return;
  const operationServices={catalog:()=>state.services.workflowCatalog,
    execution:()=>state.services.workflowExecution?.service(),executionEnabled:(scope:WorkflowProjectScope)=>state.services.workflowExecution?.supports(scope)??false,
    auth:()=>state.auth,projects:()=>state.services.projects,nativeOperations:()=>state.services.workflowNativeOperations};
  const family=workflowOperationContributions(operationServices);
  services.tools.operations.replaceOwner(family.owner,[...family.operations,...workflowNativeOperationContributions(operationServices,family.owner)]);
}
