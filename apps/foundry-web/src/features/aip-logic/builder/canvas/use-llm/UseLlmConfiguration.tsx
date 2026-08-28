import { Button, Icon, Tag } from "@blueprintjs/core";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import type { MessageKey } from "../../../../../i18n";
import { useI18n } from "../../../../../i18n/context";
import type {
  LogicBlockDefinition,
  LogicParameterDefinition,
  LogicValueType,
  OntologyRegistryResponse
} from "../../../../../shared/types";
import { logicDisplayText } from "../../../shared/logic-format";
import type { LogicDraftBuilderConfig } from "../../logic-models";
import { valueTypeLabel } from "../../logic-run-utils";

type PromptVariablePropertyOption = {
  id: string;
  label: string;
  type: string;
};

export type PromptVariableOption = {
  id: string;
  label: string;
  properties: PromptVariablePropertyOption[];
  defaultPropertyIds: string[];
};

export function UseLlmOutputCard({
  blockName,
  blocks,
  outputs
}: {
  blockName?: string;
  blocks: LogicBlockDefinition[];
  outputs: LogicParameterDefinition[];
}) {
  const i18n = useI18n();
  const outputBlock = resolveUseLlmOutputBlock(blocks);
  const output = outputBlock?.outputKey ? outputs.find((item) => item.id === outputBlock.outputKey) ?? null : null;
  const outputLabel = outputBlock
    ? outputBlock.kind === "use_llm" && blockName
      ? blockName
      : logicDisplayText(outputBlock.label, i18n, outputBlockFallbackLabel(outputBlock, blockName, i18n))
    : blockName || i18n.t("logic.useLlm");
  const outputTypeLabel = output ? valueTypeLabel(output.type as LogicValueType, i18n) : i18n.t("logic.value");
  return (
    <section className="logic-builder-output-card is-use-llm">
      <header>
        <Icon icon="arrow-top-right" />
        <strong>{i18n.t("logic.output")}</strong>
      </header>
      <p>{i18n.t("logic.outputDescription")}</p>
      <div className="logic-builder-output-config-row">
        <div className="logic-builder-output-config-field">
          <span>{i18n.t("logic.outputBlock")}</span>
          <span className="logic-builder-output-block-chip">
            <Icon icon="code-block" />
            <strong>{outputLabel}</strong>
          </span>
        </div>
        <div className="logic-builder-output-config-field">
          <span>{i18n.t("logic.selectOutputType")}</span>
          <div className="logic-builder-output-type-options" aria-label={i18n.t("logic.selectOutputType")}>
            <label className="logic-builder-output-type-option">
              <input checked readOnly type="radio" />
              <span>{outputTypeLabel}</span>
            </label>
            <label className="logic-builder-output-type-option is-disabled">
              <input disabled type="radio" />
              <span>{i18n.t("logic.ontologyEdits")}</span>
            </label>
          </div>
        </div>
      </div>
    </section>
  );
}

function resolveUseLlmOutputBlock(blocks: LogicBlockDefinition[]): LogicBlockDefinition | null {
  const controlFlowWithOntologyEdits = blocks.find((block) =>
    (block.kind === "condition" || block.kind === "loop" || block.kind === "array_to_list" || block.kind === "create_array") &&
    blocks.some((candidate) => candidate.kind === "apply_action" && candidate.parentBlockId === block.id)
  );
  if (controlFlowWithOntologyEdits) return controlFlowWithOntologyEdits;
  return [...blocks].reverse().find((block) =>
    block.kind === "apply_action" ||
    block.kind === "condition" ||
    block.kind === "create_array" ||
    block.kind === "loop" ||
    block.kind === "use_llm"
  ) ?? null;
}

function outputBlockFallbackLabel(
  block: LogicBlockDefinition,
  blockName: string | undefined,
  i18n: ReturnType<typeof useI18n>
): string {
  switch (block.kind) {
    case "condition":
      return i18n.t("logic.conditional");
    case "loop":
      return i18n.t("logic.loop");
    case "apply_action":
      return i18n.t("logic.applyAction");
    case "use_llm":
      return blockName || i18n.t("logic.useLlm");
    default:
      return block.outputKey ?? block.id;
  }
}

