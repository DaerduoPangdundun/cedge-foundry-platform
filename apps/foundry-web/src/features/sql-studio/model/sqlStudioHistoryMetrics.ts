import type { I18nApi } from "../../../i18n/core";

export type SqlStudioHistoryMetric = "duration" | "totalJobs" | "succeeded" | "failed";
export type SqlStudioHistoryRange = "last24h" | "last7d" | "last30d";

export function historyMetricOptions(
  i18n: I18nApi
): Array<{
  id: SqlStudioHistoryMetric;
  label: string;
  icon: "time" | "build" | "tick-circle" | "cross";
}> {
  return [
    { id: "duration", label: i18n.t("sqlStudio.history.jobDuration"), icon: "time" },
    { id: "totalJobs", label: i18n.t("sqlStudio.history.totalJobs"), icon: "build" },
    { id: "succeeded", label: i18n.t("sqlStudio.history.succeeded"), icon: "tick-circle" },
    { id: "failed", label: i18n.t("sqlStudio.history.failed"), icon: "cross" }
  ];
}

export function historyMetricLabel(i18n: I18nApi, metric: SqlStudioHistoryMetric): string {
  return historyMetricOptions(i18n).find((item) => item.id === metric)?.label
    ?? i18n.t("sqlStudio.history.jobMetrics");
}

export function historyRangeOptions(
  i18n: I18nApi,
  referenceDate = new Date()
): Array<{
  id: SqlStudioHistoryRange;
  label: string;
  start: string;
  end: string;
  ticks: string[];
}> {
  const end = Number.isNaN(referenceDate.getTime()) ? new Date() : referenceDate;
  const dateFormatter = new Intl.DateTimeFormat(i18n.locale, {
    year: "numeric",
    month: "short",
    day: "numeric"
  });
  const timeFormatter = new Intl.DateTimeFormat(i18n.locale, {
    hour: "2-digit",
    minute: "2-digit"
  });
  const shiftDays = (days: number) => new Date(end.getTime() + days * 86_400_000);
  const last7Start = shiftDays(-7);
  const last24Start = new Date(end.getTime() - 86_400_000);
  const last30Start = shiftDays(-30);
  return [
    {
      id: "last7d",
      label: i18n.t("sqlStudio.history.range.last7d"),
      start: dateFormatter.format(last7Start),
      end: dateFormatter.format(end),
      ticks: Array.from(
        { length: 8 },
        (_, index) => dateFormatter.format(new Date(last7Start.getTime() + index * 86_400_000))
      )
    },
    {
      id: "last24h",
      label: i18n.t("sqlStudio.history.range.last24h"),
      start: dateFormatter.format(last24Start),
      end: dateFormatter.format(end),
      ticks: Array.from(
        { length: 8 },
        (_, index) => timeFormatter.format(new Date(last24Start.getTime() + (index * 86_400_000) / 7))
      )
    },
    {
      id: "last30d",
      label: i18n.t("sqlStudio.history.range.last30d"),
      start: dateFormatter.format(last30Start),
      end: dateFormatter.format(end),
      ticks: [last30Start, shiftDays(-21), shiftDays(-14), shiftDays(-7), end]
        .map((date) => dateFormatter.format(date))
    }
  ];
}

export function historyRangeSelection(
  i18n: I18nApi,
  range: SqlStudioHistoryRange,
  referenceDate = new Date()
) {
  const options = historyRangeOptions(i18n, referenceDate);
  return options.find((item) => item.id === range) ?? options[0];
}
