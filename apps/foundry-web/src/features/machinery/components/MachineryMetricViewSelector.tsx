import { HTMLSelect, Icon } from "@blueprintjs/core";
import type { MachineryProcessDefinition } from "#shared/machinery";
import { useI18n } from "../../../i18n/context";
import { machineryMetricViewLabel } from "./machineryMetricViewLabel";

type MachineryMetricView = MachineryProcessDefinition["analysis"]["metricViews"][number];

export function MachineryMetricViewSelector({
  activeViewId,
  onSelect,
  views,
}: {
  activeViewId: string;
  onSelect: (viewId: string) => void;
  views: readonly MachineryMetricView[];
}) {
  const i18n = useI18n();
  if (!views.length) return null;

  return (
    <label className="machinery-metric-view-bar">
      <span className="machinery-metric-view-bar-label">
        <Icon aria-hidden="true" icon="chart" size={14} />
        <span>{i18n.t("machinery.metricViews")}</span>
      </span>
      <HTMLSelect
        aria-label={i18n.t("machinery.metricViews")}
        fill
        minimal
        onChange={(event) => onSelect(event.currentTarget.value)}
        value={activeViewId}
      >
        {views.map((view) => (
          <option key={view.id} value={view.id}>{machineryMetricViewLabel(view, i18n)}</option>
        ))}
      </HTMLSelect>
    </label>
  );
}
