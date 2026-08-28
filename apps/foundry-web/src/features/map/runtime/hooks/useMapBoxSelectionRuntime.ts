import maplibregl from "maplibre-gl";
import { useEffect, useRef, type MutableRefObject } from "react";
import type { MapAnnotation } from "../../model/annotations/mapAnnotations";
import { mapLayerRuntimeId } from "../../model/data/mapData";
import { mapHitSelection } from "../../model/selection/mapHitSelection";
import type {
  MapLayerState,
  MapLoadState,
  MapSelection
} from "../../model/shared/mapTypes";

export type UseMapBoxSelectionRuntimeOptions = {
  annotations: MapAnnotation[];
  layers: MapLayerState[];
  loadState: MapLoadState;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  onBoxSelect: (
    selections: MapSelection[],
    annotationIds: Set<string>,
    additive: boolean
  ) => void;
};

type ScreenPoint = { x: number; y: number };

const annotationLayerIds = [
  "map-tools-annotation-fill",
  "map-tools-annotation-line",
  "map-tools-annotation-point",
  "map-tools-annotation-text",
  "map-tools-annotation-measurement"
];

export function useMapBoxSelectionRuntime({
  annotations,
  layers,
  loadState,
  mapRef,
  onBoxSelect
}: UseMapBoxSelectionRuntimeOptions) {
  const annotationsRef = useRef(annotations);
  const layersRef = useRef(layers);
  const onBoxSelectRef = useRef(onBoxSelect);
  annotationsRef.current = annotations;
  layersRef.current = layers;
  onBoxSelectRef.current = onBoxSelect;

  useEffect(() => {
    const map = mapRef.current;
    if (!map || loadState !== "ready") return;
    const readyMap = map;
    const canvas = map.getCanvas();
    const container = map.getContainer();
    let start: ScreenPoint | null = null;
    let box: HTMLDivElement | null = null;

    map.boxZoom.disable();

    function removeBox() {
      box?.remove();
      box = null;
      canvas.style.cursor = "";
    }

    function screenPoint(event: MouseEvent): ScreenPoint {
      const bounds = container.getBoundingClientRect();
      return {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top
      };
    }

    function updateBox(end: ScreenPoint) {
      if (!start) return;
      if (!box) {
        box = document.createElement("div");
        box.className = "map-application__selection-box";
        container.appendChild(box);
      }
      box.style.left = `${Math.min(start.x, end.x)}px`;
      box.style.top = `${Math.min(start.y, end.y)}px`;
      box.style.width = `${Math.abs(end.x - start.x)}px`;
      box.style.height = `${Math.abs(end.y - start.y)}px`;
    }

    function finish(event: MouseEvent) {
      if (!start) return;
      event.preventDefault();
      event.stopPropagation();
      const end = screenPoint(event);
      const origin = start;
      const additive = event.ctrlKey || event.metaKey;
      start = null;
      window.removeEventListener("mousemove", move, true);
      window.removeEventListener("mouseup", finish, true);
      removeBox();

      if (Math.abs(end.x - origin.x) < 4 || Math.abs(end.y - origin.y) < 4) {
        return;
      }
      const selectableLayerIds = mapBoxSelectableLayerIds(
        readyMap,
        layersRef.current
      );
      if (!selectableLayerIds.length) {
        onBoxSelectRef.current([], new Set(), additive);
        return;
      }
      const features = readyMap.queryRenderedFeatures(
        [
          [Math.min(origin.x, end.x), Math.min(origin.y, end.y)],
          [Math.max(origin.x, end.x), Math.max(origin.y, end.y)]
        ],
        { layers: selectableLayerIds }
      );
      const selection = mapHitSelection(
        layersRef.current,
        annotationsRef.current,
        features
      );
      onBoxSelectRef.current(
        selection.objects,
        new Set(selection.annotations),
        additive
      );
    }

    function move(event: MouseEvent) {
      if (!start) return;
      event.preventDefault();
      event.stopPropagation();
      updateBox(screenPoint(event));
    }

    function begin(event: MouseEvent) {
      if (event.button !== 0 || !event.shiftKey) return;
      event.preventDefault();
      event.stopPropagation();
      start = screenPoint(event);
      canvas.style.cursor = "crosshair";
      window.addEventListener("mousemove", move, true);
      window.addEventListener("mouseup", finish, true);
    }

    canvas.addEventListener("mousedown", begin, true);
    return () => {
      canvas.removeEventListener("mousedown", begin, true);
      window.removeEventListener("mousemove", move, true);
      window.removeEventListener("mouseup", finish, true);
      removeBox();
      map.boxZoom.enable();
    };
  }, [loadState, mapRef]);
}

export function mapBoxSelectableLayerIds(
  map: Pick<maplibregl.Map, "getLayer" | "getStyle">,
  layers: readonly MapLayerState[]
): string[] {
  const selectableMapLayerIds = new Set(layers
    .filter((layer) => layer.visible && !layer.locked && layer.status === "ready")
    .map((layer) => layer.id));
  const layerIds = new Set<string>();
  for (const mapLayerId of selectableMapLayerIds) {
    const pointLayerId = mapLayerRuntimeId(mapLayerId, "points");
    if (map.getLayer(pointLayerId)) layerIds.add(pointLayerId);
  }
  for (const styleLayer of map.getStyle().layers ?? []) {
    const metadata = styleLayer.metadata;
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) continue;
    const values = metadata as Record<string, unknown>;
    const mapLayerId = typeof values.platformMapLayerId === "string"
      ? values.platformMapLayerId.trim()
      : "";
    if (
      !mapLayerId
      || !selectableMapLayerIds.has(mapLayerId)
      || !mapFeatureBoolean(values.platformObjectTile)
    ) continue;
    if (map.getLayer(styleLayer.id)) layerIds.add(styleLayer.id);
  }
  for (const annotationLayerId of annotationLayerIds) {
    if (map.getLayer(annotationLayerId)) layerIds.add(annotationLayerId);
  }
  return [...layerIds];
}

function mapFeatureBoolean(value: unknown): boolean {
  return value === true || value === "true" || value === 1 || value === "1";
}
