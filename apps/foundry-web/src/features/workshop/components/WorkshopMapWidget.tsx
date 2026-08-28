import type { PlatformObjectRecord } from "#shared/objects";
import type { SpatialPosition } from "#shared/spatial";
import { normalizeWorkshopMapOverlayLayers } from "#shared/workshop";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { PlacedWidget, WorkshopRuntimeObject } from "../workshopTypes";
import type { WorkshopRuntimeLinkDefinition, WorkshopRuntimeMapPresentation, WorkshopRuntimeSceneTemporalSummary, WorkshopRuntimeSceneSourceDiagnostic, WorkshopRuntimeSceneSpatialWindow, WorkshopRuntimeSpatialBinding } from "../model/externalRuntimeObjectSet";
import { workshopLocalMapGeoshapes, workshopLocalMapPoints, workshopLocalMapVisibleRecords, workshopMapClusterPoints, workshopMapStyleTimeSeriesExtent, workshopMapViewportFollowPoints, type WorkshopLocalMapLayerRuntime } from "../model/localMapRuntime";
import { WORKSHOP_MAP_ZOOM_DURATION_MS, workshopMapAutoZoomTargetSignature, workshopMapLayerColor, type WorkshopMapGeoJsonGeometry, workshopMapLines, workshopMapShouldAutoZoom, workshopMapViewportBoundsFromOutput, workshopMapViewportBoundsOutput, workshopMapViewportFollowTarget, workshopMapPoints, workshopMapSpatialBounds, workshopMapViewport, workshopVisibleMapScene } from "../model/mapRuntime";
import { useWorkshopMapDrawing } from "../runtime/useWorkshopMapDrawing";
import { workshopMapGeometryIntersectsDrawnShape } from "../model/localMapSpatialSelection";
import { WorkshopMapObservability } from "./WorkshopMapObservability";
import { useMapObjectTileRuntime } from "../../map/runtime/hooks/useMapObjectTileRuntime";
import { useMapChoroplethRuntime } from "../../map/runtime/hooks/useMapChoroplethRuntime";
import { useMapFunctionStyleRuntime } from "../../map/runtime/hooks/useMapFunctionStyleRuntime";
import { useMapLinkedEventCountRuntime } from "../../map/runtime/hooks/useMapLinkedEventCountRuntime";
import { workshopMapFunctionArgumentValuesBySource } from "../model/workshopMapFunctionStyle";
import { useMapVisibleTileObjectRecords } from "../../map/runtime/hooks/useMapVisibleTileObjectRecords";
import type {
  MapFunctionValuesBySource,
  MapSelection
} from "../../map/model/shared/mapTypes";
import type { MapEmbeddedObjectFilter } from "../../map/model/embedded/mapEmbeddedOutputs";
import { mapEmbeddedObjectFilterMatchesRecord } from "../../map/model/embedded/mapEmbeddedOutputs";
import { useMapSelectionHydration } from "../../map/runtime/hooks/useMapSelectionHydration";
import {
  useWorkshopLocalMapObjectTiles,
  workshopObjectRenderedLocalLayers
} from "../runtime/useWorkshopLocalMapObjectTiles";
import {
  updateWorkshopTileSelections,
  validWorkshopTileSelections,
  workshopHydratedTileOutputBatches,
  workshopTileHitSelections,
  workshopTileSelectionKey
} from "../model/workshopTileSelection";
import {
  workshopPlatformRecordFromRuntimeObject,
  workshopRuntimeObjectFromPlatformRecord
} from "../model/workshopObjectRuntime";
import { isWgs84MapSpatialReference } from "../../map/model/data/mapSpatialBindings";
import type { MapSpatialQuery } from "../../map/model/add/mapSpatialSearch";
import { loadAllMapFilteredObjectRecords } from "../../map/runtime/services/mapObjectRecordService";
import { objectTypeDisplayName } from "../../../shared/foundry-model";
import {
  workshopMapMergeSpatialSearchLayer,
  workshopMapSearchAroundLayers,
  workshopMapSpatialSearchFilterExpression,
  workshopMapSpatialSearchLayer
} from "../model/workshopMapSpatialSearch";
import type { WorkshopMapDrawnShape } from "../model/localMapDrawing";
import type { MapTimeExtent, MapViewportBounds } from "../../map/model/time/mapTime";
import {
  workshopMapGeoshapesAtTime,
  workshopMapPointsAtTime,
  workshopMapTimelineData
} from "../model/workshopMapTimeline";
import {
  workshopMapGeometryIntersectsBounds,
  workshopMapGeometryPositions,
  workshopMapLngLat,
  workshopLocalDisplayKey
} from "../model/workshopMapWidgetPresentation";
import { useMapOverlays } from "../../map/runtime/hooks/useMapOverlays";
import {
  useWorkshopMapSearchAround,
  type WorkshopMapSearchAroundCompletion
} from "../runtime/useWorkshopMapSearchAround";
import { useWorkshopMapBoxSelection } from "../runtime/useWorkshopMapBoxSelection";
import { useWorkshopMapMarkers } from "../runtime/useWorkshopMapMarkers";
import {
  useWorkshopMapHeatmapLayers,
  useWorkshopMapRuntimeLinks,
  useWorkshopMapSearchAroundEdges
} from "../runtime/useWorkshopMapSupplementalLayers";
import { useWorkshopMapGeoshapeLayer } from "../runtime/useWorkshopMapGeoshapeLayer";
import { useWorkshopMapRuntimeInitialization } from "../runtime/useWorkshopMapRuntimeInitialization";
import { WorkshopMapWidgetView, type WorkshopMapTimelineRuntime } from "./WorkshopMapWidgetView";
import { mapSearchAroundMeasureSeries } from "../../map/model/templates/mapSearchAroundMeasures";
import type { MapDrawing } from "../../map/model/tools/mapTools";
import {
  combineMapTimeExtents,
  mapTimeSeriesExtent,
  type MapResolvedTimeSeries
} from "../../map/model/time/mapTimeSeries";

