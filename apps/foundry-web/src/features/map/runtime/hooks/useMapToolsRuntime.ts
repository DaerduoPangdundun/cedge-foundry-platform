import maplibregl from "maplibre-gl";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject
} from "react";
import {
  mapDistanceLabel,
  mapDrawingGeometry,
  mapPathDistanceKm,
  validDrawingCoordinates,
  type MapCoordinate,
  type MapDrawing,
  type MapDrawingShape,
  type MapToolMode
} from "../../model/tools/mapTools";
import type { MapLoadState } from "../../model/shared/mapTypes";
import type { MapSelection } from "../../model/shared/mapTypes";
import type { MapDistanceUnits } from "../../model/settings/mapUserSettings";
import {
  mapCaptureFileName,
  supportsMapClipboardExport,
  type MapCaptureResult,
  type MapCaptureTarget
} from "../../model/capture/mapCapture";
import { mapShapeDrawingFromSelection } from "../../model/tools/mapShapeFromSelection";
import {
  bufferMapDrawing,
  replaceMapDrawingGeometry,
  type MapDrawingOperationResult
} from "../../model/tools/mapDrawingOperations";
import {
  DEFAULT_MAP_ANNOTATION_STYLE,
  bufferMapAnnotation,
  mapAnnotationDrawingShape,
  mapAnnotationGeometry,
  mapAnnotationLayers,
  mapAnnotationStyle,
  mapAnnotationTextValue,
  mergeMapAnnotationSelection,
  invertMapAnnotationSelection,
  normalizeMapAnnotationLayerStyles,
  replaceMapAnnotationGeometry,
  updateMapAnnotation,
  updateMapAnnotationLayerStyle,
  validMapAnnotationCoordinates,
  type MapAnnotation,
  type MapAnnotationOperationError,
  type MapAnnotationOperationResult,
  type MapAnnotationShape,
  type MapAnnotationStyle
} from "../../model/annotations/mapAnnotations";
import { mapAnnotationMeasurements } from "../../model/annotations/mapAnnotationMeasurements";
import {
  useMapAnnotationEditRuntime,
  type MapAnnotationEditMode
} from "./useMapAnnotationEditRuntime";
import { useMapDrawingEditRuntime } from "./useMapDrawingEditRuntime";

const toolsSourceId = "map-tools-source";
const drawingsFillLayerId = "map-tools-drawings-fill";
const toolsLineLayerId = "map-tools-lines";
const toolsVertexLayerId = "map-tools-vertices";
const annotationFillLayerId = "map-tools-annotation-fill";
const annotationLineLayerId = "map-tools-annotation-line";
const annotationPointLayerId = "map-tools-annotation-point";
const annotationTextLayerId = "map-tools-annotation-text";
const annotationMeasurementLayerId = "map-tools-annotation-measurement";

export type UseMapToolsRuntimeOptions = {
  captureName: string;
  loadState: MapLoadState;
  mapRef: MutableRefObject<maplibregl.Map | null>;
  measurementUnits: MapDistanceUnits;
  onDrawingComplete: (drawing: MapDrawing) => void;
  onAnnotationSelect: (annotation: MapAnnotation | null, additive: boolean) => void;
  onPersistentChange: () => void;
};

