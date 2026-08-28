import { Icon } from "@blueprintjs/core";
import type { ChangeEvent } from "react";
import { useEffect, useMemo, useState } from "react";
import type { PlatformObjectQueryResponse, PlatformObjectRecord } from "#shared/objects";
import { useI18n } from "../../../../i18n/context";
import { apiGet } from "../../../../shared/api";
import type {
  LogicFunctionDefinition,
  LogicParameterDefinition,
  ObjectType,
  OntologyRegistryResponse
} from "../../../../shared/types";
import { logicDisplayText } from "../../shared/logic-format";
import { multiLineInput } from "../logic-run-utils";

export function LogicRunInputField({
  input,
  objectRecords,
  objectTypes,
  value,
  helperText,
  onInputDraftChange
}: {
  input: LogicParameterDefinition;
  objectRecords: PlatformObjectRecord[];
  objectTypes: ObjectType[];
  value: string;
  helperText?: string;
  onInputDraftChange: (inputId: string, value: string) => void;
}) {
  const i18n = useI18n();
  const label = logicDisplayText(input.label, i18n, input.id);
  const objectInput = objectInputModel(input, objectTypes, objectRecords, i18n);
  const commonProps = {
    "aria-label": label,
    value,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onInputDraftChange(input.id, event.currentTarget.value)
  };
  return (
    <div className="logic-run-input">
      <span>{label}{input.required ? <sup>*</sup> : null}</span>
      <div className="logic-run-input-control">
        {objectInput ? (
          <LogicRunObjectPicker
            inputId={input.id}
            model={objectInput}
            value={value}
            onInputDraftChange={onInputDraftChange}
          />
        ) : multiLineInput(input) || input.id === "reportText" ? (
          <>
            <Icon icon="code-block" />
            <textarea placeholder={i18n.t("logic.noValueSet")} {...commonProps} />
          </>
        ) : (
          <>
            <Icon icon="citation" />
            <input placeholder={i18n.t("logic.noValueSet")} {...commonProps} />
          </>
        )}
      </div>
      {helperText ? <small>{helperText}</small> : null}
    </div>
  );
}

type LogicRunObjectInputModel = {
  objectLabel: string;
  displayField: string;
  multiple: boolean;
  primaryKey: string;
  options: Array<{
    id: string;
    label: string;
    object: Record<string, unknown>;
  }>;
};

