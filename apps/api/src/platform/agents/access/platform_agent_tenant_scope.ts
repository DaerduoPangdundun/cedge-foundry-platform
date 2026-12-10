import type {
  PlatformTenantScope,
  ResolvedPlatformTenantScope
} from "../../tenancy/platform_tenant_scope.js";
import { PlatformAgentError } from "../models/platform_agent_model.js";

export function requireAgentTenantScope(
  scope: PlatformTenantScope | undefined
): ResolvedPlatformTenantScope {
  const organizationId = scope?.organizationId?.trim();
  const spaceId = scope?.spaceId?.trim();
  if (!organizationId || !spaceId) {
    throw new PlatformAgentError("agent tenant context is required", 400);
  }
  return { organizationId, spaceId };
}
