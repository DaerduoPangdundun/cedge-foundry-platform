import { DeveloperApplicationError } from "../developer_application_error.js";
import { normalizeSelection, normalizeSelectionStrings as uniqueStrings } from "../developer_application_selection.js";
import type { DeveloperApplicationAuthorizationProfile, DeveloperApplicationRecord, DeveloperApplicationSharingRole } from "#shared/developer-applications";
import type { DeveloperApplicationAccessContext } from "../contracts/developer_application_contract.js";
import { SAFE_ID_RE, unique } from "../validation/developer_application_values.js";

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function normalizeAuthorizationProfile(
  value: Partial<DeveloperApplicationAuthorizationProfile> | undefined,
  applicationType: DeveloperApplicationRecord["applicationType"],
): DeveloperApplicationAuthorizationProfile {
  const supportedModes: DeveloperApplicationAuthorizationProfile["mode"][] =
    applicationType === "client"
      ? ["user_delegated"]
      : applicationType === "backend_service"
        ? ["service_principal"]
        : ["user_delegated", "service_principal"];
  const requestedModes = Array.isArray(value?.modes)
    ? value.modes.filter(
      (
        candidate,
      ): candidate is DeveloperApplicationAuthorizationProfile["mode"] =>
        supportedModes.includes(candidate),
    )
    : [];
  const modes = Array.from(
    new Set(requestedModes.length ? requestedModes : supportedModes),
  );
  const defaultMode =
    applicationType === "client" ? "user_delegated" : "service_principal";
  const mode = modes.includes(value?.mode ?? defaultMode)
    ? (value?.mode ?? defaultMode)
    : modes[0]!;
  return {
    mode,
    modes,
    restrictionMode:
      value?.restrictionMode === "unrestricted" ? "unrestricted" : "restricted",
    redirectUris: normalizeUrls(value?.redirectUris, false),
    corsOrigins: normalizeUrls(value?.corsOrigins, true),
    sharedOrganizationIds: normalizeSafeIds(value?.sharedOrganizationIds),
    sharedPrincipalIds: normalizeSafeIds(value?.sharedPrincipalIds),
    sharedPrincipalRoles: normalizeSharingRoles(value?.sharedPrincipalRoles),
  };
}

export function normalizeSharingRoles(
  value: unknown,
): Record<string, DeveloperApplicationSharingRole> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([principalId, role]) =>
      SAFE_ID_RE.test(principalId.trim()) &&
        (role === "owner" || role === "editor" || role === "viewer")
        ? [[principalId.trim(), role]]
        : [],
    ),
  );
}

export function normalizeSafeIds(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return unique(
    values.flatMap((value) =>
      typeof value === "string" && SAFE_ID_RE.test(value.trim())
        ? [value.trim()]
        : [],
    ),
  );
}

export function normalizeLoadedApplication(
  application: DeveloperApplicationRecord,
): DeveloperApplicationRecord {
  const normalizedAuthorizationProfile = normalizeAuthorizationProfile(
    application.authorizationProfile,
    application.applicationType,
  );
  return {
    ...application,
    icon: applicationIcon(application.icon),
    iconColor: applicationIconColor(application.iconColor),
    resourceSelection: normalizeSelection(application.resourceSelection),
    authorizationProfile: {
      ...normalizedAuthorizationProfile,
      restrictionMode:
        application.authorizationProfile.restrictionMode ?? "restricted",
      sharedPrincipalRoles: normalizeSharingRoles(
        application.authorizationProfile.sharedPrincipalRoles,
      ),
    },
  };
}

export function applicationIcon(value: string | undefined): string {
  const icon = value?.trim().toLowerCase();
  return icon && /^[a-z0-9][a-z0-9-]{0,63}$/.test(icon) ? icon : "media";
}

export function applicationIconColor(value: string | undefined): string {
  const color = value?.trim().toLowerCase();
  return color && /^#[0-9a-f]{6}$/.test(color) ? color : "#4c90d9";
}

export function normalizeUrls(values: unknown, originsOnly: boolean): string[] {
  if (!Array.isArray(values)) return [];
  return unique(
    values.flatMap((value): string[] => {
      if (typeof value !== "string" || !value.trim()) return [];
      try {
        const url = new URL(value.trim());
        if (url.protocol !== "http:" && url.protocol !== "https:") return [];
        return [originsOnly ? url.origin : url.toString()];
      } catch {
        return [];
      }
    }),
  );
}

export function normalizeSlug(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  if (!SLUG_RE.test(slug))
    throw new DeveloperApplicationError(
      "invalid developer application slug",
      400,
      "INVALID_APPLICATION_SLUG",
    );
  return slug;
}

export function authorizedSecurityMarkings(
  requested: unknown,
  context: DeveloperApplicationAccessContext,
): string[] {
  const markings = uniqueStrings(requested);
  const granted = new Set(uniqueStrings(context.actorMarkingIds));
  const forbidden = markings.filter((markingId) => !granted.has(markingId));
  if (forbidden.length) {
    throw new DeveloperApplicationError(
      `developer application security markings are not granted to the acting principal: ${forbidden.join(", ")}`,
      403,
      "APPLICATION_SECURITY_MARKING_FORBIDDEN",
      { markingIds: forbidden },
    );
  }
  return markings;
}
