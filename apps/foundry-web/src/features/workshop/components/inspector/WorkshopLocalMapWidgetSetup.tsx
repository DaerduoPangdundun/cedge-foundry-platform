import { Button, Checkbox, Icon } from "@blueprintjs/core";
import type {
  WorkshopMapDrawShape,
  WorkshopMapDrawingConfiguration,
  WorkshopMapGeometryDisplay,
  WorkshopMapObjectLayer
} from "#shared/workshop";
import { useI18n } from "../../../../i18n/context";
import type { ObjectType } from "../../../../shared/types";
import { MapLoadingMethodEditor } from "../../../map/components/panels/layers/MapLoadingMethodEditor";
import { MapZoomRangeEditor } from "../../../map/components/panels/layers/MapZoomRangeEditor";
import { workshopTextWidgetBinding } from "../../model/mapTemplateRuntime";
import {
  resolveWorkshopMapPointBinding,
  resolveWorkshopMapShapeBinding,
  workshopMapLoadingMethodCapability,
  type WorkshopMapLoadingMethodBlocker
} from "../../model/localMapLoadingMethod";
import type {
  ObjectSetVariable,
  PlacedWidget,
  WorkshopMapWidgetConfiguration
} from "../../workshopTypes";
import {
  objectPropertyDisplayName,
  objectSetVariableDisplayName
} from "./WorkshopObjectSetVariableControls";

const DRAW_SHAPES: WorkshopMapDrawShape[] = [
  "point",
  "line",
  "polygon",
  "rectangle",
  "circle"
];
const DRAW_SHAPE_LABELS = {
  point: "workshop.map.drawShape.point",
  line: "workshop.map.drawShape.line",
  polygon: "workshop.map.drawShape.polygon",
  rectangle: "workshop.map.drawShape.rectangle",
  circle: "workshop.map.drawShape.circle"
} as const;

