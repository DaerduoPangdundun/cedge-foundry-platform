import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const MAP_SOURCE_MAX_LINES = 1200;
const mapRoot = new URL("../", import.meta.url);

describe("Map application architecture", () => {
  it("keeps primary application modules below the agreed line limit", () => {
    for (const path of ["../app/useMapAppController.ts", "../app/MapAppView.tsx"]) {
      const source = readFileSync(new URL(path, import.meta.url), "utf8");
      const lineCount = source.split(/\r?\n/u).length;
      expect(lineCount, path).toBeLessThanOrEqual(MAP_SOURCE_MAX_LINES);
    }
  });

  it("keeps every Map source file below the agreed line limit", () => {
    const sourceFiles = collectSourceFiles(mapRoot);
    expect(sourceFiles.length).toBeGreaterThan(0);
    for (const sourceFile of sourceFiles) {
      const lineCount = readFileSync(sourceFile, "utf8").split(/\r?\n/u).length;
      expect(lineCount, sourceFile.pathname).toBeLessThanOrEqual(MAP_SOURCE_MAX_LINES);
    }
  });

  it("splits Map panel styles by capability and preserves their load order", () => {
    const appSource = readFileSync(new URL("../app/MapApp.tsx", import.meta.url), "utf8");
    const panelStyles = [
      "MapLayerPanels.css",
      "MapExplorePanels.css",
      "MapObjectPanels.css",
      "MapOverlayPanels.css"
    ];
    let previousImportIndex = -1;
    for (const fileName of panelStyles) {
      const importIndex = appSource.indexOf(`import "./${fileName}";`);
      expect(importIndex, fileName).toBeGreaterThan(previousImportIndex);
      previousImportIndex = importIndex;
      const lineCount = readFileSync(new URL(`../app/${fileName}`, import.meta.url), "utf8")
        .split(/\r?\n/u).length;
      expect(lineCount, fileName).toBeLessThanOrEqual(500);
    }
    expect(appSource).not.toContain('import "./MapPanels.css";');
  });

  it("keeps split Map runtime services within the 800-line domain limit", () => {
    for (const path of [
      "../runtime/services/mapService.ts",
      "../runtime/services/mapObjectRecordService.ts",
      "../runtime/services/mapFunctionService.ts",
      "../runtime/services/mapFunctionExecutionPlan.ts",
      "../runtime/services/mapPerformance.ts",
      "../runtime/services/mapPlatformService.ts",
      "../runtime/services/mapResourceService.ts"
    ]) {
      const source = readFileSync(new URL(path, import.meta.url), "utf8");
      const lineCount = source.split(/\r?\n/u).length;
      expect(lineCount, path).toBeLessThanOrEqual(800);
    }
  });

  it("keeps primary panels in dedicated modules", () => {
    const source = readFileSync(new URL("../app/MapAppView.tsx", import.meta.url), "utf8");
    const controllerSource = readFileSync(
      new URL("../app/useMapAppController.ts", import.meta.url),
      "utf8"
    );
    const leftPanelSource = readFileSync(
      new URL("../components/panels/MapLeftPanel.tsx", import.meta.url),
      "utf8"
    );
    expect(source).toContain(
      'import { MapLeftPanel } from "../components/panels/MapLeftPanel"'
    );
    expect(source).toContain(
      'import { MapRightPanel } from "../components/panels/MapRightPanel"'
    );
    expect(source).toContain(
      'import { MapSpatialSearchDialog } from "../components/dialogs/MapSpatialSearchDialog"'
    );
    expect(source).toContain('from "../components/dialogs/MapDialogs"');
    expect(source).toContain(
      'import { MapToolbar } from "../components/toolbar/MapToolbar"'
    );
    expect(controllerSource).toContain(
      'import { useMapLayerRuntime } from "../runtime/hooks/useMapLayerRuntime"'
    );
    expect(controllerSource).toContain(
      'import { useMapToolsRuntime } from "../runtime/hooks/useMapToolsRuntime"'
    );
    expect(leftPanelSource).toContain(
      'import { MapLayerPanel } from "./layers/MapLayerPanel"'
    );
  });

  it("keeps saved-resource restoration visible and interaction-safe", () => {
    const appSource = readFileSync(new URL("../app/MapAppView.tsx", import.meta.url), "utf8");
    const styleSource = readFileSync(new URL("../app/MapApp.css", import.meta.url), "utf8");
    expect(appSource).toContain("resourceLoading ? (");
    expect(appSource).toContain('aria-label={i18n.t("map.loading")}');
    expect(appSource).toContain('role="status"');
    expect(styleSource).toContain(".map-application__resource-loading");
    expect(styleSource).toContain("pointer-events: all");
    expect(appSource).toContain("resourceUnavailable ? (");
    expect(appSource).toContain('className="map-application__resource-unavailable"');
    expect(appSource).toContain("onClick={retryInitialResource}");
    expect(styleSource).toContain(".map-application__resource-unavailable");
  });

  it("only claims live save after an unsaved Map has a persistent resource", () => {
    const appSource = readFileSync(new URL("../app/MapAppView.tsx", import.meta.url), "utf8");
    expect(appSource).toContain(": mapResource ? (");
    expect(appSource).toContain("{resourceUnavailable ? (");
    expect(appSource).toContain('i18n.t("map.unsavedResource")');
    expect(appSource).toContain("onClick={handleSaveClick}");
    expect(appSource).toContain('i18n.t("map.liveSave")');
  });

  it("persists the synchronized layer ref instead of a stale render snapshot", () => {
    const controllerSource = readFileSync(
      new URL("../app/useMapAppController.ts", import.meta.url),
      "utf8"
    );
    expect(controllerSource).toContain("useSynchronizedMapLayers()");
    expect(controllerSource).toContain("layers: layersRef.current");
    expect(controllerSource).toContain("mapSavedStyles.persisted(layersRef.current)");
  });

  it("uses the shared Ontology numeric contract across style editors", () => {
    for (const path of [
      "../components/panels/layers/MapLayerColorEditor.tsx",
      "../components/panels/layers/MapPointDisplayEditor.tsx",
      "../components/panels/layers/MapHeatmapDisplayEditor.tsx",
      "../components/panels/layers/MapChoroplethDisplayEditor.tsx"
    ]) {
      const source = readFileSync(new URL(path, import.meta.url), "utf8");
      expect(source, path).toContain("ontologyPropertyTypeIsNumeric");
    }
  });

  it("keeps layer and selection mutations in one application domain hook", () => {
    const controllerSource = readFileSync(
      new URL("../app/useMapAppController.ts", import.meta.url),
      "utf8"
    );
    const actionsSource = readFileSync(
      new URL("../app/useMapLayerSelectionActions.ts", import.meta.url),
      "utf8"
    );
    expect(controllerSource).toContain(
      'import { useMapLayerSelectionActions } from "./useMapLayerSelectionActions"'
    );
    expect(controllerSource).not.toContain("normalizeMapEditedTileLoadingMethods");
    expect(controllerSource).not.toContain("moveSelectionsToExistingLayer");
    expect(actionsSource).toContain("function updateLayerStyle");
    expect(actionsSource).toContain("function removeSelectedObjectsFromMap");
    expect(actionsSource).toContain("function moveSelectionToNewLayer");
  });

  it("keeps supplemental display lifecycle and incremental selection updates explicit", () => {
    const layerRuntimeSource = readFileSync(
      new URL("../runtime/hooks/useMapLayerRuntime.ts", import.meta.url),
      "utf8"
    );
    const supplementalSource = readFileSync(
      new URL("../runtime/displays/mapSupplementalDisplayRuntime.ts", import.meta.url),
      "utf8"
    );
    expect(layerRuntimeSource).toContain("reconcileMapSupplementalDisplays({");
    expect(layerRuntimeSource).toContain("source.updateData({ update: updates })");
    expect(layerRuntimeSource).not.toContain("reconcileMapClusterDisplay(");
    expect(supplementalSource).toContain("mapHeatmapRuntimePrefix(layerId)");
    expect(supplementalSource).toContain("mapTrackRuntimePrefix(layerId)");
    expect(supplementalSource).toContain("removeMapRuntimeLayer(");
  });

  it("integrates governed object and shape Actions into official Map surfaces", () => {
    const appSource = readFileSync(new URL("../app/MapAppView.tsx", import.meta.url), "utf8");
    const toolbarSource = readFileSync(
      new URL("../components/toolbar/MapToolbar.tsx", import.meta.url),
      "utf8"
    );
    const rightPanelSource = readFileSync(
      new URL("../components/panels/MapRightPanel.tsx", import.meta.url),
      "utf8"
    );
    const situationSource = readFileSync(
      new URL("../components/panels/MapObjectSituationTab.tsx", import.meta.url),
      "utf8"
    );
    const geometrySource = readFileSync(
      new URL("../model/actions/mapGeometryActions.ts", import.meta.url),
      "utf8"
    );
    expect(appSource).toContain("<MapGeometryActions");
    expect(toolbarSource).toContain("{shapeOperations.actions}");
    expect(rightPanelSource).toContain("<MapObjectSelectionDetail");
    expect(situationSource).toContain("<MapObjectDecisionPanel");
    expect(situationSource).toContain("<MapObjectActions");
    expect(situationSource).toContain("useMapOperationalAwareness");
    expect(geometrySource).toContain('hasGeoTypeClass(parameter, "geopoint")');
    expect(geometrySource).toContain('hasGeoTypeClass(parameter, "geojson")');
    expect(geometrySource).not.toContain("objectTypeId:");
  });

  it("keeps multi-object situation in the Map host on the neutral operational contract", () => {
    const rightPanelSource = readFileSync(
      new URL("../components/panels/MapRightPanel.tsx", import.meta.url),
      "utf8"
    );
    const multiSituationSource = readFileSync(
      new URL("../components/panels/MapMultiSelectionSituationPanel.tsx", import.meta.url),
      "utf8"
    );
    const situationHookSource = readFileSync(
      new URL("../runtime/hooks/useMapOperationalSituation.ts", import.meta.url),
      "utf8"
    );
    expect(rightPanelSource).toContain("selections.length > 1");
    expect(rightPanelSource).toContain("<MapMultiSelectionSituationPanel");
    expect(rightPanelSource.indexOf("selections.length > 1"))
      .toBeLessThan(rightPanelSource.indexOf("annotations.length + selections.length > 1"));
    expect(multiSituationSource).toContain("<OperationalSituation");
    expect(multiSituationSource).not.toContain("../gotham/");
    expect(situationHookSource).toContain("OPERATIONAL_SITUATION_MAX_SOURCE_ITEMS");
    expect(situationHookSource).not.toContain("focus:");
  });

  it("persists saved styles as whole-map resource state", () => {
    const controllerSource = readFileSync(
      new URL("../app/useMapAppController.ts", import.meta.url),
      "utf8"
    );
    const stylePanelSource = readFileSync(
      new URL("../components/panels/layers/MapLayerStylePanel.tsx", import.meta.url),
      "utf8"
    );
    const resourceSource = readFileSync(
      new URL("../model/resource/mapResource.ts", import.meta.url),
      "utf8"
    );
    expect(controllerSource).toContain("useMapSavedStyles");
    expect(stylePanelSource).toContain("<MapSavedStylesControl");
    expect(stylePanelSource).not.toContain("<HTMLSelect disabled");
    expect(resourceSource).toContain("savedStyles?: MapSavedStyle[]");
    expect(resourceSource).toContain("activeSavedStyleId?: string");
  });

  it("keeps time controls in Timeline and the right panel focused on selection", () => {
    const appSource = readFileSync(new URL("../app/MapAppView.tsx", import.meta.url), "utf8");
    const appStyles = readFileSync(new URL("../app/MapApp.css", import.meta.url), "utf8");
    const timelineStyles = readFileSync(
      new URL("../components/time/MapTime.css", import.meta.url),
      "utf8"
    );
    const rightPanelSource = readFileSync(
      new URL("../components/panels/MapRightPanel.tsx", import.meta.url),
      "utf8"
    );
    expect(appSource).toContain("<MapTimeline");
    expect(rightPanelSource).not.toContain("MapTimePanel");
    expect(rightPanelSource).not.toContain("map.timeSelection");
    expect(rightPanelSource).not.toContain("map.snapshots");
    expect(rightPanelSource).toContain('i18n.t("map.selection")');
    expect(rightPanelSource).not.toContain('<Icon icon="selection" />');
    expect(appStyles).toContain(".map-application__series {");
    expect(appStyles).toContain("left: 12px;");
    expect(timelineStyles).toContain("right: 0;");
    expect(timelineStyles).toContain("left: 0;");
    expect(timelineStyles).toContain(
      "grid-template-columns: var(--map-left-panel-width) minmax(0, 1fr);"
    );
    expect(timelineStyles).toContain(".map-application__timeline-legend-heading");
  });

  it("lets selected-object details use the available map height without nested fixed panels", () => {
    const appStyles = readFileSync(new URL("../app/MapApp.css", import.meta.url), "utf8");
    const panelStyles = readFileSync(new URL("../app/MapObjectPanels.css", import.meta.url), "utf8");
    expect(appStyles).toContain("--map-right-panel-width: min(440px, calc(100vw - 24px))");
    expect(appStyles).toContain("max-height: calc(100% - 72px)");
    expect(appStyles).toContain("overflow-wrap: anywhere");
    expect(appStyles).toContain("grid-template-columns: 72px minmax(0, 1fr)");
    expect(appStyles).toContain("overflow-x: hidden");
    expect(appStyles).toContain("scrollbar-width: thin");
    expect(appStyles).toContain("scrollbar-color: rgb(95 107 124 / 24%) transparent");
    expect(appStyles).toContain(".map-application__right-content::-webkit-scrollbar");
    expect(appStyles).toContain(".map-application__right-content::-webkit-scrollbar-thumb");
    expect(appStyles).toContain("touch-action: pan-y");
    expect(appStyles).not.toContain("max-height: min(560px, calc(100% - 72px))");
    expect(panelStyles).toContain("grid-template-columns: repeat(4, minmax(0, 1fr))");
    expect(panelStyles).toContain("min-height: 30px");
    expect(panelStyles).not.toContain("min-width: max-content");
    expect(panelStyles).not.toContain("max-height: 230px");
  });

  it("adapts the shared Object Explorer for map object selection", () => {
    const appSource = readFileSync(new URL("../app/MapAppView.tsx", import.meta.url), "utf8");
    const dialogSource = readFileSync(
      new URL("../components/dialogs/MapAddObjectsDialog.tsx", import.meta.url),
      "utf8"
    );
    expect(dialogSource).toContain(
      '} from "../../../object-explorer/public/objectExplorerPublic"'
    );
    expect(dialogSource).toContain("spatialMapObjectTypes");
    expect(appSource).not.toContain("addObjectRequestRef");
    expect(appSource).not.toContain("selectedAddObjectIds");
  });

  it("executes drawn-area object searches through read-only object cursors", () => {
    const controllerSource = readFileSync(
      new URL("../app/useMapAppController.ts", import.meta.url),
      "utf8"
    );
    const searchSource = readFileSync(
      new URL("../model/add/mapSpatialSearch.ts", import.meta.url),
      "utf8"
    );
    expect(controllerSource).toContain("loadAllMapFilteredObjectRecords");
    expect(controllerSource).toContain("mapSpatialSearchFilterExpression");
    expect(controllerSource).not.toContain("mapRecordsMatchingSpatialQuery");
    expect(searchSource).toContain("PlatformObjectFilterExpression");
    expect(searchSource).not.toContain("PlatformObjectRecord");
  });

  it("executes on-map object find through read-only object queries", () => {
    const controllerSource = readFileSync(
      new URL("../app/useMapAppController.ts", import.meta.url),
      "utf8"
    );
    const runtimeSource = readFileSync(
      new URL("../runtime/hooks/useMapFindRuntime.ts", import.meta.url),
      "utf8"
    );
    const navigationSource = readFileSync(
      new URL("../model/navigation/mapNavigation.ts", import.meta.url),
      "utf8"
    );
    expect(controllerSource).toContain("useMapFindRuntime(layers, findQuery, projectScope)");
    expect(runtimeSource).toContain("queryMapObjectRecords(");
    expect(runtimeSource).toContain("mapFindObjectSetFilterExpression(layer, query)");
    expect(navigationSource).not.toContain("mapFindResultsOnMap");
    expect(controllerSource).not.toContain("mapFindResultsOnMap");
  });

  it("keeps transient Map reads off the durable ObjectSet materialization route", () => {
    const serviceSource = readFileSync(
      new URL("../runtime/services/mapObjectRecordService.ts", import.meta.url),
      "utf8"
    );
    expect(serviceSource).toContain('"/api/objects/query-page"');
    expect(serviceSource).not.toContain('"/api/object-sets/query"');
  });

  it("keeps object-record transport behind its dedicated service boundary", () => {
    const facadeSource = readFileSync(
      new URL("../runtime/services/mapService.ts", import.meta.url),
      "utf8"
    );
    const pollingSource = readFileSync(
      new URL("../runtime/services/mapLatestPolling.ts", import.meta.url),
      "utf8"
    );
    const recordSource = readFileSync(
      new URL("../runtime/services/mapObjectRecordService.ts", import.meta.url),
      "utf8"
    );
    expect(facadeSource).not.toMatch(
      /export\s*\{[\s\S]*loadAllMapObjectRecords[\s\S]*\}\s*from\s*["']\.\/mapObjectRecordService["']/u
    );
    expect(pollingSource).toContain('from "./mapObjectRecordService"');
    expect(pollingSource).toContain("loadMapLatestObjectRecords(");
    expect(recordSource).toContain('kind: "object_ids"');
    expect(recordSource).toContain("timeSeriesBuckets: options.timeSeriesBuckets");
    expect(recordSource).toContain("collectCursorPages({");
    expect(recordSource).toContain("maxItems: MAX_MAP_OBJECT_RECORDS");
    expect(recordSource).not.toContain("seenCursors");
    expect(recordSource).not.toContain('limit: "500"');
  });

  it("keeps project-resource transport out of the object analytics service", () => {
    const analyticsSource = readFileSync(
      new URL("../runtime/services/mapService.ts", import.meta.url),
      "utf8"
    );
    const resourceSource = readFileSync(
      new URL("../runtime/services/mapResourceService.ts", import.meta.url),
      "utf8"
    );
    expect(analyticsSource).not.toContain("PlatformProjectResource");
    expect(analyticsSource).not.toContain("apiPatch");
    expect(resourceSource).toContain("loadMapResourcePages(");
    expect(resourceSource).toContain("createMapResource(");
    expect(resourceSource).toContain("loadMapSavedObjectSetPage(");
  });

  it("runs Map Function inputs through governed server-side Object bindings", () => {
    const functionSource = readFileSync(
      new URL("../runtime/services/mapFunctionService.ts", import.meta.url),
      "utf8"
    );
    expect(functionSource).toContain("inputBindings:");
    expect(functionSource).toContain('kind: "object_query"');
    expect(functionSource).toContain('kind: "object_ids"');
    expect(functionSource).toContain("objectIds: records.map((record) => record.objectId)");
    expect(functionSource).not.toContain(
      "input: { [candidate.objectInput.id]: records }"
    );
  });

  it("records stage-level Map load diagnostics through one runtime boundary", () => {
    const performanceSource = readFileSync(
      new URL("../runtime/services/mapPerformance.ts", import.meta.url),
      "utf8"
    );
    const controllerSource = readFileSync(
      new URL("../app/useMapAppController.ts", import.meta.url),
      "utf8"
    );
    for (const stage of [
      "catalog",
      "resource",
      "resource_restore",
      "overlay_catalog",
      "overlay_content",
      "object_records",
      "function",
      "interactive"
    ]) {
      expect(performanceSource).toContain(`| "${stage}"`);
    }
    expect(performanceSource).toContain("foundry:map-performance");
    expect(performanceSource).toContain("__FOUNDRY_MAP_PERFORMANCE__");
    expect(controllerSource).toContain("useMapLoadPerformance({");
  });

  it("routes location search and reverse geocoding through the Map system service", () => {
    const panelSource = readFileSync(
      new URL("../components/panels/find/MapFindPanel.tsx", import.meta.url),
      "utf8"
    );
    const runtimeSource = readFileSync(
      new URL("../runtime/hooks/useMapGeocodingRuntime.ts", import.meta.url),
      "utf8"
    );
    const serviceSource = readFileSync(
      new URL("../runtime/services/mapPlatformService.ts", import.meta.url),
      "utf8"
    );
    expect(panelSource).toContain("useMapGeocodingRuntime(");
    expect(panelSource).toContain('const [locationQuery, setLocationQuery] = useState("")');
    expect(panelSource).toContain("parseMapCoordinateQuery(locationQuery)");
    expect(panelSource).not.toContain("fetch(");
    expect(panelSource).not.toContain("/api/map/geocoding");
    expect(runtimeSource).toContain("searchMapLocations(");
    expect(runtimeSource).toContain("reverseMapLocation(");
    expect(serviceSource).toContain('"/api/map/geocoding/status"');
    expect(serviceSource).toContain("`/api/map/geocoding/search?");
    expect(serviceSource).toContain("`/api/map/geocoding/reverse?");
  });

  it("loads property styling domains through system ObjectSet reducers", () => {
    const domainSource = readFileSync(
      new URL("../runtime/hooks/useMapPropertyDomains.ts", import.meta.url),
      "utf8"
    );
    const colorEditorSource = readFileSync(
      new URL("../components/panels/layers/MapLayerColorEditor.tsx", import.meta.url),
      "utf8"
    );
    const pointEditorSource = readFileSync(
      new URL("../components/panels/layers/MapPointDisplayEditor.tsx", import.meta.url),
      "utf8"
    );
    expect(domainSource).toContain("loadMapNumericPropertyDomain(");
    expect(domainSource).toContain("mapNumericPropertyDomainSources(layers)");
    expect(colorEditorSource).toContain("propertyDomains[mapPropertyDomainKey(");
    expect(pointEditorSource).toContain("propertyDomains[mapPropertyDomainKey(");
    expect(colorEditorSource).not.toContain("mapContinuousDomain");
    expect(pointEditorSource).not.toContain("mapContinuousDomain");
    expect(colorEditorSource).toContain("mapFunctionRenderDomain");
    expect(pointEditorSource).toContain("mapFunctionRenderDomain");
    expect(colorEditorSource).toContain("functionDomainResolver(candidate, layer.records)");
    expect(pointEditorSource).toContain("functionDomainResolver(candidate, layer.records)");
    expect(colorEditorSource).not.toContain("?? [0, 1]");
    expect(pointEditorSource).not.toContain("?? [0, 1]");
    const categorySource = readFileSync(
      new URL("../runtime/hooks/useMapCategoricalCounts.ts", import.meta.url),
      "utf8"
    );
    const legendSource = readFileSync(
      new URL("../components/panels/layers/MapLayerLegendPanel.tsx", import.meta.url),
      "utf8"
    );
    expect(categorySource).toContain("loadMapCategoricalPropertyCounts(");
    expect(legendSource).toContain("categoricalCounts");
  });

  it("scopes time domains and histogram aggregation to exact layer ObjectSets", () => {
    const timeSource = readFileSync(
      new URL("../runtime/hooks/useMapTimeExtentRuntime.ts", import.meta.url),
      "utf8"
    );
    const histogramSource = readFileSync(
      new URL("../runtime/hooks/useMapHistogramRuntime.ts", import.meta.url),
      "utf8"
    );
    expect(timeSource).toContain("mapLayerObjectSetFilterExpression(layer)");
    expect(timeSource).toContain("source.filterExpression");
    expect(histogramSource).toContain(
      "mapLayerScopedFilterExpression(layer, histogramFilter)"
    );
    expect(histogramSource).toContain("aggregateMapObjects({");
  });

  it("captures spatial select values before scheduling state updates", () => {
    const dialogSource = readFileSync(
      new URL("../components/dialogs/MapSpatialSearchDialog.tsx", import.meta.url),
      "utf8"
    );
    expect(dialogSource).toContain(
      "const predicate = event.currentTarget.value as MapSpatialPredicate"
    );
    expect(dialogSource).toContain(
      "const unit = event.currentTarget.value as MapDistanceUnit"
    );
    expect(dialogSource).not.toMatch(
      /setQuery\(\(current\)[\s\S]{0,160}event\.currentTarget\.value/u
    );
  });

  it("inherits the shell project context for new maps", () => {
    const shellSource = readFileSync(
      new URL("../../../app/shell/section-renderers.tsx", import.meta.url),
      "utf8"
    );
    const appSource = readFileSync(
      new URL("../app/useMapAppController.ts", import.meta.url),
      "utf8"
    );
    expect(shellSource).toContain(
      "applicationRegistry={context.data.applicationRegistry}"
    );
    expect(shellSource).toContain(
      "preferredProjectId={context.projectContext?.id}"
    );
    expect(appSource).toContain(
      "mapProjectScope(window.location.search, preferredProjectId)"
    );
  });

  it("exposes a narrow public entrypoint and keeps implementation folders explicit", () => {
    const entrypoint = readFileSync(new URL("../index.ts", import.meta.url), "utf8");
    expect(entrypoint.trim()).toBe([
      'export { MapApp } from "./app/MapApp";',
      'export { MapWorkspace } from "./app/MapWorkspace";'
    ].join("\n"));
    expect(new URL("../app/MapApp.tsx", import.meta.url)).toBeDefined();
    expect(new URL("../components/panels/MapLeftPanel.tsx", import.meta.url)).toBeDefined();
    expect(new URL("../model/shared/mapTypes.ts", import.meta.url)).toBeDefined();
    expect(new URL("../runtime/services/mapService.ts", import.meta.url)).toBeDefined();
    expect(readdirSync(mapRoot, { withFileTypes: true }).map((entry) => entry.name).sort()).toEqual([
      "app",
      "components",
      "index.ts",
      "model",
      "runtime",
      "tests"
    ]);
  });

  it("groups implementation files by capability instead of flattening them", () => {
    expect(directoryNames(new URL("../components", import.meta.url))).toEqual([
      "actions",
      "dialogs",
      "display-catalog",
      "layer-editor",
      "legend",
      "panels",
      "selection",
      "time",
      "toolbar"
    ]);
    expect(directoryNames(new URL("../model", import.meta.url))).toEqual([
      "actions",
      "add",
      "annotations",
      "capture",
      "data",
      "displays",
      "embedded",
      "events",
      "functions",
      "histogram",
      "layers",
      "media",
      "navigation",
      "overlays",
      "resource",
      "selection",
      "settings",
      "shared",
      "templates",
      "time",
      "tools",
      "tracks",
      "view"
    ]);
    expect(directoryNames(new URL("../runtime", import.meta.url))).toEqual([
      "displays",
      "hooks",
      "overlays",
      "services"
    ]);
    for (const directory of ["components", "model", "runtime"]) {
      const looseSources = readdirSync(new URL(`../${directory}/`, import.meta.url), {
        withFileTypes: true
      }).filter((entry) => entry.isFile() && /\.(?:css|ts|tsx)$/u.test(entry.name));
      expect(looseSources, `${directory} contains loose source files`).toEqual([]);
    }
  });
});

function collectSourceFiles(directory: URL): URL[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const child = new URL(entry.name + (entry.isDirectory() ? "/" : ""), directory);
    if (entry.isDirectory()) return collectSourceFiles(child);
    return /\.(?:css|ts|tsx)$/u.test(entry.name)
      && !/\.test\.(?:ts|tsx)$/u.test(entry.name)
      ? [child]
      : [];
  });
}

function directoryNames(directory: URL): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}
