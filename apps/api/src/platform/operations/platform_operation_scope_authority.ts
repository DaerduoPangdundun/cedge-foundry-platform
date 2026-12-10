import type { PlatformOperationScopeAuthority } from "#shared/platform-operations";

export const PLATFORM_OPERATION_INSTALLATION_SCOPE_PROVIDER = "marketplace.plugin-installation.v1";
export const validScopeAuthorityProvider = (value: unknown): value is string => typeof value === "string"
  && /^[a-z][a-z0-9_.-]{0,127}$/u.test(value);

/** A persisted scope witness contains only opaque grant identity, never domain payloads or credentials. */
export function isPlatformOperationScopeAuthority(value: unknown): value is PlatformOperationScopeAuthority {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return Object.keys(record).length === 2 && Object.hasOwn(record, "provider") && Object.hasOwn(record, "revision")
    && validScopeAuthorityProvider(record.provider) && typeof record.revision === "string"
    && record.revision.length > 0 && record.revision.length <= 256 && record.revision.trim() === record.revision
    && !/[\u0000-\u001f\u007f]/u.test(record.revision);
}

export function samePlatformOperationScopeAuthority(left: PlatformOperationScopeAuthority | undefined, right: PlatformOperationScopeAuthority | undefined): boolean {
  return left?.provider === right?.provider && left?.revision === right?.revision;
}