export function taskPromptTextareaRows(prompt: string): number {
  if (!prompt.trim()) return 2;
  const estimatedRows = prompt
    .split(/\r\n|\r|\n/)
    .reduce((rows, line) => rows + Math.max(1, Math.ceil(line.length / 76)), 0);
  return Math.min(12, Math.max(4, estimatedRows));
}

type RichPromptPart = { kind: "text" | "chip"; text: string };

export function richPromptLinesFromVariables(taskPrompt: string, variableOptions: PromptVariableOption[]): RichPromptPart[][] | null {
  if (!taskPrompt.trim()) return null;
  const tokens = promptVariableTokens(variableOptions);
  if (!tokens.length) return null;
  let matched = false;
  const lines = taskPrompt.split(/\r\n|\r|\n/).map((line) => {
    const parts = tokenizePromptLine(line, tokens);
    if (parts.some((part) => part.kind === "chip")) matched = true;
    return parts;
  });
  return matched ? lines : null;
}

function promptVariableTokens(variableOptions: PromptVariableOption[]): string[] {
  const tokens = new Set<string>();
  for (const option of variableOptions) {
    addPromptVariableToken(tokens, option.id);
    addPromptVariableToken(tokens, option.label);
    for (const property of option.properties) {
      addPromptVariableToken(tokens, `${option.id}.${property.id}`);
      addPromptVariableToken(tokens, `${option.id}.${property.label}`);
      addPromptVariableToken(tokens, `${option.label}.${property.id}`);
      addPromptVariableToken(tokens, `${option.label}.${property.label}`);
    }
  }
  return [...tokens].sort((left, right) => right.length - left.length);
}

function addPromptVariableToken(tokens: Set<string>, token: string) {
  const normalized = token.trim();
  if (normalized) tokens.add(normalized);
}

function tokenizePromptLine(line: string, tokens: string[]): RichPromptPart[] {
  const parts: RichPromptPart[] = [];
  let cursor = 0;
  while (cursor < line.length) {
    const token = tokens.find((candidate) => line.startsWith(candidate, cursor));
    if (!token) {
      const nextMatch = nextPromptTokenIndex(line, tokens, cursor + 1);
      const end = nextMatch === -1 ? line.length : nextMatch;
      parts.push({ kind: "text", text: line.slice(cursor, end) });
      cursor = end;
      continue;
    }
    parts.push({ kind: "chip", text: token });
    cursor += token.length;
  }
  return parts.length ? parts : [{ kind: "text", text: "" }];
}

function nextPromptTokenIndex(line: string, tokens: string[], start: number): number {
  let next = -1;
  for (const token of tokens) {
    const index = line.indexOf(token, start);
    if (index !== -1 && (next === -1 || index < next)) next = index;
  }
  return next;
}

export function promptVariablePropertiesForInput(
  input: LogicParameterDefinition,
  ontology: OntologyRegistryResponse | null | undefined,
  i18n: ReturnType<typeof useI18n>
): PromptVariablePropertyOption[] {
  if (!input.objectTypeId) return [];
  const objectType = ontology?.objectTypes.find((candidate) => candidate.id === input.objectTypeId);
  if (!objectType) return [];
  return objectType.properties.map((property) => ({
    id: property.id,
    label: logicDisplayText(property.label, i18n, property.id),
    type: property.type
  }));
}

export function defaultPromptVariablePropertyIdsForInput(
  input: LogicParameterDefinition,
  ontology: OntologyRegistryResponse | null | undefined
): string[] {
  if (!input.objectTypeId) return [];
  const objectType = ontology?.objectTypes.find((candidate) => candidate.id === input.objectTypeId);
  if (!objectType) return [];
  const ids: string[] = [];
  const displayField = objectType.displayField?.trim();
  if (displayField && objectType.properties.some((property) => property.id === displayField)) {
    ids.push(displayField);
  }
  const secondary = objectType.properties.find((property) =>
    property.id !== objectType.primaryKey &&
    property.id !== displayField
  );
  if (secondary) ids.push(secondary.id);
  return ids;
}

