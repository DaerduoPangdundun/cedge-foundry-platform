import type maplibregl from "maplibre-gl";
import {
  isMapPointDisplay
} from "../../model/displays/mapDisplays";
import { resolvedMapLayerStyle } from "../../model/layers/mapLayerStyle";
import { mapLoadingMethodCapability } from "../../model/layers/mapLoadingMethod";
import type {
  MapLayerState,
  MapPointLabelStyle
} from "../../model/shared/mapTypes";
import { mapLayerRuntimeId } from "../../model/data/mapData";
import { mapPointDisplayFeatureFilter } from "./mapPointObjectFeatures";
import { mapPointDisplayRuntimeIds } from "./mapPointDisplayRuntime";

const noHoveredObjectId = "__platform_map_no_hovered_object__";

export function mapPointLabelFilter(
  baseFilter: maplibregl.FilterSpecification | undefined,
  visibility: MapPointLabelStyle["visibility"],
  hoveredObjectId?: string
): maplibregl.FilterSpecification | undefined {
  if (visibility !== "hover") return baseFilter;
  const objectFilter = [
    "==",
    ["get", "objectId"],
    hoveredObjectId || noHoveredObjectId
  ] as maplibregl.FilterSpecification;
  return baseFilter
    ? ["all", baseFilter, objectFilter] as maplibregl.FilterSpecification
    : objectFilter;
}

export function reconcileMapObjectHoverLabels(
  map: maplibregl.Map,
  layer: MapLayerState,
  hoveredObjectId?: string
): void {
  const displays = resolvedMapLayerStyle(layer.style).displays
    .filter(isMapPointDisplay)
    .filter((display) => (
      mapLoadingMethodCapability(layer, display.loadingMethod, display).effective
        === "object"
    ));
  displays.forEach((display, index) => {
    if (display.label.visibility !== "hover") return;
    const labelLayerId = index === 0
      ? mapLayerRuntimeId(layer.id, "labels")
      : mapPointDisplayRuntimeIds(layer.id, display.id).label;
    if (!map.getLayer(labelLayerId)) return;
    map.setFilter(
      labelLayerId,
      mapPointLabelFilter(
        mapPointDisplayFeatureFilter(display.id),
        display.label.visibility,
        hoveredObjectId
      )
    );
  });
}
