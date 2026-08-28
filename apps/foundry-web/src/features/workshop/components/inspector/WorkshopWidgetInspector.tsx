import { useI18n } from "../../../../i18n/context";
import type { ActionType, ObjectType } from "../../../../shared/types";
import { actionName } from "../../../../shared/action-type-model";
import { objectTypeDisplayName } from "../../../../shared/foundry-model";
import { workshopBackgroundSwatches } from "../../workshopConfig";
import type {
  ObjectSetVariable,
  Page,
  PlacedWidget,
  Toolbox,
  WorkshopMapWidgetConfiguration,
  WorkshopMachineryWidgetConfiguration,
  WorkshopVertexGraphWidgetConfiguration,
  WorkshopWidgetDefinition,
} from "../../workshopTypes";
import {
  isWorkshopActiveObjectVariable,
  isWorkshopActionOutputVariable,
  workshopActionPrimaryObjectTypeId,
} from "../../workshopScope";
import {
  ObjectSetVariablePicker,
  ObjectSetVariableSelect,
  objectPropertyDisplayName,
  objectSetVariableDisplayName,
  previewObjectPropertyStringValue,
} from "./WorkshopObjectSetVariableControls";
import { WorkshopPdfViewerSetup } from "./WorkshopPdfViewerSetup";
import { WorkshopMapWidgetSetup } from "./WorkshopMapWidgetSetup";
import { WorkshopMachineryWidgetSetup } from "./WorkshopMachineryWidgetSetup";
import { WorkshopVertexGraphWidgetSetup } from "./WorkshopVertexGraphWidgetSetup";
import {
  ActionFormSetup,
  ButtonGroupSetup,
  FunctionObservabilitySetup,
  GenericWidgetSetup,
  ObjectListSetup,
  PropertyListSetup,
  TextInputSetup,
} from "./WorkshopWidgetInspectorPanels";
import { WidgetDisplaySetup } from "./WorkshopWidgetInspectorDisplay";

export type WorkshopInspectorTab = "setup" | "display";

