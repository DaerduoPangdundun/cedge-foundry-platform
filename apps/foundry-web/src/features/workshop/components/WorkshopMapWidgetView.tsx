import type { PlatformObjectRecord } from "#shared/objects";
import type { ObjectType } from "../../../shared/types";
import type { Dispatch, RefObject, SetStateAction } from "react";
import { Button, Checkbox, HTMLSelect, Icon } from "@blueprintjs/core";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useI18n } from "../../../i18n/context";
import type { I18nApi } from "../../../i18n/core";
import type { PlacedWidget, WorkshopRuntimeObject } from "../workshopTypes";
import type {
  WorkshopRuntimeSceneSourceDiagnostic,
  WorkshopRuntimeSceneTemporalSummary
} from "../model/externalRuntimeObjectSet";
import type { WorkshopLocalMapLayerRuntime } from "../model/localMapRuntime";
import { workshopMapStyleValueSource } from "../model/localMapRuntime";
import {
  workshopMapLayerColor,
  type WorkshopMapPoint,
  type WorkshopMapGeoshape,
  type WorkshopMapLine
} from "../model/mapRuntime";
import type { WorkshopMapTimelineData } from "../model/workshopMapTimeline";
import type { WorkshopMapDrawnShape } from "../model/localMapDrawing";
import type {
  MapFunctionValuesBySource,
  MapSelection
} from "../../map/model/shared/mapTypes";
import type { MapFunctionStyleRuntime } from "../../map/runtime/hooks/useMapFunctionStyleRuntime";
import type { MapOverlayController } from "../../map/runtime/hooks/useMapOverlays";
import type { WorkshopMapDrawingRuntime } from "../runtime/useWorkshopMapDrawing";
import type { WorkshopMapSearchAroundRuntime } from "../runtime/useWorkshopMapSearchAround";
import { WorkshopMapDrawingControls } from "./WorkshopMapDrawingControls";
import { WorkshopMapObservability } from "./WorkshopMapObservability";
import { MapSpatialSearchDialog } from "../../map/components/dialogs/MapSpatialSearchDialog";
import { MapTimeline } from "../../map/components/time/MapTimeline";
import { MapSearchAroundDialog } from "../../map/components/dialogs/MapDialogs";
import { MapObjectSelectionDetail } from "../../map/components/panels/MapObjectSelectionDetail";
import { mapRelatedLinks } from "../../map/model/data/mapData";
import { workshopMapSpatialSearchDrawing } from "../model/workshopMapSpatialSearch";
import {
  workshopLocalDisplayKey,
  workshopMapLegendColorBackground
} from "../model/workshopMapWidgetPresentation";
import { workshopRuntimeObjectFromPlatformRecord } from "../model/workshopObjectRuntime";

function workshopMapLegendSourceLabel(
  source: import("#shared/workshop").WorkshopMapStyleValueSource,
  i18n: I18nApi
): string {
  if (source.type === "property") return source.propertyId;
  if (source.type === "time-series") {
    return source.propertyId + " · " + i18n.t("map.timeSeriesValue");
  }
  return source.functionId + " · " + source.version;
}

function workshopMapGeometryDisplayLabel(
  kind: import("#shared/workshop").WorkshopMapGeometryKind,
  i18n: I18nApi
): string {
  if (kind === "geoshape") return i18n.t("workshop.map.geometryKind.geoshape");
  if (kind === "heatmap") return i18n.t("map.display.heatmap");
  if (kind === "choropleth") return i18n.t("map.display.choropleth");
  if (kind === "line-segment") return i18n.t("map.display.line-segment");
  if (kind === "h3-hexagon") return i18n.t("map.display.h3-hexagon");
  if (kind === "track-line") {
    return i18n.t("workshop.map.geometryKind.trackLine" as Parameters<typeof i18n.t>[0]);
  }
  if (kind === "track-breadcrumb") {
    return i18n.t("workshop.map.geometryKind.trackBreadcrumb" as Parameters<typeof i18n.t>[0]);
  }
  return i18n.t("workshop.map.geometryKind.point");
}

