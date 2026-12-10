import { isPlatformNumericValueType, matchesPlatformNumericValueType } from "#shared";
import { normalizedOntologyPhysicalType, ontologySupportedPropertyTypes } from "#shared/ontology";
import type { ValueType } from "../../../shared/types";
import type { OntologyAuxiliaryResourceForm } from "./OntologyAuxiliaryResourceModel";

type ConstraintDefinition = Record<string, unknown>;
type PreviewConstraint = ConstraintDefinition | NonNullable<ValueType["constraintDefinitions"]>[number];

export type ValueTypePreviewIssue =
  | "enum"
  | "range"
  | "regex"
  | "number"
  | "boolean"
  | "date"
  | "rid"
  | "uuid"
  | "array"
  | "arrayUnique"
  | "arrayNested"
  | "struct"
  | "structField"
  | "string";

export type ValueTypePreviewValidation = {
  valid: boolean;
  issues: ValueTypePreviewIssue[];
};

const enumTypes = new Set(["string", "boolean", "decimal", "double", "float", "integer", "short"]);
const rangeTypes = new Set(["string", "array", "date", "timestamp", "decimal", "double", "float", "integer", "short"]);
const physicalTypes = new Set<string>(ontologySupportedPropertyTypes);
const resourceIdentifier = /^ri\.[a-z][a-z0-9-]*\.(?:[a-z0-9][a-z0-9-]*)?\.[a-z][a-z0-9-]*\.[A-Za-z0-9._-]+$/u;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;

export function valueTypeConstraintAvailability(baseType: string) {
  const type = normalizedOntologyPhysicalType(baseType);
  return {
    enum: enumTypes.has(type),
    range: rangeTypes.has(type),
    stringFormat: type === "string",
    array: type === "array",
    struct: type === "struct"
  };
}

export function valueTypeBaseTypePatch(form: OntologyAuxiliaryResourceForm, nextType: string): Partial<OntologyAuxiliaryResourceForm> {
  const previous = normalizedOntologyPhysicalType(form.propertyType);
  const next = normalizedOntologyPhysicalType(nextType);
  if (previous === next) return { propertyType: nextType };
  const available = valueTypeConstraintAvailability(next);
  const numericToNumeric = isNumericType(previous) && isNumericType(next);
  return {
    propertyType: nextType,
    ...(available.enum && numericToNumeric ? {} : { enumValues: "" }),
    ...(available.range && numericToNumeric ? {} : { rangeMin: "", rangeMax: "" }),
    ...(available.stringFormat ? {} : { regexPattern: "", ridConstraintEnabled: false, uuidConstraintEnabled: false }),
    ...(available.array ? {} : { arrayUniqueConstraintEnabled: false, nestedValueTypeId: "" }),
    ...(available.struct ? {} : { structFieldValueTypes: "" })
  };
}

export function valueTypePreviewDraftValue(form: OntologyAuxiliaryResourceForm): string | number | boolean | undefined {
  const raw = form.previewValue.trim();
  if (!raw) return undefined;
  const type = normalizedOntologyPhysicalType(form.propertyType);
  const sample = typedSample(raw, type);
  if (typeof sample === "boolean" || (typeof sample === "number" && Number.isFinite(sample))) return sample;
  return raw;
}

export function valueTypePreviewValidation(
  form: OntologyAuxiliaryResourceForm,
  valueTypes: readonly ValueType[] = []
): ValueTypePreviewValidation {
  const raw = form.previewValue.trim();
  if (!raw) return { valid: true, issues: [] };
  const type = normalizedOntologyPhysicalType(form.propertyType);
  const byId = new Map(valueTypes.map((valueType) => [valueType.id, valueType]));
  const path = new Set([form.id.trim()]);
  const issues = sampleIssues(type, typedSample(raw, type), valueTypeConstraintDefinitions(form, form.id), byId, path);
  return { valid: issues.length === 0, issues };
}