export function WorkshopMapWidget({
  activeObjectId,
  selectableObjectTypeId,
  objectTypeLabels,
  objectFilters,
  runtimeObjects,
  linkDefinitions,
  localLayers,
  mapPresentation,
  spatialBindings,
  sources,
  temporal,
  timeline,
  viewportAutoZoomObjects,
  viewportFollowObjects,
  visibleLinkTypeIds,
  widget,
  onObjectSelect,
  onObjectsSelect,
  onPlatformObjectSelect,
  onLayerObjectSelect,
  onLayerHydratedObjectSelections,
  onLayerObjectsSelect,
  onLayerVisibleObjectsChange,
  onActionApplied,
  drawingShapesOutput,
  drawingSelectedShapeOutput,
  viewportBoundsOutput,
  onDrawingShapesOutputChange,
  onDrawingSelectedShapeOutputChange,
  onViewportBoundsOutputChange,
  onDrawnShapeChange,
  onSourceOpen,
  sourceLineageProjectId,
  functionStyleRuntimeValues,
  onSpatialWindowChange,
  onTransitionToFullMap
}: {
  activeObjectId?: string;
  selectableObjectTypeId?: string;
  objectTypeLabels?: Record<string, string>;
  objectFilters?: readonly MapEmbeddedObjectFilter[];
  runtimeObjects: WorkshopRuntimeObject[];
  linkDefinitions?: WorkshopRuntimeLinkDefinition[];
  localLayers?: readonly WorkshopLocalMapLayerRuntime[];
  mapPresentation?: WorkshopRuntimeMapPresentation;
  spatialBindings?: Record<string, WorkshopRuntimeSpatialBinding>;
  sources?: WorkshopRuntimeSceneSourceDiagnostic[];
  temporal?: WorkshopRuntimeSceneTemporalSummary;
  timeline?: WorkshopMapTimelineRuntime;
  viewportAutoZoomObjects?: readonly WorkshopRuntimeObject[];
  viewportFollowObjects?: readonly WorkshopRuntimeObject[];
  visibleLinkTypeIds?: string[];
  widget: PlacedWidget;
  onObjectSelect: (objectId: string, objectTypeId: string) => void;
  onPlatformObjectSelect?: (record: PlatformObjectRecord) => void;
  onObjectsSelect?: (records: WorkshopRuntimeObject[]) => void;
  onLayerObjectSelect?: (
    layerId: string,
    objectId: string,
    objectTypeId: string,
    additive: boolean
  ) => void;
  onLayerHydratedObjectSelections?: (
    layerId: string,
    outputs: Array<{ record: WorkshopRuntimeObject; additive: boolean }>
  ) => void;
  onLayerObjectsSelect?: (
    layerId: string,
    records: WorkshopRuntimeObject[]
  ) => void;
  onLayerVisibleObjectsChange?: (
    layerId: string,
    records: WorkshopRuntimeObject[]
  ) => void;
  onActionApplied?: () => void;
  drawingShapesOutput?: string;
  drawingSelectedShapeOutput?: string;
  viewportBoundsOutput?: string;
  onDrawingShapesOutputChange?: (value: string) => void;
  onDrawingSelectedShapeOutputChange?: (value: string) => void;
  onViewportBoundsOutputChange?: (value: string) => void;
  onDrawnShapeChange?: () => void;
  onSourceOpen?: (source: WorkshopRuntimeSceneSourceDiagnostic) => void;
  sourceLineageProjectId?: string;
  functionStyleRuntimeValues?: Readonly<Record<string, unknown>>;
  onSpatialWindowChange?: (window: WorkshopRuntimeSceneSpatialWindow) => void;
  onTransitionToFullMap?: (context: {
    functionStyleValuesByLayerId: Readonly<Record<string, MapFunctionValuesBySource>>;
    selectedTime: number | null;
  }) => void | Promise<void>;
}) {
  const i18n = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const autoZoomEvaluationKeyRef = useRef<string>();
  const lastAppliedViewportBoundsRef = useRef<string>();
  const lastEmittedViewportBoundsRef = useRef<string>();
  const [mapState, setMapState] = useState<"loading" | "ready" | "unsupported" | "error">("loading");
  const [basemapState, setBasemapState] = useState<"loading" | "ready" | "degraded">("loading");
  const [viewportRevision, setViewportRevision] = useState(0);
  const [hiddenObjectTypeIds, setHiddenObjectTypeIds] = useState<Set<string>>(() => new Set());
  const [hiddenLocalLayerIds, setHiddenLocalLayerIds] = useState<Set<string>>(() => new Set());
  const [hiddenLocalDisplayKeys, setHiddenLocalDisplayKeys] = useState<Set<string>>(() => new Set());
  const [hiddenLinkTypeIds, setHiddenLinkTypeIds] = useState<Set<string>>(() => new Set());
  const [tileSelections, setTileSelections] = useState<MapSelection[]>([]);
  const [choroplethSelections, setChoroplethSelections] = useState<MapSelection[]>([]);
  const [spatialSearchShape, setSpatialSearchShape] = useState<WorkshopMapDrawnShape | null>(null);
  const [spatialSearchObjectTypeId, setSpatialSearchObjectTypeId] = useState<string | null>(null);
  const [spatialSearchRecords, setSpatialSearchRecords] = useState<PlatformObjectRecord[]>([]);
  const [spatialSearchError, setSpatialSearchError] = useState<string | null>(null);
  const [spatialSearchLoading, setSpatialSearchLoading] = useState(false);
  const [spatialSearchLayers, setSpatialSearchLayers] = useState<WorkshopLocalMapLayerRuntime[]>([]);
  const [trackBreadcrumbFilterShape, setTrackBreadcrumbFilterShape] = useState<WorkshopMapDrawnShape | null>(null);
  const [overlayRestoreError, setOverlayRestoreError] = useState<string | null>(null);
  const [selectedObjectKeys, setSelectedObjectKeys] = useState<Set<string>>(() => new Set());
  const [searchAroundOpen, setSearchAroundOpen] = useState(false);
  const [searchAroundDrawings, setSearchAroundDrawings] = useState<MapDrawing[]>([]);
  const [searchAroundSeries, setSearchAroundSeries] = useState<MapResolvedTimeSeries[]>([]);
  const [runtimeBasemap, setRuntimeBasemap] = useState<PlacedWidget["mapBasemap"]>();
  const [legendCollapsed, setLegendCollapsed] = useState(widget.mapLegendCollapsed === true);
  const [transitioning, setTransitioning] = useState(false);
  const [transitionError, setTransitionError] = useState<string | null>(null);
  const [internalTimelineOpen, setInternalTimelineOpen] = useState(
    timeline?.openByDefault !== false
  );
  const [internalTimelineSelectedTime, setInternalTimelineSelectedTime] = useState<number | null>(null);
  const [internalTimelineWindow, setInternalTimelineWindow] = useState<MapTimeExtent | null>(null);
  const [internalTimelineRange, setInternalTimelineRange] = useState<MapTimeExtent | null>(null);
  const [timelineViewportBounds, setTimelineViewportBounds] = useState<MapViewportBounds | null>(null);
  const pendingTileOutputsRef = useRef(new Map<string, boolean>());
  const configuredOverlayLayers = useMemo(
    () => normalizeWorkshopMapOverlayLayers(widget.mapOverlayLayers) ?? [],
    [widget.mapOverlayLayers]
  );
  useEffect(() => {
    setLegendCollapsed(widget.mapLegendCollapsed === true);
  }, [widget.id, widget.mapLegendCollapsed]);
  const overlayConfigurationKey = useMemo(
    () => JSON.stringify(configuredOverlayLayers),
    [configuredOverlayLayers]
  );
  const ignoreOverlayDirty = useCallback(() => undefined, []);
  const selectOverlayObject = useCallback((selection: MapSelection, additive: boolean) => {
    if (selection.record) {
      onPlatformObjectSelect?.(selection.record);
      const runtimeRecord = workshopRuntimeObjectFromPlatformRecord(selection.record);
      setSelectedObjectKeys((current) => {
        const key = `${runtimeRecord.objectTypeId}:${runtimeRecord.id}`;
        const next = additive ? new Set(current) : new Set<string>();
        if (additive && next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    }
    onObjectSelect(selection.objectId, selection.objectTypeId);
  }, [onObjectSelect, onPlatformObjectSelect]);
  const mapOverlays = useMapOverlays({
    loadState: mapState === "ready" ? "ready" : mapState === "loading" ? "loading" : "degraded",
    mapRef,
    onDirty: ignoreOverlayDirty,
    onSelect: selectOverlayObject,
    selectionEnabled: true,
    projectId: sourceLineageProjectId?.trim() || undefined
  });

  useEffect(() => {
    const projectId = sourceLineageProjectId?.trim();
    if (!projectId) return undefined;
    const controller = new AbortController();
    setOverlayRestoreError(null);
    void mapOverlays.restore(configuredOverlayLayers.map((layer) => ({
      projectId,
      resourceId: layer.resourceId,
      visible: layer.visible !== false,
      opacity: layer.opacity ?? 1
    })), controller.signal).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        setOverlayRestoreError(reason instanceof Error ? reason.message : String(reason));
      }
    });
    return () => controller.abort();
  }, [configuredOverlayLayers, mapOverlays.restore, overlayConfigurationKey, sourceLineageProjectId]);
  const configuredLocalLayers = useMemo(
    () => [...(localLayers ?? []), ...spatialSearchLayers],
    [localLayers, spatialSearchLayers]
  );
  const filteredRuntimeObjects = useMemo(
    () => objectFilters?.length
      ? runtimeObjects.filter((record) => objectFilters.every((filter) => mapEmbeddedObjectFilterMatchesRecord({
          objectTypeId: record.objectTypeId,
          objectId: record.id,
          properties: record.properties
        }, filter)))
      : runtimeObjects,
    [objectFilters, runtimeObjects]
  );
  const filteredConfiguredLocalLayers = useMemo(
    () => objectFilters?.length
      ? configuredLocalLayers.map((layer) => {
          const records = layer.records.filter((record) => objectFilters.every((filter) => mapEmbeddedObjectFilterMatchesRecord({
            objectTypeId: record.objectTypeId,
            objectId: record.id,
            properties: record.properties
          }, filter)));
          return {
            ...layer,
            records,
            selectedObjectIds: new Set([...layer.selectedObjectIds].filter((objectId) => (
              records.some((record) => record.id === objectId)
            )))
          };
        })
      : configuredLocalLayers,
    [configuredLocalLayers, objectFilters]
  );
  const effectiveLocalLayers = useMemo(
    () => filteredConfiguredLocalLayers.map((layer) => ({
      ...layer,
      displays: layer.displays.filter((display) => (
        display.visible !== false
        && !hiddenLocalDisplayKeys.has(workshopLocalDisplayKey(layer.id, display.id))
      ))
    })),
    [filteredConfiguredLocalLayers, hiddenLocalDisplayKeys]
  );
  useEffect(() => {
    const configuredKeys = new Set(configuredLocalLayers.flatMap((layer) => (
      layer.displays.map((display) => workshopLocalDisplayKey(layer.id, display.id))
    )));
    setHiddenLocalDisplayKeys((current) => {
      const next = new Set([...current].filter((key) => configuredKeys.has(key)));
      return next.size === current.size ? current : next;
    });
  }, [configuredLocalLayers]);
  const localTileRuntime = useWorkshopLocalMapObjectTiles({
    layers: effectiveLocalLayers,
    loadCatalog: widget.mapDrawing?.geospatialObjectSearchEnabled === true
      || widget.mapDrawing?.trackSearchEnabled === true
      || widget.mapDrawing?.trackBreadcrumbFilterEnabled === true,
    projectId: sourceLineageProjectId
  });
  const functionAdditionalInputs = useMemo(
    () => workshopMapFunctionArgumentValuesBySource(
      localTileRuntime.styleLayers,
      functionStyleRuntimeValues ?? {}
    ),
    [functionStyleRuntimeValues, localTileRuntime.styleLayers]
  );
  const localFunctionStyleRuntime = useMapFunctionStyleRuntime(
    localTileRuntime.styleLayers,
    sourceLineageProjectId?.trim() || undefined,
    [],
    {
      allowAdditionalInputs: true,
      additionalInputValuesBySource: functionAdditionalInputs
    }
  );
  const localFunctionStyleError = useMemo(() => Object.values(
    localFunctionStyleRuntime.errorsByLayerId
  ).flatMap((errors) => Object.values(errors))[0] ?? null, [
    localFunctionStyleRuntime.errorsByLayerId
  ]);
  const styleSelectedTime = typeof timeline?.selectedTime === "number"
    && Number.isFinite(timeline.selectedTime)
    ? timeline.selectedTime
    : internalTimelineSelectedTime;
  const localLinkedObjectCounts = useMapLinkedEventCountRuntime({
    catalog: localTileRuntime.catalog,
    layers: localTileRuntime.styleLayers,
    loadState: mapState === "ready" ? "ready" : mapState === "loading" ? "loading" : "degraded",
    mapRef,
    projectId: sourceLineageProjectId?.trim() || undefined,
    selectedTime: styleSelectedTime
  });
  const styleTimeSeriesExtent = useMemo(
    () => workshopMapStyleTimeSeriesExtent(effectiveLocalLayers),
    [effectiveLocalLayers]
  );
  const objectRenderedLocalLayers = useMemo(
    () => workshopObjectRenderedLocalLayers(effectiveLocalLayers, localTileRuntime.layers),
    [effectiveLocalLayers, localTileRuntime.layers]
  );
  const effectiveWidget = useMemo(() => {
    const projected = mapPresentation ? {
      ...widget,
      mapBasemap: mapPresentation.basemap === "custom_vector" ? "none" : mapPresentation.basemap,
      mapInitialLongitude: mapPresentation.center[0],
      mapInitialLatitude: mapPresentation.center[1],
      mapInitialZoom: mapPresentation.zoom
    } : widget;
    return runtimeBasemap ? { ...projected, mapBasemap: runtimeBasemap } : projected;
  }, [mapPresentation, runtimeBasemap, widget]);
  const viewport = useMemo(() => workshopMapViewport(effectiveWidget), [effectiveWidget]);
  const currentGeometryZoom = mapRef.current?.getZoom() ?? viewport.zoom;
  const viewportStorageKey = mapPresentation?.viewportStorageKey
    ? `foundry:workshop-map:${mapPresentation.viewportStorageKey}`
    : undefined;
  const points = useMemo(
    () => localLayers?.length
      ? workshopLocalMapPoints(
          objectRenderedLocalLayers,
          effectiveWidget,
          spatialBindings,
          localTileRuntime.canonicalObjectTypes,
          currentGeometryZoom,
          localFunctionStyleRuntime.valuesByLayerId,
          styleSelectedTime,
          localLinkedObjectCounts.countsByLayerId
        )
      : [
          ...workshopMapPoints(filteredRuntimeObjects, effectiveWidget, spatialBindings),
          ...workshopLocalMapPoints(
            objectRenderedLocalLayers,
            effectiveWidget,
            spatialBindings,
            localTileRuntime.canonicalObjectTypes,
            currentGeometryZoom,
            localFunctionStyleRuntime.valuesByLayerId,
            styleSelectedTime,
            localLinkedObjectCounts.countsByLayerId
          )
        ],
    [
      currentGeometryZoom,
      effectiveWidget,
      localLayers,
      localTileRuntime.canonicalObjectTypes,
      localFunctionStyleRuntime.valuesByLayerId,
      localLinkedObjectCounts.countsByLayerId,
      objectRenderedLocalLayers,
      filteredRuntimeObjects,
      spatialBindings,
      styleSelectedTime,
      viewportRevision
    ]
  );
  const geoshapes = useMemo(
    () => effectiveLocalLayers.length
      ? workshopLocalMapGeoshapes(
          objectRenderedLocalLayers,
          localTileRuntime.canonicalObjectTypes,
          currentGeometryZoom,
          localFunctionStyleRuntime.valuesByLayerId,
          styleSelectedTime,
          localLinkedObjectCounts.countsByLayerId
        )
      : [],
    [
      currentGeometryZoom,
      effectiveLocalLayers,
      localTileRuntime.canonicalObjectTypes,
      localFunctionStyleRuntime.valuesByLayerId,
      objectRenderedLocalLayers,
      styleSelectedTime,
      localLinkedObjectCounts.countsByLayerId,
      viewportRevision
    ]
  );

  useMapObjectTileRuntime({
    layers: localTileRuntime.layers,
    loadState: mapState === "ready" ? "ready" : mapState === "loading" ? "loading" : "degraded",
    mapRef,
    selections: tileSelections
  });
  const choroplethLayers = useMemo(() => localTileRuntime.styleLayers.map((layer) => ({
    ...layer,
    visible: layer.visible && !hiddenLocalLayerIds.has(layer.id)
  })), [hiddenLocalLayerIds, localTileRuntime.styleLayers]);
  const localChoropleth = useMapChoroplethRuntime({
    layers: choroplethLayers,
    loadState: mapState === "ready" ? "ready" : mapState === "loading" ? "loading" : "degraded",
    mapRef,
    scope: { projectId: sourceLineageProjectId?.trim() || undefined },
    selections: choroplethSelections,
    onSelect: (selection, additive) => {
      setChoroplethSelections((current) => updateWorkshopTileSelections(
        current,
        selection,
        additive
      ));
      onObjectSelect(selection.objectId, selection.objectTypeId);
    }
  });
  const visibleTileObjects = useMapVisibleTileObjectRecords({
    layers: localTileRuntime.layers,
    loadState: mapState === "ready" ? "ready" : mapState === "loading" ? "loading" : "degraded",
    mapRef,
    scope: { projectId: sourceLineageProjectId?.trim() || undefined },
    hiddenLayerIds: hiddenLocalLayerIds
  });
  const tileSelectionHydration = useMapSelectionHydration({
    scope: { projectId: sourceLineageProjectId?.trim() || undefined },
    selections: sourceLineageProjectId?.trim() ? tileSelections : [],
    setSelections: setTileSelections
  });

  useEffect(() => {
    setTileSelections((current) => validWorkshopTileSelections(
      current,
      localTileRuntime.layers,
      hiddenLocalLayerIds
    ));
  }, [hiddenLocalLayerIds, localTileRuntime.layers]);

  useEffect(() => {
    for (const { layerId, outputs } of workshopHydratedTileOutputBatches(
      tileSelections,
      pendingTileOutputsRef.current
    )) {
      for (const { selection } of outputs) {
        pendingTileOutputsRef.current.delete(workshopTileSelectionKey(selection));
      }
      onLayerHydratedObjectSelections?.(layerId, outputs.map(({ selection, additive }) => ({
        record: workshopRuntimeObjectFromPlatformRecord(selection.record),
        additive
      })));
    }
    const currentKeys = new Set(tileSelections.map(workshopTileSelectionKey));
    for (const key of pendingTileOutputsRef.current.keys()) {
      if (!currentKeys.has(key)) pendingTileOutputsRef.current.delete(key);
    }
  }, [onLayerHydratedObjectSelections, tileSelections]);

  useEffect(() => {
    const map = mapRef.current;
    if (mapState !== "ready" || !map || !sourceLineageProjectId?.trim()) return undefined;
    const handleTileClick = (event: maplibregl.MapMouseEvent) => {
      const hit = workshopTileHitSelections(
        localTileRuntime.layers,
        map.queryRenderedFeatures(event.point),
        sourceLineageProjectId
      )[0];
      if (!hit) return;
      const additive = Boolean(event.originalEvent.ctrlKey || event.originalEvent.metaKey);
      setTileSelections((current) => {
        const next = updateWorkshopTileSelections(current, hit, additive);
        const key = workshopTileSelectionKey(hit);
        if (next.some((selection) => workshopTileSelectionKey(selection) === key)) {
          pendingTileOutputsRef.current.set(key, additive);
        } else {
          pendingTileOutputsRef.current.delete(key);
        }
        return next;
      });
    };
    map.on("click", handleTileClick);
    return () => {
      map.off("click", handleTileClick);
    };
  }, [localTileRuntime.layers, mapState, sourceLineageProjectId]);
  const localRuntimeObjects = useMemo(
    () => localLayers?.length || spatialSearchLayers.length
      ? Array.from(new Map([
          ...(localLayers?.length ? [] : filteredRuntimeObjects),
          ...effectiveLocalLayers.flatMap((layer) => layer.records)
        ].map((record) => [
            `${record.objectTypeId}\n${record.id}`,
            record
          ])
        ).values())
      : filteredRuntimeObjects,
    [effectiveLocalLayers, filteredRuntimeObjects, localLayers, spatialSearchLayers.length]
  );
  const runtimeObjectsByKey = useMemo(() => new Map(localRuntimeObjects.map((record) => [
    `${record.objectTypeId}:${record.id}`,
    record
  ])), [localRuntimeObjects]);
  const selectedRuntimeObjects = useMemo(() => [...selectedObjectKeys].flatMap((key) => {
    const record = runtimeObjectsByKey.get(key);
    return record ? [record] : [];
  }), [runtimeObjectsByKey, selectedObjectKeys]);
  const publishRuntimeSelection = useCallback((records: WorkshopRuntimeObject[]) => {
    setSelectedObjectKeys(new Set(records.map((record) => `${record.objectTypeId}:${record.id}`)));
    onObjectsSelect?.(records);
    const primary = records.at(-1);
    if (primary) onObjectSelect(primary.id, primary.objectTypeId);
  }, [onObjectSelect, onObjectsSelect]);
  const selectRuntimeObject = useCallback((
    objectId: string,
    objectTypeId: string,
    additive: boolean
  ) => {
    const key = `${objectTypeId}:${objectId}`;
    const record = runtimeObjectsByKey.get(key);
    if (!record) {
      onObjectSelect(objectId, objectTypeId);
      return;
    }
    const nextKeys = additive ? new Set(selectedObjectKeys) : new Set<string>();
    if (additive && nextKeys.has(key)) nextKeys.delete(key);
    else nextKeys.add(key);
    publishRuntimeSelection([...nextKeys].flatMap((nextKey) => {
      const nextRecord = runtimeObjectsByKey.get(nextKey);
      return nextRecord ? [nextRecord] : [];
    }));
  }, [onObjectSelect, publishRuntimeSelection, runtimeObjectsByKey, selectedObjectKeys]);
  const lines = useMemo(
    () => workshopMapLines(localRuntimeObjects, effectiveWidget, visibleLinkTypeIds, linkDefinitions, spatialBindings),
    [effectiveWidget, linkDefinitions, localRuntimeObjects, spatialBindings, visibleLinkTypeIds]
  );
  const objectTypeIds = useMemo(
    () => Array.from(new Set([
      ...points.map((point) => point.objectTypeId),
      ...geoshapes.map((shape) => shape.objectTypeId)
    ])).sort(),
    [geoshapes, points]
  );
  const linkTypeIds = useMemo(
    () => Array.from(new Set(lines.map((line) => line.linkTypeId))).sort(),
    [lines]
  );
  const visibleScene = useMemo(
    () => effectiveLocalLayers.length
      ? {
          points: points.filter((point) => (
            !point.layerId || !hiddenLocalLayerIds.has(point.layerId)
          )),
          lines: lines.filter((line) => !hiddenLinkTypeIds.has(line.linkTypeId))
        }
      : workshopVisibleMapScene(points, lines, hiddenObjectTypeIds, hiddenLinkTypeIds),
    [
      hiddenLinkTypeIds,
      hiddenLocalLayerIds,
      hiddenObjectTypeIds,
      lines,
      effectiveLocalLayers,
      points
    ]
  );
  const timelineSourceGeoshapes = useMemo(
    () => geoshapes.filter((shape) => !shape.layerId || !hiddenLocalLayerIds.has(shape.layerId)),
    [geoshapes, hiddenLocalLayerIds]
  );
  const timelineData = useMemo(
    () => workshopMapTimelineData(
      visibleScene.points,
      timelineSourceGeoshapes,
      objectTypeLabels,
      effectiveLocalLayers,
      localTileRuntime.canonicalObjectTypes
    ),
    [effectiveLocalLayers, localTileRuntime.canonicalObjectTypes, objectTypeLabels, timelineSourceGeoshapes, visibleScene.points]
  );
  const timelineExtent = useMemo(() => combineMapTimeExtents(
    combineMapTimeExtents(timelineData.extent, styleTimeSeriesExtent),
    mapTimeSeriesExtent(searchAroundSeries)
  ), [searchAroundSeries, styleTimeSeriesExtent, timelineData.extent]);
  const timelineEnabled = timeline?.enabled === true && timelineExtent !== null;
  const timelineSelectedTime = useMemo(() => {
    const candidate = timeline?.selectedTime ?? internalTimelineSelectedTime;
    if (!timelineExtent) return null;
    if (!Number.isFinite(candidate)) return timelineExtent.end;
    return Math.min(timelineExtent.end, Math.max(timelineExtent.start, candidate!));
  }, [internalTimelineSelectedTime, timeline?.selectedTime, timelineExtent]);
  const configuredTimelineWindow = timeline?.timeWindow !== undefined
    ? timeline.timeWindow
    : internalTimelineWindow;
  const timelineWindow = useMemo(() => {
    if (!configuredTimelineWindow || !timelineExtent) return null;
    const start = Math.max(timelineExtent.start, configuredTimelineWindow.start);
    const end = Math.min(timelineExtent.end, configuredTimelineWindow.end);
    return start < end ? { start, end } : null;
  }, [configuredTimelineWindow, timelineExtent]);
  const timelineOpen = timeline?.open ?? internalTimelineOpen;
  const changeTimelineSelectedTime = useCallback((timestamp: number) => {
    setInternalTimelineSelectedTime(timestamp);
    timeline?.onSelectedTimeChange?.(timestamp);
  }, [timeline]);
  const changeTimelineWindow = useCallback((window: MapTimeExtent | null) => {
    setInternalTimelineWindow(window);
    timeline?.onTimeWindowChange?.(window);
  }, [timeline]);
  const changeTimelineOpen = useCallback((open: boolean) => {
    setInternalTimelineOpen(open);
    timeline?.onOpenChange?.(open);
  }, [timeline]);

  useEffect(() => {
    const extent = timelineExtent;
    if (!extent) {
      setInternalTimelineRange(null);
      return;
    }
    setInternalTimelineRange((current) => {
      if (!current) return { ...extent };
      const start = Math.max(extent.start, Math.min(current.start, extent.end));
      const end = Math.max(start, Math.min(current.end, extent.end));
      const next = end > start ? { start, end } : { ...extent };
      return current.start === next.start && current.end === next.end ? current : next;
    });
    if (timeline?.selectedTime === undefined) {
      setInternalTimelineSelectedTime((current) => (
        current !== null && current >= extent.start && current <= extent.end
          ? current
          : extent.end
      ));
    }
  }, [timeline?.selectedTime, timelineExtent]);

  const timeFilteredPoints = useMemo(
    () => timelineEnabled
      ? workshopMapPointsAtTime(visibleScene.points, timelineSelectedTime)
      : visibleScene.points,
    [timelineEnabled, timelineSelectedTime, visibleScene.points]
  );
  const viewportFollowPoints = useMemo(
    () => workshopMapViewportFollowPoints(
      viewportFollowObjects ?? [],
      effectiveWidget,
      spatialBindings,
      localTileRuntime.canonicalObjectTypes,
      typeof timeline?.selectedTime === "number" && Number.isFinite(timeline.selectedTime)
        ? timeline.selectedTime
        : timelineSelectedTime
    ),
    [
      effectiveWidget,
      localTileRuntime.canonicalObjectTypes,
      spatialBindings,
      timeline?.selectedTime,
      timelineSelectedTime,
      viewportFollowObjects
    ]
  );
  const viewportFollowSignature = useMemo(
    () => workshopMapAutoZoomTargetSignature(viewportFollowPoints.map((point) => (
      `${point.objectTypeId}:${point.objectId}:${point.position[0]}:${point.position[1]}`
    ))),
    [viewportFollowPoints]
  );
  const filteredVisiblePoints = useMemo(() => timeFilteredPoints.filter((point) => (
    !trackBreadcrumbFilterShape
    || point.trackBreadcrumb !== true
    || workshopMapGeometryIntersectsDrawnShape({
      type: "Point",
      coordinates: [point.position[0], point.position[1]]
    }, trackBreadcrumbFilterShape)
  )), [timeFilteredPoints, trackBreadcrumbFilterShape]);
  const visiblePoints = useMemo(() => workshopMapClusterPoints(
    filteredVisiblePoints,
    currentGeometryZoom
  ), [currentGeometryZoom, filteredVisiblePoints]);
  const visibleHeatmapPoints = useMemo(
    () => visiblePoints.filter((point) => point.displayKind === "heatmap"),
    [visiblePoints]
  );
  const visibleMarkerPoints = useMemo(
    () => visiblePoints.filter((point) => point.displayKind !== "heatmap"),
    [visiblePoints]
  );
  const visibleLines = visibleScene.lines;
  const visibleGeoshapes = useMemo(
    () => timelineEnabled
      ? workshopMapGeoshapesAtTime(timelineSourceGeoshapes, timelineSelectedTime)
      : timelineSourceGeoshapes,
    [timelineEnabled, timelineSelectedTime, timelineSourceGeoshapes]
  );
  const mapSelections = useMemo<MapSelection[]>(() => selectedRuntimeObjects.flatMap((record) => {
    const point = filteredVisiblePoints.find((candidate) => (
      candidate.objectId === record.id && candidate.objectTypeId === record.objectTypeId
    ));
    if (!point) return [];
    const bindingId = point.displayId ?? point.trackBindingId ?? "workshop-map";
    return [{
      objectTypeId: record.objectTypeId,
      objectId: record.id,
      displayName: record.title,
      bindingId,
      point: {
        id: `${record.objectTypeId}:${record.id}`,
        objectId: record.id,
        objectTypeId: record.objectTypeId,
        displayName: record.title,
        bindingId,
        longitude: point.position[0],
        latitude: point.position[1]
      },
      record: workshopPlatformRecordFromRuntimeObject(record)
    }];
  }), [filteredVisiblePoints, selectedRuntimeObjects]);
  const addSearchAroundResults = useCallback((completion: WorkshopMapSearchAroundCompletion) => {
    const { results } = completion;
    const resultObjectTypes = [...new Map(results.map((result) => [
      result.objectType.id,
      result.objectType
    ])).values()];
    const added = workshopMapSearchAroundLayers(
      resultObjectTypes,
      results.map((result) => result.record),
      (objectTypeId) => workshopMapLayerColor(`search-around:${objectTypeId}`)
    );
    setSpatialSearchLayers((current) => added.reduce(
      (layers, layer) => workshopMapMergeSpatialSearchLayer(layers, layer),
      current
    ));
    setSearchAroundDrawings(completion.drawings);
    const series = mapSearchAroundMeasureSeries(
      completion.measures,
      completion.records,
      completion.objectTypes,
      i18n
    );
    setSearchAroundSeries(series);
    if (series.length && timeline?.enabled === true) setInternalTimelineOpen(true);
    const map = mapRef.current;
    if (map && results.length) {
      const bounds = new maplibregl.LngLatBounds();
      results.forEach((result) => bounds.extend([
        result.point.longitude,
        result.point.latitude
      ]));
      if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 88, maxZoom: 13, duration: 500 });
    }
    setSearchAroundOpen(false);
  }, [i18n, timeline?.enabled]);
  const searchAround = useWorkshopMapSearchAround({
    enabled: widget.mapSearchAroundEnabled === true || widget.mapShowSelectionPanel === true,
    onResults: addSearchAroundResults,
    projectId: sourceLineageProjectId?.trim() || undefined,
    searchEnabled: widget.mapSearchAroundEnabled === true,
    selections: mapSelections
  });
  useWorkshopMapBoxSelection({
    enabled: widget.mapAdvancedSelectionEnabled === true,
    loadState: mapState === "ready" ? "ready" : mapState === "loading" ? "loading" : "degraded",
    mapRef,
    onSelect: (records, additive) => {
      if (!additive) {
        publishRuntimeSelection(records);
        return;
      }
      const merged = new Map(
        [...selectedRuntimeObjects, ...records].map((record) => [
          `${record.objectTypeId}:${record.id}`,
          record
        ])
      );
      publishRuntimeSelection([...merged.values()]);
    },
    onTileSelect: (selections, additive) => {
      setTileSelections((current) => {
        let next = current;
        selections.forEach((selection, index) => {
          const selectionAdditive = additive || index > 0;
          next = updateWorkshopTileSelections(next, selection, selectionAdditive);
          const key = workshopTileSelectionKey(selection);
          if (next.some((candidate) => workshopTileSelectionKey(candidate) === key)) {
            pendingTileOutputsRef.current.set(key, selectionAdditive);
          } else {
            pendingTileOutputsRef.current.delete(key);
          }
        });
        return next;
      });
    },
    points: filteredVisiblePoints,
    projectId: sourceLineageProjectId,
    records: localRuntimeObjects,
    tileLayers: localTileRuntime.layers
  });
  const autoZoomObjectSetPoints = useMemo(
    () => workshopMapViewportFollowPoints(
      viewportAutoZoomObjects ?? [],
      effectiveWidget,
      spatialBindings,
      localTileRuntime.canonicalObjectTypes,
      styleSelectedTime
    ),
    [
      effectiveWidget,
      localTileRuntime.canonicalObjectTypes,
      spatialBindings,
      styleSelectedTime,
      viewportAutoZoomObjects
    ]
  );
  const autoZoomTargetPoints = effectiveWidget.mapViewportAutoZoom === "objectSet"
    ? autoZoomObjectSetPoints
    : filteredVisiblePoints;
  const autoZoomTargetPositions = useMemo(() => [
    ...autoZoomTargetPoints.map((point) => point.position),
    ...(effectiveWidget.mapViewportAutoZoom === "objectSet"
      ? []
      : visibleGeoshapes.flatMap((shape) => workshopMapGeometryPositions(shape.geometry)))
  ], [autoZoomTargetPoints, effectiveWidget.mapViewportAutoZoom, visibleGeoshapes]);
  const autoZoomTargetSignature = useMemo(() => workshopMapAutoZoomTargetSignature([
    ...autoZoomTargetPoints.map((point) => (
      `point:${point.layerId ?? ""}:${point.objectTypeId}:${point.objectId}:${point.position[0]}:${point.position[1]}`
    )),
    ...(effectiveWidget.mapViewportAutoZoom === "objectSet" ? [] : visibleGeoshapes.map((shape) => (
      `shape:${shape.layerId ?? ""}:${shape.objectTypeId}:${shape.objectId}:${JSON.stringify(shape.geometry)}`
    )))
  ]), [autoZoomTargetPoints, effectiveWidget.mapViewportAutoZoom, visibleGeoshapes]);
  const spatialObjectTypes = useMemo(
    () => localTileRuntime.canonicalObjectTypes.filter((objectType) => (
      (widget.mapDrawing?.geospatialObjectSearchEnabled === true && Boolean(
        objectType.spatial?.pointBindings.some((binding) =>
          isWgs84MapSpatialReference(binding.spatialReference)
        )
        || objectType.spatial?.shapeBindings?.some((binding) =>
          isWgs84MapSpatialReference(binding.spatialReference)
        )
      ))
      || (widget.mapDrawing?.trackSearchEnabled === true && Boolean(
        objectType.spatial?.trackBindings?.some((binding) =>
          isWgs84MapSpatialReference(binding.spatialReference)
        )
      ))
    )),
    [localTileRuntime.canonicalObjectTypes, widget.mapDrawing?.geospatialObjectSearchEnabled, widget.mapDrawing?.trackSearchEnabled]
  );
  const spatialSearchObjectType = spatialSearchObjectTypeId
    ? spatialObjectTypes.find((objectType) => objectType.id === spatialSearchObjectTypeId) ?? null
    : null;
  const selectIntersectingObjects = useCallback((
    shape: Parameters<typeof workshopMapGeometryIntersectsDrawnShape>[1]
  ) => {
    if (!effectiveLocalLayers.length || !onLayerObjectsSelect) return;
    const selectedKeysByLayer = new Map<string, Set<string>>();
    const addIfIntersecting = (
      layerId: string | undefined,
      objectTypeId: string,
      objectId: string,
      geometry: WorkshopMapGeoJsonGeometry
    ) => {
      if (!layerId) return;
      const layer = effectiveLocalLayers.find((candidate) => candidate.id === layerId);
      if (!layer || layer.locked || !workshopMapGeometryIntersectsDrawnShape(geometry, shape)) return;
      const selectedKeys = selectedKeysByLayer.get(layerId) ?? new Set<string>();
      selectedKeys.add(`${objectTypeId}\n${objectId}`);
      selectedKeysByLayer.set(layerId, selectedKeys);
    };
    for (const point of filteredVisiblePoints) {
      addIfIntersecting(point.layerId, point.objectTypeId, point.objectId, {
        type: "Point",
        coordinates: [point.position[0], point.position[1]]
      });
    }
    for (const geoshape of visibleGeoshapes) {
      addIfIntersecting(
        geoshape.layerId,
        geoshape.objectTypeId,
        geoshape.objectId,
        geoshape.geometry
      );
    }
    for (const layer of effectiveLocalLayers) {
      const selectedKeys = selectedKeysByLayer.get(layer.id) ?? new Set<string>();
      onLayerObjectsSelect(layer.id, layer.records.filter((record) => (
        selectedKeys.has(`${record.objectTypeId}\n${record.id}`)
      )));
    }
  }, [effectiveLocalLayers, filteredVisiblePoints, onLayerObjectsSelect, visibleGeoshapes]);
  async function runSpatialSearch(
    objectType: (typeof spatialObjectTypes)[number],
    query: MapSpatialQuery
  ) {
    if (!spatialSearchShape) return;
    setSpatialSearchObjectTypeId(objectType.id);
    setSpatialSearchRecords([]);
    setSpatialSearchError(null);
    setSpatialSearchLoading(true);
    try {
      const records = await loadAllMapFilteredObjectRecords(
        objectType.id,
        { projectId: sourceLineageProjectId?.trim() || undefined },
        workshopMapSpatialSearchFilterExpression(objectType, spatialSearchShape, query, new Set([
          ...(widget.mapDrawing?.geospatialObjectSearchEnabled === true ? ["point" as const, "shape" as const] : []),
          ...(widget.mapDrawing?.trackSearchEnabled === true ? ["track" as const] : [])
        ]))
      );
      setSpatialSearchRecords(records);
    } catch (error) {
      setSpatialSearchError(
        error instanceof Error ? error.message : i18n.t("map.spatialSearchFailed")
      );
    } finally {
      setSpatialSearchLoading(false);
    }
  }
  const onLayerVisibleObjectsChangeRef = useRef(onLayerVisibleObjectsChange);
  onLayerVisibleObjectsChangeRef.current = onLayerVisibleObjectsChange;
  const drawing = useWorkshopMapDrawing({
    configuration: widget.mapDrawing,
    initialSelectedShapeOutput: drawingSelectedShapeOutput,
    initialShapesOutput: drawingShapesOutput,
    mapRef,
    mapState,
    onDrawnShapeChange,
    onSearchWithin: (shape) => {
      setSpatialSearchShape(shape);
      setSpatialSearchObjectTypeId(null);
      setSpatialSearchRecords([]);
      setSpatialSearchError(sourceLineageProjectId?.trim()
        ? null
        : i18n.t("workshop.map.spatialSearchRequiresProject" as Parameters<typeof i18n.t>[0]));
    },
    onSelectIntersecting: effectiveLocalLayers.length ? selectIntersectingObjects : undefined,
    onFilterTrackBreadcrumbs: (shape) => {
      setTrackBreadcrumbFilterShape((current) => current?.id === shape.id ? null : shape);
    },
    trackBreadcrumbFilterActive: Boolean(trackBreadcrumbFilterShape),
    onSelectedShapeOutputChange: onDrawingSelectedShapeOutputChange,
    onShapesOutputChange: onDrawingShapesOutputChange
  });
  function addSpatialSearchResults(records = spatialSearchRecords) {
    if (!spatialSearchObjectType || !records.length) return;
    const layer = workshopMapSpatialSearchLayer(
      spatialSearchObjectType,
      records,
      objectTypeDisplayName(spatialSearchObjectType, i18n),
      workshopMapLayerColor(spatialSearchObjectType.id)
    );
    setSpatialSearchLayers((current) => workshopMapMergeSpatialSearchLayer(current, layer));
    setSpatialSearchShape(null);
    setSpatialSearchRecords([]);
    setSpatialSearchObjectTypeId(null);
    drawing?.completeOperation();
  }
  const spatialWindowBinding = selectableObjectTypeId
    ? spatialBindings?.[selectableObjectTypeId]
    : undefined;

  const fitMapPositions = useCallback((
    positions: readonly SpatialPosition[],
    focusSource: "markers" | "operator-fit" = "operator-fit"
  ) => {
    const map = mapRef.current;
    if (!map || !positions.length) return;
    const preview = containerRef.current?.closest<HTMLElement>(".workshop-map-preview");
    preview?.setAttribute("data-map-focus-source", focusSource);
    if (positions.length === 1) {
      map.jumpTo({ center: workshopMapLngLat(positions[0]!), zoom: Math.max(map.getZoom(), 10) });
      return;
    }
    const bounds = new maplibregl.LngLatBounds();
    for (const position of positions) bounds.extend(workshopMapLngLat(position));
    map.fitBounds(bounds, { duration: 0, maxZoom: 11, padding: 88 });
  }, []);

  const fitVisibleObjects = useCallback((focusSource: "markers" | "operator-fit" = "operator-fit") => {
    const geoshapePositions = visibleGeoshapes.flatMap((shape) => workshopMapGeometryPositions(shape.geometry));
    fitMapPositions([
      ...visiblePoints.map((point) => point.position),
      ...geoshapePositions
    ], focusSource);
  }, [fitMapPositions, visibleGeoshapes, visiblePoints]);

  useWorkshopMapRuntimeInitialization({
    autoZoomEvaluationKeyRef,
    containerRef,
    mapPresentation,
    mapRef,
    markersRef,
    setBasemapState,
    setMapState,
    setViewportRevision,
    viewportStorageKey,
    widget: effectiveWidget
  });

  useEffect(() => {
    const map = mapRef.current;
    if (
      mapState !== "ready"
      || !map
      || !viewportBoundsOutput
      || viewportBoundsOutput === lastEmittedViewportBoundsRef.current
      || viewportBoundsOutput === lastAppliedViewportBoundsRef.current
    ) return;
    const bounds = workshopMapViewportBoundsFromOutput(viewportBoundsOutput);
    if (!bounds) return;
    lastAppliedViewportBoundsRef.current = viewportBoundsOutput;
    map.fitBounds([
      [bounds.west, bounds.south],
      [bounds.east < bounds.west ? bounds.east + 360 : bounds.east, bounds.north]
    ], { duration: 0, padding: 0 });
  }, [mapState, viewportBoundsOutput]);

  useEffect(() => {
    const map = mapRef.current;
    if (mapState !== "ready" || !map || (!onViewportBoundsOutputChange && !timelineEnabled)) return undefined;
    const emitViewportBounds = () => {
      const bounds = map.getBounds();
      const currentBounds = {
        west: bounds.getWest(),
        south: bounds.getSouth(),
        east: bounds.getEast(),
        north: bounds.getNorth()
      };
      setTimelineViewportBounds(currentBounds);
      if (!onViewportBoundsOutputChange) return;
      const output = workshopMapViewportBoundsOutput(currentBounds);
      if (output === lastEmittedViewportBoundsRef.current) return;
      lastEmittedViewportBoundsRef.current = output;
      onViewportBoundsOutputChange(output);
    };
    if (!viewportBoundsOutput) emitViewportBounds();
    map.on("moveend", emitViewportBounds);
    return () => { map.off("moveend", emitViewportBounds); };
  }, [mapState, onViewportBoundsOutputChange, timelineEnabled, viewportBoundsOutput]);

  useEffect(() => {
    if (mapState !== "ready") return;
    const evaluationKey = [
      effectiveWidget.mapViewportAutoZoom ?? "disabled",
      effectiveWidget.mapViewportAutoZoomOnlyWhenOutside === true ? "outside" : "always",
      viewportFollowPoints.length ? "follow-active" : "follow-inactive",
      autoZoomTargetSignature
    ].join("|");
    if (autoZoomEvaluationKeyRef.current === evaluationKey) return;
    autoZoomEvaluationKeyRef.current = evaluationKey;
    if (viewportFollowPoints.length) return;
    const map = mapRef.current;
    if (!map) return;
    const bounds = map.getBounds();
    if (!workshopMapShouldAutoZoom(effectiveWidget, autoZoomTargetPositions, {
      west: bounds.getWest(),
      south: bounds.getSouth(),
      east: bounds.getEast(),
      north: bounds.getNorth()
    })) return;
    fitMapPositions(autoZoomTargetPositions, "markers");
  }, [
    autoZoomTargetPositions,
    autoZoomTargetSignature,
    effectiveWidget,
    fitMapPositions,
    mapState,
    viewportFollowPoints.length
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (mapState !== "ready" || !map || !viewportFollowPoints.length) return;
    const target = workshopMapViewportFollowTarget(
      viewportFollowPoints.map((point) => point.position)
    );
    if (!target) return;
    if (target.kind === "center") {
      map.easeTo({
        center: target.center,
        duration: WORKSHOP_MAP_ZOOM_DURATION_MS
      });
      return;
    }
    map.fitBounds(target.bounds, {
      duration: WORKSHOP_MAP_ZOOM_DURATION_MS,
      maxZoom: Math.max(map.getZoom(), 10),
      padding: 48
    });
  }, [mapState, viewportFollowPoints, viewportFollowSignature]);

  useEffect(() => {
    const map = mapRef.current;
    const callback = onLayerVisibleObjectsChangeRef.current;
    if (!map || !callback || !localLayers?.length) return;
    const bounds = map.getBounds();
    for (const layer of localLayers) {
      if (!layer.visible || hiddenLocalLayerIds.has(layer.id)) {
        callback(layer.id, []);
        continue;
      }
      const layerPoints = filteredVisiblePoints.filter((point) => (
        point.layerId === layer.id
        && bounds.contains([point.position[0], point.position[1]])
      ));
      const layerGeoshapes = visibleGeoshapes.filter((shape) => (
        shape.layerId === layer.id
        && workshopMapGeometryIntersectsBounds(shape.geometry, bounds)
      ));
      const records = new Map(
        workshopLocalMapVisibleRecords(layer, layerPoints, layerGeoshapes).map((record) => [
          `${record.objectTypeId}:${record.id}`,
          record
        ])
      );
      if (!visibleTileObjects.error) {
        for (const record of visibleTileObjects.recordsByLayerId.get(layer.id) ?? []) {
          const runtimeRecord = workshopRuntimeObjectFromPlatformRecord(record);
          records.set(`${runtimeRecord.objectTypeId}:${runtimeRecord.id}`, runtimeRecord);
        }
      }
      callback(layer.id, [...records.values()]);
    }
  }, [
    hiddenLocalLayerIds,
    localLayers,
    viewportRevision,
    visibleGeoshapes,
    filteredVisiblePoints,
    visibleTileObjects.error,
    visibleTileObjects.recordsByLayerId
  ]);

  useWorkshopMapMarkers({
    activeObjectId,
    advancedSelectionEnabled: widget.mapAdvancedSelectionEnabled === true,
    experimentalLabelPlacement: widget.mapExperimentalLabels === true,
    layers: effectiveLocalLayers,
    mapRef,
    markersRef,
    onLayerObjectSelect,
    onLayerObjectsSelect,
    points: visibleMarkerPoints,
    publishSelection: publishRuntimeSelection,
    recordsByKey: runtimeObjectsByKey,
    selectedObjectKeys,
    selectableObjectTypeId,
    selectObject: selectRuntimeObject,
    zoomDurationMs: WORKSHOP_MAP_ZOOM_DURATION_MS
  });

  useWorkshopMapHeatmapLayers({
    layers: effectiveLocalLayers,
    mapRef,
    points: visibleHeatmapPoints
  });

  useWorkshopMapRuntimeLinks({ lines: visibleLines, mapRef });

  useWorkshopMapSearchAroundEdges({ drawings: searchAroundDrawings, mapRef });

  useWorkshopMapGeoshapeLayer({
    advancedSelectionEnabled: widget.mapAdvancedSelectionEnabled === true,
    geoshapes: visibleGeoshapes,
    layers: effectiveLocalLayers,
    mapRef,
    onLayerObjectSelect,
    selectableObjectTypeId,
    selectObject: selectRuntimeObject
  });

  function toggleLayer(kind: "object" | "link", id: string) {
    const update = kind === "object" ? setHiddenObjectTypeIds : setHiddenLinkTypeIds;
    update((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const hasHiddenLayers = hiddenObjectTypeIds.size > 0
    || hiddenLocalLayerIds.size > 0
    || hiddenLocalDisplayKeys.size > 0
    || hiddenLinkTypeIds.size > 0
    || mapOverlays.overlays.some((overlay) => !overlay.visible);
  const visibleSelectableRecords = useMemo(() => {
    const identities = new Set([
      ...filteredVisiblePoints.map((point) => `${point.objectTypeId}:${point.objectId}`),
      ...visibleGeoshapes.map((shape) => `${shape.objectTypeId}:${shape.objectId}`)
    ]);
    return localRuntimeObjects.filter((record) => (
      identities.has(`${record.objectTypeId}:${record.id}`)
      && (!selectableObjectTypeId || record.objectTypeId === selectableObjectTypeId)
      && !effectiveLocalLayers.some((layer) => (
        layer.locked
        && layer.objectTypeId === record.objectTypeId
        && layer.records.some((candidate) => candidate.id === record.id)
      ))
    ));
  }, [effectiveLocalLayers, filteredVisiblePoints, localRuntimeObjects, selectableObjectTypeId, visibleGeoshapes]);

  return <WorkshopMapWidgetView
    activeObjectId={activeObjectId}
    addSpatialSearchResults={addSpatialSearchResults}
    basemapState={basemapState}
    changeTimelineOpen={changeTimelineOpen}
    changeTimelineSelectedTime={changeTimelineSelectedTime}
    changeTimelineWindow={changeTimelineWindow}
    configuredLocalLayers={configuredLocalLayers}
    configuredOverlayLayers={configuredOverlayLayers}
    containerRef={containerRef}
    drawing={drawing}
    effectiveWidget={effectiveWidget}
    filteredRuntimeObjects={filteredRuntimeObjects}
    filteredVisiblePoints={filteredVisiblePoints}
    fitVisibleObjects={fitVisibleObjects}
    hasHiddenLayers={hasHiddenLayers}
    legendCollapsed={legendCollapsed}
    hiddenLinkTypeIds={hiddenLinkTypeIds}
    hiddenLocalDisplayKeys={hiddenLocalDisplayKeys}
    hiddenLocalLayerIds={hiddenLocalLayerIds}
    hiddenObjectTypeIds={hiddenObjectTypeIds}
    internalTimelineRange={internalTimelineRange}
    linkTypeIds={linkTypeIds}
    lines={lines}
    localChoropleth={localChoropleth}
    localFunctionStyleError={localFunctionStyleError}
    localFunctionStyleRuntime={localFunctionStyleRuntime}
    localRuntimeObjects={localRuntimeObjects}
    localTileRuntime={localTileRuntime}
    mapOverlays={mapOverlays}
    overlayRestoreError={overlayRestoreError}
    mapRef={mapRef}
    mapSelections={mapSelections}
    mapState={mapState}
    objectTypeIds={objectTypeIds}
    objectTypeLabels={objectTypeLabels}
    onActionApplied={onActionApplied}
    onLayerObjectSelect={onLayerObjectSelect}
    onLayerObjectsSelect={onLayerObjectsSelect}
    onObjectSelect={onObjectSelect}
    onSourceOpen={onSourceOpen}
    onTransitionToFullMap={onTransitionToFullMap}
    points={points}
    runtimeBasemap={runtimeBasemap}
    publishRuntimeSelection={publishRuntimeSelection}
    runSpatialSearch={runSpatialSearch}
    searchAround={searchAround}
    searchAroundOpen={searchAroundOpen}
    searchAroundSeries={searchAroundSeries}
    selectRuntimeObject={selectRuntimeObject}
    selectedObjectKeys={selectedObjectKeys}
    selectedRuntimeObjects={selectedRuntimeObjects}
    setHiddenLinkTypeIds={setHiddenLinkTypeIds}
    setHiddenLocalDisplayKeys={setHiddenLocalDisplayKeys}
    setHiddenLocalLayerIds={setHiddenLocalLayerIds}
    setHiddenObjectTypeIds={setHiddenObjectTypeIds}
    setInternalTimelineRange={setInternalTimelineRange}
    setLegendCollapsed={setLegendCollapsed}
    setRuntimeBasemap={setRuntimeBasemap}
    setSearchAroundOpen={setSearchAroundOpen}
    setSearchAroundSeries={setSearchAroundSeries}
    setSpatialSearchError={setSpatialSearchError}
    setSpatialSearchObjectTypeId={setSpatialSearchObjectTypeId}
    setSpatialSearchRecords={setSpatialSearchRecords}
    setSpatialSearchShape={setSpatialSearchShape}
    setTransitionError={setTransitionError}
    setTransitioning={setTransitioning}
    sourceLineageProjectId={sourceLineageProjectId}
    sources={sources}
    spatialObjectTypes={spatialObjectTypes}
    spatialSearchError={spatialSearchError}
    spatialSearchLoading={spatialSearchLoading}
    spatialSearchObjectType={spatialSearchObjectType}
    spatialSearchRecords={spatialSearchRecords}
    spatialSearchShape={spatialSearchShape}
    temporal={temporal}
    timeline={timeline}
    timelineData={timelineData}
    timelineEnabled={timelineEnabled}
    timelineExtent={timelineExtent}
    timelineOpen={timelineOpen}
    timelineSelectedTime={timelineSelectedTime}
    timelineViewportBounds={timelineViewportBounds}
    timelineWindow={timelineWindow}
    tileSelectionHydration={tileSelectionHydration}
    toggleLayer={toggleLayer}
    transitionError={transitionError}
    transitioning={transitioning}
    visibleGeoshapes={visibleGeoshapes}
    visibleLines={visibleLines}
    visibleSelectableRecords={visibleSelectableRecords}
    visiblePoints={visiblePoints}
    viewportFollowPoints={viewportFollowPoints}
    widget={widget}
  />;
}
