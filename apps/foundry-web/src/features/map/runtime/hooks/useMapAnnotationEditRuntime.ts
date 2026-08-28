import maplibregl from "maplibre-gl";
import { useEffect, type MutableRefObject } from "react";
import {
  mapAnnotationAnchor,
  translateMapAnnotation,
  updateMapAnnotationVertex,
  type MapAnnotation,
  type MapAnnotationOperationResult
} from "../../model/annotations/mapAnnotations";
import type { MapLoadState } from "../../model/shared/mapTypes";

export type MapAnnotationEditMode = "none" | "vertices" | "translate";

type UseMapAnnotationEditRuntimeOptions = {
  annotation: MapAnnotation | null;
  loadState: MapLoadState;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  mode: MapAnnotationEditMode;
  onResult: (result: MapAnnotationOperationResult) => void;
};

export function useMapAnnotationEditRuntime({
  annotation,
  loadState,
  mapRef,
  mode,
  onResult
}: UseMapAnnotationEditRuntimeOptions) {
  useEffect(() => {
    const map = mapRef.current;
    if (!map || loadState !== "ready" || !annotation || mode === "none") return;
    const markers: maplibregl.Marker[] = [];
    if (mode === "vertices") {
      annotation.coordinates.forEach((coordinate, index) => {
        const marker = createEditMarker("vertex", coordinate, map);
        marker.on("dragend", () => {
          const position = marker.getLngLat();
          onResult(updateMapAnnotationVertex(annotation, index, [position.lng, position.lat]));
        });
        markers.push(marker);
      });
    } else {
      const anchor = mapAnnotationAnchor(annotation);
      const marker = createEditMarker("translate", anchor, map);
      marker.on("dragend", () => {
        const position = marker.getLngLat();
        onResult(translateMapAnnotation(annotation, anchor, [position.lng, position.lat]));
      });
      markers.push(marker);
    }
    return () => markers.forEach((marker) => marker.remove());
  }, [annotation, loadState, mapRef, mode, onResult]);
}

function createEditMarker(
  kind: "vertex" | "translate",
  coordinate: [number, number],
  map: maplibregl.Map
): maplibregl.Marker {
  const element = document.createElement("button");
  element.className = `map-application__annotation-handle map-application__annotation-handle--${kind}`;
  element.type = "button";
  element.setAttribute("aria-label", kind === "vertex" ? "Edit vertex" : "Move annotation");
  return new maplibregl.Marker({ draggable: true, element })
    .setLngLat(coordinate)
    .addTo(map);
}
