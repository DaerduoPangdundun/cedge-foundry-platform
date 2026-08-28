import type { PlatformObjectIndexSecurityPlan } from "./platform_object_index_persistence.js";

/**
 * Explicit bypass for offline index maintenance and persistence contract tests.
 * Interactive/read paths must compile a principal-bound object_security plan instead.
 */
export const TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY: PlatformObjectIndexSecurityPlan = Object.freeze({
  kind: "object_security_disabled",
  reason: "trusted_maintenance"
});

export function requireObjectIndexSecurityPlan(
  security: PlatformObjectIndexSecurityPlan | undefined
): PlatformObjectIndexSecurityPlan {
  if (!security) {
    throw new Error("Object Index read requires an explicit server-owned security plan.");
  }
  return security;
}
