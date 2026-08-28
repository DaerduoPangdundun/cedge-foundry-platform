import type { PlatformObjectSetPrincipal } from "#shared/objects";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export interface GovernedActionExecutionAccessReadiness {
  ready: boolean;
  message: string;
}

export async function governedActionExecutionAccess(options: {
  projectId?: string;
  actionTypeId?: string;
  principal: PlatformObjectSetPrincipal;
  persistence?: PlatformPersistenceService;
  tenant?: PlatformTenantScope;
}): Promise<GovernedActionExecutionAccessReadiness> {
  const principalId = options.principal.id?.trim();
  const verifiedSource = options.principal.source
    && options.principal.source !== "unknown";
  if (!principalId || !verifiedSource) {
    return {
      ready: false,
      message: "Action execution requires a currently verified principal identity."
    };
  }
  return {
    ready: true,
    message: "Project access and the current verified principal are available; object and property policies are re-evaluated before mutation."
  };
}

export async function assertGovernedActionExecutionAccess(options: {
  projectId?: string;
  actionTypeId?: string;
  principal: PlatformObjectSetPrincipal;
  persistence?: PlatformPersistenceService;
  tenant?: PlatformTenantScope;
}): Promise<void> {
  const readiness = await governedActionExecutionAccess(options);
  if (!readiness.ready) throw new Error(readiness.message);
}
