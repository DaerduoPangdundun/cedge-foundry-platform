import type {
  WorkshopMapGeometryDisplay,
  WorkshopMapTrackInterpolationMode
} from "#shared/workshop";
import { FormGroup, HTMLSelect, NumericInput } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";

export function WorkshopMapTrackConfiguration({
  display,
  onChange
}: {
  display: WorkshopMapGeometryDisplay;
  onChange: (updates: Partial<WorkshopMapGeometryDisplay>) => void;
}) {
  const i18n = useI18n();
  return <>
    <FormGroup label={i18n.t("map.trackInterpolation")}>
      <HTMLSelect
        fill
        value={display.interpolationMode ?? "linear"}
        onChange={(event) => onChange({
          interpolationMode: event.currentTarget.value as WorkshopMapTrackInterpolationMode
        })}
      >
        <option value="linear">{i18n.t("map.trackInterpolation.linear")}</option>
        <option value="last-known">{i18n.t("map.trackInterpolation.lastKnown")}</option>
      </HTMLSelect>
    </FormGroup>
    <FormGroup label={i18n.t("map.trackMaxTimeGap")}>
      <NumericInput
        fill
        max={31_536_000}
        min={1}
        value={display.maxTimeGapSeconds ?? 3_600}
        onValueChange={(value) => Number.isFinite(value) && onChange({
          maxTimeGapSeconds: Math.min(31_536_000, Math.max(1, Math.round(value)))
        })}
      />
    </FormGroup>
  </>;
}
