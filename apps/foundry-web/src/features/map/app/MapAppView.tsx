import {
  Button,
  Callout,
  Icon,
  Spinner,
  Tag
} from "@blueprintjs/core";
import { lazy, Suspense, useMemo } from "react";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu
} from "../../../components/layout/ProductContextActions";
import { useI18n } from "../../../i18n/context";
import { objectExplorerRecordRoute } from "../../object-explorer/public/objectExplorerPublic";
import {
  type MapHistogramFilter,
  mapHistogramFiltersFromSelections,
  mergeMapHistogramFilters
} from "../model/histogram/mapHistogram";
import {
  mapSelectionSupportsSearchAround,
  mapSelectionsSupportFiltering,
  mapSelectionsSupportShapeCreation
} from "../model/selection/mapSelection";
import {
  mapFunctionComputedFieldsWithCandidate,
  mapFunctionComputedFieldsWithoutField
} from "../model/functions/mapFunctionStyle";
import type { MapTimeExtent } from "../model/time/mapTime";
import {
  formatMapTimeRange,
  type MapTimeDisplaySettings
} from "../model/time/mapTimeFormat";
import { MapAddObjectsDialog } from "../components/dialogs/MapAddObjectsDialog";
import { MapSaveDialog, MapSearchAroundDialog } from "../components/dialogs/MapDialogs";
import { MapSettingsDialog } from "../components/dialogs/MapSettingsDialog";
import { MapSpatialSearchDialog } from "../components/dialogs/MapSpatialSearchDialog";
import { MapTemplateParameterDialog } from "../components/dialogs/MapTemplateParameterDialog";
import { MapLegendPanel } from "../components/legend/MapLegendPanel";
import { MapLeftPanel } from "../components/panels/MapLeftPanel";
import { MapRightPanel } from "../components/panels/MapRightPanel";
import { MapSelectionContextMenu } from "../components/selection/MapSelectionContextMenu";
import { MapTimeline } from "../components/time/MapTimeline";
import { MapToolbar } from "../components/toolbar/MapToolbar";
import { MapGeometryActions } from "../components/actions/MapGeometryActions";
import { mapAppRootClass, mapBasemapPickerVisible } from "./mapAppShell";
import type { useMapAppController } from "./useMapAppController";
import { useMapDeparture } from "./useMapDeparture";

const MapTemplateSaveDialog = lazy(() =>
  import("../components/dialogs/MapTemplateSaveDialog").then(module => ({ default: module.MapTemplateSaveDialog }))
);
const MapGeoJsonPanel = lazy(() =>
  import("../components/panels/geojson/MapGeoJsonPanel").then(module => ({ default: module.MapGeoJsonPanel }))
);

export type MapAppViewProps = {
  controller: ReturnType<typeof useMapAppController>;
};

