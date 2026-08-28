import {
  Button,
  Icon,
  Tab,
  Tabs
} from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../../../i18n/context";
import { MapAddDisplayDialog } from "../../display-catalog/MapAddDisplayDialog";
import type {
  MapLayerState,
  MapLayerStyleUpdate,
  MapFunctionValuesBySource
} from "../../../model/shared/mapTypes";
import {
  createMapDisplay,
  isMapGeorectifiedImageDisplay,
  isMapGeoshapeDisplay,
  isMapH3HexagonDisplay,
  isMapHeatmapDisplay,
  isMapLineSegmentDisplay,
  isMapTimelineEventDisplay,
  isMapTrackDisplay,
  materializedMapDisplays,
  removeMapDisplay,
  updateMapDisplay
} from "../../../model/displays/mapDisplays";
import { resolvedMapLayerStyle } from "../../../model/layers/mapLayerStyle";
import { mapLayerDisplayObjectCount } from "../../../model/layers/mapLayers";
import { MapLayerColorEditor } from "./MapLayerColorEditor";
import { MapComputedFieldsEditor } from "./MapComputedFieldsEditor";
import { MapGeoshapeDisplayEditor } from "./MapGeoshapeDisplayEditor";
import { MapH3HexagonDisplayEditor } from "./MapH3HexagonDisplayEditor";
import { MapGeorectifiedImageDisplayEditor } from "./MapGeorectifiedImageDisplayEditor";
import { MapHeatmapDisplayEditor } from "./MapHeatmapDisplayEditor";
import { MapLayerGeometryPanel } from "./MapLayerControls";
import { MapLayerLegendPanel } from "./MapLayerLegendPanel";
import { MapLineSegmentDisplayEditor } from "./MapLineSegmentDisplayEditor";
import { MapOpacityEditor } from "./MapOpacityEditor";
import { MapPointDisplayEditor } from "./MapPointDisplayEditor";
import { MapTimelineEventDisplayEditor } from "./MapTimelineEventDisplayEditor";
import { MapTrackDisplayEditor } from "./MapTrackDisplayEditor";
import "./MapLayerStylePanel.css";
import type { MapFunctionStyleCandidate } from "../../../model/functions/mapFunctionStyle";
import type {
  MapPropertyDomainResolver,
  MapPropertyDomains
} from "../../../runtime/hooks/useMapPropertyDomains";
import type { MapFunctionNumericDomainResolver } from "../../../runtime/hooks/useMapFunctionStyleRuntime";
import type { MapChoroplethLegend } from "../../../runtime/hooks/useMapChoroplethRuntime";
import type { ObjectType } from "../../../../../shared/types";
import type { MapRelatedLink } from "../../../model/data/mapData";
import { MapChoroplethDisplayEditor } from "./MapChoroplethDisplayEditor";
import { isMapChoroplethDisplay } from "../../../model/displays/mapDisplays";
import {
  MapSavedStylesControl,
  type MapSavedStylesControlProps
} from "./MapSavedStylesControl";

export type MapLayerStylePanelProps = {
  categoricalCounts?: Readonly<Record<string, number>>;
  choroplethLegends?: readonly MapChoroplethLegend[];
  layer: MapLayerState;
  objectTypes: readonly ObjectType[];
  projectId?: string;
  relatedLinks?: readonly MapRelatedLink[];
  currentZoom: number;
  functionStyleCandidates: MapFunctionStyleCandidate[];
  functionDomainResolver: MapFunctionNumericDomainResolver;
  functionStyleErrors?: Readonly<Record<string, string>>;
  functionStyleValues?: MapFunctionValuesBySource;
  propertyDomains: MapPropertyDomains;
  propertyDomainResolver: MapPropertyDomainResolver;
  propertyDomainsLoading: boolean;
  onBack: () => void;
  onColorChange: (layerId: string, color: string) => void;
  onStyleChange: (layerId: string, style: MapLayerStyleUpdate) => void;
  onToggle: (layerId: string) => void;
  savedStyles: MapSavedStylesControlProps;
};

