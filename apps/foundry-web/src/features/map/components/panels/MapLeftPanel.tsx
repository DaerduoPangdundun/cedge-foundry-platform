import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { PlatformMapBasemapDefinition } from "#shared/map-basemaps";
import { Button, Callout, HTMLSelect, Icon } from "@blueprintjs/core";
import { lazy, Suspense, useState, type MouseEvent } from "react";
import { useI18n } from "../../../../i18n/context";
import { linkDisplayName, objectTypeDisplayName } from "../../../../shared/foundry-model";
import type { MapFindResult } from "../../model/data/mapData";
import type {
  MapHistogramBinning,
  MapHistogramFilterMode,
  MapHistogramRow,
  MapHistogramSection
} from "../../model/histogram/mapHistogram";
import type { MapCoordinateMatch } from "../../model/navigation/mapNavigation";
import { mapLayerDisplayObjectCount } from "../../model/layers/mapLayers";
import { MapLayerPanel } from "./layers/MapLayerPanel";
import type {
  MapLayerState,
  MapLayerStyleUpdate,
  MapFunctionValuesBySource,
  MapSearchAroundOverlay
} from "../../model/shared/mapTypes";
import type { MapOverlayState } from "../../model/overlays/mapOverlays";
import type { UnavailableMapOverlay } from "../../runtime/overlays/mapOverlayRestoration";
import type { UnavailableSavedMapLayer } from "../../model/resource/mapResource";
import type { MapBasemap } from "../../model/settings/mapSettings";
import { MapOverlayLayerPanel } from "./layers/MapOverlayLayerPanel";
import type { MapFunctionStyleCandidate } from "../../model/functions/mapFunctionStyle";
import type {
  MapPropertyDomainResolver,
  MapPropertyDomains
} from "../../runtime/hooks/useMapPropertyDomains";
import type { MapCategoricalCountsState } from "../../runtime/hooks/useMapCategoricalCounts";
import type { MapFunctionNumericDomainResolver } from "../../runtime/hooks/useMapFunctionStyleRuntime";
import type { MapChoroplethLegend } from "../../runtime/hooks/useMapChoroplethRuntime";
import type { ObjectType } from "../../../../shared/types";
import type { OntologyCatalogResponse } from "../../../../shared/types";
import type { MapSavedStylesControlProps } from "./layers/MapSavedStylesControl";
import type {
  MapAnnotationLayer,
  MapAnnotationShape,
  MapAnnotationStyle
} from "../../model/annotations/mapAnnotations";
import {
  MapAnnotationLayerPanel,
  MapAnnotationLayerStylePanel
} from "./layers/MapAnnotationLayerPanel";

const MapFindPanel = lazy(() =>
  import("./find/MapFindPanel").then(module => ({ default: module.MapFindPanel }))
);
const MapHistogramPanel = lazy(() =>
  import("./histogram/MapHistogramPanel").then(module => ({ default: module.MapHistogramPanel }))
);

const leftPanels = [
  { id: "layers", labelKey: "map.layers" as const },
  { id: "find", labelKey: "map.find" as const },
  { id: "histogram", labelKey: "map.histogram" as const },
  { id: "info", labelKey: "map.info" as const }
];

