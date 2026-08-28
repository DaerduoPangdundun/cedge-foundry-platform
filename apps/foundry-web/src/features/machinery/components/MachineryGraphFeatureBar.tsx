import { Button, ButtonGroup } from "@blueprintjs/core";
import type { MachineryAnalysisSettings } from "#shared/machinery";
import { useI18n } from "../../../i18n/context";
import { MACHINERY_ELEMENT_ICONS } from "./machineryIconography";

/**
 * Runtime graph features exposed in the Machinery widget header.
 *
 * These are intentionally kept separate from the authoring inspector: the
 * official widget treats them as view controls, so changing them must not
 * dirty the process definition or force a new resource revision.
 */
export type MachineryGraphFeatureState = Pick<
  MachineryAnalysisSettings,
  "conformanceFiltering" | "showTransitionNodes" | "showSubprocesses" | "showDeviations"
>;

export function machineryGraphFeatureStateFromAnalysis(
  analysis: MachineryAnalysisSettings,
): MachineryGraphFeatureState {
  return {
    conformanceFiltering: analysis.conformanceFiltering,
    showTransitionNodes: analysis.showTransitionNodes,
    showSubprocesses: analysis.showSubprocesses,
    showDeviations: analysis.showDeviations,
  };
}

export function MachineryGraphFeatureBar({
  conformanceAvailable = true,
  conformanceLimit,
  onChange,
  value,
}: {
  conformanceAvailable?: boolean;
  conformanceLimit?: number;
  onChange: (patch: Partial<MachineryGraphFeatureState>) => void;
  value: MachineryGraphFeatureState;
}) {
  const i18n = useI18n();
  const conformanceTitle = conformanceAvailable
    ? i18n.t("machinery.graphFeatures.conformanceTitle")
    : i18n.t("machinery.widget.conformanceUnavailable", {
        count: i18n.number(conformanceLimit ?? 1_000_000),
      });

  return (
    <div
      aria-label={i18n.t("machinery.graphFeatures.title")}
      className="machinery-graph-feature-bar"
      role="toolbar"
    >
      <span className="machinery-graph-feature-bar-label">
        {i18n.t("machinery.graphFeatures.title")}
      </span>
      <ButtonGroup className="machinery-graph-feature-actions" minimal>
        <Button
          active={value.conformanceFiltering}
          aria-label={i18n.t("machinery.inspector.conformanceFiltering")}
          aria-pressed={value.conformanceFiltering}
          data-machinery-feature="conformance"
          disabled={!conformanceAvailable}
          icon="filter-list"
          onClick={() => onChange({ conformanceFiltering: !value.conformanceFiltering })}
          small
          title={conformanceTitle}
        >
          {i18n.t("machinery.inspector.conformanceFiltering")}
        </Button>
        <Button
          active={value.showTransitionNodes}
          aria-label={i18n.t("machinery.inspector.showTransitionNodes")}
          aria-pressed={value.showTransitionNodes}
          data-machinery-feature="transitions"
          icon={MACHINERY_ELEMENT_ICONS.action}
          onClick={() => onChange({ showTransitionNodes: !value.showTransitionNodes })}
          small
          title={i18n.t("machinery.graphFeatures.transitionNodesTitle")}
        >
          {i18n.t("machinery.inspector.showTransitionNodes")}
        </Button>
        <Button
          active={value.showSubprocesses}
          aria-label={i18n.t("machinery.inspector.showSubprocesses")}
          aria-pressed={value.showSubprocesses}
          data-machinery-feature="subprocesses"
          icon={MACHINERY_ELEMENT_ICONS.subprocess}
          onClick={() => onChange({ showSubprocesses: !value.showSubprocesses })}
          small
          title={i18n.t("machinery.graphFeatures.subprocessesTitle")}
        >
          {i18n.t("machinery.inspector.showSubprocesses")}
        </Button>
        <Button
          active={value.showDeviations}
          aria-label={i18n.t("machinery.inspector.showDeviations")}
          aria-pressed={value.showDeviations}
          data-machinery-feature="deviations"
          icon="warning-sign"
          onClick={() => onChange({ showDeviations: !value.showDeviations })}
          small
          title={i18n.t("machinery.graphFeatures.deviationsTitle")}
        >
          {i18n.t("machinery.inspector.showDeviations")}
        </Button>
      </ButtonGroup>
    </div>
  );
}
