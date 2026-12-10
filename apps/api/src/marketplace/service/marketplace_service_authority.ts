import { projectServiceAccessElevation, type PlatformProjectServiceElevationTarget } from "../../platform/projects/access/platform_project_access_elevation.js";
import type { PlatformRegisteredProjectServiceReason } from "../../platform/projects/access/platform_project_service_elevation_registry.js";

/** The Marketplace domain owns these two existing, purpose-bounded service identities. */
export function marketplaceInstallationAccessElevation(
  reason: PlatformRegisteredProjectServiceReason<"marketplace-installation">,
  target: PlatformProjectServiceElevationTarget,
) {
  return projectServiceAccessElevation("marketplace-installation", reason, target);
}

export function marketplaceRecoveryAccessElevation(
  reason: PlatformRegisteredProjectServiceReason<"marketplace-runtime-recovery">,
  target: PlatformProjectServiceElevationTarget,
) {
  return projectServiceAccessElevation("marketplace-runtime-recovery", reason, target);
}
