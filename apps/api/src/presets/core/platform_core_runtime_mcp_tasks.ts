import type {PlatformRuntimeServices} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import {createNativeOperationCredentialAuthority} from "../../platform/operations/platform_operation_native_credential.js";
import {createPlatformMcpTasksService,type PlatformMcpTasksService} from "../../platform/mcp/tasks/platform_mcp_tasks_service.js";

interface Host {services:PlatformRuntimeServices;auth?:PlatformAuthService;namespace:string;appRoot?:string}
interface Owner {live:Host;appRoot:string;namespace:string;persistence:PlatformRuntimeServices["persistence"];
  kernel:NonNullable<PlatformRuntimeServices["persistence"]>["executions"];identity?:PlatformAuthService;service:PlatformMcpTasksService}
const owners=new WeakMap<object,Owner>();
const key=(services:PlatformRuntimeServices)=>services.tools?.operations??services;

/** A clone cannot move a task ledger or canonical credential owner to another host/store. */
export function assertPlatformCoreMcpTasksOwner(services:PlatformRuntimeServices,auth?:PlatformAuthService):void {
  const owner=owners.get(key(services));if(!owner)return;
  if(services.persistence!==owner.persistence||services.persistence?.executions!==owner.kernel
    ||services.mcpTasks&&services.mcpTasks!==owner.service||auth&&owner.identity&&auth!==owner.identity)
    throw Error("Native MCP Tasks cannot replace their persistence, execution kernel or primary identity owner");
}

/** The ledger has no worker or timer. The owning native domain continues all execution. */
export function attachPlatformCoreMcpTasks(host:Host):void {
  const {services}=host;assertPlatformCoreMcpTasksOwner(services,host.auth);
  const registry=services.tools?.operations,kernel=services.persistence?.executions;
  if(!registry||!kernel||!host.appRoot)return;
  let owner=owners.get(key(services));
  if(owner) {
    if(owner.appRoot!==host.appRoot||owner.namespace!==host.namespace)throw Error("Native MCP Tasks host configuration conflicts with its registry owner");
    owner.live=host;owner.identity??=host.auth;services.mcpTasks=owner.service;return;
  }
  if(services.mcpTasks)throw Error("Native MCP Tasks host cannot replace an independently configured service");
  const state:Omit<Owner,"service">={live:host,appRoot:host.appRoot,namespace:host.namespace,persistence:services.persistence,kernel,identity:host.auth};
  const service=createPlatformMcpTasksService({kernel,namespace:host.namespace,
    credentialAuthority:createNativeOperationCredentialAuthority({appRoot:host.appRoot,namespace:host.namespace,auth:()=>state.live.auth}),
    operations:()=>state.live.services.tools?.operations});
  owner=Object.assign(state,{service});owners.set(key(services),owner);services.mcpTasks=service;
}
