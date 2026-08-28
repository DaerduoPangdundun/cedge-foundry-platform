import type { ActionStructFieldType } from "#shared/actions";
import { normalizedOntologyPhysicalType } from "#shared/ontology";
import type { ActionParameter, ActionType, ValueType } from "../../../shared/types";
import { actionTypeParametersRevisionPayload } from "./ActionTypeRevisionModel";

export interface ActionParameterInput {
  id?: string;
  label: string;
  description: string;
  type: NonNullable<ActionParameter["type"]>;
  required: boolean;
  inputMode: NonNullable<ActionParameter["inputMode"]>;
  visibility: NonNullable<ActionParameter["visibility"]>;
  enumValues: string[];
  allowMultiple?: boolean;
  mediaSourceRid?: string;
  objectType?: string;
  interfaceId?: string;
  allowedObjectTypeIds?: string[];
  structTypeId?: string;
  structFields?: ActionParameter["structFields"];
  typeClasses?: ActionParameter["typeClasses"];
  dropdown?: ActionParameter["dropdown"];
  defaultValue?: string;
  defaultValueDefinition?: ActionParameter["defaultValue"];
  overrides?: ActionParameter["overrides"];
}

export function actionTypeParameterRevisionPayload(
  actionType: ActionType,
  input: ActionParameterInput,
  layout: "form" | "table" = actionType.form?.layout ?? "form"
): Record<string, unknown> {
  const existing = actionType.parameters ?? [];
  const id = input.id?.trim() || uniqueParameterId(existing, identifier(input.label) || "parameter");
  const enumValues = uniqueStrings(input.enumValues);
  const existingParameter = existing.find((candidate) => candidate.id === id);
  const {
    defaultValue: _existingDefaultValue,
    description: _existingDescription,
    enumValues: _existingEnumValues,
    interfaceId: _existingInterfaceId,
    allowedObjectTypeIds: _existingAllowedObjectTypeIds,
    objectType: _existingObjectType,
    structTypeId: _existingStructTypeId,
    structFields: _existingStructFields,
    dropdown: _existingDropdown,
    allowMultiple: _existingAllowMultiple,
    mediaSourceRid: _existingMediaSourceRid,
    typeClasses: _existingTypeClasses,
    overrides: _existingOverrides,
    ...preservedParameter
  } = existingParameter ?? { id };
  const defaultValue = normalizedDefaultValue(input);
  const typeClasses = input.typeClasses ?? existingParameter?.typeClasses ?? [];
  const overrides = input.overrides ?? existingParameter?.overrides ?? [];
  const parameter: ActionParameter = {
    ...preservedParameter,
    id,
    label: input.label.trim() || id,
    type: input.inputMode === "multiple_choice"
      && (input.type === "string" || input.type === "enum")
      ? "enum"
      : input.type,
    required: input.required,
    ...(input.description.trim() ? { description: input.description.trim() } : {}),
    ...(enumValues.length ? { enumValues } : {}),
    ...(input.type === "attachment" && input.allowMultiple ? { allowMultiple: true } : {}),
    ...(input.type === "media_reference" && input.mediaSourceRid?.trim()
      ? { mediaSourceRid: input.mediaSourceRid.trim() }
      : {}),
    ...(input.objectType?.trim() ? { objectType: input.objectType.trim() } : {}),
    ...((input.type === "interface_ref" || input.type === "object_type") && input.interfaceId?.trim()
      ? { interfaceId: input.interfaceId.trim() }
      : {}),
    ...((input.type === "object_ref" || input.type === "interface_ref") && input.allowedObjectTypeIds?.length
      ? { allowedObjectTypeIds: [...new Set(input.allowedObjectTypeIds.map((id) => id.trim()).filter(Boolean))] }
      : {}),
    ...(input.type === "struct" && input.structTypeId?.trim()
      ? { structTypeId: input.structTypeId.trim() }
      : {}),
    ...(input.type === "struct" && input.structFields?.length
      ? { structFields: input.structFields }
      : {}),
    ...(typeClasses.length ? { typeClasses } : {}),
    ...(input.dropdown ? { dropdown: input.dropdown } : {}),
    ...(overrides.length ? { overrides } : {}),
    inputMode: input.inputMode,
    visibility: input.visibility,
    ...(defaultValue ? { defaultValue } : {})
  };
  const parameters = existingParameter
    ? existing.map((candidate) => candidate.id === id ? parameter : candidate)
    : [...existing, parameter];
  return actionTypeParametersRevisionPayload(actionType, parameters, layout);
}

