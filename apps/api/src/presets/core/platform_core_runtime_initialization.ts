import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformCoreRuntimeServiceOptions } from "./platform_core_runtime_model.js";
import { convergeBuiltInProjectCatalog } from "../../platform/projects/platform_projects.js";
import { reconcileActiveOntologyObjectIndex } from "../../platform/objects/index/platform_object_index_lifecycle.js";
import { rebuildMarketplaceCatalogProjection } from "../../core/runtime/services/control_plane_services.js";
import { platformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { attachPostgresPlatformCoreSimulationRuntime, platformSimulationPersistenceMode } from "./platform_core_runtime_simulation.js";

/** Startup reconciliation is separate from synchronous service construction and capability binding. */
export async function initializePlatformCoreRuntimeServices(
  services: PlatformRuntimeServices, options: PlatformCoreRuntimeServiceOptions, appRoot?: string
): Promise<PlatformRuntimeServices> {
  if (services.projects && services.persistence) {
    await convergeBuiltInProjectCatalog(services.persistence, { namespace: options.runtimeId },
      platformTenantScope({ organizationId: options.organizationId, spaceId: options.defaultSpaceId }));
  }
  if (services.objects && services.persistence) {
    await reconcileActiveOntologyObjectIndex(services.persistence, {
      namespace: options.runtimeId,
      tenant: platformTenantScope({ organizationId: options.organizationId, spaceId: options.defaultSpaceId }),
      actor: `${options.runtimeId}:object-index-reconciler`
    });
  }
  if (services.persistence && services.foundryConfig) {
    try {
      await rebuildMarketplaceCatalogProjection(services.persistence, services.foundryConfig, options.runtimeId,
        platformTenantScope({ organizationId: options.organizationId, spaceId: options.defaultSpaceId }));
    } catch {
      // Publication history remains the read source when the optional projection cannot be rebuilt.
    }
  }
  if (platformSimulationPersistenceMode() === "postgres") await attachPostgresPlatformCoreSimulationRuntime(services, options, appRoot);
  return services;
}
