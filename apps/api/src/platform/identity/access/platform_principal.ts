import type {
  PlatformPrincipal,
  PlatformPrincipalResponse,
  PlatformPrincipalSource
} from "#shared/identity";

export interface PlatformActorLike {
  id?: string;
  user?: string;
  roles?: string[];
  permissions?: string[];
}

export const ANONYMOUS_PLATFORM_PRINCIPAL: PlatformPrincipal = {
  id: "anonymous",
  source: "unknown"
};

export function normalizePlatformPrincipal(
  principal: PlatformPrincipal | undefined,
  fallback?: PlatformPrincipal
): PlatformPrincipal | undefined {
  const id = textValue(principal?.id);
  const displayName = textValue(principal?.displayName);
  const roles = unique(principal?.roles);
  const groups = unique(principal?.groups);
  const permissions = unique(principal?.permissions);
  const organizationIds = unique(principal?.organizationIds);
  const markingIds = unique(principal?.markingIds);
  const classificationIds = unique(principal?.classificationIds);
  const attributes = principalAttributes(principal?.attributes);
  const source = principalSource(principal?.source);
  if (!id && !displayName && !roles.length && !groups.length && !permissions.length
    && !organizationIds.length && !markingIds.length && !classificationIds.length
    && !Object.keys(attributes).length) {
    return fallback ? normalizePlatformPrincipal(fallback) : undefined;
  }
  return {
    ...(id ? { id } : {}),
    ...(displayName ? { displayName } : {}),
    ...(roles.length ? { roles } : {}),
    ...(groups.length ? { groups } : {}),
    ...(permissions.length ? { permissions } : {}),
    ...(organizationIds.length ? { organizationIds } : {}),
    ...(markingIds.length ? { markingIds } : {}),
    ...(classificationIds.length ? { classificationIds } : {}),
    ...(Object.keys(attributes).length ? { attributes } : {}),
    ...(source ? { source } : {})
  };
}

export function principalHasAnyRoleOrPermission(
  principal: PlatformPrincipal | undefined,
  accepted: { roles?: string[]; permissions?: string[] }
): boolean {
  const roles = principalRoleSet(principal);
  const permissions = principalPermissionSet(principal);
  return (accepted.roles ?? []).some((role) => roles.has(role.toLowerCase()))
    || (accepted.permissions ?? []).some((permission) => permissions.has(permission.toLowerCase()));
}

export function principalRoleSet(principal: PlatformPrincipal | undefined): Set<string> {
  return new Set((principal?.roles ?? []).map((role) => role.toLowerCase()));
}

export function principalPermissionSet(principal: PlatformPrincipal | undefined): Set<string> {
  return new Set((principal?.permissions ?? []).map((permission) => permission.toLowerCase()));
}

export function trustedPlatformPrincipal(
  response: Pick<PlatformPrincipalResponse, "authenticated" | "mode" | "principal">
): PlatformPrincipal | undefined {
  if (response.authenticated) {
    return normalizePlatformPrincipal(response.principal);
  }
  return undefined;
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function principalSource(value: PlatformPrincipalSource | undefined): PlatformPrincipalSource | undefined {
  return value === "system"
    || value === "api_key"
    || value === "mcp_oauth"
    || value === "verified_session"
    || value === "unknown"
    ? value
    : undefined;
}

function unique(values: string[] | undefined): string[] {
  return Array.from(new Set((values ?? []).map((value) => value.trim()).filter(Boolean)));
}

function principalAttributes(
  attributes: PlatformPrincipal["attributes"] | undefined
): NonNullable<PlatformPrincipal["attributes"]> {
  return Object.fromEntries(Object.entries(attributes ?? {}).filter(([key, value]) => (
    Boolean(key.trim()) && validPrincipalAttributeValue(value)
  )));
}

function validPrincipalAttributeValue(value: unknown): boolean {
  if (value === null || ["string", "number", "boolean"].includes(typeof value)) return true;
  return Array.isArray(value) && value.every((item) => (
    item === null || ["string", "number", "boolean"].includes(typeof item)
  ));
}
