import type { PlatformAccountUsageHeartbeatRequest, PlatformAccountUsageMonthReport, PlatformAccountUsageSummary } from "#shared/identity";
import type { ResolvedPlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export const PLATFORM_ACCOUNT_USAGE_MIN_OBSERVATION_INTERVAL_MS = 15_000;
export const PLATFORM_ACCOUNT_USAGE_MAX_OBSERVATION_GAP_MS = 45_000;
export const PLATFORM_ACCOUNT_USAGE_REPORT_DEFAULT_LIMIT = 25;
export const PLATFORM_ACCOUNT_USAGE_REPORT_MAX_LIMIT = 100;

export interface PlatformAccountUsageAccount {
  tenant: ResolvedPlatformTenantScope;
  userId: string;
}

export interface PlatformAccountUsageObservation extends PlatformAccountUsageAccount, PlatformAccountUsageHeartbeatRequest {
  sessionId: string;
  tokenHash: string;
  source: "web" | "desktop";
}

export interface PlatformAccountUsageMonth {
  month: string;
  start: Date;
  end: Date;
}

export type PlatformAccountUsageObservationResult =
  | "accepted"
  | "inactive_session"
  | "missing_anchor"
  | "stale_sequence"
  | "interval_too_short"
  | "ignored";

export interface PlatformAccountUsageReportPage {
  readonly limit: number;
  readonly afterUserId?: string;
}

export interface PlatformAccountUsageCsv {
  readonly body: Buffer;
  readonly generatedAt: string;
  readonly accountCount: number;
}

export interface PlatformAccountUsagePersistence {
  observeActivity(observation: PlatformAccountUsageObservation): Promise<PlatformAccountUsageObservationResult>;
  readActivityMonth(account: PlatformAccountUsageAccount, month: PlatformAccountUsageMonth): Promise<PlatformAccountUsageSummary>;
  readWorkspaceActivityMonth(
    tenant: ResolvedPlatformTenantScope,
    month: PlatformAccountUsageMonth,
    page: PlatformAccountUsageReportPage
  ): Promise<PlatformAccountUsageMonthReport>;
  exportWorkspaceActivityMonth(
    tenant: ResolvedPlatformTenantScope,
    month: PlatformAccountUsageMonth,
    signal: AbortSignal
  ): Promise<PlatformAccountUsageCsv>;
}

export function platformAccountUsageMonth(value: string | null, now = new Date()): PlatformAccountUsageMonth | null {
  const month = value ?? now.toISOString().slice(0, 7);
  if (!/^[1-9]\d{3}-(?:0[1-9]|1[0-2])$/u.test(month) || month > "9998-12") return null;
  const start = new Date(`${month}-01T00:00:00.000Z`);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  return { month, start, end };
}
