import { Button, HTMLSelect, Icon, NumericInput, Switch } from "@blueprintjs/core";
import { ontologyPropertyTypeIsNumeric } from "#shared/ontology";
import { useMemo } from "react";
import { useI18n } from "../../../../../i18n/context";
import { propertyDisplayName } from "../../../../../shared/foundry-model";
import type {
  MapHeatmapDisplay,
  MapLayerState
} from "../../../model/shared/mapTypes";
import { MapZoomRangeEditor } from "./MapZoomRangeEditor";

export type MapHeatmapDisplayEditorProps = {
  currentZoom: number;
  display: MapHeatmapDisplay;
  layer: MapLayerState;
  onChange: (patch: Partial<MapHeatmapDisplay>) => void;
  onRemove: () => void;
  removable: boolean;
};

export function MapHeatmapDisplayEditor({
  currentZoom,
  display,
  layer,
  onChange,
  onRemove,
  removable
}: MapHeatmapDisplayEditorProps) {
  const i18n = useI18n();
  const pointBindings = layer.objectType.spatial?.pointBindings ?? [];
  const trackBindings = layer.objectType.spatial?.trackBindings ?? [];
  const geometrySource = display.geometrySource
    ?? (pointBindings[0]
      ? { type: "geopoint" as const, bindingId: pointBindings[0].bindingId }
      : trackBindings[0]
        ? {
            type: "track" as const,
            bindingId: trackBindings[0].bindingId,
            interpolationMode: "linear" as const,
            maxTimeGapSeconds: 3600
          }
        : undefined);
  const numericProperties = useMemo(
    () => layer.objectType.properties.filter((property) => ontologyPropertyTypeIsNumeric(property.type)),
    [layer.objectType.properties]
  );
  return (
    <section className="map-application__layer-display">
      <header>
        <Icon icon="heat-grid" />
        <span>
          <strong>{i18n.t("map.display.heatmap")}</strong>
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
        <span>{i18n.t("map.geometrySource")}</span>
        <HTMLSelect
          fill
          onChange={(event) => {
            const [type, ...bindingParts] = event.currentTarget.value.split(":");
            const bindingId = bindingParts.join(":");
            if (!bindingId) return;
            onChange({
              geometrySource: type === "track"
                ? {
                    type: "track",
                    bindingId,
                    interpolationMode: "linear",
                    maxTimeGapSeconds: 3600
                  }
                : { type: "geopoint", bindingId }
            });
          }}
          value={geometrySource ? `${geometrySource.type}:${geometrySource.bindingId}` : ""}
        >
          {pointBindings.map((binding) => (
            <option key={`geopoint:${binding.bindingId}`} value={`geopoint:${binding.bindingId}`}>
              {i18n.t("map.geometrySource.geopoint")}: {binding.bindingId}
            </option>
          ))}
          {trackBindings.map((binding) => (
            <option key={`track:${binding.bindingId}`} value={`track:${binding.bindingId}`}>
              {i18n.t("map.geometrySource.track")}: {binding.bindingId}
            </option>
          ))}
        </HTMLSelect>
      </label>
      {geometrySource?.type === "track" ? (
        <>
          <label className="map-application__layer-style-label">
            <span>{i18n.t("map.trackInterpolation")}</span>
            <HTMLSelect
              fill
              onChange={(event) => onChange({
                geometrySource: {
                  ...geometrySource,
                  interpolationMode: event.currentTarget.value === "last-known"
                    ? "last-known"
                    : "linear"
                }
              })}
              value={geometrySource.interpolationMode}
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
              onValueChange={(value) => onChange({
                geometrySource: {
                  ...geometrySource,
                  maxTimeGapSeconds: value
                }
              })}
              value={geometrySource.maxTimeGapSeconds}
            />
          </label>
        </>
      ) : null}
      <label className="map-application__layer-style-label">
        <span>{i18n.t("map.heatmapWeight")}</span>
        <HTMLSelect
          fill
          onChange={(event) => onChange({
            weightPropertyId: event.currentTarget.value || undefined
          })}
          value={display.weightPropertyId ?? ""}
        >
          <option value="">{i18n.t("map.heatmapDensity")}</option>
          {numericProperties.map((property) => (
            <option key={property.id} value={property.id}>
              {propertyDisplayName(property, i18n)}
            </option>
          ))}
        </HTMLSelect>
      </label>
      <label className="map-application__layer-style-label">
        <span>{i18n.t("map.heatmapIntensity")}</span>
        <input
          max="3"
          min="0.1"
          onChange={(event) => onChange({ intensity: Number(event.currentTarget.value) })}
          step="0.1"
          type="range"
          value={display.intensity}
        />
      </label>
      <label className="map-application__layer-style-label">
        <span>{i18n.t("map.heatmapRadius")}</span>
        <input
          max="60"
          min="5"
          onChange={(event) => onChange({ radius: Number(event.currentTarget.value) })}
          step="1"
          type="range"
          value={display.radius}
        />
      </label>
      <MapZoomRangeEditor
        currentZoom={currentZoom}
        onChange={(zoom) => onChange({ zoom })}
        value={display.zoom ?? { min: 0, max: 24 }}
      />
    </section>
  );
}
