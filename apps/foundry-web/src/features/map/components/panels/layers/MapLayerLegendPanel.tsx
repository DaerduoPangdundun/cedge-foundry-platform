import { Icon } from "@blueprintjs/core";
import { useI18n } from "../../../../../i18n/context";
import type { MessageKey } from "../../../../../i18n/core";
import { MapLayerLegendContent } from "../../legend/MapLayerLegendContent";
import {
  mapLayerLegendEntries,
  resolvedMapLayerLegendStyle,
  type MapLayerLegendEntry
} from "../../../model/layers/mapLegend";
import type {
  MapFunctionValuesBySource,
  MapLayerState,
  MapLayerStyleUpdate
} from "../../../model/shared/mapTypes";
import type { MapChoroplethLegend } from "../../../runtime/hooks/useMapChoroplethRuntime";
import type { MapFunctionStyleCandidate } from "../../../model/functions/mapFunctionStyle";
import { resolvedMapLayerStyle } from "../../../model/layers/mapLayerStyle";
import {
  mapPropertyDomainKey,
  type MapPropertyDomains
} from "../../../runtime/hooks/useMapPropertyDomains";

export function MapLayerLegendPanel({
  categoricalCounts,
  choroplethLegends,
  layer,
  functionStyleCandidates,
  functionStyleValues,
  propertyDomains = {},
  onStyleChange
}: {
  categoricalCounts?: Readonly<Record<string, number>>;
  choroplethLegends?: readonly MapChoroplethLegend[];
  layer: MapLayerState;
  functionStyleCandidates?: readonly MapFunctionStyleCandidate[];
  functionStyleValues?: MapFunctionValuesBySource;
  propertyDomains?: MapPropertyDomains;
  onStyleChange: (layerId: string, style: MapLayerStyleUpdate) => void;
}) {
  const i18n = useI18n();
  const legend = resolvedMapLayerLegendStyle(layer.style.legend);
  const color = resolvedMapLayerStyle(layer.style).color;
  const entries = mapLayerLegendEntries(layer.style);
  const hidden = new Set(legend.hiddenEntryIds);
  const updateLegend = (
    mutate: (current: ReturnType<typeof resolvedMapLayerLegendStyle>) => ReturnType<
      typeof resolvedMapLayerLegendStyle
    >
  ) => onStyleChange(layer.id, (current) => ({
    legend: mutate(resolvedMapLayerLegendStyle(current.legend))
  }));

  return (
    <div className="map-application__layer-legend">
      <h4>{i18n.t("map.legend.settings")}</h4>
      <label className="map-application__legend-title-toggle">
        <span className="map-application__layer-legend-icon" style={{ background: layer.color }}>
          <Icon icon="map-marker" />
        </span>
        <span>
          <strong>{layer.name}</strong>
          <small>{i18n.t("map.legend.layerTitle")}</small>
        </span>
        <input
          aria-label={i18n.t("map.legend.layerTitle")}
          checked={legend.visible}
          onChange={() => updateLegend((current) => ({
            ...current,
            visible: !current.visible
          }))}
          type="checkbox"
        />
      </label>

      <div className="map-application__legend-entry-settings">
        {entries.map((entry) => (
          <label key={entry.id}>
            <input
              checked={!hidden.has(entry.id)}
              onChange={() => updateLegend((current) => {
                const nextHidden = new Set(current.hiddenEntryIds);
                if (nextHidden.has(entry.id)) nextHidden.delete(entry.id);
                else nextHidden.add(entry.id);
                return { ...current, hiddenEntryIds: [...nextHidden] };
              })}
              type="checkbox"
            />
            <span>{legendEntryLabel(entry, i18n.t)}</span>
          </label>
        ))}
      </div>

      <h4>{i18n.t("map.preview")}</h4>
      <div className={legend.visible ? "" : "map-application__legend-preview-disabled"}>
        <header className="map-application__legend-preview-title">
          <span style={{ background: layer.color }} />
          <strong>{layer.name}</strong>
        </header>
        <MapLayerLegendContent
          categoricalCounts={categoricalCounts}
          choroplethLegends={choroplethLegends}
          functionStyleCandidates={functionStyleCandidates}
          functionStyleValues={functionStyleValues}
          hiddenEntryIds={legend.hiddenEntryIds}
          layer={layer}
          propertyDomain={color.mode === "continuous"
            && color.valueSource.type === "property"
            ? propertyDomains[mapPropertyDomainKey(
                layer.id,
                color.valueSource.propertyId
              )]
            : undefined}
        />
      </div>
    </div>
  );
}

function legendEntryLabel(
  entry: MapLayerLegendEntry,
  translate: (key: MessageKey) => string
): string {
  if (entry.kind === "color") return translate("map.legend.entry.color");
  if (entry.kind === "choropleth") return translate("map.legend.entry.choropleth");
  if (entry.kind === "radius") return translate("map.legend.entry.size");
  if (entry.kind === "opacity") return translate("map.legend.entry.opacity");
  return translate("map.legend.entry.cluster");
}
