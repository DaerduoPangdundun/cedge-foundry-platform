import type { Dispatch, SetStateAction } from "react";
import type { WorkshopExternalRuntimeScene } from "../model/externalRuntimeObjectSet";
import type { PlatformObjectRecord } from "#shared/objects";
import {
  workshopMapObjectSetOutputs,
  workshopObjectSelectionOutputs,
  workshopVertexObjectSetOutputs,
} from "../model/workshopObjectRuntime";
import type {
  ObjectSetVariable,
  PlacedWidget,
  WorkshopMapWidgetConfiguration,
  WorkshopMachineryWidgetConfiguration,
  WorkshopOutputObjectSets,
  WorkshopVertexGraphWidgetConfiguration,
} from "../workshopTypes";

type TextInputUpdates = Partial<
  Pick<
    PlacedWidget,
    | "textInputLabel"
    | "textInputPlaceholder"
    | "textInputValueName"
    | "textInputValue"
    | "textInputMultiline"
    | "textInputSubmitOnEnter"
  >
>;
type ObjectListUpdates = Partial<
  Pick<
    PlacedWidget,
    "objectListPropertyIds" | "objectListRowHeightMode" | "objectListRowHeight"
  >
>;
type PdfViewerUpdates = Partial<
  Pick<
    PlacedWidget,
    | "pdfViewerMediaReferencePropertyId"
    | "pdfViewerInitialSearchEnabled"
    | "pdfViewerInitialSearchWidgetId"
    | "pdfViewerInitialSearchVariableName"
    | "pdfViewerInitialSearchObjectSetVariableId"
    | "pdfViewerInitialSearchPropertyId"
  >
>;
type FunctionObservabilityUpdates = Partial<Pick<PlacedWidget, "functionId">>;

interface WorkshopWidgetRuntimeControllerOptions {
  externalRuntimeScene?: WorkshopExternalRuntimeScene;
  objectVariables: ObjectSetVariable[];
  onRuntimeObjectFocus?: (focus: {
    objectTypeId: string;
    objectId: string;
    objectSetId?: string;
  }) => void;
  outputObjectSets: WorkshopOutputObjectSets;
  placedWidgets: PlacedWidget[];
  selectedWidgetInstanceId: string | null;
  setActiveObjectSelections: Dispatch<SetStateAction<Record<string, string>>>;
  setOutputObjectSets: Dispatch<SetStateAction<WorkshopOutputObjectSets>>;
  setPlacedWidgets: Dispatch<SetStateAction<PlacedWidget[]>>;
}

