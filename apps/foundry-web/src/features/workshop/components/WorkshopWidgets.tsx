// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { Button, HTMLSelect, HTMLTable, Icon, Tag } from "@blueprintjs/core";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type {
  CSSProperties,
  ChangeEvent,
  FormEvent,
  KeyboardEvent,
  MouseEvent,
  PointerEvent,
} from "react";
import {
  normalizeWorkshopMapOverlayLayers,
  type WorkshopDocumentSearchResult as WorkshopApiDocumentSearchResult,
} from "#shared/workshop";
import type { PlatformObjectRecord } from "#shared/objects";
import type { MapTemplateParameterValues } from "../../map/model/templates/mapTemplateInstantiation";
import { useI18n } from "../../../i18n/context";
import type {
  ActionParameter,
  ActionType,
  ObjectType,
} from "../../../shared/types";
import { actionName } from "../../../shared/action-type-model";
import {
  objectTypeDisplayName,
  propertyDisplayName,
} from "../../../shared/foundry-model";
import type { WorkshopResourceBinding } from "../model";
import {
  actionFormParameterValue,
  actionFormHasMissingRequiredValues,
  actionFormVisibleParameters,
  workshopActionCurrentObject,
} from "../model/actionRuntime";
import type {
  ObjectSetVariable,
  PlacedWidget,
  WorkshopActionObjectContext,
  Toolbox,
  WorkshopActionSubmitStatus,
  WorkshopMapRuntimeEvent,
  WorkshopRuntimeObject,
  WorkshopWidgetDefinition,
} from "../workshopTypes";
import type {
  WorkshopRuntimeLinkDefinition,
  WorkshopRuntimeMapPresentation,
  WorkshopRuntimeSceneTemporalSummary,
  WorkshopRuntimeSceneSourceDiagnostic,
  WorkshopRuntimeSceneSpatialWindow,
  WorkshopRuntimeSpatialBinding,
} from "../model/externalRuntimeObjectSet";
import {
  workshopLocalMapLayerRecord,
  type WorkshopLocalMapLayerRuntime,
} from "../model/localMapRuntime";
import { workshopPlatformRecordFromRuntimeObject } from "../model/workshopObjectRuntime";
import { workshopApplyHydratedTileSelectionOutputs } from "../model/workshopTileSelection";
import {
  workshopScalarBindingValue,
  workshopTextWidgetIdFromBinding,
} from "../model/mapTemplateRuntime";
import { workshopMapViewport } from "../model/mapRuntime";
import { workshopFullMapState } from "../model/workshopMapTransition";
import { WorkshopDocumentSearchWidget } from "./WorkshopDocumentSearchWidget";
import { WorkshopFunctionObservabilityWidget } from "./WorkshopFunctionObservabilityWidget";
import { WorkshopActionParameterControl } from "./WorkshopActionParameterControl";
import { WorkshopActionFormSections } from "./WorkshopActionFormSections";
import { persistMapResource } from "../../map/app/persistMapResource";
import { savedMapResourceUrl } from "../../map/model/resource/mapResource";

type WorkshopDocumentSearchResult = WorkshopApiDocumentSearchResult;

const WorkshopMapTemplateWidget = lazy(() =>
  import("./WorkshopMapTemplateWidget").then((module) => ({
    default: module.WorkshopMapTemplateWidget,
  })),
);

const WorkshopMapWidget = lazy(() =>
  import("./WorkshopMapWidget").then((module) => ({
    default: module.WorkshopMapWidget,
  })),
);

const VertexGraphEmbed = lazy(() =>
  import("../../vertex/embed/VertexGraphEmbed").then((module) => ({
    default: module.VertexGraphEmbed,
  })),
);

const WorkshopMachineryOverviewWidget = lazy(() =>
  import("./WorkshopMachineryOverviewWidget").then((module) => ({
    default: module.WorkshopMachineryOverviewWidget,
  })),
);

export {
  WorkshopValidationIssue,
  WorkshopWidgetCatalogDialog,
  WidgetDropZone,
} from "./WorkshopWidgetCatalog";