export function useMapToolsRuntime({
  captureName,
  loadState,
  mapRef,
  measurementUnits,
  onDrawingComplete,
  onAnnotationSelect,
  onPersistentChange
}: UseMapToolsRuntimeOptions) {
  const [activeTool, setActiveToolState] = useState<MapToolMode>("select");
  const [drawingShape, setDrawingShapeState] = useState<MapDrawingShape>("polygon");
  const [drawings, setDrawings] = useState<MapDrawing[]>([]);
  const [activeDrawingId, setActiveDrawingId] = useState<string | null>(null);
  const [drawingEditMode, setDrawingEditModeState] = useState<MapAnnotationEditMode>("none");
  const [drawingOperationError, setDrawingOperationError] =
    useState<MapAnnotationOperationError | null>(null);
  const [annotations, setAnnotations] = useState<MapAnnotation[]>([]);
  const [annotationShape, setAnnotationShapeState] = useState<MapAnnotationShape>("text");
  const [selectedAnnotationIds, setSelectedAnnotationIds] = useState<string[]>([]);
  const [annotationUndo, setAnnotationUndo] = useState<MapAnnotation[] | null>(null);
  const [annotationEditMode, setAnnotationEditModeState] = useState<MapAnnotationEditMode>("none");
  const [annotationOperationError, setAnnotationOperationError] =
    useState<MapAnnotationOperationError | null>(null);
  const [workingPoints, setWorkingPoints] = useState<MapCoordinate[]>([]);
  const drawingSequenceRef = useRef(0);
  const annotationSequenceRef = useRef(0);
  const activeToolRef = useRef(activeTool);
  const drawingShapeRef = useRef(drawingShape);
  const annotationShapeRef = useRef(annotationShape);
  const drawingsRef = useRef(drawings);
  const annotationsRef = useRef(annotations);
  const workingPointsRef = useRef(workingPoints);
  const onDrawingCompleteRef = useRef(onDrawingComplete);
  const onAnnotationSelectRef = useRef(onAnnotationSelect);
  const annotationPopupRef = useRef<maplibregl.Popup | null>(null);
  const replacementAnnotationIdRef = useRef<string | null>(null);
  const replacementDrawingIdRef = useRef<string | null>(null);
  const onPersistentChangeRef = useRef(onPersistentChange);
  activeToolRef.current = activeTool;
  drawingShapeRef.current = drawingShape;
  annotationShapeRef.current = annotationShape;
  drawingsRef.current = drawings;
  annotationsRef.current = annotations;
  workingPointsRef.current = workingPoints;
  onDrawingCompleteRef.current = onDrawingComplete;
  onAnnotationSelectRef.current = onAnnotationSelect;
  onPersistentChangeRef.current = onPersistentChange;
  const selectedAnnotations = annotations.filter(
    (annotation) => selectedAnnotationIds.includes(annotation.id)
  );
  const annotationLayers = useMemo(() => mapAnnotationLayers(annotations), [annotations]);
  const selectedAnnotation = selectedAnnotations.length === 1
    ? selectedAnnotations[0]!
    : null;
  const selectedAnnotationId = selectedAnnotation?.id ?? null;
  const activeDrawing = drawings.find((drawing) => drawing.id === activeDrawingId) ?? null;
  const nextAnnotationId = useCallback(() => {
    let id = "";
    do {
      id = `annotation-${++annotationSequenceRef.current}`;
    } while (annotationsRef.current.some((annotation) => annotation.id === id));
    return id;
  }, []);
  const nextDrawingId = useCallback(() => {
    let id = "";
    do {
      id = `drawing-${++drawingSequenceRef.current}`;
    } while (drawingsRef.current.some((drawing) => drawing.id === id));
    return id;
  }, []);

  const applyAnnotationOperation = useCallback((result: MapAnnotationOperationResult) => {
    if (!result.ok) {
      setAnnotationOperationError(result.error);
      return;
    }
    setAnnotations((current) => current.map((annotation) => (
      annotation.id === result.annotation.id ? result.annotation : annotation
    )));
    onAnnotationSelectRef.current(result.annotation, false);
    setAnnotationOperationError(null);
    onPersistentChangeRef.current();
  }, []);
  const applyDrawingOperation = useCallback((result: MapDrawingOperationResult) => {
    if (!result.ok) {
      setDrawingOperationError(result.error);
      return;
    }
    setDrawings((current) => current.map((drawing) => (
      drawing.id === result.drawing.id ? result.drawing : drawing
    )));
    setActiveDrawingId(result.drawing.id);
    setDrawingOperationError(null);
    onPersistentChangeRef.current();
  }, []);

  useMapAnnotationEditRuntime({
    annotation: selectedAnnotation,
    loadState,
    mapRef,
    mode: annotationEditMode,
    onResult: applyAnnotationOperation
  });
  useMapDrawingEditRuntime({
    drawing: activeDrawing,
    loadState,
    mapRef,
    mode: drawingEditMode,
    onResult: applyDrawingOperation
  });

  const measurementLabel = useMemo(() => (
    activeTool === "measure" && workingPoints.length > 1
      ? mapDistanceLabel(mapPathDistanceKm(workingPoints), measurementUnits)
      : null
  ), [activeTool, measurementUnits, workingPoints]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || loadState !== "ready") return;
    const handleClick = (event: maplibregl.MapMouseEvent) => {
      if (activeToolRef.current === "select") return;
      const coordinate: MapCoordinate = [event.lngLat.lng, event.lngLat.lat];
      if (activeToolRef.current === "annotate" && annotationShapeRef.current === "text") {
        completeAnnotation("text", [coordinate]);
        return;
      }
      if (
        activeToolRef.current === "annotate"
        && (annotationShapeRef.current === "rectangle" || annotationShapeRef.current === "circle")
      ) {
        setWorkingPoints((current) => {
          if (!current[0]) return [coordinate];
          const shape = annotationShapeRef.current;
          const coordinates = [current[0], coordinate];
          if (!validMapAnnotationCoordinates(shape, coordinates)) return current;
          completeAnnotation(shape, coordinates);
          return [];
        });
        return;
      }
      if (activeToolRef.current === "draw" && drawingShapeRef.current === "point") {
        completeDrawing("point", [coordinate]);
        return;
      }
      if (
        activeToolRef.current === "draw"
        && (drawingShapeRef.current === "rectangle" || drawingShapeRef.current === "circle")
      ) {
        setWorkingPoints((current) => {
          if (!current[0]) return [coordinate];
          const shape = drawingShapeRef.current;
          const coordinates = [current[0], coordinate];
          if (!validDrawingCoordinates(coordinates, shape)) return current;
          completeDrawing(shape, coordinates);
          return [];
        });
        return;
      }
      setWorkingPoints((current) => [...current, coordinate]);
    };
    const handleDoubleClick = (event: maplibregl.MapMouseEvent) => {
      if (activeToolRef.current === "select") return;
      event.originalEvent.preventDefault();
      const shape = drawingShapeRef.current;
      const annotationDrawingShape = mapAnnotationDrawingShape(annotationShapeRef.current);
      if (
        activeToolRef.current === "annotate"
        && (annotationDrawingShape === "polygon" || annotationDrawingShape === "line")
        && validMapAnnotationCoordinates(
          annotationShapeRef.current,
          workingPointsRef.current
        )
      ) {
        completeAnnotation(annotationShapeRef.current, workingPointsRef.current);
        setWorkingPoints([]);
        return;
      }
      if (
        activeToolRef.current === "draw"
        && (shape === "polygon" || shape === "line")
        && validDrawingCoordinates(workingPointsRef.current, shape)
      ) {
        completeDrawing(shape, workingPointsRef.current);
      }
    };
    function completeDrawing(shape: MapDrawingShape, coordinates: MapCoordinate[]) {
      const replacementId = replacementDrawingIdRef.current;
      const current = replacementId
        ? drawingsRef.current.find((drawing) => drawing.id === replacementId)
        : null;
      const drawing: MapDrawing = {
        id: replacementId ?? nextDrawingId(),
        shape,
        coordinates
      };
      replacementDrawingIdRef.current = null;
      setWorkingPoints([]);
      if (current) {
        setActiveToolState("select");
        applyDrawingOperation(replaceMapDrawingGeometry(current, shape, coordinates));
        return;
      }
      setDrawings((drawingsCurrent) => [...drawingsCurrent, drawing]);
      setActiveDrawingId(drawing.id);
      onDrawingCompleteRef.current(drawing);
      onPersistentChangeRef.current();
    }
    function completeAnnotation(shape: MapAnnotationShape, coordinates: MapCoordinate[]) {
      if (!validMapAnnotationCoordinates(shape, coordinates)) {
        setAnnotationOperationError("invalid-coordinate");
        return;
      }
      setAnnotationOperationError(null);
      const replacementId = replacementAnnotationIdRef.current;
      if (replacementId) {
        const current = annotationsRef.current.find(
          (annotation) => annotation.id === replacementId
        );
        replacementAnnotationIdRef.current = null;
        setWorkingPoints([]);
        setActiveToolState("select");
        if (!current) return;
        applyAnnotationOperation(replaceMapAnnotationGeometry(current, shape, coordinates));
        return;
      }
      const annotation: MapAnnotation = {
        id: nextAnnotationId(),
        shape,
        coordinates,
        title: "",
        notes: "",
        style: {
          ...(annotationsRef.current.find((candidate) => candidate.shape === shape)?.style
            ?? DEFAULT_MAP_ANNOTATION_STYLE)
        }
      };
      setAnnotations((current) => [...current, annotation]);
      setSelectedAnnotationIds([annotation.id]);
      onAnnotationSelectRef.current(annotation, false);
      onPersistentChangeRef.current();
    }
    map.on("click", handleClick);
    map.on("dblclick", handleDoubleClick);
    return () => {
      map.off("click", handleClick);
      map.off("dblclick", handleDoubleClick);
    };
  }, [applyDrawingOperation, loadState, mapRef, nextAnnotationId, nextDrawingId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || loadState !== "ready") return;
    const interactive = activeTool !== "select";
    map.getCanvas().style.cursor = interactive ? "crosshair" : "";
    if (interactive) map.doubleClickZoom.disable();
    else map.doubleClickZoom.enable();
  }, [activeTool, loadState, mapRef]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || loadState !== "ready") return;
    const completedFeatures = drawings.map((drawing) => ({
      type: "Feature" as const,
      id: drawing.id,
      geometry: mapDrawingGeometry(drawing),
      properties: {
        kind: drawing.shape === "point" ? "drawing-point" : "drawing",
        shape: drawing.shape,
        artifactId: drawing.id,
        active: drawing.id === activeDrawingId
      }
    }));
    const workingFeature = workingPoints.length > 1 ? [{
      type: "Feature" as const,
      id: "working-line",
      geometry: {
        type: "LineString" as const,
        coordinates: workingPoints
      },
      properties: {
        kind: activeTool === "measure" ? "measurement" : "drawing-draft",
        artifactId: "working"
      }
    }] : [];
    const vertexFeatures = workingPoints.map((coordinate, index) => ({
      type: "Feature" as const,
      id: `working-vertex-${index}`,
      geometry: { type: "Point" as const, coordinates: coordinate },
      properties: {
        kind: activeTool === "measure" ? "measurement-vertex" : "drawing-vertex",
        artifactId: "working"
      }
    }));
    const visibleAnnotations = annotations.filter(
      (annotation) => mapAnnotationStyle(annotation).visible
    );
    const annotationFeatures = visibleAnnotations.map((annotation) => ({
      type: "Feature" as const,
      id: annotation.id,
      geometry: mapAnnotationGeometry(annotation),
      properties: {
        kind: annotation.shape === "text" ? "annotation-text" : "annotation-shape",
        annotationId: annotation.id,
        shape: annotation.shape,
        title: annotation.title,
        notes: annotation.notes,
        text: mapAnnotationTextValue(annotation),
        selected: selectedAnnotationIds.includes(annotation.id),
        ...mapAnnotationStyle(annotation)
      }
    }));
    const annotationMeasurementFeatures = visibleAnnotations.flatMap((annotation) => (
      mapAnnotationMeasurements(annotation, measurementUnits).map((measurement) => ({
        type: "Feature" as const,
        id: measurement.id,
        geometry: {
          type: "Point" as const,
          coordinates: measurement.coordinate
        },
        properties: {
          kind: "annotation-measurement",
          annotationId: annotation.id,
          label: measurement.label,
          selected: selectedAnnotationIds.includes(annotation.id),
          ...mapAnnotationStyle(annotation)
        }
      }))
    ));
    const data = {
      type: "FeatureCollection" as const,
      features: [
        ...completedFeatures,
        ...annotationFeatures,
        ...annotationMeasurementFeatures,
        ...workingFeature,
        ...vertexFeatures
      ]
    };
    const source = map.getSource(toolsSourceId) as maplibregl.GeoJSONSource | undefined;
    if (source) source.setData(data);
    else map.addSource(toolsSourceId, { type: "geojson", data });
    if (!map.getLayer(drawingsFillLayerId)) {
      map.addLayer({
        id: drawingsFillLayerId,
        type: "fill",
        source: toolsSourceId,
        filter: [
          "all",
          ["==", ["get", "kind"], "drawing"],
          ["==", ["geometry-type"], "Polygon"]
        ],
        paint: {
          "fill-color": "#5c7080",
          "fill-opacity": ["case", ["==", ["get", "active"], true], 0.28, 0.16],
          "fill-outline-color": "#394b59"
        }
      });
    }
    if (!map.getLayer(toolsLineLayerId)) {
      map.addLayer({
        id: toolsLineLayerId,
        type: "line",
        source: toolsSourceId,
        filter: ["in", ["get", "kind"], ["literal", ["drawing", "drawing-draft", "measurement"]]],
        paint: {
          "line-color": [
            "case",
            ["==", ["get", "kind"], "measurement"],
            "#d9822b",
            ["==", ["get", "active"], true],
            "#106ba3",
            "#394b59"
          ],
          "line-width": ["case", ["==", ["get", "active"], true], 4, 2],
          "line-dasharray": [2, 1.5]
        }
      });
    }
    if (!map.getLayer(toolsVertexLayerId)) {
      map.addLayer({
        id: toolsVertexLayerId,
        type: "circle",
        source: toolsSourceId,
        filter: [
          "in",
          ["get", "kind"],
          ["literal", ["drawing-point", "drawing-vertex", "measurement-vertex"]]
        ],
        paint: {
          "circle-radius": 4,
          "circle-color": [
            "case",
            ["==", ["get", "kind"], "measurement-vertex"],
            "#d9822b",
            ["==", ["get", "active"], true],
            "#106ba3",
            "#394b59"
          ],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.5
        }
      });
    }
    ensureAnnotationLayers(map);
  }, [
    activeTool,
    activeDrawingId,
    annotations,
    drawings,
    loadState,
    mapRef,
    measurementUnits,
    selectedAnnotationIds,
    workingPoints
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || loadState !== "ready") return;
    const selectDrawing = (event: maplibregl.MapLayerMouseEvent) => {
      if (activeToolRef.current !== "select") return;
      const feature = event.features?.find(({ properties }) => (
        properties?.kind === "drawing" || properties?.kind === "drawing-point"
      ));
      const drawingId = String(feature?.properties?.artifactId ?? "");
      if (drawingId && drawingsRef.current.some(({ id }) => id === drawingId)) {
        setActiveDrawingId(drawingId);
        setDrawingEditModeState("none");
        setDrawingOperationError(null);
      }
    };
    const layerIds = [drawingsFillLayerId, toolsLineLayerId, toolsVertexLayerId];
    for (const layerId of layerIds) map.on("click", layerId, selectDrawing);
    return () => {
      for (const layerId of layerIds) map.off("click", layerId, selectDrawing);
    };
  }, [loadState, mapRef]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || loadState !== "ready") return;
    const enter = (event: maplibregl.MapLayerMouseEvent) => {
      map.getCanvas().style.cursor = "pointer";
      const annotationId = String(event.features?.[0]?.properties?.annotationId ?? "");
      const annotation = annotationsRef.current.find((candidate) => candidate.id === annotationId);
      if (
        !annotation
        || !mapAnnotationStyle(annotation).showTooltips
        || (!annotation.title && !annotation.notes)
      ) return;
      const content = document.createElement("div");
      if (annotation.title) {
        const title = document.createElement("strong");
        title.textContent = annotation.title;
        content.append(title);
      }
      if (annotation.notes) {
        const notes = document.createElement("p");
        notes.textContent = annotation.notes;
        content.append(notes);
      }
      annotationPopupRef.current?.remove();
      annotationPopupRef.current = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false
      }).setLngLat(event.lngLat).setDOMContent(content).addTo(map);
    };
    const leave = () => {
      map.getCanvas().style.cursor = "";
      annotationPopupRef.current?.remove();
      annotationPopupRef.current = null;
    };
    const layerIds = [
      annotationFillLayerId,
      annotationLineLayerId,
      annotationPointLayerId,
      annotationTextLayerId,
      annotationMeasurementLayerId
    ];
    for (const layerId of layerIds) {
      map.on("mouseenter", layerId, enter);
      map.on("mouseleave", layerId, leave);
    }
    return () => {
      for (const layerId of layerIds) {
        map.off("mouseenter", layerId, enter);
        map.off("mouseleave", layerId, leave);
      }
      annotationPopupRef.current?.remove();
      annotationPopupRef.current = null;
    };
  }, [loadState, mapRef]);

  function setActiveTool(tool: MapToolMode) {
    if (tool === activeToolRef.current) return;
    replacementAnnotationIdRef.current = null;
    replacementDrawingIdRef.current = null;
    setAnnotationEditModeState("none");
    setAnnotationOperationError(null);
    setDrawingEditModeState("none");
    setDrawingOperationError(null);
    setWorkingPoints([]);
    setActiveToolState(tool);
  }

  function setDrawingShape(shape: MapDrawingShape) {
    replacementAnnotationIdRef.current = null;
    setAnnotationEditModeState("none");
    setAnnotationOperationError(null);
    setDrawingEditModeState("none");
    setDrawingOperationError(null);
    setDrawingShapeState(shape);
    setWorkingPoints([]);
    setActiveToolState("draw");
  }

  function setAnnotationShape(shape: MapAnnotationShape) {
    replacementDrawingIdRef.current = null;
    setDrawingEditModeState("none");
    setDrawingOperationError(null);
    replacementAnnotationIdRef.current = null;
    setAnnotationEditModeState("none");
    setAnnotationOperationError(null);
    setAnnotationShapeState(shape);
    setWorkingPoints([]);
    setActiveToolState("annotate");
  }

  function clearArtifacts() {
    const hadPersistentArtifacts = drawings.length > 0 || annotations.length > 0;
    setDrawings([]);
    setActiveDrawingId(null);
    setDrawingEditModeState("none");
    setDrawingOperationError(null);
    setAnnotations([]);
    setSelectedAnnotationIds([]);
    setAnnotationEditModeState("none");
    setAnnotationOperationError(null);
    replacementAnnotationIdRef.current = null;
    replacementDrawingIdRef.current = null;
    onAnnotationSelectRef.current(null, false);
    setWorkingPoints([]);
    if (hadPersistentArtifacts) onPersistentChangeRef.current();
  }

  const replaceDrawings = useCallback((nextDrawings: MapDrawing[]) => {
    setDrawings(nextDrawings);
    setActiveDrawingId(null);
    setDrawingEditModeState("none");
    setDrawingOperationError(null);
    setWorkingPoints([]);
  }, []);

  const addDrawings = useCallback((nextDrawings: MapDrawing[]) => {
    if (!nextDrawings.length) return;
    setDrawings((current) => [...current, ...nextDrawings]);
    setActiveDrawingId(nextDrawings.at(-1)?.id ?? null);
    setDrawingEditModeState("none");
    setDrawingOperationError(null);
    setWorkingPoints([]);
    onPersistentChangeRef.current();
  }, []);

  const removeDrawings = useCallback((drawingIds: readonly string[]) => {
    if (!drawingIds.length) return;
    const ids = new Set(drawingIds);
    setDrawings((current) => current.filter((drawing) => !ids.has(drawing.id)));
    setActiveDrawingId((current) => current && ids.has(current) ? null : current);
    onPersistentChangeRef.current();
  }, []);

  const createShapeFromSelection = useCallback((selections: readonly MapSelection[]) => {
    const drawing = mapShapeDrawingFromSelection(
      nextDrawingId(),
      selections,
      selectedAnnotations
    );
    if (!drawing) return false;
    setDrawings((current) => [...current, drawing]);
    setActiveDrawingId(drawing.id);
    setDrawingEditModeState("none");
    setDrawingOperationError(null);
    setWorkingPoints([]);
    onPersistentChangeRef.current();
    return true;
  }, [nextDrawingId, selectedAnnotations]);

  const removeActiveDrawing = useCallback(() => {
    if (!activeDrawingId) return false;
    setDrawings((current) => current.filter(({ id }) => id !== activeDrawingId));
    setActiveDrawingId(null);
    setDrawingEditModeState("none");
    setDrawingOperationError(null);
    replacementDrawingIdRef.current = null;
    onPersistentChangeRef.current();
    return true;
  }, [activeDrawingId]);

  const selectDrawing = useCallback((drawingId: string | null) => {
    setActiveDrawingId(drawingId);
    setDrawingEditModeState("none");
    setDrawingOperationError(null);
  }, []);

  const addAnnotations = useCallback((nextAnnotations: MapAnnotation[]) => {
    if (!nextAnnotations.length) return;
    setAnnotations((current) => normalizeMapAnnotationLayerStyles([
      ...current,
      ...nextAnnotations
    ]));
    setWorkingPoints([]);
    const selected = nextAnnotations.at(-1) ?? null;
    setSelectedAnnotationIds(selected ? [selected.id] : []);
    onAnnotationSelectRef.current(selected, false);
    onPersistentChangeRef.current();
  }, []);

  const addCoordinateAnnotation = useCallback((
    coordinate: MapCoordinate,
    title: string
  ) => {
    const annotation: MapAnnotation = {
      id: nextAnnotationId(),
      shape: "text",
      coordinates: [coordinate],
      title,
      notes: "",
      style: {
        ...(annotationsRef.current.find(({ shape }) => shape === "text")?.style
          ?? DEFAULT_MAP_ANNOTATION_STYLE)
      }
    };
    setAnnotations((current) => [...current, annotation]);
    setSelectedAnnotationIds([annotation.id]);
    onAnnotationSelectRef.current(annotation, false);
    onPersistentChangeRef.current();
  }, [nextAnnotationId]);

  const replaceAnnotations = useCallback((nextAnnotations: MapAnnotation[]) => {
    setAnnotations(normalizeMapAnnotationLayerStyles(nextAnnotations));
    setSelectedAnnotationIds([]);
    setAnnotationEditModeState("none");
    setAnnotationOperationError(null);
    onAnnotationSelectRef.current(null, false);
  }, []);

  function clearAnnotationSelection() {
    setSelectedAnnotationIds([]);
    setAnnotationEditModeState("none");
    setAnnotationOperationError(null);
    onAnnotationSelectRef.current(null, false);
  }

  function updateSelectedAnnotation(title: string, notes: string) {
    if (!selectedAnnotationId) return;
    setAnnotations((current) => updateMapAnnotation(
      current,
      selectedAnnotationId,
      { title, notes }
    ));
    onPersistentChangeRef.current();
  }

  function updateAnnotationLayerStyle(
    shape: MapAnnotationShape,
    patch: Partial<MapAnnotationStyle>
  ) {
    setAnnotations((current) => updateMapAnnotationLayerStyle(
      current,
      shape,
      patch
    ));
    onPersistentChangeRef.current();
  }

  function removeSelectedAnnotation(): MapAnnotation[] {
    const selectedIds = new Set(selectedAnnotationIds);
    const removed = annotationsRef.current.filter(
      (annotation) => selectedIds.has(annotation.id)
    );
    if (!removed.length) return [];
    setAnnotations((current) => current.filter(
      (annotation) => !selectedIds.has(annotation.id)
    ));
    setAnnotationUndo(removed);
    clearAnnotationSelection();
    onPersistentChangeRef.current();
    return removed;
  }

  function restoreAnnotation(restored: MapAnnotation[]) {
    setAnnotations((current) => [...current, ...restored]);
    setSelectedAnnotationIds(restored.map((annotation) => annotation.id));
    onAnnotationSelectRef.current(restored.length === 1 ? restored[0]! : null, false);
    setAnnotationUndo(null);
    onPersistentChangeRef.current();
  }

  function selectAnnotations(annotationIds: Iterable<string>, additive: boolean) {
    const nextIds = mergeMapAnnotationSelection(
      annotationsRef.current,
      selectedAnnotationIds,
      annotationIds,
      additive
    );
    setSelectedAnnotationIds(nextIds);
  }

  function selectAllAnnotations() {
    selectAnnotations(annotationsRef.current.map((annotation) => annotation.id), false);
  }

  function invertAnnotationSelection() {
    selectAnnotations(
      invertMapAnnotationSelection(annotationsRef.current, selectedAnnotationIds),
      false
    );
  }

  function setAnnotationEditMode(mode: MapAnnotationEditMode) {
    replacementAnnotationIdRef.current = null;
    setWorkingPoints([]);
    setActiveToolState("select");
    setAnnotationOperationError(null);
    setAnnotationEditModeState(mode);
  }

  function beginReplaceSelectedAnnotation() {
    if (!selectedAnnotation) return;
    replacementAnnotationIdRef.current = selectedAnnotation.id;
    setAnnotationEditModeState("none");
    setAnnotationOperationError(null);
    setWorkingPoints([]);
    setAnnotationShapeState(selectedAnnotation.shape);
    setActiveToolState("annotate");
  }

  function bufferSelectedAnnotation(distance: number) {
    if (!selectedAnnotation) return;
    applyAnnotationOperation(bufferMapAnnotation(
      selectedAnnotation,
      distance,
      measurementUnits
    ));
  }

  function setDrawingEditMode(mode: MapAnnotationEditMode) {
    replacementDrawingIdRef.current = null;
    setWorkingPoints([]);
    setActiveToolState("select");
    setDrawingOperationError(null);
    setDrawingEditModeState(mode);
  }

  function beginReplaceActiveDrawing() {
    if (!activeDrawing) return;
    replacementDrawingIdRef.current = activeDrawing.id;
    setDrawingEditModeState("none");
    setDrawingOperationError(null);
    setWorkingPoints([]);
    setDrawingShapeState(activeDrawing.shape);
    setActiveToolState("draw");
  }

  function bufferActiveDrawing(distance: number) {
    if (!activeDrawing) return;
    applyDrawingOperation(bufferMapDrawing(activeDrawing, distance, measurementUnits));
  }

  const captureMap = useCallback(async (
    target: MapCaptureTarget
  ): Promise<MapCaptureResult> => {
    const map = mapRef.current;
    if (!map || loadState !== "ready") return "capture-failed";
    await new Promise<void>((resolve) => {
      map.once("render", () => resolve());
      map.triggerRepaint();
    });
    const blob = await new Promise<Blob | null>((resolve) => {
      map.getCanvas().toBlob(resolve, "image/png");
    });
    if (!blob) return "capture-failed";
    if (target === "clipboard") {
      const ClipboardItemConstructor = globalThis.ClipboardItem;
      if (!supportsMapClipboardExport(navigator.clipboard, ClipboardItemConstructor)) {
        return "clipboard-unsupported";
      }
      try {
        await navigator.clipboard.write([
          new ClipboardItemConstructor({ "image/png": blob })
        ]);
        return "copied";
      } catch {
        return "export-failed";
      }
    }
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = mapCaptureFileName(captureName);
    anchor.click();
    URL.revokeObjectURL(objectUrl);
    return "downloaded";
  }, [captureName, loadState, mapRef]);

  return {
    activeTool,
    activeDrawing,
    addAnnotations,
    addCoordinateAnnotation,
    addDrawings,
    annotationShape,
    annotationEditing: {
      beginReplace: beginReplaceSelectedAnnotation,
      buffer: bufferSelectedAnnotation,
      error: annotationOperationError,
      mode: annotationEditMode,
      setMode: setAnnotationEditMode,
      units: measurementUnits
    },
    annotationUndo,
    annotations,
    annotationLayers,
    captureMap,
    clearArtifacts,
    createShapeFromSelection,
    drawingEditing: {
      beginReplace: beginReplaceActiveDrawing,
      buffer: bufferActiveDrawing,
      error: drawingOperationError,
      mode: drawingEditMode,
      setMode: setDrawingEditMode,
      units: measurementUnits
    },
    drawingShape,
    drawings,
    clearAnnotationSelection,
    dismissAnnotationUndo: () => setAnnotationUndo(null),
    hasArtifacts: drawings.length > 0 || annotations.length > 0 || workingPoints.length > 0,
    measurementLabel,
    removeSelectedAnnotation,
    removeActiveDrawing,
    removeDrawings,
    replaceAnnotations,
    replaceDrawings,
    restoreAnnotation,
    selectDrawing,
    selectAllAnnotations,
    selectAnnotations,
    selectedAnnotation,
    selectedAnnotations,
    setAnnotationShape,
    setDrawingShape,
    setActiveTool,
    invertAnnotationSelection,
    updateSelectedAnnotation,
    updateAnnotationLayerStyle
  };
}

