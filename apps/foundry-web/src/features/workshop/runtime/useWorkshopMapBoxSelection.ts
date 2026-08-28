import maplibregl from "maplibre-gl";
import { useEffect, useRef, type MutableRefObject } from "react";
import type { MapRenderedHit } from "../../map/model/selection/mapHitSelection";
import type { MapLayerState, MapSelection } from "../../map/model/shared/mapTypes";
import type { WorkshopMapPoint } from "../model/mapRuntime";
import { workshopTileHitSelections } from "../model/workshopTileSelection";
import type { WorkshopRuntimeObject } from "../workshopTypes";

type ScreenBox = { left: number; top: number; right: number; bottom: number };
type ScreenPoint = { x: number; y: number };
type ObjectFeature = { properties?: Record<string, unknown> | null };

const workshopGeoshapeLayerIds = [
  "workshop-local-map-geoshapes-fill",
  "workshop-local-map-geoshapes-line",
  "workshop-local-map-geoshapes-point"
] as const;

export function useWorkshopMapBoxSelection({
  enabled,
  loadState,
  mapRef,
  onSelect,
  onTileSelect,
  points,
  projectId,
  records,
  tileLayers = []
}: {
  enabled: boolean;
  loadState: "loading" | "ready" | "degraded";
  mapRef: MutableRefObject<maplibregl.Map | null>;
  onSelect: (records: WorkshopRuntimeObject[], additive: boolean) => void;
  onTileSelect?: (selections: MapSelection[], additive: boolean) => void;
  points: readonly WorkshopMapPoint[];
  projectId?: string;
  records: readonly WorkshopRuntimeObject[];
  tileLayers?: readonly MapLayerState[];
}): void {
  const onSelectRef = useRef(onSelect);
  const onTileSelectRef = useRef(onTileSelect);
  const pointsRef = useRef(points);
  const projectIdRef = useRef(projectId);
  const recordsRef = useRef(records);
  const tileLayersRef = useRef(tileLayers);
  onSelectRef.current = onSelect;
  onTileSelectRef.current = onTileSelect;
  pointsRef.current = points;
  projectIdRef.current = projectId;
  recordsRef.current = records;
  tileLayersRef.current = tileLayers;

  useEffect(() => {
    const map = mapRef.current;
    if (!enabled || loadState !== "ready" || !map) return undefined;
    const canvas = map.getCanvas();
    const container = map.getContainer();
    let start: ScreenPoint | null = null;
    let boxElement: HTMLDivElement | null = null;
    map.boxZoom.disable();

    const removeBox = () => {
      boxElement?.remove();
      boxElement = null;
      canvas.style.cursor = "";
    };
    const screenPoint = (event: MouseEvent): ScreenPoint => {
      const bounds = container.getBoundingClientRect();
      return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    };
    const selectionBox = (end: ScreenPoint): ScreenBox => ({
      left: Math.min(start!.x, end.x),
      top: Math.min(start!.y, end.y),
      right: Math.max(start!.x, end.x),
      bottom: Math.max(start!.y, end.y)
    });
    const move = (event: MouseEvent) => {
      if (!start) return;
      event.preventDefault();
      event.stopPropagation();
      const bounds = selectionBox(screenPoint(event));
      if (!boxElement) {
        boxElement = document.createElement("div");
        boxElement.className = "map-application__selection-box";
        container.appendChild(boxElement);
      }
      boxElement.style.left = `${bounds.left}px`;
      boxElement.style.top = `${bounds.top}px`;
      boxElement.style.width = `${bounds.right - bounds.left}px`;
      boxElement.style.height = `${bounds.bottom - bounds.top}px`;
    };
    const finish = (event: MouseEvent) => {
      if (!start) return;
      event.preventDefault();
      event.stopPropagation();
      const bounds = selectionBox(screenPoint(event));
      start = null;
      window.removeEventListener("mousemove", move, true);
      window.removeEventListener("mouseup", finish, true);
      removeBox();
      if (bounds.right - bounds.left < 4 || bounds.bottom - bounds.top < 4) return;
      const layerIds = [...new Set([
        ...workshopGeoshapeLayerIds.filter((layerId) => map.getLayer(layerId)),
        ...workshopMapBoxTileLayerIds(map, tileLayersRef.current)
      ])];
      const features = layerIds.length
        ? map.queryRenderedFeatures(
            [[bounds.left, bounds.top], [bounds.right, bounds.bottom]],
            { layers: layerIds }
          ) as ObjectFeature[]
        : [];
      const localRecords = workshopMapBoxSelectedRecords({
        bounds,
        features,
        points: pointsRef.current,
        project: (longitude, latitude) => map.project([longitude, latitude]),
        records: recordsRef.current
      });
      const additive = Boolean(event.ctrlKey || event.metaKey);
      onSelectRef.current(localRecords, additive);
      onTileSelectRef.current?.(workshopTileHitSelections(
        [...tileLayersRef.current],
        features as MapRenderedHit[],
        projectIdRef.current
      ), additive || localRecords.length > 0);
    };
    const begin = (event: MouseEvent) => {
      if (event.button !== 0 || !event.shiftKey) return;
      event.preventDefault();
      event.stopPropagation();
      start = screenPoint(event);
      canvas.style.cursor = "crosshair";
      window.addEventListener("mousemove", move, true);
      window.addEventListener("mouseup", finish, true);
    };
    canvas.addEventListener("mousedown", begin, true);
    return () => {
      canvas.removeEventListener("mousedown", begin, true);
      window.removeEventListener("mousemove", move, true);
      window.removeEventListener("mouseup", finish, true);
      removeBox();
      map.boxZoom.enable();
    };
  }, [enabled, loadState, mapRef]);
}

