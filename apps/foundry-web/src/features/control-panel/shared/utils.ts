import type {
  ControlPanelApprovalRecord,
  PlatformAuthGroup,
  PlatformAuthIdentitySource,
  PlatformAuthServiceAccount,
  PlatformAuthUser,
  PlatformSecretMetadata
} from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import { ApiError } from "../../../shared/api";

export function splitListInput(value: string): string[] {
  return value
    .split(/[,\n]+/g)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function joinListInput(value: readonly string[] | undefined): string {
  return normalizeStringListForUi(value).join(", ");
}

export function normalizeStringListForUi(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map((item) => String(item).trim()).filter(Boolean)
    : [];
}

export function normalizeServiceAccountsForUi(accounts: PlatformAuthServiceAccount[] | undefined): PlatformAuthServiceAccount[] {
  return (accounts ?? []).map(normalizeServiceAccountForUi);
}

export function normalizeServiceAccountForUi(account: PlatformAuthServiceAccount): PlatformAuthServiceAccount {
  const apiKeys = Array.isArray(account.apiKeys) ? account.apiKeys : [];
  return {
    ...account,
    apiKeys,
    apiKeySummary: account.apiKeySummary ?? {
      active: apiKeys.filter((key) => key.status === "active").length,
      expired: apiKeys.filter((key) => key.status === "expired").length,
      revoked: apiKeys.filter((key) => key.status === "revoked").length,
      total: apiKeys.length
    },
    apiKeyPage: account.apiKeyPage ?? { limit: apiKeys.length, nextCursor: null },
    roles: normalizeStringListForUi(account.roles),
    groups: normalizeStringListForUi(account.groups),
    permissions: normalizeStringListForUi(account.permissions)
  };
}

export function dateTimeInputToIso(value: string): string | undefined {
  if (!value.trim()) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function compactDateTimeLabel(value: string | undefined): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
}

export function serviceAccountErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export function isOptimisticConcurrencyConflict(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409;
}

export function identitySourceTypeLabel(type: PlatformAuthIdentitySource["type"], i18n: ReturnType<typeof useI18n>): string {
  if (type === "internal") return i18n.t("controlPanel.authentication.typeInternal");
  if (type === "oidc") return i18n.t("controlPanel.authentication.typeOidc");
  if (type === "saml") return i18n.t("controlPanel.authentication.typeSaml");
  return i18n.t("controlPanel.authentication.typeAdfs");
}

export function identityAuthenticationLabel(mode: PlatformAuthIdentitySource["authenticationMode"], i18n: ReturnType<typeof useI18n>): string {
  return mode === "local_password"
    ? i18n.t("controlPanel.authentication.localPassword")
    : i18n.t("controlPanel.authentication.externalSso");
}

export function identityProvisioningLabel(mode: PlatformAuthIdentitySource["userProvisioning"], i18n: ReturnType<typeof useI18n>): string {
  if (mode === "platform_managed") return i18n.t("controlPanel.authentication.platformManaged");
  if (mode === "external_managed") return i18n.t("controlPanel.authentication.externalManaged");
  return i18n.t("controlPanel.authentication.justInTime");
}

export function sessionAgentLabel(value: string | undefined, i18n: ReturnType<typeof useI18n>): string {
  if (!value) return i18n.t("status.unknown");
  const browser = value.match(/(Chrome|Firefox|Safari|Edg|HeadlessChrome)\/[\d.]+/)?.[0] ?? i18n.t("controlPanel.authentication.browser");
  const os = value.match(/Windows NT [^) ;]+|Mac OS X [^) ;]+|Linux|Android [^) ;]+|iPhone OS [^) ;]+/)?.[0];
  return os ? `${browser} / ${os}` : browser;
}

export function upsertIdentitySource(
  sources: PlatformAuthIdentitySource[],
  source: PlatformAuthIdentitySource
): PlatformAuthIdentitySource[] {
  const existing = sources.some((item) => item.sourceId === source.sourceId);
  if (!existing) return [source, ...sources];
  return sources.map((item) => (item.sourceId === source.sourceId ? source : item));
}

export function upsertPlatformUser(users: PlatformAuthUser[], user: PlatformAuthUser): PlatformAuthUser[] {
  const existing = users.some((item) => item.userId === user.userId);
  if (!existing) return [user, ...users];
  return users.map((item) => (item.userId === user.userId ? user : item));
}

export function upsertPlatformGroup(groups: PlatformAuthGroup[], group: PlatformAuthGroup): PlatformAuthGroup[] {
  const existing = groups.some((item) => item.groupId === group.groupId);
  if (!existing) return [group, ...groups];
  return groups.map((item) => (item.groupId === group.groupId ? group : item));
}

export function upsertServiceAccount(
  accounts: PlatformAuthServiceAccount[],
  account: PlatformAuthServiceAccount
): PlatformAuthServiceAccount[] {
  const existing = accounts.some((item) => item.serviceAccountId === account.serviceAccountId);
  if (!existing) return [account, ...accounts];
  return accounts.map((item) => (item.serviceAccountId === account.serviceAccountId ? account : item));
}

export function upsertApproval(
  approvals: ControlPanelApprovalRecord[],
  approval: ControlPanelApprovalRecord
): ControlPanelApprovalRecord[] {
  const existing = approvals.some((item) => item.approvalId === approval.approvalId);
  if (!existing) return [approval, ...approvals];
  return approvals.map((item) => (item.approvalId === approval.approvalId ? approval : item));
}

export function credentialOwnerLabel(credential: PlatformSecretMetadata, platformLabel: string): string {
  if (credential.scope === "platform") return platformLabel;
  return credential.ownerUsername ?? credential.ownerUserId ?? "-";
}

export function dateTimeLabel(value: string | undefined, locale: string): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(locale);
}
