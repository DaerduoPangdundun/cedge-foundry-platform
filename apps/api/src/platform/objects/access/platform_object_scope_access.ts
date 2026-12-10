import type { PlatformObjectSetAccessRequest, PlatformObjectSetPrincipal } from "../../../core/runtime/platform_runtime_services.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../../identity/model/platform_auth_model.js";
import { principalHasAnyRoleOrPermission } from "../../identity/access/platform_principal.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

const issuedFullObjectScopeServiceAccess = new WeakMap<object, { serviceId: string; reason: string }>();

export function objectFullScopeServiceAccess(
  serviceId: string,
  reason: string,
  tenant: PlatformTenantScope = {}
): PlatformObjectSetAccessRequest {
  const access: PlatformObjectSetAccessRequest = {
    ...tenant,
    mode: "read",
    scope: "all"
  };
  issuedFullObjectScopeServiceAccess.set(access, {
    serviceId: requiredServiceText(serviceId, "full object scope service identity"),
    reason: requiredServiceText(reason, "full object scope service reason")
  });
  return access;
}

export function principalCanUseFullObjectScope(
  principal: PlatformObjectSetPrincipal | undefined
): boolean {
  return principalHasAnyRoleOrPermission(principal, {
    permissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN]
  });
}

export function accessCanUseFullObjectScope(
  access: PlatformObjectSetAccessRequest | undefined
): boolean {
  return Boolean(
    access?.scope === "all"
    && (principalCanUseFullObjectScope(access.principal) || issuedFullObjectScopeServiceAccess.has(access))
  );
}

export function fullObjectScopeServiceAuditEvidence(
  access: PlatformObjectSetAccessRequest | undefined
): { serviceId: string; reason: string } | undefined {
  return access ? issuedFullObjectScopeServiceAccess.get(access) : undefined;
}

function requiredServiceText(value: unknown, label: string): string {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized || normalized.length > 256 || /[\r\n]/.test(normalized)) {
    throw new Error(`${label} is invalid`);
  }
  return normalized;
}
