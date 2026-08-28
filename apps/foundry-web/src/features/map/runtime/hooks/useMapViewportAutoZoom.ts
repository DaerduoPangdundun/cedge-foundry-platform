import maplibregl from "maplibre-gl";
import { useEffect, useRef, type MutableRefObject } from "react";
import type { MapLayerState, MapLoadState } from "../../model/shared/mapTypes";
import {
  mapViewportAutoZoomPoints,
  mapViewportAutoZoomSignature,
  type MapViewportAutoZoomMode
} from "../../model/view/mapViewportAutoZoom";
import type { MapViewportFollowObject } from "../../model/view/mapViewportFollow";

export function useMapViewportAutoZoom({
  excludedPointKeys,
  layers,
  loadState,
  mapRef,
  mode,
  onlyWhenOutside = false,
  selectedTime,
  targets
}: {
  excludedPointKeys?: ReadonlySet<string>;
  layers: readonly MapLayerState[];
  loadState: MapLoadState;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  mode?: MapViewportAutoZoomMode;
  onlyWhenOutside?: boolean;
  selectedTime: number | null;
  targets?: readonly MapViewportFollowObject[];
}): void {
  const appliedKeyRef = useRef<string>();
  useEffect(() => {
    const effectiveMode = mode ?? "disabled";
    if (effectiveMode === "disabled") {
      appliedKeyRef.current = undefined;
      return;
    }
    if (loadState !== "ready" || !mapRef.current) return;
    const points = mapViewportAutoZoomPoints({
      excludedPointKeys,
      layers,
      mode: effectiveMode,
      selectedTime,
      targets
    });
    if (!points.length) {
      appliedKeyRef.current = undefined;
      return;
    }
    const evaluationKey = [
      effectiveMode,
      onlyWhenOutside ? "outside" : "always",
      selectedTime ?? "",
      mapViewportAutoZoomSignature(points)
    ].join("|");
    if (evaluationKey === appliedKeyRef.current) return;
    const map = mapRef.current;
    const viewport = map.getBounds();
    if (onlyWhenOutside && points.some(([longitude, latitude]) => viewport.contains([longitude, latitude]))) {
      appliedKeyRef.current = evaluationKey;
      return;
    }
    const bounds = new maplibregl.LngLatBounds();
    points.forEach((point) => bounds.extend(point));
    if (bounds.isEmpty()) return;
    if (points.length === 1) {
      map.easeTo({
        center: points[0],
        duration: 500
      });
    } else {
      map.fitBounds(bounds, { padding: 120, maxZoom: 13, duration: 500 });
    }
    appliedKeyRef.current = evaluationKey;
  }, [excludedPointKeys, layers, loadState, mapRef, mode, onlyWhenOutside, selectedTime, targets]);
}
