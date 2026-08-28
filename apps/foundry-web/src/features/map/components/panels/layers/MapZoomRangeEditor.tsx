import { RangeSlider } from "@blueprintjs/core";
import "../../../../../styles/vendor/blueprint-slider.scss";
import { useI18n } from "../../../../../i18n/context";
import type { MapZoomRange } from "../../../model/shared/mapTypes";

export type MapZoomRangeEditorProps = {
  currentZoom: number;
  value: MapZoomRange;
  onChange: (value: MapZoomRange) => void;
};

export function MapZoomRangeEditor({
  currentZoom,
  value,
  onChange
}: MapZoomRangeEditorProps) {
  const i18n = useI18n();
  const currentPercent = Math.min(100, Math.max(0, currentZoom / 24 * 100));
  return (
    <section className="map-application__zoom-range">
      <header>
        <strong>{i18n.t("map.zoomLevels")}</strong>
        <output>{value.min} - {value.max}</output>
      </header>
      <div className="map-application__zoom-slider">
        <span
          aria-label={i18n.t("map.currentZoom", { zoom: currentZoom.toFixed(1) })}
          className="map-application__zoom-caret"
          style={{ left: `${currentPercent}%` }}
          title={i18n.t("map.currentZoom", { zoom: currentZoom.toFixed(1) })}
        />
        <RangeSlider
          labelRenderer={false}
          max={24}
          min={0}
          onChange={([min, max]) => onChange({ min, max })}
          stepSize={1}
          value={[value.min, value.max]}
        />
        <div aria-hidden="true" className="map-application__zoom-scale">
          <span>0</span><span>12</span><span>24</span>
        </div>
      </div>
      <small>{i18n.t("map.zoomVisibilityDescription")}</small>
    </section>
  );
}
