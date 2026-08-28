import maplibregl from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import {
  mapNavigationTargetPoints,
  type MapCoordinateMatch
} from "../../model/navigation/mapNavigation";
import type { MapAnnotation } from "../../model/annotations/mapAnnotations";
import type { MapLayerState, MapLoadState, MapSelection } from "../../model/shared/mapTypes";

export type UseMapNavigationRuntimeOptions = {
  annotations: MapAnnotation[];
  layers: MapLayerState[];
  loadState: MapLoadState;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  selectedAnnotations: MapAnnotation[];
  selections: MapSelection[];
};

export function useMapNavigationRuntime({
  annotations,
  layers,
  loadState,
  mapRef,
  selectedAnnotations,
  selections
}: UseMapNavigationRuntimeOptions) {
  const [coordinateMarker, setCoordinateMarker] = useState<MapCoordinateMatch | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const targetPoints = useMemo(
    () => mapNavigationTargetPoints(layers, selections, annotations, selectedAnnotations),
    [annotations, layers, selectedAnnotations, selections]
  );

  const fitTargetPoints = useCallback(() => {
    const map = mapRef.current;
    if (!map || loadState !== "ready" || !targetPoints.length) return false;
    if (targetPoints.length === 1) {
      map.easeTo({
        center: targetPoints[0],
        zoom: Math.max(map.getZoom(), 13),
        duration: 450
      });
      return true;
    }
    const bounds = new maplibregl.LngLatBounds();
    targetPoints.forEach((point) => bounds.extend(point));
    map.fitBounds(bounds, { padding: 90, maxZoom: 13, duration: 500 });
    return true;
  }, [loadState, mapRef, targetPoints]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "0"
        || event.altKey
        || event.ctrlKey
        || event.metaKey
        || event.shiftKey
        || isEditableTarget(event.target)
      ) {
        return;
      }
      if (fitTargetPoints()) event.preventDefault();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [fitTargetPoints]);

  useEffect(() => {
    markerRef.current?.remove();
    markerRef.current = null;
    const map = mapRef.current;
    if (!map || loadState !== "ready" || !coordinateMarker) return undefined;

    const element = document.createElement("div");
    element.className = "map-navigation-marker";
    const dot = document.createElement("span");
    dot.className = "map-navigation-marker__dot";
    element.append(dot);
    const marker = new maplibregl.Marker({ element, anchor: "center" })
      .setLngLat(coordinateMarker.coordinate)
      .addTo(map);
    markerRef.current = marker;
    return () => {
      marker.remove();
      if (markerRef.current === marker) markerRef.current = null;
    };
  }, [coordinateMarker, loadState, mapRef]);

  const focusCoordinate = useCallback((match: MapCoordinateMatch) => {
    setCoordinateMarker(match);
    const map = mapRef.current;
    if (!map || loadState !== "ready") return;
    map.easeTo({
      center: match.coordinate,
      zoom: Math.max(map.getZoom(), 14),
      duration: 500
    });
  }, [loadState, mapRef]);

  return {
    coordinateMarker,
    fitTargetPoints,
    focusCoordinate
  };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable
    || target.tagName === "INPUT"
    || target.tagName === "TEXTAREA"
    || target.tagName === "SELECT"
    || Boolean(target.closest("[role='dialog']"))
  );
}
