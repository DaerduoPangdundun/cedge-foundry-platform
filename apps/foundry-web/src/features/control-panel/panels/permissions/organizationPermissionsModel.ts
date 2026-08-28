import type { PlatformAuthAuthorizationModelResponse, PlatformAuthGroup, PlatformAuthGroupsResponse, PlatformAuthUser, PlatformAuthUsersResponse } from "../../../../shared/types";

export type UserDirectoryCursor = NonNullable<PlatformAuthUsersResponse["page"]["nextCursor"]>;
export type GroupDirectoryCursor = NonNullable<PlatformAuthGroupsResponse["page"]["nextCursor"]>;

export function permissionRegistryDateSlug(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function buildPermissionRegistryCsv(users: PlatformAuthUser[], groups: PlatformAuthGroup[], authorizationModel: PlatformAuthAuthorizationModelResponse | null): string {
  const rows = [
    ["section", "id", "name", "display_name", "email", "status", "realm", "roles", "groups", "permissions", "security_organizations", "security_markings", "security_classifications", "security_attributes", "description", "updated_at", "last_login_at"],
    ...users.map((user) => ["user", user.userId, user.username, user.displayName, user.email ?? "", user.status, user.realmId ?? "internal", user.roles.join("; "), user.groups.join("; "), user.permissions.join("; "), (user.organizationIds ?? []).join("; "), (user.markingIds ?? []).join("; "), (user.classificationIds ?? []).join("; "), user.attributes ?? {}, "", user.updatedAt ?? "", user.lastLoginAt ?? ""]),
    ...groups.map((group) => ["group", group.groupId, group.name, group.displayName, "", group.status, group.realmId ?? "internal", group.roles.join("; "), "", group.permissions.join("; "), (group.organizationIds ?? []).join("; "), (group.markingIds ?? []).join("; "), (group.classificationIds ?? []).join("; "), group.attributes ?? {}, group.description ?? "", group.updatedAt ?? "", ""]),
    ...(authorizationModel?.roles ?? []).map((role) => ["role", role.id, role.id, role.label, "", "", "", "", "", role.permissions.join("; "), "", "", "", "", role.description, "", ""])
  ];
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

export function userDirectoryPath(cursor?: UserDirectoryCursor): string {
  const params = new URLSearchParams({ limit: "100" });
  if (cursor) {
    params.set("cursorUsername", cursor.username);
    params.set("cursorUserId", cursor.userId);
  }
  return `/api/auth/users?${params.toString()}`;
}

export function groupDirectoryPath(cursor?: GroupDirectoryCursor): string {
  const params = new URLSearchParams({ limit: "100" });
  if (cursor) {
    params.set("cursorName", cursor.name);
    params.set("cursorGroupId", cursor.groupId);
  }
  return `/api/auth/groups?${params.toString()}`;
}

export function mergeDirectoryRecords<T>(current: T[], next: T[], id: (value: T) => string): T[] {
  const records = new Map(current.map((value) => [id(value), value]));
  for (const value of next) records.set(id(value), value);
  return [...records.values()];
}

export function adjustDirectorySummary<T extends { active: number; disabled: number; total: number }>(current: T, previous: "active" | "disabled" | undefined, next: "active" | "disabled" | undefined): T {
  if (previous === next) return current;
  return {
    ...current,
    active: Math.max(0, current.active - Number(previous === "active") + Number(next === "active")),
    disabled: Math.max(0, current.disabled - Number(previous === "disabled") + Number(next === "disabled")),
    total: Math.max(0, current.total - Number(Boolean(previous)) + Number(Boolean(next)))
  };
}

export function adjustUserDirectorySummary(current: PlatformAuthUsersResponse["summary"], previous: PlatformAuthUser | undefined, next: PlatformAuthUser | undefined): PlatformAuthUsersResponse["summary"] {
  return {
    ...adjustDirectorySummary(current, previous?.status, next?.status),
    withEmail: Math.max(0, current.withEmail - Number(Boolean(previous?.email)) + Number(Boolean(next?.email))),
    withExternalIdentity: Math.max(0, current.withExternalIdentity - Number(Boolean(previous?.externalIdentities?.length)) + Number(Boolean(next?.externalIdentities?.length)))
  };
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}