export function WorkshopWidgetInspector({
  objectTypes,
  objectVariables,
  pages,
  placedWidgets,
  projectId,
  selectedSectionTitle,
  selectedWidget,
  selectedWidgetInstance,
  tab,
  widgetAction,
  widgetActions,
  widgetToolboxes,
  widgetVariable,
  onActionBindingChange,
  onActionFormCustomTitleChange,
  onActionFormHideHeaderChange,
  onActionFormInvalidStateChange,
  onActionFormLayoutChange,
  onActionFormSuccessPageChange,
  onAddObjectSetVariable,
  onFunctionObservabilityChange,
  onMachineryChange,
  onMapChange,
  onVertexGraphChange,
  onObjectListDisplayChange,
  onPdfViewerChange,
  onOutputVariableChange,
  onParameterDefaultChange,
  onTabChange,
  onTextInputChange,
  onToolboxSelect,
  onWidgetVariableChange,
}: {
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  pages: Page[];
  placedWidgets: PlacedWidget[];
  projectId?: string;
  selectedSectionTitle: string;
  selectedWidget: WorkshopWidgetDefinition;
  selectedWidgetInstance: PlacedWidget;
  tab: WorkshopInspectorTab;
  widgetAction: ActionType | null;
  widgetActions: ActionType[];
  widgetToolboxes: Toolbox[];
  widgetVariable: ObjectSetVariable | null;
  onActionBindingChange: (actionId: string) => void;
  onActionFormCustomTitleChange: (value: boolean) => void;
  onActionFormHideHeaderChange: (value: boolean) => void;
  onActionFormInvalidStateChange: (state: "disabled" | "hidden") => void;
  onActionFormLayoutChange: (layout: "form" | "table") => void;
  onActionFormSuccessPageChange: (pageId: string) => void;
  onAddObjectSetVariable: (objectTypeId?: string) => void;
  onFunctionObservabilityChange: (
    updates: Partial<Pick<PlacedWidget, "functionId">>,
  ) => void;
  onMachineryChange: (
    updates: Partial<WorkshopMachineryWidgetConfiguration>,
  ) => void;
  onMapChange: (updates: Partial<WorkshopMapWidgetConfiguration>) => void;
  onVertexGraphChange: (
    updates: Partial<WorkshopVertexGraphWidgetConfiguration>,
  ) => void;
  onObjectListDisplayChange: (
    updates: Partial<
      Pick<
        PlacedWidget,
        | "objectListPropertyIds"
        | "objectListRowHeightMode"
        | "objectListRowHeight"
      >
    >,
  ) => void;
  onPdfViewerChange: (
    updates: Partial<
      Pick<
        PlacedWidget,
        | "pdfViewerMediaReferencePropertyId"
        | "pdfViewerInitialSearchEnabled"
        | "pdfViewerInitialSearchWidgetId"
        | "pdfViewerInitialSearchVariableName"
        | "pdfViewerInitialSearchObjectSetVariableId"
        | "pdfViewerInitialSearchPropertyId"
      >
    >,
  ) => void;
  onOutputVariableChange: (variableId: string) => void;
  onParameterDefaultChange: (parameterId: string, value: string) => void;
  onTabChange: (tab: WorkshopInspectorTab) => void;
  onTextInputChange: (
    updates: Partial<
      Pick<
        PlacedWidget,
        | "textInputLabel"
        | "textInputPlaceholder"
        | "textInputValueName"
        | "textInputValue"
        | "textInputMultiline"
        | "textInputSubmitOnEnter"
      >
    >,
  ) => void;
  onToolboxSelect: (toolbox: Toolbox) => void;
  onWidgetVariableChange: (variableId: string) => void;
}) {
  const i18n = useI18n();
  const isActionForm = selectedWidgetInstance.kind === "actionForm";
  const isPropertyList = selectedWidgetInstance.kind === "objectDetail";
  const isObjectList = selectedWidgetInstance.kind === "objectList";
  const isButtonGroup = selectedWidgetInstance.kind === "buttonGroup";
  const isPdfViewer = selectedWidgetInstance.kind === "pdfViewer";
  const isTextInput = selectedWidgetInstance.kind === "textInput";
  const isMap = selectedWidgetInstance.kind === "map";
  const isVertexGraph = selectedWidgetInstance.kind === "vertexGraph";
  const isFunctionObservability =
    selectedWidgetInstance.kind === "functionObservability";
  const isMachineryOverview =
    selectedWidgetInstance.kind === "machineryOverview";
  return (
    <>
      <header className="workshop-inspector-titlebar">
        <h2>{i18n.t(selectedWidget.labelKey)}</h2>
        <span>{i18n.t(selectedWidget.labelKey).toUpperCase()}</span>
      </header>

      <nav className="workshop-inspector-tabs">
        <button
          className={tab === "setup" ? "active" : ""}
          onClick={() => onTabChange("setup")}
          type="button"
        >
          {i18n.t("workshop.inspector.widgetSetup")}
        </button>
        <button
          className={tab === "display" ? "active" : ""}
          onClick={() => onTabChange("display")}
          type="button"
        >
          {i18n.t("workshop.inspector.display")}
        </button>
      </nav>

      {tab === "setup" ? (
        isMachineryOverview ? (
          <WorkshopMachineryWidgetSetup
            objectTypes={objectTypes}
            objectVariables={objectVariables}
            projectId={projectId}
            selectedWidget={selectedWidgetInstance}
            widgetVariable={widgetVariable}
            onChange={onMachineryChange}
            onWidgetVariableChange={onWidgetVariableChange}
          />
        ) : isFunctionObservability ? (
          <FunctionObservabilitySetup
            selectedWidgetInstance={selectedWidgetInstance}
            onChange={onFunctionObservabilityChange}
          />
        ) : isActionForm ? (
          <ActionFormSetup
            objectTypes={objectTypes}
            objectVariables={objectVariables}
            pages={pages}
            selectedWidgetInstance={selectedWidgetInstance}
            widgetVariable={widgetVariable}
            widgetAction={widgetAction}
            widgetActions={widgetActions}
            onAddObjectSetVariable={onAddObjectSetVariable}
            onActionBindingChange={onActionBindingChange}
            onActionFormCustomTitleChange={onActionFormCustomTitleChange}
            onActionFormHideHeaderChange={onActionFormHideHeaderChange}
            onActionFormInvalidStateChange={onActionFormInvalidStateChange}
            onActionFormLayoutChange={onActionFormLayoutChange}
            onActionFormSuccessPageChange={onActionFormSuccessPageChange}
            onOutputVariableChange={onOutputVariableChange}
            onParameterDefaultChange={onParameterDefaultChange}
            onWidgetVariableChange={onWidgetVariableChange}
          />
        ) : isPropertyList ? (
          <PropertyListSetup
            objectTypes={objectTypes}
            objectVariables={objectVariables}
            widgetVariable={widgetVariable}
            onAddObjectSetVariable={onAddObjectSetVariable}
            onWidgetVariableChange={onWidgetVariableChange}
          />
        ) : isObjectList ? (
          <ObjectListSetup
            objectTypes={objectTypes}
            objectVariables={objectVariables}
            selectedWidgetInstance={selectedWidgetInstance}
            widgetVariable={widgetVariable}
            onAddObjectSetVariable={onAddObjectSetVariable}
            onObjectListDisplayChange={onObjectListDisplayChange}
            onWidgetVariableChange={onWidgetVariableChange}
          />
        ) : isButtonGroup ? (
          <ButtonGroupSetup
            objectTypes={objectTypes}
            objectVariables={objectVariables}
            selectedWidgetInstance={selectedWidgetInstance}
            widgetVariable={widgetVariable}
            widgetAction={widgetAction}
            widgetActions={widgetActions}
            onAddObjectSetVariable={onAddObjectSetVariable}
            onActionBindingChange={onActionBindingChange}
            onActionFormInvalidStateChange={onActionFormInvalidStateChange}
            onActionFormLayoutChange={onActionFormLayoutChange}
            onOutputVariableChange={onOutputVariableChange}
            onParameterDefaultChange={onParameterDefaultChange}
            onWidgetVariableChange={onWidgetVariableChange}
          />
        ) : isPdfViewer ? (
          <WorkshopPdfViewerSetup
            objectTypes={objectTypes}
            objectVariables={objectVariables}
            placedWidgets={placedWidgets}
            selectedWidgetInstance={selectedWidgetInstance}
            widgetVariable={widgetVariable}
            onAddObjectSetVariable={onAddObjectSetVariable}
            onPdfViewerChange={onPdfViewerChange}
            onWidgetVariableChange={onWidgetVariableChange}
          />
        ) : isTextInput ? (
          <TextInputSetup
            selectedWidgetInstance={selectedWidgetInstance}
            onTextInputChange={onTextInputChange}
          />
        ) : isMap ? (
          <WorkshopMapWidgetSetup
            actions={widgetActions}
            objectTypes={objectTypes}
            objectVariables={objectVariables}
            pages={pages}
            placedWidgets={placedWidgets}
            projectId={projectId}
            selectedWidgetInstance={selectedWidgetInstance}
            widgetVariable={widgetVariable}
            onAddObjectSetVariable={onAddObjectSetVariable}
            onMapChange={onMapChange}
            onWidgetVariableChange={onWidgetVariableChange}
          />
        ) : isVertexGraph ? (
          <WorkshopVertexGraphWidgetSetup
            objectVariables={objectVariables}
            placedWidgets={placedWidgets}
            projectId={projectId}
            selectedWidgetInstance={selectedWidgetInstance}
            onChange={onVertexGraphChange}
          />
        ) : (
          <GenericWidgetSetup
            objectTypes={objectTypes}
            objectVariables={objectVariables}
            selectedSectionTitle={selectedSectionTitle}
            selectedWidget={selectedWidget}
            selectedWidgetInstance={selectedWidgetInstance}
            widgetAction={widgetAction}
            widgetActions={widgetActions}
            widgetToolboxes={widgetToolboxes}
            widgetVariable={widgetVariable}
            onActionBindingChange={onActionBindingChange}
            onToolboxSelect={onToolboxSelect}
            onWidgetVariableChange={onWidgetVariableChange}
          />
        )
      ) : (
        <WidgetDisplaySetup
          objectTypes={objectTypes}
          objectVariables={objectVariables}
          selectedSectionTitle={selectedSectionTitle}
          selectedWidgetInstance={selectedWidgetInstance}
          widgetVariable={widgetVariable}
          onObjectListDisplayChange={onObjectListDisplayChange}
          onWidgetVariableChange={onWidgetVariableChange}
        />
      )}
    </>
  );
}