export function WorkshopWidgetCard({
  active,
  activeObjectSelections,
  actionFormValues,
  actionSubmitStatus,
  actions,
  dragging = false,
  dropEdge,
  objectType,
  objectTypes = [],
  runtimeObjects,
  viewportAutoZoomObjects,
  runtimeSceneObjects,
  runtimeSceneLinkDefinitions,
  runtimeMapPresentation,
  mapActionParameterDefaults,
  localMapLayers,
  mapObjectFilter,
  mapOverrideResourceId,
  mapTemplateParameterValues,
  mapTemplateRefreshKey,
  vertexProjectId,
  vertexResourceId,
  vertexRefreshKey,
  runtimeSceneObjectTypeLabels,
  runtimeSceneSpatialBindings,
  runtimeSceneSources,
  runtimeSceneTemporal,
  visibleLinkTypeIds,
  onRuntimeSceneSourceOpen,
  onRuntimeSceneSpatialWindowChange,
  onActionFormValueChange,
  onActionSelect,
  onActionSubmit,
  onPointerCancel,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onObjectListActiveSelectionChange,
  onMapObjectSetChange = () => undefined,
  onVertexObjectSetChange = () => undefined,
  onMapEvent = () => undefined,
  onBoundTextInputValueChange = () => undefined,
  onRemove,
  onResize,
  onSelect,
  onTextInputValueChange,
  placedWidgets,
  previewMode = false,
  resourceBinding,
  toolboxes,
  variable,
  widget,
  widgetAction,
  widgetDefinition,
}: {
  active: boolean;
  activeObjectSelections: Record<string, string>;
  actionFormValues?: Record<string, string>;
  actionSubmitStatus?: WorkshopActionSubmitStatus;
  actions: ActionType[];
  dragging?: boolean;
  dropEdge?: "top" | "bottom" | "left" | "right";
  objectType: ObjectType | null;
  objectTypes?: ObjectType[];
  runtimeObjects?: WorkshopRuntimeObject[];
  viewportAutoZoomObjects?: WorkshopRuntimeObject[];
  runtimeSceneObjects?: WorkshopRuntimeObject[];
  runtimeSceneLinkDefinitions?: WorkshopRuntimeLinkDefinition[];
  runtimeMapPresentation?: WorkshopRuntimeMapPresentation;
  mapActionParameterDefaults?: Record<string, Record<string, string>>;
  localMapLayers?: WorkshopLocalMapLayerRuntime[];
  mapObjectFilter?: { objectTypeId: string; objectIds: readonly string[] };
  mapOverrideResourceId?: string;
  mapTemplateParameterValues?: MapTemplateParameterValues;
  mapTemplateRefreshKey?: string;
  vertexProjectId?: string;
  vertexResourceId?: string;
  vertexRefreshKey?: string;
  runtimeSceneObjectTypeLabels?: Record<string, string>;
  runtimeSceneSpatialBindings?: Record<string, WorkshopRuntimeSpatialBinding>;
  runtimeSceneSources?: WorkshopRuntimeSceneSourceDiagnostic[];
  runtimeSceneTemporal?: WorkshopRuntimeSceneTemporalSummary;
  visibleLinkTypeIds?: string[];
  onRuntimeSceneSourceOpen?: (
    source: WorkshopRuntimeSceneSourceDiagnostic,
  ) => void;
  onRuntimeSceneSpatialWindowChange?: (
    window: WorkshopRuntimeSceneSpatialWindow,
  ) => void;
  onActionFormValueChange: (parameterId: string, value: string) => void;
  onActionSelect: (action: ActionType) => void;
  onActionSubmit: (
    action: ActionType,
    values: Record<string, string>,
    currentObject?: WorkshopActionObjectContext,
  ) => void;
  onPointerCancel?: (event: PointerEvent<HTMLElement>) => void;
  onPointerDown?: (event: PointerEvent<HTMLElement>) => void;
  onPointerMove?: (event: PointerEvent<HTMLElement>) => void;
  onPointerUp?: (event: PointerEvent<HTMLElement>) => void;
  onObjectListActiveSelectionChange: (
    rowId: string,
    objectTypeId?: string,
  ) => void;
  onMapObjectSetChange?: (
    output: "selected" | "visible",
    records: PlatformObjectRecord[],
    variableId?: string,
  ) => void;
  onVertexObjectSetChange?: (
    output: "selected" | "visible",
    records: PlatformObjectRecord[],
  ) => void;
  onMapEvent?: (event: WorkshopMapRuntimeEvent) => void;
  onBoundTextInputValueChange?: (widgetId: string, value: string) => void;
  onRemove: () => void;
  onResize?: (
    updates: Partial<Pick<PlacedWidget, "layoutWidthPercent" | "layoutHeight">>,
  ) => void;
  onSelect: () => void;
  onTextInputValueChange: (value: string) => void;
  placedWidgets: PlacedWidget[];
  previewMode?: boolean;
  resourceBinding: WorkshopResourceBinding | null;
  toolboxes: Toolbox[];
  variable: ObjectSetVariable | null;
  widget: PlacedWidget;
  widgetAction: ActionType | null;
  widgetDefinition: WorkshopWidgetDefinition;
}) {
  const i18n = useI18n();
  const isActionFormWidget = widget.kind === "actionForm";
  const isUnconfiguredPropertyWidget =
    (widget.kind === "objectDetail" || widget.kind === "objectList") &&
    !objectType;
  const widgetResize = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startWidth: number;
    startHeight: number;
    containerWidth: number;
  } | null>(null);
  const widgetSizeStyle: CSSProperties = {
    ...(widget.layoutWidthPercent !== undefined
      ? {
          width: `${widget.layoutWidthPercent}%`,
          flexBasis:
            widget.layoutWidthPercent >= 99.9
              ? "100%"
              : `calc(${widget.layoutWidthPercent}% - 5px)`,
        }
      : {}),
    ...(widget.layoutHeight !== undefined
      ? { height: `${widget.layoutHeight}px` }
      : {}),
  };
  const beginWidgetResize = (event: PointerEvent<HTMLSpanElement>) => {
    if (!onResize || event.button !== 0) return;
    const card = event.currentTarget.closest<HTMLElement>(
      ".workshop-widget-card",
    );
    const container = card?.parentElement;
    if (!card || !container) return;
    const cardBounds = card.getBoundingClientRect();
    const containerBounds = container.getBoundingClientRect();
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    widgetResize.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startWidth: cardBounds.width,
      startHeight: cardBounds.height,
      containerWidth: Math.max(1, containerBounds.width),
    };
  };
  const updateWidgetResize = (event: PointerEvent<HTMLSpanElement>) => {
    const resize = widgetResize.current;
    if (!resize || resize.pointerId !== event.pointerId || !onResize) return;
    event.preventDefault();
    event.stopPropagation();
    const minimumHeight =
      widget.kind === "machineryOverview"
        ? 520
        : widget.kind === "map" || widget.kind === "vertexGraph"
          ? 360
          : widget.kind === "actionForm"
            ? 320
            : 120;
    const width = Math.max(
      resize.containerWidth * 0.2,
      Math.min(
        resize.containerWidth,
        resize.startWidth + event.clientX - resize.startX,
      ),
    );
    const height = Math.max(
      minimumHeight,
      Math.min(1600, resize.startHeight + event.clientY - resize.startY),
    );
    onResize({
      layoutWidthPercent:
        Math.round((width / resize.containerWidth) * 1000) / 10,
      layoutHeight: Math.round(height),
    });
  };
  const endWidgetResize = (event: PointerEvent<HTMLSpanElement>) => {
    const resize = widgetResize.current;
    if (!resize || resize.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    widgetResize.current = null;
  };
  return (
    <article
      data-widget-id={widget.id}
      style={widgetSizeStyle}
      className={`workshop-widget-card is-${widget.kind} ${active ? "active" : ""}${previewMode ? " preview" : ""}${isUnconfiguredPropertyWidget ? " is-unconfigured" : ""}${dragging ? " is-dragging" : ""}${widget.layoutHeight !== undefined ? " has-custom-height" : ""}${dropEdge ? ` is-drop-${dropEdge}` : ""}`}
      onClick={(event) => {
        event.stopPropagation();
        if (!previewMode) onSelect();
      }}
    >
      {isActionFormWidget || isUnconfiguredPropertyWidget ? null : (
        <>
          <header>
            <span>
              {!previewMode ? (
                <span
                  aria-label={i18n.t("workshop.dragWidget")}
                  className="workshop-widget-drag-handle"
                  onClick={(event) => event.stopPropagation()}
                  onPointerCancel={onPointerCancel}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  role="button"
                  tabIndex={0}
                  title={i18n.t("workshop.dragWidget")}
                >
                  <Icon icon="drag-handle-vertical" />
                </span>
              ) : null}
              <Icon icon={widgetDefinition.icon as never} />
              <strong>{i18n.t(widgetDefinition.labelKey)}</strong>
            </span>
            {!previewMode ? (
              <Button
                small
                minimal
                icon="cross"
                aria-label={i18n.t("pipeline.tool.remove")}
                onClick={(event) => {
                  event.stopPropagation();
                  onRemove();
                }}
              />
            ) : null}
          </header>
          {widget.kind === "vertexGraph" ? (
            <div className="workshop-widget-binding">
              <Tag minimal icon="graph">
                {vertexResourceId ?? i18n.t("common.notAvailable")}
              </Tag>
              <Tag minimal icon="shield">
                {i18n.t("workshop.governedResource")}
              </Tag>
            </div>
          ) : (
            <div className="workshop-widget-binding">
              <Tag minimal icon="cube">
                {variable?.name ?? i18n.t("common.notAvailable")}
              </Tag>
              <Tag minimal>
                {objectType
                  ? objectTypeDisplayName(objectType, i18n)
                  : i18n.t("common.notAvailable")}
              </Tag>
            </div>
          )}
        </>
      )}
      <div className="workshop-widget-body">
        <WidgetPreview
          activeObjectSelections={activeObjectSelections}
          actionFormValues={actionFormValues ?? {}}
          actionSubmitStatus={actionSubmitStatus ?? "idle"}
          actions={actions}
          objectType={objectType}
          objectTypes={objectTypes}
          placedWidgets={placedWidgets}
          resourceBinding={resourceBinding}
          runtimeObjects={runtimeObjects ?? []}
          runtimeSceneObjects={runtimeSceneObjects}
          runtimeSceneLinkDefinitions={runtimeSceneLinkDefinitions}
          runtimeMapPresentation={runtimeMapPresentation}
          mapActionParameterDefaults={mapActionParameterDefaults}
          localMapLayers={localMapLayers}
          mapOverrideResourceId={mapOverrideResourceId}
          mapObjectFilter={mapObjectFilter}
          mapTemplateParameterValues={mapTemplateParameterValues}
          mapTemplateRefreshKey={mapTemplateRefreshKey}
          vertexProjectId={vertexProjectId}
          vertexResourceId={vertexResourceId}
          vertexRefreshKey={vertexRefreshKey}
          runtimeSceneObjectTypeLabels={runtimeSceneObjectTypeLabels}
          runtimeSceneSpatialBindings={runtimeSceneSpatialBindings}
          runtimeSceneSources={runtimeSceneSources}
          runtimeSceneTemporal={runtimeSceneTemporal}
          visibleLinkTypeIds={visibleLinkTypeIds}
          onRuntimeSceneSourceOpen={onRuntimeSceneSourceOpen}
          onRuntimeSceneSpatialWindowChange={onRuntimeSceneSpatialWindowChange}
          variable={variable}
          onActionFormValueChange={onActionFormValueChange}
          onActionSelect={onActionSelect}
          onActionSubmit={onActionSubmit}
          onObjectListActiveSelectionChange={onObjectListActiveSelectionChange}
          onMapObjectSetChange={onMapObjectSetChange}
          onVertexObjectSetChange={onVertexObjectSetChange}
          onMapEvent={onMapEvent}
          onBoundTextInputValueChange={onBoundTextInputValueChange}
          onTextInputValueChange={onTextInputValueChange}
          toolboxes={toolboxes}
          widget={widget}
          widgetAction={widgetAction}
        />
      </div>
      {active && !previewMode && onResize ? (
        <span
          aria-label={i18n.t("workshop.resizeWidget")}
          className="workshop-widget-resize-handle"
          onDoubleClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onResize({
              layoutWidthPercent: undefined,
              layoutHeight: undefined,
            });
          }}
          onPointerCancel={endWidgetResize}
          onPointerDown={beginWidgetResize}
          onPointerMove={updateWidgetResize}
          onPointerUp={endWidgetResize}
          role="button"
          tabIndex={0}
          title={i18n.t("workshop.resizeWidgetHint")}
        />
      ) : null}
    </article>
  );
}

