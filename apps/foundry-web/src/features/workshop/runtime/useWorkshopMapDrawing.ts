import type {
  WorkshopMapDrawShape,
  WorkshopMapDrawingConfiguration
} from "#shared/workshop";
import type maplibregl from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import {
  MAP_USER_SETTINGS_STORAGE_KEY,
  parseMapUserSettings,
  type MapDistanceUnits
} from "../../map/model/settings/mapUserSettings";
import { loadMapControlPanelSettings } from "../../map/runtime/services/mapPlatformService";
import {
  workshopMapDrawnShape,
  workshopMapDrawnShapesFromOutput,
  workshopMapShapeAfterVertexMove,
  workshopMapShapeBuffered,
  workshopMapShapeEditVerticesGeoJson,
  workshopMapShapeOutput,
  workshopMapShapeWithAntimeridianSplit,
  workshopMapShapeTranslated,
  workshopMapShapesAfterCompletion,
  workshopMapShapesAfterOperation,
  workshopMapShapesRenderGeoJson,
  type WorkshopMapCoordinate,
  type WorkshopMapDrawnShape
} from "../model/localMapDrawing";
import {
  workshopMapMeasurementGeoJson,
  workshopMapShapeMeasurements
} from "../model/localMapMeasurements";

const SOURCE_ID = "workshop-local-map-drawn-shapes";
const FILL_LAYER_ID = `${SOURCE_ID}-fill`;
const LINE_LAYER_ID = `${SOURCE_ID}-line`;
const POINT_LAYER_ID = `${SOURCE_ID}-point`;
const MEASUREMENT_SOURCE_ID = `${SOURCE_ID}-measurements`;
const MEASUREMENT_LAYER_ID = `${MEASUREMENT_SOURCE_ID}-labels`;
const EDIT_SOURCE_ID = `${SOURCE_ID}-edit-vertices`;
const EDIT_LAYER_ID = `${EDIT_SOURCE_ID}-points`;
const DRAW_LAYER_IDS = [FILL_LAYER_ID, LINE_LAYER_ID, POINT_LAYER_ID];
const DEFAULT_DRAW_SHAPES: WorkshopMapDrawShape[] = [
  "point",
  "line",
  "polygon",
  "rectangle",
  "circle"
];

export interface WorkshopMapDrawingRuntime {
  activeShape: WorkshopMapDrawShape | null;
  allowedShapes: WorkshopMapDrawShape[];
  draftPointCount: number;
  editingShapeId: string | null;
  editingEnabled: boolean;
  modifyMode: "points" | "translate" | null;
  distanceUnits: MapDistanceUnits;
  selectedShapeId: string | null;
  shapes: WorkshopMapDrawnShape[];
  begin: (shape: WorkshopMapDrawShape) => void;
  cancel: () => void;
  clear: () => void;
  finish: () => void;
  startEditing: () => void;
  startTranslating: () => void;
  stopEditing: () => void;
  bufferSelected: (distance: number) => boolean;
  replaceSelected: () => void;
  select: (shapeId: string | null) => void;
  shapeSelectionEnabled: boolean;
  selectIntersecting: () => void;
  spatialSearchEnabled: boolean;
  searchWithin: () => void;
  trackBreadcrumbFilterActive: boolean;
  trackBreadcrumbFilterEnabled: boolean;
  filterTrackBreadcrumbs: () => void;
  completeOperation: () => void;
}

