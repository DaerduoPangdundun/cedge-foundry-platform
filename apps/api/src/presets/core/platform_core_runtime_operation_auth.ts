import type { PlatformRuntime } from "../../core/runtime/platform_runtime_core.js";
import { runtimeCapabilityService } from "../../core/runtime/runtime_capabilities.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import { attachPlatformCoreApplicationOperations } from "./platform_core_runtime_applications.js";
import { attachPlatformCoreFoundationOperations } from "./platform_core_runtime_foundation_operations.js";
import { attachPlatformCoreAgentOperations, attachPlatformCoreWorkshopOperations } from "./platform_core_runtime_published_operations.js";
import { attachPlatformCoreWorkflowOperations } from "./platform_core_runtime_workflow_operations.js";

/** Bind the host's identity to the runtime-owned operation registry before building HTTP routes. */
export function bindPlatformCoreOperationAuth(runtime: PlatformRuntime, appRoot: string, auth?: PlatformAuthService): void {
  const tools = runtimeCapabilityService(runtime, "core.tools", "tools");
  const projects = runtimeCapabilityService(runtime, "core.projects", "projects");
  if (!tools?.operations || !projects) return;

  // The operation owners retain the composed services for native execution and background work.
  const { services } = runtime;
  attachPlatformCoreFoundationOperations(services, auth);
  if (runtimeCapabilityService(runtime, "core.workflow-catalog", "workflowCatalog")) {
    attachPlatformCoreWorkflowOperations(services, auth);
  }
  if (runtimeCapabilityService(runtime, "core.agents", "agents")) {
    attachPlatformCoreAgentOperations(services, auth);
  }
  if (runtimeCapabilityService(runtime, "core.workshop", "workshop")) {
    attachPlatformCoreWorkshopOperations(services, auth);
  }
  attachPlatformCoreApplicationOperations(services, { auth, appRoot, persistenceNamespace: runtime.id });
}
