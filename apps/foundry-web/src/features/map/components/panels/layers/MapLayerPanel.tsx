import {
  Button,
  EditableText,
  Icon,
  Menu,
  MenuItem,
  Popover,
  Spinner
} from "@blueprintjs/core";
import { lazy, Suspense, useState, type DragEvent, type ReactNode } from "react";
import { useI18n } from "../../../../../i18n/context";
import {
  canSelectMapLayerObjects,
  mapLayerDisplayObjectCount
} from "../../../model/layers/mapLayers";
import type {
  MapLayerState,
  MapLayerStyleUpdate,
  MapFunctionValuesBySource
} from "../../../model/shared/mapTypes";
// Keep the slider and layer styles ahead of the remaining map panel styles.
import "../../../../../styles/vendor/blueprint-slider.scss";
import "./MapLayerStylePanel.css";
import type { MapFunctionStyleCandidate } from "../../../model/functions/mapFunctionStyle";
import type {
  MapPropertyDomainResolver,
  MapPropertyDomains
} from "../../../runtime/hooks/useMapPropertyDomains";
import type { MapCategoricalCountsState } from "../../../runtime/hooks/useMapCategoricalCounts";
import type { MapFunctionNumericDomainResolver } from "../../../runtime/hooks/useMapFunctionStyleRuntime";
import type { MapChoroplethLegend } from "../../../runtime/hooks/useMapChoroplethRuntime";
import type { ObjectType } from "../../../../../shared/types";
import type { OntologyCatalogResponse } from "../../../../../shared/types";
import { mapRelatedLinks } from "../../../model/data/mapData";
import type { MapSavedStylesControlProps } from "./MapSavedStylesControl";

const MapLayerStylePanel = lazy(() =>
  import("./MapLayerStylePanel").then(module => ({ default: module.MapLayerStylePanel }))
);

export type MapLayerPanelProps = {
  children?: ReactNode;
  categoricalCountsByLayerId: MapCategoricalCountsState["countsByLayerId"];
  choroplethLegendsByLayerId: Readonly<Record<string, MapChoroplethLegend[]>>;
  currentZoom: number;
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
  layers: MapLayerState[];
  objectTypes: readonly ObjectType[];
  catalog?: OntologyCatalogResponse | null;
  projectId?: string;
  onColorChange: (layerId: string, color: string) => void;
  onLockToggle: (layerId: string) => void;
  onMove: (sourceLayerId: string, targetLayerId: string) => void;
  onRemove: (layerId: string) => void;
  onRename: (layerId: string, name: string) => void;
  onSelect: (layerId: string) => void;
  onStyleChange: (layerId: string, style: MapLayerStyleUpdate) => void;
  onToggle: (layerId: string) => void;
  savedStyles: MapSavedStylesControlProps;
};