export function useWorkshopMapDrawing({
  configuration,
  initialSelectedShapeOutput,
  initialShapesOutput,
  mapRef,
  mapState,
  onDrawnShapeChange,
  onSearchWithin,
  onSelectIntersecting,
  onFilterTrackBreadcrumbs,
  trackBreadcrumbFilterActive = false,
  onSelectedShapeOutputChange,
  onShapesOutputChange
}: {
  configuration: WorkshopMapDrawingConfiguration | undefined;
  initialSelectedShapeOutput?: string;
  initialShapesOutput?: string;
  mapRef: RefObject<maplibregl.Map | null>;
  mapState: "loading" | "ready" | "unsupported" | "error";
  onDrawnShapeChange?: () => void;
  onSearchWithin?: (shape: WorkshopMapDrawnShape) => void;
  onSelectIntersecting?: (shape: WorkshopMapDrawnShape) => void;
  onFilterTrackBreadcrumbs?: (shape: WorkshopMapDrawnShape) => void;
  trackBreadcrumbFilterActive?: boolean;
  onSelectedShapeOutputChange?: (value: string) => void;
  onShapesOutputChange?: (value: string) => void;
}): WorkshopMapDrawingRuntime | null {
  const outputType = configuration?.outputType ?? "geojson_feature";
  const color = configuration?.color ?? "#137cbd";
  const opacity = configuration?.opacity ?? 0.25;
  const allowedShapes = configuration?.shapes?.length
    ? configuration.shapes
    : DEFAULT_DRAW_SHAPES;
  const [shapes, setShapes] = useState<WorkshopMapDrawnShape[]>(() => (
    workshopMapDrawnShapesFromOutput(initialShapesOutput, outputType, color, opacity)
  ));
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [activeShape, setActiveShape] = useState<WorkshopMapDrawShape | null>(null);
  const [draftCoordinates, setDraftCoordinates] = useState<WorkshopMapCoordinate[]>([]);
  const [editingShapeId, setEditingShapeId] = useState<string | null>(null);
  const [modifyMode, setModifyMode] = useState<"points" | "translate" | null>(null);
  const measurementUnits = useWorkshopMapMeasurementUnits(
    configuration?.measurements?.enabled === true
  );
  const nextShapeSequenceRef = useRef(shapes.length + 1);
  const lastEmittedShapesRef = useRef<string | undefined>(undefined);
  const lastEmittedSelectedRef = useRef<string | undefined>(undefined);
  const lastReceivedShapesRef = useRef(initialShapesOutput);
  const lastReceivedSelectedRef = useRef(initialSelectedShapeOutput);
  const configurationRef = useRef(configuration);
  configurationRef.current = configuration;
  const shapesRef = useRef(shapes);
  shapesRef.current = shapes;
  const activeShapeRef = useRef(activeShape);
  activeShapeRef.current = activeShape;
  const draftCoordinatesRef = useRef(draftCoordinates);
  draftCoordinatesRef.current = draftCoordinates;
  const editingShapeIdRef = useRef(editingShapeId);
  editingShapeIdRef.current = editingShapeId;
  const modifyModeRef = useRef(modifyMode);
  modifyModeRef.current = modifyMode;
  const vertexDragRef = useRef<{ shapeId: string; vertexKey: string } | null>(null);
  const translationDragRef = useRef<{
    shapeId: string;
    from: WorkshopMapCoordinate;
    original: WorkshopMapDrawnShape;
  } | null>(null);
  const onDrawnShapeChangeRef = useRef(onDrawnShapeChange);
  onDrawnShapeChangeRef.current = onDrawnShapeChange;

  const shapesOutput = useMemo(
    () => workshopMapShapeOutput(shapes, outputType),
    [outputType, shapes]
  );
  const selectedShape = selectedShapeId
    ? shapes.find((shape) => shape.id === selectedShapeId)
    : undefined;
  const selectedShapeOutput = useMemo(
    () => workshopMapShapeOutput(selectedShape ? [selectedShape] : [], outputType),
    [outputType, selectedShape]
  );
  const measurements = useMemo(() => workshopMapShapeMeasurements(
    shapes,
    configuration?.measurements,
    measurementUnits
  ), [configuration?.measurements, measurementUnits, shapes]);
  useEffect(() => {
    if (
      configuration?.shapeEditingEnabled === true
      && editingShapeId
      && shapes.some((shape) => shape.id === editingShapeId)
    ) return;
    if (editingShapeId) {
      setEditingShapeId(null);
      setModifyMode(null);
    }
  }, [configuration?.shapeEditingEnabled, editingShapeId, shapes]);
  const selectIntersecting = useCallback(() => {
    if (configurationRef.current?.shapeBasedSelectionEnabled !== true || !selectedShape) return;
    onSelectIntersecting?.(selectedShape);
    if (configurationRef.current?.clearShapesAfterOperation === true) {
      setShapes((existing) => workshopMapShapesAfterOperation(existing, true));
      setSelectedShapeId(null);
      setDraftCoordinates([]);
      onDrawnShapeChangeRef.current?.();
    }
  }, [onDrawnShapeChange, onSelectIntersecting, selectedShape]);
  const completeOperation = useCallback(() => {
    if (configurationRef.current?.clearShapesAfterOperation !== true) return;
    setShapes((existing) => workshopMapShapesAfterOperation(existing, true));
    setSelectedShapeId(null);
    setEditingShapeId(null);
    setModifyMode(null);
    setDraftCoordinates([]);
    onDrawnShapeChangeRef.current?.();
  }, []);
  const searchWithin = useCallback(() => {
    if (
      configurationRef.current?.geospatialObjectSearchEnabled !== true
      && configurationRef.current?.trackSearchEnabled !== true
      || !selectedShape
    ) return;
    onSearchWithin?.(selectedShape);
  }, [onSearchWithin, selectedShape]);
  const filterTrackBreadcrumbs = useCallback(() => {
    if (
      configurationRef.current?.trackBreadcrumbFilterEnabled !== true
      || !selectedShape
    ) return;
    onFilterTrackBreadcrumbs?.(selectedShape);
  }, [onFilterTrackBreadcrumbs, selectedShape]);

  const completeShape = useCallback((
    kind: WorkshopMapDrawShape,
    coordinates: readonly WorkshopMapCoordinate[]
  ) => {
    const current = configurationRef.current;
    const drawnShape = workshopMapDrawnShape({
      id: `shape-${nextShapeSequenceRef.current++}`,
      kind,
      coordinates,
      color: current?.color ?? "#137cbd",
      opacity: current?.opacity ?? 0.25
    });
    if (!drawnShape) return;
    const shape = workshopMapShapeWithAntimeridianSplit(
      drawnShape,
      current?.splitOnAntimeridian === true
    );
    setShapes((existing) => workshopMapShapesAfterCompletion(
      existing,
      shape,
      current?.singleDrawMode === true
    ));
    setSelectedShapeId(shape.id);
    setDraftCoordinates([]);
    if (current?.singleDrawMode) setActiveShape(null);
    onDrawnShapeChange?.();
  }, [onDrawnShapeChange]);
  const completeShapeRef = useRef(completeShape);
  completeShapeRef.current = completeShape;

  useEffect(() => {
    if (!configuration?.enabled || mapState !== "ready") return undefined;
    const map = mapRef.current;
    if (!map) return undefined;
    const handleClick = (event: maplibregl.MapMouseEvent) => {
      if (vertexDragRef.current || translationDragRef.current) return;
      const currentShape = activeShapeRef.current;
      if (!currentShape) {
        const selected = map.queryRenderedFeatures(event.point, {
          layers: DRAW_LAYER_IDS.filter((layerId) => Boolean(map.getLayer(layerId)))
        })[0]?.properties?.id;
        setSelectedShapeId(typeof selected === "string" ? selected : null);
        return;
      }
      const coordinate: WorkshopMapCoordinate = [event.lngLat.lng, event.lngLat.lat];
      const next = [...draftCoordinatesRef.current, coordinate];
      setDraftCoordinates(next);
      if (currentShape === "point") completeShapeRef.current(currentShape, next);
      if (
        (currentShape === "rectangle" || currentShape === "circle")
        && next.length >= 2
      ) completeShapeRef.current(currentShape, next);
    };
    const handleMouseDown = (event: maplibregl.MapMouseEvent) => {
      const shapeId = editingShapeIdRef.current;
      if (!shapeId || configurationRef.current?.shapeEditingEnabled !== true) return;
      if (modifyModeRef.current === "translate") {
        const selected = map.queryRenderedFeatures(event.point, {
          layers: DRAW_LAYER_IDS.filter((layerId) => Boolean(map.getLayer(layerId)))
        }).some((feature) => feature.properties?.id === shapeId);
        const original = shapesRef.current.find((shape) => shape.id === shapeId);
        if (!selected || !original) return;
        translationDragRef.current = {
          shapeId,
          from: [event.lngLat.lng, event.lngLat.lat],
          original
        };
        map.dragPan.disable();
        map.getCanvas().style.cursor = "grabbing";
        event.preventDefault();
        return;
      }
      if (modifyModeRef.current !== "points") return;
      const feature = map.queryRenderedFeatures(event.point, {
        layers: map.getLayer(EDIT_LAYER_ID) ? [EDIT_LAYER_ID] : []
      })[0];
      const vertexKey = feature?.properties?.vertexKey;
      if (typeof vertexKey !== "string") return;
      vertexDragRef.current = { shapeId, vertexKey };
      map.dragPan.disable();
      map.getCanvas().style.cursor = "grabbing";
      event.preventDefault();
    };
    const handleMouseMove = (event: maplibregl.MapMouseEvent) => {
      const translation = translationDragRef.current;
      if (translation) {
        const translated = workshopMapShapeTranslated(
          translation.original,
          translation.from,
          [event.lngLat.lng, event.lngLat.lat]
        );
        if (translated) {
          setShapes((existing) => existing.map((shape) => (
            shape.id === translation.shapeId ? translated : shape
          )));
        }
        return;
      }
      const drag = vertexDragRef.current;
      if (!drag) return;
      const coordinate: WorkshopMapCoordinate = [event.lngLat.lng, event.lngLat.lat];
      setShapes((existing) => existing.map((shape) => (
        shape.id === drag.shapeId
          ? workshopMapShapeAfterVertexMove(shape, drag.vertexKey, coordinate)
          : shape
      )));
    };
    const handleMouseUp = () => {
      const translation = translationDragRef.current;
      const drag = vertexDragRef.current ?? (translation
        ? { shapeId: translation.shapeId, vertexKey: "" }
        : null);
      if (!drag) return;
      vertexDragRef.current = null;
      translationDragRef.current = null;
      map.dragPan.enable();
      map.getCanvas().style.cursor = "";
      if (configurationRef.current?.splitOnAntimeridian === true) {
        setShapes((existing) => existing.map((shape) => (
          shape.id === drag.shapeId
            ? workshopMapShapeWithAntimeridianSplit(shape, true)
            : shape
        )));
      }
      onDrawnShapeChangeRef.current?.();
    };
    map.on("click", handleClick);
    map.on("mousedown", handleMouseDown);
    map.on("mousemove", handleMouseMove);
    map.on("mouseup", handleMouseUp);
    return () => {
      map.off("click", handleClick);
      map.off("mousedown", handleMouseDown);
      map.off("mousemove", handleMouseMove);
      map.off("mouseup", handleMouseUp);
      if (vertexDragRef.current || translationDragRef.current) {
        vertexDragRef.current = null;
        translationDragRef.current = null;
        map.dragPan.enable();
        map.getCanvas().style.cursor = "";
      }
    };
  }, [configuration?.enabled, mapRef, mapState]);

  useEffect(() => {
    if (mapState !== "ready") return;
    const map = mapRef.current;
    if (!map) return;
    const render = () => {
      if (!map.isStyleLoaded()) return;
      const data = workshopMapShapesRenderGeoJson(shapes);
      const source = map.getSource(SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (source) {
        source.setData(data as never);
      } else {
        map.addSource(SOURCE_ID, { type: "geojson", data: data as never });
        map.addLayer({
          id: FILL_LAYER_ID,
          type: "fill",
          source: SOURCE_ID,
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: {
            "fill-color": ["get", "color"],
            "fill-opacity": ["get", "opacity"]
          }
        });
        map.addLayer({
          id: LINE_LAYER_ID,
          type: "line",
          source: SOURCE_ID,
          filter: [
            "any",
            ["==", ["geometry-type"], "LineString"],
            ["==", ["geometry-type"], "Polygon"]
          ],
          paint: {
            "line-color": ["get", "color"],
            "line-width": 2.5
          }
        });
        map.addLayer({
          id: POINT_LAYER_ID,
          type: "circle",
          source: SOURCE_ID,
          filter: ["==", ["geometry-type"], "Point"],
          paint: {
            "circle-color": ["get", "color"],
            "circle-radius": 7,
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 2
          }
        });
      }
      const measurementData = workshopMapMeasurementGeoJson(measurements);
      const measurementSource = map.getSource(
        MEASUREMENT_SOURCE_ID
      ) as maplibregl.GeoJSONSource | undefined;
      if (measurementSource) {
        measurementSource.setData(measurementData as never);
      } else {
        map.addSource(MEASUREMENT_SOURCE_ID, {
          type: "geojson",
          data: measurementData as never
        });
        map.addLayer({
          id: MEASUREMENT_LAYER_ID,
          type: "symbol",
          source: MEASUREMENT_SOURCE_ID,
          layout: {
            "text-field": ["get", "label"],
            "text-size": 11,
            "text-allow-overlap": true,
            "text-ignore-placement": true
          },
          paint: {
            "text-color": "#182026",
            "text-halo-color": "#ffffff",
            "text-halo-width": 1.5
          }
        });
      }
      const editData = workshopMapShapeEditVerticesGeoJson(
        modifyMode === "points"
          ? shapes.find((shape) => shape.id === editingShapeId)
          : undefined
      );
      const editSource = map.getSource(EDIT_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (editSource) {
        editSource.setData(editData as never);
      } else {
        map.addSource(EDIT_SOURCE_ID, { type: "geojson", data: editData as never });
        map.addLayer({
          id: EDIT_LAYER_ID,
          type: "circle",
          source: EDIT_SOURCE_ID,
          paint: {
            "circle-color": "#ffffff",
            "circle-radius": 6,
            "circle-stroke-color": "#137cbd",
            "circle-stroke-width": 2
          }
        });
      }
    };
    render();
    map.on("style.load", render);
    return () => {
      map.off("style.load", render);
    };
  }, [editingShapeId, mapRef, mapState, measurements, modifyMode, shapes]);

  useEffect(() => {
    if (initialShapesOutput === lastReceivedShapesRef.current) return;
    lastReceivedShapesRef.current = initialShapesOutput;
    if (initialShapesOutput === lastEmittedShapesRef.current) return;
    const next = workshopMapDrawnShapesFromOutput(
      initialShapesOutput,
      outputType,
      color,
      opacity
    );
    if (workshopMapShapeOutput(next, outputType) !== shapesOutput) setShapes(next);
  }, [color, initialShapesOutput, opacity, outputType, shapesOutput]);

  useEffect(() => {
    if (initialSelectedShapeOutput === lastReceivedSelectedRef.current) return;
    lastReceivedSelectedRef.current = initialSelectedShapeOutput;
    if (initialSelectedShapeOutput === lastEmittedSelectedRef.current) return;
    const next = workshopMapDrawnShapesFromOutput(
      initialSelectedShapeOutput,
      outputType,
      color,
      opacity
    )[0];
    setSelectedShapeId(next?.id && shapes.some((shape) => shape.id === next.id)
      ? next.id
      : null);
  }, [color, initialSelectedShapeOutput, opacity, outputType, shapes]);

  useEffect(() => {
    if (!onShapesOutputChange || shapesOutput === lastEmittedShapesRef.current) return;
    lastEmittedShapesRef.current = shapesOutput;
    onShapesOutputChange(shapesOutput);
  }, [onShapesOutputChange, shapesOutput]);

  useEffect(() => {
    if (
      !onSelectedShapeOutputChange
      || selectedShapeOutput === lastEmittedSelectedRef.current
    ) return;
    lastEmittedSelectedRef.current = selectedShapeOutput;
    onSelectedShapeOutputChange(selectedShapeOutput);
  }, [onSelectedShapeOutputChange, selectedShapeOutput]);

  if (!configuration?.enabled) return null;
  return {
    activeShape,
    allowedShapes,
    draftPointCount: draftCoordinates.length,
    editingShapeId,
    editingEnabled: configuration.shapeEditingEnabled === true,
    modifyMode,
    distanceUnits: measurementUnits,
    selectedShapeId,
    shapes,
    begin: (shape) => {
      if (!allowedShapes.includes(shape)) return;
      setActiveShape(shape);
      setDraftCoordinates([]);
      setEditingShapeId(null);
      setModifyMode(null);
    },
    cancel: () => {
      setActiveShape(null);
      setDraftCoordinates([]);
    },
    clear: () => {
      if (!shapes.length) return;
      setShapes((existing) => workshopMapShapesAfterOperation(existing, true));
      setSelectedShapeId(null);
      setEditingShapeId(null);
      setModifyMode(null);
      setDraftCoordinates([]);
      onDrawnShapeChange?.();
    },
    finish: () => {
      if (!activeShape) return;
      completeShape(activeShape, draftCoordinates);
    },
    startEditing: () => {
      if (configuration.shapeEditingEnabled !== true || !selectedShapeId) return;
      setActiveShape(null);
      setDraftCoordinates([]);
      setEditingShapeId(selectedShapeId);
      setModifyMode("points");
    },
    startTranslating: () => {
      if (configuration.shapeEditingEnabled !== true || !selectedShapeId) return;
      setActiveShape(null);
      setDraftCoordinates([]);
      setEditingShapeId(selectedShapeId);
      setModifyMode("translate");
    },
    stopEditing: () => {
      setEditingShapeId(null);
      setModifyMode(null);
    },
    bufferSelected: (distance) => {
      if (configuration.shapeEditingEnabled !== true || !selectedShapeId) return false;
      const selected = shapes.find((shape) => shape.id === selectedShapeId);
      if (!selected) return false;
      const buffered = workshopMapShapeBuffered(selected, distance, measurementUnits);
      if (!buffered) return false;
      const next = workshopMapShapeWithAntimeridianSplit(
        buffered,
        configuration.splitOnAntimeridian === true
      );
      setShapes((existing) => existing.map((shape) => (
        shape.id === selectedShapeId ? next : shape
      )));
      setEditingShapeId(selectedShapeId);
      setModifyMode("points");
      onDrawnShapeChange?.();
      return true;
    },
    replaceSelected: () => {
      if (configuration.shapeEditingEnabled !== true || !selectedShapeId) return;
      const selected = shapes.find((shape) => shape.id === selectedShapeId);
      if (!selected) return;
      setShapes((existing) => existing.filter((shape) => shape.id !== selectedShapeId));
      setSelectedShapeId(null);
      setEditingShapeId(null);
      setModifyMode(null);
      setActiveShape(selected.kind);
      setDraftCoordinates([]);
      onDrawnShapeChange?.();
    },
    select: (shapeId) => {
      setSelectedShapeId(shapeId);
      if (shapeId !== editingShapeId) {
        setEditingShapeId(null);
        setModifyMode(null);
      }
    },
    shapeSelectionEnabled: configuration.shapeBasedSelectionEnabled === true
      && Boolean(onSelectIntersecting),
    selectIntersecting,
    spatialSearchEnabled: (
      configuration.geospatialObjectSearchEnabled === true
      || configuration.trackSearchEnabled === true
    )
      && Boolean(onSearchWithin),
    searchWithin,
    trackBreadcrumbFilterActive,
    trackBreadcrumbFilterEnabled: configuration.trackBreadcrumbFilterEnabled === true
      && Boolean(onFilterTrackBreadcrumbs),
    filterTrackBreadcrumbs,
    completeOperation
  };
}

function useWorkshopMapMeasurementUnits(
  enabled: boolean
): MapDistanceUnits {
  const storedSettings = typeof window === "undefined"
    ? null
    : window.localStorage.getItem(MAP_USER_SETTINGS_STORAGE_KEY);
  const [units, setUnits] = useState<MapDistanceUnits>(() => (
    parseMapUserSettings(storedSettings).units
  ));

  useEffect(() => {
    if (!enabled || storedSettings) return undefined;
    const controller = new AbortController();
    loadMapControlPanelSettings(controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        setUnits((response.effective ?? response.settings).defaultUnitSystem);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [enabled, storedSettings]);

  return units;
}