export function MapAppView({ controller }: MapAppViewProps) {
  useMapDeparture(controller);
  const {
    actionParameterDefaults,
    autoPauseAt,
    applicationRegistry,
    activeLeftPanel,
    activeTemplate,
    addDialogOpen,
    addAllObjects,
    addSelectedObjects,
    addSpatialSearchResults,
    applyHistogramFilter,
    applyMapSettings,
    applyMapUserSettings,
    availableActionIds,
    beginDrawingSelection,
    canSelectCurrentType,
    catalogState,
    changeSelectedTime,
    changeTimelinePlaying,
    changeTimeFilter,
    changeTimeRange,
    coordinateMatch,
    currentZoom,
    embedded,
    embeddedOptions,
    filteredPointKeys,
    findError,
    findLoading,
    findQuery,
    findResults,
    focusFindResult,
    focusMapPoint,
    histogramFilters,
    histogramError,
    histogramLoading,
    histogramQuery,
    histogramSections,
    handleSaveClick,
    invertVisibleMapSelection,
    i18n,
    latestTime,
    layers,
    loadState,
    mapBasemaps,
    mapContainerRef,
    mapCategoricalCounts,
    mapChoroplethLegends,
    mapNavigation,
    mapFunctionStyles,
    mapOverlays,
    mapPolicy,
    mapResource,
    mapSavedStyles,
    mapTitle,
    mapTools,
    moveLayer,
    moveSelectionToExistingLayer,
    moveSelectionToNewLayer,
    openSpatialSearch,
    onActionApplied,
    onPlaybackPositionChange,
    pollingError,
    pinnedTimeSeries,
    propertyDomains,
    propertyDomainResolver,
    propertyDomainError,
    propertyDomainsLoading,
    timeExtentError,
    projectScope,
    relatedLinks,
    searchAroundRelationships,
    removalUndo,
    removeLayer,
    removeSelectedObjectsFromMap,
    renameLayer,
    resourceError,
    resourceLoading,
    resourceUnavailable,
    restoredResourceIdRef,
    retryInitialResource,
    runFunctionSearchAround,
    runSearchAround,
    runSpatialSearch,
    saveConflict,
    saveDialogTarget,
    saveError,
    saveMap,
    saveName,
    saving,
    searchAroundError,
    searchAroundFunctionCandidates,
    searchAroundFunctionsError,
    searchAroundFunctionsLoading,
    searchAroundLoading,
    searchAroundOpen,
    searchAroundOverlay,
    searchAroundResults,
    selectAllVisibleMapItems,
    selectAllVisibleMapItemsOfCurrentType,
    selectHistogramRows,
    selectItemsIntersectingCurrentSelection,
    selection,
    selectionMenuPosition,
    selections,
    selectLayerMapItems,
    selectTimelineEntry,
    selectedObjectType,
    selectedTime,
    setActiveLeftPanel,
    setAddDialogOpen,
    setDirty,
    setFindQuery,
    setHistogramBinning,
    setHistogramFilters,
    setHistogramQuery,
    setMapTitle,
    setRemovalUndo,
    setResourceError,
    setResourceLoading,
    setSaveDialogTarget,
    setSaveError,
    setSaveName,
    setSearchAroundError,
    setSearchAroundOpen,
    setSearchAroundOverlay,
    setSearchAroundResults,
    setSelectionMenuPosition,
    setSelections,
    setSettingsDialogOpen,
    setSpatialSearchDrawing,
    setTemplateParameterDialogOpen,
    setTemplateParameterValues,
    setTimeSettings,
    setTimelineOpen,
    settingsDialogOpen,
    setStandardDrawingShape,
    setMapTool,
    shapeSelection,
    spatialObjectTypes,
    spatialSearchDrawing,
    spatialSearchError,
    spatialSearchLoading,
    spatialSearchObjectType,
    spatialSearchRecords,
    templateParameterDialogOpen,
    templateParameterValues,
    timeBindings,
    timeExtent,
    timeFilter,
    timelineBuckets,
    timelineEntries,
    timelineOpen,
    timelinePlaying,
    timelineSeries,
    timeRange,
    timeSettings,
    searchAroundMeasures,
    toggleLayer,
    toggleLayerLock,
    undoSelectedObjectRemoval,
    updateLayerColor,
    updateLayerStyle,
    userSettings,
    viewportBounds,
    viewLatestTime,
  } = controller;
  useProductContextMenu(embedded || resourceLoading || resourceUnavailable || mapResource ? null : false);
  const productCrumb = useMemo(() => embedded ? null : (
    <>
      <Icon icon="map" aria-hidden="true" />
      <strong>{mapTitle}</strong>
    </>
  ), [embedded, mapTitle]);
  const productActions = useMemo(() => embedded ? null : (
    <>
      {resourceUnavailable ? (
        <Tag icon="error" intent="danger" minimal>
          {i18n.t("map.resourceUnavailable")}
        </Tag>
      ) : saveConflict ? null : mapResource ? (
        <Tag
          className="map-top-bar__autosave"
          icon="saved"
          intent="success"
          minimal
        >
          {saving ? i18n.t("common.saving") : i18n.t("map.liveSave")}
        </Tag>
      ) : (
        <>
          <Tag icon="warning-sign" intent="warning" minimal>
            {i18n.t("map.unsavedResource")}
          </Tag>
          <Button
            disabled={resourceLoading || saving || !projectScope.projectId}
            icon="floppy-disk"
            intent="primary"
            loading={saving}
            onClick={handleSaveClick}
            small
          >
            {i18n.t("map.save")}
          </Button>
        </>
      )}
      <Button
        aria-label={i18n.t("map.settings")}
        className="map-top-bar__settings"
        disabled={resourceLoading || !projectScope.projectId}
        icon="cog"
        minimal
        onClick={() => setSettingsDialogOpen(true)}
        small
      />
    </>
  ), [
    embedded,
    handleSaveClick,
    i18n,
    mapResource,
    projectScope.projectId,
    resourceLoading,
    resourceUnavailable,
    saveConflict,
    saving,
    setSettingsDialogOpen
  ]);
  useProductContextCrumb(productCrumb);
  useProductContextActions(productActions);
  const canSearchAround = (
    mapSelectionSupportsSearchAround(selection)
    && (searchAroundRelationships.length > 0 || searchAroundFunctionCandidates.length > 0)
  );
  const canCreateShapeFromSelection = mapSelectionsSupportShapeCreation(selections);
  const canFilterToSelection = mapSelectionsSupportFiltering(selections);
  const clearSearchAround = () => {
    if (searchAroundOverlay?.kind === "function" || searchAroundOverlay?.kind === "merged-link") {
      mapTools.removeDrawings(searchAroundOverlay.drawingIds);
    }
    setSearchAroundOverlay(null);
  };
  const openSearchAround = () => {
    clearSearchAround();
    setSearchAroundResults([]);
    setSearchAroundError(null);
    setSearchAroundOpen(true);
  };

  return (
    <section
      className={mapAppRootClass({ embedded, embeddedOptions, theme: timeSettings.theme })}
      aria-label={i18n.t("section.map.label")}
    >
      <div className={`map-application__workspace${
        histogramFilters.length || timeFilter ? " has-filters" : ""
      }`}>
        <div className="map-application__canvas" ref={mapContainerRef} />
        {saveConflict ? (
          <Callout className="map-application__save-conflict" intent="warning" role="alert">
            <p>{i18n.t("map.saveConflict")}</p>
            <Button disabled={saving} onClick={handleSaveClick} small text={i18n.t("map.saveAs")} />
          </Callout>
        ) : null}
        {resourceLoading ? (
          <div
            aria-live="polite"
            aria-label={i18n.t("map.loading")}
            className="map-application__resource-loading"
            role="status"
          >
            <Spinner size={26} />
            <strong>{i18n.t("map.loading")}</strong>
          </div>
        ) : null}
        {resourceUnavailable ? (
          <div
            aria-label={i18n.t("map.resourceUnavailable")}
            className="map-application__resource-unavailable"
            role="alert"
          >
            <Callout
              icon="error"
              intent="danger"
              title={i18n.t("map.resourceUnavailable")}
            >
              <p>{resourceError ?? i18n.t("map.invalidResource")}</p>
              <p>{i18n.t("map.resourceUnavailableDescription")}</p>
              <Button
                icon="refresh"
                intent="primary"
                onClick={retryInitialResource}
                text={i18n.t("map.retryResource")}
              />
            </Callout>
          </div>
        ) : null}
        {selectionMenuPosition && (selections.length || mapTools.selectedAnnotations.length) ? (
          <MapSelectionContextMenu
            annotationCount={mapTools.selectedAnnotations.length}
            canCreateShape={canCreateShapeFromSelection}
            canFilterToSelection={canFilterToSelection}
            canSearchAround={canSearchAround}
            canSelectCurrentType={canSelectCurrentType}
            layers={layers}
            onClose={() => setSelectionMenuPosition(null)}
            onCreateShape={() => {
              if (mapSelectionsSupportShapeCreation(selections)) {
                mapTools.createShapeFromSelection(selections);
              }
            }}
            onDelete={() => {
              if (mapTools.selectedAnnotations.length) mapTools.removeSelectedAnnotation();
              if (selections.length) removeSelectedObjectsFromMap();
            }}
            onFilterToSelection={() => {
              if (!mapSelectionsSupportFiltering(selections)) return;
              setHistogramFilters((current) => mergeMapHistogramFilters(
                current,
                mapHistogramFiltersFromSelections(
                  selections,
                  i18n.t("map.filterToSelectedObjects")
                )
              ));
            }}
            onInvert={invertVisibleMapSelection}
            onMoveToExistingLayer={moveSelectionToExistingLayer}
            onMoveToNewLayer={moveSelectionToNewLayer}
            onSearchAround={openSearchAround}
            onSelectAll={selectAllVisibleMapItems}
            onSelectCurrentType={selectAllVisibleMapItemsOfCurrentType}
            onSelectIntersecting={selectItemsIntersectingCurrentSelection}
            position={selectionMenuPosition}
            selections={selections}
          />
        ) : null}

        <MapLeftPanel
          catalog={catalogState.catalog}
          activePanel={activeLeftPanel}
          basemap={timeSettings.basemap}
          basemapDefinitions={mapBasemaps.catalog?.basemaps ?? []}
          catalogLoading={catalogState.status === "loading"}
          coordinateMatch={coordinateMatch}
          currentZoom={currentZoom}
          findError={findError}
          findLoading={findLoading}
          findQuery={findQuery}
          findResults={findResults}
          histogramQuery={histogramQuery}
          histogramSections={histogramSections}
          histogramError={histogramError}
          histogramLoading={histogramLoading}
          annotationLayers={mapTools.annotationLayers}
          layers={layers}
          objectTypes={catalogState.status === "ready"
            ? catalogState.catalog.canonicalObjectTypes
            : []}
          functionStyleCandidates={mapFunctionStyles.candidates}
          functionDomainResolver={mapFunctionStyles.resolveNumericDomain}
          functionStyleErrorsByLayerId={mapFunctionStyles.errorsByLayerId}
          functionStyleValuesByLayerId={mapFunctionStyles.valuesByLayerId}
          categoricalCountsByLayerId={mapCategoricalCounts.countsByLayerId}
          choroplethLegendsByLayerId={mapChoroplethLegends}
          propertyDomains={propertyDomains}
          propertyDomainResolver={propertyDomainResolver}
          propertyDomainsLoading={propertyDomainsLoading}
          overlays={mapOverlays.overlays}
          unavailableOverlays={mapOverlays.unavailableOverlays}
          mapResource={mapResource}
          mapTitle={mapTitle}
          onActivePanelChange={setActiveLeftPanel}
          onAddLayer={() => setAddDialogOpen(true)}
          onAnnotationLayerStyleChange={mapTools.updateAnnotationLayerStyle}
          onBasemapChange={(basemap) => {
            setTimeSettings((current) => ({
              ...current,
              basemap: mapPolicy.settings.baseMaps.platformManagedEnabled ? basemap : "none"
            }));
            setDirty(true);
          }}
          onClearSearchAround={clearSearchAround}
          onCoordinateAnnotate={(match) => {
            mapNavigation.focusCoordinate(match);
            mapTools.addCoordinateAnnotation(match.coordinate, match.label);
          }}
          onCoordinateFocus={mapNavigation.focusCoordinate}
          onFindQueryChange={setFindQuery}
          onFindResultFocus={focusFindResult}
          onHistogramFilter={applyHistogramFilter}
          onHistogramBinningChange={(sectionId, binning) => setHistogramBinning(
            (current) => ({ ...current, [sectionId]: binning })
          )}
          onHistogramQueryChange={setHistogramQuery}
          onHistogramRowsSelect={selectHistogramRows}
          onLayerColorChange={updateLayerColor}
          onLayerLockToggle={toggleLayerLock}
          onLayerMove={moveLayer}
          onLayerRemove={removeLayer}
          onLayerRename={renameLayer}
          onLayerSelect={selectLayerMapItems}
          onLayerStyleChange={updateLayerStyle}
          onLayerToggle={toggleLayer}
          onOverlayOpacityChange={mapOverlays.setOpacity}
          onOverlayRemove={mapOverlays.remove}
          onOverlayToggle={mapOverlays.toggle}
          onRelatedResultFocus={(result, additive) => (
            focusMapPoint(result.point, result.record, additive)
          )}
          projectId={projectScope.projectId}
          unavailableLayers={controller.unavailableLayers}
          resourceError={
            (saveConflict ? null : resourceError)
            ?? pollingError
            ?? propertyDomainError
            ?? timeExtentError
          }
          searchAroundOverlay={searchAroundOverlay}
          savedStyles={{
            activeSavedStyleId: mapSavedStyles.activeSavedStyleId,
            onCreate: mapSavedStyles.create,
            onSelect: mapSavedStyles.select,
            savedStyles: mapSavedStyles.savedStyles
          }}
          showBasemapPicker={mapBasemapPickerVisible({ embedded, embeddedOptions })}
        />

        <MapLegendPanel
          categoricalCountsByLayerId={mapCategoricalCounts.countsByLayerId}
          choroplethLegendsByLayerId={mapChoroplethLegends}
          functionStyleCandidates={mapFunctionStyles.candidates}
          functionStyleValuesByLayerId={mapFunctionStyles.valuesByLayerId}
          initiallyCollapsed={embeddedOptions?.legendCollapsed}
          layers={layers}
          panelSize={embeddedOptions?.legendPanelSize}
          propertyDomains={propertyDomains}
        />

        <MapFilterBar
          filters={histogramFilters}
          onClear={() => setHistogramFilters([])}
          onRemove={(filterId) => setHistogramFilters((current) => (
            current.filter((filter) => filter.id !== filterId)
          ))}
          onRemoveTimeFilter={() => changeTimeFilter(null)}
          timeFilter={timeFilter}
          timeSettings={timeSettings}
        />

        <MapToolbar
          activeTool={mapTools.activeTool}
          annotationShape={mapTools.annotationShape}
          canSearchAround={canSearchAround}
          canSelectCurrentType={canSelectCurrentType}
          captureMode={!embedded
            ? "all"
            : embeddedOptions?.enableClipboardExport
              ? "clipboard"
              : "none"}
          drawingShape={mapTools.drawingShape}
          hasArtifacts={mapTools.hasArtifacts}
          hasSelection={Boolean(selections.length || mapTools.selectedAnnotations.length)}
          mapReady={loadState === "ready"}
          measurementLabel={mapTools.measurementLabel}
          onCapture={mapTools.captureMap}
          onAnnotationShapeChange={mapTools.setAnnotationShape}
          onClear={() => {
            if (mapTools.selectedAnnotations.length) mapTools.removeSelectedAnnotation();
            if (selections.length) removeSelectedObjectsFromMap();
            if (!mapTools.selectedAnnotations.length && !selections.length) mapTools.clearArtifacts();
          }}
          onDrawShapeChange={setStandardDrawingShape}
          onSearchAround={openSearchAround}
          onSelectAll={selectAllVisibleMapItems}
          onSelectCurrentType={selectAllVisibleMapItemsOfCurrentType}
          onInvertSelection={invertVisibleMapSelection}
          onSelectIntersecting={selectItemsIntersectingCurrentSelection}
          onSelectWithDrawingShape={beginDrawingSelection}
          onToolChange={setMapTool}
          shapeOperations={{
            active: Boolean(mapTools.activeDrawing),
            actions: mapTools.activeDrawing ? (
              <MapGeometryActions
                actionParameterDefaults={actionParameterDefaults}
                availableActionIds={availableActionIds}
                drawing={mapTools.activeDrawing}
                onActionApplied={onActionApplied}
                projectId={projectScope.projectId}
              />
            ) : undefined,
            editing: mapTools.drawingEditing,
            onDelete: mapTools.removeActiveDrawing,
            onSearchWithin: () => mapTools.activeDrawing && openSpatialSearch(mapTools.activeDrawing),
            selectionError: shapeSelection.error,
            selectionLoading: shapeSelection.loading,
            onSelectIntersecting: () => void shapeSelection.selectIntersecting()
          }}
        />

        <MapRightPanel
          actionParameterDefaults={actionParameterDefaults}
          applicationRegistry={applicationRegistry}
          availableActionIds={availableActionIds}
          annotation={mapTools.selectedAnnotation}
          annotations={mapTools.selectedAnnotations}
          annotationEditing={mapTools.annotationEditing}
          bindings={timeBindings}
          entries={timelineEntries}
          extent={timeRange ?? timeExtent}
          functionStyleCandidates={mapFunctionStyles.candidates}
          logicFunctionDefinitions={mapFunctionStyles.definitions}
          functionStyleErrorsByLayerId={mapFunctionStyles.errorsByLayerId}
          functionStyleValuesByLayerId={mapFunctionStyles.valuesByLayerId}
          layers={layers}
          linkedEventLimit={mapPolicy.settings.dataLoading.searchAroundLimit}
          mapResource={mapResource}
          onAnnotationChange={mapTools.updateSelectedAnnotation}
          onActionApplied={onActionApplied}
          onLinkedEventAdd={addSelectedObjects}
          onLinkedEventOpen={(record) => {
            const route = objectExplorerRecordRoute(window.location.href, {
              projectId: projectScope.projectId,
              objectId: record.objectId,
              objectTypeId: record.objectTypeId
            });
            window.open(route, "_blank", "noopener,noreferrer");
          }}
          onLinkedEventTimeSelect={(eventExtent) => {
            if (eventExtent.end > eventExtent.start) {
              changeTimeRange(eventExtent);
            } else {
              changeSelectedTime(eventExtent.start);
            }
          }}
          onComputedFieldAdd={(layerId, candidate) => {
            const layer = layers.find((item) => item.id === layerId);
            if (!layer) return;
            updateLayerStyle(layerId, {
              computedFields: mapFunctionComputedFieldsWithCandidate(
                layer.style.computedFields,
                candidate
              )
            });
          }}
          onComputedFieldRemove={(layerId, fieldId) => {
            const layer = layers.find((item) => item.id === layerId);
            if (!layer) return;
            updateLayerStyle(layerId, {
              computedFields: mapFunctionComputedFieldsWithoutField(
                layer.style.computedFields,
                fieldId
              )
            });
          }}
          onTimeSeriesToggle={pinnedTimeSeries.toggle}
          pinnedTimeSeriesIds={pinnedTimeSeries.ids}
          onAnnotationFocus={(annotation) => {
            setSelections([]);
            mapTools.selectAnnotations([annotation.id], false);
          }}
          selectedObjectType={selectedObjectType}
          projectId={projectScope.projectId}
          relatedLinks={relatedLinks}
          selectedTime={selectedTime}
          selection={selection}
          selections={selections}
          searchAroundEdge={mapTools.activeDrawing?.searchAroundEdge}
          timeSettings={timeSettings}
          viewport={viewportBounds}
          onSelectionFocus={(selected) => focusMapPoint(
            selected.point,
            selected.record,
            false,
            selected.renderSource,
            selected.layerId
          )}
        />

        <MapTimeline
          bindings={timeBindings}
          buckets={timelineBuckets}
          entries={timelineEntries}
          extent={timeExtent}
          filter={timeFilter}
          latest={latestTime}
          onClose={() => {
            setTimelineOpen(false);
            setDirty(true);
          }}
          onEntrySelect={selectTimelineEntry}
          onFilterChange={changeTimeFilter}
          onLatest={viewLatestTime}
          onOpen={() => {
            setTimelineOpen(true);
            setDirty(true);
          }}
          onRangeChange={changeTimeRange}
          onPlayingChange={changeTimelinePlaying}
          onPlaybackPositionChange={onPlaybackPositionChange}
          onSelectedTimeChange={changeSelectedTime}
          onSeriesRemove={searchAroundMeasures.remove}
          onSeriesVisibilityToggle={searchAroundMeasures.toggleVisibility}
          open={timelineOpen}
          playing={timelinePlaying}
          range={timeRange}
          selectedTime={selectedTime}
          autoPauseAt={autoPauseAt}
          series={timelineSeries}
          timeSettings={timeSettings}
          viewportBounds={viewportBounds}
        />
        {userSettings.geoJsonPanelEnabled ? (
          <Suspense fallback={<span role="status">{i18n.t("common.loading")}</span>}>
            <MapGeoJsonPanel
              onAdd={mapTools.addAnnotations}
              onClose={() => applyMapUserSettings({
                ...userSettings,
                geoJsonPanelEnabled: false
              })}
            />
          </Suspense>
        ) : null}
        {removalUndo ? (
          <MapUndoToast
            count={removalUndo.count}
            onDismiss={() => setRemovalUndo(null)}
            onUndo={undoSelectedObjectRemoval}
          />
        ) : null}
        {mapTools.annotationUndo ? (
          <MapUndoToast
            count={mapTools.annotationUndo.length}
            onDismiss={mapTools.dismissAnnotationUndo}
            onUndo={() => mapTools.restoreAnnotation(mapTools.annotationUndo!)}
          />
        ) : null}
      </div>

      <MapAddObjectsDialog
        activeOverlayResourceIds={new Set(mapOverlays.overlays.map((overlay) => overlay.resourceId))}
        automaticObjectSearch={mapPolicy.settings.dataLoading.automaticObjectSearch}
        availableOverlays={mapOverlays.available}
        catalogState={catalogState}
        isOpen={addDialogOpen}
        objectSearchLimit={mapPolicy.settings.dataLoading.objectSearchLimit}
        onAddOverlays={mapOverlays.add}
        onAddAllObjects={addAllObjects}
        onAddSelected={addSelectedObjects}
        onClose={() => setAddDialogOpen(false)}
        overlayError={mapOverlays.error}
        overlayLoading={mapOverlays.loading}
        projectId={projectScope.projectId}
        timeSeriesBuckets={timeSettings.timeSeriesBuckets}
      />
      <MapSearchAroundDialog
        error={searchAroundError ?? searchAroundFunctionsError}
        functionCandidates={searchAroundFunctionCandidates}
        functionsLoading={searchAroundFunctionsLoading}
        isOpen={searchAroundOpen}
        loading={searchAroundLoading}
        onClose={() => setSearchAroundOpen(false)}
        onFocusResult={(result) => {
          void focusFindResult(result);
          setSearchAroundOpen(false);
        }}
        onRunFunction={(candidate, values) => {
          void runFunctionSearchAround(candidate, values);
        }}
        onRun={(related) => void runSearchAround(related)}
        relatedLinks={searchAroundRelationships}
        results={searchAroundResults}
        selection={selection}
        selections={selections}
      />
      <MapSpatialSearchDialog
        drawing={spatialSearchDrawing}
        error={spatialSearchError}
        isOpen={Boolean(spatialSearchDrawing)}
        loading={spatialSearchLoading}
        objectTypes={spatialObjectTypes}
        onAddAll={addSpatialSearchResults}
        onAddSelected={addSpatialSearchResults}
        onClose={() => setSpatialSearchDrawing(null)}
        onSearch={(objectType, query) => void runSpatialSearch(objectType, query)}
        resultRecords={spatialSearchObjectType ? spatialSearchRecords : []}
        selectedObjectType={spatialSearchObjectType}
      />
      {saveDialogTarget === "template" ? (
        <Suspense fallback={<span role="status">{i18n.t("common.loading")}</span>}>
          <MapTemplateSaveDialog
            catalog={catalogState.catalog}
            error={saveError}
            isOpen
            layers={layers}
            name={saveName}
            onClose={() => setSaveDialogTarget(null)}
            onNameChange={setSaveName}
            onSave={(configuration) => void saveMap(saveName, configuration)}
            projectId={projectScope.projectId}
            saving={saving}
            timelineOpen={timelineOpen}
          />
        </Suspense>
      ) : <MapSaveDialog
        description={saveConflict ? i18n.t("map.saveCopyVisibility") : undefined}
        error={saveError} isOpen={saveDialogTarget === "map"} name={saveName}
        onClose={() => setSaveDialogTarget(null)} onNameChange={setSaveName}
        onSave={() => void saveMap(saveName, undefined, false, saveConflict ? null : mapResource)} saving={saving}
      />}
      <MapTemplateParameterDialog
        initialValues={templateParameterValues ?? {}}
        isOpen={Boolean(!embedded && activeTemplate && templateParameterDialogOpen)}
        loading={resourceLoading}
        onApply={(values) => {
          restoredResourceIdRef.current = null;
          setTemplateParameterDialogOpen(false);
          setResourceLoading(true);
          setResourceError(null);
          setTemplateParameterValues(values);
        }}
        onClose={() => setTemplateParameterDialogOpen(false)}
        parameters={activeTemplate?.parameters ?? []}
      />
      <MapSettingsDialog
        constraints={mapPolicy.settings.dataLoading}
        isOpen={settingsDialogOpen}
        onApply={applyMapSettings}
        onApplyUserSettings={applyMapUserSettings}
        onClose={() => setSettingsDialogOpen(false)}
        settings={timeSettings}
        userSettings={userSettings}
      />
    </section>
  );
}

