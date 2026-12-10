import type { IconName } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import type {
  PlatformAuthEffectiveAccess,
  PlatformAuthSessionResponse,
  PlatformAuthUser
} from "../../../shared/types";
import type { AccountAdministrationTarget, AccountSettingsView } from "./accountSettingsTypes";

export const ACCOUNT_SETTINGS_VIEW_ICONS: Record<AccountSettingsView, IconName> = {
  profile: "person",
  security: "shield",
  sessions: "desktop",
  usage: "time"
};

export function isAuthManager(session: PlatformAuthSessionResponse | null): boolean {
  const permissions = accountPermissionSet(session);
  return permissions.has("platform.admin")
    || [
      "auth.users.manage",
      "auth.identity-sources.manage",
      "auth.service-accounts.manage",
      "auth.sessions.manage",
      "auth.audit.read"
    ].some((permission) => permissions.has(permission));
}

export function accountAdministrationTargets(
  session: PlatformAuthSessionResponse | null
): AccountAdministrationTarget[] {
  const permissions = accountPermissionSet(session);
  if (permissions.has("platform.admin")) {
    return ["organizationPermissions", "authentication", "sessionManagement", "serviceAccounts", "auditLog"];
  }
  const targets: AccountAdministrationTarget[] = [];
  if (permissions.has("auth.users.manage")) targets.push("organizationPermissions");
  if (permissions.has("auth.identity-sources.manage")) targets.push("authentication");
  if (permissions.has("auth.sessions.manage")) targets.push("sessionManagement");
  if (permissions.has("auth.service-accounts.manage")) targets.push("serviceAccounts");
  if (permissions.has("auth.audit.read")) targets.push("auditLog");
  return targets;
}

export function accountEffectiveAccess(session: PlatformAuthSessionResponse | null): PlatformAuthEffectiveAccess {
  if (session?.access) return session.access;
  return {
    roles: [],
    groups: [],
    permissions: []
  };
}

export function accountUserDisplayName(
  user: Pick<PlatformAuthUser, "username" | "displayName"> | undefined,
  i18n: I18nApi
): string {
  if (!user) return i18n.t("account.user.current");
  const displayName = user.displayName || user.username || i18n.t("account.user.current");
  if (user.username === "admin" && displayName.toLowerCase() === "platform admin") {
    return i18n.t("account.platformAdmin");
  }
  return displayName;
}

export function accountStatusLabel(status: string | undefined, i18n: I18nApi): string {
  if (status === "active") return i18n.t("account.status.active");
  if (status === "disabled") return i18n.t("account.status.disabled");
  return status ?? i18n.t("account.unknown");
}

export function accountDomainLabel(domain: string | undefined, i18n: I18nApi): string {
  if (!domain) return i18n.t("account.unknown");
  return domain.toLowerCase() === "internal" ? i18n.t("account.domain.internal") : domain;
}

export function accountCredentialSourceLabel(source: string | undefined, i18n: I18nApi): string {
  if (source === "authorization_bearer") return i18n.t("account.credential.authorizationBearer");
  if (source === "session_header") return i18n.t("account.credential.sessionHeader");
  if (source === "cookie") return i18n.t("account.credential.cookie");
  return i18n.t("account.unknown");
}

export function accountDateTimeLabel(value: string | undefined, i18n: I18nApi): string {
  if (!value) return i18n.t("account.unknown");
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(i18n.locale, { dateStyle: "short", timeStyle: "short" });
}

export function accountUserAgentLabel(value: string | undefined, i18n: I18nApi): string {
  if (!value) return i18n.t("account.unknown");
  const browser = value.match(/(Chrome|Firefox|Safari|Edg|HeadlessChrome)\/[\d.]+/)?.[0]
    ?? i18n.t("account.userAgent.browser");
  const os = value.match(/Windows NT [^) ;]+|Mac OS X [^) ;]+|Linux|Android [^) ;]+|iPhone OS [^) ;]+/)?.[0];
  return os ? `${browser} · ${os}` : browser;
}

export function accountErrorMessage(error: unknown, i18n: I18nApi): string {
  return error instanceof Error && error.message.trim() ? error.message : i18n.t("account.unknown");
}

function accountPermissionSet(session: PlatformAuthSessionResponse | null): Set<string> {
  return new Set(
    [...(session?.user?.permissions ?? []), ...(session?.principal?.permissions ?? [])]
      .map((permission) => permission.toLowerCase())
  );
}
