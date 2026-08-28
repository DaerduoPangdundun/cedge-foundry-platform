import { HTMLSelect, Icon, Switch } from "@blueprintjs/core";
import { useI18n } from "../../../../../i18n/context";
import {
  isMapTimelineEventDisplay,
  isMapTrackDisplay
} from "../../../model/displays/mapDisplays";
import { resolvedMapLayerStyle } from "../../../model/layers/mapLayerStyle";
import type { MapLayerState, MapOpacityStyle } from "../../../model/shared/mapTypes";
import { defaultMapTimeOpacityStyle } from "../../../model/time/mapTimeOpacity";

export function MapOpacityEditor({
  expanded,
  layer,
  onExpandedChange,
  onStyleChange
}: {
  expanded: boolean;
  layer: MapLayerState;
  onExpandedChange: () => void;
  onStyleChange: (layerId: string, style: Partial<MapLayerState["style"]>) => void;
}) {
  const i18n = useI18n();
  const style = resolvedMapLayerStyle(layer.style);
  const timeSupported = style.displays.some(
    (display) => display.visible
      && (isMapTimelineEventDisplay(display) || isMapTrackDisplay(display))
  );
  const setOpacityStyle = (opacityStyle: MapOpacityStyle) => {
    onStyleChange(layer.id, { opacityStyle });
  };

  return (
    <section className="map-application__layer-style-section">
      <button aria-expanded={expanded} onClick={onExpandedChange} type="button">
        <Icon icon={expanded ? "caret-down" : "caret-right"} />
        <span>{i18n.t("map.opacity")}</span>
        <output>
          {style.opacityStyle.mode === "time"
            ? i18n.t("map.opacityByTime")
            : `${Math.round(style.opacity * 100)}%`}
        </output>
      </button>
      {expanded ? (
        <div>
          <label className="map-application__layer-style-label">
            <span>{i18n.t("map.opacityValueFrom")}</span>
            <HTMLSelect
              fill
              onChange={(event) => setOpacityStyle(
                event.currentTarget.value === "time"
                  ? { ...defaultMapTimeOpacityStyle, activeOpacity: style.opacity }
                  : { mode: "fixed" }
              )}
              value={style.opacityStyle.mode}
            >
              <option value="fixed">{i18n.t("map.fixedValue")}</option>
              <option disabled={!timeSupported} value="time">
                {i18n.t("map.opacityByTime")}
              </option>
            </HTMLSelect>
          </label>
          {style.opacityStyle.mode === "fixed" ? (
            <label className="map-application__layer-style-label">
              <span>{i18n.t("map.pointOpacity")}</span>
              <input
                max="1"
                min="0.1"
                onChange={(event) => onStyleChange(layer.id, {
                  opacity: Number(event.currentTarget.value)
                })}
                step="0.05"
                type="range"
                value={style.opacity}
              />
            </label>
          ) : (
            <TimeOpacityFields
              onChange={setOpacityStyle}
              style={style.opacityStyle}
            />
          )}
          {!timeSupported ? (
            <small>{i18n.t("map.opacityByTimeUnavailable")}</small>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function TimeOpacityFields({
  onChange,
  style
}: {
  onChange: (style: Extract<MapOpacityStyle, { mode: "time" }>) => void;
  style: Extract<MapOpacityStyle, { mode: "time" }>;
}) {
  const i18n = useI18n();
  return (
    <>
      <OpacityRange
        label={i18n.t("map.activeOpacity")}
        onChange={(activeOpacity) => onChange({ ...style, activeOpacity })}
        value={style.activeOpacity}
      />
      <OpacityRange
        label={i18n.t("map.inactiveOpacity")}
        onChange={(inactiveOpacity) => onChange({ ...style, inactiveOpacity })}
        value={style.inactiveOpacity}
      />
      <DurationInput
        label={i18n.t("map.activeTimeBuffer")}
        onChange={(activeBufferSeconds) => onChange({ ...style, activeBufferSeconds })}
        value={style.activeBufferSeconds}
      />
      <DurationInput
        label={i18n.t("map.fadeDuration")}
        onChange={(fadeDurationSeconds) => onChange({ ...style, fadeDurationSeconds })}
        value={style.fadeDurationSeconds}
      />
      <Switch
        checked={style.hideUntilOccurred}
        label={i18n.t("map.hideUntilOccurred")}
        onChange={(event) => onChange({
          ...style,
          hideUntilOccurred: event.currentTarget.checked
        })}
      />
    </>
  );
}

function OpacityRange({
  label,
  onChange,
  value
}: {
  label: string;
  onChange: (value: number) => void;
  value: number;
}) {
  return (
    <label className="map-application__layer-style-label">
      <span>{label}</span>
      <input
        max="1"
        min="0"
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        step="0.05"
        type="range"
        value={value}
      />
    </label>
  );
}

function DurationInput({
  label,
  onChange,
  value
}: {
  label: string;
  onChange: (value: number) => void;
  value: number;
}) {
  return (
    <label className="map-application__layer-style-label">
      <span>{label}</span>
      <input
        max="31536000"
        min="0"
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        step="1"
        type="number"
        value={value}
      />
    </label>
  );
}