function ensureAnnotationLayers(map: maplibregl.Map) {
  if (!map.getLayer(annotationFillLayerId)) {
    map.addLayer({
      id: annotationFillLayerId,
      type: "fill",
      source: toolsSourceId,
      filter: [
        "all",
        ["==", ["get", "kind"], "annotation-shape"],
        ["==", ["geometry-type"], "Polygon"],
        ["==", ["get", "fillPolygons"], true]
      ],
      paint: {
        "fill-color": ["get", "color"],
        "fill-opacity": [
          "case",
          ["==", ["get", "selected"], true],
          ["min", 1, ["+", ["get", "fillOpacity"], 0.18]],
          ["get", "fillOpacity"]
        ]
      }
    });
  }
  if (!map.getLayer(annotationLineLayerId)) {
    map.addLayer({
      id: annotationLineLayerId,
      type: "line",
      source: toolsSourceId,
      filter: ["==", ["get", "kind"], "annotation-shape"],
      paint: {
        "line-color": ["get", "color"],
        "line-width": [
          "case",
          ["==", ["get", "selected"], true],
          ["+", ["get", "lineWidth"], 2],
          ["get", "lineWidth"]
        ],
        "line-dasharray": [
          "case",
          ["==", ["get", "lineDash"], "dashed"],
          ["literal", [2, 1.5]],
          ["literal", [1, 0]]
        ]
      }
    });
  }
  if (!map.getLayer(annotationPointLayerId)) {
    map.addLayer({
      id: annotationPointLayerId,
      type: "circle",
      source: toolsSourceId,
      filter: [
        "all",
        ["==", ["get", "kind"], "annotation-text"],
        ["==", ["get", "showLocationDot"], true]
      ],
      paint: {
        "circle-radius": 5,
        "circle-color": ["get", "color"],
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": [
          "case",
          ["==", ["get", "selected"], true],
          3,
          1.5
        ]
      }
    });
  }
  if (!map.getLayer(annotationTextLayerId)) {
    map.addLayer({
      id: annotationTextLayerId,
      type: "symbol",
      source: toolsSourceId,
      filter: ["all", ["==", ["get", "kind"], "annotation-text"], ["!=", ["get", "text"], ""]],
      layout: {
        "text-field": ["get", "text"],
        "text-size": ["get", "textSize"],
        "text-offset": [0, 0.8],
        "text-anchor": "top"
      },
      paint: {
        "text-color": ["get", "color"],
        "text-halo-color": ["get", "textOutlineColor"],
        "text-halo-width": 1.5
      }
    });
  }
  if (!map.getLayer(annotationMeasurementLayerId)) {
    map.addLayer({
      id: annotationMeasurementLayerId,
      type: "symbol",
      source: toolsSourceId,
      filter: ["==", ["get", "kind"], "annotation-measurement"],
      layout: {
        "text-field": ["get", "label"],
        "text-size": 12,
        "text-allow-overlap": false,
        "text-ignore-placement": false
      },
      paint: {
        "text-color": ["get", "color"],
        "text-halo-color": ["get", "textOutlineColor"],
        "text-halo-width": [
          "case",
          ["==", ["get", "selected"], true],
          2.5,
          1.5
        ]
      }
    });
  }
}
