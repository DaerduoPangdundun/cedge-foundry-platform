import type { PlatformObjectRecord } from "#shared/objects";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import maplibregl from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { objectTypeDisplayName, propertyDisplayName } from "../../../shared/foundry-model";
import type { ObjectType } from "../../../shared/types";
import {
  mapFindResults,
  mapObjectPoints,
  mapRelatedLinks,
  type MapFindResult,
  type MapObjectPoint,
  spatialSystemSearchObjectTypes
} from "../model/data/mapData";
import {
  mapSearchAroundRelationships,
  type MapSearchAroundRelationship
} from "../model/data/mapLinkMerge";
import { mapSpatialSearchFilterExpression, type MapSpatialQuery } from "../model/add/mapSpatialSearch";
import { parseMapCoordinateQuery } from "../model/navigation/mapNavigation";
import {
  MAP_RESOURCE_TYPE,
  mapResourceBinding,
  savedMapRequiresOntologyCatalog,
  type UnavailableSavedMapLayer,
  writeRecentMapResourceId
} from "../model/resource/mapResource";
import { buildSavedMapState } from "../model/resource/mapStateBuilder";
import { loadMapOntologyCatalog, mapTemplateInstantiationLoaders,
  resolveMapObjectRidRecords, runMapSearchAroundCandidate } from "../runtime/services/mapService";
