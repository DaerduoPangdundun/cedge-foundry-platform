import { Button, Icon, Switch } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../../i18n/context";
import type { ObjectType } from "../../../../shared/types";
import type { ObjectSetVariable, PlacedWidget } from "../../workshopTypes";
import {
  ObjectSetVariablePicker,
  objectPropertyDisplayName,
  objectSetVariableDisplayName,
  previewObjectPropertyStringValue
} from "./WorkshopObjectSetVariableControls";

export function WorkshopPdfViewerSetup({
  objectTypes,
  objectVariables,
  placedWidgets,
  selectedWidgetInstance,
  widgetVariable,
  onAddObjectSetVariable,
  onPdfViewerChange,
  onWidgetVariableChange
}: {
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  placedWidgets: PlacedWidget[];
  selectedWidgetInstance: PlacedWidget;
  widgetVariable: ObjectSetVariable | null;
  onAddObjectSetVariable: (objectTypeId?: string) => void;
  onPdfViewerChange: (updates: Partial<Pick<PlacedWidget, "pdfViewerMediaReferencePropertyId" | "pdfViewerInitialSearchEnabled" | "pdfViewerInitialSearchWidgetId" | "pdfViewerInitialSearchVariableName" | "pdfViewerInitialSearchObjectSetVariableId" | "pdfViewerInitialSearchPropertyId">>) => void;
  onWidgetVariableChange: (variableId: string) => void;
}) {
  const i18n = useI18n();
  const objectType = widgetVariable
    ? objectTypes.find((candidate) => candidate.id === widgetVariable.objectTypeId) ?? null
    : null;
  const mediaProperties = objectType?.properties ?? [];
  const textInputWidgets = placedWidgets.filter((widget) => widget.kind === "textInput");
  const initialSearchEnabled = selectedWidgetInstance.pdfViewerInitialSearchEnabled ?? false;
  const inlineInitialSearchName = selectedWidgetInstance.pdfViewerInitialSearchVariableName?.trim() ?? "";
  const initialSearchSelection = selectedWidgetInstance.pdfViewerInitialSearchWidgetId
    ? `widget:${selectedWidgetInstance.pdfViewerInitialSearchWidgetId}`
    : inlineInitialSearchName
    ? "inline"
    : "";
  const selectedInitialSearchObjectSet = selectedWidgetInstance.pdfViewerInitialSearchObjectSetVariableId
    ? objectVariables.find((variable) => variable.id === selectedWidgetInstance.pdfViewerInitialSearchObjectSetVariableId) ?? null
    : null;
  const selectedInitialSearchObjectType = selectedInitialSearchObjectSet
    ? objectTypes.find((candidate) => candidate.id === selectedInitialSearchObjectSet.objectTypeId) ?? null
    : null;
  const selectedInitialSearchProperty = selectedInitialSearchObjectType?.properties.find((property) =>
    property.id === selectedWidgetInstance.pdfViewerInitialSearchPropertyId
  ) ?? null;
  const initialSearchCurrentValue = selectedInitialSearchProperty
    ? previewObjectPropertyStringValue(selectedInitialSearchProperty)
    : i18n.t("workshop.objectSetDefinition.undefined");
  const [annotationEnabled, setAnnotationEnabled] = useState(false);
  const [pageNumberEnabled, setPageNumberEnabled] = useState(false);
  const [selectedTextEnabled, setSelectedTextEnabled] = useState(false);
  const [selectedCoordinatesEnabled, setSelectedCoordinatesEnabled] = useState(false);
  const [selectedPageEnabled, setSelectedPageEnabled] = useState(false);
  const [downloadsEnabled, setDownloadsEnabled] = useState(false);

  function textInputVariableLabel(widget: PlacedWidget): string {
    const widgetIndex = placedWidgets.slice(0, placedWidgets.indexOf(widget) + 1)
      .filter((candidate) => candidate.kind === "textInput")
      .length;
    return widget.textInputValueName?.trim()
      || `${i18n.t("workshop.widget.textInput")} ${i18n.number(widgetIndex || 1)} ${i18n.t("workshop.textInput.stringValue")}`;
  }

  function pdfViewerInstanceIndex(): number {
    return placedWidgets.slice(0, placedWidgets.indexOf(selectedWidgetInstance) + 1)
      .filter((candidate) => candidate.kind === "pdfViewer")
      .length || 1;
  }

  function createInitialSearchVariable() {
    onPdfViewerChange({
      pdfViewerInitialSearchEnabled: true,
      pdfViewerInitialSearchWidgetId: undefined,
      pdfViewerInitialSearchVariableName: inlineInitialSearchName || i18n.t("workshop.pdfViewer.initialSearchVariableName", {
        count: i18n.number(pdfViewerInstanceIndex())
      }),
      pdfViewerInitialSearchObjectSetVariableId: selectedWidgetInstance.pdfViewerInitialSearchObjectSetVariableId,
      pdfViewerInitialSearchPropertyId: selectedWidgetInstance.pdfViewerInitialSearchPropertyId
    });
  }

  function updateInitialSearchSelection(value: string) {
    if (value.startsWith("widget:")) {
      onPdfViewerChange({
        pdfViewerInitialSearchWidgetId: value.slice("widget:".length),
        pdfViewerInitialSearchVariableName: undefined
      });
      return;
    }
    if (value === "inline" && inlineInitialSearchName) {
      onPdfViewerChange({
        pdfViewerInitialSearchWidgetId: undefined,
        pdfViewerInitialSearchVariableName: inlineInitialSearchName
      });
      return;
    }
    onPdfViewerChange({
      pdfViewerInitialSearchWidgetId: undefined,
      pdfViewerInitialSearchVariableName: undefined,
      pdfViewerInitialSearchObjectSetVariableId: undefined,
      pdfViewerInitialSearchPropertyId: undefined
    });
  }

  return (
    <>
      <section className="workshop-config-section workshop-pdf-viewer-help">
        <p>{i18n.t("workshop.pdfViewer.help")}</p>
        <button disabled type="button">
          <Icon icon="help" size={12} />
          <span>{i18n.t("workshop.pdfViewer.askAssist")}</span>
        </button>
      </section>
      <section className="workshop-config-section workshop-pdf-viewer-setup">
        <h3>{i18n.t("workshop.pdfViewer.inputData")}</h3>
        <label>
          <span className="workshop-inspector-field-label">{i18n.t("workshop.pdfViewer.mediaReference")}</span>
          <select disabled value="media-reference">
            <option value="media-reference">{i18n.t("workshop.pdfViewer.mediaReference")}</option>
          </select>
        </label>
        <label className="workshop-object-set-picker-field">
          <span className="workshop-inspector-field-label">
            {i18n.t("workshop.pdfViewer.objectSetSingleObject")} {!widgetVariable ? <em>{i18n.t("workshop.objectList.required")}</em> : null}
          </span>
          <ObjectSetVariablePicker
            invalidWhenEmpty
            objectTypes={objectTypes}
            objectVariables={objectVariables}
            value={widgetVariable?.id ?? ""}
            onChange={onWidgetVariableChange}
            onCreateVariable={onAddObjectSetVariable}
          />
        </label>
        <label>
          <span className="workshop-inspector-field-label">
            {i18n.t("workshop.pdfViewer.mediaReferenceProperty")} <em>{i18n.t("workshop.objectList.required")}</em>
          </span>
          {widgetVariable ? (
            <select
              value={selectedWidgetInstance.pdfViewerMediaReferencePropertyId ?? ""}
              onChange={(event) => onPdfViewerChange({ pdfViewerMediaReferencePropertyId: event.currentTarget.value || undefined })}
            >
              <option value="">{i18n.t("workshop.pdfViewer.selectMediaReferenceProperty")}</option>
              {mediaProperties.map((property) => (
                <option key={property.id} value={property.id}>{objectPropertyDisplayName(property)}</option>
              ))}
            </select>
          ) : (
            <div className="workshop-pdf-viewer-property-placeholder">
              {i18n.t("workshop.pdfViewer.selectObjectSetForProperty")}
            </div>
          )}
        </label>
        <Switch
          checked={pageNumberEnabled}
          className="workshop-inspector-switch"
          label={i18n.t("workshop.pdfViewer.customizePageNumber")}
          onChange={(event) => setPageNumberEnabled((event.target as HTMLInputElement).checked)}
        />
        <Switch
          checked={initialSearchEnabled}
          className="workshop-inspector-switch"
          label={i18n.t("workshop.pdfViewer.customizeInitialSearch")}
          onChange={(event) => {
            const checked = (event.target as HTMLInputElement).checked;
            onPdfViewerChange({
              pdfViewerInitialSearchEnabled: checked,
              ...(!checked ? {
                pdfViewerInitialSearchWidgetId: undefined,
                pdfViewerInitialSearchVariableName: undefined
              } : {})
            });
          }}
        />
        {initialSearchEnabled ? (
          <label>
            <span className="workshop-inspector-field-label">
              {i18n.t("workshop.pdfViewer.initialSearchTerm")} {!initialSearchSelection ? <em>{i18n.t("workshop.objectList.required")}</em> : null}
            </span>
            <select
              value={initialSearchSelection}
              onChange={(event) => updateInitialSearchSelection(event.currentTarget.value)}
            >
              <option value="">{i18n.t("workshop.objectSetDefinition.selectStringVariable")}</option>
              {inlineInitialSearchName ? <option value="inline">{inlineInitialSearchName}</option> : null}
              {textInputWidgets.map((widget) => (
                <option key={widget.id} value={`widget:${widget.id}`}>{textInputVariableLabel(widget)}</option>
              ))}
            </select>
            <Button small outlined icon="add" onClick={createInitialSearchVariable} type="button">
              {i18n.t("workshop.pdfViewer.newStringVariable")}
            </Button>
            {inlineInitialSearchName && initialSearchSelection === "inline" ? (
              <div className="workshop-pdf-viewer-inline-variable">
                <header>
                  <Icon icon="new-text-box" size={12} />
                  <strong>{inlineInitialSearchName}</strong>
                  <span>{i18n.t("workshop.pdfViewer.initialSearchVariableKind")}</span>
                </header>
                <label>
                  <span>{i18n.t("workshop.pdfViewer.objectSetSingleObject")}</span>
                  <select
                    value={selectedWidgetInstance.pdfViewerInitialSearchObjectSetVariableId ?? ""}
                    onChange={(event) => onPdfViewerChange({
                      pdfViewerInitialSearchObjectSetVariableId: event.currentTarget.value || undefined,
                      pdfViewerInitialSearchPropertyId: undefined
                    })}
                  >
                    <option value="">{i18n.t("workshop.pdfViewer.selectObjectSet")}</option>
                    {objectVariables.map((variable) => (
                      <option key={variable.id} value={variable.id}>
                        {objectSetVariableDisplayName(variable, objectVariables, i18n)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>{i18n.t("workshop.objectList.property")}</span>
                  <select
                    disabled={!selectedInitialSearchObjectType}
                    value={selectedWidgetInstance.pdfViewerInitialSearchPropertyId ?? ""}
                    onChange={(event) => onPdfViewerChange({ pdfViewerInitialSearchPropertyId: event.currentTarget.value || undefined })}
                  >
                    <option value="">{i18n.t("workshop.objectList.selectPropertyToSortBy")}</option>
                    {(selectedInitialSearchObjectType?.properties ?? []).map((property) => (
                      <option key={property.id} value={property.id}>{objectPropertyDisplayName(property)}</option>
                    ))}
                  </select>
                </label>
                <small>{i18n.t("workshop.objectSetDefinition.currentValue")}: {initialSearchCurrentValue}</small>
              </div>
            ) : null}
          </label>
        ) : null}
      </section>
      <section className="workshop-config-section workshop-pdf-viewer-annotation-options">
        <h3>{i18n.t("workshop.pdfViewer.annotationOptions")}</h3>
        <div className="workshop-pdf-viewer-annotation-cards">
          <button className={!annotationEnabled ? "active" : ""} type="button" onClick={() => setAnnotationEnabled(false)}>
            <strong>{i18n.t("workshop.pdfViewer.disableAnnotation")}</strong>
            <span><i /><i /><i /></span>
          </button>
          <button className={annotationEnabled ? "active" : ""} type="button" onClick={() => setAnnotationEnabled(true)}>
            <strong>{i18n.t("workshop.pdfViewer.enableAnnotation")}</strong>
            <span><i /><i /><i /></span>
          </button>
        </div>
      </section>
      <section className="workshop-config-section workshop-pdf-viewer-more-options">
        <h3>{i18n.t("workshop.pdfViewer.moreOptions")}</h3>
        <Switch checked={selectedTextEnabled} className="workshop-inspector-switch" label={i18n.t("workshop.pdfViewer.outputSelectedText")} onChange={(event) => setSelectedTextEnabled((event.target as HTMLInputElement).checked)} />
        <Switch checked={selectedCoordinatesEnabled} className="workshop-inspector-switch" label={i18n.t("workshop.pdfViewer.outputSelectedCoordinates")} onChange={(event) => setSelectedCoordinatesEnabled((event.target as HTMLInputElement).checked)} />
        <Switch checked={selectedPageEnabled} className="workshop-inspector-switch" label={i18n.t("workshop.pdfViewer.outputSelectedPageNumber")} onChange={(event) => setSelectedPageEnabled((event.target as HTMLInputElement).checked)} />
        <Switch checked={downloadsEnabled} className="workshop-inspector-switch" label={i18n.t("workshop.pdfViewer.enableDownloads")} onChange={(event) => setDownloadsEnabled((event.target as HTMLInputElement).checked)} />
      </section>
    </>
  );
}
