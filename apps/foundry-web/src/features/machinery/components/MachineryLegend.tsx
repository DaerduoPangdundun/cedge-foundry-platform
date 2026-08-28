import { Icon } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";

const MACHINERY_LEGEND_ROWS = [
  { key: "defined", label: "machinery.legend.observedDefined" },
  { key: "discovered", label: "machinery.legend.mined" },
  { key: "unobserved", label: "machinery.legend.unobserved" },
] as const;

export function MachineryLegend() {
  const i18n = useI18n();

  return (
    <section aria-labelledby="machinery-legend-title" className="machinery-legend">
      <div className="machinery-legend-heading">
        <Icon aria-hidden="true" icon="key" size={14} />
        <strong id="machinery-legend-title">{i18n.t("machinery.legend.title")}</strong>
      </div>
      <div className="machinery-legend-rows">
        {MACHINERY_LEGEND_ROWS.map((row) => (
          <div className="machinery-legend-row" key={row.key}>
            <span aria-hidden="true" className={`machinery-legend-mark is-${row.key}`}>
              <i />
            </span>
            <span>{i18n.t(row.label)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
