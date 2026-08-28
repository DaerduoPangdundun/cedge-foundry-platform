import type { PlatformAuthSessionRecord } from "../../../shared/types";
import { mergeKeyedItems } from "../../../shared/mergeKeyedItems";

export type SessionManagementView = "active" | "all";

export const SESSION_MANAGEMENT_PAGE_SIZE = 10;

export function mergeSessionPages(
  current: PlatformAuthSessionRecord[],
  next: PlatformAuthSessionRecord[]
): PlatformAuthSessionRecord[] {
  return mergeKeyedItems(current, next, (session) => session.sessionId);
}

export function orderedSessionRecords(
  sessions: PlatformAuthSessionRecord[],
  view: SessionManagementView
): PlatformAuthSessionRecord[] {
  return (view === "active" ? sessions.filter((session) => session.active) : sessions)
    .slice()
    .sort((left, right) => Number(right.current) - Number(left.current)
      || Number(right.active) - Number(left.active)
      || Date.parse(right.lastSeenAt) - Date.parse(left.lastSeenAt));
}

export function sessionManagementSummary(sessions: PlatformAuthSessionRecord[]) {
  const active = sessions.filter((session) => session.active).length;
  return {
    active,
    inactive: sessions.length - active,
    total: sessions.length
  };
}

export function buildSessionRegistryCsv(sessions: PlatformAuthSessionRecord[]): string {
  const rows = [
    ["session_id", "user_id", "username", "display_name", "credential_source", "ip_address", "active", "current", "last_seen_at", "expires_at", "revoked_at"],
    ...sessions.map((session) => [
      session.sessionId,
      session.userId,
      session.user?.username ?? "",
      session.user?.displayName ?? "",
      session.credentialSource,
      session.ipAddress ?? "",
      session.active ? "true" : "false",
      session.current ? "true" : "false",
      session.lastSeenAt ?? "",
      session.expiresAt ?? "",
      session.revokedAt ?? ""
    ])
  ];
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}
