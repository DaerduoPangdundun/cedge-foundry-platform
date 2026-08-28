import maplibregl from "maplibre-gl";
import { useEffect, type MutableRefObject, type RefObject } from "react";
import type { WorkshopRuntimeObject } from "../workshopTypes";
import type { WorkshopLocalMapLayerRuntime } from "../model/localMapRuntime";
import { workshopMapLayerColor, type WorkshopMapPoint } from "../model/mapRuntime";
import { appendWorkshopMapMarkerLabel } from "../model/workshopMapMarkerLabel";
import { reconcileWorkshopMapMarkerLabels } from "../model/workshopMapMarkerCollision";

export function useWorkshopMapMarkers(options: {
  activeObjectId?: string;
  advancedSelectionEnabled: boolean;
  experimentalLabelPlacement: boolean;
  layers: readonly WorkshopLocalMapLayerRuntime[];
  mapRef: RefObject<maplibregl.Map | null>;
  markersRef: MutableRefObject<maplibregl.Marker[]>;
  onLayerObjectSelect?: (
    layerId: string,
    objectId: string,
    objectTypeId: string,
    additive: boolean
  ) => void;
  onLayerObjectsSelect?: (layerId: string, records: WorkshopRuntimeObject[]) => void;
  points: readonly WorkshopMapPoint[];
  publishSelection: (records: WorkshopRuntimeObject[]) => void;
  recordsByKey: ReadonlyMap<string, WorkshopRuntimeObject>;
  selectedObjectKeys: ReadonlySet<string>;
  selectableObjectTypeId?: string;
  selectObject: (objectId: string, objectTypeId: string, additive: boolean) => void;
  zoomDurationMs: number;
}): void {
  useEffect(() => {
    const map = options.mapRef.current;
    if (!map) return;
    options.markersRef.current.forEach((marker) => marker.remove());
    options.markersRef.current = options.points.map((point) => {
      const markerButton = document.createElement("button");
      const localLayer = point.layerId
        ? options.layers.find((candidate) => candidate.id === point.layerId)
        : undefined;
      const selectable = localLayer
        ? !localLayer.locked
        : !options.selectableObjectTypeId || point.objectTypeId === options.selectableObjectTypeId;
      markerButton.type = "button";
      const selected = options.selectedObjectKeys.has(`${point.objectTypeId}:${point.objectId}`) || (localLayer
        ? localLayer.selectedObjectIds.has(point.objectId)
        : point.objectId === options.activeObjectId);
      markerButton.className = `workshop-map-marker${selected && selectable ? " is-active" : ""}${selectable ? "" : " is-context"}${(point.clusterCount ?? 0) > 1 ? " is-cluster" : ""}`;
      if (point.markerShape === "circle") markerButton.classList.add("is-circle");
      if (point.markerShape === "icon") markerButton.classList.add("is-icon");
      markerButton.dataset.objectTypeId = point.objectTypeId;
      if (point.layerId) markerButton.dataset.mapLayerId = point.layerId;
      markerButton.style.setProperty(
        "--workshop-map-marker-color",
        point.color ?? workshopMapLayerColor(point.objectTypeId)
      );
      if (point.size) markerButton.style.setProperty("--workshop-map-marker-size", `${point.size}px`);
      if (point.opacity !== undefined) markerButton.style.opacity = String(point.opacity);
      markerButton.style.setProperty("--workshop-map-marker-rotation", `${point.rotationDegrees ?? 0}deg`);
      const pointTitle = (point.clusterCount ?? 0) > 1 ? `${point.title} (${point.clusterCount})` : point.title;
      const markerTitle = point.tooltip ? `${pointTitle}\n${point.tooltip}` : pointTitle;
      markerButton.title = markerTitle;
      markerButton.setAttribute("aria-label", markerTitle);
      if ((point.clusterCount ?? 0) > 1) {
        markerButton.dataset.clusterCount = String(point.clusterCount);
        markerButton.textContent = String(point.clusterCount);
      } else if (point.markerShape === "icon") {
        markerButton.dataset.markerIcon = point.markerIcon ?? "map-marker";
        markerButton.textContent = workshopMapMarkerIconGlyph(point.markerIcon);
      }
      appendWorkshopMapMarkerLabel(markerButton, point.label);
      if (!selectable) markerButton.setAttribute("aria-disabled", "true");
      else markerButton.addEventListener("click", (event) => {
        event.stopPropagation();
        if ((point.clusterCount ?? 0) > 1 && point.clusterMembers?.length) {
          const members = point.clusterMembers.flatMap((member) => {
            const record = options.recordsByKey.get(`${member.objectTypeId}:${member.objectId}`);
            return record ? [record] : [];
          });
          if (options.advancedSelectionEnabled && (event.ctrlKey || event.metaKey || event.shiftKey)) {
            options.publishSelection(members);
            if (point.layerId) options.onLayerObjectsSelect?.(point.layerId, members);
          } else {
            map.easeTo({
              center: [point.position[0], point.position[1]],
              zoom: Math.min(map.getMaxZoom(), map.getZoom() + 2),
              duration: options.zoomDurationMs
            });
          }
          return;
        }
        const additive = options.advancedSelectionEnabled
          && (event.ctrlKey || event.metaKey || event.shiftKey);
        options.selectObject(point.objectId, point.objectTypeId, additive);
        if (point.layerId) {
          options.onLayerObjectSelect?.(
            point.layerId,
            point.objectId,
            point.objectTypeId,
            event.ctrlKey || event.metaKey || event.shiftKey
          );
        }
      });
      return new maplibregl.Marker({ element: markerButton, anchor: "bottom" })
        .setLngLat([point.position[0], point.position[1]])
        .addTo(map);
    });
    let placementFrame: number | undefined;
    const scheduleLabelPlacement = () => {
      if (placementFrame !== undefined) return;
      placementFrame = window.requestAnimationFrame(() => {
        placementFrame = undefined;
        reconcileWorkshopMapMarkerLabels(map.getContainer(), options.experimentalLabelPlacement);
      });
    };
    scheduleLabelPlacement();
    if (options.experimentalLabelPlacement) {
      map.on("render", scheduleLabelPlacement);
      map.on("resize", scheduleLabelPlacement);
    }
    return () => {
      if (options.experimentalLabelPlacement) {
        map.off("render", scheduleLabelPlacement);
        map.off("resize", scheduleLabelPlacement);
      }
      if (placementFrame !== undefined) window.cancelAnimationFrame(placementFrame);
      options.markersRef.current.forEach((marker) => marker.remove());
      options.markersRef.current = [];
    };
  }, [
    options.activeObjectId,
    options.advancedSelectionEnabled,
    options.experimentalLabelPlacement,
    options.layers,
    options.mapRef,
    options.markersRef,
    options.onLayerObjectSelect,
    options.onLayerObjectsSelect,
    options.points,
    options.publishSelection,
    options.recordsByKey,
    options.selectedObjectKeys,
    options.selectableObjectTypeId,
    options.selectObject,
    options.zoomDurationMs
  ]);
}

function workshopMapMarkerIconGlyph(icon: string | undefined): string {
  if (icon === "arrow-up") return "▲";
  if (icon === "circle") return "●";
  if (icon === "diamond") return "◆";
  if (icon === "ship") return "◆";
  if (icon === "star") return "★";
  return "●";
}
