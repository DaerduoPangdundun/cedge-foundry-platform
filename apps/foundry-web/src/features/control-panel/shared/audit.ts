import type { PlatformAuthAuditEventsResponse } from "../../../shared/types";

export type AuditEventFilter = "all" | "auth" | "serviceAccount" | "session" | "user";

export function auditEventTypeMatchesFilter(eventType: string, filter: AuditEventFilter): boolean {
  if (filter === "all") return true;
  if (filter === "serviceAccount") return eventType.startsWith("auth.service_account_");
  if (filter === "session") return eventType.startsWith("auth.session_") || eventType === "auth.login" || eventType === "auth.logout";
  if (filter === "user") {
    return /^auth\.(?:user_|group_|identity_source_|external_|platform_admin_|legacy_admin_)/u.test(eventType);
  }
  return /^auth\.(?:bootstrap|login|logout|password_|mfa_|totp_|webauthn_|passkey_|dev_admin_)/u.test(eventType);
}

export function auditSummaryCount(
  summary: PlatformAuthAuditEventsResponse["summary"],
  filter: AuditEventFilter
): number {
  if (filter === "all") return summary.total;
  return auditSummaryMatchingCount(summary, (eventType) => auditEventTypeMatchesFilter(eventType, filter));
}

export function auditSummaryMatchingCount(
  summary: PlatformAuthAuditEventsResponse["summary"],
  matches: (eventType: string) => boolean
): number {
  return Object.entries(summary.byEventType).reduce(
    (total, [eventType, count]) => total + (matches(eventType) ? count : 0),
    0
  );
}