function sampleIssues(
  type: string,
  value: unknown,
  constraints: readonly PreviewConstraint[],
  byId: ReadonlyMap<string, ValueType>,
  path: ReadonlySet<string>
): ValueTypePreviewIssue[] {
  const baseIssue = sampleBaseIssue(type, value);
  if (baseIssue) return [baseIssue];
  const issues = new Set<ValueTypePreviewIssue>();
  for (const constraint of constraints) {
    const issue = constraintIssue(type, value, constraint, byId, path);
    if (issue) issues.add(issue);
  }
  return [...issues];
}

function sampleBaseIssue(type: string, value: unknown): ValueTypePreviewIssue | undefined {
  if (isNumericType(type) && !matchesNumericType(type, value)) return "number";
  if (type === "string" && typeof value !== "string") return "string";
  if (type === "boolean" && typeof value !== "boolean") return "boolean";
  if (isTemporalType(type) && !(typeof value === "string" && Number.isFinite(Date.parse(value)))) return "date";
  if (type === "array" && !Array.isArray(value)) return "array";
  if (type === "struct" && !isRecord(value)) return "struct";
  return undefined;
}

function constraintIssue(
  type: string,
  value: unknown,
  rule: PreviewConstraint,
  byId: ReadonlyMap<string, ValueType>,
  path: ReadonlySet<string>
): ValueTypePreviewIssue | undefined {
  switch (rule.kind) {
    case "enum": {
      if (!Array.isArray(rule.values) || !rule.values.length) return;
      const matches = rule.values.some((entry) => typeof entry === "string" && (
        type === "string" && typeof value === "string" && rule.caseSensitive === false
          ? entry.toLowerCase() === value.toLowerCase()
          : typedSample(entry, type) === value
      ));
      return matches ? undefined : "enum";
    }
    case "range":
      return inRange(type, value, rule) ? undefined : "range";
    case "regex": {
      if (typeof rule.pattern !== "string" || typeof value !== "string") return "regex";
      try {
        const pattern = rule.fullMatch === true ? `^(?:${rule.pattern})$` : rule.pattern;
        return new RegExp(pattern).test(value) ? undefined : "regex";
      } catch {
        return "regex";
      }
    }
    case "rid":
      return typeof value === "string" && resourceIdentifier.test(value) ? undefined : "rid";
    case "uuid":
      return typeof value === "string" && uuid.test(value) ? undefined : "uuid";
    case "array_unique":
      return Array.isArray(value) && new Set(value.map(jsonValueKey)).size === value.length ? undefined : "arrayUnique";
    case "array_nested": {
      const id = rule.nestedValueTypeId;
      return typeof id === "string" && Array.isArray(value)
        && value.every((item) => matchesReference(id, item, byId, path)) ? undefined : "arrayNested";
    }
    case "struct_fields": {
      if (!isRecord(value) || !isRecord(rule.fieldValueTypeIds)) return "struct";
      const fields = Object.entries(rule.fieldValueTypeIds);
      if (fields.some(([field]) => !Object.hasOwn(value, field))) return "struct";
      return fields.every(([field, id]) => typeof id === "string" && matchesReference(id, value[field], byId, path))
        ? undefined : "structField";
    }
  }
}

function matchesReference(id: string, value: unknown, byId: ReadonlyMap<string, ValueType>, path: ReadonlySet<string>): boolean {
  if (path.has(id)) return false;
  const referenced = byId.get(id);
  if (referenced) {
    const type = normalizedOntologyPhysicalType(referenced.baseType);
    return sampleIssues(type, value, referenced.constraintDefinitions ?? [], byId, new Set([...path, id])).length === 0;
  }
  const physicalType = normalizedOntologyPhysicalType(id.replace(/^type:/u, ""));
  return physicalTypes.has(physicalType) && !sampleBaseIssue(physicalType, value);
}

function inRange(type: string, value: unknown, rule: PreviewConstraint): boolean {
  const size = Array.isArray(value) || (type === "string" && typeof value === "string") ? value.length : undefined;
  const measured = size ?? rangeBoundary(type, value);
  if (!Number.isFinite(measured)) return false;
  return (rule.min === undefined || measured >= rangeBoundary(type, rule.min))
    && (rule.max === undefined || measured <= rangeBoundary(type, rule.max));
}

function rangeBoundary(type: string, value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value !== "string" || !value.trim()) return NaN;
  return isTemporalType(type) ? Date.parse(value) : Number(value);
}

