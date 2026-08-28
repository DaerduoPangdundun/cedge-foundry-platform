import { Button, Icon } from "@blueprintjs/core";
import { useState } from "react";
import type { MessageKey } from "../../../../../i18n";
import { useI18n } from "../../../../../i18n/context";
import type { LogicParameterDefinition, ObjectType, OntologyRegistryResponse } from "../../../../../shared/types";
import { logicDisplayText } from "../../../shared/logic-format";
import { valueTypeLabel } from "../../logic-run-utils";

type InputTypeMenuItem = {
  id: string;
  labelKey: MessageKey;
  value: LogicParameterDefinition["type"];
  icon: string;
  expandable?: boolean;
};

const inputTypeMenuItems: InputTypeMenuItem[] = [
  { id: "array", labelKey: "logic.valueTypeArray", value: "array", icon: "array", expandable: true },
  { id: "boolean", labelKey: "logic.valueTypeBoolean", value: "boolean", icon: "small-tick" },
  { id: "date", labelKey: "logic.valueTypeDate", value: "date", icon: "calendar" },
  { id: "double", labelKey: "logic.valueTypeDouble", value: "double", icon: "numerical" },
  { id: "float", labelKey: "logic.valueTypeFloat", value: "float", icon: "numerical" },
  { id: "integer", labelKey: "logic.valueTypeInteger", value: "integer", icon: "numerical" },
  { id: "long", labelKey: "logic.valueTypeLong", value: "long", icon: "numerical" },
  { id: "media_reference", labelKey: "logic.valueTypeMediaReference", value: "object", icon: "media" },
  { id: "model", labelKey: "logic.valueTypeModel", value: "object", icon: "cube" },
  { id: "object", labelKey: "logic.object", value: "object", icon: "cube", expandable: true },
  { id: "object_list", labelKey: "logic.valueTypeObjectList", value: "list", icon: "list", expandable: true },
  { id: "object_set", labelKey: "logic.valueTypeObjectSet", value: "object_set", icon: "data-lineage", expandable: true },
  { id: "set", labelKey: "logic.valueTypeSet", value: "set", icon: "data-lineage", expandable: true },
  { id: "map", labelKey: "logic.valueTypeMap", value: "map", icon: "diagram-tree", expandable: true },
  { id: "range", labelKey: "logic.valueTypeRange", value: "range", icon: "arrows-horizontal" },
  { id: "short", labelKey: "logic.valueTypeShort", value: "short", icon: "numerical" },
  { id: "string", labelKey: "logic.string", value: "string", icon: "citation" },
  { id: "timestamp", labelKey: "logic.valueTypeTimestamp", value: "timestamp", icon: "time" }
];

const fallbackInputTypeMenuItemByValue: Record<LogicParameterDefinition["type"], string> = {
  action_proposal: "object",
  array: "array",
  boolean: "boolean",
  date: "date",
  double: "double",
  float: "float",
  integer: "integer",
  long: "long",
  list: "object_list",
  map: "map",
  media: "object",
  number: "double",
  object: "object",
  object_set: "object_set",
  range: "range",
  set: "set",
  string: "string",
  short: "short",
  timestamp: "timestamp",
  void: "string"
};

export type LogicInputPatch = Partial<Pick<
  LogicParameterDefinition,
  "id" | "label" | "type" | "required" | "objectTypeId"
  | "elementType" | "mapValueType" | "rangeValueType"
>>;

