import type { I18nApi, MessageKey } from "../../../i18n";
import { localizedText } from "../../../shared/localized-text";
import type { LocalizedText, LogicRunProblem } from "../../../shared/types";

export function logicDisplayText(value: LocalizedText | null | undefined, i18n: I18nApi, fallback = ""): string {
  const text = localizedText(value, i18n.locale);
  if (!text) return fallback;
  if (text.includes(".") && !text.includes(" ")) {
    const translated = i18n.t(text as MessageKey);
    if (translated !== text) return translated;
  }
  return text;
}

export function logicMetricLabel(metric: string, i18n: I18nApi): string {
  const metricKeys: Record<string, MessageKey> = {
    completes_read_only: "logic.metric.completesReadOnly",
    does_not_require_source_connector: "logic.metric.doesNotRequireSourceConnector",
    proposes_not_executes: "logic.metric.proposesNotExecutes"
  };
  const key = metricKeys[metric];
  return key ? i18n.t(key) : metric.replaceAll("_", " ");
}

export function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

export function formatDurationMs(durationMs: number): string {
  if (durationMs < 1000) {
    return `${Math.max(0, Math.round(durationMs))}ms`;
  }
  return `${(durationMs / 1000).toFixed(2)}s`;
}

export function logicProblemIcon(severity: LogicRunProblem["severity"]): string {
  if (severity === "error") return "error";
  if (severity === "warning") return "warning-sign";
  return "info-sign";
}

export function logicProblemDetail(problem: LogicRunProblem): string {
  return `${problem.code}${problem.blockId ? ` | ${problem.blockId}` : ""}`;
}
