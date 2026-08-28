// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { Button, Callout, Icon, Tag } from "@blueprintjs/core";
import type { PlatformObjectRecord } from "#shared/objects";
import { Fragment, useRef, useState } from "react";
import type { CSSProperties, PointerEvent } from "react";
import { useI18n } from "../../../i18n/context";
import type { ActionType, ObjectType } from "../../../shared/types";
import { templateOptions, widgetPalette } from "../workshopConfig";
import type {
  CanvasSection,
  CanvasSectionId,
  LayoutDirection,
  ObjectSetVariable,
  PlacedWidget,
  Toolbox,
  WorkshopActionFormValues,
  WorkshopActionObjectContext,
  WorkshopActionSubmitStatus,
  WorkshopMapRuntimeEvent,
  WorkshopOutputObjectSets,
  WorkshopRuntimeObjectSetMetadata,
  WorkshopTemplateId
} from "../workshopTypes";
import type { WorkshopResourceBinding } from "../model";
import { workshopVariableWithRuntimeObjectSetMetadata } from "../model/runtimeObjectSetMetadata";
import {
  workshopFPatternGridTracks,
  workshopSectionGridTrack
} from "../model/workshopSectionLayout";
import { workshopWidgetDropEdge } from "../model/workshopWidgetPlacement";
import {
  workshopRuntimeObjectsForVariable,
  workshopRuntimeSceneObjectsForVariable,
  workshopRuntimeSceneObjectTypeLabels,
  workshopRuntimeSceneSpatialBindings,
  workshopRuntimeVisibleLinkTypeIdsForVariable,
  type WorkshopExternalRuntimeObjectSet,
  type WorkshopExternalRuntimeScene,
  type WorkshopRuntimeSceneSpatialWindow
} from "../model/externalRuntimeObjectSet";
import {
  workshopMapActionParameterDefaults,
  workshopMapOverrideResourceId,
  workshopMapTemplateParameterValues,
  workshopMapTemplateRefreshKey,
  workshopScalarBindingValue
} from "../model/mapTemplateRuntime";
import { workshopLocalMapLayerRuntimes } from "../model/localMapRuntime";
import { WorkshopWidgetCard } from "./WorkshopWidgets";