export function MapLayerStylePanel({
  categoricalCounts,
  choroplethLegends,
  layer,
  objectTypes,
  projectId,
  relatedLinks = [],
  currentZoom,
  functionStyleCandidates,
  functionDomainResolver,
  functionStyleErrors,
  functionStyleValues,
  propertyDomains,
  propertyDomainResolver,
  propertyDomainsLoading,
  onBack,
  onColorChange,
  onStyleChange,
  onToggle,
  savedStyles
}: MapLayerStylePanelProps) {
  const i18n = useI18n();
  const style = resolvedMapLayerStyle(layer.style);
  const displays = materializedMapDisplays(layer.style);
  const [addDisplayOpen, setAddDisplayOpen] = useState(false);
  const [openSection, setOpenSection] = useState<"color" | "opacity" | null>("color");
  const [selectedTab, setSelectedTab] = useState<"style" | "geometry" | "legend">("style");

  return (
    <div className="map-application__layer-details">
      <header>
        <Button
          aria-label={i18n.t("common.back")}
          icon="arrow-left"
          minimal
          onClick={onBack}
        />
        <span
          aria-hidden="true"
          className="map-application__layer-details-icon"
          style={{ backgroundColor: layer.color }}
        >
          <Icon icon="map-marker" />
        </span>
        <span>
          <strong>{layer.name}</strong>
          <small>{i18n.t("map.objectCount", {
            count: mapLayerDisplayObjectCount(layer)
          })}</small>
        </span>
        <Button
          aria-label={i18n.t("map.toggleLayer")}
          icon={layer.visible ? "eye-open" : "eye-off"}
          minimal
          onClick={() => onToggle(layer.id)}
        />
      </header>

      <Tabs
        id={`map-layer-style-${layer.id}`}
        onChange={(tabId) => setSelectedTab(
          tabId === "legend" || tabId === "geometry" ? tabId : "style"
        )}
        selectedTabId={selectedTab}
      >
        <Tab id="style" title={i18n.t("map.style")} />
        <Tab id="geometry" title={i18n.t("map.geometry")} />
        <Tab id="legend" title={i18n.t("map.legend")} />
      </Tabs>

      {selectedTab === "legend" ? (
        <MapLayerLegendPanel
          categoricalCounts={categoricalCounts}
          choroplethLegends={choroplethLegends}
          functionStyleCandidates={functionStyleCandidates}
          functionStyleValues={functionStyleValues}
          layer={layer}
          onStyleChange={onStyleChange}
          propertyDomains={propertyDomains}
        />
      ) : selectedTab === "geometry" ? (
        <MapLayerGeometryPanel layer={layer} />
      ) : (
        <div className="map-application__layer-details-scroll">
        <MapSavedStylesControl {...savedStyles} />

        <h4>{i18n.t("map.sharedDefaults")}</h4>
        <MapComputedFieldsEditor
          candidates={functionStyleCandidates}
          errors={functionStyleErrors}
          layer={layer}
          onStyleChange={onStyleChange}
        />
        <MapLayerColorEditor
          categoricalCounts={categoricalCounts}
          expanded={openSection === "color"}
          functionStyleCandidates={functionStyleCandidates}
          functionDomainResolver={functionDomainResolver}
          functionStyleErrors={functionStyleErrors}
          functionStyleValues={functionStyleValues}
          propertyDomains={propertyDomains}
          propertyDomainResolver={propertyDomainResolver}
          propertyDomainsLoading={propertyDomainsLoading}
          layer={layer}
          onColorChange={onColorChange}
          onExpandedChange={() => setOpenSection((current) => current === "color" ? null : "color")}
          onStyleChange={onStyleChange}
        />

        <MapOpacityEditor
          expanded={openSection === "opacity"}
          layer={layer}
          onExpandedChange={() => setOpenSection(
            (current) => current === "opacity" ? null : "opacity"
          )}
          onStyleChange={onStyleChange}
        />

        <h4>{i18n.t("map.displays")}</h4>
        {displays.map((display) => {
          const sharedProps = {
            currentZoom,
            display,
            layer,
            onChange: (patch: Partial<typeof display>) => onStyleChange(
              layer.id,
              (currentStyle) => ({
                displays: updateMapDisplay(
                  materializedMapDisplays(currentStyle),
                  display.id,
                  patch
                )
              })
            ),
            onRemove: () => onStyleChange(layer.id, (currentStyle) => ({
              displays: removeMapDisplay(
                materializedMapDisplays(currentStyle),
                display.id
              )
            })),
            removable: displays.length > 1
          };
          if (isMapLineSegmentDisplay(display)) {
            return (
              <MapLineSegmentDisplayEditor
                key={display.id}
                {...sharedProps}
                display={display}
                functionDomainResolver={functionDomainResolver}
                functionStyleCandidates={functionStyleCandidates}
                functionStyleErrors={functionStyleErrors}
                functionStyleValues={functionStyleValues}
                propertyDomains={propertyDomains}
                propertyDomainResolver={propertyDomainResolver}
              />
            );
          }
          if (isMapGeoshapeDisplay(display)) {
            return (
              <MapGeoshapeDisplayEditor
                key={display.id}
                {...sharedProps}
                display={display}
                functionDomainResolver={functionDomainResolver}
                functionStyleCandidates={functionStyleCandidates}
                functionStyleErrors={functionStyleErrors}
                functionStyleValues={functionStyleValues}
                propertyDomains={propertyDomains}
                propertyDomainResolver={propertyDomainResolver}
              />
            );
          }
          if (isMapH3HexagonDisplay(display)) {
            return (
              <MapH3HexagonDisplayEditor
                key={display.id}
                {...sharedProps}
                display={display}
                functionDomainResolver={functionDomainResolver}
                functionStyleCandidates={functionStyleCandidates}
                functionStyleErrors={functionStyleErrors}
                functionStyleValues={functionStyleValues}
                propertyDomains={propertyDomains}
                propertyDomainResolver={propertyDomainResolver}
              />
            );
          }
          if (isMapGeorectifiedImageDisplay(display)) {
            return (
              <MapGeorectifiedImageDisplayEditor
                key={display.id}
                {...sharedProps}
                display={display}
              />
            );
          }
          if (isMapChoroplethDisplay(display)) {
            return (
              <MapChoroplethDisplayEditor
                key={display.id}
                {...sharedProps}
                display={display}
                objectTypes={objectTypes}
              />
            );
          }
          if (isMapHeatmapDisplay(display)) {
            return (
              <MapHeatmapDisplayEditor
                key={display.id}
                {...sharedProps}
                display={display}
              />
            );
          }
          if (isMapTimelineEventDisplay(display)) {
            return (
              <MapTimelineEventDisplayEditor
                key={display.id}
                {...sharedProps}
                display={display}
                propertyDomains={propertyDomains}
                propertyDomainResolver={propertyDomainResolver}
                propertyDomainsLoading={propertyDomainsLoading}
              />
            );
          }
          if (isMapTrackDisplay(display)) {
            return (
              <MapTrackDisplayEditor
                key={display.id}
                {...sharedProps}
                display={display}
              />
            );
          }
          return (
            <MapPointDisplayEditor
              key={display.id}
              {...sharedProps}
              display={display}
              functionStyleCandidates={functionStyleCandidates}
              functionDomainResolver={functionDomainResolver}
              functionStyleErrors={functionStyleErrors}
              functionStyleValues={functionStyleValues}
              propertyDomains={propertyDomains}
              propertyDomainResolver={propertyDomainResolver}
              propertyDomainsLoading={propertyDomainsLoading}
              projectId={projectId}
              relatedLinks={relatedLinks}
            />
          );
        })}
        <Button
          className="map-application__add-display"
          fill
          icon="add"
          onClick={() => setAddDisplayOpen(true)}
          outlined
        >
          {i18n.t("map.addDisplay")}
        </Button>
        </div>
      )}
      <MapAddDisplayDialog
        isOpen={addDisplayOpen}
        objectType={layer.objectType}
        objectTypes={objectTypes}
        onAdd={(type) => {
          const created = createMapDisplay(type, displays, layer.objectType, objectTypes);
          if (created) {
            onStyleChange(layer.id, (currentStyle) => ({
              displays: [...materializedMapDisplays(currentStyle), created]
            }));
          }
          setAddDisplayOpen(false);
        }}
        onClose={() => setAddDisplayOpen(false)}
      />
    </div>
  );
}