export type MapLeftPanelProps = {
  activePanel: string;
  catalogLoading: boolean;
  catalog: OntologyCatalogResponse | null;
  categoricalCountsByLayerId: MapCategoricalCountsState["countsByLayerId"];
  choroplethLegendsByLayerId: Readonly<Record<string, MapChoroplethLegend[]>>;
  coordinateMatch: MapCoordinateMatch | null;
  currentZoom: number;
  findError: string | null;
  findLoading: boolean;
  findQuery: string;
  findResults: MapFindResult[];
  histogramError: string | null;
  histogramLoading: boolean;
  histogramQuery: string;
  histogramSections: MapHistogramSection[];
  annotationLayers: MapAnnotationLayer[];
  layers: MapLayerState[];
  objectTypes: readonly ObjectType[];
  functionStyleCandidates: MapFunctionStyleCandidate[];
  functionDomainResolver: MapFunctionNumericDomainResolver;
  functionStyleErrorsByLayerId: Readonly<
    Record<string, Readonly<Record<string, string>>>
  >;
  functionStyleValuesByLayerId: Readonly<
    Record<string, MapFunctionValuesBySource>
  >;
  propertyDomains: MapPropertyDomains;
  propertyDomainResolver: MapPropertyDomainResolver;
  propertyDomainsLoading: boolean;
  overlays: MapOverlayState[];
  unavailableOverlays: readonly UnavailableMapOverlay[];
  mapResource: PlatformProjectResourceRecord | null;
  mapTitle: string;
  basemap: MapBasemap;
  basemapDefinitions: readonly PlatformMapBasemapDefinition[];
  showBasemapPicker: boolean;
  projectId?: string;
  resourceError: string | null;
  unavailableLayers: readonly UnavailableSavedMapLayer[];
  searchAroundOverlay: MapSearchAroundOverlay | null;
  onActivePanelChange: (panel: string) => void;
  onAddLayer: () => void;
  onAnnotationLayerStyleChange: (
    shape: MapAnnotationShape,
    patch: Partial<MapAnnotationStyle>
  ) => void;
  onClearSearchAround: () => void;
  onCoordinateAnnotate: (match: MapCoordinateMatch) => void;
  onCoordinateFocus: (match: MapCoordinateMatch) => void;
  onFindQueryChange: (query: string) => void;
  onFindResultFocus: (result: MapFindResult, additive: boolean) => void;
  onHistogramFilter: (
    mode: MapHistogramFilterMode,
    rows: MapHistogramRow[]
  ) => void;
  onHistogramBinningChange: (
    sectionId: string,
    binning: MapHistogramBinning
  ) => void;
  onHistogramQueryChange: (query: string) => void;
  onHistogramRowsSelect: (rows: MapHistogramRow[], additive: boolean) => void;
  onLayerColorChange: (layerId: string, color: string) => void;
  onLayerLockToggle: (layerId: string) => void;
  onLayerMove: (sourceLayerId: string, targetLayerId: string) => void;
  onLayerRemove: (layerId: string) => void;
  onLayerRename: (layerId: string, name: string) => void;
  onLayerSelect: (layerId: string) => void;
  onLayerStyleChange: (
    layerId: string,
    style: MapLayerStyleUpdate
  ) => void;
  onLayerToggle: (layerId: string) => void;
  onOverlayOpacityChange: (resourceId: string, opacity: number) => void;
  onOverlayRemove: (resourceId: string, overlayProjectId?: string) => void;
  onOverlayToggle: (resourceId: string) => void;
  onRelatedResultFocus: (result: MapFindResult, additive: boolean) => void;
  onBasemapChange: (basemap: MapBasemap) => void;
  savedStyles: MapSavedStylesControlProps;
};

