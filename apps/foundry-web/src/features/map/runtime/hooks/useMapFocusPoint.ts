import type { PlatformObjectRecord } from "#shared/objects";
import maplibregl from "maplibre-gl";
import {
  useCallback,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction
} from "react";
import type { MapObjectPoint } from "../../model/data/mapData";
import { updateMapSelections } from "../../model/selection/mapSelection";
import type { MapSelection } from "../../model/shared/mapTypes";
import type { MapSelectionMenuPosition } from "../../components/selection/MapSelectionContextMenu";

export type MapFocusPoint = (
  point: MapObjectPoint,
  record?: PlatformObjectRecord,
  additive?: boolean,
  renderSource?: MapSelection["renderSource"],
  layerId?: string
) => void;

export function useMapFocusPoint(options: {
  clearAnnotationSelection: () => void;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  setSelectionMenuPosition: Dispatch<SetStateAction<MapSelectionMenuPosition | null>>;
  setSelections: Dispatch<SetStateAction<MapSelection[]>>;
}): MapFocusPoint {
  return useCallback((point, record, additive = false, renderSource, layerId) => {
    if (!additive) options.clearAnnotationSelection();
    options.setSelectionMenuPosition(null);
    const selection: MapSelection = {
      objectTypeId: point.objectTypeId,
      objectId: point.objectId,
      displayName: point.displayName,
      bindingId: point.bindingId,
      ...(layerId ? { layerId } : {}),
      point,
      ...(renderSource ? { renderSource } : {}),
      ...(record ? { record } : {})
    };
    options.setSelections((current) => updateMapSelections(current, selection, additive));
    options.mapRef.current?.easeTo({
      center: [point.longitude, point.latitude],
      zoom: Math.max(options.mapRef.current.getZoom(), 13),
      duration: 450
    });
  }, [
    options.clearAnnotationSelection,
    options.mapRef,
    options.setSelectionMenuPosition,
    options.setSelections
  ]);
}
