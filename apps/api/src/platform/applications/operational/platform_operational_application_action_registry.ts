import type { ActionTypeRegistryResponse } from "#shared/actions";
import type {
  PlatformActionService,
  PlatformFoundryConfigService,
  PlatformObjectSetAccessRequest
} from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { actionRegistryForScopeWithOverlays } from "../../../actions/registry/service.js";
import { operationalApplicationProjectObjectAccess } from "./platform_operational_application_access.js";

export async function operationalApplicationActionRegistry(options: {
  actions: PlatformActionService;
  foundryConfig?: PlatformFoundryConfigService;
  objectSetAccess?: PlatformObjectSetAccessRequest;
  persistence?: PlatformPersistenceService;
  projectId: string;
}): Promise<ActionTypeRegistryResponse> {
  const scope = {
    projectId: options.projectId,
    scope: "project" as const
  };
  const access = operationalApplicationProjectObjectAccess(
    options.objectSetAccess,
    options.projectId
  );
  const registry = (await actionRegistryForScopeWithOverlays(
    {
      actions: options.actions,
      foundryConfig: options.foundryConfig
    },
    scope,
    access
  )).registry;
  return registry;
}
