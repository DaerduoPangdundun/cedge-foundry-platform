import { Icon } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import {
  resolvedMapLayerLegendStyle,
  visibleMapLayerLegendEntries
} from "../../model/layers/mapLegend";
import type {
  MapFunctionValuesBySource,
  MapLayerState
} from "../../model/shared/mapTypes";
import type { MapChoroplethLegend } from "../../runtime/hooks/useMapChoroplethRuntime";
import type { MapFunctionStyleCandidate } from "../../model/functions/mapFunctionStyle";
import {
  mapPropertyDomainKey,
  type MapPropertyDomains
} from "../../runtime/hooks/useMapPropertyDomains";
import { MapLayerLegendContent } from "./MapLayerLegendContent";
import { resolvedMapLayerStyle } from "../../model/layers/mapLayerStyle";

export function MapLegendPanel({
  categoricalCountsByLayerId,
  choroplethLegendsByLayerId,
  functionStyleCandidates = [],
  functionStyleValuesByLayerId,
  initiallyCollapsed = false,
  layers,
  panelSize = "compact",
  propertyDomains = {}
}: {
  categoricalCountsByLayerId: Readonly<Record<string, Readonly<Record<string, number>>>>;
  choroplethLegendsByLayerId: Readonly<Record<string, readonly MapChoroplethLegend[]>>;
  functionStyleCandidates?: readonly MapFunctionStyleCandidate[];
  functionStyleValuesByLayerId: Readonly<Record<string, MapFunctionValuesBySource>>;
  initiallyCollapsed?: boolean;
  layers: readonly MapLayerState[];
  panelSize?: "compact" | "full";
  propertyDomains?: MapPropertyDomains;
}) {
  const i18n = useI18n();
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  useEffect(() => setCollapsed(initiallyCollapsed), [initiallyCollapsed]);
  const visibleLayers = layers.filter((layer) => (
    layer.visible
    && resolvedMapLayerLegendStyle(layer.style.legend).visible
    && visibleMapLayerLegendEntries(layer.style).length > 0
  ));
  if (!visibleLayers.length) return null;

  return (
    <aside
      aria-label={i18n.t("map.legend")}
      className={`map-application__legend-panel is-${panelSize}${collapsed ? " is-collapsed" : ""}`}
    >
      <header>
        <Icon icon="layers" aria-hidden="true" />
        <strong>{i18n.t("map.legend")}</strong>
        <button
          aria-label={i18n.t(collapsed ? "map.legend.expand" : "map.legend.collapse")}
          onClick={() => setCollapsed((current) => !current)}
          type="button"
        >
          <Icon icon={collapsed ? "chevron-down" : "chevron-up"} />
        </button>
      </header>
      {!collapsed ? (
        <div className="map-application__legend-panel-scroll">
          {visibleLayers.map((layer) => {
            const legend = resolvedMapLayerLegendStyle(layer.style.legend);
            return (
              <section className="map-application__legend-layer" key={layer.id}>
                <header>
                  <span style={{ background: layer.color }} />
                  <strong>{layer.name}</strong>
                </header>
                <MapLayerLegendContent
                  categoricalCounts={categoricalCountsByLayerId[layer.id]}
                  choroplethLegends={choroplethLegendsByLayerId[layer.id]}
                  functionStyleCandidates={functionStyleCandidates}
                  functionStyleValues={functionStyleValuesByLayerId[layer.id]}
                  hiddenEntryIds={legend.hiddenEntryIds}
                  layer={layer}
                  propertyDomain={stylePropertyDomain(layer, propertyDomains)}
                />
              </section>
            );
          })}
        </div>
      ) : null}
    </aside>
  );
}

function stylePropertyDomain(
  layer: MapLayerState,
  domains: MapPropertyDomains
): readonly [number, number] | undefined {
  const color = resolvedMapLayerStyle(layer.style).color;
  return color.mode === "continuous" && color.valueSource.type === "property"
    ? domains[mapPropertyDomainKey(layer.id, color.valueSource.propertyId)]
    : undefined;
}
