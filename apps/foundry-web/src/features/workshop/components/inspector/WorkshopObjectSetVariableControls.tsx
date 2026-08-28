import { Icon } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../../i18n/context";
import type { ObjectType } from "../../../../shared/types";
import { objectTypeDisplayName } from "../../../../shared/foundry-model";
import type { ObjectSetVariable } from "../../workshopTypes";
import {
  isWorkshopActiveObjectVariable,
  isWorkshopActionOutputVariable,
  isWorkshopWidgetOutputVariable,
} from "../../workshopScope";

export function ObjectSetVariablePicker({
  allowClear = false,
  invalidWhenEmpty = false,
  objectTypes,
  objectVariables,
  value,
  onChange,
  onCreateVariable,
}: {
  allowClear?: boolean;
  invalidWhenEmpty?: boolean;
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  value: string;
  onChange: (variableId: string) => void;
  onCreateVariable?: (objectTypeId?: string) => void;
}) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selectedVariable =
    objectVariables.find((variable) => variable.id === value) ?? null;
  const objectTypeName = (objectTypeId: string): string => {
    const objectType = objectTypes.find(
      (candidate) => candidate.id === objectTypeId,
    );
    return objectType ? objectTypeDisplayName(objectType, i18n) : objectTypeId;
  };
  const selectedVariableName = selectedVariable
    ? objectSetVariableDisplayName(selectedVariable, objectVariables, i18n)
    : i18n.t("workshop.inspector.selectObjectSetVariable");
  const selectedVariableObjectTypeName = selectedVariable
    ? objectTypeName(selectedVariable.objectTypeId)
    : "";
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filteredVariables = objectVariables
    .filter((variable) => {
      if (!normalizedQuery) return true;
      return [
        objectSetVariableDisplayName(variable, objectVariables, i18n),
        objectSetVariableSourceLabel(variable, i18n),
        objectTypeName(variable.objectTypeId),
        variable.id,
      ]
        .filter((candidate): candidate is string => Boolean(candidate))
        .some((candidate) =>
          candidate.toLocaleLowerCase().includes(normalizedQuery),
        );
    })
    .sort((left, right) => {
      const sourceRank =
        variablePickerSourceRank(left) - variablePickerSourceRank(right);
      if (sourceRank) return sourceRank;
      return objectSetVariableDisplayName(
        left,
        objectVariables,
        i18n,
      ).localeCompare(
        objectSetVariableDisplayName(right, objectVariables, i18n),
      );
    });
  const variableGroups = [
    {
      key: "action_output",
      label: i18n.t("workshop.inspector.actionOutputVariables"),
      variables: filteredVariables.filter(isWorkshopActionOutputVariable),
    },
    {
      key: "active_object",
      label: i18n.t("workshop.inspector.activeObjectVariables"),
      variables: filteredVariables.filter(isWorkshopActiveObjectVariable),
    },
    {
      key: "widget_output",
      label: i18n.t("workshop.inspector.widgetOutputVariables"),
      variables: filteredVariables.filter(isWorkshopWidgetOutputVariable),
    },
    {
      key: "saved_object_set",
      label: i18n.t("workshop.inspector.objectSetVariables"),
      variables: filteredVariables.filter(
        (variable) =>
          !isWorkshopActionOutputVariable(variable) &&
          !isWorkshopActiveObjectVariable(variable) &&
          !isWorkshopWidgetOutputVariable(variable),
      ),
    },
  ].filter((group) => group.variables.length);
  return (
    <div className="workshop-object-set-picker">
      <button
        className={`workshop-object-set-picker-button ${!selectedVariable && invalidWhenEmpty ? "missing" : ""}`}
        onClick={() => setOpen((current) => !current)}
        type="button"
      >
        <span
          className={`workshop-object-set-variable-icon ${selectedVariable ? `is-${selectedVariable.source ?? "saved_object_set"}` : ""}`}
        >
          <Icon icon="cube" size={12} />
        </span>
        <span className="workshop-object-set-picker-button-copy">
          <strong>{selectedVariableName}</strong>
          {selectedVariable ? (
            <small>{selectedVariableObjectTypeName}</small>
          ) : null}
        </span>
        <Icon icon="caret-down" size={12} />
      </button>
      {open ? (
        <div className="workshop-object-set-picker-menu" role="listbox">
          <div className="workshop-object-set-picker-search">
            <Icon icon="search" size={12} />
            <input
              autoFocus
              placeholder={i18n.t("workshop.inspector.searchForVariable")}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </div>
          {allowClear && selectedVariable ? (
            <button
              className="workshop-object-set-picker-create"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
              type="button"
            >
              <Icon icon="cross" size={13} />
              <span>{i18n.t("workshop.inspector.clearInputObjectSet")}</span>
            </button>
          ) : null}
          <button
            className="workshop-object-set-picker-create"
            onClick={() => {
              onCreateVariable?.();
              setOpen(false);
            }}
            disabled={!onCreateVariable}
            type="button"
          >
            <Icon icon="add" size={13} />
            <span>{i18n.t("workshop.inspector.newObjectSetVariable")}</span>
          </button>
          <span className="workshop-object-set-picker-section">
            {i18n.t("workshop.inspector.useExistingVariable")}
          </span>
          <div className="workshop-object-set-picker-options">
            {variableGroups.map((group) => (
              <div className="workshop-object-set-picker-group" key={group.key}>
                <span className="workshop-object-set-picker-group-title">
                  {group.label}
                </span>
                {group.variables.map((variable) => {
                  const isActive = variable.id === value;
                  const variableName = objectSetVariableDisplayName(
                    variable,
                    objectVariables,
                    i18n,
                  );
                  const sourceLabel = objectSetVariableSourceLabel(
                    variable,
                    i18n,
                  );
                  return (
                    <button
                      className={`workshop-object-set-picker-option ${isActive ? "active" : ""}`}
                      key={variable.id}
                      onClick={() => {
                        onChange(variable.id);
                        setOpen(false);
                      }}
                      role="option"
                      type="button"
                      aria-selected={isActive}
                    >
                      <span
                        className={`workshop-object-set-variable-icon is-${variable.source ?? "saved_object_set"}`}
                      >
                        <Icon icon="cube" size={12} />
                      </span>
                      <span className="workshop-object-set-picker-copy">
                        <strong>{variableName}</strong>
                        <small>{objectTypeName(variable.objectTypeId)}</small>
                      </span>
                      <span
                        className={`workshop-object-set-picker-source is-${variable.source ?? "saved_object_set"}`}
                      >
                        {sourceLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
            {!variableGroups.length ? (
              <p className="workshop-config-muted">
                {i18n.t("common.notAvailable")}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function objectPropertyDisplayName(
  property: ObjectType["properties"][number],
): string {
  if (typeof property.label === "string" && property.label.trim())
    return property.label;
  if (
    property.label &&
    typeof property.label === "object" &&
    property.label.default?.trim()
  )
    return property.label.default;
  return property.name || property.id;
}

export function previewObjectPropertyStringValue(
  property: ObjectType["properties"][number],
): string {
  const propertyText = [
    property.id,
    property.name,
    objectPropertyDisplayName(property),
  ]
    .filter(Boolean)
    .join(" ")
    .replace(/[_-]+/g, " ")
    .toLocaleLowerCase();
  if (propertyText.includes("chunk number")) return "integer";
  if (propertyText.includes("extracted text") || propertyText.includes(" text"))
    return "string";
  if (propertyText.includes("embedding")) return "number[]";
  if (
    propertyText.includes("media reference") ||
    propertyText.includes("path") ||
    propertyText.includes("url")
  )
    return "media_reference";
  return property.type ?? "";
}

export function objectSetVariableDisplayName(
  variable: ObjectSetVariable,
  variables: ObjectSetVariable[],
  i18n: ReturnType<typeof useI18n>,
): string {
  void variables;
  void i18n;
  return variable.name;
}

function objectSetVariableSourceLabel(
  variable: ObjectSetVariable,
  i18n: ReturnType<typeof useI18n>,
): string {
  if (isWorkshopActionOutputVariable(variable))
    return i18n.t("workshop.inspector.actionOutputVariable");
  if (isWorkshopActiveObjectVariable(variable))
    return i18n.t("workshop.inspector.activeObjectVariable");
  if (isWorkshopWidgetOutputVariable(variable))
    return i18n.t("workshop.inspector.widgetOutputVariable");
  return i18n.t("workshop.inspector.objectSetVariable");
}

function variablePickerSourceRank(variable: ObjectSetVariable): number {
  if (isWorkshopActionOutputVariable(variable)) return 0;
  if (isWorkshopActiveObjectVariable(variable)) return 1;
  if (isWorkshopWidgetOutputVariable(variable)) return 2;
  return 3;
}

export function ObjectSetVariableSelect({
  objectTypes,
  objectVariables,
  value,
  onChange,
}: {
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  value: string;
  onChange: (variableId: string) => void;
}) {
  const i18n = useI18n();
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
    >
      <option value="">{i18n.t("common.notAvailable")}</option>
      {objectVariables.map((variable) => {
        const objectType = objectTypes.find(
          (candidate) => candidate.id === variable.objectTypeId,
        );
        const variableName = isWorkshopActionOutputVariable(variable)
          ? `${variable.name} (${i18n.t("workshop.inspector.actionOutputVariable")})`
          : isWorkshopActiveObjectVariable(variable)
            ? `${variable.name} (${i18n.t("workshop.inspector.activeObjectVariable")})`
            : isWorkshopWidgetOutputVariable(variable)
              ? `${variable.name} (${i18n.t("workshop.inspector.widgetOutputVariable")})`
              : variable.name;
        return (
          <option key={variable.id} value={variable.id}>
            {objectType
              ? `${variableName} - ${objectTypeDisplayName(objectType, i18n)}`
              : variableName}
          </option>
        );
      })}
    </select>
  );
}
