// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { Button, HTMLSelect, Icon, Tag } from "@blueprintjs/core";
import type { PlatformApplicationOperationalRole } from "#shared/applications";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { ObjectType } from "../../../shared/types";
import { objectTypeDisplayName } from "../../../shared/foundry-model";
import { widgetPalette } from "../workshopConfig";
import type { ObjectSetVariable, PlacedWidget } from "../workshopTypes";

export function WorkshopObjectSetDefinitionDialog({
  objectTypes,
  placedWidgets,
  variable,
  onClose,
  onDelete,
  onNameChange,
  onObjectTypeChange,
  onOperationalRoleChange,
  onVectorSearchChange
}: {
  objectTypes: ObjectType[];
  placedWidgets: PlacedWidget[];
  variable: ObjectSetVariable;
  onClose: () => void;
  onDelete: () => void;
  onNameChange: (name: string) => void;
  onObjectTypeChange: (objectTypeId: string) => void;
  onOperationalRoleChange: (role: PlatformApplicationOperationalRole) => void;
  onVectorSearchChange: (updates: Partial<Pick<ObjectSetVariable, "vectorSearchPropertyId" | "vectorSearchQueryWidgetId" | "vectorSearchK">>) => void;
}) {
  const i18n = useI18n();
  const [propertyMenuOpen, setPropertyMenuOpen] = useState(false);
  const [propertyQuery, setPropertyQuery] = useState("");
  const selectedObjectType = objectTypes.find((objectType) => objectType.id === variable.objectTypeId) ?? null;
  const selectedVectorProperty = selectedObjectType?.properties.find((property) => property.id === variable.vectorSearchPropertyId) ?? null;
  const textInputWidgets = placedWidgets.filter((widget) => widget.kind === "textInput");
  const usedWidgets = placedWidgets.filter((widget) => widget.variableId === variable.id);
  const visibleProperties = (selectedObjectType?.properties ?? []).filter((property) =>
    objectPropertyDisplayName(property).toLocaleLowerCase().includes(propertyQuery.trim().toLocaleLowerCase())
  );
  const currentValue = typeof variable.objectSetTotal === "number"
    ? i18n.t("workshop.objectSetDefinition.objectCount", {
      count: `${i18n.number(variable.objectSetTotal)}${variable.objectSetTotalMode === "lower_bound" ? "+" : ""}`
    })
    : i18n.t("workshop.objectSetDefinition.undefined");

  function widgetUsageLabel(widget: PlacedWidget): string {
    const widgetDefinition = widgetPalette.find((candidate) => candidate.id === widget.kind);
    const widgetIndex = placedWidgets.slice(0, placedWidgets.indexOf(widget) + 1)
      .filter((candidate) => candidate.kind === widget.kind)
      .length;
    return `${widgetDefinition ? i18n.t(widgetDefinition.labelKey) : widget.kind} ${i18n.number(widgetIndex)}`;
  }

  function textInputVariableLabel(widget: PlacedWidget): string {
    const widgetIndex = placedWidgets.slice(0, placedWidgets.indexOf(widget) + 1)
      .filter((candidate) => candidate.kind === "textInput")
      .length;
    return widget.textInputValueName?.trim()
      || `${i18n.t("workshop.widget.textInput")} ${i18n.number(widgetIndex || 1)} ${i18n.t("workshop.textInput.stringValue")}`;
  }

  function chooseVectorProperty(propertyId: string) {
    onVectorSearchChange({
      vectorSearchPropertyId: propertyId,
      vectorSearchK: variable.vectorSearchK ?? 5
    });
    setPropertyMenuOpen(false);
  }

  return (
    <div className="workshop-object-set-definition-backdrop" onMouseDown={onClose}>
      <section
        aria-label={i18n.t("workshop.objectSetDefinition.title")}
        aria-modal="true"
        className="workshop-object-set-definition-dialog"
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
      >
        <header className="workshop-object-set-definition-header">
          <span className="workshop-object-set-definition-icon"><Icon icon="cube" /></span>
          <input
            aria-label={i18n.t("workshop.objectSetDefinition.name")}
            value={variable.name}
            onChange={(event) => onNameChange(event.currentTarget.value)}
          />
          <Button disabled small outlined title={i18n.t("common.notAvailable")} type="button">
            {i18n.t("workshop.objectSetDefinition.kind")}
          </Button>
          <Button disabled minimal small icon="duplicate" aria-label={i18n.t("common.copy")} title={i18n.t("common.notAvailable")} type="button" />
          <Button
            disabled={usedWidgets.length > 0}
            minimal
            small
            icon="trash"
            aria-label={i18n.t("common.delete")}
            onClick={onDelete}
            title={usedWidgets.length ? i18n.t("workshop.objectSetDefinition.usedIn") : i18n.t("common.delete")}
            type="button"
          />
          <Button minimal small icon="cross" aria-label={i18n.t("common.close")} onClick={onClose} type="button" />
        </header>

        <div className="workshop-object-set-definition-body">
          <div className="workshop-object-set-definition-main">
            <nav className="workshop-object-set-definition-tabs">
              <span className="active">{i18n.t("workshop.objectSetDefinition.definition")}</span>
              <button disabled title={i18n.t("common.notAvailable")} type="button">{i18n.t("workshop.objectSetDefinition.settings")}</button>
            </nav>

            <label className="workshop-object-set-definition-start">
              <span>{i18n.t("workshop.objectSetDefinition.startingObjectSet")}</span>
              <select
                value={selectedObjectType?.id ?? ""}
                onChange={(event) => onObjectTypeChange(event.currentTarget.value)}
              >
                <option value="">{i18n.t("workshop.objectSetDefinition.selectStartingObjectSet")}</option>
                {objectTypes.map((objectType) => (
                  <option key={objectType.id} value={objectType.id}>
                    {objectTypeDisplayName(objectType, i18n)}
                  </option>
                ))}
              </select>
            </label>

            <label className="workshop-object-set-definition-start">
              <span>{i18n.t("workshop.objectSetDefinition.operationalRole")}</span>
              <HTMLSelect
                fill
                value={variable.operationalRole ?? "context"}
                onChange={(event) => onOperationalRoleChange(event.currentTarget.value as PlatformApplicationOperationalRole)}
              >
                {(["context", "event", "risk", "focus", "evidence", "decision"] as const).map((role) => (
                  <option key={role} value={role}>{i18n.t(`gotham.operationalRole.${role}`)}</option>
                ))}
              </HTMLSelect>
            </label>

            <div className="workshop-object-set-definition-builder">
              <span>{i18n.t("workshop.objectSetDefinition.filter")}</span>
              <div className="workshop-object-set-definition-filter-action">
                <button disabled={!selectedObjectType} onClick={() => setPropertyMenuOpen((open) => !open)} type="button">
                  <Icon icon="add" />{i18n.t("workshop.objectSetDefinition.onAProperty")}
                </button>
                {propertyMenuOpen ? (
                  <div className="workshop-object-set-property-menu">
                    <label>
                      <Icon icon="search" size={12} />
                      <input
                        onChange={(event) => setPropertyQuery(event.currentTarget.value)}
                        placeholder={i18n.t("workshop.objectSetDefinition.filter")}
                        value={propertyQuery}
                      />
                    </label>
                    <div>
                      {visibleProperties.map((property) => (
                        <button key={property.id} onClick={() => chooseVectorProperty(property.id)} type="button">
                          <span>{objectPropertyDisplayName(property)}</span>
                          <em>{i18n.t("workshop.objectSetDefinition.experimental")}</em>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
              <button disabled type="button"><Icon icon="function" />{i18n.t("workshop.objectSetDefinition.usingVariable")}</button>
              <span>{i18n.t("workshop.objectSetDefinition.traverseTo")}</span>
              <button disabled type="button"><Icon icon="new-link" />{i18n.t("workshop.objectSetDefinition.getLinkedObjects")}</button>
            </div>

            {selectedVectorProperty ? (
              <section className="workshop-object-set-knn-filter">
                <header>
                  <strong>{objectPropertyDisplayName(selectedVectorProperty)}</strong>
                  <span>{i18n.t("workshop.objectSetDefinition.kNearestNeighbors")}</span>
                  <Button
                    minimal
                    small
                    icon="cross"
                    aria-label={i18n.t("common.delete")}
                    onClick={() => onVectorSearchChange({
                      vectorSearchPropertyId: undefined,
                      vectorSearchQueryWidgetId: undefined,
                      vectorSearchK: undefined
                    })}
                    type="button"
                  />
                </header>
                <label>
                  <span>{i18n.t("workshop.objectSetDefinition.query")}</span>
                  <select
                    value={variable.vectorSearchQueryWidgetId ?? ""}
                    onChange={(event) => onVectorSearchChange({ vectorSearchQueryWidgetId: event.currentTarget.value || undefined })}
                  >
                    <option value="">{i18n.t("workshop.objectSetDefinition.selectStringVariable")}</option>
                    {textInputWidgets.map((widget) => (
                      <option key={widget.id} value={widget.id}>{textInputVariableLabel(widget)}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>{i18n.t("workshop.objectSetDefinition.kValue")}</span>
                  <input
                    min={1}
                    max={100}
                    type="number"
                    value={variable.vectorSearchK ?? 5}
                    onChange={(event) => onVectorSearchChange({ vectorSearchK: Number(event.currentTarget.value) || 5 })}
                  />
                </label>
              </section>
            ) : null}

            <button className="workshop-object-set-definition-combine" disabled title={i18n.t("common.notAvailable")} type="button">
              <Icon icon="add" />
              {i18n.t("workshop.objectSetDefinition.combine")}
            </button>
          </div>

          <aside className="workshop-object-set-definition-side">
            <label>
              <span>{i18n.t("workshop.objectSetDefinition.currentValue")}</span>
              <input readOnly value={currentValue} />
            </label>
            <div className="workshop-object-set-definition-usage">
              <strong>{i18n.t("workshop.objectSetDefinition.variableUsage")}</strong>
              <span>
                {i18n.t("workshop.objectSetDefinition.widgets")}
                <Tag minimal>{i18n.number(usedWidgets.length)}</Tag>
              </span>
              <small>{i18n.t("workshop.objectSetDefinition.usedIn")}</small>
              {usedWidgets.length ? (
                usedWidgets.map((widget) => (
                  <span className="workshop-object-set-definition-usage-item" key={widget.id}>{widgetUsageLabel(widget)}</span>
                ))
              ) : (
                <p>{i18n.t("common.notAvailable")}</p>
              )}
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}

function objectPropertyDisplayName(property: ObjectType["properties"][number]): string {
  if (typeof property.label === "string" && property.label.trim()) return property.label;
  if (property.label && typeof property.label === "object" && property.label.default?.trim()) return property.label.default;
  return property.name || property.id;
}