export function moveActionTypeParameterRevisionPayload(
  actionType: ActionType,
  parameterId: string,
  direction: "up" | "down"
): Record<string, unknown> {
  const parameters = actionType.parameters ?? [];
  const order = orderedActionTypeParameters(actionType, parameters).map((parameter) => parameter.id);
  const index = order.indexOf(parameterId);
  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || targetIndex < 0 || targetIndex >= order.length) {
    throw new Error(`Parameter '${parameterId}' cannot move ${direction}.`);
  }
  [order[index], order[targetIndex]] = [order[targetIndex]!, order[index]!];
  const byId = new Map(parameters.map((parameter) => [parameter.id, parameter]));
  const reordered = order.flatMap((id) => byId.get(id) ?? []);
  const layout = actionType.form?.layout ?? "form";
  const orderedActionType: ActionType = {
    ...actionType,
    form: {
      ...actionType.form,
      layout,
      contentOrder: order
    },
    formContentOrder: order
  };
  return actionTypeParametersRevisionPayload(
    orderedActionType,
    reordered,
    layout
  );
}

export function orderedActionTypeParameters(
  actionType: ActionType,
  parameters: ActionParameter[] = actionType.parameters ?? []
): ActionParameter[] {
  const byId = new Map(parameters.map((parameter) => [parameter.id, parameter]));
  const configured = actionType.form?.contentOrder ?? actionType.formContentOrder ?? [];
  const configuredIds = new Set(configured);
  return [
    ...configured.flatMap((id) => byId.get(id) ?? []),
    ...parameters.filter((parameter) => !configuredIds.has(parameter.id))
  ];
}

const supportedStructFieldTypes = new Set<ActionStructFieldType>([
  "boolean",
  "date",
  "double",
  "geopoint",
  "integer",
  "long",
  "string",
  "timestamp"
]);

export function actionStructValueTypeOptions(valueTypes: ValueType[]): ValueType[] {
  return valueTypes.filter((valueType) =>
    normalizedOntologyPhysicalType(valueType.baseType) === "struct"
  );
}

export function actionStructParameterFields(
  valueTypes: ValueType[],
  structTypeId: string
): {
  fields: NonNullable<ActionParameter["structFields"]>;
  blockers: string[];
} {
  const structType = valueTypes.find((valueType) =>
    valueType.id === structTypeId
      && normalizedOntologyPhysicalType(valueType.baseType) === "struct"
  );
  if (!structType) {
    return { fields: [], blockers: [`Unknown Struct Value Type '${structTypeId}'.`] };
  }
  const byId = new Map(valueTypes.map((valueType) => [valueType.id, valueType]));
  const fields = new Map<string, NonNullable<ActionParameter["structFields"]>[number]>();
  const blockers: string[] = [];
  for (const constraint of structType.constraintDefinitions ?? []) {
    if (constraint.kind !== "struct_fields") continue;
    for (const [fieldId, fieldValueTypeId] of Object.entries(constraint.fieldValueTypeIds ?? {})) {
      const fieldType = normalizedOntologyPhysicalType(
        byId.get(fieldValueTypeId)?.baseType ?? fieldValueTypeId
      );
      if (!supportedStructFieldTypes.has(fieldType as ActionStructFieldType)) {
        blockers.push(
          `Struct field '${fieldId}' uses unsupported Action field type '${fieldType}'.`
        );
        continue;
      }
      fields.set(fieldId, {
        id: fieldId,
        label: humanizeFieldId(fieldId),
        type: fieldType as ActionStructFieldType,
        required: true
      });
    }
  }
  if (!fields.size && !blockers.length) {
    blockers.push(`Struct Value Type '${structTypeId}' has no governed struct_fields constraint.`);
  }
  return { fields: [...fields.values()], blockers };
}

function humanizeFieldId(value: string): string {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function normalizedDefaultValue(input: ActionParameterInput): ActionParameter["defaultValue"] | undefined {
  const definition = input.defaultValueDefinition;
  if (definition) {
    if (definition.kind === "static") {
      const value = String(definition.value ?? "").trim();
      return value ? { kind: "static", value: coerceStaticValue(value, input.type) } : undefined;
    }
    return definition;
  }
  return input.defaultValue?.trim()
    ? { kind: "static", value: coerceStaticValue(input.defaultValue, input.type) }
    : undefined;
}

function coerceStaticValue(value: string, type: ActionParameter["type"]): unknown {
  if (type === "number") {
    const numberValue = Number(value);
    return Number.isFinite(numberValue) ? numberValue : value;
  }
  if (type === "boolean") return value.toLowerCase() === "true";
  return value;
}

function uniqueParameterId(parameters: ActionParameter[], seed: string): string {
  if (!parameters.some((parameter) => parameter.id === seed)) return seed;
  let suffix = 2;
  while (parameters.some((parameter) => parameter.id === `${seed}_${suffix}`)) suffix += 1;
  return `${seed}_${suffix}`;
}

function identifier(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