export function useWorkshopWidgetRuntimeController({
  externalRuntimeScene,
  objectVariables,
  onRuntimeObjectFocus,
  outputObjectSets,
  placedWidgets,
  selectedWidgetInstanceId,
  setActiveObjectSelections,
  setOutputObjectSets,
  setPlacedWidgets,
}: WorkshopWidgetRuntimeControllerOptions) {
  function updateTextInputWidget(widgetId: string, updates: TextInputUpdates) {
    setPlacedWidgets((widgets) =>
      widgets.map((widget) =>
        widget.id === widgetId && widget.kind === "textInput"
          ? { ...widget, ...updates }
          : widget,
      ),
    );
  }

  function updateSelectedWidgetTextInput(updates: TextInputUpdates) {
    if (selectedWidgetInstanceId)
      updateTextInputWidget(selectedWidgetInstanceId, updates);
  }

  function updateSelectedWidgetObjectListDisplay(updates: ObjectListUpdates) {
    if (!selectedWidgetInstanceId) return;
    setPlacedWidgets((widgets) =>
      widgets.map((widget) =>
        widget.id === selectedWidgetInstanceId && widget.kind === "objectList"
          ? { ...widget, ...updates }
          : widget,
      ),
    );
  }

  function updateSelectedWidgetPdfViewer(updates: PdfViewerUpdates) {
    if (!selectedWidgetInstanceId) return;
    setPlacedWidgets((widgets) =>
      widgets.map((widget) =>
        widget.id === selectedWidgetInstanceId && widget.kind === "pdfViewer"
          ? { ...widget, ...updates }
          : widget,
      ),
    );
  }

  function updateSelectedWidgetMap(
    updates: Partial<WorkshopMapWidgetConfiguration>,
  ) {
    if (!selectedWidgetInstanceId) return;
    setPlacedWidgets((widgets) =>
      widgets.map((widget) =>
        widget.id === selectedWidgetInstanceId && widget.kind === "map"
          ? { ...widget, ...updates }
          : widget,
      ),
    );
  }

  function updateSelectedWidgetMachinery(
    updates: Partial<WorkshopMachineryWidgetConfiguration>,
  ) {
    if (!selectedWidgetInstanceId) return;
    setPlacedWidgets((widgets) =>
      widgets.map((widget) =>
        widget.id === selectedWidgetInstanceId &&
        widget.kind === "machineryOverview"
          ? { ...widget, ...updates }
          : widget,
      ),
    );
  }

  function updateSelectedWidgetVertexGraph(
    updates: Partial<WorkshopVertexGraphWidgetConfiguration>,
  ) {
    if (!selectedWidgetInstanceId) return;
    setPlacedWidgets((widgets) =>
      widgets.map((widget) =>
        widget.id === selectedWidgetInstanceId && widget.kind === "vertexGraph"
          ? { ...widget, ...updates }
          : widget,
      ),
    );
  }

  function updateSelectedWidgetFunctionObservability(
    updates: FunctionObservabilityUpdates,
  ) {
    if (!selectedWidgetInstanceId) return;
    setPlacedWidgets((widgets) =>
      widgets.map((widget) =>
        widget.id === selectedWidgetInstanceId &&
        widget.kind === "functionObservability"
          ? { ...widget, ...updates }
          : widget,
      ),
    );
  }

  function updateObjectListActiveSelection(
    widgetId: string,
    rowId: string,
    objectTypeId?: string,
  ) {
    setActiveObjectSelections((current) => ({ ...current, [widgetId]: rowId }));
    const widget = placedWidgets.find((candidate) => candidate.id === widgetId);
    const variable = objectVariables.find(
      (candidate) => candidate.id === widget?.variableId,
    );
    const runtimeObjectSet = externalRuntimeScene?.objectSets.find(
      (candidate) =>
        (!objectTypeId || candidate.objectTypeId === objectTypeId) &&
        candidate.records.some((record) => record.id === rowId),
    );
    const selectedObjectTypeId =
      objectTypeId ?? runtimeObjectSet?.objectTypeId ?? variable?.objectTypeId;
    if (selectedObjectTypeId) {
      onRuntimeObjectFocus?.({
        objectTypeId: selectedObjectTypeId,
        objectId: rowId,
        objectSetId:
          runtimeObjectSet?.savedObjectSetId ?? variable?.savedObjectSetId,
      });
    }
    if (!widget?.activeVariableId) return;
    const sourceObjects = widget.variableId
      ? (outputObjectSets[widget.variableId] ?? [])
      : [];
    setOutputObjectSets((current) =>
      workshopObjectSelectionOutputs({
        current,
        objectId: rowId,
        sourceObjects,
        widget,
      }),
    );
  }

  function updateMapObjectSets(
    widgetId: string,
    output: "selected" | "visible",
    records: PlatformObjectRecord[],
    variableId?: string,
  ) {
    const widget = placedWidgets.find((candidate) => candidate.id === widgetId);
    if (
      !widget ||
      (widget.kind !== "map" && widget.kind !== "machineryOverview")
    )
      return;
    setOutputObjectSets((current) =>
      workshopMapObjectSetOutputs({
        current,
        objectVariables,
        output,
        records,
        variableId,
        widget,
      }),
    );
  }

  function updateVertexObjectSets(
    widgetId: string,
    output: "selected" | "visible",
    records: PlatformObjectRecord[],
  ) {
    const widget = placedWidgets.find((candidate) => candidate.id === widgetId);
    if (!widget || widget.kind !== "vertexGraph") return;
    setOutputObjectSets((current) =>
      workshopVertexObjectSetOutputs({
        current,
        objectVariables,
        output,
        records,
        widget,
      }),
    );
  }

  return {
    updateMapObjectSets,
    updateVertexObjectSets,
    updateObjectListActiveSelection,
    updateSelectedWidgetMap,
    updateSelectedWidgetMachinery,
    updateSelectedWidgetVertexGraph,
    updateSelectedWidgetFunctionObservability,
    updateSelectedWidgetObjectListDisplay,
    updateSelectedWidgetPdfViewer,
    updateSelectedWidgetTextInput,
    updateTextInputWidget,
  };
}
