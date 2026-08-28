import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";
import { mapLayerColors, type MapLayerState, type MapLayerStyleUpdate, type MapSelection } from "../model/shared/mapTypes";
import { createMapLayerId, moveMapLayer } from "../model/layers/mapLayers";
import { normalizeMapEditedTileLoadingMethods } from "../model/layers/mapLoadingMethod";
import {
  invertMapSelection,
  mergeMapSelectionBatch,
  moveSelectionsToExistingLayer,
  moveSelectionsToNewLayer,
  removeSelectionsFromMapLayers,
  selectAllMapItems,
  selectAllMapItemsOfCurrentType,
  selectMapItemsIntersectingMixedSelection,
  selectMapLayerItems
} from "../model/selection/mapSelection";
import type { useMapToolsRuntime } from "../runtime/hooks/useMapToolsRuntime";
import type { MapSelectionMenuPosition } from "../components/selection/MapSelectionContextMenu";

type MapSelectionTools = Pick<
  ReturnType<typeof useMapToolsRuntime>,
  | "activeDrawing"
  | "invertAnnotationSelection"
  | "removeActiveDrawing"
  | "removeSelectedAnnotation"
  | "selectAllAnnotations"
  | "selectAnnotations"
  | "selectedAnnotations"
  | "setActiveTool"
  | "setDrawingShape"
>;

export type MapRemovalUndo = {
  count: number;
  dirty: boolean;
  layers: MapLayerState[];
  selections: MapSelection[];
};

type UseMapLayerSelectionActionsOptions = {
  dirty: boolean;
  filteredPointKeys: ReadonlySet<string>;
  layers: MapLayerState[];
  mapTools: MapSelectionTools;
  removeRuntimeLayer: (layerId: string) => void;
  selectionDrawingModeRef: { current: boolean };
  selections: MapSelection[];
  setActiveLeftPanel: Dispatch<SetStateAction<string>>;
  setDirty: Dispatch<SetStateAction<boolean>>;
  setLayers: Dispatch<SetStateAction<MapLayerState[]>>;
  setSelectionMenuPosition: Dispatch<SetStateAction<MapSelectionMenuPosition | null>>;
  setSelections: Dispatch<SetStateAction<MapSelection[]>>;
};

