import type { WorkshopMapOverlayLayer } from "#shared/workshop";
import {
  MAP_RESOURCE_SCHEMA_VERSION,
  type SavedMapState
} from "../../map/model/resource/mapResource";
import { defaultMapSettings } from "../../map/model/settings/mapSettings";
import type { WorkshopLocalMapLayerRuntime } from "./localMapRuntime";
import type { SpatialViewport } from "#shared/spatial";
import type {
  MapFunctionValuesBySource,
  MapLayerStyle,
  MapPointDisplay
} from "../../map/model/shared/mapTypes";
import {
  workshopMapDisplayFromConfiguration,
  workshopMapLayerColorStyle
} from "./localMapLoadingMethod";

export function workshopFullMapState(
  viewport: SpatialViewport,
  layers: readonly WorkshopLocalMapLayerRuntime[],
  overlays: readonly WorkshopMapOverlayLayer[],
  projectId: string,
  functionStyleValuesByLayerId: Readonly<Record<string, MapFunctionValuesBySource>> = {},
  selectedTime: number | null = null
): SavedMapState {
  return {
    schemaVersion: MAP_RESOURCE_SCHEMA_VERSION,
    viewport: {
      longitude: viewport.center[0],
      latitude: viewport.center[1],
      zoom: viewport.zoom
    },
    layers: layers.map((layer) => {
      const style = workshopFullMapLayerStyle(
        layer,
        functionStyleValuesByLayerId[layer.id],
        selectedTime
      );
      return {
        id: layer.id,
        objectTypeId: layer.objectTypeId,
        name: layer.name,
        visible: layer.visible,
        locked: layer.locked,
        color: layer.color,
        ...(style ? { style } : {}),
        includedObjectIds: layer.records.map((record) => record.id),
        excludedObjectIds: []
      };
    }),
    overlays: overlays.map((overlay) => ({
      projectId,
      resourceId: overlay.resourceId,
      visible: overlay.visible !== false,
      opacity: overlay.opacity ?? 1
    })),
    drawings: [],
    annotations: [],
    settings: { ...defaultMapSettings }
  };
}

function workshopFullMapLayerStyle(
  layer: WorkshopLocalMapLayerRuntime,
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null
): MapLayerStyle | undefined {
  const tooltipRows = layer.tooltip?.rows?.length
    ? layer.tooltip.rows
    : (layer.tooltipPropertyIds ?? []).map((propertyId) => ({
    type: "property" as const,
    propertyId
  }));
  const displays = layer.displays.flatMap((configuration) => {
    const display = workshopMapDisplayFromConfiguration(
      configuration,
      layer.records,
      functionValuesBySource,
      selectedTime
    );
    if (!display) return [];
    if (display.type !== "circle" && display.type !== "icon") return [display];
    const point = display as MapPointDisplay;
    const configuredLabel = configuration.label;
    const labelStyle = layer.tooltip ?? configuredLabel;
    const labelRows = tooltipRows.length
      ? tooltipRows
      : configuredLabel?.rows?.length
        ? configuredLabel.rows
      : configuration.labelPropertyId
        ? [{ type: "property" as const, propertyId: configuration.labelPropertyId }]
        : [{ type: "display-name" as const }];
    return [{
      ...point,
      label: {
        visibility: labelStyle?.visibility ?? (tooltipRows.length || configuration.labelPropertyId
          ? "hover" as const
          : "hidden" as const),
        presentation: labelStyle?.presentation ?? "minimal" as const,
        rows: labelRows,
        enableHeader: labelStyle?.enableHeader ?? false,
        showMissingData: labelStyle?.showMissingData ?? false,
        zoom: labelStyle?.zoom ?? configuration.zoom ?? { min: 0, max: 24 }
      }
    }];
  });
  if (!displays.length) return undefined;
  return {
    opacity: layer.opacity ?? 1,
    opacityStyle: layer.opacityStyle ?? { mode: "fixed" },
    displays,
    color: workshopMapLayerColorStyle(layer, functionValuesBySource, selectedTime),
    legend: {
      visible: layer.legendVisible,
      hiddenEntryIds: layer.displays
        .filter((display) => display.legendVisible === false)
        .map((display) => display.id)
    }
  };
}