type MapFilterBarProps = {
  filters: MapHistogramFilter[];
  onClear: () => void;
  onRemove: (filterId: string) => void;
  onRemoveTimeFilter: () => void;
  timeFilter: MapTimeExtent | null;
  timeSettings: MapTimeDisplaySettings;
};

function MapFilterBar({
  filters,
  onClear,
  onRemove,
  onRemoveTimeFilter,
  timeFilter,
  timeSettings
}: MapFilterBarProps) {
  const i18n = useI18n();
  if (!filters.length && !timeFilter) return null;
  return (
    <div className="map-application__filter-bar">
      <strong>{i18n.t("map.filters")}</strong>
      <div>
        {filters.map((filter) => (
          <Tag
            icon={filter.mode === "include" ? "filter-keep" : "filter-remove"}
            intent={filter.mode === "include" ? "primary" : "warning"}
            key={filter.id}
            onRemove={() => onRemove(filter.id)}
          >
            {filter.propertyLabel}: {filter.valueLabels.join(", ")}
          </Tag>
        ))}
        {timeFilter ? (
          <Tag icon="time" intent="primary" onRemove={onRemoveTimeFilter}>
            {i18n.t("map.timeFilter")}: {formatMapTimeRange(
              timeFilter,
              i18n.locale,
              timeSettings
            )}
          </Tag>
        ) : null}
      </div>
      <Button
        icon="cross"
        minimal
        onClick={onClear}
        small
        text={i18n.t("map.clearFilters")}
      />
    </div>
  );
}

type MapUndoToastProps = {
  count: number;
  onDismiss: () => void;
  onUndo: () => void;
};

function MapUndoToast({ count, onDismiss, onUndo }: MapUndoToastProps) {
  const i18n = useI18n();
  return (
    <div
      aria-live="polite"
      className="map-application__undo-toast"
      role="status"
    >
      <Icon icon="trash" />
      <span>{i18n.t("map.removedObjectCount", { count })}</span>
      <Button minimal onClick={onUndo} small text={i18n.t("map.undo")} />
      <Button
        aria-label={i18n.t("common.close")}
        icon="cross"
        minimal
        onClick={onDismiss}
        small
      />
    </div>
  );
}
