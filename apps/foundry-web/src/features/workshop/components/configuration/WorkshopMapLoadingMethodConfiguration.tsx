import {
  workshopMapDisplayObjectLoadingReasons,
  type WorkshopMapGeometryDisplay
} from "#shared/workshop";
import { Callout, FormGroup, HTMLSelect } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";

export function WorkshopMapLoadingMethodConfiguration({
  customTooltipEnabled,
  display,
  timeOpacityEnabled,
  onChange
}: {
  customTooltipEnabled: boolean;
  display: WorkshopMapGeometryDisplay;
  timeOpacityEnabled: boolean;
  onChange: (updates: Partial<WorkshopMapGeometryDisplay>) => void;
}) {
  const i18n = useI18n();
  if (display.kind !== "point" && display.kind !== "geoshape") return null;
  const reasons = workshopMapDisplayObjectLoadingReasons(
    display,
    customTooltipEnabled,
    timeOpacityEnabled
  );
  return <>
    <FormGroup label={i18n.t("map.loadingMethod")}>
      <HTMLSelect fill value={display.loadingMethod ?? "auto"} onChange={(event) => onChange({ loadingMethod: event.currentTarget.value as "auto" | "tile" | "object" })}>
        <option value="auto">{i18n.t("map.loadingMethod.auto")}</option>
        <option disabled={reasons.length > 0} value="tile">{i18n.t("map.loadingMethod.tile")}</option>
        <option value="object">{i18n.t("map.loadingMethod.object")}</option>
      </HTMLSelect>
    </FormGroup>
    {reasons.length ? <Callout intent="primary">{objectLoadingMessage(reasons)}</Callout> : null}
  </>;
}

function objectLoadingMessage(reasons: ReturnType<typeof workshopMapDisplayObjectLoadingReasons>) {
  if (reasons.includes("time_opacity")) return "Opacity by time requires Object loading. Auto will use Object loading.";
  if (reasons.includes("custom_tooltip") && reasons.includes("label")) return "Labels and custom tooltips require Object loading. Auto will use Object loading.";
  if (reasons.includes("custom_tooltip")) return "Custom tooltips require Object loading. Auto will use Object loading.";
  if (reasons.includes("label")) return "Labels require Object loading. Auto will use Object loading.";
  return "This geometry requires Object loading. Auto will use Object loading.";
}