function LogicRunObjectPicker({
  inputId,
  model,
  value,
  onInputDraftChange
}: {
  inputId: string;
  model: LogicRunObjectInputModel;
  value: string;
  onInputDraftChange: (inputId: string, value: string) => void;
}) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const selectedObjects = parsedSelectedObjects(value, model.multiple);
  const selectedIds = new Set(selectedObjects.map(objectIdentity).filter(Boolean));
  const selectedLabel = selectedObjectLabel(selectedObjects, model, i18n);
  const query = filter.trim().toLowerCase();
  const visibleOptions = query
    ? model.options.filter((option) => option.label.toLowerCase().includes(query))
    : model.options;
  return (
    <div className="logic-run-object-picker">
      <button
        aria-expanded={open}
        aria-label={model.multiple
          ? i18n.t("logic.selectObjectSet")
          : i18n.t("logic.selectObject", { object: model.objectLabel })}
        className="logic-run-object-trigger"
        type="button"
        onClick={() => setOpen((current) => !current)}
      >
        <span className="logic-run-object-trigger-icon">
          <Icon icon={model.multiple ? "multi-select" : "cube"} />
        </span>
        <span>{selectedLabel || (model.multiple
          ? i18n.t("logic.selectObjectSet")
          : i18n.t("logic.selectObject", { object: model.objectLabel }))}</span>
        <Icon icon="caret-down" />
      </button>
      {open ? (
        <div className="logic-run-object-menu" role="listbox" aria-multiselectable={model.multiple}>
          <label className="logic-run-object-filter">
            <Icon icon="search" />
            <input
              aria-label={i18n.t("logic.filter")}
              autoFocus
              placeholder={i18n.t("logic.filter")}
              value={filter}
              onChange={(event) => setFilter(event.currentTarget.value)}
            />
          </label>
          <div className="logic-run-object-options">
            {visibleOptions.length ? visibleOptions.map((option) => {
              const selected = selectedIds.has(objectIdentity(option.object));
              return (
                <button
                  aria-selected={selected}
                  className={selected ? "is-selected" : ""}
                  key={option.id}
                  role="option"
                  type="button"
                  onClick={() => {
                    if (model.multiple) {
                      const next = selected
                        ? selectedObjects.filter((object) => objectIdentity(object) !== objectIdentity(option.object))
                        : [...selectedObjects, option.object];
                      onInputDraftChange(inputId, JSON.stringify(next, null, 2));
                    } else {
                      onInputDraftChange(inputId, JSON.stringify(option.object, null, 2));
                      setOpen(false);
                      setFilter("");
                    }
                  }}
                >
                  <span>{option.label}</span>
                  <Icon icon={selected && model.multiple ? "tick" : "chevron-right"} />
                </button>
              );
            }) : (
              <small>{i18n.t("logic.noObjectOptions", { object: model.objectLabel })}</small>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function objectInputModel(
  input: LogicParameterDefinition,
  objectTypes: ObjectType[],
  objectRecords: PlatformObjectRecord[],
  i18n: ReturnType<typeof useI18n>
): LogicRunObjectInputModel | null {
  if ((input.type !== "object" && input.type !== "object_set") || !input.objectTypeId) return null;
  const objectType = findObjectType(objectTypes, input.objectTypeId, i18n);
  if (!objectType) return null;
  const objectLabel = logicDisplayText(objectType.label, i18n, objectType.name ?? objectType.id);
  const displayField = objectType.displayField || "name";
  const primaryKey = objectType.primaryKey || "id";
  const options = objectRecords.slice(0, 30).map((record, index) => {
    const displayValue = record.displayName
      ?? stringRecordValue(record.properties, displayField)
      ?? stringRecordValue(record.properties, primaryKey)
      ?? record.objectId;
    return {
      id: `${objectType.id}:record:${index}:${record.objectId}`,
      label: displayValue,
      object: {
        objectTypeId: record.objectTypeId,
        objectId: record.objectId
      }
    };
  });
  return {
    objectLabel,
    displayField,
    multiple: input.type === "object_set",
    primaryKey,
    options
  };
}

export function usePreviewObjectRecords(
  definition: LogicFunctionDefinition,
  ontology: OntologyRegistryResponse | null
): Record<string, PlatformObjectRecord[]> {
  const i18n = useI18n();
  const [recordsByInput, setRecordsByInput] = useState<Record<string, PlatformObjectRecord[]>>({});
  const objectInputs = useMemo(
    () => definition.inputs.flatMap((input) => {
      if ((input.type !== "object" && input.type !== "object_set") || !input.objectTypeId?.trim()) return [];
      const objectType = ontology
        ? findObjectType(ontology.objectTypes, input.objectTypeId, i18n)
        : null;
      return objectType ? [{ inputId: input.id, objectTypeId: objectType.id }] : [];
    }),
    [definition.inputs, i18n, ontology]
  );
  const projectId = definition.projectBinding?.projectId;

  useEffect(() => {
    if (!ontology || !projectId || !objectInputs.length) {
      setRecordsByInput({});
      return;
    }
    let cancelled = false;
    const scopedProjectId = projectId;
    async function loadRecords() {
      const entries = await Promise.all(objectInputs.map(async ({ inputId, objectTypeId }) => {
        try {
          const params = new URLSearchParams({
            objectTypeId,
            projectId: scopedProjectId,
            limit: "30"
          });
          const response = await apiGet<PlatformObjectQueryResponse>(`/api/objects?${params}`);
          return [inputId, response.items] as const;
        } catch {
          return [inputId, []] as const;
        }
      }));
      if (!cancelled) setRecordsByInput(Object.fromEntries(entries));
    }
    void loadRecords();
    return () => {
      cancelled = true;
    };
  }, [objectInputs, ontology, projectId]);

  return recordsByInput;
}

function parsedSelectedObjects(value: string, multiple: boolean): Array<Record<string, unknown>> {
  if (!value.trim()) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (multiple) {
      return Array.isArray(parsed)
        ? parsed.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object" && !Array.isArray(item)))
        : [];
    }
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? [parsed as Record<string, unknown>]
      : [];
  } catch {
    return [];
  }
}

function objectIdentity(object: Record<string, unknown>): string {
  const objectTypeId = typeof object.objectTypeId === "string" ? object.objectTypeId : "";
  const objectId = typeof object.objectId === "string" ? object.objectId : "";
  return objectId ? `${objectTypeId}:${objectId}` : "";
}

function selectedObjectLabel(
  selectedObjects: Array<Record<string, unknown>>,
  model: LogicRunObjectInputModel,
  i18n: ReturnType<typeof useI18n>
): string {
  if (!selectedObjects.length) return "";
  if (model.multiple) return `${i18n.t("logic.objectSet")} · ${i18n.number(selectedObjects.length)}`;
  const selected = selectedObjects[0];
  if (!selected) return "";
  const selectedOption = model.options.find((option) => objectIdentity(option.object) === objectIdentity(selected));
  if (selectedOption) return selectedOption.label;
  const properties = selected.properties && typeof selected.properties === "object" && !Array.isArray(selected.properties)
    ? selected.properties as Record<string, unknown>
    : {};
  const displayValue = selected.displayName
    ?? properties[model.displayField]
    ?? properties[model.primaryKey]
    ?? selected.objectId;
  return typeof displayValue === "string" ? displayValue : "";
}

function stringRecordValue(record: Record<string, unknown>, key: string): string | undefined {
  const direct = record[key];
  if (typeof direct === "string" && direct.trim()) return direct;
  const normalizedKey = normalizedRecordKey(key);
  const matchedKey = Object.keys(record).find((candidate) => normalizedRecordKey(candidate) === normalizedKey);
  const matchedValue = matchedKey ? record[matchedKey] : undefined;
  return typeof matchedValue === "string" && matchedValue.trim() ? matchedValue : undefined;
}

function normalizedRecordKey(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function findObjectType(
  objectTypes: ObjectType[],
  objectTypeId: string,
  i18n: ReturnType<typeof useI18n>
): ObjectType | null {
  const normalized = objectTypeId.trim().toLowerCase();
  return objectTypes.find((objectType) => {
    const label = logicDisplayText(objectType.label, i18n, objectType.name ?? objectType.id).toLowerCase();
    return objectType.id.toLowerCase() === normalized
      || (objectType.name ?? "").toLowerCase() === normalized
      || label === normalized;
  }) ?? null;
}
