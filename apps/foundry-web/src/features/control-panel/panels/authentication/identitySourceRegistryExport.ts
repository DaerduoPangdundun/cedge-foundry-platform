import type { PlatformAuthIdentitySource } from "../../../../shared/types";

export function identitySourceRegistryDateSlug(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function buildIdentitySourceRegistryCsv(identitySources: PlatformAuthIdentitySource[]): string {
  const rows = [
    ["id", "name", "display_name", "status", "type", "realm", "authentication_mode", "user_provisioning", "group_provisioning", "login_enabled", "email_domains"],
    ...identitySources.map((source) => [
      source.sourceId,
      source.name,
      source.displayName,
      source.status,
      source.type,
      source.realmId,
      source.authenticationMode,
      source.userProvisioning,
      source.groupProvisioning,
      source.loginEnabled ? "true" : "false",
      (source.emailDomains ?? []).join("; ")
    ])
  ];
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}
