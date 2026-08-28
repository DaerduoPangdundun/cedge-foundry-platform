import { Icon } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import { MACHINERY_ELEMENT_ICONS } from "./machineryIconography";

export function MachineryMiningSummary({
  stateCount,
  transitionCount,
}: {
  stateCount: number;
  transitionCount: number;
}) {
  const i18n = useI18n();
  return (
    <div className="machinery-mining-summary">
      <div
        className="machinery-mining-summary-item"
        data-empty={stateCount === 0}
        data-machinery-mining-kind="state"
      >
        <span aria-hidden="true" className="machinery-mining-summary-icon">
          <Icon icon={MACHINERY_ELEMENT_ICONS.state} size={14} />
        </span>
        <span className="machinery-mining-summary-copy">
          <strong>{i18n.number(stateCount)}</strong>
          <span>{i18n.t("machinery.discoveredStates")}</span>
        </span>
      </div>
      <div
        className="machinery-mining-summary-item"
        data-empty={transitionCount === 0}
        data-machinery-mining-kind="transition"
      >
        <span aria-hidden="true" className="machinery-mining-summary-icon">
          <Icon icon={MACHINERY_ELEMENT_ICONS.action} size={14} />
        </span>
        <span className="machinery-mining-summary-copy">
          <strong>{i18n.number(transitionCount)}</strong>
          <span>{i18n.t("machinery.discoveredTransitions")}</span>
        </span>
      </div>
    </div>
  );
}
