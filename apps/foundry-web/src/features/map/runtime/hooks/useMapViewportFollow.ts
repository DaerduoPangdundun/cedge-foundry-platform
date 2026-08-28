import maplibregl from "maplibre-gl";
import { useEffect, useRef, type MutableRefObject } from "react";
import type { MapLayerState, MapLoadState } from "../../model/shared/mapTypes";
import {
  mapViewportFollowPoints,
  type MapViewportFollowObject
} from "../../model/view/mapViewportFollow";

export function useMapViewportFollow({
  layers,
  loadState,
  mapRef,
  selectedTime,
  targets
}: {
  layers: readonly MapLayerState[];
  loadState: MapLoadState;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  selectedTime: number | null;
  targets?: readonly MapViewportFollowObject[];
}): void {
  const appliedKeyRef = useRef<string>();
  useEffect(() => {
    if (!targets?.length) {
      appliedKeyRef.current = undefined;
      return;
    }
    if (loadState !== "ready" || !mapRef.current) return;
    const points = mapViewportFollowPoints(layers, targets, selectedTime);
    if (!points.length) return;
    const key = JSON.stringify({ points, selectedTime, targets });
    if (key === appliedKeyRef.current) return;
    const bounds = new maplibregl.LngLatBounds();
    for (const point of points) bounds.extend(point);
    if (!bounds.isEmpty()) {
      mapRef.current.fitBounds(bounds, { padding: 120, maxZoom: 13, duration: 500 });
      appliedKeyRef.current = key;
    }
  }, [layers, loadState, mapRef, selectedTime, targets]);
}