export function WorkshopLocalMapWidgetSetup({
  objectTypes,
  objectVariables,
  placedWidgets,
  projectId,
  publishedCatalogError,
  publishedObjectTypes,
  selectedWidgetInstance,
  onMapChange
}: {
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  placedWidgets: PlacedWidget[];
  projectId?: string;
  publishedCatalogError?: string | null;
  publishedObjectTypes: ObjectType[] | null;
  selectedWidgetInstance: PlacedWidget;
  onMapChange: (updates: Partial<WorkshopMapWidgetConfiguration>) => void;
}) {
  const i18n = useI18n();
  const layers = selectedWidgetInstance.mapObjectLayers ?? [];
  const textWidgets = placedWidgets.filter((widget) => (
    widget.kind === "textInput" && widget.id !== selectedWidgetInstance.id
  ));

  function updateLayers(next: WorkshopMapObjectLayer[]) {
    onMapChange({ mapObjectLayers: next.length ? next : undefined });
  }

  function addLayer() {
    const variable = objectVariables.find((candidate) => (
      !layers.some((layer) => layer.inputObjectSetVariableId === candidate.id)
    )) ?? objectVariables[0];
    if (!variable) return;
    const id = nextIdentifier("object-layer", layers.map((layer) => layer.id));
    updateLayers([...layers, {
      id,
      name: variable.name,
      inputObjectSetVariableId: variable.id,
      visible: true,
      locked: false,
      legendVisible: true,
      displays: [{
        id: `${id}-point`,
        kind: "point",
        color: "#137cbd",
        size: 18,
      loadingMethod: "auto"
      }]
    }]);
  }

  function updateLayer(layerId: string, updates: Partial<WorkshopMapObjectLayer>) {
    updateLayers(layers.map((layer) => (
      layer.id === layerId ? { ...layer, ...updates } : layer
    )));
  }

  function moveLayer(layerId: string, direction: -1 | 1) {
    const index = layers.findIndex((layer) => layer.id === layerId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= layers.length) return;
    const next = [...layers];
    [next[index], next[target]] = [next[target]!, next[index]!];
    updateLayers(next);
  }

  function updateDrawing(updates: Partial<WorkshopMapDrawingConfiguration>) {
    const drawing = {
      ...(selectedWidgetInstance.mapDrawing ?? {}),
      ...updates
    };
    onMapChange({ mapDrawing: drawing });
  }

  function updateMeasurements(
    updates: Partial<NonNullable<WorkshopMapDrawingConfiguration["measurements"]>>
  ) {
    updateDrawing({
      measurements: {
        ...(selectedWidgetInstance.mapDrawing?.measurements ?? {}),
        ...updates
      }
    });
  }

  function toggleDrawShape(shape: WorkshopMapDrawShape, checked: boolean) {
    const current = selectedWidgetInstance.mapDrawing?.shapes ?? DRAW_SHAPES;
    updateDrawing({
      shapes: checked
        ? [...new Set([...current, shape])]
        : current.filter((candidate) => candidate !== shape)
    });
  }

  return (
    <>
      <section className="workshop-config-section workshop-local-map-layers">
        <header className="workshop-local-map-section-header">
          <div>
            <h3>{i18n.t("workshop.map.localObjectLayers")}</h3>
            <small>{i18n.t("workshop.map.localObjectLayersHint")}</small>
          </div>
          <Button
            disabled={!objectVariables.length}
            icon="add"
            minimal
            onClick={addLayer}
          >
            {i18n.t("workshop.map.addObjectLayer")}
          </Button>
        </header>
        {!layers.length ? (
          <p className="workshop-inspector-empty">
            {i18n.t("workshop.map.noLocalObjectLayers")}
          </p>
        ) : layers.map((layer, index) => (
          <LocalMapLayerEditor
            index={index}
            key={layer.id}
            layer={layer}
            layerCount={layers.length}
            currentZoom={selectedWidgetInstance.mapInitialZoom ?? 1}
            objectTypes={objectTypes}
            objectVariables={objectVariables}
            projectId={projectId}
            publishedObjectTypes={publishedObjectTypes}
            textWidgets={textWidgets}
            onMove={(direction) => moveLayer(layer.id, direction)}
            onRemove={() => updateLayers(layers.filter((candidate) => candidate.id !== layer.id))}
            onUpdate={(updates) => updateLayer(layer.id, updates)}
          />
        ))}
        {publishedCatalogError ? (
          <small className="workshop-map-capability-warning" role="status">
            {i18n.t("workshop.map.loadingMethod.publishedCatalogUnavailable")}
          </small>
        ) : null}
      </section>

      <section className="workshop-config-section workshop-local-map-drawing">
        <h3>{i18n.t("workshop.map.drawing")}</h3>
        <Checkbox
          checked={selectedWidgetInstance.mapDrawing?.enabled === true}
          label={i18n.t("workshop.map.enableDrawing")}
          onChange={(event) => updateDrawing({
            enabled: event.currentTarget.checked
          })}
        />
        {selectedWidgetInstance.mapDrawing?.enabled ? (
          <>
            <fieldset className="workshop-map-action-options">
              <legend>{i18n.t("workshop.map.allowedDrawShapes")}</legend>
              {DRAW_SHAPES.map((shape) => (
                <Checkbox
                  checked={(selectedWidgetInstance.mapDrawing?.shapes ?? DRAW_SHAPES).includes(shape)}
                  key={shape}
                  label={i18n.t(DRAW_SHAPE_LABELS[shape])}
                  onChange={(event) => toggleDrawShape(shape, event.currentTarget.checked)}
                />
              ))}
            </fieldset>
            <label>
              <span>{i18n.t("workshop.map.color")}</span>
              <input
                type="color"
                value={selectedWidgetInstance.mapDrawing.color ?? "#137cbd"}
                onChange={(event) => updateDrawing({ color: event.currentTarget.value })}
              />
            </label>
            <label>
              <span>{i18n.t("workshop.map.drawOpacity")}</span>
              <input
                max="1"
                min="0"
                step="0.05"
                type="number"
                value={selectedWidgetInstance.mapDrawing.opacity ?? 0.25}
                onChange={(event) => updateDrawing({
                  opacity: Math.max(0, Math.min(1, Number(event.currentTarget.value)))
                })}
              />
            </label>
            <label>
              <span>{i18n.t("workshop.map.shapeOutputType")}</span>
              <select
                value={selectedWidgetInstance.mapDrawing.outputType ?? "geojson_feature"}
                onChange={(event) => updateDrawing({
                  outputType: event.currentTarget.value as WorkshopMapDrawingConfiguration["outputType"]
                })}
              >
                <option value="geojson_feature">{i18n.t("workshop.map.drawing.geoJsonFeature")}</option>
                <option value="geojson_geometry_collection">{i18n.t("workshop.map.drawing.geoJsonGeometryCollection")}</option>
                <option value="geojson">{i18n.t("workshop.map.drawing.geoJsonFeatureCollectionLegacy")}</option>
                <option value="wkt">{i18n.t("workshop.map.drawing.wktLegacy")}</option>
              </select>
            </label>
            <TextWidgetBindingSelect
              label={i18n.t("workshop.map.drawnShapesOutput")}
              textWidgets={textWidgets}
              value={selectedWidgetInstance.mapDrawing.drawnShapesBinding ?? ""}
              onChange={(drawnShapesBinding) => updateDrawing({
                drawnShapesBinding: drawnShapesBinding || undefined
              })}
            />
            <TextWidgetBindingSelect
              label={i18n.t("workshop.map.selectedShapeOutput")}
              textWidgets={textWidgets}
              value={selectedWidgetInstance.mapDrawing.selectedShapeBinding ?? ""}
              onChange={(selectedShapeBinding) => updateDrawing({
                selectedShapeBinding: selectedShapeBinding || undefined
              })}
            />
            <Checkbox
              checked={selectedWidgetInstance.mapDrawing.singleDrawMode === true}
              label={i18n.t("workshop.map.singleDrawMode")}
              onChange={(event) => updateDrawing({
                singleDrawMode: event.currentTarget.checked
              })}
            />
            <Checkbox
              checked={selectedWidgetInstance.mapDrawing.shapeBasedSelectionEnabled === true}
              label={i18n.t("workshop.map.enableShapeBasedSelection")}
              onChange={(event) => updateDrawing({
                shapeBasedSelectionEnabled: event.currentTarget.checked
              })}
            />
            <Checkbox
              checked={selectedWidgetInstance.mapDrawing.splitOnAntimeridian === true}
              label={i18n.t("workshop.map.splitOnAntimeridian")}
              onChange={(event) => updateDrawing({
                splitOnAntimeridian: event.currentTarget.checked
              })}
            />
            <Checkbox
              checked={selectedWidgetInstance.mapDrawing.shapeEditingEnabled === true}
              label={i18n.t("workshop.map.enableShapeEditing")}
              onChange={(event) => updateDrawing({
                shapeEditingEnabled: event.currentTarget.checked
              })}
            />
            <Checkbox
              checked={selectedWidgetInstance.mapDrawing.geospatialObjectSearchEnabled === true}
              label={i18n.t("workshop.map.enableGeospatialObjectSearch")}
              onChange={(event) => updateDrawing({
                geospatialObjectSearchEnabled: event.currentTarget.checked
              })}
            />
            <Checkbox
              checked={selectedWidgetInstance.mapDrawing.trackSearchEnabled === true}
              label={i18n.t("workshop.map.enableTrackSearch")}
              onChange={(event) => updateDrawing({
                trackSearchEnabled: event.currentTarget.checked
              })}
            />
            <Checkbox
              checked={selectedWidgetInstance.mapDrawing.trackBreadcrumbFilterEnabled === true}
              label={i18n.t("workshop.map.enableTrackBreadcrumbFilter")}
              onChange={(event) => updateDrawing({
                trackBreadcrumbFilterEnabled: event.currentTarget.checked
              })}
            />
            <Checkbox
              checked={selectedWidgetInstance.mapDrawing.clearShapesAfterOperation === true}
              label={i18n.t("workshop.map.clearShapesAfterOperation")}
              onChange={(event) => updateDrawing({
                clearShapesAfterOperation: event.currentTarget.checked
              })}
            />
            <Checkbox
              checked={selectedWidgetInstance.mapDrawing.measurements?.enabled === true}
              label={i18n.t("workshop.map.enableMeasurements")}
              onChange={(event) => updateMeasurements({
                enabled: event.currentTarget.checked
              })}
            />
            {selectedWidgetInstance.mapDrawing.measurements?.enabled ? (
              <fieldset className="workshop-map-action-options">
                <legend>{i18n.t("workshop.map.measurements")}</legend>
                <label>
                  <span>{i18n.t("workshop.map.lineMeasurements")}</span>
                  <select
                    value={selectedWidgetInstance.mapDrawing.measurements.line ?? "total"}
                    onChange={(event) => updateMeasurements({
                      line: event.currentTarget.value as NonNullable<
                        WorkshopMapDrawingConfiguration["measurements"]
                      >["line"]
                    })}
                  >
                    <option value="none">{i18n.t("workshop.map.measurement.none")}</option>
                    <option value="segments">{i18n.t("workshop.map.measurement.segments")}</option>
                    <option value="total">{i18n.t("workshop.map.measurement.total")}</option>
                  </select>
                </label>
                <label>
                  <span>{i18n.t("workshop.map.polygonPerimeter")}</span>
                  <select
                    value={selectedWidgetInstance.mapDrawing.measurements.polygonPerimeter ?? "total"}
                    onChange={(event) => updateMeasurements({
                      polygonPerimeter: event.currentTarget.value as NonNullable<
                        WorkshopMapDrawingConfiguration["measurements"]
                      >["polygonPerimeter"]
                    })}
                  >
                    <option value="none">{i18n.t("workshop.map.measurement.none")}</option>
                    <option value="segments">{i18n.t("workshop.map.measurement.segments")}</option>
                    <option value="total">{i18n.t("workshop.map.measurement.total")}</option>
                  </select>
                </label>
                <Checkbox
                  checked={selectedWidgetInstance.mapDrawing.measurements.polygonArea !== false}
                  label={i18n.t("workshop.map.polygonArea")}
                  onChange={(event) => updateMeasurements({
                    polygonArea: event.currentTarget.checked
                  })}
                />
                <small>{i18n.t("workshop.map.measurementUnitsHint")}</small>
              </fieldset>
            ) : null}
            <small>{i18n.t("workshop.map.drawingOutputHint")}</small>
          </>
        ) : null}
      </section>

      <section className="workshop-config-section workshop-local-map-interface">
        <h3>{i18n.t("workshop.map.interface")}</h3>
        <TextWidgetBindingSelect
          label={i18n.t("workshop.map.viewportBounds")}
          textWidgets={textWidgets}
          value={selectedWidgetInstance.mapViewportBoundsBinding ?? ""}
          onChange={(mapViewportBoundsBinding) => onMapChange({
            mapViewportBoundsBinding: mapViewportBoundsBinding || undefined
          })}
        />
        <small>{i18n.t("workshop.map.viewportBoundsHint")}</small>
        <fieldset className="workshop-map-action-options">
          <legend>{i18n.t("workshop.map.timeline")}</legend>
          <Checkbox
            checked={selectedWidgetInstance.timelineEnabled === true}
            label={i18n.t("workshop.map.enableTimeline")}
            onChange={(event) => onMapChange({ timelineEnabled: event.currentTarget.checked })}
          />
          {selectedWidgetInstance.timelineEnabled === true ? <>
            <Checkbox
              checked={selectedWidgetInstance.openTimelineByDefault !== false}
              label={i18n.t("workshop.map.openTimelineByDefault")}
              onChange={(event) => onMapChange({ openTimelineByDefault: event.currentTarget.checked })}
            />
            <Checkbox
              checked={selectedWidgetInstance.allowSelectedTimeChange !== false}
              label={i18n.t("workshop.map.allowSelectedTimeChange")}
              onChange={(event) => onMapChange({ allowSelectedTimeChange: event.currentTarget.checked })}
            />
            <Checkbox
              checked={selectedWidgetInstance.allowLiveModeToggle !== false}
              label={i18n.t("workshop.map.allowLiveModeToggle")}
              onChange={(event) => onMapChange({ allowLiveModeToggle: event.currentTarget.checked })}
            />
            <label>
              <span>{i18n.t("workshop.map.timeZone")}</span>
              <select
                value={selectedWidgetInstance.timeZone ?? "local"}
                onChange={(event) => onMapChange({
                  timeZone: event.currentTarget.value as NonNullable<WorkshopMapWidgetConfiguration["timeZone"]>
                })}
              >
                <option value="local">{i18n.t("workshop.map.localTime")}</option>
                <option value="utc">UTC</option>
              </select>
            </label>
            <label>
              <span>{i18n.t("workshop.map.timeFormat")}</span>
              <select
                value={selectedWidgetInstance.timeFormat ?? "local"}
                onChange={(event) => onMapChange({
                  timeFormat: event.currentTarget.value as NonNullable<WorkshopMapWidgetConfiguration["timeFormat"]>
                })}
              >
                <option value="local">{i18n.t("workshop.map.localTime")}</option>
                <option value="12-hour">{i18n.t("workshop.map.twelveHour")}</option>
                <option value="24-hour">{i18n.t("workshop.map.twentyFourHour")}</option>
              </select>
            </label>
          </> : null}
        </fieldset>
      </section>
    </>
  );
}

