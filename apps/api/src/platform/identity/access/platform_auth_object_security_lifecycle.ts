import type {
  PlatformObjectSecurityReferenceUsageResponse,
  PlatformObjectSecurityReferenceValidationRequest
} from "#shared/identity";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { PlatformAuthError } from "../model/platform_auth_model.js";

export type PlatformObjectSecurityReferenceUsageResolver = (
  request: PlatformObjectSecurityReferenceValidationRequest,
  scope: PlatformTenantScope
) => Promise<PlatformObjectSecurityReferenceUsageResponse>;

export async function assertPrincipalNotReferencedByObjectSecurity(
  resolver: PlatformObjectSecurityReferenceUsageResolver | undefined,
  request: PlatformObjectSecurityReferenceValidationRequest,
  scope: PlatformTenantScope,
  principalKind: "user" | "group" | "service account"
): Promise<void> {
  if (!resolver) {
    throw new PlatformAuthError("object security reference usage validation is unavailable", 503);
  }
  let usage: PlatformObjectSecurityReferenceUsageResponse;
  try {
    usage = await resolver(request, scope);
  } catch (error) {
    throw new PlatformAuthError(
      `object security reference usage validation is unavailable: ${error instanceof Error ? error.message : String(error)}`,
      503
    );
  }
  if (usage.total > 0) {
    throw new PlatformAuthError(
      `${principalKind} is referenced by ${usage.total} active object security ${usage.total === 1 ? "policy" : "policies"}; disable it and migrate those policies before deletion`,
      409
    );
  }
}
