import { Button, HTMLSelect, Icon, NumericInput, Switch } from "@blueprintjs/core";
import { useI18n } from "../../../../../i18n/context";
import type {
  MapLayerState,
  MapLineStrokeStyle,
  MapTrackColorStyle,
  MapTrackDisplay,
  MapTrackInterpolationMode
} from "../../../model/shared/mapTypes";
import { mapTrackTimeSeriesDomain } from "../../../model/tracks/mapTrackStyle";
import { MapZoomRangeEditor } from "./MapZoomRangeEditor";

export type MapTrackDisplayEditorProps = {
  currentZoom: number;
  display: MapTrackDisplay;
  layer: MapLayerState;
  onChange: (patch: Partial<MapTrackDisplay>) => void;
  onRemove: () => void;
  removable: boolean;
};

export function MapTrackDisplayEditor({
  currentZoom,
  display,
  layer,
  onChange,
  onRemove,
  removable
}: MapTrackDisplayEditorProps) {
  const i18n = useI18n();
  const bindings = layer.objectType.spatial?.trackBindings ?? [];
  const color = display.color ?? { mode: "fixed" };
  const timeSeriesProperties = (layer.objectType.timeSeriesProperties ?? []).flatMap(
    (property) => {
      const domain = mapTrackTimeSeriesDomain(layer.records, property.propertyId);
      return domain ? [{ propertyId: property.propertyId, domain }] : [];
    }
  );
  const setColorMode = (mode: MapTrackColorStyle["mode"]) => {
    if (mode === "fixed") {
      onChange({ color: { mode: "fixed" } });
      return;
    }
    const property = timeSeriesProperties[0];
    if (!property) return;
    onChange({
      color: {
        mode,
        propertyId: property.propertyId,
        min: property.domain[0],
        max: property.domain[1],
        startColor: layer.color,
        endColor: "#f29d49"
      }
    });
  };
  return (
    <section className="map-application__layer-display">
      <header>
        <Icon icon={display.type === "track-line" ? "timeline-line-chart" : "scatter-plot"} />
        <span>
          <strong>{i18n.t(`map.display.${display.type}`)}</strong>
          <small>{display.id}</small>
        </span>
        <Switch
          aria-label={i18n.t("map.toggleDisplay")}
          checked={display.visible}
          onChange={(event) => onChange({ visible: event.currentTarget.checked })}
        />
        <Button
          aria-label={i18n.t("map.removeDisplay")}
          disabled={!removable}
          icon="trash"
          minimal
          onClick={onRemove}
        />
      </header>

      <label className="map-application__layer-style-label">
        <span>{i18n.t("map.trackGeometrySource")}</span>
        <HTMLSelect
          fill
          onChange={(event) => onChange({ trackBindingId: event.currentTarget.value })}
          value={display.trackBindingId}
        >
          {bindings.map((binding) => (
            <option key={binding.bindingId} value={binding.bindingId}>
              {binding.bindingId}
            </option>
          ))}
        </HTMLSelect>
      </label>
      <label className="map-application__layer-style-label">
        <span>{i18n.t("map.trackInterpolation")}</span>
        <HTMLSelect
          fill
          onChange={(event) => onChange({
            interpolationMode: event.currentTarget.value as MapTrackInterpolationMode
          })}
          value={display.interpolationMode}
        >
          <option value="linear">{i18n.t("map.trackInterpolation.linear")}</option>
          <option value="last-known">{i18n.t("map.trackInterpolation.lastKnown")}</option>
        </HTMLSelect>
      </label>
      <label className="map-application__layer-style-label">
        <span>{i18n.t("map.trackMaxTimeGap")}</span>
        <NumericInput
          fill
          max={31_536_000}
          min={1}
          onValueChange={(value) => onChange({ maxTimeGapSeconds: value })}
          value={display.maxTimeGapSeconds}
        />
      </label>
      <label className="map-application__layer-style-label">
        <span>{i18n.t(display.type === "track-line" ? "map.lineWidth" : "map.trackRadius")}</span>
        <input
          max={display.type === "track-line" ? 20 : 24}
          min={display.type === "track-line" ? 1 : 2}
          onChange={(event) => onChange(display.type === "track-line"
            ? { width: Number(event.currentTarget.value) }
            : { radius: Number(event.currentTarget.value) })}
          type="range"
          value={display.type === "track-line" ? display.width : display.radius}
        />
      </label>
      {display.type === "track-line" ? (
        <label className="map-application__layer-style-label">
          <span>{i18n.t("map.strokeStyle")}</span>
          <HTMLSelect
            fill
            onChange={(event) => onChange({
              strokeStyle: event.currentTarget.value as MapLineStrokeStyle
            })}
            value={display.strokeStyle ?? "solid"}
          >
            <option value="solid">{i18n.t("map.strokeStyle.solid")}</option>
            <option value="dashed">{i18n.t("map.strokeStyle.dashed")}</option>
            <option value="dotted">{i18n.t("map.strokeStyle.dotted")}</option>
          </HTMLSelect>
        </label>
      ) : null}
      <label className="map-application__layer-style-label">
        <span>{i18n.t("map.trackColorBy")}</span>
        <HTMLSelect
          fill
          onChange={(event) => setColorMode(
            event.currentTarget.value as MapTrackColorStyle["mode"]
          )}
          value={color.mode}
        >
          <option value="fixed">{i18n.t("map.fixedColor")}</option>
          <option disabled={!timeSeriesProperties.length} value="time-series">
            {i18n.t("map.timeSeriesValue")}
          </option>
        </HTMLSelect>
      </label>
      {color.mode === "time-series" ? (
        <>
          <label className="map-application__layer-style-label">
            <span>{i18n.t("map.timeSeriesProperty")}</span>
            <HTMLSelect
              fill
              onChange={(event) => {
                const property = timeSeriesProperties.find(
                  (candidate) => candidate.propertyId === event.currentTarget.value
                );
                if (!property) return;
                onChange({
                  color: {
                    ...color,
                    propertyId: property.propertyId,
                    min: property.domain[0],
                    max: property.domain[1]
                  }
                });
              }}
              value={color.propertyId}
            >
              {timeSeriesProperties.map((property) => (
                <option key={property.propertyId} value={property.propertyId}>
                  {property.propertyId}
                </option>
              ))}
            </HTMLSelect>
          </label>
          <div className="map-application__continuous-color-inputs">
            <label className="map-application__layer-style-label">
              <span>{i18n.t("map.minimum")}</span>
              <NumericInput
                fill
                onValueChange={(value) => onChange({
                  color: { ...color, min: Math.min(value, color.max - 0.000001) }
                })}
                value={color.min}
              />
            </label>
            <label className="map-application__layer-style-label">
              <span>{i18n.t("map.maximum")}</span>
              <NumericInput
                fill
                onValueChange={(value) => onChange({
                  color: { ...color, max: Math.max(value, color.min + 0.000001) }
                })}
                value={color.max}
              />
            </label>
            <input
              aria-label={i18n.t("map.startColor")}
              onChange={(event) => onChange({
                color: { ...color, startColor: event.currentTarget.value }
              })}
              type="color"
              value={color.startColor}
            />
            <input
              aria-label={i18n.t("map.endColor")}
              onChange={(event) => onChange({
                color: { ...color, endColor: event.currentTarget.value }
              })}
              type="color"
              value={color.endColor}
            />
          </div>
        </>
      ) : null}
      <MapZoomRangeEditor
        currentZoom={currentZoom}
        onChange={(zoom) => onChange({ zoom })}
        value={display.zoom ?? { min: 0, max: 24 }}
      />
    </section>
  );
}
