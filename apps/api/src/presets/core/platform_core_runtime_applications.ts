import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import { freeApplicationReadOperationContributions } from "../../platform/applications/operations/free_application_read_operations.js";
import { freeApplicationTaskOperationContributions } from "../../platform/applications/operations/free_application_task_operations.js";
import {freeApplicationNativeOperationContributions} from "../../platform/applications/operations/free_application_native_operations.js";
import {freeApplicationBoundReadOperationContributions} from "../../platform/applications/operations/free_application_bound_read_operations.js";
import {freeApplicationConnectorReadOperationContributions} from "../../platform/applications/operations/free_application_connector_read_operations.js";
import {freeApplicationLogicOperationContributions} from "../../platform/applications/operations/free_application_logic_operations.js";
import {attachPlatformCoreApplicationReads} from "./platform_core_runtime_application_reads.js";
import type { FreeApplicationContext } from "../../platform/applications/runtime/free_application_context.js";
import { getFreeApplicationTaskService } from "../../platform/applications/tasks/free_application_task_service.js";
import { createNativeOperationCredentialAuthority } from "../../platform/operations/platform_operation_native_credential.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import { bindPlatformRuntimeModelAuthority, platformRuntimeModelCredentialResolver } from "../../core/runtime/security/platform_runtime_model_authority.js";

type ApplicationOptions = Pick<FreeApplicationContext, "auth" | "persistenceNamespace" | "getOriginalCredentialAuthority"> & {appRoot?: string};

/** Each actual project service retains its live canonical Auth resolver across composition clones. */
export function platformCoreApplicationContext(services: Partial<Pick<PlatformRuntimeServices, "projects" | "agents" | "tools" | "persistence" | "freeApplicationNative"|"freeApplicationRead"|"freeApplicationConnectorRead"|"freeApplicationLogic">>,
  options: ApplicationOptions = {}): FreeApplicationContext {
  const {appRoot, ...contextOptions} = options;
  bindPlatformRuntimeModelAuthority(services.projects, options.auth);
  const context: FreeApplicationContext = {projects: services.projects, agents: services.agents, tools: services.tools,
    persistence: services.persistence, nativeConsumer:services.freeApplicationNative,readConsumer:services.freeApplicationRead,connectorReadConsumer:services.freeApplicationConnectorRead,logicConsumer:services.freeApplicationLogic, ...contextOptions};
  if (!context.getOriginalCredentialAuthority && appRoot && services.projects) {
    const resolveModelAuthorityCredential = platformRuntimeModelCredentialResolver(services.projects);
    const authority = createNativeOperationCredentialAuthority({appRoot, namespace: persistenceNamespace(options.persistenceNamespace),
      auth: () => ({resolveModelAuthorityCredential: async reference => {
        const value = await resolveModelAuthorityCredential(reference);
        if (!value) throw new Error("Original application credential is unavailable");
        return value;
      }})});
    context.getOriginalCredentialAuthority = () => authority;
  }
  return context;
}

/** Attach application families after their authoritative project/Agent services have been composed. */
export function attachPlatformCoreApplicationOperations(services: PlatformRuntimeServices, options: ApplicationOptions = {}): void {
  if (!services.projects) return;
  if (!services.tools?.operations) throw new Error("Application operations require the executable platform operation registry.");
  attachPlatformCoreApplicationReads({services,auth:options.auth,appRoot:options.appRoot,namespace:persistenceNamespace(options.persistenceNamespace)});
  const context = platformCoreApplicationContext(services, options);
  const reads = freeApplicationReadOperationContributions(context);
  services.tools.operations.replaceOwner(reads.owner, [...reads.operations, ...freeApplicationTaskOperationContributions(context, reads.owner),
    ...freeApplicationNativeOperationContributions(context,reads.owner,()=>services.freeApplicationNative),...freeApplicationBoundReadOperationContributions(context,reads.owner,()=>services.freeApplicationRead),...freeApplicationConnectorReadOperationContributions(context,reads.owner,()=>services.freeApplicationConnectorRead),...freeApplicationLogicOperationContributions(context,reads.owner,()=>services.freeApplicationLogic)]);
  if (context.auth?.resolveObjectSecurityPrincipal && context.agents && context.persistence?.freeApplicationAnalysis && context.persistence.withAdvisoryLock) {
    getFreeApplicationTaskService(context);
  }
}
