import type {
  WorkshopMapLayerOpacityStyle,
  WorkshopMapObjectLayer
} from "#shared/workshop";
import { Callout, FormGroup, HTMLSelect, NumericInput, Switch } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { ObjectType } from "../../../../shared/types";

const DEFAULT_TIME_OPACITY: Extract<WorkshopMapLayerOpacityStyle, { mode: "time" }> = {
  mode: "time",
  activeOpacity: 1,
  inactiveOpacity: 0.15,
  activeBufferSeconds: 0,
  fadeDurationSeconds: 300,
  hideUntilOccurred: false
};

export function WorkshopMapOpacityConfiguration({
  layer,
  objectType,
  onChange
}: {
  layer: WorkshopMapObjectLayer;
  objectType?: ObjectType;
  onChange: (updates: Partial<WorkshopMapObjectLayer>) => void;
}) {
  const i18n = useI18n();
  const style = layer.opacityStyle ?? { mode: "fixed" as const };
  const timeSupported = Boolean(objectType?.event) || (layer.displays ?? []).some((display) => (
    display.kind === "track-line"
    || display.kind === "track-breadcrumb"
    || display.geometrySource?.type === "track"
  ));
  return <>
    <FormGroup label={i18n.t("map.opacityValueFrom")}>
      <HTMLSelect
        fill
        value={style.mode}
        onChange={(event) => onChange({
          opacityStyle: event.currentTarget.value === "time"
            ? { ...DEFAULT_TIME_OPACITY, activeOpacity: layer.opacity ?? 1 }
            : { mode: "fixed" }
        })}
      >
        <option value="fixed">{i18n.t("map.fixedValue")}</option>
        <option disabled={!timeSupported} value="time">{i18n.t("map.opacityByTime")}</option>
      </HTMLSelect>
    </FormGroup>
    {style.mode === "fixed" ? <OpacityInput
      label={i18n.t("map.pointOpacity")}
      value={layer.opacity ?? 1}
      onChange={(opacity) => onChange({ opacity })}
    /> : <>
      <OpacityInput label={i18n.t("map.activeOpacity")} value={style.activeOpacity} onChange={(activeOpacity) => onChange({ opacityStyle: { ...style, activeOpacity } })} />
      <OpacityInput label={i18n.t("map.inactiveOpacity")} value={style.inactiveOpacity} onChange={(inactiveOpacity) => onChange({ opacityStyle: { ...style, inactiveOpacity } })} />
      <DurationInput label={i18n.t("map.activeTimeBuffer")} value={style.activeBufferSeconds} onChange={(activeBufferSeconds) => onChange({ opacityStyle: { ...style, activeBufferSeconds } })} />
      <DurationInput label={i18n.t("map.fadeDuration")} value={style.fadeDurationSeconds} onChange={(fadeDurationSeconds) => onChange({ opacityStyle: { ...style, fadeDurationSeconds } })} />
      <Switch checked={style.hideUntilOccurred} label={i18n.t("map.hideUntilOccurred")} onChange={(event) => onChange({ opacityStyle: { ...style, hideUntilOccurred: event.currentTarget.checked } })} />
    </>}
    {!timeSupported ? <Callout intent="primary">{i18n.t("map.opacityByTimeUnavailable")}</Callout> : null}
  </>;
}

function OpacityInput({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return <FormGroup label={label}><NumericInput fill max={1} min={0} minorStepSize={0.05} stepSize={0.1} value={value} onValueChange={(next) => Number.isFinite(next) && onChange(Math.max(0, Math.min(1, next)))} /></FormGroup>;
}

function DurationInput({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return <FormGroup label={label}><NumericInput fill max={31_536_000} min={0} stepSize={1} value={value} onValueChange={(next) => Number.isFinite(next) && onChange(Math.max(0, Math.min(31_536_000, Math.round(next))))} /></FormGroup>;
}
