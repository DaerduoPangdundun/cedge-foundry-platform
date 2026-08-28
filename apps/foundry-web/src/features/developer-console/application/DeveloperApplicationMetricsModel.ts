import type { DeveloperApplicationUsageRecord } from "#shared/developer-applications";

export const developerConsoleMetricRanges = ["day", "twoDays", "week", "twoWeeks", "month", "custom"] as const;
export type DeveloperConsoleMetricRange = (typeof developerConsoleMetricRanges)[number];

const rangeDays: Record<Exclude<DeveloperConsoleMetricRange, "custom">, number> = {
  day: 1,
  twoDays: 2,
  week: 7,
  twoWeeks: 14,
  month: 30
};

export type DeveloperConsoleMetricBucket = {
  authorized: number;
  denied: number;
  end: string;
  label: string;
  start: string;
  total: number;
};

export function developerConsoleMetricWindow(
  range: DeveloperConsoleMetricRange,
  now = new Date(),
  custom?: { from: string; to: string }
): { from: Date; to: Date } {
  if (range === "custom" && custom?.from && custom.to) {
    const from = new Date(`${custom.from}T00:00:00`);
    const to = new Date(`${custom.to}T23:59:59.999`);
    const earliest = new Date(now.getTime() - 30 * 86_400_000);
    return { from: from < earliest ? earliest : from, to: to > now ? now : to };
  }
  const days = range === "custom" ? 30 : rangeDays[range];
  return { from: new Date(now.getTime() - days * 86_400_000), to: now };
}

export function developerConsoleMetricBuckets(
  records: DeveloperApplicationUsageRecord[],
  range: DeveloperConsoleMetricRange,
  locale: string,
  now = new Date(),
  custom?: { from: string; to: string }
): DeveloperConsoleMetricBucket[] {
  const window = developerConsoleMetricWindow(range, now, custom);
  const durationDays = Math.max(1, (window.to.getTime() - window.from.getTime()) / 86_400_000);
  const bucketMs = durationDays <= 5 ? 3_600_000 : 86_400_000;
  const startMs = Math.floor(window.from.getTime() / bucketMs) * bucketMs;
  const bucketCount = Math.max(1, Math.ceil((window.to.getTime() - startMs) / bucketMs));
  const buckets = Array.from({ length: bucketCount }, (_, index): DeveloperConsoleMetricBucket => {
    const start = new Date(startMs + index * bucketMs);
    const end = new Date(start.getTime() + bucketMs);
    return {
      authorized: 0,
      denied: 0,
      start: start.toISOString(),
      end: end.toISOString(),
      label: new Intl.DateTimeFormat(locale, bucketMs === 3_600_000 ? { hour: "2-digit", day: "2-digit" } : { month: "short", day: "numeric" }).format(start),
      total: 0
    };
  });
  for (const record of records) {
    const timestamp = new Date(record.recordedAt).getTime();
    if (!Number.isFinite(timestamp) || timestamp < window.from.getTime() || timestamp > window.to.getTime()) continue;
    const index = Math.floor((timestamp - startMs) / bucketMs);
    const bucket = buckets[index];
    if (!bucket) continue;
    bucket.total += 1;
    bucket[record.decision] += 1;
  }
  return buckets;
}

export function developerConsoleMetricSuccessRate(records: DeveloperApplicationUsageRecord[]): number {
  if (!records.length) return 0;
  return records.filter((record) => record.decision === "authorized").length / records.length;
}

export type DeveloperConsoleLatencyPercentiles = {
  p50: number | null;
  p75: number | null;
  p95: number | null;
  p99: number | null;
};

export function developerConsoleLatencyPercentiles(
  records: DeveloperApplicationUsageRecord[]
): DeveloperConsoleLatencyPercentiles {
  const values = records
    .map((record) => record.latencyMs)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0)
    .sort((left, right) => left - right);
  return {
    p50: percentile(values, 0.5),
    p75: percentile(values, 0.75),
    p95: percentile(values, 0.95),
    p99: percentile(values, 0.99)
  };
}

function percentile(values: number[], quantile: number): number | null {
  if (!values.length) return null;
  const rank = (values.length - 1) * quantile;
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  const lowerValue = values[lower]!;
  const upperValue = values[upper]!;
  return Math.round((lowerValue + (upperValue - lowerValue) * (rank - lower)) * 100) / 100;
}
