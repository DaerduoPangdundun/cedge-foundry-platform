import { Button, ButtonGroup } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import { MACHINERY_PANEL_ICONS } from "./machineryIconography";

export type MachineryMode = "design" | "mine" | "analyze" | "monitor";

const MACHINERY_MODES: readonly MachineryMode[] = [
  "design",
  "mine",
  "analyze",
  "monitor",
];

export const MACHINERY_MODE_ICONS = {
  analyze: MACHINERY_PANEL_ICONS.analysis,
  design: "edit",
  mine: "heat-grid",
  monitor: MACHINERY_PANEL_ICONS.monitor,
} as const;

export function MachineryModeTabs({
  activeMode,
  dataConfigured,
  onSelect,
}: {
  activeMode: MachineryMode;
  dataConfigured: boolean;
  onSelect: (mode: MachineryMode) => void;
}) {
  const i18n = useI18n();

  return (
    <ButtonGroup
      aria-label={i18n.t("machinery.mode.controls")}
      className="machinery-context-mode-tabs"
      minimal
      role="tablist"
    >
      {MACHINERY_MODES.map((mode) => {
        const disabled = mode !== "design" && !dataConfigured;
        const label = i18n.t(`machinery.mode.${mode}` as
          | "machinery.mode.design"
          | "machinery.mode.mine"
          | "machinery.mode.analyze"
          | "machinery.mode.monitor");
        return (
          <Button
            active={activeMode === mode}
            aria-label={label}
            aria-selected={activeMode === mode}
            disabled={disabled}
            icon={MACHINERY_MODE_ICONS[mode]}
            key={mode}
            onClick={() => onSelect(mode)}
            role="tab"
            small
            title={disabled ? i18n.t("machinery.mode.requiresData") : label}
          >
            {label}
          </Button>
        );
      })}
    </ButtonGroup>
  );
}