function LocalMapLayerEditor({
  currentZoom,
  index,
  layer,
  layerCount,
  objectTypes,
  objectVariables,
  projectId,
  publishedObjectTypes,
  textWidgets,
  onMove,
  onRemove,
  onUpdate
}: {
  currentZoom: number;
  index: number;
  layer: WorkshopMapObjectLayer;
  layerCount: number;
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  projectId?: string;
  publishedObjectTypes: ObjectType[] | null;
  textWidgets: PlacedWidget[];
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
  onUpdate: (updates: Partial<WorkshopMapObjectLayer>) => void;
}) {
  const i18n = useI18n();
  const inputVariable = objectVariables.find(
    (candidate) => candidate.id === layer.inputObjectSetVariableId
  );
  const objectType = objectTypes.find(
    (candidate) => candidate.id === inputVariable?.objectTypeId
  );
  const canonicalObjectType = publishedObjectTypes?.find(
    (candidate) => candidate.id === inputVariable?.objectTypeId
  );
  const geoshapeAvailable = Boolean(canonicalObjectType?.spatial?.shapeBindings?.length);
  const outputVariables = objectVariables.filter(
    (candidate) => candidate.objectTypeId === inputVariable?.objectTypeId
  );
  const displays = layer.displays?.length
    ? layer.displays
    : [{ id: `${layer.id}-point`, kind: "point" as const }];

  function updateDisplays(next: WorkshopMapGeometryDisplay[]) {
    onUpdate({ displays: next });
  }

  function updateDisplay(
    displayId: string,
    updates: Partial<WorkshopMapGeometryDisplay>
  ) {
    updateDisplays(displays.map((display) => (
      display.id === displayId ? { ...display, ...updates } : display
    )));
  }

  function moveDisplay(displayId: string, direction: -1 | 1) {
    const displayIndex = displays.findIndex((display) => display.id === displayId);
    const target = displayIndex + direction;
    if (displayIndex < 0 || target < 0 || target >= displays.length) return;
    const next = [...displays];
    [next[displayIndex], next[target]] = [next[target]!, next[displayIndex]!];
    updateDisplays(next);
  }

  function addDisplay() {
    const id = nextIdentifier("point", displays.map((display) => display.id));
    updateDisplays([...displays, {
      id,
      kind: "point",
      color: "#137cbd",
      size: 18,
      loadingMethod: "auto"
    }]);
  }

  return (
    <article className="workshop-local-map-layer-card">
      <header>
        <strong>{layer.name || `${i18n.t("workshop.map.objectLayer")} ${index + 1}`}</strong>
        <span>
          <Button
            aria-label={i18n.t("workshop.map.moveUp")}
            disabled={index === 0}
            icon="chevron-up"
            minimal
            onClick={() => onMove(-1)}
          />
          <Button
            aria-label={i18n.t("workshop.map.moveDown")}
            disabled={index === layerCount - 1}
            icon="chevron-down"
            minimal
            onClick={() => onMove(1)}
          />
          <Button
            aria-label={i18n.t("common.remove")}
            icon="trash"
            intent="danger"
            minimal
            onClick={onRemove}
          />
        </span>
      </header>
      <label>
        <span>{i18n.t("workshop.map.layerName")}</span>
        <input
          value={layer.name ?? ""}
          onChange={(event) => onUpdate({ name: event.currentTarget.value || undefined })}
        />
      </label>
      <label>
        <span>{i18n.t("workshop.map.inputObjectSet")}</span>
        <select
          value={layer.inputObjectSetVariableId}
          onChange={(event) => onUpdate({
            inputObjectSetVariableId: event.currentTarget.value,
            selectedObjectsVariableId: undefined,
            visibleObjectsVariableId: undefined
          })}
        >
          {objectVariables.map((variable) => (
            <option key={variable.id} value={variable.id}>
              {objectSetVariableDisplayName(variable, objectVariables, i18n)}
            </option>
          ))}
        </select>
      </label>
      <ObjectSetOutputSelect
        label={i18n.t("workshop.map.selectedObjectsOutput")}
        variables={outputVariables}
        value={layer.selectedObjectsVariableId ?? ""}
        onChange={(selectedObjectsVariableId) => onUpdate({
          selectedObjectsVariableId: selectedObjectsVariableId || undefined
        })}
      />
      <ObjectSetOutputSelect
        label={i18n.t("workshop.map.visibleObjectsOutput")}
        variables={outputVariables}
        value={layer.visibleObjectsVariableId ?? ""}
        onChange={(visibleObjectsVariableId) => onUpdate({
          visibleObjectsVariableId: visibleObjectsVariableId || undefined
        })}
      />
      <TextWidgetBindingSelect
        label={i18n.t("workshop.map.visibilityBinding")}
        textWidgets={textWidgets}
        value={layer.visibilityBinding ?? ""}
        onChange={(visibilityBinding) => onUpdate({
          visibilityBinding: visibilityBinding || undefined
        })}
      />
      <div className="workshop-local-map-layer-flags">
        <Checkbox
          checked={layer.visible !== false}
          label={i18n.t("workshop.map.initiallyVisible")}
          onChange={(event) => onUpdate({ visible: event.currentTarget.checked })}
        />
        <Checkbox
          checked={layer.locked === true}
          label={i18n.t("workshop.map.lockLayer")}
          onChange={(event) => onUpdate({ locked: event.currentTarget.checked })}
        />
        <Checkbox
          checked={layer.legendVisible !== false}
          label={i18n.t("workshop.map.showInLegend")}
          onChange={(event) => onUpdate({ legendVisible: event.currentTarget.checked })}
        />
      </div>
      <div className="workshop-local-map-displays">
        <header>
          <strong>{i18n.t("workshop.map.geometryDisplays")}</strong>
          <Button icon="add" minimal onClick={addDisplay}>
            {i18n.t("workshop.map.addGeometry")}
          </Button>
        </header>
        {displays.map((display, displayIndex) => {
          const bindingResolution = display.kind === "geoshape"
            ? resolveWorkshopMapShapeBinding(canonicalObjectType, display)
            : resolveWorkshopMapPointBinding(canonicalObjectType, display);
          const selectedBindingId = bindingResolution.state === "ready"
            ? bindingResolution.binding.bindingId
            : "";
          const loadingCapability = workshopMapLoadingMethodCapability({
            canonicalObjectType,
            display,
            layerId: layer.id,
            layerName: layer.name ?? inputVariable?.name ?? layer.id,
            projectId
          });
          return (
          <article className="workshop-local-map-display-card" key={display.id}>
            <header>
              <span>
                <Icon icon="map-marker" size={13} />
                {display.kind === "geoshape"
                  ? i18n.t("workshop.map.geometryKind.geoshape")
                  : i18n.t("workshop.map.geometryKind.point")}
              </span>
              <span>
                <Button
                  aria-label={i18n.t("workshop.map.moveUp")}
                  disabled={displayIndex === 0}
                  icon="chevron-up"
                  minimal
                  onClick={() => moveDisplay(display.id, -1)}
                />
                <Button
                  aria-label={i18n.t("workshop.map.moveDown")}
                  disabled={displayIndex === displays.length - 1}
                  icon="chevron-down"
                  minimal
                  onClick={() => moveDisplay(display.id, 1)}
                />
                <Button
                  aria-label={i18n.t("common.remove")}
                  disabled={displays.length === 1}
                  icon="trash"
                  minimal
                  onClick={() => updateDisplays(
                    displays.filter((candidate) => candidate.id !== display.id)
                  )}
                />
              </span>
            </header>
            <label>
              <span>{i18n.t("workshop.map.geometryType")}</span>
              <select
                value={display.kind}
                onChange={(event) => {
                  const kind = event.currentTarget.value as WorkshopMapGeometryDisplay["kind"];
                  updateDisplay(display.id, kind === "geoshape"
                    ? {
                        kind,
                        geometrySource: undefined,
                        longitudePropertyId: undefined,
                        latitudePropertyId: undefined
                      }
                    : {
                        kind,
                        geometrySource: undefined,
                        geoshapePropertyId: undefined
                      });
                }}
              >
                <option value="point">{i18n.t("workshop.map.geometryKind.point")}</option>
                <option disabled={!geoshapeAvailable} value="geoshape">
                  {i18n.t("workshop.map.geometryKind.geoshape")}
                </option>
              </select>
            </label>
            {display.kind === "geoshape" ? (
              <>
                {!geoshapeAvailable ? (
                  <small className="workshop-map-capability-warning" role="status">
                    {i18n.t("workshop.map.geoshapeUnavailable")}
                  </small>
                ) : null}
                <label>
                  <span>{i18n.t("map.geometrySource")}</span>
                  <select
                    disabled={!projectId || !canonicalObjectType || !geoshapeAvailable}
                    value={selectedBindingId}
                    onChange={(event) => {
                      const binding = canonicalObjectType?.spatial?.shapeBindings?.find(
                        (candidate) => candidate.bindingId === event.currentTarget.value
                      );
                      updateDisplay(display.id, binding ? {
                        geometrySource: { type: "geoshape", bindingId: binding.bindingId },
                        geoshapePropertyId: binding.propertyId
                      } : {
                        geometrySource: undefined,
                        geoshapePropertyId: undefined
                      });
                    }}
                  >
                    <option value="">{i18n.t("workshop.map.selectGeoshapeProperty")}</option>
                    {(canonicalObjectType?.spatial?.shapeBindings ?? []).map((binding) => (
                      <option key={binding.bindingId} value={binding.bindingId}>
                        {binding.bindingId} ({binding.propertyId})
                      </option>
                    ))}
                  </select>
                  {bindingResolution.state !== "ready" ? (
                    <small className="workshop-map-capability-warning" role="status">
                      {i18n.t(`workshop.map.loadingMethod.blocker.${bindingBlocker(bindingResolution.state)}`)}
                    </small>
                  ) : null}
                </label>
              </>
            ) : (
              <label>
                <span>{i18n.t("workshop.map.pointGeometryBinding")}</span>
                <select
                  disabled={!projectId || !canonicalObjectType}
                  value={selectedBindingId}
                  onChange={(event) => {
                    const binding = canonicalObjectType?.spatial?.pointBindings.find(
                      (candidate) => candidate.bindingId === event.currentTarget.value
                    );
                    updateDisplay(display.id, binding ? {
                      geometrySource: { type: "geopoint", bindingId: binding.bindingId },
                      longitudePropertyId: binding.longitudePropertyId,
                      latitudePropertyId: binding.latitudePropertyId
                    } : {
                      geometrySource: undefined,
                      longitudePropertyId: undefined,
                      latitudePropertyId: undefined
                    });
                  }}
                >
                  <option value="">{i18n.t("workshop.map.selectPointGeometryBinding")}</option>
                  {(canonicalObjectType?.spatial?.pointBindings ?? []).map((binding) => (
                    <option key={binding.bindingId} value={binding.bindingId}>
                      {binding.bindingId} ({binding.longitudePropertyId} / {binding.latitudePropertyId})
                    </option>
                  ))}
                </select>
                {bindingResolution.state !== "ready" ? (
                  <small className="workshop-map-capability-warning" role="status">
                    {i18n.t(`workshop.map.loadingMethod.blocker.${bindingBlocker(bindingResolution.state)}`)}
                  </small>
                ) : null}
              </label>
            )}
            <PropertySelect
              label={i18n.t("workshop.map.labelProperty")}
              objectType={objectType}
              value={display.labelPropertyId ?? ""}
              onChange={(labelPropertyId) => updateDisplay(display.id, {
                labelPropertyId: labelPropertyId || undefined
              })}
            />
            <label>
              <span>{i18n.t("workshop.map.color")}</span>
              <input
                type="color"
                value={display.color ?? "#137cbd"}
                onChange={(event) => updateDisplay(display.id, {
                  color: event.currentTarget.value
                })}
              />
            </label>
            <label>
              <span>{i18n.t("workshop.map.markerSize")}</span>
              <input
                max="48"
                min="6"
                type="number"
                value={display.size ?? 18}
                onChange={(event) => updateDisplay(display.id, {
                  size: Math.max(6, Math.min(48, Number(event.currentTarget.value)))
                })}
              />
            </label>
            <MapZoomRangeEditor
              currentZoom={currentZoom}
              value={display.zoom ?? { min: 0, max: 24 }}
              onChange={(zoom) => updateDisplay(display.id, { zoom })}
            />
            {loadingCapability.mapCapability
              && loadingCapability.tileCapability ? (
              <MapLoadingMethodEditor
                capability={loadingCapability.mapCapability}
                tileCapability={loadingCapability.tileCapability}
                value={display.loadingMethod ?? "auto"}
                onChange={(loadingMethod) => updateDisplay(display.id, { loadingMethod })}
              />
            ) : (
              <label>
                <span>{i18n.t("map.loadingMethod")}</span>
                <select
                  value={display.loadingMethod ?? "auto"}
                  onChange={(event) => updateDisplay(display.id, {
                    loadingMethod: event.currentTarget.value as WorkshopMapGeometryDisplay["loadingMethod"]
                  })}
                >
                  <option value="auto">{i18n.t("map.loadingMethod.auto")}</option>
                  <option disabled value="tile">{i18n.t("map.loadingMethod.tile")}</option>
                  <option value="object">{i18n.t("map.loadingMethod.object")}</option>
                </select>
              </label>
            )}
            {loadingCapability.blockers.filter(isWorkshopSpecificLoadingBlocker).map((blocker) => (
              <small className="workshop-map-capability-warning" key={blocker} role="status">
                {i18n.t(`workshop.map.loadingMethod.blocker.${blocker}`)}
              </small>
            ))}
          </article>
          );
        })}
      </div>
    </article>
  );
}

