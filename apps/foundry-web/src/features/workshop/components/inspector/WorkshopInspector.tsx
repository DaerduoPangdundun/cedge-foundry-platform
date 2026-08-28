import { Tag } from "@blueprintjs/core";
import { useState } from "react";
import type { WorkshopPublishValidationResult } from "#shared/workshop";
import { useI18n } from "../../../../i18n/context";
import type { ActionType, ObjectType } from "../../../../shared/types";
import { statusIntent } from "../../../../shared/utils";
import type {
  CanvasSection,
  LayoutDirection,
  ObjectSetVariable,
  Page,
  PlacedWidget,
  Toolbox,
  WorkshopMapWidgetConfiguration,
  WorkshopMachineryWidgetConfiguration,
  WorkshopVertexGraphWidgetConfiguration,
  WorkshopWidgetDefinition,
} from "../../workshopTypes";
import { WorkshopPageInspector } from "./WorkshopPageInspector";
import { WorkshopSectionInspector } from "./WorkshopSectionInspector";
import { WorkshopValidationIssue } from "../WorkshopWidgets";
import {
  WorkshopWidgetInspector,
  type WorkshopInspectorTab,
} from "./WorkshopWidgetInspector";

export function WorkshopInspector({
  appTitle,
  blankPage,
  hideDividers,
  layoutDirection,
  objectTypes,
  objectVariables,
  pages,
  placedWidgets,
  projectId,
  publishValidation,
  selectedSectionHeader,
  selectedSectionFormat,
  selectedSectionTitle,
  selectedWidget,
  selectedWidgetInstance,
  widgetAction,
  widgetActions,
  widgetToolboxes,
  widgetVariable,
  onActionBindingChange,
  onAppTitleChange,
  onActionFormCustomTitleChange,
  onActionFormHideHeaderChange,
  onActionFormInvalidStateChange,
  onActionFormLayoutChange,
  onActionFormSuccessPageChange,
  onAddObjectSetVariable,
  onLayoutDirectionChange,
  onFunctionObservabilityChange,
  onMachineryChange,
  onMapChange,
  onVertexGraphChange,
  onObjectListDisplayChange,
  onPdfViewerChange,
  onOutputVariableChange,
  onParameterDefaultChange,
  onSectionFormatChange,
  onSectionHeaderChange,
  onSectionTitleChange,
  onTextInputChange,
  onToolboxSelect,
  onToggleHideDividers,
  onWidgetVariableChange,
}: {
  appTitle: string;
  blankPage: boolean;
  hideDividers: boolean;
  layoutDirection: LayoutDirection;
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  pages: Page[];
  placedWidgets: PlacedWidget[];
  projectId?: string;
  publishValidation: WorkshopPublishValidationResult | null;
  selectedSectionHeader: boolean;
  selectedSectionFormat: Pick<
    CanvasSection,
    | "headerFormat"
    | "backgroundColor"
    | "borderStyle"
    | "widthMode"
    | "widthValue"
    | "titleAlignment"
    | "titleBold"
  >;
  selectedSectionTitle: string;
  selectedWidget: WorkshopWidgetDefinition;
  selectedWidgetInstance: PlacedWidget | null;
  widgetAction: ActionType | null;
  widgetActions: ActionType[];
  widgetToolboxes: Toolbox[];
  widgetVariable: ObjectSetVariable | null;
  onActionBindingChange: (actionId: string) => void;
  onAppTitleChange: (title: string) => void;
  onActionFormCustomTitleChange: (value: boolean) => void;
  onActionFormHideHeaderChange: (value: boolean) => void;
  onActionFormInvalidStateChange: (state: "disabled" | "hidden") => void;
  onActionFormLayoutChange: (layout: "form" | "table") => void;
  onActionFormSuccessPageChange: (pageId: string) => void;
  onAddObjectSetVariable: (objectTypeId?: string) => void;
  onLayoutDirectionChange: (layoutDirection: LayoutDirection) => void;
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
  onSectionFormatChange: (
    updates: Partial<
      Pick<
        CanvasSection,
        | "headerFormat"
        | "backgroundColor"
        | "borderStyle"
        | "widthMode"
        | "widthValue"
        | "titleAlignment"
        | "titleBold"
      >
    >,
  ) => void;
  onSectionHeaderChange: (sectionHeader: boolean) => void;
  onSectionTitleChange: (title: string) => void;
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
  onToggleHideDividers: () => void;
  onWidgetVariableChange: (variableId: string) => void;
}) {
  const i18n = useI18n();
  const [tab, setTab] = useState<WorkshopInspectorTab>("setup");
  const publishValidationIssues = publishValidation?.issues.slice(0, 4) ?? [];

  return (
    <aside className="workshop-right-panel">
      {selectedWidgetInstance ? (
        <WorkshopWidgetInspector
          objectTypes={objectTypes}
          objectVariables={objectVariables}
          pages={pages}
          placedWidgets={placedWidgets}
          projectId={projectId}
          selectedSectionTitle={selectedSectionTitle}
          selectedWidget={selectedWidget}
          selectedWidgetInstance={selectedWidgetInstance}
          tab={tab}
          widgetAction={widgetAction}
          widgetActions={widgetActions}
          widgetToolboxes={widgetToolboxes}
          widgetVariable={widgetVariable}
          onActionBindingChange={onActionBindingChange}
          onActionFormCustomTitleChange={onActionFormCustomTitleChange}
          onActionFormHideHeaderChange={onActionFormHideHeaderChange}
          onActionFormInvalidStateChange={onActionFormInvalidStateChange}
          onActionFormLayoutChange={onActionFormLayoutChange}
          onActionFormSuccessPageChange={onActionFormSuccessPageChange}
          onAddObjectSetVariable={onAddObjectSetVariable}
          onFunctionObservabilityChange={onFunctionObservabilityChange}
          onMachineryChange={onMachineryChange}
          onMapChange={onMapChange}
          onVertexGraphChange={onVertexGraphChange}
          onObjectListDisplayChange={onObjectListDisplayChange}
          onPdfViewerChange={onPdfViewerChange}
          onOutputVariableChange={onOutputVariableChange}
          onParameterDefaultChange={onParameterDefaultChange}
          onTabChange={setTab}
          onTextInputChange={onTextInputChange}
          onToolboxSelect={onToolboxSelect}
          onWidgetVariableChange={onWidgetVariableChange}
        />
      ) : blankPage ? (
        <WorkshopPageInspector
          appTitle={appTitle}
          hideDividers={hideDividers}
          layoutDirection={layoutDirection}
          onAppTitleChange={onAppTitleChange}
          onLayoutDirectionChange={onLayoutDirectionChange}
          onToggleHideDividers={onToggleHideDividers}
        />
      ) : (
        <WorkshopSectionInspector
          hideDividers={hideDividers}
          layoutDirection={layoutDirection}
          sectionHeader={selectedSectionHeader}
          sectionFormat={selectedSectionFormat}
          selectedSectionTitle={selectedSectionTitle}
          onLayoutDirectionChange={onLayoutDirectionChange}
          onSectionFormatChange={onSectionFormatChange}
          onSectionHeaderChange={onSectionHeaderChange}
          onSectionTitleChange={onSectionTitleChange}
          onToggleHideDividers={onToggleHideDividers}
        />
      )}

      {publishValidation ? (
        <section
          className={`workshop-config-section workshop-validation-panel ${publishValidation.ok ? "ready" : "blocked"}`}
        >
          <h2>{i18n.t("table.validation")}</h2>
          <div className="workshop-validation-summary">
            <Tag
              intent={statusIntent(publishValidation.ok ? "success" : "error")}
              minimal
            >
              {publishValidation.ok
                ? i18n.t("status.validated")
                : i18n.t("status.blocked")}
            </Tag>
            <span>
              {i18n.t("pipeline.join.preview.errors")}:{" "}
              {i18n.number(publishValidation.summary.errors)}
            </span>
            <span>
              {i18n.t("status.warning")}:{" "}
              {i18n.number(publishValidation.summary.warnings)}
            </span>
          </div>
          <div className="workshop-validation-metrics">
            <span>
              {i18n.t("common.objectTypes", {
                count: i18n.number(publishValidation.summary.objectTypes),
              })}
            </span>
            <span>
              {i18n.t("common.actions", {
                count: i18n.number(publishValidation.summary.actions),
              })}
            </span>
            <span>
              {i18n.t("common.toolboxes", {
                count: i18n.number(publishValidation.summary.toolboxes),
              })}
            </span>
            <span>
              {i18n.t("common.tools", {
                count: i18n.number(publishValidation.summary.tools),
              })}
            </span>
          </div>
          {publishValidationIssues.length ? (
            <div className="workshop-validation-issues">
              {publishValidationIssues.map((issue) => (
                <WorkshopValidationIssue
                  issue={issue}
                  key={`${issue.field}-${issue.id ?? issue.message}`}
                />
              ))}
            </div>
          ) : null}
        </section>
      ) : null}
    </aside>
  );
}
