import type {NativeWorkflowOperationProvider} from "../platform/operations/platform_operation_native_workflow_provider.js";
import type {ExecutionServices} from "./workflow_execution_service.js";
import type {WorkflowNativeAuthorityServices} from "./workflow_native_authority.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import type { PlatformLogicService,PlatformObjectService } from "../core/runtime/platform_runtime_services.js";
import type { PlatformAgentStudioService } from "../platform/agents/platform_agent_contract.js";
import type { WorkflowCatalogService, WorkflowProjectScope } from "./workflow_catalog_service.js";
import { authorizeWorkflowDefinitionDependencies } from "./workflow_definition_access.js";
import { WorkflowExecutionService } from "./workflow_execution_service.js";
import { WorkflowInvocationAdapter } from "./workflow_invocation_adapter.js";
import { WorkflowRunScheduler, type WorkflowSchedulerTenant } from "./workflow_run_scheduler.js";
import type { WorkflowRunStore } from "./workflow_run_store.js";
import { WorkflowRunWorker } from "./workflow_run_worker.js";

type WorkflowRuntimeDomains={nativeOperations?:NativeWorkflowOperationProvider;projects:PlatformProjectService;logic?:PlatformLogicService;objects?:PlatformObjectService;agents?:PlatformAgentStudioService};

/** Runtime assembly binds the real auth service after auth.ready(), before HTTP ingress. */
export class WorkflowExecutionRuntime {
  private execution?: WorkflowExecutionService;
  private scheduler?: WorkflowRunScheduler;
  constructor(private readonly store: WorkflowRunStore, private readonly catalog: WorkflowCatalogService, private readonly services:WorkflowRuntimeDomains|(()=>WorkflowRuntimeDomains), private readonly tenants: WorkflowSchedulerTenant[], private readonly workerId: string,private readonly nativeAuthority:WorkflowNativeAuthorityServices|((auth:PlatformAuthService)=>WorkflowNativeAuthorityServices)={}) {}
  attach(auth: PlatformAuthService, platformApiBaseUrl: string): void {
    if (this.execution) throw new Error("Workflow runtime identity is already attached");
    const domains=()=>typeof this.services==="function"?this.services():this.services;
    const services={auth,get nativeOperations(){return domains().nativeOperations;},get projects(){return domains().projects;},get logic(){return domains().logic;},get objects(){return domains().objects;},get agents(){return domains().agents;}};
    const adapter = new WorkflowInvocationAdapter(Object.assign(Object.create(services),{platformApiBaseUrl}));
    const execution = new WorkflowExecutionService(Object.assign(Object.create(services),{...(typeof this.nativeAuthority==="function"?this.nativeAuthority(auth):this.nativeAuthority),store:this.store,catalog:this.catalog,executionEnabled:(scope:WorkflowProjectScope)=>this.supports(scope),
      authorizeOutput:(...args:Parameters<NonNullable<ExecutionServices["authorizeOutput"]>>)=>adapter.authorizeOutput(...args),
      authorizeDefinition: (...[scope,definition,access]:Parameters<ExecutionServices["authorizeDefinition"]>) => authorizeWorkflowDefinitionDependencies(definition, { ...scope, accessOptions: access.projectAccess,nativeAccess:access.objectAccess }, services) }));
    const worker = new WorkflowRunWorker({ nativeOperations:()=>domains().nativeOperations,store: this.store, catalog: this.catalog, adapter, authorize:(scope,checkpoint,phase)=>execution.authorizeRequester(scope,checkpoint,phase),authorizeResult:(scope,checkpoint,command,outcome)=>execution.authorizeInvocationResult(scope,checkpoint,command,outcome) }, this.workerId);
    this.scheduler = new WorkflowRunScheduler(this.store, worker, this.tenants, error => console.error("Workflow scheduler failed", error));
    this.execution = execution;
  }
  service(): WorkflowExecutionService | undefined { return this.execution; }
  supports(scope: WorkflowProjectScope): boolean { return this.scheduler?.supports(scope) ?? false; }
  start(): void { this.scheduler?.start(); }
  stop(): Promise<void> { return this.scheduler?.stop() ?? Promise.resolve(); }
  status() { return this.scheduler?.status() ?? { started: false, scanning: false, active: 0, tenants: this.tenants.length, ticks: 0, failures: 0, processed: 0, lastFinishedAt: "" }; }
}
