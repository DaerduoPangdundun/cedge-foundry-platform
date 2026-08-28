import type { PlatformAuthServiceAccount } from "../../../../shared/types";

export function serviceAccountRegistryDateSlug(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function buildServiceAccountRegistryCsv(serviceAccounts: PlatformAuthServiceAccount[]): string {
  const rows = [
    ["section", "service_account_id", "name", "display_name", "user_id", "status", "roles", "groups", "permissions", "api_key_id", "api_key_name", "token_prefix", "api_key_status", "created_at", "updated_at", "expires_at", "last_used_at"],
    ...serviceAccounts.flatMap((account) => {
      const base = [
        account.serviceAccountId,
        account.name,
        account.displayName,
        account.userId,
        account.status,
        account.roles.join("; "),
        account.groups.join("; "),
        account.permissions.join("; ")
      ];
      if (!account.apiKeys.length) {
        return [["service_account", ...base, "", "", "", "", account.createdAt ?? "", account.updatedAt ?? "", "", ""]];
      }
      return account.apiKeys.map((apiKey) => [
        "api_key",
        ...base,
        apiKey.apiKeyId,
        apiKey.name,
        apiKey.tokenPrefix,
        apiKey.status,
        apiKey.createdAt ?? "",
        account.updatedAt ?? "",
        apiKey.expiresAt ?? "",
        apiKey.lastUsedAt ?? ""
      ]);
    })
  ];
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}