export function useMapLayerSelectionActions({
  dirty,
  filteredPointKeys,
  layers,
  mapTools,
  removeRuntimeLayer,
  selectionDrawingModeRef,
  selections,
  setActiveLeftPanel,
  setDirty,
  setLayers,
  setSelectionMenuPosition,
  setSelections
}: UseMapLayerSelectionActionsOptions) {
  const i18n = useI18n();
  const [removalUndo, setRemovalUndo] = useState<MapRemovalUndo | null>(null);

  function toggleLayer(layerId: string) {
    setLayers((current) => current.map((layer) => layer.id === layerId
      ? { ...layer, visible: !layer.visible }
      : layer));
    setDirty(true);
  }

  function toggleLayerLock(layerId: string) {
    setLayers((current) => current.map((layer) => layer.id === layerId
      ? { ...layer, locked: !layer.locked }
      : layer));
    setDirty(true);
  }

  function updateLayerColor(layerId: string, color: string) {
    setLayers((current) => current.map((layer) => layer.id === layerId
      ? { ...layer, color }
      : layer));
    setDirty(true);
  }

  function updateLayerStyle(layerId: string, update: MapLayerStyleUpdate) {
    setLayers((current) => current.map((layer) => {
      if (layer.id !== layerId) return layer;
      const patch = typeof update === "function" ? update(layer.style) : update;
      return normalizeMapEditedTileLoadingMethods({
        ...layer,
        style: { ...layer.style, ...patch }
      });
    }));
    setDirty(true);
  }

  function renameLayer(layerId: string, name: string) {
    const normalizedName = name.trim();
    if (!normalizedName) return;
    setLayers((current) => current.map((layer) => layer.id === layerId
      ? { ...layer, name: normalizedName }
      : layer));
    setDirty(true);
  }

  function moveLayer(sourceLayerId: string, targetLayerId: string) {
    setLayers((current) => moveMapLayer(current, sourceLayerId, targetLayerId));
    setDirty(true);
  }

  function removeLayer(layerId: string) {
    removeRuntimeLayer(layerId);
    setLayers((current) => current.filter((layer) => layer.id !== layerId));
    setSelections((current) => current.filter((selected) => layers.some(
      (layer) => layer.id !== layerId
        && layer.points.some((point) => (
          point.objectTypeId === selected.objectTypeId
          && point.objectId === selected.objectId
        ))
    )));
    setDirty(true);
  }

  function removeSelectedObjectsFromMap() {
    if (!selections.length) return;
    const count = new Set(selections.map(
      (selected) => `${selected.objectTypeId}:${selected.objectId}`
    )).size;
    setRemovalUndo({ layers, selections, dirty, count });
    setLayers((current) => removeSelectionsFromMapLayers(current, selections));
    setSelections([]);
    setDirty(true);
  }

  function undoSelectedObjectRemoval() {
    if (!removalUndo) return;
    setLayers(removalUndo.layers);
    setSelections(removalUndo.selections);
    setDirty(removalUndo.dirty);
    setRemovalUndo(null);
  }

  useEffect(() => {
    if (!removalUndo) return undefined;
    const timeout = window.setTimeout(() => setRemovalUndo(null), 6000);
    return () => window.clearTimeout(timeout);
  }, [removalUndo]);

  function selectAllVisibleMapItems() {
    setSelections(selectAllMapItems(layers, filteredPointKeys));
    mapTools.selectAllAnnotations();
  }

  function selectAllVisibleMapItemsOfCurrentType() {
    setSelections((current) => selectAllMapItemsOfCurrentType(layers, current, filteredPointKeys));
  }

  function invertVisibleMapSelection() {
    setSelections((current) => invertMapSelection(layers, current, filteredPointKeys));
    mapTools.invertAnnotationSelection();
  }

  function selectLayerMapItems(layerId: string) {
    setSelectionMenuPosition(null);
    setSelections(selectMapLayerItems(layers, layerId));
  }

  function selectItemsInBox(
    batch: MapSelection[],
    annotationIds: Set<string>,
    additive: boolean
  ) {
    setSelectionMenuPosition(null);
    setSelections((current) => mergeMapSelectionBatch(current, batch, additive));
    mapTools.selectAnnotations(annotationIds, additive);
  }

  function selectItemsIntersectingCurrentSelection() {
    setSelections((current) => selectMapItemsIntersectingMixedSelection(
      layers, current, mapTools.selectedAnnotations, filteredPointKeys
    ));
  }

  function beginDrawingSelection(shape: Parameters<typeof mapTools.setDrawingShape>[0]) {
    selectionDrawingModeRef.current = true;
    mapTools.setDrawingShape(shape);
  }

  function setStandardDrawingShape(shape: Parameters<typeof mapTools.setDrawingShape>[0]) {
    selectionDrawingModeRef.current = false;
    mapTools.setDrawingShape(shape);
  }

  function setMapTool(tool: Parameters<typeof mapTools.setActiveTool>[0]) {
    selectionDrawingModeRef.current = false;
    mapTools.setActiveTool(tool);
  }

  useEffect(() => {
    const handleSelectionShortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.isContentEditable
        || target?.tagName === "INPUT"
        || target?.tagName === "TEXTAREA"
        || target?.tagName === "SELECT"
      ) return;
      if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === "d") {
        event.preventDefault();
        setMapTool("draw");
        return;
      }
      if (
        !event.ctrlKey
        && !event.metaKey
        && !event.altKey
        && (event.key === "Delete" || event.key === "Backspace")
        && (selections.length || mapTools.selectedAnnotations.length || mapTools.activeDrawing)
      ) {
        event.preventDefault();
        if (mapTools.selectedAnnotations.length) mapTools.removeSelectedAnnotation();
        if (selections.length) removeSelectedObjectsFromMap();
        if (mapTools.activeDrawing) mapTools.removeActiveDrawing();
        return;
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "a") {
        event.preventDefault();
        selectAllVisibleMapItems();
      } else if (key === "i") {
        event.preventDefault();
        invertVisibleMapSelection();
      }
    };
    window.addEventListener("keydown", handleSelectionShortcut);
    return () => window.removeEventListener("keydown", handleSelectionShortcut);
  }, [layers, mapTools.activeDrawing, mapTools.selectedAnnotations.length, selections]);

  function moveSelectionToExistingLayer(targetLayerId: string) {
    if (!selections.length) return;
    setLayers((current) => moveSelectionsToExistingLayer(current, selections, targetLayerId));
    setSelectionMenuPosition(null);
    setActiveLeftPanel("layers");
    setDirty(true);
  }

  function moveSelectionToNewLayer() {
    const objectTypeId = selections[0]?.objectTypeId;
    if (!objectTypeId || selections.some((selected) => selected.objectTypeId !== objectTypeId)) return;
    const source = layers.find((layer) => layer.objectType.id === objectTypeId);
    if (!source) return;
    setLayers((current) => moveSelectionsToNewLayer(current, selections, {
      id: createMapLayerId(objectTypeId),
      name: i18n.t("map.selectionLayerName", { name: source.name }),
      color: mapLayerColors[current.length % mapLayerColors.length]!,
      style: { ...source.style }
    }));
    setSelectionMenuPosition(null);
    setActiveLeftPanel("layers");
    setDirty(true);
  }

  return {
    beginDrawingSelection,
    invertVisibleMapSelection,
    moveLayer,
    moveSelectionToExistingLayer,
    moveSelectionToNewLayer,
    removalUndo,
    removeLayer,
    removeSelectedObjectsFromMap,
    renameLayer,
    selectAllVisibleMapItems,
    selectAllVisibleMapItemsOfCurrentType,
    selectItemsInBox,
    selectItemsIntersectingCurrentSelection,
    selectLayerMapItems,
    setMapTool,
    setRemovalUndo,
    setStandardDrawingShape,
    toggleLayer,
    toggleLayerLock,
    undoSelectedObjectRemoval,
    updateLayerColor,
    updateLayerStyle
  };
}
