import type { PlatformAuthSessionResponse } from "../shared/types";
import type { I18nApi } from "../i18n";

export function localizedAccountDisplayName(
  authSession: PlatformAuthSessionResponse | null,
  i18n: I18nApi,
): string {
  const rawName = authSession?.user?.displayName
    || authSession?.user?.username
    || authSession?.principal?.displayName
    || authSession?.principal?.id
    || "";
  const displayName = rawName.trim();
  if (!displayName) return i18n.t("primary.account");

  const normalizedDisplayName = displayName.toLowerCase();
  const username = authSession?.user?.username?.trim().toLowerCase();
  const permissions = new Set(
    [...(authSession?.user?.permissions ?? []), ...(authSession?.principal?.permissions ?? [])]
      .map((permission) => permission.toLowerCase()),
  );
  const looksLikeSeededPlatformAdmin = username === "admin"
    || normalizedDisplayName === "platform admin"
    || normalizedDisplayName === "platform administrator";
  const hasPlatformAdminAuthority = permissions.has("platform.admin")
    || permissions.has("auth.users.manage");
  return looksLikeSeededPlatformAdmin && hasPlatformAdminAuthority
    ? i18n.t("account.platformAdmin")
    : displayName;
}

export function sessionHasPlatformAdminAuthority(
  authSession: PlatformAuthSessionResponse | null,
): boolean {
  const permissions = new Set(
    [...(authSession?.user?.permissions ?? []), ...(authSession?.principal?.permissions ?? [])]
      .map((permission) => permission.toLowerCase()),
  );
  return permissions.has("platform.admin");
}

export function defaultLogicFileName(now = new Date()): string {
  return `Logic (${new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    month: "short",
    second: "2-digit",
    weekday: "short",
    year: "numeric",
  }).format(now)})`;
}