export function MapLeftPanel(props: MapLeftPanelProps) {
  const i18n = useI18n();
  const hasUnavailableLayers = props.unavailableLayers.length > 0 || props.unavailableOverlays.length > 0;
  const [editingAnnotationShape, setEditingAnnotationShape] =
    useState<MapAnnotationShape | null>(null);
  const editingAnnotationLayer = props.annotationLayers.find(
    ({ shape }) => shape === editingAnnotationShape
  ) ?? null;
  const visibleLayerCount = props.layers.filter((layer) => layer.visible).length;
  const mappedObjectCount = props.layers.reduce(
    (count, layer) => count + mapLayerDisplayObjectCount(layer),
    0
  );
  const basemapOptions = props.basemapDefinitions.map((definition) => ({
    label: definition.labels?.[i18n.locale] ?? definition.label,
    value: definition.id
  }));
  if (props.basemap !== "none" && !props.basemapDefinitions.some(({ id }) => id === props.basemap)) {
    basemapOptions.push({ label: props.basemap, value: props.basemap });
  }
  basemapOptions.push({ label: i18n.t("map.basemapNone"), value: "none" });

  return (
    <aside className="map-application__left-panel">
      <div className="map-application__tabs" role="tablist" aria-label={i18n.t("map.layers")}>
        {leftPanels.map((panel) => (
          <button
            aria-selected={props.activePanel === panel.id}
            className={props.activePanel === panel.id ? "is-active" : ""}
            key={panel.id}
            onClick={() => props.onActivePanelChange(panel.id)}
            role="tab"
            type="button"
          >
            {i18n.t(panel.labelKey)}
          </button>
        ))}
        <Icon icon="double-chevron-left" />
      </div>
      {props.activePanel === "layers" ? (
        <>
          <div className="map-application__left-panel-actions">
            {props.resourceError ? <Callout intent="danger">{props.resourceError}</Callout> : null}
            {hasUnavailableLayers ? (
              <Callout compact intent="warning" title={i18n.t("map.layerLoadFailed")}>
                <ul>
                  {props.unavailableLayers.map(({ layer, index }) => (
                    <li key={`${layer.id}:${index}`}>{layer.name ?? layer.objectTypeId}</li>
                  ))}
                  {props.unavailableOverlays.map((overlay, index) => (
                    <li key={`${overlay.projectId}:${overlay.resourceId}:${index}`} title={overlay.error}>
                      {overlay.name ?? overlay.resourceId}
                      <Button
                        aria-label={`${i18n.t("map.removeLayer")} ${overlay.name ?? overlay.resourceId}`}
                        icon="trash"
                        minimal
                        small
                        onClick={() => props.onOverlayRemove(overlay.resourceId, overlay.projectId)}
                      />
                    </li>
                  ))}
                </ul>
              </Callout>
            ) : null}
            <Button
              disabled={props.catalogLoading}
              fill
              icon="add"
              onClick={props.onAddLayer}
              small
              text={i18n.t("map.addToMap")}
            />
          </div>
          {props.layers.length
          || props.annotationLayers.length
          || props.overlays.length
          || props.searchAroundOverlay ? (
            <div className="map-application__layer-stack">
              {editingAnnotationLayer ? (
                <MapAnnotationLayerStylePanel
                  layer={editingAnnotationLayer}
                  onBack={() => setEditingAnnotationShape(null)}
                  onStyleChange={(patch) => props.onAnnotationLayerStyleChange(
                    editingAnnotationLayer.shape,
                    patch
                  )}
                />
              ) : (
                <MapLayerPanel
                catalog={props.catalog}
                currentZoom={props.currentZoom}
                categoricalCountsByLayerId={props.categoricalCountsByLayerId}
                choroplethLegendsByLayerId={props.choroplethLegendsByLayerId}
                functionStyleCandidates={props.functionStyleCandidates}
                functionDomainResolver={props.functionDomainResolver}
                functionStyleErrorsByLayerId={props.functionStyleErrorsByLayerId}
                functionStyleValuesByLayerId={props.functionStyleValuesByLayerId}
                propertyDomains={props.propertyDomains}
                propertyDomainResolver={props.propertyDomainResolver}
                propertyDomainsLoading={props.propertyDomainsLoading}
                layers={props.layers}
                objectTypes={props.objectTypes}
                projectId={props.projectId}
                onColorChange={props.onLayerColorChange}
                onLockToggle={props.onLayerLockToggle}
                onMove={props.onLayerMove}
                onRemove={props.onLayerRemove}
                onRename={props.onLayerRename}
                onSelect={props.onLayerSelect}
                onStyleChange={props.onLayerStyleChange}
                onToggle={props.onLayerToggle}
                savedStyles={props.savedStyles}
              >
                <MapAnnotationLayerPanel
                  layers={props.annotationLayers}
                  onEdit={setEditingAnnotationShape}
                  onStyleChange={props.onAnnotationLayerStyleChange}
                />
                <MapOverlayLayerPanel
                  onOpacityChange={props.onOverlayOpacityChange}
                  onRemove={props.onOverlayRemove}
                  onToggle={props.onOverlayToggle}
                  overlays={props.overlays}
                />
                {props.searchAroundOverlay ? (
                  <section className="map-application__exploration-layer">
                    <header>
                      <span aria-hidden="true" />
                      <span>
                        <strong>
                          {props.searchAroundOverlay.kind === "link"
                            ? linkDisplayName(props.searchAroundOverlay.related.link, i18n)
                            : props.searchAroundOverlay.kind === "merged-link"
                              ? i18n.t("map.searchAroundVia", {
                                  target: objectTypeDisplayName(
                                    props.searchAroundOverlay.relationship.targetObjectType, i18n
                                  ),
                                  intermediary: objectTypeDisplayName(
                                    props.searchAroundOverlay.relationship.intermediaryObjectType, i18n
                                  )
                                })
                              : props.searchAroundOverlay.title}
                        </strong>
                        <small>
                          {i18n.t("map.relatedObjectCount", {
                            count: props.searchAroundOverlay.results.length
                          })}
                        </small>
                      </span>
                      <Button
                        aria-label={i18n.t("map.clearSearchAround")}
                        icon="cross"
                        minimal
                        onClick={props.onClearSearchAround}
                        small
                      />
                    </header>
                    <div>
                      {props.searchAroundOverlay.results.map((result) => (
                        <button
                          key={result.point.id}
                          onClick={(event: MouseEvent<HTMLButtonElement>) => (
                            props.onRelatedResultFocus(
                              result,
                              event.ctrlKey || event.metaKey
                            )
                          )}
                          type="button"
                        >
                          <Icon icon="map-marker" />
                          <span>
                            <strong>{result.point.displayName}</strong>
                            <small>{objectTypeDisplayName(result.objectType, i18n)}</small>
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                ) : null}
              </MapLayerPanel>
              )}
            </div>
          ) : !hasUnavailableLayers ? (
            <div className="map-application__empty-layers">
              <Icon icon="layers" size={28} />
              <strong>{i18n.t("map.noLayersTitle")}</strong>
              <p>{i18n.t("map.noLayersDescription")}</p>
            </div>
          ) : null}
        </>
      ) : props.activePanel === "find" ? (
        <Suspense fallback={<span role="status">{i18n.t("common.loading")}</span>}>
          <MapFindPanel
            coordinateMatch={props.coordinateMatch}
            error={props.findError}
            loading={props.findLoading}
            onCoordinateAnnotate={props.onCoordinateAnnotate}
            onCoordinateFocus={props.onCoordinateFocus}
            onObjectFocus={props.onFindResultFocus}
            onQueryChange={props.onFindQueryChange}
            query={props.findQuery}
            results={props.findResults}
          />
        </Suspense>
      ) : props.activePanel === "histogram" ? (
        <Suspense fallback={<span role="status">{i18n.t("common.loading")}</span>}>
          <MapHistogramPanel
            error={props.histogramError}
            loading={props.histogramLoading}
            onBinningChange={props.onHistogramBinningChange}
            onFilter={props.onHistogramFilter}
            onQueryChange={props.onHistogramQueryChange}
            onRowsSelect={props.onHistogramRowsSelect}
            query={props.histogramQuery}
            sections={props.histogramSections}
          />
        </Suspense>
      ) : props.activePanel === "info" ? (
        <div className="map-application__info-panel">
          <section>
            <strong>{props.mapTitle}</strong>
            <span>
              {props.mapResource ? i18n.t("map.savedResource") : i18n.t("map.unsavedResource")}
            </span>
          </section>
          <dl>
            <div>
              <dt>{i18n.t("map.infoProject")}</dt>
              <dd>{props.projectId ?? "—"}</dd>
            </div>
            <div>
              <dt>{i18n.t("map.infoResource")}</dt>
              <dd>{props.mapResource?.resourceId ?? "—"}</dd>
            </div>
            <div>
              <dt>{i18n.t("map.infoLayers")}</dt>
              <dd>{props.layers.length}</dd>
            </div>
            <div>
              <dt>{i18n.t("map.infoVisibleLayers")}</dt>
              <dd>{visibleLayerCount}</dd>
            </div>
            <div>
              <dt>{i18n.t("map.infoObjects")}</dt>
              <dd>{mappedObjectCount}</dd>
            </div>
          </dl>
          {props.layers.length ? (
            <div className="map-application__info-layers">
              {props.layers.map((layer) => (
                <div key={layer.id}>
                  <span aria-hidden="true" style={{ backgroundColor: layer.color }} />
                  <strong>{objectTypeDisplayName(layer.objectType, i18n)}</strong>
                  <small>{mapLayerDisplayObjectCount(layer)}</small>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="map-application__empty-layers">
          <Icon icon="build" size={24} />
          <strong>
            {i18n.t(
              leftPanels.find((panel) => panel.id === props.activePanel)?.labelKey ?? "map.layers"
            )}
          </strong>
        </div>
      )}
      <footer>
        {props.showBasemapPicker ? (
          <HTMLSelect
            aria-label={i18n.t("map.basemap")}
            minimal
            onChange={(event) => props.onBasemapChange(event.currentTarget.value as MapBasemap)}
            options={basemapOptions}
            value={props.basemap}
          />
        ) : <span>{i18n.t("map.basemap")}</span>}
        <Icon icon="double-caret-vertical" />
      </footer>
    </aside>
  );
}
