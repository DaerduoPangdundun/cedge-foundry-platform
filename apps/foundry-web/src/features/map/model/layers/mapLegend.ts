import {
  isMapChoroplethDisplay,
  isMapPointDisplay,
  resolvedMapDisplays
} from "../displays/mapDisplays";
import type {
  MapLayerLegendStyle,
  MapLayerStyle
} from "../shared/mapTypes";

export type MapLayerLegendEntry =
  | { id: "color"; kind: "color" }
  | { id: "opacity"; kind: "opacity" }
  | { id: string; kind: "choropleth" | "radius" | "cluster"; displayId: string };

export const defaultMapLayerLegendStyle: MapLayerLegendStyle = {
  visible: true,
  hiddenEntryIds: []
};

export function resolvedMapLayerLegendStyle(
  value: MapLayerLegendStyle | undefined
): MapLayerLegendStyle {
  const hiddenEntryIds = Array.isArray(value?.hiddenEntryIds)
    ? [...new Set(value.hiddenEntryIds.filter(
        (entryId): entryId is string => typeof entryId === "string" && entryId.trim().length > 0
      ).map((entryId) => entryId.trim()))].slice(0, 200)
    : [];
  return {
    visible: value?.visible !== false,
    hiddenEntryIds
  };
}

export function mapLayerLegendEntries(style: MapLayerStyle): MapLayerLegendEntry[] {
  const displays = resolvedMapDisplays(style);
  const entries: MapLayerLegendEntry[] = [{ id: "color", kind: "color" }];
  for (const display of displays) {
    if (isMapChoroplethDisplay(display)) {
      entries.push({
        id: `choropleth:${display.id}`,
        kind: "choropleth",
        displayId: display.id
      });
    }
    if (isMapPointDisplay(display) && display.radiusStyle.mode === "value") {
      entries.push({
        id: `radius:${display.id}`,
        kind: "radius",
        displayId: display.id
      });
    }
    if (isMapPointDisplay(display) && display.cluster.enabled) {
      entries.push({
        id: `cluster:${display.id}`,
        kind: "cluster",
        displayId: display.id
      });
    }
  }
  if (style.opacityStyle?.mode === "time") {
    entries.push({ id: "opacity", kind: "opacity" });
  }
  return entries;
}

export function visibleMapLayerLegendEntries(
  style: MapLayerStyle
): MapLayerLegendEntry[] {
  const hidden = new Set(resolvedMapLayerLegendStyle(style.legend).hiddenEntryIds);
  return mapLayerLegendEntries(style).filter((entry) => !hidden.has(entry.id));
}
