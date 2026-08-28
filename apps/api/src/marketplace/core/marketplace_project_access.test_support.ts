import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";
import { projectTestServiceAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";

export function marketplaceTestProjectAccess(
  reason = "exercise governed Marketplace project access"
): PlatformProjectAccessOptions {
  return projectTestServiceAccessElevation("marketplace-test", reason);
}

export function marketplaceTestRuntimeProjectAccess(
  reason?: string
): { projectAccess: PlatformProjectAccessOptions } {
  return { projectAccess: marketplaceTestProjectAccess(reason) };
}