function WidgetPreview({
  activeObjectSelections,
  actionFormValues,
  actionSubmitStatus,
  actions,
  objectType,
  objectTypes,
  runtimeObjects,
  runtimeSceneObjects,
  runtimeSceneLinkDefinitions,
  runtimeMapPresentation,
  mapActionParameterDefaults,
  localMapLayers,
  mapObjectFilter,
  mapOverrideResourceId,
  mapTemplateParameterValues,
  mapTemplateRefreshKey,
  vertexProjectId,
  vertexResourceId,
  vertexRefreshKey,
  runtimeSceneObjectTypeLabels,
  runtimeSceneSpatialBindings,
  runtimeSceneSources,
  runtimeSceneTemporal,
  visibleLinkTypeIds,
  onRuntimeSceneSourceOpen,
  onRuntimeSceneSpatialWindowChange,
  variable,
  onActionFormValueChange,
  onActionSelect,
  onActionSubmit,
  onObjectListActiveSelectionChange,
  onMapObjectSetChange,
  onVertexObjectSetChange,
  onMapEvent,
  onBoundTextInputValueChange,
  onTextInputValueChange,
  placedWidgets,
  resourceBinding,
  toolboxes,
  widget,
  widgetAction,
}: {
  activeObjectSelections: Record<string, string>;
  actionFormValues: Record<string, string>;
  actionSubmitStatus: WorkshopActionSubmitStatus;
  actions: ActionType[];
  objectType: ObjectType | null;
  objectTypes: ObjectType[];
  runtimeObjects: WorkshopRuntimeObject[];
  runtimeSceneObjects?: WorkshopRuntimeObject[];
  runtimeSceneLinkDefinitions?: WorkshopRuntimeLinkDefinition[];
  runtimeMapPresentation?: WorkshopRuntimeMapPresentation;
  mapActionParameterDefaults?: Record<string, Record<string, string>>;
  localMapLayers?: WorkshopLocalMapLayerRuntime[];
  mapObjectFilter?: { objectTypeId: string; objectIds: readonly string[] };
  mapOverrideResourceId?: string;
  mapTemplateParameterValues?: MapTemplateParameterValues;
  mapTemplateRefreshKey?: string;
  vertexProjectId?: string;
  vertexResourceId?: string;
  vertexRefreshKey?: string;
  runtimeSceneObjectTypeLabels?: Record<string, string>;
  runtimeSceneSpatialBindings?: Record<string, WorkshopRuntimeSpatialBinding>;
  runtimeSceneSources?: WorkshopRuntimeSceneSourceDiagnostic[];
  runtimeSceneTemporal?: WorkshopRuntimeSceneTemporalSummary;
  visibleLinkTypeIds?: string[];
  onRuntimeSceneSourceOpen?: (
    source: WorkshopRuntimeSceneSourceDiagnostic,
  ) => void;
  onRuntimeSceneSpatialWindowChange?: (
    window: WorkshopRuntimeSceneSpatialWindow,
  ) => void;
  variable: ObjectSetVariable | null;
  onActionFormValueChange: (parameterId: string, value: string) => void;
  onActionSelect: (action: ActionType) => void;
  onActionSubmit: (
    action: ActionType,
    values: Record<string, string>,
    currentObject?: WorkshopActionObjectContext,
  ) => void;
  onObjectListActiveSelectionChange: (
    rowId: string,
    objectTypeId?: string,
  ) => void;
  onMapObjectSetChange: (
    output: "selected" | "visible",
    records: PlatformObjectRecord[],
    variableId?: string,
  ) => void;
  onVertexObjectSetChange: (
    output: "selected" | "visible",
    records: PlatformObjectRecord[],
  ) => void;
  onMapEvent: (event: WorkshopMapRuntimeEvent) => void;
  onBoundTextInputValueChange: (widgetId: string, value: string) => void;
  onTextInputValueChange: (value: string) => void;
  placedWidgets: PlacedWidget[];
  resourceBinding: WorkshopResourceBinding | null;
  toolboxes: Toolbox[];
  widget: PlacedWidget;
  widgetAction: ActionType | null;
}) {
  const i18n = useI18n();
  const [buttonGroupActionOpen, setButtonGroupActionOpen] = useState(false);
  const currentObject = workshopActionCurrentObject(
    widget,
    placedWidgets,
    activeObjectSelections,
    runtimeObjects,
  );
  useEffect(() => {
    if (buttonGroupActionOpen && actionSubmitStatus === "submitted")
      setButtonGroupActionOpen(false);
  }, [actionSubmitStatus, buttonGroupActionOpen]);
  if (widget.kind === "machineryOverview") {
    return (
      <Suspense
        fallback={
          <div className="workshop-machinery-status" role="status">
            {i18n.t("workshop.loadingMachineryOverview")}
          </div>
        }
      >
        <WorkshopMachineryOverviewWidget
          projectId={resourceBinding?.projectId ?? ""}
          runtimeObjects={runtimeObjects}
          widget={widget}
          onOutput={(records) =>
            onMapObjectSetChange("selected", records, widget.outputVariableId)
          }
        />
      </Suspense>
    );
  }
  if (widget.kind === "documentSearch") {
    return (
      <WorkshopDocumentSearchWidget
        objectType={objectType}
        resourceBinding={resourceBinding}
        variable={variable}
      />
    );
  }

  if (widget.kind === "functionObservability") {
    return (
      <WorkshopFunctionObservabilityWidget
        resourceBinding={resourceBinding}
        widget={widget}
      />
    );
  }

  if (widget.kind === "vertexGraph") {
    return (
      <Suspense
        fallback={
          <div className="workshop-vertex-status" role="status">
            {i18n.t("workshop.loadingVertexGraph")}
          </div>
        }
      >
        <VertexGraphEmbed
          projectId={vertexProjectId ?? ""}
          resourceId={vertexResourceId ?? ""}
          refreshKey={vertexRefreshKey}
          objectTypes={objectTypes}
          readOnly={widget.vertexReadOnly ?? true}
          enableTransition={widget.vertexEnableTransition ?? true}
          enablePngExport={widget.vertexEnablePngExport ?? false}
          showLegend={widget.vertexShowLegendPanel ?? true}
          showTimeSelection={widget.vertexShowTimeSelection ?? true}
          enableTimeline={widget.vertexEnableTimeline ?? true}
          timelineOpen={widget.vertexTimelineOpen ?? true}
          showInfoPanel={widget.vertexShowInfoPanel ?? true}
          enableAddObject={widget.vertexEnableAddObject ?? false}
          incompleteInputsMessage={widget.vertexIncompleteInputsMessage}
          onSelectedObjectsChange={(records) =>
            onVertexObjectSetChange("selected", records)
          }
          onVisibleObjectsChange={(records) =>
            onVertexObjectSetChange("visible", records)
          }
        />
      </Suspense>
    );
  }

  if (widget.kind === "textInput") {
    return (
      <TextInputWidgetPreview
        widget={widget}
        onValueChange={onTextInputValueChange}
      />
    );
  }

  if (widget.kind === "map") {
    return (
      <Suspense
        fallback={
          <div className="workshop-map-status is-loading" role="status">
            {i18n.t("workshop.map.loading")}
          </div>
        }
      >
        {widget.mapSourceMode === "template" ? (
          <WorkshopMapTemplateWidget
            actionParameterDefaults={mapActionParameterDefaults ?? {}}
            objectFilter={mapObjectFilter}
            viewportAutoZoomObjects={viewportAutoZoomObjects}
            onEvent={onMapEvent}
            onObjectSetChange={onMapObjectSetChange}
            overrideResourceId={mapOverrideResourceId ?? ""}
            parameterValues={mapTemplateParameterValues ?? {}}
            refreshKey={mapTemplateRefreshKey ?? ""}
            widget={widget}
          />
        ) : (
          <WorkshopMapWidget
            activeObjectId={activeObjectSelections[widget.id]}
            selectableObjectTypeId={objectType?.id}
            objectFilters={mapObjectFilter ? [mapObjectFilter] : undefined}
            runtimeObjects={runtimeSceneObjects ?? runtimeObjects}
            viewportAutoZoomObjects={viewportAutoZoomObjects}
            linkDefinitions={runtimeSceneLinkDefinitions}
            mapPresentation={runtimeMapPresentation}
            localLayers={localMapLayers}
            objectTypeLabels={runtimeSceneObjectTypeLabels}
            spatialBindings={runtimeSceneSpatialBindings}
            sources={runtimeSceneSources}
            temporal={runtimeSceneTemporal}
            visibleLinkTypeIds={visibleLinkTypeIds}
            widget={widget}
            drawingShapesOutput={workshopScalarBindingValue(
              widget.mapDrawing?.drawnShapesBinding,
              {},
              placedWidgets,
            )}
            drawingSelectedShapeOutput={workshopScalarBindingValue(
              widget.mapDrawing?.selectedShapeBinding,
              {},
              placedWidgets,
            )}
            viewportBoundsOutput={workshopScalarBindingValue(
              widget.mapViewportBoundsBinding,
              {},
              placedWidgets,
            )}
            onTransitionToFullMap={widget.mapTransitionToFullMapEnabled === true && resourceBinding?.projectId
              ? async ({ functionStyleValuesByLayerId, selectedTime }) => {
                  const response = await persistMapResource({
                    currentResource: null,
                    defaultFolderId: widget.mapDefaultFolderId,
                    name: typeof widget.mapDefaultResourceName === "string"
                      && widget.mapDefaultResourceName.trim()
                      ? widget.mapDefaultResourceName.trim()
                      : `${widget.canonicalName ?? widget.id} Map`,
                    projectId: resourceBinding.projectId,
                    state: workshopFullMapState(
                      workshopMapViewport(widget),
                      localMapLayers?.length
                        ? localMapLayers
                        : workshopLegacyMapTransitionLayers(
                            widget,
                            runtimeSceneObjects ?? runtimeObjects,
                          ),
                      normalizeWorkshopMapOverlayLayers(widget.mapOverlayLayers) ?? [],
                      resourceBinding.projectId,
                      functionStyleValuesByLayerId,
                      selectedTime
                    )
                  });
                  window.location.assign(savedMapResourceUrl(window.location.href, response.resource));
                }
              : undefined}
            timeline={widget.timelineEnabled === true ? {
              enabled: true,
              openByDefault: widget.openTimelineByDefault !== false,
              allowSelectedTimeChange: widget.allowSelectedTimeChange !== false,
              allowLiveModeToggle: widget.allowLiveModeToggle !== false,
              timeSettings: {
                timeZone: widget.timeZone === "utc" ? "utc" : "local",
                timeFormat: widget.timeFormat === "12-hour" || widget.timeFormat === "24-hour"
                  ? widget.timeFormat
                  : "local"
              }
            } : undefined}
            onDrawingShapesOutputChange={(value) => {
              const targetWidgetId = workshopTextWidgetIdFromBinding(
                widget.mapDrawing?.drawnShapesBinding,
              );
              if (targetWidgetId)
                onBoundTextInputValueChange(targetWidgetId, value);
            }}
            onDrawingSelectedShapeOutputChange={(value) => {
              const targetWidgetId = workshopTextWidgetIdFromBinding(
                widget.mapDrawing?.selectedShapeBinding,
              );
              if (targetWidgetId)
                onBoundTextInputValueChange(targetWidgetId, value);
            }}
            onViewportBoundsOutputChange={(value) => {
              const targetWidgetId = workshopTextWidgetIdFromBinding(
                widget.mapViewportBoundsBinding,
              );
              if (targetWidgetId)
                onBoundTextInputValueChange(targetWidgetId, value);
            }}
            onDrawnShapeChange={() =>
              onMapEvent({ trigger: "drawn_shape_change" })
            }
            onObjectSelect={onObjectListActiveSelectionChange}
            onLayerObjectSelect={(
              layerId,
              objectId,
              objectTypeId,
              additive,
            ) => {
              const layer = localMapLayers?.find(
                (candidate) => candidate.id === layerId,
              );
              const selected = layer
                ? workshopLocalMapLayerRecord(layer, objectTypeId, objectId)
                : undefined;
              if (!layer?.selectedObjectsVariableId || !selected) return;
              const next = additive
                ? layer.selectedObjectIds.has(objectId)
                  ? layer.records.filter(
                      (record) =>
                        layer.selectedObjectIds.has(record.id) &&
                        record.id !== objectId,
                    )
                  : layer.records.filter(
                      (record) =>
                        layer.selectedObjectIds.has(record.id) ||
                        record.id === objectId,
                    )
                : [selected];
              onMapObjectSetChange(
                "selected",
                next.map(workshopPlatformRecordFromRuntimeObject),
                layer.selectedObjectsVariableId,
              );
              onMapEvent({ trigger: "selected_objects_change" });
            }}
            onLayerHydratedObjectSelections={(layerId, outputs) => {
              const layer = localMapLayers?.find(
                (candidate) => candidate.id === layerId,
              );
              if (!layer?.selectedObjectsVariableId) return;
              const next = workshopApplyHydratedTileSelectionOutputs(
                layer.records,
                layer.selectedObjectIds,
                outputs,
              );
              onMapObjectSetChange(
                "selected",
                next.map(workshopPlatformRecordFromRuntimeObject),
                layer.selectedObjectsVariableId,
              );
              onMapEvent({ trigger: "selected_objects_change" });
            }}
            onLayerObjectsSelect={(layerId, records) => {
              const variableId = localMapLayers?.find(
                (candidate) => candidate.id === layerId,
              )?.selectedObjectsVariableId;
              if (!variableId) return;
              onMapObjectSetChange(
                "selected",
                records.map(workshopPlatformRecordFromRuntimeObject),
                variableId,
              );
              onMapEvent({ trigger: "selected_objects_change" });
            }}
            onLayerVisibleObjectsChange={(layerId, records) => {
              const variableId = localMapLayers?.find(
                (candidate) => candidate.id === layerId,
              )?.visibleObjectsVariableId;
              if (!variableId) return;
              onMapObjectSetChange(
                "visible",
                records.map(workshopPlatformRecordFromRuntimeObject),
                variableId,
              );
            }}
            onSourceOpen={onRuntimeSceneSourceOpen}
            onSpatialWindowChange={onRuntimeSceneSpatialWindowChange}
            sourceLineageProjectId={resourceBinding?.projectId}
          />
        )}
      </Suspense>
    );
  }

  if (
    !objectType &&
    widget.kind !== "actionForm" &&
    widget.kind !== "buttonGroup"
  ) {
    if (
      widget.kind === "objectDetail" ||
      widget.kind === "objectList" ||
      widget.kind === "pdfViewer"
    ) {
      return (
        <div className="workshop-property-list-placeholder">
          <Icon icon="warning-sign" size={32} />
          <strong>
            {i18n.t(
              widget.kind === "objectList"
                ? "workshop.widget.objectList"
                : widget.kind === "pdfViewer"
                  ? "workshop.widget.pdfViewer"
                  : "workshop.widget.objectDetail",
            )}
          </strong>
          <span>{i18n.t("workshop.propertyList.selectWidgetHint")}</span>
        </div>
      );
    }
    return (
      <p className="workshop-widget-empty">
        {i18n.t("workshop.emptyWidgetHint")}
      </p>
    );
  }

  if (widget.kind === "objectDetail") {
    const runtimeObject = runtimeObjects[0];
    if (runtimeObject) {
      const entries = Object.entries(runtimeObject.properties).slice(0, 8);
      const visible = visibleLinkTypeIds
        ? new Set(visibleLinkTypeIds)
        : undefined;
      const relationships = Object.entries(runtimeObject.links ?? {})
        .filter(([linkTypeId]) => !visible || visible.has(linkTypeId))
        .flatMap(([linkTypeId, targetIds]) =>
          targetIds.map((targetId) => ({ linkTypeId, targetId })),
        )
        .slice(0, 8);
      return (
        <div className="workshop-detail-runtime-object">
          <header>
            <Icon icon="cube" />
            <strong>{runtimeObject.title}</strong>
            {runtimeObject.runStatus ? (
              <Tag minimal>{runtimeObject.runStatus}</Tag>
            ) : null}
          </header>
          <dl>
            {entries.map(([label, value]) => (
              <span key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </span>
            ))}
          </dl>
          {relationships.length ? (
            <section
              className="workshop-detail-runtime-links"
              aria-label={i18n.t("workshop.runtimeRelationships")}
            >
              <strong>{i18n.t("workshop.runtimeRelationships")}</strong>
              {relationships.map((relationship) => (
                <span
                  key={`${relationship.linkTypeId}:${relationship.targetId}`}
                >
                  <Tag icon="flows" minimal>
                    {relationship.linkTypeId}
                  </Tag>
                  <small>{relationship.targetId}</small>
                </span>
              ))}
            </section>
          ) : null}
        </div>
      );
    }
    if (
      variable?.source === "action_output" ||
      variable?.source === "active_object"
    ) {
      return (
        <div className="workshop-property-list-empty-selection">
          <span
            className="workshop-property-list-empty-ring"
            aria-hidden="true"
          />
          <strong>{i18n.t("workshop.propertyList.noObjectSelected")}</strong>
        </div>
      );
    }
    if (!objectType) {
      return (
        <div className="workshop-property-list-placeholder">
          <Icon icon="warning-sign" size={32} />
          <strong>{i18n.t("workshop.widget.objectDetail")}</strong>
          <span>{i18n.t("workshop.propertyList.selectWidgetHint")}</span>
        </div>
      );
    }
    return (
      <dl className="workshop-detail-preview">
        <dt>{i18n.t("detail.primaryKey")}</dt>
        <dd>{objectType.primaryKey ?? i18n.t("common.notReported")}</dd>
        <dt>{i18n.t("detail.displayField")}</dt>
        <dd>{objectType.displayField ?? i18n.t("common.notReported")}</dd>
        <dt>{i18n.t("workshop.actions")}</dt>
        <dd>{i18n.number(actions.length)}</dd>
      </dl>
    );
  }

  if (widget.kind === "objectList") {
    if (!objectType) return null;
    const displayProperties = objectListDisplayProperties(widget, objectType);
    const rowHeight = Math.max(
      1,
      Math.min(12, Math.round(widget.objectListRowHeight ?? 1)),
    );
    const listStyle = {
      "--workshop-object-list-row-height": `${38 + (rowHeight - 1) * 14}px`,
    } as CSSProperties;
    const rows = runtimeObjects
      .slice(0, 4)
      .map((record) =>
        objectListRowFromRuntimeObject(
          record,
          displayProperties,
          objectType,
          i18n,
        ),
      );
    if (!rows.length) {
      return (
        <div className="workshop-property-list-empty-selection">
          <span
            className="workshop-property-list-empty-ring"
            aria-hidden="true"
          />
          <strong>{i18n.t("preview.noObjects")}</strong>
        </div>
      );
    }
    const activeRowId = activeObjectSelections[widget.id] ?? rows[0]?.id;
    return (
      <div className="workshop-object-list-preview" style={listStyle}>
        {rows.map((row) => (
          <button
            className={row.id === activeRowId ? "active" : ""}
            key={row.id}
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onObjectListActiveSelectionChange(row.id);
            }}
          >
            <span className="workshop-object-list-icon">
              <Icon icon="cube" size={12} />
            </span>
            <span>
              <strong>{row.title}</strong>
              {row.meta.map((line) => (
                <small key={line}>{line}</small>
              ))}
            </span>
          </button>
        ))}
      </div>
    );
  }

  if (widget.kind === "metricCard") {
    const value = variable?.objectSetTotal ?? runtimeObjects.length;
    const valueLabel = `${i18n.number(value || 0)}${variable?.objectSetTotalMode === "lower_bound" ? "+" : ""}`;
    return (
      <div className="workshop-metric-card-preview">
        <strong>{valueLabel}</strong>
        <span>
          {objectType
            ? objectTypeDisplayName(objectType, i18n)
            : i18n.t("workshop.widget.metricCard")}
        </span>
      </div>
    );
  }

  if (widget.kind === "buttonGroup") {
    const buttonLabel = widgetAction
      ? actionName(widgetAction)
      : i18n.t("workshop.widget.buttonGroup");
    const parameters = widgetAction
      ? actionFormVisibleParameters(widgetAction)
      : [];
    return (
      <div
        className={`workshop-button-group-preview${widgetAction ? " is-configured" : ""}`}
      >
        <button
          className="workshop-button-group-primary"
          disabled={!widgetAction}
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            if (!widgetAction) return;
            if (parameters.length) {
              setButtonGroupActionOpen(true);
              return;
            }
            onActionSubmit(
              widgetAction,
              widget.parameterDefaults ?? {},
              currentObject,
            );
          }}
        >
          <span className="workshop-button-group-primary-copy">
            <Icon icon={widgetAction ? "endorsed" : "add"} />
            <span>
              <strong>{displayActionTitle(buttonLabel)}</strong>
              <small>
                {parameters.length
                  ? parameters
                      .map((parameter) => actionParameterLabel(parameter))
                      .join(", ")
                  : i18n.t("workshop.actionForm.noParameters")}
              </small>
            </span>
          </span>
          <Icon icon="arrow-right" />
        </button>
        {!widgetAction ? (
          <Button
            disabled
            small
            icon="edit"
            title={i18n.t("common.notAvailable")}
          >
            {i18n.t("workshop.inspector.addEvent")}
          </Button>
        ) : null}
        {widgetAction && buttonGroupActionOpen ? (
          <ButtonGroupActionDialog
            action={widgetAction}
            actionFormValues={actionFormValues ?? {}}
            actionSubmitStatus={actionSubmitStatus ?? "idle"}
            resourceBinding={resourceBinding}
            widget={widget}
            onActionFormValueChange={onActionFormValueChange}
            onClose={() => setButtonGroupActionOpen(false)}
            onSubmit={(values) => {
              onActionSubmit(widgetAction, values, currentObject);
            }}
          />
        ) : null}
      </div>
    );
  }

  if (widget.kind === "filterList") {
    const properties = (objectType?.properties ?? []).slice(0, 4);
    const filters = properties.length
      ? properties.map((property, index) => ({
          id: property.id,
          label: propertyDisplayName(property, i18n),
          width: 42 + (index % 3) * 18,
          checked: index < 2,
        }))
      : [0, 1, 2, 3].map((index) => ({
          id: `filter-${index}`,
          label: `${i18n.t("workshop.widget.filterList")} ${index + 1}`,
          width: 42 + (index % 3) * 18,
          checked: index < 2,
        }));
    return (
      <div className="workshop-filter-list-preview">
        {filters.map((filter) => (
          <label key={filter.id}>
            <input checked={filter.checked} readOnly type="checkbox" />
            <span>{filter.label}</span>
            <i style={{ width: `${filter.width}%` }} />
          </label>
        ))}
      </div>
    );
  }

  if (widget.kind === "vegaChart") {
    return (
      <div className="workshop-vega-chart-preview">
        <span className="workshop-vega-preview-line" />
        <span className="workshop-vega-preview-area" />
        {[0, 1, 2, 3, 4].map((item) => (
          <i key={item} />
        ))}
      </div>
    );
  }

  if (widget.kind === "pdfViewer") {
    if (!widget.pdfViewerMediaReferencePropertyId) {
      return (
        <div className="workshop-property-list-placeholder">
          <Icon icon="warning-sign" size={32} />
          <strong>{i18n.t("workshop.widget.pdfViewer")}</strong>
          <span>{i18n.t("workshop.propertyList.selectWidgetHint")}</span>
        </div>
      );
    }
    const initialSearchWidget = widget.pdfViewerInitialSearchWidgetId
      ? (placedWidgets.find(
          (candidate) =>
            candidate.id === widget.pdfViewerInitialSearchWidgetId &&
            candidate.kind === "textInput",
        ) ?? null)
      : null;
    const hasInlineInitialSearchVariable = Boolean(
      widget.pdfViewerInitialSearchVariableName?.trim(),
    );
    if (
      widget.pdfViewerInitialSearchEnabled &&
      !initialSearchWidget &&
      !hasInlineInitialSearchVariable
    ) {
      return (
        <div className="workshop-property-list-placeholder">
          <Icon icon="warning-sign" size={32} />
          <strong>{i18n.t("workshop.widget.pdfViewer")}</strong>
          <span>{i18n.t("workshop.pdfViewer.initialSearchRequired")}</span>
        </div>
      );
    }
    const mediaProperty =
      objectType?.properties.find(
        (property) => property.id === widget.pdfViewerMediaReferencePropertyId,
      ) ?? null;
    const pdfUrl = "";
    const initialSearchTerm =
      initialSearchWidget?.textInputValue?.trim() ||
      initialSearchWidget?.textInputValueName?.trim() ||
      widget.pdfViewerInitialSearchVariableName?.trim() ||
      "";
    const initialPage = 1;
    const pdfFragment = [
      `page=${initialPage}`,
      "toolbar=0",
      "navpanes=0",
      ...(initialSearchTerm
        ? [`search=${encodeURIComponent(initialSearchTerm)}`]
        : []),
    ].join("&");
    return (
      <div className="workshop-pdf-viewer-preview is-loaded">
        <header>
          <span>
            {mediaProperty
              ? propertyDisplayName(mediaProperty, i18n)
              : i18n.t("workshop.pdfViewer.mediaReference")}
          </span>
          <Tag minimal>PDF</Tag>
        </header>
        {pdfUrl ? (
          <object
            aria-label={i18n.t("workshop.widget.pdfViewer")}
            className="workshop-pdf-viewer-document"
            data={`${pdfUrl}#${pdfFragment}`}
            type="application/pdf"
          >
            <PdfViewerFallback
              mediaProperty={
                mediaProperty
                  ? propertyDisplayName(mediaProperty, i18n)
                  : i18n.t("workshop.pdfViewer.mediaReference")
              }
            />
          </object>
        ) : (
          <PdfViewerFallback
            mediaProperty={
              mediaProperty
                ? propertyDisplayName(mediaProperty, i18n)
                : i18n.t("workshop.pdfViewer.mediaReference")
            }
          />
        )}
      </div>
    );
  }

  if (widget.kind === "actionForm") {
    const parameters = widgetAction
      ? actionFormVisibleParameters(widgetAction)
      : [];
    const layout = widget.actionFormLayout ?? "form";
    const currentValues = Object.fromEntries(
      parameters.map((parameter) => [
        parameter.id,
        actionFormParameterValue(
          parameter,
          actionFormValues,
          widget.parameterDefaults,
        ),
      ]),
    );
    const missingRequired = widgetAction
      ? actionFormHasMissingRequiredValues(widgetAction, currentValues)
      : false;
    return (
      <div
        className={`workshop-action-form-preview is-${layout}${widget.actionFormHideHeader ? " hide-header" : ""}`}
      >
        {widgetAction ? (
          <>
            {widget.actionFormHideHeader ? null : (
              <header>
                <strong>{displayActionTitle(actionName(widgetAction))}</strong>
              </header>
            )}
            <div className="workshop-action-form-fields">
              {parameters.length ? (
                layout === "table" ? (
                  <HTMLTable compact className="workshop-action-form-table">
                    <thead>
                      <tr>
                        {parameters.slice(0, 4).map((parameter) => (
                          <th key={parameter.id}>
                            {actionParameterLabel(parameter)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        {parameters.slice(0, 4).map((parameter) => (
                          <td key={parameter.id}>
                            <WorkshopActionParameterControl
                              action={widgetAction}
                              parameter={parameter}
                              resourceBinding={resourceBinding}
                              values={currentValues}
                              value={currentValues[parameter.id] ?? ""}
                              onChange={(value) =>
                                onActionFormValueChange(parameter.id, value)
                              }
                              stopPropagation
                            />
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </HTMLTable>
                ) : (
                  <WorkshopActionFormSections
                    action={widgetAction}
                    resourceBinding={resourceBinding}
                    values={currentValues}
                    onChange={onActionFormValueChange}
                  />
                )
              ) : (
                <p className="workshop-widget-empty">
                  {i18n.t("workshop.actionForm.noParameters")}
                </p>
              )}
            </div>
            <footer className="workshop-action-form-footer">
              {actionSubmitStatus === "submitted" ? (
                <span className="workshop-action-form-status is-submitted">
                  {i18n.t("workshop.actionForm.outputUpdated")}
                </span>
              ) : actionSubmitStatus === "error" ? (
                <span className="workshop-action-form-status is-error">
                  {i18n.t("workshop.actionForm.submitFailed")}
                </span>
              ) : null}
              <Button
                small
                intent="success"
                loading={actionSubmitStatus === "submitting"}
                disabled={
                  missingRequired || actionSubmitStatus === "submitting"
                }
                onClick={(event) => {
                  event.stopPropagation();
                  onActionSubmit(widgetAction, currentValues, currentObject);
                }}
              >
                {i18n.t("workshop.actionForm.submit")}
              </Button>
            </footer>
          </>
        ) : (
          <div className="workshop-action-form-placeholder">
            <Icon icon="endorsed" />
            <strong>{i18n.t("workshop.actionForm.unboundTitle")}</strong>
            <span>{i18n.t("workshop.actionForm.unboundDescription")}</span>
          </div>
        )}
      </div>
    );
  }

  if (widget.kind === "relationshipGraph") {
    return (
      <div className="workshop-graph-preview">
        <span className="workshop-graph-node primary">
          {objectType
            ? objectTypeDisplayName(objectType, i18n)
            : i18n.t("common.notAvailable")}
        </span>
        {toolboxes.slice(0, 2).map((toolbox) => (
          <span className="workshop-graph-node" key={toolbox.id}>
            {toolbox.title}
          </span>
        ))}
        {actions.slice(0, 2).map((action) => (
          <button
            key={action.id}
            onClick={() => onActionSelect(action)}
            type="button"
          >
            {actionName(action)}
          </button>
        ))}
      </div>
    );
  }

  if (widget.kind === "chartXY") {
    const values = runtimeObjects
      .flatMap((record) => Object.values(record.properties))
      .map((value) => Number(value))
      .filter((value) => Number.isFinite(value))
      .slice(0, 12);
    if (!values.length) {
      return (
        <div className="workshop-property-list-empty-selection">
          <span
            className="workshop-property-list-empty-ring"
            aria-hidden="true"
          />
          <strong>{i18n.t("preview.noObjects")}</strong>
        </div>
      );
    }
    const maximum = Math.max(...values.map((value) => Math.abs(value)), 1);
    return (
      <div className="workshop-chart-preview">
        {values.map((value, index) => (
          <span
            key={index}
            style={{
              height: Math.max(4, Math.round((Math.abs(value) / maximum) * 88)),
            }}
          />
        ))}
      </div>
    );
  }

  if (widget.kind === "actionLogTimeline") {
    return (
      <div className="workshop-property-list-empty-selection">
        <span
          className="workshop-property-list-empty-ring"
          aria-hidden="true"
        />
        <strong>{i18n.t("common.notAvailable")}</strong>
      </div>
    );
  }

  if (widget.kind === "objectTable") {
    if (!objectType) return null;
    const displayProperties = objectListDisplayProperties(
      widget,
      objectType,
    ).slice(0, 8);
    const activeRowId = activeObjectSelections[widget.id];
    return (
      <HTMLTable compact className="workshop-object-table" striped>
        <thead>
          <tr>
            {displayProperties.map((property) => (
              <th key={property.id}>{propertyDisplayName(property, i18n)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {!runtimeObjects.length ? (
            <tr>
              <td colSpan={Math.max(1, displayProperties.length)}>
                {i18n.t("preview.noObjects")}
              </td>
            </tr>
          ) : (
            runtimeObjects.slice(0, 100).map((record) => (
              <tr
                aria-selected={record.id === activeRowId}
                className={record.id === activeRowId ? "active" : ""}
                key={record.id}
                tabIndex={0}
                onClick={(event) => {
                  event.stopPropagation();
                  onObjectListActiveSelectionChange(record.id);
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  event.stopPropagation();
                  onObjectListActiveSelectionChange(record.id);
                }}
              >
                {displayProperties.map((property) => (
                  <td key={property.id}>
                    {runtimeObjectPropertyValue(
                      record,
                      property,
                      objectType,
                      i18n,
                    )}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </HTMLTable>
    );
  }

  return (
    <HTMLTable compact className="workshop-object-table" striped>
      <thead>
        <tr>
          <th>{i18n.t("analysis.propertyName")}</th>
          <th>{i18n.t("analysis.propertyType")}</th>
          <th>{i18n.t("analysis.required")}</th>
        </tr>
      </thead>
      <tbody>
        {(objectType?.properties ?? []).slice(0, 5).map((property) => (
          <tr key={property.id}>
            <td>{propertyDisplayName(property, i18n)}</td>
            <td>{property.type ?? i18n.t("common.notReported")}</td>
            <td>{i18n.bool(property.required)}</td>
          </tr>
        ))}
      </tbody>
    </HTMLTable>
  );
}

function workshopLegacyMapTransitionLayers(
  widget: PlacedWidget,
  runtimeObjects: readonly WorkshopRuntimeObject[],
): WorkshopLocalMapLayerRuntime[] {
  const recordsByObjectType = new Map<string, WorkshopRuntimeObject[]>();
  runtimeObjects.forEach((record) => {
    const records = recordsByObjectType.get(record.objectTypeId) ?? [];
    records.push(record);
    recordsByObjectType.set(record.objectTypeId, records);
  });
  return [...recordsByObjectType.entries()].map(([objectTypeId, records]) => ({
    id: `${widget.id}:objects:${objectTypeId}`,
    name: widget.canonicalName ?? widget.id,
    objectTypeId,
    inputObjectSetVariableId: widget.variableId ?? `${widget.id}:objects`,
    visible: true,
    locked: false,
    legendVisible: true,
    color: "#137cbd",
    records,
    selectedObjectIds: new Set<string>(),
    displays: [{
      id: `${widget.id}:objects:${objectTypeId}:point`,
      kind: "point" as const
    }],
    tileMembership: "unavailable" as const
  }));
}

function ButtonGroupActionDialog({
  action,
  actionFormValues,
  actionSubmitStatus,
  resourceBinding,
  widget,
  onActionFormValueChange,
  onClose,
  onSubmit,
}: {
  action: ActionType;
  actionFormValues: Record<string, string>;
  actionSubmitStatus: WorkshopActionSubmitStatus;
  resourceBinding: WorkshopResourceBinding | null;
  widget: PlacedWidget;
  onActionFormValueChange: (parameterId: string, value: string) => void;
  onClose: () => void;
  onSubmit: (values: Record<string, string>) => void;
}) {
  const i18n = useI18n();
  const parameters = actionFormVisibleParameters(action);
  const currentValues = Object.fromEntries(
    parameters.map((parameter) => [
      parameter.id,
      actionFormParameterValue(
        parameter,
        actionFormValues,
        widget.parameterDefaults,
      ),
    ]),
  );
  const missingRequired = parameters.some(
    (parameter) =>
      parameter.required && !String(currentValues[parameter.id] ?? "").trim(),
  );
  const submitting = actionSubmitStatus === "submitting";

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (missingRequired || submitting) return;
    onSubmit(currentValues);
  }

  return (
    <div
      className="workshop-button-action-dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        event.stopPropagation();
        onClose();
      }}
    >
      <form
        aria-label={actionName(action)}
        className="workshop-button-action-dialog"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={handleSubmit}
      >
        <header>
          <strong>{displayActionTitle(actionName(action))}</strong>
          <Button
            minimal
            small
            icon="cross"
            aria-label={i18n.t("common.close")}
            type="button"
            onClick={onClose}
          />
        </header>
        <div className="workshop-button-action-dialog-fields">
          {parameters.map((parameter) => (
            <label key={parameter.id}>
              <span>
                {actionParameterLabel(parameter)}
                {parameter.required ? <sup>*</sup> : null}
              </span>
              <WorkshopActionParameterControl
                action={action}
                autoFocus={parameter.id === parameters[0]?.id}
                disabled={submitting}
                multiline={isMultilineActionParameter(parameter)}
                parameter={parameter}
                resourceBinding={resourceBinding}
                values={currentValues}
                value={currentValues[parameter.id] ?? ""}
                onChange={(value) =>
                  onActionFormValueChange(parameter.id, value)
                }
              />
            </label>
          ))}
        </div>
        <footer>
          {actionSubmitStatus === "error" ? (
            <span className="workshop-button-action-dialog-status">
              {i18n.t("workshop.actionForm.submitFailed")}
            </span>
          ) : null}
          <Button small type="button" onClick={onClose}>
            {i18n.t("common.cancel")}
          </Button>
          <Button
            small
            intent="success"
            loading={submitting}
            disabled={missingRequired || submitting}
            type="submit"
          >
            {i18n.t("workshop.actionForm.submit")}
          </Button>
        </footer>
      </form>
    </div>
  );
}

type WorkshopI18n = ReturnType<typeof useI18n>;
type WorkshopObjectProperty = ObjectType["properties"][number];
type ObjectListPreviewRow = {
  id: string;
  title: string;
  meta: string[];
};

function objectListDisplayProperties(
  widget: PlacedWidget,
  objectType: ObjectType,
): WorkshopObjectProperty[] {
  const propertyById = new Map(
    objectType.properties.map((property) => [property.id, property]),
  );
  if (widget.objectListPropertyIds) {
    return widget.objectListPropertyIds
      .map((propertyId) => propertyById.get(propertyId))
      .filter((property): property is WorkshopObjectProperty =>
        Boolean(property),
      );
  }
  const primaryProperty =
    objectType.properties.find(
      (property) => property.id === objectType.displayField,
    ) ??
    objectType.properties.find(
      (property) =>
        /title|name/i.test(property.id) ||
        /title|name/i.test(property.name ?? ""),
    ) ??
    objectType.properties[0] ??
    null;
  return primaryProperty
    ? [primaryProperty]
    : objectType.properties.slice(0, 2);
}

function objectListRowFromDocumentResult(
  result: WorkshopDocumentSearchResult,
  properties: WorkshopObjectProperty[],
  i18n: WorkshopI18n,
): ObjectListPreviewRow {
  const [titleProperty, ...metaProperties] = properties;
  const title = titleProperty
    ? documentResultPropertyValue(result, titleProperty)
    : result.text;
  const meta = metaProperties
    .slice(0, 3)
    .map(
      (property) =>
        `${propertyDisplayName(property, i18n)}: ${documentResultPropertyValue(result, property)}`,
    );
  return {
    id: result.id,
    title: compactPreviewValue(title, 220),
    meta: meta.length
      ? meta
      : [
          `${result.source.fileName} - p. ${i18n.number(result.pageNumber)}`,
          `Score: ${i18n.number(result.score)}`,
        ],
  };
}

function objectListRowFromRuntimeObject(
  record: WorkshopRuntimeObject,
  properties: WorkshopObjectProperty[],
  objectType: ObjectType,
  i18n: WorkshopI18n,
): ObjectListPreviewRow {
  const [titleProperty, ...metaProperties] = properties;
  const title = titleProperty
    ? runtimeObjectPropertyValue(record, titleProperty, objectType, i18n)
    : record.title;
  const meta = metaProperties
    .slice(0, 3)
    .map(
      (property) =>
        `${propertyDisplayName(property, i18n)}: ${runtimeObjectPropertyValue(record, property, objectType, i18n)}`,
    );
  return {
    id: record.id,
    title: compactPreviewValue(title || record.title, 220),
    meta: meta.length
      ? meta
      : Object.entries(record.properties)
          .slice(0, 2)
          .map(([label, value]) => `${label}: ${value}`),
  };
}

function documentResultPropertyValue(
  result: WorkshopDocumentSearchResult,
  property: WorkshopObjectProperty,
): string {
  const propertyText = normalizedPropertyText(property);
  if (propertyText.includes("chunk number")) return String(result.chunkNumber);
  if (propertyText.includes("extracted text") || propertyText.includes(" text"))
    return result.text;
  if (propertyText.includes("embedding")) {
    return arrayNumberValue(result.metadata?.embeddingPreview)
      .map((value) => value.toFixed(3))
      .join(", ");
  }
  if (
    propertyText.includes("media item") ||
    propertyText.includes("media item rid") ||
    propertyText.includes(" rid")
  ) {
    return `ri.media.${result.sourceId}.${result.chunkNumber ?? result.id}`;
  }
  if (propertyText.includes("media reference")) return result.source.fileName;
  if (propertyText.includes("path") || propertyText.includes("url"))
    return result.source.pdfUrl ?? result.source.sourceUrl ?? "";
  if (propertyText.includes("timestamp")) return "2023";
  if (propertyText.includes("page")) return String(result.pageNumber);
  if (
    propertyText.includes("title") ||
    propertyText.includes("heading") ||
    propertyText.includes("name")
  )
    return result.heading;
  return result.text;
}

function runtimeObjectPropertyValue(
  record: WorkshopRuntimeObject,
  property: WorkshopObjectProperty,
  objectType: ObjectType,
  i18n: WorkshopI18n,
): string {
  const label = propertyDisplayName(property, i18n);
  const value =
    record.properties[property.id] ??
    (property.name ? record.properties[property.name] : undefined) ??
    record.properties[label];
  if (value !== undefined && value !== "") return value;
  if (
    property.id === objectType.displayField ||
    property.name === objectType.displayField
  )
    return record.title;
  return i18n.t("common.notReported");
}

function normalizedPropertyText(property: WorkshopObjectProperty): string {
  const label = property.label;
  const labelText =
    typeof label === "string"
      ? label
      : [label?.default, ...Object.values(label?.translations ?? {})]
          .filter(Boolean)
          .join(" ");
  return [property.id, property.name, labelText]
    .filter(Boolean)
    .join(" ")
    .replace(/[_-]+/g, " ")
    .toLocaleLowerCase();
}

function arrayNumberValue(value: unknown): number[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is number =>
          typeof item === "number" && Number.isFinite(item),
      )
    : [];
}

function compactPreviewValue(value: string, maxLength: number): string {
  return value.length > maxLength
    ? `${value.slice(0, maxLength - 3).trim()}...`
    : value;
}

function PdfViewerFallback({ mediaProperty }: { mediaProperty: string }) {
  return (
    <div className="workshop-pdf-viewer-fallback">
      <span className="workshop-pdf-viewer-page-icon">PDF</span>
      <div className="workshop-pdf-viewer-page-preview">
        <strong>{mediaProperty}</strong>
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}

function TextInputWidgetPreview({
  widget,
  onValueChange,
}: {
  widget: PlacedWidget;
  onValueChange: (value: string) => void;
}) {
  const label = widget.textInputLabel?.trim();
  const placeholder = widget.textInputPlaceholder?.trim() || "Enter text";
  const value = widget.textInputValue ?? "";
  const sharedProps = {
    placeholder,
    value,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onValueChange(event.currentTarget.value),
    onClick: (event: MouseEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      event.stopPropagation(),
    onKeyDown: (
      event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => {
      if (
        !widget.textInputSubmitOnEnter ||
        widget.textInputMultiline ||
        event.key !== "Enter"
      )
        return;
      event.currentTarget.blur();
    },
  };
  return (
    <div
      className={`workshop-text-input-preview ${widget.textInputMultiline ? "is-multiline" : ""}`}
    >
      {label ? <label>{label}</label> : null}
      {widget.textInputMultiline ? (
        <textarea {...sharedProps} rows={4} />
      ) : (
        <input {...sharedProps} />
      )}
    </div>
  );
}

function actionParameterLabel(parameter: ActionParameter): string {
  return humanizeIdentifier(parameter.label ?? parameter.id);
}

function isMultilineActionParameter(parameter: ActionParameter): boolean {
  const parameterType = String(parameter.type ?? "");
  const text = [parameter.id, parameter.label, parameter.description]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase();
  return (
    parameterType === "string" &&
    (text.includes("text") ||
      text.includes("description") ||
      text.includes("report"))
  );
}

function humanizeIdentifier(value: string): string {
  const spaced = value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
  if (!spaced) return value;
  return spaced
    .split(/\s+/)
    .map((word) => (word ? word[0].toLocaleUpperCase() + word.slice(1) : word))
    .join(" ");
}

function displayActionTitle(value: string): string {
  if (!value.trim()) return value;
  const words = value.trim().split(/\s+/);
  return words
    .map((word, index) => {
      if (!/^[a-z][a-z0-9-]*$/i.test(word)) return word;
      const lower = word.toLocaleLowerCase();
      if (
        index > 0 &&
        ["and", "or", "of", "the", "to", "for", "in"].includes(lower)
      )
        return lower;
      return lower[0].toLocaleUpperCase() + lower.slice(1);
    })
    .join(" ");
}