export function workshopMapBoxTileLayerIds(
  map: Pick<maplibregl.Map, "getLayer" | "getStyle">,
  layers: readonly MapLayerState[]
): string[] {
  const eligibleLayerIds = new Set(layers
    .filter((layer) => layer.visible && !layer.locked && layer.status === "ready")
    .map((layer) => layer.id));
  return (map.getStyle().layers ?? []).flatMap((styleLayer) => {
    const metadata = styleLayer.metadata;
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return [];
    const values = metadata as Record<string, unknown>;
    const layerId = text(values.platformMapLayerId);
    return layerId
      && eligibleLayerIds.has(layerId)
      && featureBoolean(values.platformObjectTile)
      && map.getLayer(styleLayer.id)
      ? [styleLayer.id]
      : [];
  });
}

export function workshopMapBoxSelectedRecords({
  bounds,
  features,
  points,
  project,
  records
}: {
  bounds: ScreenBox;
  features: readonly ObjectFeature[];
  points: readonly WorkshopMapPoint[];
  project: (longitude: number, latitude: number) => ScreenPoint;
  records: readonly WorkshopRuntimeObject[];
}): WorkshopRuntimeObject[] {
  const recordByKey = new Map(records.map((record) => [
    objectKey(record.objectTypeId, record.id),
    record
  ]));
  const selectedKeys = new Set<string>();
  for (const point of points) {
    if (point.locked) continue;
    const projected = project(point.position[0], point.position[1]);
    if (pointInBox(projected, bounds)) {
      selectedKeys.add(objectKey(point.objectTypeId, point.objectId));
    }
  }
  for (const feature of features) {
    const objectId = text(feature.properties?.objectId);
    const objectTypeId = text(feature.properties?.objectTypeId);
    if (objectId && objectTypeId) selectedKeys.add(objectKey(objectTypeId, objectId));
  }
  return [...selectedKeys].flatMap((key) => {
    const record = recordByKey.get(key);
    return record ? [record] : [];
  });
}

function pointInBox(point: ScreenPoint, bounds: ScreenBox): boolean {
  return point.x >= bounds.left
    && point.x <= bounds.right
    && point.y >= bounds.top
    && point.y <= bounds.bottom;
}

function objectKey(objectTypeId: string, objectId: string): string {
  return `${objectTypeId}\u0000${objectId}`;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function featureBoolean(value: unknown): boolean {
  return value === true || value === "true" || value === 1 || value === "1";
}