export interface WorkshopMapTimelineRuntime {
  enabled: boolean;
  open?: boolean;
  openByDefault?: boolean;
  selectedTime?: number | null;
  timeWindow?: import("../../map/model/time/mapTime").MapTimeExtent | null;
  playing?: boolean;
  autoPauseAt?: readonly number[];
  allowSelectedTimeChange?: boolean;
  allowLiveModeToggle?: boolean;
  timeSettings?: import("../../map/model/time/mapTimeFormat").MapTimeDisplaySettings;
  onOpenChange?: (open: boolean) => void;
  onSelectedTimeChange?: (timestamp: number) => void;
  onTimeWindowChange?: (window: import("../../map/model/time/mapTime").MapTimeExtent | null) => void;
  onPlayingChange?: (playing: boolean) => void;
  onPlaybackPositionChange?: (timestamp: number) => void;
}

export interface WorkshopMapWidgetViewProps {
  activeObjectId?: string;
  addSpatialSearchResults: (records?: PlatformObjectRecord[]) => void;
  basemapState: "loading" | "ready" | "degraded";
  changeTimelineOpen: (open: boolean) => void;
  changeTimelineSelectedTime: (timestamp: number) => void;
  changeTimelineWindow: (window: import("../../map/model/time/mapTime").MapTimeExtent | null) => void;
  configuredLocalLayers: WorkshopLocalMapLayerRuntime[];
  configuredOverlayLayers: ReadonlyArray<{
    resourceId: string;
    visible?: boolean;
    opacity?: number;
    legendVisible?: boolean;
  }>;
  containerRef: RefObject<HTMLDivElement | null>;
  drawing: WorkshopMapDrawingRuntime | null;
  effectiveWidget: PlacedWidget;
  filteredRuntimeObjects: WorkshopRuntimeObject[];
  filteredVisiblePoints: WorkshopMapPoint[];
  fitVisibleObjects: (focusSource?: "markers" | "operator-fit") => void;
  hasHiddenLayers: boolean;
  legendCollapsed: boolean;
  hiddenLinkTypeIds: Set<string>;
  hiddenLocalDisplayKeys: Set<string>;
  hiddenLocalLayerIds: Set<string>;
  hiddenObjectTypeIds: Set<string>;
  internalTimelineRange: import("../../map/model/time/mapTime").MapTimeExtent | null;
  linkTypeIds: string[];
  lines: WorkshopMapLine[];
  localChoropleth: {
    error: string | null;
    legendsByLayerId: Readonly<Record<string, unknown>>;
  };
  localFunctionStyleError: string | null;
  localFunctionStyleRuntime: Pick<MapFunctionStyleRuntime, "valuesByLayerId">;
  localRuntimeObjects: WorkshopRuntimeObject[];
  localTileRuntime: {
    explicitTileUnavailable: boolean;
    rendersTiles: boolean;
  };
  mapOverlays: MapOverlayController;
  overlayRestoreError: string | null;
  mapRef: RefObject<maplibregl.Map | null>;
  mapSelections: MapSelection[];
  mapState: "loading" | "ready" | "unsupported" | "error";
  objectTypeIds: string[];
  objectTypeLabels?: Record<string, string>;
  onActionApplied?: () => void;
  onLayerObjectSelect?: (
    layerId: string,
    objectId: string,
    objectTypeId: string,
    additive: boolean
  ) => void;
  onLayerObjectsSelect?: (
    layerId: string,
    records: WorkshopRuntimeObject[]
  ) => void;
  onObjectSelect: (objectId: string, objectTypeId: string) => void;
  onSourceOpen?: (source: WorkshopRuntimeSceneSourceDiagnostic) => void;
  onTransitionToFullMap?: (context: {
    functionStyleValuesByLayerId: Readonly<Record<string, MapFunctionValuesBySource>>;
    selectedTime: number | null;
  }) => void | Promise<void>;
  points: WorkshopMapPoint[];
  runtimeBasemap: PlacedWidget["mapBasemap"] | undefined;
  publishRuntimeSelection: (records: WorkshopRuntimeObject[]) => void;
  runSpatialSearch: (
    objectType: ObjectType,
    query: import("../../map/model/add/mapSpatialSearch").MapSpatialQuery
  ) => Promise<void>;
  searchAround: WorkshopMapSearchAroundRuntime;
  searchAroundOpen: boolean;
  searchAroundSeries: import("../../map/model/time/mapTimeSeries").MapResolvedTimeSeries[];
  selectRuntimeObject: (
    objectId: string,
    objectTypeId: string,
    additive: boolean
  ) => void;
  selectedObjectKeys: Set<string>;
  selectedRuntimeObjects: WorkshopRuntimeObject[];
  setHiddenLinkTypeIds: Dispatch<SetStateAction<Set<string>>>;
  setHiddenLocalDisplayKeys: Dispatch<SetStateAction<Set<string>>>;
  setHiddenLocalLayerIds: Dispatch<SetStateAction<Set<string>>>;
  setHiddenObjectTypeIds: Dispatch<SetStateAction<Set<string>>>;
  setInternalTimelineRange: Dispatch<SetStateAction<import("../../map/model/time/mapTime").MapTimeExtent | null>>;
  setLegendCollapsed: Dispatch<SetStateAction<boolean>>;
  setRuntimeBasemap: Dispatch<SetStateAction<PlacedWidget["mapBasemap"] | undefined>>;
  setSearchAroundOpen: Dispatch<SetStateAction<boolean>>;
  setSearchAroundSeries: Dispatch<SetStateAction<import("../../map/model/time/mapTimeSeries").MapResolvedTimeSeries[]>>;
  setSpatialSearchError: Dispatch<SetStateAction<string | null>>;
  setSpatialSearchObjectTypeId: Dispatch<SetStateAction<string | null>>;
  setSpatialSearchRecords: Dispatch<SetStateAction<PlatformObjectRecord[]>>;
  setSpatialSearchShape: Dispatch<SetStateAction<WorkshopMapDrawnShape | null>>;
  setTransitionError: Dispatch<SetStateAction<string | null>>;
  setTransitioning: Dispatch<SetStateAction<boolean>>;
  sourceLineageProjectId?: string;
  sources?: WorkshopRuntimeSceneSourceDiagnostic[];
  spatialObjectTypes: ObjectType[];
  spatialSearchError: string | null;
  spatialSearchLoading: boolean;
  spatialSearchObjectType: ObjectType | null;
  spatialSearchRecords: PlatformObjectRecord[];
  spatialSearchShape: WorkshopMapDrawnShape | null;
  temporal?: WorkshopRuntimeSceneTemporalSummary;
  timeline?: WorkshopMapTimelineRuntime;
  timelineData: WorkshopMapTimelineData;
  timelineEnabled: boolean;
  timelineExtent: import("../../map/model/time/mapTime").MapTimeExtent | null;
  timelineOpen: boolean;
  timelineSelectedTime: number | null;
  timelineViewportBounds: import("../../map/model/time/mapTime").MapViewportBounds | null;
  timelineWindow: import("../../map/model/time/mapTime").MapTimeExtent | null;
  tileSelectionHydration: { error: string | null };
  toggleLayer: (kind: "object" | "link", id: string) => void;
  transitionError: string | null;
  transitioning: boolean;
  visibleGeoshapes: WorkshopMapGeoshape[];
  visibleLines: WorkshopMapLine[];
  visibleSelectableRecords: WorkshopRuntimeObject[];
  visiblePoints: WorkshopMapPoint[];
  viewportFollowPoints: WorkshopMapPoint[];
  widget: PlacedWidget;
}