export function LogicInputInterfaceCard({
  inputs,
  ontology = null,
  variant = "default",
  onAddInput,
  onRemoveInput,
  onReorderInput,
  onUpdateInput
}: {
  inputs: LogicParameterDefinition[];
  ontology?: OntologyRegistryResponse | null;
  variant?: "default" | "semantic";
  onAddInput: () => void;
  onRemoveInput: (index: number) => void;
  onReorderInput: (fromIndex: number, toIndex: number) => void;
  onUpdateInput: (index: number, patch: LogicInputPatch) => void;
}) {
  const i18n = useI18n();
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  if (!inputs.length) {
    return (
      <section className="logic-builder-input-card is-empty">
        <header className="logic-builder-card-header">
          <span>
            <Icon icon="import" />
            <strong>{i18n.t("logic.inputs")}</strong>
          </span>
          <Button icon="plus" outlined small onClick={onAddInput}>
            {i18n.t("logic.addInterface")}
          </Button>
        </header>
        <div className="logic-builder-empty-input">
          <div className="logic-builder-input-preview" aria-hidden="true">
            <span className="logic-builder-input-preview__select">{i18n.t("logic.input")}</span>
            <span className="logic-builder-input-preview__line" />
            <span className="logic-builder-input-preview__card">
              <i />
              <b />
              <em>{i18n.t("logic.input")}</em>
            </span>
          </div>
          <div>
            <p>{i18n.t("logic.emptyInputDescription")}</p>
            <Button icon="plus" outlined small onClick={onAddInput}>
              {i18n.t("logic.addFunctionInputs")}
            </Button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className={`logic-builder-input-card is-editing${variant === "semantic" ? " is-semantic" : ""}`}>
      <header className="logic-builder-card-header">
        <span>
          <Icon icon="import" />
          <strong>{i18n.t("logic.inputs")}</strong>
        </span>
        <span className="logic-builder-card-actions">
          <Button icon="plus" outlined small onClick={onAddInput}>
            {i18n.t("logic.addInterface")}
          </Button>
          <Button icon="cross" minimal small />
        </span>
      </header>
      <div className="logic-builder-input-grid">
        <span />
        <span>{i18n.t("logic.variableName")}</span>
        <span>{i18n.t("logic.type")}</span>
        <span />
        <span />
        {inputs.map((input, index) => {
          const label = typeof input.label === "string" ? input.label : logicDisplayText(input.label, i18n, "");
          return (
            <LogicInputRow
              index={index}
              input={input}
              key={index}
              label={label}
              objectTypes={ontology?.objectTypes ?? []}
              dragging={draggedIndex === index}
              dropTarget={dropIndex === index && draggedIndex !== index}
              onRemoveInput={onRemoveInput}
              onReorderInput={onReorderInput}
              onDragEnd={() => {
                setDraggedIndex(null);
                setDropIndex(null);
              }}
              onDragEnter={() => setDropIndex(index)}
              onDragStart={() => setDraggedIndex(index)}
              onUpdateInput={onUpdateInput}
            />
          );
        })}
      </div>
      <Button className="logic-builder-input-add" icon="plus" outlined small onClick={onAddInput}>
        {i18n.t("logic.add")}
      </Button>
    </section>
  );
}

function LogicInputRow({
  index,
  input,
  label,
  objectTypes,
  dragging,
  dropTarget,
  onDragEnd,
  onDragEnter,
  onDragStart,
  onRemoveInput,
  onReorderInput,
  onUpdateInput
}: {
  index: number;
  input: LogicParameterDefinition;
  label: string;
  objectTypes: ObjectType[];
  dragging: boolean;
  dropTarget: boolean;
  onDragEnd: () => void;
  onDragEnter: () => void;
  onDragStart: () => void;
  onRemoveInput: (index: number) => void;
  onReorderInput: (fromIndex: number, toIndex: number) => void;
  onUpdateInput: (index: number, patch: LogicInputPatch) => void;
}) {
  const i18n = useI18n();
  const [typeMenuOpen, setTypeMenuOpen] = useState(false);
  const [typeFilter, setTypeFilter] = useState("");
  const selectedTypeItem = inputTypeMenuItemForValue(input.type);
  const selectedRuntimeTypeLabel = valueTypeLabel(input.type, i18n);
  const selectedObjectType = input.objectTypeId ? findObjectType(objectTypes, input.objectTypeId, i18n) : null;
  const visibleTypeItems = inputTypeMenuItems.filter((item) =>
    i18n.t(item.labelKey).toLowerCase().includes(typeFilter.trim().toLowerCase())
  );
  return (
    <>
      <button
        aria-label={i18n.t("logic.reorderInput")}
        className={[
          "logic-builder-input-row-handle",
          dragging ? "is-dragging" : "",
          dropTarget ? "is-drop-target" : ""
        ].filter(Boolean).join(" ")}
        draggable
        type="button"
        onDragEnd={onDragEnd}
        onDragEnter={(event) => {
          event.preventDefault();
          onDragEnter();
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", String(index));
          onDragStart();
        }}
        onDrop={(event) => {
          event.preventDefault();
          const rawIndex = event.dataTransfer.getData("text/plain");
          const fromIndex = Number(rawIndex);
          if (Number.isInteger(fromIndex) && fromIndex !== index) {
            onReorderInput(fromIndex, index);
          }
          onDragEnd();
        }}
      >
        {Array.from({ length: 8 }).map((_, dotIndex) => (
          <span key={dotIndex} />
        ))}
      </button>
      <label className="logic-builder-input-cell is-variable-name">
        <input
          aria-label={i18n.t("logic.variableName")}
          placeholder={i18n.t("logic.inputNamePlaceholder")}
          value={label}
          onChange={(event) => {
            const nextLabel = event.currentTarget.value;
            onUpdateInput(index, {
              id: nextLabel,
              label: nextLabel
            });
          }}
        />
      </label>
      <div className="logic-builder-input-cell logic-builder-input-type-cell">
        <button
          aria-label={i18n.t("logic.type")}
          aria-expanded={typeMenuOpen}
          className="logic-builder-input-type-button"
          title={selectedRuntimeTypeLabel}
          type="button"
          onClick={() => setTypeMenuOpen((open) => !open)}
        >
          <Icon icon={selectedTypeItem.icon as never} />
          <span>{selectedObjectType ? objectTypeLabel(selectedObjectType, i18n) : i18n.t(selectedTypeItem.labelKey)}</span>
          <Icon icon="caret-down" />
        </button>
        {typeMenuOpen ? (
          <div className="logic-builder-input-type-menu" role="listbox">
            <label className="logic-builder-input-type-filter">
              <Icon icon="search" />
              <input
                aria-label={i18n.t("logic.filter")}
                autoFocus
                placeholder={i18n.t("logic.filter")}
                value={typeFilter}
                onChange={(event) => setTypeFilter(event.currentTarget.value)}
              />
            </label>
            <div className="logic-builder-input-type-options">
              {visibleTypeItems.map((item) => (
                <div className="logic-builder-input-type-option-group" key={item.id}>
                  <button
                    className={item.id === selectedTypeItem.id && !selectedObjectType ? "is-selected" : ""}
                    role="option"
                    type="button"
                    onClick={() => {
                      onUpdateInput(index, inputTypePatch(input, item));
                      setTypeMenuOpen(false);
                      setTypeFilter("");
                    }}
                  >
                    <Icon icon={item.icon as never} />
                    <span>{i18n.t(item.labelKey)}</span>
                    {item.expandable && objectTypes.length ? <Icon icon="caret-right" /> : null}
                  </button>
                  {item.expandable && objectTypes.length ? (
                    <div className="logic-builder-input-object-type-options">
                      {objectTypes.map((objectType) => (
                        <button
                          className={selectedObjectType?.id === objectType.id && selectedTypeItem.id === item.id ? "is-selected" : ""}
                          key={`${item.id}:${objectType.id}`}
                          role="option"
                          type="button"
                          onClick={() => {
                            onUpdateInput(index, inputObjectTypePatch(item, objectType.id));
                            setTypeMenuOpen(false);
                            setTypeFilter("");
                          }}
                        >
                          <Icon icon={(objectType.icon || item.icon) as never} />
                          <span>{objectTypeLabel(objectType, i18n)}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      <label className="logic-builder-input-cell">
        <select
          aria-label={i18n.t("logic.inputRequirement")}
          value={input.required ? "required" : "optional"}
          onChange={(event) => onUpdateInput(index, { required: event.currentTarget.value === "required" })}
        >
          <option value="required">{i18n.t("logic.required")}</option>
          <option value="optional">{i18n.t("logic.optional")}</option>
        </select>
      </label>
      <Button
        aria-label={i18n.t("logic.removeInput")}
        icon="cross"
        minimal
        small
        onClick={() => onRemoveInput(index)}
      />
    </>
  );
}

function inputTypeMenuItemForValue(type: LogicParameterDefinition["type"]): InputTypeMenuItem {
  const itemId = fallbackInputTypeMenuItemByValue[type];
  return inputTypeMenuItems.find((item) => item.id === itemId) ?? inputTypeMenuItems[inputTypeMenuItems.length - 1];
}

function inputTypePatch(input: LogicParameterDefinition, item: InputTypeMenuItem): LogicInputPatch {
  const preservesObjectType = item.value === "object" || item.value === "object_set";
  return {
    type: item.value,
    ...(!preservesObjectType && input.objectTypeId ? { objectTypeId: undefined } : {}),
    elementType: undefined,
    mapValueType: undefined,
    rangeValueType: undefined
  };
}

function inputObjectTypePatch(item: InputTypeMenuItem, objectTypeId: string): LogicInputPatch {
  if (item.value === "array" || item.value === "list" || item.value === "set") {
    return { type: item.value, elementType: "object", objectTypeId };
  }
  if (item.value === "map") {
    return { type: "map", mapValueType: "object", objectTypeId };
  }
  return { type: item.value, objectTypeId };
}

function objectTypeLabel(objectType: ObjectType, i18n: ReturnType<typeof useI18n>): string {
  return logicDisplayText(objectType.label, i18n, objectType.name ?? objectType.id);
}

function findObjectType(
  objectTypes: ObjectType[],
  objectTypeId: string,
  i18n: ReturnType<typeof useI18n>
): ObjectType | null {
  const normalized = objectTypeId.trim().toLowerCase();
  return objectTypes.find((objectType) => {
    const label = objectTypeLabel(objectType, i18n).toLowerCase();
    return objectType.id.toLowerCase() === normalized
      || (objectType.name ?? "").toLowerCase() === normalized
      || label === normalized;
  }) ?? null;
}
