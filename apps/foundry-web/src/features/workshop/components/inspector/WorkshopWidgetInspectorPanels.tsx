import {
  Button,
  Callout,
  HTMLSelect,
  Icon,
  InputGroup,
  Intent,
  Switch,
} from "@blueprintjs/core";
import { useRef, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import type { ActionType, ObjectType } from "../../../../shared/types";
import { actionName } from "../../../../shared/action-type-model";
import { objectTypeDisplayName } from "../../../../shared/foundry-model";
import type {
  ObjectSetVariable,
  Page,
  PlacedWidget,
  Toolbox,
  WorkshopWidgetDefinition,
} from "../../workshopTypes";
import {
  isWorkshopActiveObjectVariable,
  workshopActionPrimaryObjectTypeId,
} from "../../workshopScope";
import {
  ObjectSetVariablePicker,
  ObjectSetVariableSelect,
  objectPropertyDisplayName,
  objectSetVariableDisplayName,
  previewObjectPropertyStringValue,
} from "./WorkshopObjectSetVariableControls";

export function FunctionObservabilitySetup({
  selectedWidgetInstance,
  onChange,
}: {
  selectedWidgetInstance: PlacedWidget;
  onChange: (updates: Partial<Pick<PlacedWidget, "functionId">>) => void;
}) {
  const i18n = useI18n();
  return (
    <section className="workshop-config-section">
      <h3>{i18n.t("workshop.inspector.widgetSetup")}</h3>
      <label>
        <span>{i18n.t("workshop.functionObservability.functionId")}</span>
        <InputGroup
          value={selectedWidgetInstance.functionId ?? ""}
          onChange={(event) =>
            onChange({ functionId: event.currentTarget.value })
          }
        />
      </label>
    </section>
  );
}
export function ButtonGroupSetup({
  objectTypes,
  objectVariables,
  selectedWidgetInstance,
  widgetVariable,
  widgetAction,
  widgetActions,
  onAddObjectSetVariable,
  onActionBindingChange,
  onActionFormInvalidStateChange,
  onActionFormLayoutChange,
  onOutputVariableChange,
  onParameterDefaultChange,
  onWidgetVariableChange,
}: {
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  selectedWidgetInstance: PlacedWidget;
  widgetVariable: ObjectSetVariable | null;
  widgetAction: ActionType | null;
  widgetActions: ActionType[];
  onAddObjectSetVariable: (objectTypeId?: string) => void;
  onActionBindingChange: (actionId: string) => void;
  onActionFormInvalidStateChange: (state: "disabled" | "hidden") => void;
  onActionFormLayoutChange: (layout: "form" | "table") => void;
  onOutputVariableChange: (variableId: string) => void;
  onParameterDefaultChange: (parameterId: string, value: string) => void;
  onWidgetVariableChange: (variableId: string) => void;
}) {
  const i18n = useI18n();
  const parameters = widgetAction?.parameters ?? [];
  const outputObjectTypeId = workshopActionPrimaryObjectTypeId(widgetAction);
  const outputObjectType = outputObjectTypeId
    ? (objectTypes.find((objectType) => objectType.id === outputObjectTypeId) ??
      null)
    : null;
  return (
    <>
      <ActionInputObjectSetControl
        objectTypes={objectTypes}
        objectVariables={objectVariables}
        variable={widgetVariable}
        onChange={onWidgetVariableChange}
        onCreateVariable={onAddObjectSetVariable}
      />
      <section className="workshop-config-section workshop-button-group-action-setup">
        <h3>{i18n.t("workshop.buttonGroup.onClick")}</h3>
        <label>
          <span>{i18n.t("workshop.buttonGroup.onClick").toUpperCase()}</span>
          <select
            value={widgetAction?.id ?? ""}
            onChange={(event) =>
              onActionBindingChange(event.currentTarget.value)
            }
          >
            <option value="">
              {i18n.t("workshop.actionForm.selectAction")}
            </option>
            {widgetActions.map((action) => (
              <option key={action.id} value={action.id}>
                {actionName(action)}
              </option>
            ))}
          </select>
        </label>
        {!widgetActions.length ? (
          <p className="workshop-config-muted">
            {i18n.t("workshop.buttonGroup.noActions")}
          </p>
        ) : null}
        {widgetAction ? (
          <div className="workshop-inspector-item-card">
            <header>
              <span>{actionName(widgetAction)}</span>
              <span className="workshop-inspector-item-actions">
                <Button
                  disabled
                  small
                  minimal
                  icon="share"
                  aria-label={i18n.t(
                    "workshop.buttonGroup.viewActionConfiguration",
                  )}
                  title={i18n.t("common.notAvailable")}
                />
                <Button
                  small
                  minimal
                  icon="cross"
                  intent="danger"
                  onClick={() => onActionBindingChange("")}
                  aria-label={i18n.t("workshop.inspector.clearAction")}
                />
              </span>
            </header>
            <dl>
              <dt>{i18n.t("workshop.buttonGroup.rules")}</dt>
              <dd>{i18n.t("workshop.buttonGroup.triggersFunction")}</dd>
              <dt>{i18n.t("workshop.buttonGroup.parameters")}</dt>
              <dd>
                {parameters.length
                  ? parameters
                      .map((parameter) => parameter.label ?? parameter.id)
                      .join(", ")
                  : i18n.t("workshop.actionForm.noParameters")}
              </dd>
              <dt>{i18n.t("workshop.buttonGroup.outputObjectType")}</dt>
              <dd>
                {outputObjectType
                  ? objectTypeDisplayName(outputObjectType, i18n)
                  : (outputObjectTypeId ?? i18n.t("common.notAvailable"))}
              </dd>
            </dl>
          </div>
        ) : (
          <Button
            small
            outlined
            icon="add"
            disabled={!widgetActions.length}
            onClick={() =>
              widgetActions[0]
                ? onActionBindingChange(widgetActions[0].id)
                : undefined
            }
          >
            {i18n.t("workshop.inspector.addEvent")}
          </Button>
        )}
      </section>
      {widgetAction ? (
        <>
          <section className="workshop-config-section">
            <h3>{i18n.t("workshop.actionForm.defaultLayout")}</h3>
            <div
              className="workshop-segmented"
              role="group"
              aria-label={i18n.t("workshop.actionForm.defaultLayout")}
            >
              <button
                className={
                  (selectedWidgetInstance.actionFormLayout ?? "form") === "form"
                    ? "active"
                    : ""
                }
                onClick={() => onActionFormLayoutChange("form")}
                type="button"
              >
                <Icon icon="form" /> {i18n.t("workshop.actionForm.form")}
              </button>
              <button
                className={
                  selectedWidgetInstance.actionFormLayout === "table"
                    ? "active"
                    : ""
                }
                onClick={() => onActionFormLayoutChange("table")}
                type="button"
              >
                <Icon icon="panel-table" />{" "}
                {i18n.t("workshop.actionForm.table")}
              </button>
            </div>
          </section>
          <section className="workshop-config-section">
            <h3>{i18n.t("workshop.actionForm.parameterDefaults")}</h3>
            <span className="workshop-config-muted">
              {i18n.t("workshop.inspector.localParameterDefaults")}
            </span>
            {parameters.length ? (
              parameters.map((parameter) => (
                <label key={parameter.id}>
                  <span>{parameter.label ?? parameter.id}</span>
                  <input
                    placeholder={parameter.type ?? i18n.t("common.notReported")}
                    value={
                      selectedWidgetInstance.parameterDefaults?.[
                        parameter.id
                      ] ?? ""
                    }
                    onChange={(event) =>
                      onParameterDefaultChange(
                        parameter.id,
                        event.currentTarget.value,
                      )
                    }
                  />
                </label>
              ))
            ) : (
              <p className="workshop-config-muted">
                {i18n.t("workshop.actionForm.noParameters")}
              </p>
            )}
          </section>
          <section className="workshop-config-section">
            <h3>{i18n.t("workshop.inspector.additionalOptions")}</h3>
            <div className="workshop-action-option-group">
              <span className="workshop-inspector-field-label">
                {i18n.t("workshop.inspector.inlineActionFormStateIfInvalid")}{" "}
                <Icon icon="info-sign" size={10} />
              </span>
              <div
                className="workshop-segmented workshop-invalid-state-segmented"
                role="group"
                aria-label={i18n.t(
                  "workshop.inspector.inlineActionFormStateIfInvalid",
                )}
              >
                <button
                  className={
                    (selectedWidgetInstance.actionFormInvalidState ??
                      "disabled") === "disabled"
                      ? "active"
                      : ""
                  }
                  onClick={() => onActionFormInvalidStateChange("disabled")}
                  type="button"
                >
                  {i18n.t("workshop.inspector.disabled")}
                </button>
                <button
                  className={
                    selectedWidgetInstance.actionFormInvalidState === "hidden"
                      ? "active"
                      : ""
                  }
                  onClick={() => onActionFormInvalidStateChange("hidden")}
                  type="button"
                >
                  {i18n.t("workshop.inspector.hidden")}
                </button>
              </div>
            </div>
            <OutputObjectSetControl
              variable={
                selectedWidgetInstance.outputVariableId
                  ? (objectVariables.find(
                      (candidate) =>
                        candidate.id ===
                        selectedWidgetInstance.outputVariableId,
                    ) ?? null)
                  : null
              }
              widget={selectedWidgetInstance}
              onClear={() => onOutputVariableChange("")}
            />
          </section>
        </>
      ) : null}
      <section className="workshop-config-section">
        <h3>{i18n.t("workshop.buttonGroup.createActionType")}</h3>
        <p className="workshop-config-muted">
          {i18n.t("workshop.buttonGroup.createActionTypeHint")}
        </p>
      </section>
    </>
  );
}

export function ActionFormSetup({
  objectTypes,
  objectVariables,
  pages,
  selectedWidgetInstance,
  widgetVariable,
  widgetAction,
  widgetActions,
  onAddObjectSetVariable,
  onActionBindingChange,
  onActionFormCustomTitleChange,
  onActionFormHideHeaderChange,
  onActionFormInvalidStateChange,
  onActionFormLayoutChange,
  onActionFormSuccessPageChange,
  onOutputVariableChange,
  onParameterDefaultChange,
  onWidgetVariableChange,
}: {
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  pages: Page[];
  selectedWidgetInstance: PlacedWidget;
  widgetVariable: ObjectSetVariable | null;
  widgetAction: ActionType | null;
  widgetActions: ActionType[];
  onAddObjectSetVariable: (objectTypeId?: string) => void;
  onActionBindingChange: (actionId: string) => void;
  onActionFormCustomTitleChange: (value: boolean) => void;
  onActionFormHideHeaderChange: (value: boolean) => void;
  onActionFormInvalidStateChange: (state: "disabled" | "hidden") => void;
  onActionFormLayoutChange: (layout: "form" | "table") => void;
  onActionFormSuccessPageChange: (pageId: string) => void;
  onOutputVariableChange: (variableId: string) => void;
  onParameterDefaultChange: (parameterId: string, value: string) => void;
  onWidgetVariableChange: (variableId: string) => void;
}) {
  const i18n = useI18n();
  return (
    <>
      <ActionInputObjectSetControl
        objectTypes={objectTypes}
        objectVariables={objectVariables}
        variable={widgetVariable}
        onChange={onWidgetVariableChange}
        onCreateVariable={onAddObjectSetVariable}
      />
      <section className="workshop-config-section workshop-action-widget-setup">
        <h3>{i18n.t("workshop.inspector.actions")}</h3>
        <div className="workshop-inspector-item-card">
          <header>
            <span>{i18n.t("workshop.inspector.item")}</span>
            <span className="workshop-inspector-item-actions">
              <Button
                small
                minimal
                icon="chevron-up"
                disabled
                aria-label={i18n.t("workshop.inspector.moveUp")}
              />
              <Button
                small
                minimal
                icon="chevron-down"
                disabled
                aria-label={i18n.t("workshop.inspector.moveDown")}
              />
              <Button
                small
                minimal
                icon="cross"
                intent="danger"
                onClick={() => onActionBindingChange("")}
                aria-label={i18n.t("workshop.inspector.clearAction")}
              />
            </span>
          </header>
          <label>
            <span>{i18n.t("workshop.actionForm.action").toUpperCase()}</span>
            <HTMLSelect
              aria-label={i18n.t("workshop.actionForm.action")}
              fill
              value={selectedWidgetInstance.actionId ?? ""}
              onChange={(event) =>
                onActionBindingChange(event.currentTarget.value)
              }
            >
              <option value="">
                {i18n.t("workshop.actionForm.selectAction")}
              </option>
              {widgetActions.map((action) => (
                <option key={action.id} value={action.id}>
                  {actionName(action)}
                </option>
              ))}
            </HTMLSelect>
          </label>
          {!widgetActions.length ? (
            <Callout intent={Intent.WARNING}>
              {i18n.t("workshop.actionForm.noActions")}
            </Callout>
          ) : null}
        </div>
        <div className="workshop-action-form-layout">
          <span>{i18n.t("workshop.actionForm.defaultLayout")}</span>
          <div
            className="workshop-segmented"
            role="group"
            aria-label={i18n.t("workshop.actionForm.defaultLayout")}
          >
            <button
              className={
                (selectedWidgetInstance.actionFormLayout ?? "form") === "form"
                  ? "active"
                  : ""
              }
              onClick={() => onActionFormLayoutChange("form")}
              type="button"
            >
              <Icon icon="form" /> {i18n.t("workshop.actionForm.form")}
            </button>
            <button
              className={
                selectedWidgetInstance.actionFormLayout === "table"
                  ? "active"
                  : ""
              }
              onClick={() => onActionFormLayoutChange("table")}
              type="button"
            >
              <Icon icon="panel-table" /> {i18n.t("workshop.actionForm.table")}
            </button>
          </div>
        </div>
      </section>

      <section className="workshop-config-section">
        <h3>{i18n.t("workshop.actionForm.parameterDefaults")}</h3>
        <span className="workshop-config-muted">
          {i18n.t("workshop.inspector.localParameterDefaults")}
        </span>
        {widgetAction && (widgetAction.parameters ?? []).length ? (
          (widgetAction.parameters ?? []).map((parameter) => (
            <label key={parameter.id}>
              <span>{parameter.label ?? parameter.id}</span>
              <input
                placeholder={parameter.type ?? i18n.t("common.notReported")}
                value={
                  selectedWidgetInstance.parameterDefaults?.[parameter.id] ?? ""
                }
                onChange={(event) =>
                  onParameterDefaultChange(
                    parameter.id,
                    event.currentTarget.value,
                  )
                }
              />
            </label>
          ))
        ) : (
          <p className="workshop-config-muted">
            {widgetAction
              ? i18n.t("workshop.actionForm.noParameters")
              : i18n.t("workshop.actionForm.unboundDescription")}
          </p>
        )}
      </section>

      <section className="workshop-config-section">
        <h3>{i18n.t("workshop.inspector.additionalOptions")}</h3>
        <Switch
          checked={selectedWidgetInstance.actionFormCustomTitle === true}
          className="workshop-inspector-switch"
          label={i18n.t("workshop.inspector.customActionTitle")}
          onChange={(event) =>
            onActionFormCustomTitleChange(
              (event.target as HTMLInputElement).checked,
            )
          }
        />
        <div className="workshop-action-option-group">
          <span className="workshop-inspector-field-label">
            {i18n.t("workshop.inspector.inlineActionFormStateIfInvalid")}{" "}
            <Icon icon="info-sign" size={10} />
          </span>
          <div
            className="workshop-segmented workshop-invalid-state-segmented"
            role="group"
            aria-label={i18n.t(
              "workshop.inspector.inlineActionFormStateIfInvalid",
            )}
          >
            <button
              className={
                (selectedWidgetInstance.actionFormInvalidState ??
                  "disabled") === "disabled"
                  ? "active"
                  : ""
              }
              onClick={() => onActionFormInvalidStateChange("disabled")}
              type="button"
            >
              {i18n.t("workshop.inspector.disabled")}
            </button>
            <button
              className={
                selectedWidgetInstance.actionFormInvalidState === "hidden"
                  ? "active"
                  : ""
              }
              onClick={() => onActionFormInvalidStateChange("hidden")}
              type="button"
            >
              {i18n.t("workshop.inspector.hidden")}
            </button>
          </div>
        </div>
        <Switch
          checked={selectedWidgetInstance.actionFormHideHeader === true}
          className="workshop-inspector-switch"
          label={i18n.t("workshop.inspector.hideHeader")}
          onChange={(event) =>
            onActionFormHideHeaderChange(
              (event.target as HTMLInputElement).checked,
            )
          }
        />
        <div className="workshop-action-submit-event">
          <span className="workshop-inspector-field-label">
            {i18n.t("workshop.inspector.onSuccessfulActionSubmitLabel")}
          </span>
          <HTMLSelect
            fill
            aria-label={i18n.t(
              "workshop.inspector.onSuccessfulActionSubmitLabel",
            )}
            value={selectedWidgetInstance.actionFormSuccessPageId ?? ""}
            onChange={(event) =>
              onActionFormSuccessPageChange(event.currentTarget.value)
            }
          >
            <option value="">{i18n.t("common.none")}</option>
            {pages.map((page) => (
              <option key={page.id} value={page.id}>
                {page.title}
              </option>
            ))}
          </HTMLSelect>
        </div>
        <OutputObjectSetControl
          variable={
            selectedWidgetInstance.outputVariableId
              ? (objectVariables.find(
                  (candidate) =>
                    candidate.id === selectedWidgetInstance.outputVariableId,
                ) ?? null)
              : null
          }
          widget={selectedWidgetInstance}
          onClear={() => onOutputVariableChange("")}
        />
      </section>
    </>
  );
}

function ActionInputObjectSetControl({
  objectTypes,
  objectVariables,
  variable,
  onChange,
  onCreateVariable,
}: {
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  variable: ObjectSetVariable | null;
  onChange: (variableId: string) => void;
  onCreateVariable: (objectTypeId?: string) => void;
}) {
  const i18n = useI18n();
  return (
    <section className="workshop-config-section">
      <label className="workshop-object-set-picker-field">
        <span className="workshop-inspector-field-label">
          {i18n.t("workshop.inspector.inputObjectSet")}{" "}
          <Icon icon="info-sign" size={10} />
        </span>
        <ObjectSetVariablePicker
          allowClear
          objectTypes={objectTypes}
          objectVariables={objectVariables}
          value={variable?.id ?? ""}
          onChange={onChange}
          onCreateVariable={onCreateVariable}
        />
      </label>
    </section>
  );
}

function OutputObjectSetControl({
  variable,
  widget,
  onClear,
}: {
  variable: ObjectSetVariable | null;
  widget: PlacedWidget;
  onClear: () => void;
}) {
  const i18n = useI18n();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailPosition, setDetailPosition] = useState<{
    top: number;
    right: number;
  } | null>(null);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const variableName =
    variable?.name ?? i18n.t("workshop.inspector.outputObjectSetMissing");
  const variableOrdinal = variable?.name.match(/\d+/)?.[0] ?? "1";
  const outputFromName = i18n.t(
    widget.kind === "buttonGroup"
      ? "workshop.buttonGroup.producerName"
      : "workshop.actionForm.producerName",
    { count: variableOrdinal },
  );
  const undefinedValue = i18n.t("workshop.inspector.undefinedValue");
  function toggleDetails() {
    if (!variable) return;
    if (detailsOpen) {
      setDetailsOpen(false);
      return;
    }
    const rect = rowRef.current?.getBoundingClientRect();
    if (rect) {
      setDetailPosition({
        top: Math.max(
          72,
          Math.min(window.innerHeight - 372, rect.bottom - 340),
        ),
        right: Math.max(12, window.innerWidth - rect.left + 12),
      });
    }
    setDetailsOpen(true);
  }
  return (
    <div className="workshop-output-object-set">
      <span className="workshop-inspector-field-label">
        {i18n.t("workshop.inspector.outputObjectSet")}
      </span>
      <div className="workshop-output-object-set-row" ref={rowRef}>
        <button
          className={`workshop-output-object-set-pill ${variable ? "" : "missing"}`}
          disabled={!variable}
          onClick={toggleDetails}
          type="button"
        >
          <span className="workshop-output-object-set-icon">
            <Icon icon="cube" size={12} />
          </span>
          <span>{variableName}</span>
        </button>
        <Button
          small
          minimal
          icon="edit"
          disabled={!variable}
          onClick={toggleDetails}
          aria-label={i18n.t("workshop.inspector.editOutputObjectSet")}
        />
        <Button
          small
          minimal
          icon="cross"
          disabled={!variable}
          onClick={onClear}
          aria-label={i18n.t("workshop.inspector.clearOutputObjectSet")}
        />
      </div>
      <span className="workshop-output-object-set-current">
        {i18n.t("workshop.inspector.currentValue")}: {undefinedValue}
      </span>
      {detailsOpen && variable ? (
        <div
          className="workshop-output-variable-detail"
          style={detailPosition ?? undefined}
        >
          <header className="workshop-output-variable-detail-header">
            <div className="workshop-output-variable-title">
              <span className="workshop-output-object-set-icon">
                <Icon icon="cube" size={12} />
              </span>
              <strong>{variable.name}</strong>
              <Button
                disabled
                small
                minimal
                icon="edit"
                aria-label={i18n.t("workshop.inspector.editOutputObjectSet")}
                title={i18n.t("common.notAvailable")}
              />
            </div>
            <div className="workshop-output-variable-toolbar">
              <Button
                disabled
                small
                minimal
                icon="folder-close"
                aria-label={i18n.t("workshop.inspector.openOutputObjectSet")}
                title={i18n.t("common.notAvailable")}
              />
              <button
                className="workshop-output-variable-static"
                disabled
                type="button"
              >
                <Icon icon="data-lineage" size={12} />
                <span>{i18n.t("workshop.inspector.staticValue")}</span>
                <Icon icon="caret-down" size={12} />
              </button>
              <Button
                disabled
                small
                minimal
                icon="link"
                aria-label={i18n.t("workshop.actionBinding")}
                title={i18n.t("common.notAvailable")}
              />
              <Button
                disabled
                small
                minimal
                icon="duplicate"
                aria-label={i18n.t("workshop.inspector.copyOutputObjectSet")}
                title={i18n.t("common.notAvailable")}
              />
              <Button
                small
                minimal
                icon="trash"
                aria-label={i18n.t("workshop.inspector.deleteOutputObjectSet")}
                onClick={() => {
                  onClear();
                  setDetailsOpen(false);
                }}
              />
            </div>
            <Button
              small
              minimal
              icon="cross"
              onClick={() => setDetailsOpen(false)}
              aria-label={i18n.t("common.close")}
            />
          </header>
          <nav>
            <span className="active">
              {i18n.t("workshop.inspector.definition")}
            </span>
            <button disabled type="button">
              {i18n.t("workshop.inspector.settings")}
            </button>
          </nav>
          <div className="workshop-output-variable-detail-grid">
            <section>
              <span>
                {i18n.t("workshop.inspector.defaultValue").toUpperCase()}
              </span>
              <div>{i18n.t("workshop.inspector.emptyObjectSet")}</div>
            </section>
            <aside>
              <span>
                {i18n.t("workshop.inspector.currentValue").toUpperCase()}
              </span>
              <div>{undefinedValue}</div>
              <span>
                {i18n.t("workshop.inspector.variableUsage").toUpperCase()}
              </span>
              <div className="workshop-output-variable-usage">
                <Icon icon="widget" />
                <span>
                  {i18n.t("workshop.inspector.widgetsUsed", { count: 1 })}
                </span>
              </div>
              <span>
                {i18n.t("workshop.inspector.outputFrom").toUpperCase()}
              </span>
              <span className="workshop-output-variable-reference">
                {outputFromName}
              </span>
            </aside>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function PropertyListSetup({
  objectTypes,
  objectVariables,
  widgetVariable,
  onAddObjectSetVariable,
  onWidgetVariableChange,
}: {
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  widgetVariable: ObjectSetVariable | null;
  onAddObjectSetVariable: (objectTypeId?: string) => void;
  onWidgetVariableChange: (variableId: string) => void;
}) {
  const i18n = useI18n();
  const bindingName = widgetVariable
    ? objectSetVariableDisplayName(widgetVariable, objectVariables, i18n)
    : "";
  return (
    <section className="workshop-config-section workshop-property-list-setup">
      <label className="workshop-object-set-picker-field">
        <span className="workshop-inspector-field-label">
          {i18n.t("workshop.inspector.inputObjectSet")}{" "}
          <Icon icon="info-sign" size={10} />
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
      <Switch
        checked={false}
        disabled
        className="workshop-inspector-switch"
        label={i18n.t("workshop.inspector.enableExplorationOnProperties")}
      />
      <Switch
        checked={false}
        disabled
        className="workshop-inspector-switch"
        label={i18n.t("workshop.inspector.enableAllInlineEdits")}
      />
      <Switch
        checked={false}
        disabled
        className="workshop-inspector-switch"
        label={i18n.t("workshop.inspector.hideNullProperties")}
      />
      {widgetVariable ? (
        <div className="workshop-property-list-binding-summary">
          <span>{i18n.t("workshop.inspector.currentBinding")}</span>
          <strong>{bindingName}</strong>
        </div>
      ) : (
        <div className="workshop-property-list-settings-placeholder">
          {i18n.t("workshop.inspector.selectObjectSetToConfigureSettings")}
        </div>
      )}
    </section>
  );
}

export function ObjectListSetup({
  objectTypes,
  objectVariables,
  selectedWidgetInstance,
  widgetVariable,
  onAddObjectSetVariable,
  onObjectListDisplayChange,
  onWidgetVariableChange,
}: {
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  selectedWidgetInstance: PlacedWidget;
  widgetVariable: ObjectSetVariable | null;
  onAddObjectSetVariable: (objectTypeId?: string) => void;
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
  onWidgetVariableChange: (variableId: string) => void;
}) {
  const i18n = useI18n();
  const bindingName = widgetVariable
    ? objectSetVariableDisplayName(widgetVariable, objectVariables, i18n)
    : "";
  const objectType = widgetVariable
    ? (objectTypes.find(
        (candidate) => candidate.id === widgetVariable.objectTypeId,
      ) ?? null)
    : null;
  const availableProperties = objectType?.properties ?? [];
  const primaryProperty =
    availableProperties.find(
      (property) => property.id === objectType?.displayField,
    ) ??
    objectType?.properties.find(
      (property) =>
        /title|name/i.test(property.id) ||
        /title|name/i.test(property.name ?? ""),
    ) ??
    objectType?.properties[0] ??
    null;
  const configuredPropertyIds =
    selectedWidgetInstance.objectListPropertyIds?.filter((propertyId) =>
      availableProperties.some((property) => property.id === propertyId),
    );
  const visiblePropertyIds =
    configuredPropertyIds ?? (primaryProperty ? [primaryProperty.id] : []);
  const unusedProperty =
    availableProperties.find(
      (property) => !visiblePropertyIds.includes(property.id),
    ) ??
    availableProperties[0] ??
    null;
  const activeObjectVariable =
    objectVariables.find(
      (variable) =>
        variable.producerWidgetId === selectedWidgetInstance.id &&
        isWorkshopActiveObjectVariable(variable),
    ) ?? null;
  const configurationGroups = [
    "workshop.objectList.propertyConfiguration",
    "workshop.objectList.sortAndReordering",
    "workshop.objectList.selection",
    "workshop.objectList.displayFormatting",
  ] as const;
  const updatePropertyId = (index: number, propertyId: string) => {
    const nextPropertyIds = visiblePropertyIds.map(
      (currentPropertyId, currentIndex) =>
        currentIndex === index ? propertyId : currentPropertyId,
    );
    onObjectListDisplayChange({ objectListPropertyIds: nextPropertyIds });
  };
  const removePropertyId = (index: number) => {
    onObjectListDisplayChange({
      objectListPropertyIds: visiblePropertyIds.filter(
        (_, currentIndex) => currentIndex !== index,
      ),
    });
  };
  const addPropertyId = () => {
    if (!unusedProperty) return;
    onObjectListDisplayChange({
      objectListPropertyIds: [...visiblePropertyIds, unusedProperty.id],
    });
  };
  return (
    <section className="workshop-config-section workshop-object-list-setup">
      <div className="workshop-object-list-input-data">
        <h3>{i18n.t("workshop.objectList.inputData")}</h3>
        <label className="workshop-object-set-picker-field">
          <span className="workshop-inspector-field-label">
            {i18n.t("workshop.objectList.objectSet")}{" "}
            {!widgetVariable ? (
              <em>{i18n.t("workshop.objectList.required")}</em>
            ) : null}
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
        {widgetVariable ? (
          <span className="workshop-object-list-binding-summary">
            {i18n.t("workshop.inspector.currentBinding")}:{" "}
            <strong>{bindingName}</strong>
          </span>
        ) : null}
      </div>
      {widgetVariable ? (
        <div className="workshop-object-list-configuration is-expanded">
          <section className="workshop-object-list-config-group">
            <div className="workshop-object-list-config-header">
              <span>{i18n.t("workshop.objectList.propertyConfiguration")}</span>
              <Icon icon="chevron-down" size={12} />
            </div>
            <div className="workshop-object-list-config-body">
              <span className="workshop-object-list-object-type">
                <Icon icon="cube" size={12} />
                {objectType
                  ? objectTypeDisplayName(objectType, i18n)
                  : bindingName}
              </span>
              <Switch
                className="workshop-inspector-switch"
                checked={false}
                disabled
                label={i18n.t("workshop.objectList.addMedia")}
              />
              <div className="workshop-object-list-property-fields">
                {visiblePropertyIds.length ? (
                  visiblePropertyIds.map((propertyId, index) => {
                    const selectedProperty =
                      availableProperties.find(
                        (property) => property.id === propertyId,
                      ) ??
                      availableProperties[0] ??
                      null;
                    return (
                      <label
                        className="workshop-object-list-property-row"
                        key={`${propertyId}-${index}`}
                      >
                        <span className="workshop-inspector-field-label">
                          {index === 0
                            ? i18n.t("workshop.objectList.properties")
                            : ""}
                        </span>
                        <span className="workshop-object-list-property-select-row">
                          <select
                            value={selectedProperty?.id ?? ""}
                            onChange={(event) =>
                              updatePropertyId(index, event.currentTarget.value)
                            }
                          >
                            {availableProperties.map((property) => (
                              <option key={property.id} value={property.id}>
                                {objectPropertyDisplayName(property)}
                              </option>
                            ))}
                          </select>
                          {visiblePropertyIds.length > 1 ? (
                            <Button
                              small
                              minimal
                              icon="trash"
                              aria-label={i18n.t(
                                "workshop.objectList.removeProperty",
                              )}
                              onClick={() => removePropertyId(index)}
                              type="button"
                            />
                          ) : null}
                        </span>
                      </label>
                    );
                  })
                ) : (
                  <label className="workshop-object-list-property-row">
                    <span className="workshop-inspector-field-label">
                      {i18n.t("workshop.objectList.properties")}
                    </span>
                    <select disabled value="">
                      <option value="">{i18n.t("common.notAvailable")}</option>
                    </select>
                  </label>
                )}
              </div>
              <Button
                small
                outlined
                icon="add"
                disabled={!unusedProperty}
                onClick={addPropertyId}
                type="button"
              >
                {i18n.t("workshop.objectList.addProperty")}
              </Button>
              <div className="workshop-object-list-property-actions">
                <button
                  type="button"
                  onClick={() =>
                    onObjectListDisplayChange({
                      objectListPropertyIds: availableProperties.map(
                        (property) => property.id,
                      ),
                    })
                  }
                >
                  {i18n.t("workshop.objectList.addAllProperties")}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onObjectListDisplayChange({ objectListPropertyIds: [] })
                  }
                >
                  {i18n.t("workshop.objectList.removeAllProperties")}
                </button>
              </div>
              <Switch
                className="workshop-inspector-switch"
                checked={false}
                disabled
                label={i18n.t("workshop.inspector.hideNullProperties")}
              />
            </div>
          </section>
          <section className="workshop-object-list-config-group">
            <div className="workshop-object-list-config-header">
              <span>{i18n.t("workshop.objectList.sortAndReordering")}</span>
              <Icon icon="chevron-down" size={12} />
            </div>
            <div className="workshop-object-list-config-body">
              <span className="workshop-inspector-field-label">
                {i18n.t("workshop.objectList.defaultSorts")}
              </span>
              <div className="workshop-object-list-sort-mode">
                <button className="active" disabled type="button">
                  {i18n.t("workshop.objectList.property")}
                </button>
                <button disabled type="button">
                  {i18n.t("workshop.objectList.functionBackedColumn")}
                </button>
              </div>
              <Button
                disabled
                small
                outlined
                rightIcon="caret-down"
                type="button"
              >
                {i18n.t("workshop.objectList.selectPropertyToSortBy")}
              </Button>
              <Switch
                className="workshop-inspector-switch"
                checked={false}
                disabled
                label={i18n.t("workshop.objectList.enableUserSorting")}
              />
              <Switch
                className="workshop-inspector-switch"
                checked={false}
                disabled
                label={i18n.t("workshop.objectList.enableReordering")}
              />
            </div>
          </section>
          <section className="workshop-object-list-config-group">
            <div className="workshop-object-list-config-header">
              <span>{i18n.t("workshop.objectList.selection")}</span>
              <Icon icon="chevron-down" size={12} />
            </div>
            <div className="workshop-object-list-config-body">
              <Switch
                className="workshop-inspector-switch"
                checked
                disabled
                label={i18n.t("workshop.objectList.enableActiveSelection")}
              />
              <label className="workshop-object-list-property-row">
                <span className="workshop-inspector-field-label">
                  {i18n.t("workshop.inspector.activeObject")}
                </span>
                <div className="workshop-object-list-active-object">
                  <span>
                    {activeObjectVariable
                      ? objectSetVariableDisplayName(
                          activeObjectVariable,
                          objectVariables,
                          i18n,
                        )
                      : i18n.t("common.notAvailable")}
                  </span>
                  <Icon icon="edit" size={12} />
                </div>
              </label>
            </div>
          </section>
          <button
            className="workshop-object-list-config-header is-collapsed"
            disabled
            type="button"
          >
            <span>{i18n.t("workshop.objectList.displayFormatting")}</span>
            <Icon icon="chevron-right" size={12} />
          </button>
        </div>
      ) : (
        <div className="workshop-object-list-configuration">
          {configurationGroups.map((labelKey) => (
            <button
              className="workshop-object-list-config-header"
              disabled
              key={labelKey}
              type="button"
            >
              <span>{i18n.t(labelKey)}</span>
              <Icon icon="chevron-right" size={12} />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function TextInputSetup({
  selectedWidgetInstance,
  onTextInputChange,
}: {
  selectedWidgetInstance: PlacedWidget;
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
}) {
  const i18n = useI18n();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailPosition, setDetailPosition] = useState<{
    top: number;
    right: number;
  } | null>(null);
  const valueRowRef = useRef<HTMLDivElement | null>(null);
  const currentValue = selectedWidgetInstance.textInputValue ?? "";
  const valueName =
    selectedWidgetInstance.textInputValueName?.trim() ||
    `${selectedWidgetInstance.textInputLabel?.trim() || i18n.t("workshop.widget.textInput")} ${i18n.t("workshop.textInput.stringValue")}`;
  function toggleDetails() {
    if (detailsOpen) {
      setDetailsOpen(false);
      return;
    }
    const rect = valueRowRef.current?.getBoundingClientRect();
    if (rect) {
      setDetailPosition({
        top: Math.max(
          72,
          Math.min(window.innerHeight - 372, rect.bottom - 150),
        ),
        right: Math.max(12, window.innerWidth - rect.left + 12),
      });
    }
    setDetailsOpen(true);
  }
  return (
    <section className="workshop-config-section workshop-text-input-setup">
      <label>
        <span>{i18n.t("workshop.textInput.label").toUpperCase()}</span>
        <input
          value={selectedWidgetInstance.textInputLabel ?? ""}
          onChange={(event) =>
            onTextInputChange({
              textInputLabel: event.currentTarget.value || undefined,
            })
          }
        />
      </label>
      <label>
        <span>{i18n.t("workshop.textInput.stringValue").toUpperCase()}</span>
        <div className="workshop-text-input-value-row" ref={valueRowRef}>
          <button
            className="workshop-text-input-value-pill"
            type="button"
            onClick={toggleDetails}
          >
            {valueName}
          </button>
          <Button
            small
            minimal
            icon="edit"
            aria-label={i18n.t("workshop.textInput.editValue")}
            onClick={toggleDetails}
          />
          <Button
            small
            minimal
            icon="cross"
            aria-label={i18n.t("workshop.textInput.clearValue")}
            onClick={() => onTextInputChange({ textInputValue: undefined })}
          />
        </div>
        <small>
          {i18n.t("workshop.inspector.currentValue")}:{" "}
          {currentValue || i18n.t("workshop.inspector.undefinedValue")}
        </small>
      </label>
      <label>
        <span>{i18n.t("workshop.textInput.placeholder").toUpperCase()}</span>
        <input
          value={selectedWidgetInstance.textInputPlaceholder ?? ""}
          onChange={(event) =>
            onTextInputChange({
              textInputPlaceholder: event.currentTarget.value || undefined,
            })
          }
        />
      </label>
      <div className="workshop-action-form-layout">
        <span>{i18n.t("workshop.textInput.height").toUpperCase()}</span>
        <div
          className="workshop-segmented"
          role="group"
          aria-label={i18n.t("workshop.textInput.height")}
        >
          <button
            className={
              selectedWidgetInstance.textInputMultiline ? "" : "active"
            }
            onClick={() => onTextInputChange({ textInputMultiline: undefined })}
            type="button"
          >
            {i18n.t("workshop.textInput.singleLine")}
          </button>
          <button
            className={
              selectedWidgetInstance.textInputMultiline ? "active" : ""
            }
            onClick={() => onTextInputChange({ textInputMultiline: true })}
            type="button"
          >
            {i18n.t("workshop.textInput.textArea")}
          </button>
        </div>
      </div>
      <Switch
        checked={selectedWidgetInstance.textInputSubmitOnEnter === true}
        className="workshop-inspector-switch"
        label={i18n.t("workshop.textInput.eventOnEnter")}
        onChange={(event) =>
          onTextInputChange({
            textInputSubmitOnEnter:
              (event.target as HTMLInputElement).checked || undefined,
          })
        }
      />
      {detailsOpen ? (
        <div
          className="workshop-text-input-variable-detail"
          style={detailPosition ?? undefined}
        >
          <header className="workshop-output-variable-detail-header">
            <div className="workshop-output-variable-title">
              <span className="workshop-output-object-set-icon">
                <Icon icon="new-text-box" size={12} />
              </span>
              <input
                aria-label={i18n.t("workshop.textInput.valueName")}
                value={valueName}
                onChange={(event) =>
                  onTextInputChange({
                    textInputValueName: event.currentTarget.value || undefined,
                  })
                }
              />
            </div>
            <div className="workshop-output-variable-toolbar">
              <button
                className="workshop-output-variable-static"
                disabled
                type="button"
              >
                <Icon icon="data-lineage" size={12} />
                <span>{i18n.t("workshop.inspector.staticValue")}</span>
                <Icon icon="caret-down" size={12} />
              </button>
              <Button
                disabled
                small
                minimal
                icon="duplicate"
                aria-label={i18n.t("workshop.inspector.copyOutputObjectSet")}
                title={i18n.t("common.notAvailable")}
              />
              <Button
                small
                minimal
                icon="trash"
                aria-label={i18n.t("workshop.textInput.clearValue")}
                onClick={() => onTextInputChange({ textInputValue: undefined })}
              />
            </div>
            <Button
              small
              minimal
              icon="cross"
              onClick={() => setDetailsOpen(false)}
              aria-label={i18n.t("common.close")}
            />
          </header>
          <nav>
            <span className="active">
              {i18n.t("workshop.inspector.definition")}
            </span>
            <button disabled type="button">
              {i18n.t("workshop.inspector.settings")}
            </button>
          </nav>
          <div className="workshop-text-input-variable-detail-grid">
            <section>
              <span>
                {i18n.t("workshop.inspector.defaultValue").toUpperCase()}
              </span>
              <textarea
                placeholder={i18n.t("workshop.textInput.enterString")}
                value={currentValue}
                onChange={(event) =>
                  onTextInputChange({
                    textInputValue: event.currentTarget.value || undefined,
                  })
                }
              />
            </section>
            <aside>
              <span>
                {i18n.t("workshop.inspector.currentValue").toUpperCase()}
              </span>
              <div>
                {currentValue || i18n.t("workshop.inspector.undefinedValue")}
              </div>
              <button disabled type="button">
                {i18n.t("workshop.textInput.setCurrentAsDefault")}
              </button>
              <span>
                {i18n.t("workshop.inspector.variableUsage").toUpperCase()}
              </span>
              <div className="workshop-output-variable-usage">
                <Icon icon="widget" />
                <span>
                  {i18n.t("workshop.inspector.widgetsUsed", { count: 1 })}
                </span>
              </div>
              <span>
                {i18n.t("workshop.inspector.outputFrom").toUpperCase()}
              </span>
              <span className="workshop-output-variable-reference">
                {valueName}
              </span>
            </aside>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export function GenericWidgetSetup({
  objectTypes,
  objectVariables,
  selectedSectionTitle,
  selectedWidget,
  selectedWidgetInstance,
  widgetAction,
  widgetActions,
  widgetToolboxes,
  widgetVariable,
  onActionBindingChange,
  onToolboxSelect,
  onWidgetVariableChange,
}: {
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  selectedSectionTitle: string;
  selectedWidget: WorkshopWidgetDefinition;
  selectedWidgetInstance: PlacedWidget;
  widgetAction: ActionType | null;
  widgetActions: ActionType[];
  widgetToolboxes: Toolbox[];
  widgetVariable: ObjectSetVariable | null;
  onActionBindingChange: (actionId: string) => void;
  onToolboxSelect: (toolbox: Toolbox) => void;
  onWidgetVariableChange: (variableId: string) => void;
}) {
  const i18n = useI18n();
  const selectableWidgetActions =
    widgetAction &&
    !widgetActions.some((action) => action.id === widgetAction.id)
      ? [widgetAction, ...widgetActions]
      : widgetActions;
  return (
    <section className="workshop-config-section">
      <h3>{i18n.t("workshop.inspector.widgetSetup")}</h3>
      <dl>
        <dt>{i18n.t("workshop.widgetType")}</dt>
        <dd>{i18n.t(selectedWidget.labelKey)}</dd>
        <dt>{i18n.t("workshop.selectedSection")}</dt>
        <dd>{selectedSectionTitle}</dd>
        <dt>{i18n.t("workshop.dataBinding")}</dt>
        <dd>
          <ObjectSetVariableSelect
            objectTypes={objectTypes}
            objectVariables={objectVariables}
            value={widgetVariable?.id ?? ""}
            onChange={onWidgetVariableChange}
          />
        </dd>
        <dt>{i18n.t("workshop.actionBinding")}</dt>
        <dd>
          <select
            disabled={!selectableWidgetActions.length}
            value={widgetAction?.id ?? ""}
            onChange={(event) =>
              onActionBindingChange(event.currentTarget.value)
            }
          >
            <option value="">{i18n.t("common.notAvailable")}</option>
            {selectableWidgetActions.map((action) => (
              <option key={action.id} value={action.id}>
                {actionName(action)}
              </option>
            ))}
          </select>
        </dd>
        <dt>{i18n.t("workshop.boundToolbox")}</dt>
        <dd>
          {widgetToolboxes.slice(0, 3).map((toolbox) => (
            <button
              key={toolbox.id}
              onClick={() => onToolboxSelect(toolbox)}
              type="button"
            >
              {toolbox.title}
            </button>
          ))}
          {!widgetToolboxes.length ? i18n.t("common.notAvailable") : null}
        </dd>
      </dl>
      <span className="workshop-config-muted">
        {i18n.t("workshop.inspector.widgetId", {
          id: selectedWidgetInstance.id,
        })}
      </span>
    </section>
  );
}
