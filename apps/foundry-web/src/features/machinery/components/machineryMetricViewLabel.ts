import type { MachineryMetricView } from "#shared/machinery";
import type { I18nApi, MessageKey } from "../../../i18n";

const BUILT_IN_METRIC_VIEW_LABELS: Readonly<Record<string, readonly [string, MessageKey]>> = {
  "current-count": ["Current count", "machinery.inspector.currentCount"],
  "current-duration": ["Current duration", "machinery.inspector.currentDuration"],
  "historical-count": ["Historical count", "machinery.inspector.historicalCount"],
  "historical-duration": ["Historical duration", "machinery.inspector.historicalDuration"],
};

export function machineryMetricViewLabel(view: Pick<MachineryMetricView, "id" | "label">, i18n: I18nApi): string {
  const builtIn = BUILT_IN_METRIC_VIEW_LABELS[view.id];
  return builtIn && view.label === builtIn[0] ? i18n.t(builtIn[1]) : view.label;
}