function typedSample(raw: string, type: string): unknown {
  if (isNumericType(type)) return Number(raw);
  if (type === "boolean") return raw === "true" ? true : raw === "false" ? false : raw;
  if (type !== "array" && type !== "struct") return raw;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return type === "array" && !/^[\[{]/u.test(raw) ? csv(raw) : raw;
  }
}

function isNumericType(type: string): boolean {
  return type === "byte" || type === "decimal" || isPlatformNumericValueType(type);
}

function isTemporalType(type: string): boolean {
  return type === "date" || type === "timestamp";
}

function matchesNumericType(type: string, value: unknown): boolean {
  if (isPlatformNumericValueType(type)) return matchesPlatformNumericValueType(value, type);
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  return type === "decimal" || (Number.isInteger(value) && value >= -128 && value <= 127);
}

function jsonValueKey(value: unknown) {
  return JSON.stringify(value, (_key, item: unknown) => isRecord(item)
    ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]]))
    : item);
}

export function valueTypeConstraintDefinitions(form: OntologyAuxiliaryResourceForm, id: string): ConstraintDefinition[] {
  const previous = preservedConstraintDefinitions(form.preservedConstraintDefinitions);
  const editableKinds = ["enum", "range", "regex", "rid", "uuid", "array_unique", "array_nested", "struct_fields"];
  const definitions = previous.filter((rule) => !editableKinds.includes(String(rule.kind)));
  const enumValues = csv(form.enumValues);
  if (enumValues.length) {
    const caseSensitive = previous.find((rule) => rule.kind === "enum")?.caseSensitive;
    definitions.push({ id: `${id}:enum`, kind: "enum", values: enumValues,
      ...(typeof caseSensitive === "boolean" ? { caseSensitive } : {}) });
  }
  const min = form.rangeMin.trim();
  const max = form.rangeMax.trim();
  if (min || max) {
    definitions.push({ id: `${id}:range`, kind: "range",
      ...(min ? { min: serializeRangeBoundary(min) } : {}),
      ...(max ? { max: serializeRangeBoundary(max) } : {}) });
  }
  const pattern = form.regexPattern.trim();
  if (pattern) {
    const fullMatch = previous.find((rule) => rule.kind === "regex")?.fullMatch === true;
    definitions.push({ id: `${id}:regex`, kind: "regex", pattern, fullMatch });
  }
  if (form.ridConstraintEnabled) definitions.push({ id: `${id}:rid`, kind: "rid" });
  if (form.uuidConstraintEnabled) definitions.push({ id: `${id}:uuid`, kind: "uuid" });
  if (form.arrayUniqueConstraintEnabled) definitions.push({ id: `${id}:array-unique`, kind: "array_unique" });
  const nestedValueTypeId = form.nestedValueTypeId?.trim();
  if (nestedValueTypeId) definitions.push({ id: `${id}:array-nested`, kind: "array_nested", nestedValueTypeId });
  const fieldValueTypeIds = parseStructFieldValueTypes(form.structFieldValueTypes);
  if (Object.keys(fieldValueTypeIds).length) definitions.push({ id: `${id}:struct-fields`, kind: "struct_fields", fieldValueTypeIds });
  return definitions;
}

function serializeRangeBoundary(raw: string): string | number {
  const numeric = Number(raw);
  return Number.isFinite(numeric) ? numeric : raw;
}

function preservedConstraintDefinitions(raw: string | undefined): ConstraintDefinition[] {
  if (!raw?.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is ConstraintDefinition => isRecord(item) && typeof item.id === "string" && typeof item.kind === "string");
  } catch {
    return [];
  }
}

function parseStructFieldValueTypes(raw = ""): Record<string, string> {
  const fields: Array<[string, string]> = [];
  for (const line of raw.split(/[\n;,]+/u)) {
    const separator = line.indexOf("=");
    if (separator < 0) continue;
    const fieldId = line.slice(0, separator).trim();
    const valueTypeId = line.slice(separator + 1).trim();
    if (fieldId && valueTypeId) fields.push([fieldId, valueTypeId]);
  }
  return Object.fromEntries(fields);
}

function csv(value: string): string[] {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
