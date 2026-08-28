import type {
  PlatformActionService,
  PlatformFoundryConfigService,
  PlatformObjectSetAccessRequest
} from "../core/runtime/platform_runtime_services.js";
import { actionRegistryForScopeWithOverlays } from "../actions/registry/service.js";

export async function projectScopedWorkshopActions({
  actions,
  foundryConfig,
  projectId,
  access
}: {
  actions?: PlatformActionService;
  foundryConfig?: PlatformFoundryConfigService;
  projectId: string;
  access?: PlatformObjectSetAccessRequest;
}): Promise<PlatformActionService | undefined> {
  if (!actions) return undefined;
  const { registry } = await actionRegistryForScopeWithOverlays(
    { actions, foundryConfig },
    { projectId },
    access
  );
  return {
    ...actions,
    registry: () => registry
  };
}