type LogicOutputTypeMenuItem = {
  id: string;
  labelKey: MessageKey;
  value: LogicValueType;
  icon: string;
  expandable?: boolean;
  keywords?: string[];
};

type LogicOutputStructField = NonNullable<LogicDraftBuilderConfig["outputStructFields"]>[number];

const LOGIC_OUTPUT_TYPE_MENU_ITEMS: LogicOutputTypeMenuItem[] = [
  { id: "array", labelKey: "logic.valueTypeArray", value: "array", icon: "array", expandable: true, keywords: ["list"] },
  { id: "boolean", labelKey: "logic.valueTypeBoolean", value: "boolean", icon: "small-tick" },
  { id: "date", labelKey: "logic.valueTypeDate", value: "date", icon: "calendar", keywords: ["time"] },
  { id: "double", labelKey: "logic.valueTypeDouble", value: "double", icon: "numerical", keywords: ["number", "decimal"] },
  { id: "float", labelKey: "logic.valueTypeFloat", value: "float", icon: "numerical", keywords: ["number", "decimal"] },
  { id: "integer", labelKey: "logic.valueTypeInteger", value: "integer", icon: "numerical", keywords: ["number", "int"] },
  { id: "long", labelKey: "logic.valueTypeLong", value: "long", icon: "numerical", keywords: ["number"] },
  { id: "object", labelKey: "logic.object", value: "object", icon: "cube", expandable: true },
  { id: "object_list", labelKey: "logic.valueTypeObjectList", value: "list", icon: "list", expandable: true, keywords: ["list"] },
  { id: "object_set", labelKey: "logic.valueTypeObjectSet", value: "object_set", icon: "data-lineage", expandable: true, keywords: ["list"] },
  { id: "set", labelKey: "logic.valueTypeSet", value: "set", icon: "data-lineage", expandable: true },
  { id: "map", labelKey: "logic.valueTypeMap", value: "map", icon: "diagram-tree", expandable: true },
  { id: "range", labelKey: "logic.valueTypeRange", value: "range", icon: "arrows-horizontal", expandable: true },
  { id: "short", labelKey: "logic.valueTypeShort", value: "short", icon: "numerical", keywords: ["number"] },
  { id: "string", labelKey: "logic.string", value: "string", icon: "citation", keywords: ["text"] },
  { id: "struct", labelKey: "logic.valueTypeStruct", value: "object", icon: "widget", expandable: true, keywords: ["object"] },
  { id: "timestamp", labelKey: "logic.valueTypeTimestamp", value: "timestamp", icon: "time", keywords: ["date"] }
];

const FALLBACK_TYPE_MENU_ITEM_BY_VALUE: Partial<Record<LogicValueType, string>> = {
  string: "string",
  array: "array",
  list: "object_list",
  set: "set",
  map: "map",
  range: "range",
  number: "double",
  boolean: "boolean",
  date: "date",
  double: "double",
  float: "float",
  integer: "integer",
  long: "long",
  object: "object",
  object_set: "object_set",
  action_proposal: "struct",
  short: "short",
  timestamp: "timestamp"
};

const STRUCT_FIELD_TYPE_OPTIONS: LogicValueType[] = [
  "string", "number", "double", "float", "integer", "long", "short",
  "boolean", "date", "timestamp", "object", "object_set",
  "array", "list", "set", "map", "range"
];

export function resolveLogicOutputTypeMenuItem(
  value: LogicValueType,
  selectedItemId?: string
): LogicOutputTypeMenuItem | null {
  const selectedById = selectedItemId
    ? LOGIC_OUTPUT_TYPE_MENU_ITEMS.find((item) => item.id === selectedItemId && item.value === value)
    : null;
  if (selectedById) return selectedById;
  const fallbackId = FALLBACK_TYPE_MENU_ITEM_BY_VALUE[value];
  return (
    LOGIC_OUTPUT_TYPE_MENU_ITEMS.find((item) => item.id === fallbackId) ??
    LOGIC_OUTPUT_TYPE_MENU_ITEMS.find((item) => item.value === value) ??
    null
  );
}

