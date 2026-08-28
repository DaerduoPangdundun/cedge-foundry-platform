import maplibregl from "maplibre-gl";
import { useEffect, type MutableRefObject } from "react";
import {
  mapDrawingAnchor,
  translateMapDrawing,
  updateMapDrawingVertex,
  type MapDrawingOperationResult
} from "../../model/tools/mapDrawingOperations";
import type { MapLoadState } from "../../model/shared/mapTypes";
import type { MapDrawing } from "../../model/tools/mapTools";
import type { MapAnnotationEditMode } from "./useMapAnnotationEditRuntime";

type UseMapDrawingEditRuntimeOptions = {
  drawing: MapDrawing | null;
  loadState: MapLoadState;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  mode: MapAnnotationEditMode;
  onResult: (result: MapDrawingOperationResult) => void;
};

export function useMapDrawingEditRuntime({
  drawing,
  loadState,
  mapRef,
  mode,
  onResult
}: UseMapDrawingEditRuntimeOptions) {
  useEffect(() => {
    const map = mapRef.current;
    if (!map || loadState !== "ready" || !drawing || mode === "none") return;
    const markers: maplibregl.Marker[] = [];
    if (mode === "vertices") {
      drawing.coordinates.forEach((coordinate, index) => {
        const marker = createShapeEditMarker("vertex", coordinate, map);
        marker.on("dragend", () => {
          const position = marker.getLngLat();
          onResult(updateMapDrawingVertex(drawing, index, [position.lng, position.lat]));
        });
        markers.push(marker);
      });
    } else {
      const anchor = mapDrawingAnchor(drawing);
      const marker = createShapeEditMarker("translate", anchor, map);
      marker.on("dragend", () => {
        const position = marker.getLngLat();
        onResult(translateMapDrawing(drawing, anchor, [position.lng, position.lat]));
      });
      markers.push(marker);
    }
    return () => markers.forEach((marker) => marker.remove());
  }, [drawing, loadState, mapRef, mode, onResult]);
}

function createShapeEditMarker(
  kind: "vertex" | "translate",
  coordinate: [number, number],
  map: maplibregl.Map
): maplibregl.Marker {
  const element = document.createElement("button");
  element.className = `map-application__annotation-handle map-application__annotation-handle--${kind}`;
  element.type = "button";
  element.setAttribute(
    "aria-label",
    kind === "vertex" ? "Edit shape vertex" : "Move shape"
  );
  return new maplibregl.Marker({ draggable: true, element })
    .setLngLat(coordinate)
    .addTo(map);
}