import { loadMapSearchAroundRelationship } from "../runtime/services/mapSearchAroundService";
import { loadAllMapFilteredObjectRecords, mapProjectScope } from "../runtime/services/mapObjectRecordService";
import { useMapSelectionHydration } from "../runtime/hooks/useMapSelectionHydration";
import type { MapTemplateSaveConfiguration } from "../components/dialogs/MapTemplateSaveDialog";
import type { MapSelectionMenuPosition } from "../components/selection/MapSelectionContextMenu";
import { MAP_TEMPLATE_RESOURCE_TYPE, type SavedMapTemplateState } from "../model/templates/mapTemplate";
import {
  instantiateMapTemplate,
  mapTemplateParameterValuesFromUrl,
  missingMapTemplateParameterIds,
  type MapTemplateParameterValues
} from "../model/templates/mapTemplateInstantiation";
import { mapSearchAroundFunctionEdgeDrawings, mapTemplateSearchAroundEdgeDrawings } from "../model/templates/mapTemplateSearchAroundDisplay";
import { mapSearchAroundFunctionCandidatesForSelections, type MapSearchAroundFunctionCandidate, type MapSearchAroundScalarValues } from "../model/templates/mapSearchAroundFunction";
import type { MapDrawing } from "../model/tools/mapTools";
import {
  type MapHistogramBinning,
  mapHistogramFilteredPointKeys,
  mapHistogramFiltersFromRows,
  mapHistogramTimeSeriesSelection,
  mapSelectionKey,
  mergeMapHistogramFilters,
  type MapHistogramFilter,
  type MapHistogramFilterMode,
  type MapHistogramRow
} from "../model/histogram/mapHistogram";
import {
  mapLayerColors,
  type MapCatalogState,
  type MapLayerState,
  type MapLoadState,
  type MapSearchAroundOverlay,
  type MapSelection
} from "../model/shared/mapTypes";
import { clearMapLayerObjectLoadErrors, createMapLayerId } from "../model/layers/mapLayers";
import { defaultMapLayerStyleForObjectType } from "../model/layers/mapLayerStyle";
import {
  mapSelectionSupportsSearchAround,
  mapSelectionsSupportSearchAround,
  mergeMapSelectionBatch,
  selectMapItemsIntersectingDrawings,
} from "../model/selection/mapSelection";
import { mapSelectedFunctionRuntimeLayers } from "../model/selection/mapSelectionDetails";
import {
  clampMapTimeExtent,
  clampMapSelectedTime,
  mapTimeBindings,
  mapTimeExtentFromIsoValues,
  mapTimeFilteredObjectKeys,
  mapTimeFilteredPointKeys,
  mapTimeSelectionForRange,
  mapTimelineEntries,
  reconcileMapSelectedTime,
  reconcileMapTimeRange,
  type MapTimeExtent,
  type MapTimelineEntry, type MapViewportBounds
} from "../model/time/mapTime";
import { combineMapTimeExtents } from "../model/time/mapTimeSeries";
import { defaultMapSettings, type MapSettings } from "../model/settings/mapSettings";
import {
  MAP_USER_SETTINGS_STORAGE_KEY,
  parseMapUserSettings,
  writeMapUserSettings,
  type MapUserSettings
} from "../model/settings/mapUserSettings";
import { useMapLayerRuntime } from "../runtime/hooks/useMapLayerRuntime";
import { useMapCanvasRuntime } from "../runtime/hooks/useMapCanvasRuntime";
import { useMapLatestPolling } from "../runtime/hooks/useMapLatestPolling";
import { useMapBoxSelectionRuntime } from "../runtime/hooks/useMapBoxSelectionRuntime";
import { useMapNavigationRuntime } from "../runtime/hooks/useMapNavigationRuntime";
import { useMapToolsRuntime } from "../runtime/hooks/useMapToolsRuntime";
import { useMapOverlays } from "../runtime/hooks/useMapOverlays";
import { useMapEmbeddedOutputs } from "../runtime/hooks/useMapEmbeddedOutputs";
import { useMapControlPanelSettings } from "../runtime/hooks/useMapControlPanelSettings";
import { useMapBasemapCatalog } from "../runtime/hooks/useMapBasemapCatalog";
import { useMapFunctionStyleRuntime } from "../runtime/hooks/useMapFunctionStyleRuntime";
import { useMapHistogramRuntime } from "../runtime/hooks/useMapHistogramRuntime";
import { useMapPropertyDomains } from "../runtime/hooks/useMapPropertyDomains";
import { useMapCategoricalCounts } from "../runtime/hooks/useMapCategoricalCounts";
import { useMapTimeExtentRuntime } from "../runtime/hooks/useMapTimeExtentRuntime";
import { useMapTimelineAggregationRuntime } from "../runtime/hooks/useMapTimelineAggregationRuntime";
import { useMapObjectTileProviders } from "../runtime/hooks/useMapObjectTileProviders";
import { useMapObjectTileRuntime } from "../runtime/hooks/useMapObjectTileRuntime";
import { useMapLinkedEventCountRuntime } from "../runtime/hooks/useMapLinkedEventCountRuntime";
import { useMapMediaIconRuntime } from "../runtime/hooks/useMapMediaIconRuntime";
import { useMapObjectRecordRuntime } from "../runtime/hooks/useMapObjectRecordRuntime";
import { useMapLoadPerformance } from "../runtime/hooks/useMapLoadPerformance";
import { useMapChoroplethRuntime } from "../runtime/hooks/useMapChoroplethRuntime";
import { useMapViewportFollow } from "../runtime/hooks/useMapViewportFollow";
import { useMapViewportAutoZoom } from "../runtime/hooks/useMapViewportAutoZoom";
import { useMapSearchAroundMeasureSeries } from "./useMapSearchAroundMeasureSeries";
import { useMapLayerOrderRuntime } from "../runtime/hooks/useMapLayerOrderRuntime";
import { useMapFocusPoint } from "../runtime/hooks/useMapFocusPoint";
import { useMapFindRuntime } from "../runtime/hooks/useMapFindRuntime";
import { useMapSearchAroundFunctions } from "../runtime/hooks/useMapSearchAroundFunctions";
import { mapLogicDefinitionText } from "../model/functions/mapFunctionText";
import { useMapShapeSelectionRuntime } from "../runtime/hooks/useMapShapeSelectionRuntime";
import { mapEmbeddedObjectFilterPointKeys } from "../model/embedded/mapEmbeddedOutputs";
import { applyMapLatestRecordUpdates, hasMapLatestPollingLayers, loadMapLatestRecordUpdates, shouldPollMapLatest } from "../runtime/services/mapLatestPolling";
import { moveMapToRestoredState, readRestorableMapResource, restoreMapResourceLayers } from "../runtime/services/mapResourceRestoration";
import { measureMapPerformance } from "../runtime/services/mapPerformance";
import { mapAppSavingPolicy, type MapAppProps } from "./mapAppShell";
import { useMapAutoSave } from "./useMapAutoSave";
import { useMapSaveWorkflow, type MapSaveResult } from "./mapSaveWorkflow";
import { useSynchronizedMapLayers } from "./useSynchronizedMapLayers";
import { useMapObjectAddition } from "./useMapObjectAddition";
import { useMapLayerSelectionActions } from "./useMapLayerSelectionActions";
import { useMapSavedStyles } from "./useMapSavedStyles";
import { mapInitialResourceKey } from "./useMapInitialResource";
import { useMapInitialResourceRecovery } from "./useMapInitialResourceRecovery";
import { useMapPinnedTimeSeries } from "./useMapPinnedTimeSeries";
import { useMapAppExternalBindings } from "./useMapAppExternalBindings";
import { mapTemporalControls } from "./mapTemporalControls";
import {useMapPresentationImages} from "../runtime/hooks/useMapPresentationImages";
export function useMapAppController({
  actionParameterDefaults,
  applicationRegistry,
  availableActionIds,
  embedded = false,
  embeddedObjectFilters,
  embeddedOptions,
  incompleteInputsMessage,
  onActionApplied,
  onDrawingsChange,
  onDrawingChange,
  onMapCreated,
  onPlaybackPositionChange,
  onPlaybackStateChange,
  onSelectedDrawingChange,
  onSelectedObjectsChange,
  onSelectedTimeChange,
  onTimeWindowChange,
  onVisibleObjectsChange,
  onViewportBoundsChange,
  autoPauseAt,
  drawingShapesInput,
  presentationImages,
  playbackStateInput,
  preferredProjectId,
  resourceBinding,
  selectedDrawingInput,
  selectedDrawingIdInput,
  selectedTimeInput,
  suppliedTemplateParameterValues,
  timeWindowInput, viewportBoundsInput, viewportFollowObjects,
  viewportAutoZoom, viewportAutoZoomObjects, viewportAutoZoomOnlyWhenOutside
}: MapAppProps) {
  const i18n = useI18n();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const settingsRefreshControllerRef = useRef<AbortController | null>(null);
  const hasFittedInitialLayerRef = useRef(false);
  const suppressMoveDirtyRef = useRef(false);
  const selectionDrawingModeRef = useRef(false);
  const projectScope = useMemo(() => resourceBinding?.projectId ? { projectId: resourceBinding.projectId } : mapProjectScope(window.location.search, preferredProjectId), [preferredProjectId, resourceBinding?.projectId]);
  const initialResourceBinding = useMemo(
    () => resourceBinding ?? mapResourceBinding(window.location.search),
    [resourceBinding?.projectId, resourceBinding?.resourceId, resourceBinding?.resourceName, resourceBinding?.resourceType]
  );
  const initialResourceKey = mapInitialResourceKey(initialResourceBinding);
  const [activeLeftPanel, setActiveLeftPanel] = useState("layers");
  const [currentZoom, setCurrentZoom] = useState(1);
  const [viewportBounds, setViewportBounds] = useState<MapViewportBounds | null>(null);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [timelinePlaying, setTimelinePlaying] = useState(false);
  const [selectedTime, setSelectedTime] = useState<number | null>(null);
  const [latestTime, setLatestTime] = useState(false);
  const [timeRange, setTimeRange] = useState<MapTimeExtent | null>(null);
  const [timeFilter, setTimeFilter] = useState<MapTimeExtent | null>(null);
  const [timeSettings, setTimeSettings] = useState<MapSettings>(
    defaultMapSettings
  );
  const [userSettings, setUserSettings] = useState<MapUserSettings>(() => (
    parseMapUserSettings(window.localStorage.getItem(MAP_USER_SETTINGS_STORAGE_KEY))
  ));
  const mapPolicy = useMapControlPanelSettings({
    applyDefaults: ![MAP_RESOURCE_TYPE, MAP_TEMPLATE_RESOURCE_TYPE].includes(initialResourceBinding.resourceType ?? ""),
    setMapSettings: setTimeSettings,
    setUserSettings
  });
  const mapBasemaps = useMapBasemapCatalog(timeSettings.basemap, !initialResourceKey && mapPolicy.ready, mapPolicy.settings.baseMaps.platformManagedEnabled, setTimeSettings);
  const [loadState, setLoadState] = useState<MapLoadState>("loading");
  const [catalogState, setCatalogState] = useState<MapCatalogState>({
    status: "loading",
    catalog: null
  });
  const { layers, layersRef, setLayers } = useSynchronizedMapLayers();
  const [unavailableLayers, setUnavailableLayers] = useState<UnavailableSavedMapLayer[]>([]);
  const [selectionMenuPosition, setSelectionMenuPosition] = (
    useState<MapSelectionMenuPosition | null>(null)
  );
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [selections, setSelections] = useState<MapSelection[]>([]);
  const [mapResource, setMapResource] = useState<PlatformProjectResourceRecord | null>(null);
  const [mapTitle, setMapTitle] = useState(initialResourceKey
    ? initialResourceBinding.resourceName ?? i18n.t("map.savedMap")
    : i18n.t("map.unsavedMap"));
  const {
    catalogReloadToken, loadedInitialResource, markInitialResourceFailure, markInitialResourceRestored, resourceError, resourceLoading,
    resourceUnavailable, restoredResourceIdRef, retryInitialResource,
    setResourceError, setResourceLoading
  } = useMapInitialResourceRecovery({
    binding: initialResourceBinding,
    invalidResourceMessage: i18n.t("map.invalidResource"),
    resourceKey: initialResourceKey
  });
  const [pollingError, setPollingError] = useState<string | null>(null);
  const [saveDialogTarget, setSaveDialogTarget] = useState<"map" | "template" | null>(null);
  const [activeTemplate, setActiveTemplate] = useState<SavedMapTemplateState | null>(null);
  const [templateParameterValues, setTemplateParameterValues] = (
    useState<MapTemplateParameterValues | null>(
      suppliedTemplateParameterValues ?? null
    )
  );
  const [templateParameterDialogOpen, setTemplateParameterDialogOpen] = useState(false);
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saving, setSaving] = useState(false);
  const { save: saveMapInEditor, getPendingSave, saveConflict } = useMapSaveWorkflow(initialResourceKey, projectScope.projectId, setSaving);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [findQuery, setFindQuery] = useState("");
  const [histogramQuery, setHistogramQuery] = useState("");
  const [histogramFilters, setHistogramFilters] = useState<MapHistogramFilter[]>([]);
  const [histogramBinning, setHistogramBinning] = useState<Record<string, MapHistogramBinning>>({});
  const [searchAroundOpen, setSearchAroundOpen] = useState(false);
  const [searchAroundLoading, setSearchAroundLoading] = useState(false);
  const [searchAroundResults, setSearchAroundResults] = useState<MapFindResult[]>([]);
  const [searchAroundError, setSearchAroundError] = useState<string | null>(null);
  const [searchAroundOverlay, setSearchAroundOverlay] = useState<MapSearchAroundOverlay | null>(null);
  const searchAroundFunctions = useMapSearchAroundFunctions(projectScope.projectId);
  const [spatialSearchDrawing, setSpatialSearchDrawing] = useState<MapDrawing | null>(null);
  const [spatialSearchObjectType, setSpatialSearchObjectType] = useState<ObjectType | null>(null);
  const [spatialSearchRecords, setSpatialSearchRecords] = useState<PlatformObjectRecord[]>([]);
  const [spatialSearchLoading, setSpatialSearchLoading] = useState(false);
  const [spatialSearchError, setSpatialSearchError] = useState<string | null>(null);
  useMapObjectTileProviders({
    autoThreshold: mapPolicy.settings.dataLoading.objectTileAutoThreshold,
    layers,
    scope: projectScope,
    setLayers
  });
  useMapObjectRecordRuntime({
    fallbackError: i18n.t("map.objectQueryFailed"), layers,
    scope: projectScope, setLayers
  });
  const selectionHydration = useMapSelectionHydration({
    scope: projectScope,
    selections,
    setSelections
  });
  useMapViewportFollow({ layers, loadState, mapRef, selectedTime, targets: viewportFollowObjects });
  const savingPolicy = mapAppSavingPolicy({ embedded, embeddedOptions });
  const saveMapRef = useRef<(name: string, templateConfiguration?: MapTemplateSaveConfiguration, autoSave?: boolean) => Promise<MapSaveResult | undefined>>(async () => undefined);
  const {
    dirty,
    readChanges,
    setDirty,
    captureRevision,
    completeRevision,
    blockRevision
  } = useMapAutoSave({
    enabled: savingPolicy.enabled,
    suspended: saveConflict,
    mapTitle,
    resourceId: mapResource?.resourceId,
    resourceLoading,
    resourceType: mapResource?.resourceType,
    saving,
    supportedResourceType: MAP_RESOURCE_TYPE,
    onAutoSave: () => void saveMapRef.current(mapTitle, undefined, true)
  });
  const unavailableLayerIds = useMemo(() => new Set(unavailableLayers.map(({ layer }) => layer.id)), [unavailableLayers]);
  const mapSavedStyles = useMapSavedStyles({ defaultName: i18n.t("map.defaultStyling"), layers, setDirty, setLayers, unavailableLayerIds });
  const selection = selections.at(-1) ?? null;
  useEffect(() => {
    if (searchAroundOpen && !mapSelectionsSupportSearchAround(selections)) {
      setSearchAroundOpen(false);
      setSearchAroundError(null);
      setSearchAroundResults([]);
    }
  }, [searchAroundOpen, selections]);
  const canSelectCurrentType = (
    selections.length > 0
    && new Set(selections.map((selected) => selected.objectTypeId)).size === 1
    && selections.every((selected) => selected.renderSource !== "tile")
  );
  const coordinateMatch = useMemo(
    () => parseMapCoordinateQuery(findQuery),
    [findQuery]
  );
  const findRuntime = useMapFindRuntime(layers, findQuery, projectScope);
  const findResults = findRuntime.results;
  const selectedRuntimeLayers = useMemo(() => mapSelectedFunctionRuntimeLayers(layers, selections), [layers, selections]);
  const pinnedTimeSeries = useMapPinnedTimeSeries({ i18n, layers: selectedRuntimeLayers, setDirty, setSelectedTime, setTimelineOpen });
  const searchAroundMeasures = useMapSearchAroundMeasureSeries({ active: Boolean(searchAroundOverlay), i18n,
    objectTypes: catalogState.catalog?.canonicalObjectTypes ?? [], pinned: pinnedTimeSeries, setDirty });
  const timeBindings = useMemo(() => mapTimeBindings(layers), [layers]);
  const timelineEntries = useMemo(
    () => mapTimelineEntries(layers, timeBindings),
    [layers, timeBindings]
  );
  const timeExtentRuntime = useMapTimeExtentRuntime(
    timeBindings,
    timelineEntries,
    layers,
    projectScope
  );
  const timeExtent = combineMapTimeExtents(timeExtentRuntime.extent, searchAroundMeasures.extent);
  const { changeSelectedTime, changeTimeFilter, changeTimeRange, viewLatestTime } = mapTemporalControls({ onSelectedTimeChange, onTimeWindowChange, selectedTime, setDirty, setLatestTime, setSelectedTime, setTimeFilter, setTimeRange, timeExtent, timeFilter, timeRange });
  const timelineAggregation = useMapTimelineAggregationRuntime({
    bindings: timeBindings, enabled: timelineOpen, extent: timeExtent,
    layers, scope: projectScope });
  const pollingEnabled = shouldPollMapLatest(layers, latestTime, resourceLoading);
  const refreshTrackLayers = useCallback(async (
    timeSeriesBuckets: number,
    signal: AbortSignal
  ) => {
    const updates = await loadMapLatestRecordUpdates(
      layersRef.current,
      projectScope,
      timeSeriesBuckets,
      signal
    );
    if (signal.aborted) return;
    setLayers((current) => applyMapLatestRecordUpdates(current, updates));
    setPollingError(null);
  }, [projectScope]);
  const refreshLatestLayers = useCallback(
    (signal: AbortSignal) => refreshTrackLayers(
      timeSettings.timeSeriesBuckets,
      signal
    ),
    [refreshTrackLayers, timeSettings.timeSeriesBuckets]
  );
  const handlePollingError = useCallback((error: unknown) => {
    setPollingError(
      error instanceof Error ? error.message : i18n.t("map.pollingFailed")
    );
  }, [i18n]);
  useMapLatestPolling({
    enabled: pollingEnabled,
    intervalSeconds: timeSettings.pollingIntervalSeconds,
    onError: handlePollingError,
    refresh: refreshLatestLayers
  });
  const timeFilteredPointKeys = useMemo(
    () => mapTimeFilteredPointKeys(layers, timeBindings, timeFilter),
    [layers, timeBindings, timeFilter]
  );
  const timeFilteredObjectKeys = useMemo(
    () => mapTimeFilteredObjectKeys(layers, timeBindings, timeFilter),
    [layers, timeBindings, timeFilter]
  );
  const histogramRuntime = useMapHistogramRuntime({
    enabled: activeLeftPanel === "histogram",
    binningBySection: histogramBinning,
    filters: histogramFilters,
    layers,
    locale: i18n.locale,
    objectTypeLabel: (layer) => objectTypeDisplayName(layer.objectType, i18n),
    objectTypePropertyLabel: i18n.t("map.objectType"),
    propertyLabel: (layer, propertyId) => {
      const property = layer.objectType.properties.find(
        (candidate) => candidate.id === propertyId
      );
      return property ? propertyDisplayName(property, i18n) : propertyId;
    },
    query: histogramQuery,
    scope: projectScope,
    selections,
    selectedTime, timeRange: timeRange ?? timeExtent,
    timeSeriesPropertyLabel: i18n.t("map.timeSeriesValue")
  });
  const histogramSections = histogramRuntime.sections;
  const filteredPointKeys = useMemo(() => {
    const filtered = mapHistogramFilteredPointKeys(layers, histogramFilters, mapHistogramTimeSeriesSelection(selectedTime, timeRange ?? timeExtent));
    for (const key of timeFilteredPointKeys) filtered.add(key);
    for (const key of mapEmbeddedObjectFilterPointKeys(layers, embeddedObjectFilters)) {
      filtered.add(key);
    }
    return filtered;
  }, [embeddedObjectFilters, histogramFilters, layers, selectedTime, timeExtent, timeFilteredPointKeys, timeRange]);
  useMapViewportAutoZoom({ excludedPointKeys: filteredPointKeys, layers, loadState, mapRef, mode: viewportAutoZoom, onlyWhenOutside: viewportAutoZoomOnlyWhenOutside, selectedTime, targets: viewportAutoZoomObjects });
  useMapEmbeddedOutputs({
    filteredPointKeys,
    layers,
    loadState,
    mapRef,
    onSelectedObjectsChange,
    onVisibleObjectsChange,
    selections, scope: projectScope
  });
  useMapCanvasRuntime({
    basemap: timeSettings.basemap,
    basemapDefinition: mapPolicy.settings.baseMaps.platformManagedEnabled
      ? mapBasemaps.definition
      : null,
    enabled: mapPolicy.ready,
    initialViewport: mapPolicy.settings.defaultViewport,
    mapContainerRef,
    mapRef,
    suppressMoveDirtyRef,
    onDirty: () => setDirty(true),
    onLoadStateChange: setLoadState,
    onViewportBoundsChange: (bounds) => {
      setViewportBounds(bounds);
      onViewportBoundsChange?.(bounds);
    },
    onZoomChange: setCurrentZoom
  });
  const mapTools = useMapToolsRuntime({
    captureName: mapTitle,
    loadState,
    mapRef,
    measurementUnits: userSettings.units,
    onAnnotationSelect: (annotation, additive) => {
      if (!annotation || additive) return;
      setSelections([]);
      setSelectionMenuPosition(null);
    },
    onDrawingComplete: (drawing) => {
      if (selectionDrawingModeRef.current) {
        selectionDrawingModeRef.current = false;
        setSelections(selectMapItemsIntersectingDrawings(layers, [drawing], filteredPointKeys));
      }
      onDrawingChange?.(drawing);
    },
    onPersistentChange: () => setDirty(true)
  });
  const mapNavigation = useMapNavigationRuntime({
    annotations: mapTools.annotations,
    layers,
    loadState,
    mapRef,
    selectedAnnotations: mapTools.selectedAnnotations,
    selections
  });
  const { changeTimelinePlaying } = useMapAppExternalBindings({
    drawingShapesInput,
    loadState,
    mapRef,
    mapTools,
    onDrawingsChange,
    onPlaybackStateChange,
    onSelectedDrawingChange,
    playbackStateInput,
    resourceLoading,
    selectedDrawingInput,
    selectedDrawingIdInput,
    selectedTime,
    selectedTimeInput,
    setLatestTime,
    setSelectedTime,
    setTimeRange,
    setTimelinePlaying,
    suppressMoveDirtyRef,
    timeExtent,
    timeRange,
    timeWindowInput,
    timelinePlaying,
    viewportBoundsInput
  });
  const markDirty = useCallback(() => setDirty(true), []);
  const mapOverlays = useMapOverlays({
    loadState, mapRef,
    onDirty: markDirty,
    onSelect: (overlaySelection, additive) =>
      focusMapPoint(overlaySelection.point, overlaySelection.record, additive),
    projectId: projectScope.projectId, selectionEnabled: mapTools.activeTool === "select"
  });
  useEffect(() => {
    if (!latestTime) setPollingError(null);
  }, [latestTime]);
  useEffect(() => () => settingsRefreshControllerRef.current?.abort(), []);
  useEffect(() => {
    if (!timeExtent) {
      setSelectedTime(null);
      setLatestTime(false);
      setTimelineOpen(false);
      setTimeRange(null);
      setTimeFilter(null);
      return;
    }
    setSelectedTime((current) => reconcileMapSelectedTime(current, timeExtent, latestTime));
    setTimeRange((current) => reconcileMapTimeRange(current, timeExtent, latestTime));
    setTimeFilter((current) => (
      current ? clampMapTimeExtent(current, timeExtent) : null
    ));
  }, [latestTime, timeExtent]);
  useEffect(() => {
    if (!timeRange) return;
    setSelectedTime((current) => current === null ? timeRange.end : clampMapSelectedTime(current, timeRange));
  }, [timeRange]);
  useEffect(() => {
    const controller = new AbortController();
    setCatalogState({ status: "loading", catalog: null });
    loadMapOntologyCatalog(projectScope, controller.signal)
      .then((catalog) => {
        if (!controller.signal.aborted) setCatalogState({ status: "ready", catalog });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setCatalogState({
          status: "error",
          catalog: null,
          message: error instanceof Error ? error.message : i18n.t("map.catalogUnavailable")
        });
      });
    return () => controller.abort();
  }, [catalogReloadToken, i18n, projectScope]);
  useEffect(() => {
    if (
      !initialResourceKey
      || loadedInitialResource?.key !== initialResourceKey
      || restoredResourceIdRef.current === initialResourceBinding.resourceId
    ) {
      return undefined;
    }
    const controller = new AbortController();
    const restore = async () => {
      const response = loadedInitialResource.response;
      const restorable = readRestorableMapResource(response.resource);
      if (!restorable) throw new Error(i18n.t("map.invalidResource"));
      const { template, migratedLegacyMap } = restorable;
      let persisted = restorable.state;
      const catalog = catalogState.catalog;
      if ((template || savedMapRequiresOntologyCatalog(persisted)) && !catalog) {
        if (catalogState.status === "error") throw new Error(catalogState.message);
        return;
      }
      if (template && catalog) {
        const values = templateParameterValues
          ?? mapTemplateParameterValuesFromUrl(window.location.search, template.parameters);
        setActiveTemplate(template);
        if (!templateParameterValues) setTemplateParameterValues(values);
        if (missingMapTemplateParameterIds(template.parameters, values).length) {
          if (embedded) setResourceError(incompleteInputsMessage ?? i18n.t("map.templateInvalidParameters"));
          else setTemplateParameterDialogOpen(true);
          setResourceLoading(false);
          return;
        }
        persisted = await instantiateMapTemplate(
          template,
          values,
          mapTemplateInstantiationLoaders(
            initialResourceBinding.projectId!,
            [...catalog.canonicalObjectTypes, ...catalog.draftObjectTypes].map((objectType) => objectType.id)
          ),
          controller.signal
        );
      } else {
        setActiveTemplate(null);
      }
      const [{ layers: restoredLayers, unavailableLayers: restoredUnavailableLayers }] = await Promise.all([
        catalog ? restoreMapResourceLayers({
          catalog,
          fallbackError: i18n.t("map.layerLoadFailed"),
          layerName: (objectType) => objectTypeDisplayName(objectType, i18n),
          persisted,
          projectScope,
          signal: controller.signal
        }) : { layers: [], unavailableLayers: [] },
        mapOverlays.restore(persisted.overlays ?? [], controller.signal)
      ]);
      if (controller.signal.aborted) return;
      setLayers(restoredLayers);
      setUnavailableLayers(restoredUnavailableLayers);
      pinnedTimeSeries.restore(persisted.time?.series ?? []);
      searchAroundMeasures.restore(persisted.searchAround?.measures, restoredLayers);
      mapSavedStyles.restore(persisted.savedStyles ?? [], persisted.activeSavedStyleId);
      mapTools.replaceDrawings([...persisted.drawings, ...mapTemplateSearchAroundEdgeDrawings(persisted.searchAround, restoredLayers)]);
      mapTools.replaceAnnotations(persisted.annotations);
      setTimelineOpen(persisted.time?.timelineOpen === true || Boolean(persisted.searchAround?.measures.length));
      setLatestTime(persisted.time?.latest === true);
      setSelectedTime(persisted.time?.selectedTime
        ? Date.parse(persisted.time.selectedTime)
        : null);
      setTimeRange(mapTimeExtentFromIsoValues(
        persisted.time?.rangeStart,
        persisted.time?.rangeEnd
      ));
      setTimeFilter(mapTimeExtentFromIsoValues(
        persisted.time?.filterStart,
        persisted.time?.filterEnd
      ));
      setTimeSettings(persisted.settings);
      setMapResource(template ? null : response.resource);
      setMapTitle(response.resource.name);
      if (!template) {
        writeRecentMapResourceId(
          window.localStorage,
          response.resource.projectId,
          response.resource.resourceId
        );
      }
      const map = mapRef.current;
      if (map) {
        suppressMoveDirtyRef.current = true;
        map.once("idle", () => {
          suppressMoveDirtyRef.current = false;
        });
        moveMapToRestoredState(map, persisted.viewport, restoredLayers, template?.interface.flyToObjects === true);
        hasFittedInitialLayerRef.current = true;
      }
      markInitialResourceRestored(response.resource.resourceId);
      setDirty(Boolean(template) || migratedLegacyMap);
    };
    void measureMapPerformance(
      "resource_restore",
      { operation: "initial" },
      restore
    ).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      controller.abort();
      const message = error instanceof Error ? error.message : i18n.t("map.invalidResource");
      markInitialResourceFailure(message);
    });
    return () => controller.abort();
  }, [catalogState, embedded, i18n, incompleteInputsMessage, initialResourceBinding, initialResourceKey, loadedInitialResource, mapOverlays.restore, mapSavedStyles.restore, mapTools.replaceDrawings, markInitialResourceFailure, markInitialResourceRestored, projectScope, templateParameterValues]);
  const spatialObjectTypes = spatialSystemSearchObjectTypes(catalogState.catalog);
  const relatedLinks = selections.length === 1 && selection ? mapRelatedLinks(catalogState.catalog, selection.objectTypeId) : [];
  const searchAroundRelationships = selections.length === 1 && selection
    ? mapSearchAroundRelationships(catalogState.catalog, selection.objectTypeId) : [];
  const searchAroundFunctionCandidates = useMemo(() => mapSearchAroundFunctionCandidatesForSelections(searchAroundFunctions.candidates, selections), [searchAroundFunctions.candidates, selections]);
  const selectedObjectType = selection && catalogState.status === "ready"
    ? catalogState.catalog.canonicalObjectTypes.find(
      (objectType) => objectType.id === selection.objectTypeId
    )
    : undefined;
  const focusMapPoint = useMapFocusPoint({
    clearAnnotationSelection: mapTools.clearAnnotationSelection,
    mapRef,
    setSelectionMenuPosition,
    setSelections
  });

  const mapFunctionStyles = useMapFunctionStyleRuntime(
    selectedRuntimeLayers,
    projectScope.projectId,
    selections
  );
  useMapLoadPerformance({
    catalogStatus: catalogState.status,
    functionPendingRequestCount: mapFunctionStyles.pendingRequestCount,
    layers,
    loadState,
    overlayLoading: mapOverlays.loading,
    projectId: projectScope.projectId,
    resourceId: initialResourceBinding.resourceId,
    resourceLoading
  });
  const mapPropertyDomains = useMapPropertyDomains(layers, projectScope);
  const mapCategoricalCounts = useMapCategoricalCounts(layers, projectScope);
  useMapMediaIconRuntime({ layers, loadState, mapRef, projectId: projectScope.projectId });
  useMapObjectTileRuntime({
    categoricalCountsByLayerId: mapCategoricalCounts.countsByLayerId,
    layers, loadState, mapRef, propertyDomains: mapPropertyDomains.domains, selections
  });
  const mapLinkedEventCounts = useMapLinkedEventCountRuntime({
    catalog: catalogState.catalog,
    layers,
    loadState,
    mapRef,
    projectId: projectScope.projectId,
    selectedTime
  });
  const mapChoropleth = useMapChoroplethRuntime({
    layers,
    loadState,
    mapRef,
    scope: projectScope,
    selections,
    onSelect: (nextSelection, additive) => focusMapPoint(
      nextSelection.point, undefined, additive, nextSelection.renderSource
    )
  });
  const { removeRuntimeLayer } = useMapLayerRuntime({
    annotations: mapTools.annotations,
    experimentalLabels: timeSettings.experimentalLabels,
    filteredObjectKeys: timeFilteredObjectKeys,
    filteredPointKeys,
    functionValuesByLayerId: mapFunctionStyles.valuesByLayerId,
    linkedEventCountsByLayerId: mapLinkedEventCounts.countsByLayerId,
    layers,
    loadState,
    mapRef,
    propertyDomains: mapPropertyDomains.domains,
    onHitSelect: (batch, annotationIds, additive) => {
      setSelections((current) => mergeMapSelectionBatch(current, batch, additive));
      mapTools.selectAnnotations(annotationIds, additive);
    },
    onOpenSelectionMenu: setSelectionMenuPosition,
    onClearSelection: () => {
      setSelectionMenuPosition(null);
      setSelections([]);
      mapTools.clearAnnotationSelection();
    },
    onSelect: focusMapPoint,
    selectionEnabled: mapTools.activeTool === "select",
    selectedTime,
    timeBindings,
    timeRange: timeRange ?? timeExtent,
    selections,
    searchAroundOverlay
  });
  useMapLayerOrderRuntime({ layers, loadState, mapRef, overlays: mapOverlays.overlays });
  useMapPresentationImages({images:presentationImages,loadState,mapRef});
  const {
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
  } = useMapLayerSelectionActions({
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
  });
  useMapBoxSelectionRuntime({
    annotations: mapTools.annotations,
    layers,
    loadState,
    mapRef,
    onBoxSelect: selectItemsInBox
  });
  const shapeSelection = useMapShapeSelectionRuntime({
    drawing: mapTools.activeDrawing,
    excludedKeys: filteredPointKeys,
    fallbackError: i18n.t("map.spatialSearchFailed"),
    layers,
    scope: projectScope,
    setSelections
  });
  const { addAllObjects, addSelectedObjects } = useMapObjectAddition({
    focusMapPoint,
    hasFittedInitialLayerRef,
    mapRef,
    projectScope,
    setAddDialogOpen,
    setDirty,
    setLayers
  });

  function focusFindResult(result: MapFindResult, additive = false) {
    focusMapPoint(result.point, result.record, additive);
  }

  function selectHistogramRows(rows: MapHistogramRow[], additive: boolean) {
    setSelectionMenuPosition(null);
    const rowSelections = rows.flatMap((row) => row.selections);
    const nextSelections = additive ? [...selections, ...rowSelections] : rowSelections;
    const unique = new Map(nextSelections.map((selected) => [
      mapSelectionKey(selected),
      selected
    ]));
    setSelections([...unique.values()]);
  }

  function applyHistogramFilter(
    mode: MapHistogramFilterMode,
    rows: MapHistogramRow[]
  ) {
    const incoming = mapHistogramFiltersFromRows(rows, mode);
    setHistogramFilters((current) => mergeMapHistogramFilters(current, incoming));
  }

  async function runSearchAround(relationship: MapSearchAroundRelationship) {
    if (
      !mapSelectionSupportsSearchAround(selection)
      || catalogState.status !== "ready"
    ) return;
    setSearchAroundLoading(true);
    setSearchAroundError(null);
    setSearchAroundResults([]);
    searchAroundMeasures.clear();
    try {
      const response = await loadMapSearchAroundRelationship({
        relationship, selection, catalog: catalogState.catalog, scope: projectScope,
        limit: mapPolicy.settings.dataLoading.searchAroundLimit
      });
      const results = response.results;
      setSearchAroundResults(results);
      if (!response.recordCount) setSearchAroundError(i18n.t("map.noRelatedObjects"));
      else if (!results.length) {
        setSearchAroundError(i18n.t("map.noMappableRelatedObjects"));
      } else {
        if (relationship.kind === "direct" && response.kind === "direct") {
          setSearchAroundOverlay({ kind: "link", related: relationship, origin: selection.point, results });
        } else if (relationship.kind === "merged" && response.kind === "merged") {
          mapTools.addDrawings(response.drawings);
          setSearchAroundOverlay({ kind: "merged-link", relationship,
            drawingIds: response.drawings.map((item) => item.id), eventMarkers: response.eventMarkers, results });
        } else throw new Error("Map Search Around relationship changed during traversal");
        setSearchAroundOpen(false);
        setActiveLeftPanel("layers");
        const map = mapRef.current;
        if (map) {
          const bounds = new maplibregl.LngLatBounds([
            selection.point.longitude,
            selection.point.latitude
          ], [
            selection.point.longitude,
            selection.point.latitude
          ]);
          results.forEach((result) => bounds.extend([
            result.point.longitude,
            result.point.latitude
          ]));
          map.fitBounds(bounds, { padding: 120, maxZoom: 13, duration: 500 });
        }
      }
    } catch (error) {
      setSearchAroundError(error instanceof Error ? error.message : i18n.t("map.searchAroundFailed"));
    } finally {
      setSearchAroundLoading(false);
    }
  }

  async function runFunctionSearchAround(
    candidate: MapSearchAroundFunctionCandidate,
    scalarValues: MapSearchAroundScalarValues
  ) {
    if (
      !mapSelectionsSupportSearchAround(selections)
      || catalogState.status !== "ready"
      || !searchAroundFunctionCandidates.includes(candidate)
    ) return;
    const sourceObjectIds = selections.map((selected) => selected.objectId);
    setSearchAroundLoading(true);
    setSearchAroundError(null);
    setSearchAroundResults([]);
    searchAroundMeasures.clear();
    try {
      const response = await runMapSearchAroundCandidate(
        candidate,
        sourceObjectIds,
        scalarValues,
        projectScope
      );
      const resolved = await resolveMapObjectRidRecords(
        response.objectRids,
        catalogState.catalog.canonicalObjectTypes.map((objectType) => objectType.id),
        projectScope
      );
      if (resolved.identities.length !== response.objectRids.length) {
        throw new Error(
          `Map Search Around returned unresolved object RIDs: ${
            response.objectRids.length - resolved.identities.length
          }`
        );
      }
      const results = mapFindResults(resolved.records, catalogState.catalog);
      const returnedMeasureSeries = searchAroundMeasures.apply(response, resolved.identities, resolved.records);
      setSearchAroundResults(results);
      if (!resolved.records.length) {
        setSearchAroundError(i18n.t("map.noRelatedObjects"));
        return;
      }
      if (!results.length) {
        setSearchAroundError(i18n.t("map.noMappableRelatedObjects"));
        return;
      }
      const drawings = mapSearchAroundFunctionEdgeDrawings(
        candidate.definition.id,
        response,
        resolved.identities,
        results.map((result) => result.point)
      );
      mapTools.addDrawings(drawings);
      setSearchAroundOverlay({
        kind: "function",
        title: mapLogicDefinitionText(candidate.definition.title, candidate.definition.id),
        drawingIds: drawings.map((drawing) => drawing.id),
        results
      });
      if (returnedMeasureSeries.length) setTimelineOpen(true);
      setSearchAroundOpen(false);
      setActiveLeftPanel("layers");
      const map = mapRef.current;
      if (map) {
        const bounds = new maplibregl.LngLatBounds();
        results.forEach((result) => bounds.extend([
          result.point.longitude,
          result.point.latitude
        ]));
        if (!bounds.isEmpty()) {
          map.fitBounds(bounds, { padding: 120, maxZoom: 13, duration: 500 });
        }
      }
    } catch (error) {
      setSearchAroundError(
        error instanceof Error ? error.message : i18n.t("map.searchAroundFailed")
      );
    } finally {
      setSearchAroundLoading(false);
    }
  }

  async function runSpatialSearch(objectType: ObjectType, query: MapSpatialQuery) {
    if (!spatialSearchDrawing) return;
    setSpatialSearchObjectType(objectType);
    setSpatialSearchRecords([]);
    setSpatialSearchError(null);
    setSpatialSearchLoading(true);
    try {
      const records = await loadAllMapFilteredObjectRecords(
        objectType.id,
        projectScope,
        mapSpatialSearchFilterExpression(objectType, spatialSearchDrawing, query)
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

  function addSpatialSearchResults(selectedRecords = spatialSearchRecords) {
    if (!spatialSearchObjectType || !selectedRecords.length) return;
    const objectType = spatialSearchObjectType;
    const records = selectedRecords;
    setLayers((current) => {
      const existing = current.find((layer) => layer.objectType.id === objectType.id);
      if (!existing) {
        return [...current, {
          id: createMapLayerId(objectType.id),
          name: objectTypeDisplayName(objectType, i18n),
          objectType,
          records,
          points: mapObjectPoints(records, objectType),
          excludedObjectIds: [],
          status: "ready",
          visible: true,
          locked: false,
          color: mapLayerColors[current.length % mapLayerColors.length]!,
          style: defaultMapLayerStyleForObjectType(objectType)
        }];
      }
      const merged = new Map(
        [...existing.records, ...records].map((record) => [
          `${record.objectTypeId}:${record.objectId}`,
          record
        ])
      );
      const mergedRecords = [...merged.values()];
      const restoredObjectIds = new Set(records.map((record) => record.objectId));
      return current.map((layer) => layer.id === existing.id
        ? {
            ...layer,
            records: mergedRecords,
            points: mapObjectPoints(mergedRecords, objectType),
            excludedObjectIds: layer.excludedObjectIds.filter(
              (objectId) => !restoredObjectIds.has(objectId)
            ),
            status: "ready",
            message: undefined,
            ...clearMapLayerObjectLoadErrors(layer, restoredObjectIds)
          }
        : layer);
    });
    setDirty(true);
    setSpatialSearchDrawing(null);
    setSpatialSearchObjectType(null);
    setSpatialSearchRecords([]);
    setActiveLeftPanel("layers");
  }
  function openSpatialSearch(drawing: MapDrawing) {
    setSpatialSearchDrawing(drawing);
    setSpatialSearchObjectType(null);
    setSpatialSearchRecords([]);
    setSpatialSearchError(null);
  }
  function selectTimelineEntry(entry: MapTimelineEntry) {
    changeSelectedTime(entry.timestamp);
    const layer = layers.find((candidate) => candidate.id === entry.layerId);
    const point = layer?.points.find((candidate) => candidate.objectId === entry.objectId);
    if (!point) return;
    const record = layer?.records.find((candidate) => candidate.objectId === entry.objectId);
    focusMapPoint(point, record);
  }

  function applyMapSettings(settings: MapSettings) {
    const bucketsChanged = settings.timeSeriesBuckets !== timeSettings.timeSeriesBuckets;
    setTimeSettings(settings);
    setDirty(true);
    if (
      !bucketsChanged
      || latestTime
      || !hasMapLatestPollingLayers(layersRef.current)
    ) return;
    settingsRefreshControllerRef.current?.abort();
    const controller = new AbortController();
    settingsRefreshControllerRef.current = controller;
    void refreshTrackLayers(settings.timeSeriesBuckets, controller.signal)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) handlePollingError(error);
      })
      .finally(() => {
        if (settingsRefreshControllerRef.current === controller) {
          settingsRefreshControllerRef.current = null;
        }
      });
  }

  function applyMapUserSettings(settings: MapUserSettings) {
    setUserSettings(settings);
    writeMapUserSettings(window.localStorage, settings);
  }

  function currentMapState() {
    const map = mapRef.current;
    if (!map) return null;
    const center = map.getCenter();
    return buildSavedMapState({
      viewport: {
        latitude: center.lat,
        longitude: center.lng,
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch()
      },
      layers: layersRef.current,
      unavailableLayers,
      overlays: mapOverlays.savedOverlays,
      drawings: mapTools.drawings,
      annotations: mapTools.annotations,
      settings: timeSettings,
      timeExtent,
      timelineOpen,
      latestTime,
      selectedTime,
      timeRange,
      timeFilter,
      pinnedTimeSeries: pinnedTimeSeries.persisted,
      ...mapSavedStyles.persisted(layersRef.current)
    });
  }

  async function saveMap(
    name: string,
    templateConfiguration?: MapTemplateSaveConfiguration,
    autoSave = false,
    latestMapResource = mapResource
  ) {
    return saveMapInEditor({
      autoSave,
      blockRevision,
      captureRevision,
      completeRevision,
      copyFromResourceId: saveConflict && !latestMapResource ? mapResource?.resourceId : undefined,
      currentResource: latestMapResource,
      defaultFolderId: savingPolicy.defaultFolderId,
      name,
      onMapCreated,
      projectId: projectScope.projectId,
      projectRequiredMessage: i18n.t("map.projectRequired"),
      restoredResourceIdRef,
      saveFailedMessage: i18n.t("map.saveFailed"),
      saveConflictMessage: i18n.t("map.saveConflict"),
      setMapResource,
      setMapTitle,
      setResourceError,
      setSaveDialogTarget,
      setSaveError,
      setSaveName,
      state: currentMapState(),
      templateConfiguration,
      updateLocation: !embedded
    });
  }

  function handleSaveClick() {
    if (!saveConflict && (mapResource || savingPolicy.saveWithoutDialog)) {
      void saveMap(mapResource ? mapTitle : savingPolicy.defaultResourceName);
      return;
    }
    setSaveName(saveConflict ? "" : savingPolicy.defaultResourceName);
    setSaveError(null);
    setSaveDialogTarget("map");
  }
  saveMapRef.current = saveMap;

  return {
    activeLeftPanel, activeTemplate, addDialogOpen, addAllObjects, addSelectedObjects,
    addSpatialSearchResults, applyHistogramFilter, applyMapSettings,
    applyMapUserSettings, actionParameterDefaults, applicationRegistry, availableActionIds, beginDrawingSelection,
    autoPauseAt, canSelectCurrentType, catalogState, changeSelectedTime, changeTimeFilter,
    changeTimeRange, coordinateMatch, currentZoom, dirty, embedded,
    embeddedOptions, filteredPointKeys, findError: findRuntime.error,
    findLoading: findRuntime.loading, findQuery, findResults, focusFindResult,
    focusMapPoint, getPendingSave, handleSaveClick, histogramFilters, histogramQuery, readChanges,
    histogramError: histogramRuntime.error, histogramLoading: histogramRuntime.loading, histogramSections, invertVisibleMapSelection, i18n, latestTime, layers,
    loadState, mapBasemaps, mapContainerRef, mapNavigation, mapOverlays, mapPolicy,
    mapCategoricalCounts, mapChoroplethLegends: mapChoropleth.legendsByLayerId,
    mapFunctionStyles, mapResource, mapSavedStyles, mapTitle, mapTools,
    pinnedTimeSeries,
    moveLayer, moveSelectionToExistingLayer,
    moveSelectionToNewLayer, onActionApplied, openSpatialSearch, pollingError,
    propertyDomains: mapPropertyDomains.domains,
    propertyDomainResolver: mapPropertyDomains.resolveDomain,
    propertyDomainError: mapPropertyDomains.error ?? mapCategoricalCounts.error
      ?? mapChoropleth.error ?? mapLinkedEventCounts.error,
    propertyDomainsLoading: mapPropertyDomains.loading,
    timeExtentError: timeExtentRuntime.error ?? timelineAggregation.error,
    projectScope, relatedLinks, searchAroundRelationships, removalUndo, removeLayer,
    removeSelectedObjectsFromMap, renameLayer, resourceError: resourceError ?? selectionHydration.error, resourceLoading,
    resourceUnavailable, restoredResourceIdRef, retryInitialResource,
    runFunctionSearchAround, runSearchAround, runSpatialSearch,
    saveConflict, saveDialogTarget,
    saveError, saveMap, saveName, saving, savingPolicy, searchAroundError,
    searchAroundFunctionCandidates,
    searchAroundFunctionsError: searchAroundFunctions.error,
    searchAroundFunctionsLoading: searchAroundFunctions.loading,
    searchAroundLoading, searchAroundOpen, searchAroundOverlay,
    searchAroundResults, selectAllVisibleMapItems,
    selectAllVisibleMapItemsOfCurrentType, selectHistogramRows,
    selectItemsIntersectingCurrentSelection, selection, selectionMenuPosition,
    selections, selectLayerMapItems, selectTimelineEntry, selectedObjectType,
    selectedTime, setActiveLeftPanel, setAddDialogOpen, setDirty, setFindQuery,
    setHistogramBinning, setHistogramFilters, setHistogramQuery, setMapTitle,
    setRemovalUndo, setResourceError, setResourceLoading, setSaveDialogTarget,
    setSaveError, setSaveName, setSearchAroundError, setSearchAroundOpen,
    setSearchAroundOverlay, setSearchAroundResults, setSelectionMenuPosition,
    setSelections, setSettingsDialogOpen, setSpatialSearchDrawing,
    setTemplateParameterDialogOpen, setTemplateParameterValues, setTimeSettings,
    setTimelineOpen, settingsDialogOpen, setStandardDrawingShape, setMapTool,
    shapeSelection, spatialObjectTypes, spatialSearchDrawing, spatialSearchError,
    spatialSearchLoading, spatialSearchObjectType, spatialSearchRecords,
    templateParameterDialogOpen, templateParameterValues, timeBindings,
    timeExtent, timeFilter, timelineBuckets: timelineAggregation.buckets,
    timelineEntries, timelineOpen, timelinePlaying, timelineSeries: searchAroundMeasures.series,
    timeRange, unavailableLayers, viewportBounds, searchAroundMeasures,
    timeSettings, toggleLayer, toggleLayerLock, undoSelectedObjectRemoval,
    changeTimelinePlaying, onPlaybackPositionChange,
    updateLayerColor, updateLayerStyle, userSettings, viewLatestTime
  };
}