export function formatOutputTypeSummary(
  item: LogicOutputTypeMenuItem,
  value: LogicValueType,
  structFields: LogicOutputStructField[],
  i18n: ReturnType<typeof useI18n>
): string {
  const label = i18n.t(item.labelKey);
  if (item.id !== "struct") return label;
  const fields = structFields
    .map((field) => ({
      name: field.name.trim(),
      type: valueTypeLabel(field.type, i18n)
    }))
    .filter((field) => field.name);
  if (!fields.length) return label;
  return `${label}(${fields.map((field) => `${field.name}: ${field.type}`).join(", ")})`;
}

function createStructField(index: number): LogicOutputStructField {
  return {
    id: `struct-field-${Date.now()}-${index}`,
    name: "",
    type: "string"
  };
}

function ensureStructFields(fields: LogicOutputStructField[]): LogicOutputStructField[] {
  return fields.length ? fields : [createStructField(0)];
}

export function LlmTypePickerRow({
  disabled,
  label,
  selectedItemId,
  structFields,
  value,
  onChange,
  onStructFieldsChange
}: {
  disabled?: boolean;
  label: string;
  selectedItemId?: string;
  structFields: LogicOutputStructField[];
  value: LogicValueType;
  onChange: (item: LogicOutputTypeMenuItem) => void;
  onStructFieldsChange: (fields: LogicOutputStructField[]) => void;
}) {
  const i18n = useI18n();
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const selectedItem = useMemo(() => resolveLogicOutputTypeMenuItem(value, selectedItemId), [selectedItemId, value]);
  const selectedLabel = selectedItem
    ? formatOutputTypeSummary(selectedItem, value, structFields, i18n)
    : valueTypeLabel(value, i18n);
  const selectedIcon = selectedItem?.icon ?? "citation";
  const showStructPanel = open && selectedItem?.id === "struct";
  const filteredItems = useMemo(() => {
    const normalized = filter.trim().toLowerCase();
    if (!normalized) return LOGIC_OUTPUT_TYPE_MENU_ITEMS;
    return LOGIC_OUTPUT_TYPE_MENU_ITEMS.filter((item) =>
      i18n.t(item.labelKey).toLowerCase().includes(normalized) ||
      item.value.toLowerCase().includes(normalized) ||
      item.keywords?.some((keyword) => keyword.toLowerCase().includes(normalized))
    );
  }, [filter, i18n]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    function closeOnPointerDown(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setOpen(false);
    }
    function closeOnEscape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", closeOnPointerDown);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnPointerDown);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  function selectItem(item: LogicOutputTypeMenuItem) {
    onChange(item);
    if (item.id === "struct") {
      onStructFieldsChange(ensureStructFields(structFields));
      setFilter("");
      setOpen(true);
      return;
    }
    setOpen(false);
    setFilter("");
  }

  function updateStructField(fieldId: string, patch: Partial<Pick<LogicOutputStructField, "name" | "type">>) {
    onStructFieldsChange(ensureStructFields(structFields).map((field) =>
      field.id === fieldId ? { ...field, ...patch } : field
    ));
  }

  function addStructField() {
    onStructFieldsChange([...ensureStructFields(structFields), createStructField(structFields.length)]);
  }

  function removeStructField(fieldId: string) {
    const nextFields = ensureStructFields(structFields).filter((field) => field.id !== fieldId);
    onStructFieldsChange(nextFields.length ? nextFields : [createStructField(0)]);
  }

  return (
    <section className="logic-builder-llm-select-row">
      <div>
        <strong>{label}</strong>
      </div>
      <div className="logic-builder-type-picker" ref={menuRef}>
        <button
          aria-expanded={open}
          className="logic-builder-type-picker-trigger"
          disabled={disabled}
          onClick={() => setOpen((current) => !current)}
          type="button"
        >
          <Icon icon={selectedIcon as never} />
          <span>{selectedLabel}</span>
          <Icon icon="caret-down" />
        </button>
        {open ? (
          <div className={`logic-builder-type-menu${showStructPanel ? " has-struct-panel" : ""}`} role="menu">
            <div className="logic-builder-type-menu-main">
              <label className="logic-builder-type-menu-filter">
                <Icon icon="search" />
                <input
                  autoFocus={!showStructPanel}
                  placeholder={i18n.t("logic.outputTypeFilterPlaceholder")}
                  value={filter}
                  onChange={(event) => setFilter(event.currentTarget.value)}
                />
              </label>
              <div className="logic-builder-type-menu-list">
                {filteredItems.length ? filteredItems.map((item) => {
                  const selected = selectedItem?.id === item.id;
                  return (
                    <button
                      className={selected ? "is-selected" : undefined}
                      key={item.id}
                      onClick={() => selectItem(item)}
                      role="menuitem"
                      type="button"
                    >
                      <Icon icon={item.icon as never} />
                      <span>{i18n.t(item.labelKey)}</span>
                      {item.expandable ? <Icon icon="chevron-right" /> : <span aria-hidden="true" />}
                    </button>
                  );
                }) : (
                  <span className="logic-builder-type-menu-empty">{i18n.t("logic.variableMenuEmpty")}</span>
                )}
              </div>
            </div>
            {showStructPanel ? (
              <div className="logic-builder-struct-panel">
                <header>
                  <Icon icon="widget" />
                  <strong>{i18n.t("logic.valueTypeStruct")}</strong>
                </header>
                <div className="logic-builder-struct-fields">
                  {ensureStructFields(structFields).map((field, index) => (
                    <div className="logic-builder-struct-field" key={field.id}>
                      <label>
                        <span>{i18n.t("logic.outputStructFieldName")}</span>
                        <input
                          autoFocus={index === 0}
                          value={field.name}
                          onChange={(event) => updateStructField(field.id, { name: event.currentTarget.value })}
                        />
                      </label>
                      <label>
                        <span>{i18n.t("logic.outputStructFieldType")}</span>
                        <select
                          value={field.type}
                          onChange={(event) => updateStructField(field.id, { type: event.currentTarget.value as LogicValueType })}
                        >
                          {STRUCT_FIELD_TYPE_OPTIONS.map((type) => (
                            <option key={type} value={type}>{valueTypeLabel(type, i18n)}</option>
                          ))}
                        </select>
                      </label>
                      <Button
                        aria-label={i18n.t("logic.outputStructRemoveField")}
                        icon="trash"
                        minimal
                        onClick={() => removeStructField(field.id)}
                        small
                        type="button"
                      />
                    </div>
                  ))}
                </div>
                <Button icon="plus" onClick={addStructField} small type="button">
                  {i18n.t("logic.outputStructAddField")}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function LlmSelectRow({
  disabled,
  icon,
  label,
  note,
  options,
  value,
  withSettings,
  onSettingsClick,
  onChange
}: {
  disabled?: boolean;
  icon: string;
  label: string;
  note?: string;
  options: string[];
  value: string;
  withSettings?: boolean;
  onSettingsClick?: () => void;
  onChange?: (value: string) => void;
}) {
  return (
    <section className="logic-builder-llm-select-row">
      <div>
        <strong>{label}</strong>
        {note ? <Tag icon="lightbulb" minimal>{note}</Tag> : null}
      </div>
      <div className="logic-builder-llm-select-control">
        <Icon icon={icon as never} />
        <select
          disabled={disabled}
          value={value}
          onChange={(event) => onChange?.(event.currentTarget.value)}
        >
          {options.map((option) => <option key={option}>{option}</option>)}
        </select>
        <Icon icon="caret-down" />
        {withSettings ? <Button icon="cog" minimal small onClick={onSettingsClick} /> : null}
      </div>
    </section>
  );
}