function ObjectSetOutputSelect({
  label,
  variables,
  value,
  onChange
}: {
  label: string;
  variables: ObjectSetVariable[];
  value: string;
  onChange: (value: string) => void;
}) {
  const i18n = useI18n();
  return (
    <label>
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        <option value="">{i18n.t("common.none")}</option>
        {variables.map((variable) => (
          <option key={variable.id} value={variable.id}>
            {objectSetVariableDisplayName(variable, variables, i18n)}
          </option>
        ))}
      </select>
    </label>
  );
}

function TextWidgetBindingSelect({
  label,
  textWidgets,
  value,
  onChange
}: {
  label: string;
  textWidgets: PlacedWidget[];
  value: string;
  onChange: (value: string) => void;
}) {
  const i18n = useI18n();
  return (
    <label>
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        <option value="">{i18n.t("common.none")}</option>
        {textWidgets.map((widget) => (
          <option key={widget.id} value={workshopTextWidgetBinding(widget.id)}>
            {widget.textInputValueName ?? widget.textInputLabel ?? widget.id}
          </option>
        ))}
      </select>
    </label>
  );
}

function PropertySelect({
  disabled = false,
  emptyOptionLabel,
  label,
  objectType,
  propertyType,
  value,
  onChange
}: {
  disabled?: boolean;
  emptyOptionLabel?: string;
  label: string;
  objectType?: ObjectType;
  propertyType?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const i18n = useI18n();
  return (
    <label>
      <span>{label}</span>
      <select
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      >
        <option value="">
          {emptyOptionLabel ?? i18n.t("workshop.map.autoDetectProperty")}
        </option>
        {(objectType?.properties ?? [])
          .filter((property) => !propertyType || property.type === propertyType)
          .map((property) => (
          <option key={property.id} value={property.id}>
            {objectPropertyDisplayName(property)}
          </option>
          ))}
      </select>
    </label>
  );
}

function nextIdentifier(prefix: string, existingIds: readonly string[]): string {
  const existing = new Set(existingIds);
  let sequence = existing.size + 1;
  while (existing.has(`${prefix}-${sequence}`)) sequence += 1;
  return `${prefix}-${sequence}`;
}

function bindingBlocker(
  state: "missing" | "ambiguous" | "invalid_spatial_reference"
): "missing_published_binding" | "ambiguous_published_binding" | "invalid_spatial_reference" {
  if (state === "ambiguous") return "ambiguous_published_binding";
  if (state === "invalid_spatial_reference") return state;
  return "missing_published_binding";
}

function isWorkshopSpecificLoadingBlocker(
  blocker: WorkshopMapLoadingMethodBlocker
): blocker is Extract<WorkshopMapLoadingMethodBlocker,
  "missing_project" | "missing_canonical_object_type"> {
  return blocker === "missing_project" || blocker === "missing_canonical_object_type";
}