export function WorkshopMapWidgetView(props: WorkshopMapWidgetViewProps) {
  const i18n = useI18n();
  const {
    activeObjectId,
    addSpatialSearchResults,
    basemapState,
    changeTimelineOpen,
    changeTimelineSelectedTime,
    changeTimelineWindow,
    configuredLocalLayers,
    configuredOverlayLayers,
    containerRef,
    drawing,
    effectiveWidget,
    filteredRuntimeObjects,
    filteredVisiblePoints,
    fitVisibleObjects,
    hasHiddenLayers,
    legendCollapsed,
    hiddenLinkTypeIds,
    hiddenLocalDisplayKeys,
    hiddenLocalLayerIds,
    hiddenObjectTypeIds,
    internalTimelineRange,
    linkTypeIds,
    lines,
    localChoropleth,
    localFunctionStyleError,
    localFunctionStyleRuntime,
    localRuntimeObjects,
    localTileRuntime,
    mapOverlays,
    overlayRestoreError,
    mapRef,
    mapSelections,
    mapState,
    objectTypeIds,
    objectTypeLabels,
    onActionApplied,
    onLayerObjectSelect,
    onLayerObjectsSelect,
    onObjectSelect,
    onSourceOpen,
    onTransitionToFullMap,
    points,
    runtimeBasemap,
    publishRuntimeSelection,
    runSpatialSearch,
    searchAround,
    searchAroundOpen,
    searchAroundSeries,
    selectRuntimeObject,
    selectedObjectKeys,
    selectedRuntimeObjects,
    setHiddenLinkTypeIds,
    setHiddenLocalDisplayKeys,
    setHiddenLocalLayerIds,
    setHiddenObjectTypeIds,
    setInternalTimelineRange,
    setLegendCollapsed,
    setRuntimeBasemap,
    setSearchAroundOpen,
    setSearchAroundSeries,
    setSpatialSearchError,
    setSpatialSearchObjectTypeId,
    setSpatialSearchRecords,
    setSpatialSearchShape,
    setTransitionError,
    setTransitioning,
    sourceLineageProjectId,
    sources,
    spatialObjectTypes,
    spatialSearchError,
    spatialSearchLoading,
    spatialSearchObjectType,
    spatialSearchRecords,
    spatialSearchShape,
    temporal,
    timeline,
    timelineData,
    timelineEnabled,
    timelineExtent,
    timelineOpen,
    timelineSelectedTime,
    timelineViewportBounds,
    timelineWindow,
    tileSelectionHydration,
    toggleLayer,
    transitionError,
    transitioning,
    visibleGeoshapes,
    visibleLines,
    visibleSelectableRecords,
    visiblePoints,
    viewportFollowPoints,
    widget
  } = props;
  return (
  <div
    className="workshop-map-preview"
    data-runtime-object-count={filteredRuntimeObjects.length}
    data-spatial-object-count={points.length + visibleGeoshapes.length}
    data-visible-spatial-object-count={filteredVisiblePoints.length + visibleGeoshapes.length}
    data-viewport-follow-count={viewportFollowPoints.length}
    data-overlay-count={mapOverlays.overlays.length}
  >
    <div
      aria-label={i18n.t("workshop.map.canvas")}
      className="workshop-map-canvas"
      ref={containerRef as RefObject<HTMLDivElement>}
    />
    {drawing ? <WorkshopMapDrawingControls runtime={drawing} /> : null}
    {widget.mapShowBaseLayerPicker === true ? (
      <div
        className="workshop-map-basemap-picker"
        onClick={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <Icon icon="map" size={13} />
        <HTMLSelect
          aria-label={i18n.t("workshop.map.basemapMode")}
          minimal
          onChange={(event) => setRuntimeBasemap(
            event.currentTarget.value as NonNullable<PlacedWidget["mapBasemap"]>
          )}
          options={[
            { label: i18n.t("workshop.map.basemapOsm"), value: "osm_default" },
            { label: i18n.t("workshop.map.basemapCustomVector"), value: "custom_vector" },
            ...(widget.mapTileUrlTemplate?.trim()
              ? [{ label: i18n.t("workshop.map.basemapCustomRaster"), value: "custom_raster" }]
              : []),
            { label: i18n.t("workshop.map.basemapNone"), value: "none" }
          ]}
          value={runtimeBasemap ?? effectiveWidget.mapBasemap ?? "osm_default"}
        />
      </div>
    ) : null}
    {timelineEnabled && timelineExtent && timelineSelectedTime !== null ? <MapTimeline
      autoPauseAt={timeline?.autoPauseAt}
      bindings={timelineData.bindings}
      buckets={[]}
      entries={timelineData.entries}
      extent={timelineExtent}
      filter={timelineWindow}
      latest={timelineSelectedTime >= timelineExtent.end}
      liveModeToggleEnabled={timeline?.allowLiveModeToggle !== false}
      onClose={() => changeTimelineOpen(false)}
      onEntrySelect={(entry) => {
        if (timeline?.allowSelectedTimeChange !== false) {
          changeTimelineSelectedTime(entry.timestamp);
        }
        onObjectSelect(entry.objectId, entry.objectTypeId);
      }}
      onFilterChange={changeTimelineWindow}
      onLatest={() => changeTimelineSelectedTime(timelineExtent.end)}
      onOpen={() => changeTimelineOpen(true)}
      onPlaybackPositionChange={timeline?.onPlaybackPositionChange}
      onPlayingChange={timeline?.onPlayingChange}
      onRangeChange={setInternalTimelineRange}
      onSeriesRemove={(id) => setSearchAroundSeries((current) => (
        current.filter((series) => series.id !== id)
      ))}
      onSeriesVisibilityToggle={(id) => setSearchAroundSeries((current) => (
        current.map((series) => series.id === id
          ? { ...series, visible: !series.visible }
          : series)
      ))}
      onSelectedTimeChange={changeTimelineSelectedTime}
      open={timelineOpen}
      playing={timeline?.playing}
      range={internalTimelineRange ?? timelineExtent}
      selectedTime={timelineSelectedTime}
      selectedTimeChangeEnabled={timeline?.allowSelectedTimeChange !== false}
      series={searchAroundSeries}
      timeSettings={timeline?.timeSettings ?? { timeZone: "local", timeFormat: "local" }}
      viewportBounds={timelineViewportBounds}
    /> : null}
    {spatialSearchShape ? <MapSpatialSearchDialog
      drawing={workshopMapSpatialSearchDrawing(spatialSearchShape)}

      error={spatialSearchError}
      isOpen={Boolean(spatialSearchShape)}
      loading={spatialSearchLoading}
      objectTypes={spatialObjectTypes}
      onAddAll={addSpatialSearchResults}
      onAddSelected={addSpatialSearchResults}
      onClose={() => {
        if (spatialSearchLoading) return;
        setSpatialSearchShape(null);
        setSpatialSearchRecords([]);
        setSpatialSearchObjectTypeId(null);
        setSpatialSearchError(null);
      }}
      onSearch={(objectType, query) => void runSpatialSearch(objectType, query)}
      resultRecords={spatialSearchRecords}
      selectedObjectType={spatialSearchObjectType}
    /> : null}
    {widget.mapSearchAroundEnabled === true || widget.mapAdvancedSelectionEnabled === true || widget.mapTransitionToFullMapEnabled === true ? (
      <div
        className="workshop-map-interactions"
        onClick={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {widget.mapSearchAroundEnabled === true ? <Button
          disabled={
            !sourceLineageProjectId?.trim()
            || !mapSelections.length
            || searchAround.loading
            || (!searchAround.error
              && !searchAround.catalogLoading
              && !searchAround.functionsLoading
              && !searchAround.relationships.length
              && !searchAround.functionCandidates.length)
          }
          icon="graph"
          minimal
          onClick={() => setSearchAroundOpen(true)}
          small
          text={i18n.t("map.searchAround")}
        /> : null}
        {widget.mapAdvancedSelectionEnabled === true ? <>
          <Button
            disabled={!visibleSelectableRecords.length}
            icon="select"
            minimal
            onClick={() => publishRuntimeSelection(visibleSelectableRecords)}
            small
            text={i18n.t("map.selectAll")}
          />
          <Button
            disabled={!visibleSelectableRecords.length}
            icon="swap-horizontal"
            minimal
            onClick={() => publishRuntimeSelection(visibleSelectableRecords.filter((record) => (
              !selectedObjectKeys.has(`${record.objectTypeId}:${record.id}`)
            )))}
            small
            text={i18n.t("map.invertSelection")}
          />
        </> : null}
        {selectedRuntimeObjects.length ? <Button
          icon="cross"
          minimal
          onClick={() => publishRuntimeSelection([])}
          small
          text={i18n.t("map.clearSelection")}
        /> : null}
        {widget.mapTransitionToFullMapEnabled === true ? <Button
          disabled={!onTransitionToFullMap}
          icon="share"
          loading={transitioning}
          minimal
          onClick={() => {
            if (!onTransitionToFullMap) return;
            setTransitioning(true);
            setTransitionError(null);
            void Promise.resolve(onTransitionToFullMap({
              functionStyleValuesByLayerId: localFunctionStyleRuntime.valuesByLayerId,
              selectedTime: timelineSelectedTime
            }))
              .catch((reason: unknown) => setTransitionError(
                reason instanceof Error ? reason.message : String(reason)
              ))
              .finally(() => setTransitioning(false));
          }}
          small
          text={i18n.t("workshop.map.openFullMap")}
        /> : null}
      </div>
    ) : null}
    <MapSearchAroundDialog
      error={searchAround.error}
      functionCandidates={searchAround.functionCandidates}
      functionsLoading={searchAround.functionsLoading || searchAround.catalogLoading}
      isOpen={searchAroundOpen}
      loading={searchAround.loading}
      onClose={() => setSearchAroundOpen(false)}
      onFocusResult={(result) => {
        publishRuntimeSelection([workshopRuntimeObjectFromPlatformRecord(result.record)]);
        mapRef.current?.easeTo({
          center: [result.point.longitude, result.point.latitude],
          zoom: Math.max(mapRef.current.getZoom(), 10)
        });
      }}
      onRun={(relationship) => void searchAround.runRelationship(relationship)}
      onRunFunction={(candidate, values) => void searchAround.runFunction(candidate, values)}
      relatedLinks={searchAround.relationships}
      results={searchAround.results}
      selection={mapSelections[0] ?? null}
      selections={mapSelections}
    />
    {widget.mapShowSelectionPanel === true ? (
      <aside
        className="workshop-map-selection-panel"
        onClick={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <strong>{i18n.t("map.selectedItemCount", { count: selectedRuntimeObjects.length })}</strong>
          {selectedRuntimeObjects.length ? <Button icon="cross" minimal onClick={() => publishRuntimeSelection([])} small /> : null}
        </header>
        {mapSelections.length === 1 && searchAround.catalog ? (
          <MapObjectSelectionDetail
            availableActionIds={widget.mapAvailableActionIds}
            onActionApplied={onActionApplied}
            bindings={timelineData.bindings}
            entries={timelineData.entries}
            extent={timelineExtent}
            linkedEventLimit={500}
            objectType={searchAround.catalog.canonicalObjectTypes.find(
              (objectType) => objectType.id === mapSelections[0]!.objectTypeId
            )}
            projectId={sourceLineageProjectId}
            relatedLinks={mapRelatedLinks(searchAround.catalog, mapSelections[0]!.objectTypeId)}
            selectedTime={timelineSelectedTime}
            selection={mapSelections[0]!}
            timeSettings={timeline?.timeSettings ?? { timeZone: "local", timeFormat: "local" }}
            viewport={timelineViewportBounds}
          />
        ) : selectedRuntimeObjects.map((record) => <Button
            alignText="left"
            fill
            icon="map-marker"
            key={`${record.objectTypeId}:${record.id}`}
            onClick={() => selectRuntimeObject(record.id, record.objectTypeId, false)}
            text={record.title}
          />)}
      </aside>
    ) : null}
    {widget.mapShowLayersPanel !== false && (
      objectTypeIds.length || configuredLocalLayers.length || linkTypeIds.length || mapOverlays.overlays.length
    ) ? (
      <aside
        className={`workshop-map-legend is-${widget.mapLegendPanelSize ?? "compact"}${legendCollapsed ? " is-collapsed" : ""}`}
        aria-label={i18n.t("workshop.map.layers")}
        onClick={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <strong>{i18n.t("workshop.map.layers")}</strong>
          <span>
            <Button
              aria-label={i18n.t("workshop.map.fitVisibleObjects")}
              icon="locate"
              minimal
              onClick={() => fitVisibleObjects()}
              small
              title={i18n.t("workshop.map.fitVisibleObjects")}
            />
            <Button
              disabled={!hasHiddenLayers}
              minimal
              small
              text={i18n.t("workshop.map.showAllLayers")}
              onClick={() => {
                setHiddenObjectTypeIds(new Set());
                setHiddenLocalLayerIds(new Set());
                setHiddenLocalDisplayKeys(new Set());
                setHiddenLinkTypeIds(new Set());
                mapOverlays.overlays.forEach((overlay) => {
                  if (!overlay.visible) mapOverlays.toggle(overlay.resourceId);
                });
              }}
            />
            <Button
              aria-label={i18n.t(legendCollapsed ? "map.legend.expand" : "map.legend.collapse")}
              icon={legendCollapsed ? "chevron-down" : "chevron-up"}
              minimal
              onClick={() => setLegendCollapsed((current) => !current)}
              small
              title={i18n.t(legendCollapsed ? "map.legend.expand" : "map.legend.collapse")}
            />
          </span>
        </header>
        {!legendCollapsed ? <>
        {configuredLocalLayers.length ? (
          <section>
            <small>{i18n.t("workshop.map.objectLayers")}</small>
            {configuredLocalLayers
              .filter((layer) => layer.legendVisible)
              .map((layer) => {
                const colorSource = layer.colorStyle && layer.colorStyle.mode !== "fixed"
                  ? workshopMapStyleValueSource(layer.colorStyle)
                  : undefined;
                const sizedDisplay = layer.displays.find(
                  (display) => display.sizeStyle?.mode === "property"
                );
                const sizeSource = sizedDisplay?.sizeStyle?.mode === "property"
                  ? workshopMapStyleValueSource(sizedDisplay.sizeStyle)
                  : undefined;
                return <div className="workshop-map-legend-layer" key={layer.id}>
                <Checkbox
                  checked={layer.visible && !hiddenLocalLayerIds.has(layer.id)}
                  disabled={!layer.visible}
                  labelElement={<>
                    <i style={{
                      background: workshopMapLegendColorBackground(layer),
                      opacity: layer.opacity ?? 1
                    }} />
                    {layer.name}
                    {layer.locked ? <Icon icon="lock" size={11} /> : null}
                  </>}
                  onChange={() => setHiddenLocalLayerIds((current) => {
                    const next = new Set(current);
                    if (next.has(layer.id)) next.delete(layer.id);
                    else next.add(layer.id);
                    return next;
                  })}
                />
                {colorSource ? <small className="workshop-map-legend-style-summary">
                  {i18n.t("map.markerColoredBy", {
                    property: workshopMapLegendSourceLabel(colorSource, i18n)
                  })}
                </small> : null}
                {sizeSource ? <small className="workshop-map-legend-style-summary">
                  {i18n.t("map.markerSizedBy", {
                    property: workshopMapLegendSourceLabel(sizeSource, i18n)
                  })}
                </small> : null}
                {layer.displays.filter((display) => display.legendVisible !== false).map((display) => {
                  const key = workshopLocalDisplayKey(layer.id, display.id);
                  return <Checkbox
                    checked={display.visible !== false && !hiddenLocalDisplayKeys.has(key)}
                    className="workshop-map-legend-display"
                    disabled={display.visible === false || hiddenLocalLayerIds.has(layer.id)}
                    key={key}
                    labelElement={<>
                      <i
                        className={display.kind === "track-line" ? "is-line" : undefined}
                        style={{ background: display.color ?? layer.color, opacity: layer.opacity ?? 1 }}
                      />
                      {workshopMapGeometryDisplayLabel(display.kind, i18n)}
                    </>}
                    onChange={() => setHiddenLocalDisplayKeys((current) => {
                      const next = new Set(current);
                      if (next.has(key)) next.delete(key);
                      else next.add(key);
                      return next;
                    })}
                  />;
                })}
              </div>;
              })}
          </section>
        ) : objectTypeIds.length ? (
          <section>
            <small>{i18n.t("workshop.map.objectLayers")}</small>
            {objectTypeIds.map((objectTypeId) => (
              <Checkbox
                checked={!hiddenObjectTypeIds.has(objectTypeId)}
                key={objectTypeId}
                labelElement={<><i style={{ background: workshopMapLayerColor(objectTypeId) }} />{objectTypeLabels?.[objectTypeId] ?? objectTypeId}</>}
                onChange={() => toggleLayer("object", objectTypeId)}
              />
            ))}
          </section>
        ) : null}
        {linkTypeIds.length ? (
          <section>
            <small>{i18n.t("workshop.map.relationshipLayers")}</small>
            {linkTypeIds.map((linkTypeId) => (
              <Checkbox
                checked={!hiddenLinkTypeIds.has(linkTypeId)}
                key={linkTypeId}
                labelElement={<><i className="is-line" style={{ background: workshopMapLayerColor(linkTypeId) }} />{linkTypeId}</>}
                onChange={() => toggleLayer("link", linkTypeId)}
              />
            ))}
          </section>
        ) : null}
        {mapOverlays.overlays.length ? (
          <section>
            <small>{i18n.t("map.overlays")}</small>
            {mapOverlays.overlays
              .filter((overlay) => configuredOverlayLayers.find(
                (configured) => configured.resourceId === overlay.resourceId
              )?.legendVisible !== false)
              .map((overlay) => (
                <Checkbox
                  checked={overlay.visible}
                  key={overlay.resourceId}
                  labelElement={<><Icon icon="layers" size={11} />{overlay.name}</>}
                  onChange={() => mapOverlays.toggle(overlay.resourceId)}
                />
              ))}
          </section>
        ) : null}
        </> : null}
      </aside>
    ) : null}
    {temporal ? (
      <WorkshopMapObservability
        hiddenObjectCount={points.length - filteredVisiblePoints.length}
        lineCount={lines.length}
        objectCount={localRuntimeObjects.length}
        onSourceOpen={onSourceOpen}
        sourceLineageProjectId={sourceLineageProjectId}
        sources={sources}
        spatialObjectCount={points.length + visibleGeoshapes.length}
        temporal={temporal}
        visibleLineCount={visibleLines.length}
      />
    ) : null}
    {mapState !== "ready" ? (
      <div className={`workshop-map-status is-${mapState}`} role="status">
        {mapState === "loading"
          ? i18n.t("workshop.map.loading")
          : mapState === "unsupported"
            ? i18n.t("workshop.map.webglUnavailable")
            : i18n.t("workshop.map.loadFailed")}
      </div>
    ) : null}
    {mapState === "ready"
      && points.length === 0
      && visibleGeoshapes.length === 0
      && mapOverlays.overlays.length === 0
      && Object.keys(localChoropleth.legendsByLayerId).length === 0
      && !localTileRuntime.rendersTiles ? (
      <div className="workshop-map-empty" role="status">
        <Icon aria-hidden="true" icon="info-sign" size={16} />
        <span>{i18n.t("workshop.map.noSpatialObjects")}</span>
      </div>
    ) : null}
    {mapState === "ready" && localTileRuntime.explicitTileUnavailable ? (
      <div className="workshop-map-status is-error" role="status">
        {i18n.t("map.tileLoadingUnavailable")}
      </div>
    ) : null}
    {mapState === "ready" && localFunctionStyleError ? (
      <div className="workshop-map-status is-error" role="status">
        {i18n.t("workshop.map.functionStyleFailed" as Parameters<typeof i18n.t>[0], {
          error: localFunctionStyleError
        })}
      </div>
    ) : null}
    {mapState === "ready" && localChoropleth.error ? (
      <div className="workshop-map-status is-error" role="status">
        {localChoropleth.error}
      </div>
    ) : null}
    {mapState === "ready" && tileSelectionHydration.error ? (
      <div className="workshop-map-status is-error" role="status">
        {i18n.t("map.objectQueryFailed")}
      </div>
    ) : null}
    {mapState === "ready" && (mapOverlays.error || overlayRestoreError || mapOverlays.unavailableOverlays.length) ? (
      <div className="workshop-map-status is-error" role="status">
        {mapOverlays.error ?? overlayRestoreError ?? (
          <>
            {i18n.t("map.layerLoadFailed")}{" "}
            {mapOverlays.unavailableOverlays.map((overlay) => overlay.name ?? overlay.resourceId).join(", ")}
          </>
        )}
      </div>
    ) : null}
    {transitionError ? (
      <div className="workshop-map-status is-error" role="status">{transitionError}</div>
    ) : null}
    {mapState === "ready" && basemapState !== "ready" ? (
      <span className={`workshop-map-basemap-status is-${basemapState}`} role="status">
        {basemapState === "degraded"
          ? i18n.t("workshop.map.basemapDegraded")
          : i18n.t("workshop.map.basemapLoadingNonBlocking")}
      </span>
    ) : null}
    <span className="workshop-map-safety">{i18n.t("workshop.map.nonNavigation")}</span>
  </div>
);
}
