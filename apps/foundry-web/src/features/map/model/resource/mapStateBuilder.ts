import {
  validMapAnnotation,
  type MapAnnotation
} from "../annotations/mapAnnotations";
import type { MapLayerState } from "../shared/mapTypes";
import type { MapSettings } from "../settings/mapSettings";
import type { MapTimeExtent } from "../time/mapTime";
import type { MapDrawing } from "../tools/mapTools";
import type { MapViewState } from "../view/mapViewState";
import type { MapOverlayState } from "../overlays/mapOverlays";
import { materializedMapDisplays } from "../displays/mapDisplays";
import {
  MAP_RESOURCE_SCHEMA_VERSION,
  type SavedMapOverlay,
  type SavedMapState,
  type UnavailableSavedMapLayer
} from "./mapResource";
import type { MapSavedStyle } from "./mapSavedStyles";
import type { MapPinnedTimeSeries } from "../time/mapTimeSeries";

export type BuildSavedMapStateInput = {
  viewport: MapViewState;
  layers: MapLayerState[];
  unavailableLayers?: readonly UnavailableSavedMapLayer[];
  overlays?: readonly (SavedMapOverlay | MapOverlayState)[];
  drawings: MapDrawing[];
  annotations: MapAnnotation[];
  settings: MapSettings;
  timeExtent: MapTimeExtent | null;
  timelineOpen: boolean;
  latestTime: boolean;
  selectedTime: number | null;
  timeRange: MapTimeExtent | null;
  timeFilter: MapTimeExtent | null;
  pinnedTimeSeries?: readonly MapPinnedTimeSeries[];
  savedStyles?: MapSavedStyle[];
  activeSavedStyleId?: string;
};

export function buildSavedMapState(input: BuildSavedMapStateInput): SavedMapState {
  const layers: SavedMapState["layers"] = input.layers.map((layer) => ({
    id: layer.id,
    objectTypeId: layer.objectType.id,
    name: layer.name,
    visible: layer.visible,
    locked: layer.locked,
    color: layer.color,
    style: {
      ...layer.style,
      displays: materializedMapDisplays(layer.style)
    },
    ...(layer.membershipMode === "all"
      ? {}
      : { includedObjectIds: [...new Set([
          ...layer.records.map((record) => record.objectId),
          ...(layer.unloadedObjectIds ?? [])
        ])] }),
    excludedObjectIds: layer.excludedObjectIds
  }));
  if (input.unavailableLayers?.length) {
    const activeStyle = input.savedStyles?.find((style) => style.id === input.activeSavedStyleId);
    for (const { layer, index } of input.unavailableLayers) {
      const snapshot = activeStyle?.layers.find((style) => style.layerId === layer.id);
      layers.splice(index, 0, snapshot ? { ...layer, color: snapshot.color, style: snapshot.style } : layer);
    }
  }
  return {
    schemaVersion: MAP_RESOURCE_SCHEMA_VERSION,
    viewport: input.viewport,
    layers,
    overlays: (input.overlays ?? []).map((overlay) => ({
      projectId: overlay.projectId,
      resourceId: overlay.resourceId,
      visible: overlay.visible,
      opacity: overlay.opacity
    })),
    drawings: input.drawings,
    annotations: input.annotations.filter(validMapAnnotation),
    settings: input.settings,
    ...(input.savedStyles?.length
      ? { savedStyles: input.savedStyles.map((savedStyle) => structuredClone(savedStyle)) }
      : {}),
    ...(input.activeSavedStyleId && input.savedStyles?.some(
      (savedStyle) => savedStyle.id === input.activeSavedStyleId
    ) ? { activeSavedStyleId: input.activeSavedStyleId } : {}),
    ...(input.timeExtent || input.pinnedTimeSeries?.length ? {
      time: {
        timelineOpen: input.timelineOpen,
        latest: input.latestTime,
        ...(input.selectedTime === null
          ? {}
          : { selectedTime: new Date(input.selectedTime).toISOString() }),
        ...(input.timeRange
          ? {
              rangeStart: new Date(input.timeRange.start).toISOString(),
              rangeEnd: new Date(input.timeRange.end).toISOString()
            }
          : {}),
        ...(input.timeFilter
          ? {
              filterStart: new Date(input.timeFilter.start).toISOString(),
              filterEnd: new Date(input.timeFilter.end).toISOString()
            }
          : {}),
        ...(input.pinnedTimeSeries?.length
          ? { series: input.pinnedTimeSeries.map((pin) => ({ ...pin })) }
          : {})
      }
    } : {})
  };
}