export function MapLayerPanel(props: MapLayerPanelProps) {
  const i18n = useI18n();
  const [draggedLayerId, setDraggedLayerId] = useState<string | null>(null);
  const [dropTargetLayerId, setDropTargetLayerId] = useState<string | null>(null);
  const [editingLayerId, setEditingLayerId] = useState<string | null>(null);
  const editingLayer = props.layers.find((layer) => layer.id === editingLayerId) ?? null;

  function handleDrop(event: DragEvent, targetLayerId: string) {
    event.preventDefault();
    if (draggedLayerId && draggedLayerId !== targetLayerId) {
      props.onMove(draggedLayerId, targetLayerId);
    }
    setDraggedLayerId(null);
    setDropTargetLayerId(null);
  }

  if (editingLayer) {
    return (
      <Suspense fallback={(
        <>
          <Button aria-label={i18n.t("common.back")} icon="arrow-left" minimal onClick={() => setEditingLayerId(null)} />
          <span role="status">{i18n.t("common.loading")}</span>
        </>
      )}>
        <MapLayerStylePanel
          currentZoom={props.currentZoom}
          categoricalCounts={props.categoricalCountsByLayerId[editingLayer.id]}
          choroplethLegends={props.choroplethLegendsByLayerId[editingLayer.id]}
          functionStyleCandidates={props.functionStyleCandidates}
          functionDomainResolver={props.functionDomainResolver}
          functionStyleErrors={props.functionStyleErrorsByLayerId[editingLayer.id]}
          functionStyleValues={props.functionStyleValuesByLayerId[editingLayer.id]}
          propertyDomains={props.propertyDomains}
          propertyDomainResolver={props.propertyDomainResolver}
          propertyDomainsLoading={props.propertyDomainsLoading}
          layer={editingLayer}
          objectTypes={props.objectTypes}
          projectId={props.projectId}
          relatedLinks={mapRelatedLinks(props.catalog ?? null, editingLayer.objectType.id)}
          onBack={() => setEditingLayerId(null)}
          onColorChange={props.onColorChange}
          onStyleChange={props.onStyleChange}
          onToggle={props.onToggle}
          savedStyles={props.savedStyles}
        />
      </Suspense>
    );
  }

  return (
    <>
      <div className="map-application__layer-list">
        {props.layers.map((layer) => (
          <section
          className={[
            layer.visible ? "is-visible" : "",
            dropTargetLayerId === layer.id ? "is-drop-target" : ""
          ].filter(Boolean).join(" ")}
          key={layer.id}
          onDragLeave={() => setDropTargetLayerId((current) => (
            current === layer.id ? null : current
          ))}
          onDragOver={(event) => {
            event.preventDefault();
            setDropTargetLayerId(layer.id);
          }}
          onDrop={(event) => handleDrop(event, layer.id)}
        >
          <div className="map-application__layer-row">
            <span
              aria-label={i18n.t("map.reorderLayer")}
              className="map-application__layer-drag-handle"
              draggable
              onDragEnd={() => {
                setDraggedLayerId(null);
                setDropTargetLayerId(null);
              }}
              onDragStart={(event) => {
                setDraggedLayerId(layer.id);
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", layer.id);
              }}
              role="button"
              tabIndex={0}
            >
              <Icon icon="drag-handle-vertical" />
            </span>
            <input
              aria-label={i18n.t("map.layerColor")}
              className="map-application__layer-color"
              onChange={(event) => props.onColorChange(layer.id, event.currentTarget.value)}
              type="color"
              value={layer.color}
            />
            <span className="map-application__layer-copy">
              <EditableText
                confirmOnEnterKey
                defaultValue={layer.name}
                maxLength={120}
                onConfirm={(value) => props.onRename(layer.id, value)}
                placeholder={i18n.t("map.unnamedLayer")}
                selectAllOnFocus
              />
              <small>
                {layer.objectTileProviderStatus === "loading"
                  ? i18n.t("map.loadingObjects")
                  : layer.objectTileProviderStatus === "error"
                    ? layer.objectTileProviderError ?? i18n.t("map.tileLoadingUnavailable")
                  : layer.status === "loading"
                  ? i18n.t("map.loadingObjects")
                  : layer.objectRecordsStatus === "error"
                    ? layer.message
                  : layer.status === "error"
                    ? layer.message
                    : i18n.t("map.objectCount", {
                        count: mapLayerDisplayObjectCount(layer)
                      })}
              </small>
            </span>
            <span className="map-application__layer-actions">
              <Button
                aria-label={i18n.t("map.layerStyle")}
                icon="style"
                minimal
                onClick={() => setEditingLayerId(layer.id)}
                small
              />
              {layer.status === "loading" ? <Spinner size={14} /> : (
                <Button
                  aria-label={i18n.t("map.toggleLayer")}
                  icon={layer.visible ? "eye-open" : "eye-off"}
                  minimal
                  onClick={() => props.onToggle(layer.id)}
                  small
                />
              )}
              <Popover
                content={(
                  <Menu>
                    <MenuItem
                      disabled={!canSelectMapLayerObjects(layer)}
                      icon="multi-select"
                      onClick={() => props.onSelect(layer.id)}
                      text={i18n.t("map.selectLayerObjects")}
                    />
                    <MenuItem
                      icon={layer.locked ? "unlock" : "lock"}
                      onClick={() => props.onLockToggle(layer.id)}
                      text={i18n.t(layer.locked ? "map.unlockLayer" : "map.lockLayer")}
                    />
                    <MenuItem
                      icon="trash"
                      intent="danger"
                      onClick={() => props.onRemove(layer.id)}
                      text={i18n.t("map.removeLayer")}
                    />
                  </Menu>
                )}
                placement="right-start"
              >
                <Button
                  aria-label={i18n.t("map.layerActions")}
                  icon={layer.locked ? "lock" : "more"}
                  minimal
                  small
                />
              </Popover>
            </span>
          </div>
          </section>
        ))}
      </div>
      {props.children}
    </>
  );
}