export function WorkshopCanvas({
  actionFormValues,
  actionSubmitStatus,
  activeObjectSelections,
  actions,
  canvasSections,
  hideDividers,
  layoutDirection,
  objectTypes,
  objectVariables,
  outputObjectSets,
  runtimeObjectSetMetadata,
  externalRuntimeObjectSet,
  externalRuntimeScene,
  onRuntimeSceneSourceOpen,
  onRuntimeSceneSpatialWindowChange,
  placedWidgets,
  previewMode,
  resourceBinding,
  selectedSectionId,
  selectedWidgetInstanceId,
  actionsForObject,
  onActionFormValueChange,
  onActionSelect,
  onActionSubmit,
  onAddSectionAfter,
  onAddSectionBefore,
  onAddSectionInside,
  onAddWidget,
  onApplyTemplate,
  onExitPreview,
  onMoveSection,
  onMoveWidget,
  onCopySection,
  onCutSection,
  onPasteSection,
  onRemoveSection,
  onRenameSection,
  onRemoveWidget,
  onResizeWidget,
  onObjectListActiveSelectionChange,
  onMapObjectSetChange,
  onVertexObjectSetChange,
  onMapEvent,
  onSelectSection,
  onSelectWidget,
  onTextInputValueChange,
  onToggleLayout,
  canPasteSection,
  sectionTitle,
  toolboxesForObject
}: {
  actionFormValues: WorkshopActionFormValues;
  actionSubmitStatus: Record<string, WorkshopActionSubmitStatus>;
  activeObjectSelections: Record<string, string>;
  actions: ActionType[];
  canvasSections: CanvasSection[];
  hideDividers: boolean;
  layoutDirection: LayoutDirection;
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  outputObjectSets: WorkshopOutputObjectSets;
  runtimeObjectSetMetadata: WorkshopRuntimeObjectSetMetadata;
  externalRuntimeObjectSet?: WorkshopExternalRuntimeObjectSet;
  externalRuntimeScene?: WorkshopExternalRuntimeScene;
  onRuntimeSceneSourceOpen?: (source: NonNullable<WorkshopExternalRuntimeScene["sources"]>[number]) => void;
  onRuntimeSceneSpatialWindowChange?: (window: WorkshopRuntimeSceneSpatialWindow) => void;
  placedWidgets: PlacedWidget[];
  previewMode: boolean;
  resourceBinding: WorkshopResourceBinding | null;
  selectedSectionId: CanvasSectionId;
  selectedWidgetInstanceId: string | null;
  actionsForObject: (objectType: ObjectType | null) => ActionType[];
  onActionFormValueChange: (widgetId: string, parameterId: string, value: string) => void;
  onActionSelect: (action: ActionType) => void;
  onActionSubmit: (
    widget: PlacedWidget,
    action: ActionType,
    values: Record<string, string>,
    currentObject?: WorkshopActionObjectContext
  ) => void;
  onAddSectionAfter: () => void;
  onAddSectionBefore: () => void;
  onAddSectionInside: () => void;
  onAddWidget: (sectionId?: CanvasSectionId) => void | Promise<void>;
  onApplyTemplate: (templateId: WorkshopTemplateId) => void | Promise<void>;
  onExitPreview: () => void;
  onMoveSection: (direction: -1 | 1) => void;
  onMoveWidget: (
    widgetId: string,
    targetSectionId: CanvasSectionId,
    targetSlotIndex: number,
    horizontalSide?: "left" | "right",
    anchorWidgetId?: string
  ) => void;
  onCopySection: () => void;
  onCutSection: () => void;
  onPasteSection: () => void;
  onRemoveSection: () => void;
  onRenameSection: (sectionId: CanvasSectionId, title: string) => void;
  onRemoveWidget: (widgetId: string) => void;
  onResizeWidget: (
    widgetId: string,
    updates: Partial<Pick<PlacedWidget, "layoutWidthPercent" | "layoutHeight">>
  ) => void;
  onObjectListActiveSelectionChange: (widgetId: string, rowId: string, objectTypeId?: string) => void;
  onMapObjectSetChange: (
    widgetId: string,
    output: "selected" | "visible",
    records: PlatformObjectRecord[],
    variableId?: string
  ) => void;
  onVertexObjectSetChange: (
    widgetId: string,
    output: "selected" | "visible",
    records: PlatformObjectRecord[]
  ) => void;
  onMapEvent: (widgetId: string, event: WorkshopMapRuntimeEvent) => void;
  onSelectSection: (sectionId: CanvasSectionId) => void;
  onSelectWidget: (widget: PlacedWidget) => void;
  onTextInputValueChange: (widgetId: string, value: string) => void;
  onToggleLayout: () => void;
  canPasteSection: boolean;
  sectionTitle: (section: CanvasSection, index: number) => string;
  toolboxesForObject: (objectType: ObjectType | null) => Toolbox[];
}) {
  const i18n = useI18n();
  const selectedSectionIndex = canvasSections.findIndex((section) => section.id === selectedSectionId);
  const blankPage = !placedWidgets.length && !previewMode;
  const runtimeSceneObjectTypeLabels = workshopRuntimeSceneObjectTypeLabels(externalRuntimeScene);
  const failedRuntimeObjectSets = Object.entries(runtimeObjectSetMetadata)
    .filter((entry): entry is [string, { state: "error"; error: string }] => entry[1].state === "error")
    .map(([variableId, metadata]) => ({
      variableId,
      name: objectVariables.find((variable) => variable.id === variableId)?.name ?? variableId,
      error: metadata.error
    }));
  const [draggingWidgetId, setDraggingWidgetId] = useState<string | null>(null);
  const [widgetDropTarget, setWidgetDropTarget] = useState<{
    sectionId: CanvasSectionId;
    slotIndex: number;
    edge: "top" | "bottom" | "left" | "right";
    anchorWidgetId?: string;
  } | null>(null);
  const pointerWidgetDrag = useRef<{
    widgetId: string;
    pointerId: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const fPatternTracks = layoutDirection === "f_pattern"
    ? workshopFPatternGridTracks(canvasSections)
    : null;
  const pageGridStyle: CSSProperties = layoutDirection === "columns"
    ? { gridTemplateColumns: canvasSections.map((section, index) => workshopSectionGridTrack(section, index, layoutDirection)).join(" ") }
    : layoutDirection === "rows"
      ? { gridTemplateRows: canvasSections.map((section, index) => workshopSectionGridTrack(section, index, layoutDirection)).join(" ") }
      : { gridTemplateColumns: fPatternTracks?.columns, gridTemplateRows: fPatternTracks?.rows };
  const pageLayoutClass = layoutDirection === "f_pattern" ? "f-pattern" : layoutDirection;
  const endWidgetDrag = () => {
    setDraggingWidgetId(null);
    setWidgetDropTarget(null);
  };
  const widgetDropTargetAtPoint = (
    clientX: number,
    clientY: number
  ): {
    sectionId: CanvasSectionId;
    slotIndex: number;
    edge: "top" | "bottom" | "left" | "right";
    anchorWidgetId?: string;
  } | null => {
    const element = document.elementFromPoint(clientX, clientY);
    const stack = element?.closest<HTMLElement>(
      ".workshop-widget-stack, .workshop-empty-section-actions[data-workshop-section-id]"
    );
    const sectionId = stack?.dataset.workshopSectionId;
    if (!stack || !sectionId) return null;
    const cards = Array.from(stack.querySelectorAll<HTMLElement>(":scope > .workshop-widget-card"));
    const hoveredCard = element?.closest<HTMLElement>(".workshop-widget-card");
    if (hoveredCard && hoveredCard.parentElement === stack) {
      const bounds = hoveredCard.getBoundingClientRect();
      const cardIndex = cards.indexOf(hoveredCard);
      const edge = workshopWidgetDropEdge(bounds, clientX, clientY);
      if (edge === "left" || edge === "right") {
        return {
          sectionId,
          slotIndex: cardIndex + (edge === "right" ? 1 : 0),
          edge,
          anchorWidgetId: hoveredCard.dataset.widgetId
        };
      }
      return {
        sectionId,
        slotIndex: cardIndex + (edge === "bottom" ? 1 : 0),
        edge,
        anchorWidgetId: hoveredCard.dataset.widgetId
      };
    }
    const nextCardIndex = cards.findIndex((card) => {
      const bounds = card.getBoundingClientRect();
      return clientY < bounds.top + bounds.height / 2;
    });
    return {
      sectionId,
      slotIndex: nextCardIndex >= 0 ? nextCardIndex : cards.length,
      edge: nextCardIndex >= 0 ? "top" : "bottom"
    };
  };
  const beginPointerWidgetDrag = (event: PointerEvent<HTMLElement>, widgetId: string) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointerWidgetDrag.current = {
      widgetId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      moved: false
    };
  };
  const trackPointerWidgetDrag = (event: PointerEvent<HTMLElement>) => {
    const drag = pointerWidgetDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    if (!drag.moved && distance < 5) return;
    if (!drag.moved) {
      drag.moved = true;
      setDraggingWidgetId(drag.widgetId);
    }
    event.preventDefault();
    const target = widgetDropTargetAtPoint(event.clientX, event.clientY);
    setWidgetDropTarget(target);
  };
  const finishPointerWidgetDrag = (event: PointerEvent<HTMLElement>) => {
    const drag = pointerWidgetDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    const target = drag.moved
      ? widgetDropTargetAtPoint(event.clientX, event.clientY) ?? widgetDropTarget
      : null;
    if (target) {
      const horizontalSide = target.edge === "left" || target.edge === "right"
        ? target.edge
        : undefined;
      onMoveWidget(
        drag.widgetId,
        target.sectionId,
        target.slotIndex,
        horizontalSide,
        target.anchorWidgetId
      );
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    pointerWidgetDrag.current = null;
    endWidgetDrag();
  };
  const cancelPointerWidgetDrag = (event: PointerEvent<HTMLElement>) => {
    const drag = pointerWidgetDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    pointerWidgetDrag.current = null;
    endWidgetDrag();
  };
  const renderWidgetDropTarget = (sectionId: CanvasSectionId, slotIndex: number, empty = false) => {
    if (!draggingWidgetId || previewMode || !empty) return null;
    return (
      <div
        aria-label={i18n.t("workshop.dropWidgetHere")}
        className="workshop-widget-snap-target active is-empty"
        data-section-id={sectionId}
        data-slot-index={slotIndex}
      >
        <span>{i18n.t("workshop.dropWidgetHere")}</span>
      </div>
    );
  };

  return (
    <main className={`workshop-canvas ${hideDividers ? "hide-dividers" : ""}${previewMode ? " is-preview" : ""}`}>
      {previewMode ? (
        <div className="workshop-preview-bar">
          <span><Icon icon="eye-open" /> {i18n.t("workshop.previewMode")}</span>
          <Button small minimal icon="edit" onClick={onExitPreview}>{i18n.t("workshop.edit")}</Button>
        </div>
      ) : (
        <div className="workshop-canvas-toolbar">
          <div className="workshop-toolbar-group">
            <strong className="workshop-toolbar-label">{i18n.t("workshop.canvasSection")}</strong>
            <Button small icon="add" onClick={onAddSectionInside}>
              {i18n.t("workshop.addSectionInside")}
            </Button>
          </div>
          <div className="workshop-toolbar-divider" aria-hidden="true" />
          <div className="workshop-toolbar-group workshop-toolbar-group--compact">
            <span className="workshop-toolbar-label">{i18n.t("workshop.shiftSection")}</span>
            <Button small minimal icon="arrow-left" disabled={selectedSectionIndex <= 0} onClick={() => onMoveSection(-1)} aria-label={i18n.t("workshop.shiftSectionLeft")} />
            <Button small minimal icon="arrow-right" disabled={selectedSectionIndex === -1 || selectedSectionIndex >= canvasSections.length - 1} onClick={() => onMoveSection(1)} aria-label={i18n.t("workshop.shiftSectionRight")} />
          </div>
          <div className="workshop-toolbar-divider" aria-hidden="true" />
          <div className="workshop-toolbar-group">
            <span className="workshop-toolbar-label">{i18n.t("workshop.add")}</span>
            <Button small icon="panel-stats" onClick={onAddSectionBefore}>{i18n.t("pipeline.join.left")}</Button>
            <Button small icon="panel-stats" onClick={onAddSectionAfter}>{i18n.t("pipeline.join.right")}</Button>
            <Button small icon="split-columns" onClick={onAddSectionAfter}>
              {i18n.t("workshop.splitCurrentSection")}
            </Button>
          </div>
          <div className="workshop-toolbar-actions">
            <Button small minimal icon="cut" disabled={canvasSections.length <= 1} onClick={onCutSection} aria-label={i18n.t("workshop.cutSection")} title={i18n.t("workshop.cutSection")} />
            <Button small minimal icon="duplicate" onClick={onCopySection} aria-label={i18n.t("workshop.copySection")} title={i18n.t("workshop.copySection")} />
            <Button small minimal icon="clipboard" disabled={!canPasteSection} onClick={onPasteSection} aria-label={i18n.t("workshop.pasteSection")} title={i18n.t("workshop.pasteSection")} />
            <div className="workshop-toolbar-divider" aria-hidden="true" />
            <Button small minimal icon="trash" disabled={canvasSections.length <= 1} onClick={onRemoveSection} aria-label={i18n.t("workshop.removeSection")} title={i18n.t("workshop.removeSection")} />
          </div>
        </div>
      )}

      {failedRuntimeObjectSets.length ? (
        <Callout
          className="workshop-object-set-load-callout"
          icon="warning-sign"
          intent="warning"
          title={i18n.t("workshop.objectSetLoadFailedTitle")}
        >
          <p>
            {i18n.t("workshop.objectSetLoadFailedDescription", {
              count: i18n.number(failedRuntimeObjectSets.length)
            })}
          </p>
          <ul>
            {failedRuntimeObjectSets.slice(0, 4).map((failure) => (
              <li key={failure.variableId}>
                <strong>{failure.name}</strong>: {failure.error}
              </li>
            ))}
          </ul>
        </Callout>
      ) : null}

      <div className={`workshop-page ${pageLayoutClass}${blankPage ? " is-blank-page" : ""}`} style={pageGridStyle}>
        {canvasSections.map((section, sectionIndex) => {
          const sectionWidgets = placedWidgets.filter((widget) => widget.sectionId === section.id);
          const isActionFormSection = sectionWidgets.length === 1 && sectionWidgets[0]?.kind === "actionForm";
          const hasSelectedWidget = sectionWidgets.some((widget) => widget.id === selectedWidgetInstanceId);
          const isSelectedSection = !blankPage && selectedSectionId === section.id && !selectedWidgetInstanceId;
          return (
            <section
              className={`workshop-page-section${isSelectedSection ? " active" : ""}${hasSelectedWidget ? " has-selected-widget" : ""}${previewMode ? " preview" : ""}${section.hideHeader ? " hide-header" : ""}${section.headerFormat ? ` header-${section.headerFormat}` : ""}${section.borderStyle ? ` border-${section.borderStyle.replace("_", "-")}` : ""}${section.titleAlignment === "center" ? " title-center" : ""}${section.titleBold ? " title-bold" : ""}`}
              key={section.id}
              style={section.backgroundColor ? { backgroundColor: section.backgroundColor } : undefined}
            >
              {section.hideHeader ? null : (
                <header>
                  {previewMode ? (
                    <span className="workshop-section-title-text">{sectionTitle(section, sectionIndex)}</span>
                  ) : (
                    <input
                      aria-label={i18n.t("workshop.renameSection")}
                      className="workshop-section-title-input"
                      placeholder={sectionTitle({ ...section, title: undefined }, sectionIndex)}
                      title={i18n.t("workshop.renameSection")}
                      value={section.title ?? sectionTitle(section, sectionIndex)}
                      onChange={(event) => onRenameSection(section.id, event.currentTarget.value)}
                      onFocus={(event) => {
                        onSelectSection(section.id);
                        event.currentTarget.select();
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") event.currentTarget.blur();
                      }}
                    />
                  )}
                  {previewMode ? <Tag minimal>{i18n.number(sectionWidgets.length)}</Tag> : null}
                </header>
              )}
              <div className="workshop-section-body" onClick={() => {
                if (!previewMode) onSelectSection(section.id);
              }}>
                {sectionWidgets.length ? (
                  <div
                    className={`workshop-widget-stack${isActionFormSection ? " is-action-form-section" : ""}${draggingWidgetId ? " is-dragging-widget" : ""}`}
                    data-workshop-section-id={section.id}
                  >
                    {sectionWidgets.map((widget) => {
                      const persistedVariable = widget.variableId ? objectVariables.find((candidate) => candidate.id === widget.variableId) ?? null : null;
                      const variable = workshopVariableWithRuntimeObjectSetMetadata(
                        persistedVariable,
                        runtimeObjectSetMetadata
                      );
                      const objectType = variable ? objectTypes.find((candidate) => candidate.id === variable.objectTypeId) ?? null : null;
                      const widgetDefinition = widgetPalette.find((candidate) => candidate.id === widget.kind) ?? widgetPalette[0];
                      const objectActions = actionsForObject(objectType);
                      const isActionOutputWidget = widget.kind === "actionForm" || widget.kind === "buttonGroup";
                      const widgetActionsForObject = isActionOutputWidget && !objectActions.length
                        ? actions
                        : objectActions;
                      const widgetActionForCard = widget.actionId
                        ? actions.find((action) => action.id === widget.actionId) ?? null
                        : isActionOutputWidget ? null : widgetActionsForObject[0] ?? null;
                      const widgetToolboxesForObject = toolboxesForObject(objectType);
                      const runtimeObjects = workshopRuntimeObjectsForVariable(
                        variable,
                        outputObjectSets,
                        externalRuntimeObjectSet
                      );
                      const viewportAutoZoomObjects = widget.kind === "map"
                        && widget.mapViewportAutoZoom === "objectSet"
                        ? workshopRuntimeObjectsForVariable(
                            objectVariables.find((candidate) => candidate.id === widget.mapViewportAutoZoomObjectSetVariableId) ?? null,
                            outputObjectSets,
                            externalRuntimeObjectSet
                          )
                        : undefined;
                      const visibleLinkTypeIds = workshopRuntimeVisibleLinkTypeIdsForVariable(
                        variable,
                        externalRuntimeObjectSet
                      );
                      const runtimeSceneObjects = workshopRuntimeSceneObjectsForVariable(
                        variable,
                        externalRuntimeScene
                      );
                      const runtimeSceneSpatialBindings = externalRuntimeScene && widget.kind === "map"
                        ? workshopRuntimeSceneSpatialBindings(objectVariables, placedWidgets, widget)
                        : undefined;
                      const mapTemplateParameterValues = widget.kind === "map"
                        ? workshopMapTemplateParameterValues({
                            objectVariables,
                            outputObjectSets,
                            placedWidgets,
                            widget
                          })
                        : undefined;
                      const mapOverrideResourceId = widget.kind === "map"
                        ? workshopMapOverrideResourceId(widget, outputObjectSets, placedWidgets)
                        : undefined;
                      const mapActionParameterDefaults = widget.kind === "map"
                        ? workshopMapActionParameterDefaults(
                            widget,
                            outputObjectSets,
                            placedWidgets
                          )
                        : undefined;
                      const localMapLayers = widget.kind === "map"
                        && widget.mapSourceMode !== "template"
                        && widget.mapObjectLayers?.length
                        ? workshopLocalMapLayerRuntimes({
                            externalRuntimeObjectSet,
                            externalRuntimeScene,
                            objectVariables,
                            outputObjectSets,
                            runtimeObjectSetMetadata,
                            placedWidgets,
                            widget
                          })
                        : undefined;
                      const mapObjectFilterVariable = widget.kind === "map"
                        ? objectVariables.find((variable) =>
                            variable.id === widget.mapObjectSetFilterVariableId)
                        : undefined;
                      const mapObjectFilter = mapObjectFilterVariable ? {
                        objectTypeId: mapObjectFilterVariable.objectTypeId,
                        objectIds: (outputObjectSets[mapObjectFilterVariable.id] ?? [])
                          .map((record) => record.id)
                      } : undefined;
                      const mapTemplateRefreshKey = widget.kind === "map"
                        ? workshopMapTemplateRefreshKey(
                            widget,
                            objectVariables,
                            outputObjectSets,
                            placedWidgets
                          )
                        : undefined;
                      const vertexProjectId = widget.kind === "vertexGraph"
                        ? widget.vertexProjectId ?? resourceBinding?.projectId
                        : undefined;
                      const vertexResourceId = widget.kind === "vertexGraph"
                        ? workshopScalarBindingValue(
                            widget.vertexOverrideResourceBinding ?? widget.vertexResourceBinding,
                            outputObjectSets,
                            placedWidgets
                          ) || widget.vertexResourceId
                        : undefined;
                      const vertexRefreshKey = widget.kind === "vertexGraph"
                        ? workshopScalarBindingValue(
                            widget.vertexRefreshBinding,
                            outputObjectSets,
                            placedWidgets
                          )
                        : undefined;
                      return (
                        <Fragment key={widget.id}>
                          <WorkshopWidgetCard
                            active={selectedWidgetInstanceId === widget.id}
                            actionFormValues={actionFormValues[widget.id] ?? {}}
                            actionSubmitStatus={actionSubmitStatus[widget.id] ?? "idle"}
                            activeObjectSelections={activeObjectSelections}
                            actions={widgetActionsForObject}
                            dragging={draggingWidgetId === widget.id}
                            dropEdge={widgetDropTarget?.anchorWidgetId === widget.id
                              ? widgetDropTarget.edge
                              : undefined}
                            objectType={objectType}
                            objectTypes={objectTypes}
                            placedWidgets={placedWidgets}
                            resourceBinding={resourceBinding}
                            runtimeObjects={runtimeObjects}
                            viewportAutoZoomObjects={viewportAutoZoomObjects}
                            runtimeSceneObjects={runtimeSceneObjects}
                            runtimeSceneLinkDefinitions={externalRuntimeScene?.linkDefinitions}
                            runtimeMapPresentation={externalRuntimeScene?.mapPresentation}
                            mapObjectFilter={mapObjectFilter}
                            mapActionParameterDefaults={mapActionParameterDefaults}
                            localMapLayers={localMapLayers}
                            mapOverrideResourceId={mapOverrideResourceId}
                            mapTemplateParameterValues={mapTemplateParameterValues}
                            mapTemplateRefreshKey={mapTemplateRefreshKey}
                            vertexProjectId={vertexProjectId}
                            vertexResourceId={vertexResourceId}
                            vertexRefreshKey={vertexRefreshKey}
                            runtimeSceneObjectTypeLabels={runtimeSceneObjectTypeLabels}
                            runtimeSceneSpatialBindings={runtimeSceneSpatialBindings}
                            runtimeSceneSources={externalRuntimeScene?.sources}
                            runtimeSceneTemporal={externalRuntimeScene?.temporal}
                            onRuntimeSceneSourceOpen={onRuntimeSceneSourceOpen}
                            onRuntimeSceneSpatialWindowChange={onRuntimeSceneSpatialWindowChange}
                            visibleLinkTypeIds={externalRuntimeScene?.visibleLinkTypeIds ?? visibleLinkTypeIds}
                            onActionFormValueChange={(parameterId, value) => onActionFormValueChange(widget.id, parameterId, value)}
                            onActionSelect={onActionSelect}
                            onActionSubmit={(action, values, currentObject) =>
                              onActionSubmit(widget, action, values, currentObject)}
                            onPointerCancel={cancelPointerWidgetDrag}
                            onPointerDown={(event) => beginPointerWidgetDrag(event, widget.id)}
                            onPointerMove={trackPointerWidgetDrag}
                            onPointerUp={finishPointerWidgetDrag}
                            onRemove={() => onRemoveWidget(widget.id)}
                            onResize={(updates) => onResizeWidget(widget.id, updates)}
                            onObjectListActiveSelectionChange={(rowId, objectTypeId) => onObjectListActiveSelectionChange(widget.id, rowId, objectTypeId)}
                            onMapObjectSetChange={(output, records, variableId) => (
                              onMapObjectSetChange(widget.id, output, records, variableId)
                            )}
                            onVertexObjectSetChange={(output, records) => (
                              onVertexObjectSetChange(widget.id, output, records)
                            )}
                            onMapEvent={(event) => onMapEvent(widget.id, event)}
                            onSelect={() => onSelectWidget(widget)}
                            onBoundTextInputValueChange={onTextInputValueChange}
                            onTextInputValueChange={(value) => onTextInputValueChange(widget.id, value)}
                            previewMode={previewMode}
                            toolboxes={widgetToolboxesForObject}
                            variable={variable}
                            widget={widget}
                            widgetAction={widgetActionForCard}
                            widgetDefinition={widgetDefinition}
                          />
                        </Fragment>
                      );
                    })}
                    {!previewMode && !isActionFormSection ? (
                      <Button className="workshop-widget-add-inline" small icon="add" onClick={() => { void onAddWidget(section.id); }}>
                        {i18n.t("workshop.addWidget")}
                      </Button>
                    ) : null}
                  </div>
                ) : previewMode ? (
                  <div className="workshop-preview-empty">
                    <Icon icon="layout" />
                    <span>{i18n.t("workshop.previewEmpty")}</span>
                  </div>
                ) : draggingWidgetId ? (
                  <div className="workshop-empty-section-actions" data-workshop-section-id={section.id}>
                    {renderWidgetDropTarget(section.id, 0, true)}
                  </div>
                ) : (
                  <div className="workshop-empty-section-actions">
                    <Button icon="add" intent="primary" outlined onClick={() => { void onAddWidget(section.id); }}>
                      {i18n.t("workshop.addWidget")}
                    </Button>
                    <Button icon="panel-stats" outlined onClick={onToggleLayout}>
                      {i18n.t("workshop.setLayout")}
                    </Button>
                  </div>
                )}
              </div>
            </section>
          );
        })}
        {blankPage ? <WorkshopLayoutTemplateNudge onApplyTemplate={onApplyTemplate} /> : null}
      </div>

    </main>
  );
}

function WorkshopLayoutTemplateNudge({
  onApplyTemplate
}: {
  onApplyTemplate: (templateId: WorkshopTemplateId) => void | Promise<void>;
}) {
  const i18n = useI18n();
  const visibleTemplates = templateOptions.filter((template) =>
    ["details", "grid", "inbox", "overview", "settings"].includes(template.id)
  );

  return (
    <section className="workshop-template-nudge" aria-label={i18n.t("workshop.tryTemplate")}>
      <strong>{i18n.t("workshop.tryTemplate")}</strong>
      <small>{i18n.t("workshop.templateHint")}</small>
      <div>
        {visibleTemplates.map((template) => (
          <button key={template.id} type="button" onClick={() => { void onApplyTemplate(template.id); }}>
            <Icon icon={template.icon as never} />
            <span>{i18n.t(template.labelKey)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
