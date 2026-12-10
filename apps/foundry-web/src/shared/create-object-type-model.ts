import type {
  CreateObjectTypeProperty,
  CreateObjectTypeWizardValue,
  DataSource,
  ProjectResourceBinding,
  Selection
} from "./types";
import { pluralizeObjectName } from "./ontology-model";

export type CreateObjectTypeInitialState = Partial<Omit<CreateObjectTypeWizardValue, "backingMode">> & {
  backingMode?: CreateObjectTypeWizardValue["backingMode"];
  datasource?: DataSource;
  projectBinding?: ProjectResourceBinding;
};

const defaultObjectTypeIconColor = "#2d72d2";

export function createObjectTypeInitialStateFromSelection(selection: Selection): CreateObjectTypeInitialState | null {
  if (selection?.type !== "datasetObjectCreateRequest" || !isPlainRecord(selection.payload)) return null;
  const payload = selection.payload;
  if (payload.kind !== "objectType") return null;
  const datasource = dataSourceFromUnknown(payload.datasource);
  const datasourceId = textValue(payload.datasourceId) ?? datasource?.id;
  const name = textValue(payload.title) ?? textValue(payload.name) ?? "Dataset Object";
  const explicitPluralName = textValue(payload.pluralName);
  const displayNames = inferObjectTypeDisplayNames(name, explicitPluralName);
  const properties = createObjectTypePropertiesFromUnknown(payload.properties);
  const generatedActionKinds = generatedActionKindsFromUnknown(payload.generatedActionKinds);
  return {
    backingMode: datasourceId ? "existing" : "generated",
    datasource,
    datasourceId,
    description: textValue(payload.description) ?? "",
    developmentStatus: developmentStatusValue(payload.developmentStatus) ?? "experimental",
    displayVisibility: displayVisibilityValue(payload.displayVisibility) ?? "normal",
    icon: textValue(payload.icon) ?? "cube",
    iconColor: normalizeObjectTypeIconColor(textValue(payload.iconColor)),
    id: textValue(payload.id) ?? slugifyObjectTypeId(displayNames.name),
    name: displayNames.name,
    pluralName: displayNames.pluralName,
    primaryKey: selectedPropertyId(textValue(payload.primaryKey) ?? "", properties) ?? properties.find((property) => property.required)?.id ?? properties[0]?.id,
    projectBinding: projectBindingFromUnknown(payload),
    properties,
    ...(generatedActionKinds !== undefined ? { generatedActionKinds } : {}),
    titleProperty: selectedPropertyId(textValue(payload.titleProperty) ?? "", properties) ?? properties.find((property) => !property.required && property.type === "string")?.id ?? properties[0]?.id
  };
}

function inferObjectTypeDisplayNames(value: string, explicitPluralName: string | undefined): { name: string; pluralName: string } {
  const name = value.trim() || "Dataset Object";
  if (explicitPluralName) return { name, pluralName: explicitPluralName };
  const singularName = singularizeDisplayName(name);
  if (singularName && singularName !== name) return { name: singularName, pluralName: name };
  if (isInvariantDisplayName(name)) return { name, pluralName: name };
  return { name, pluralName: pluralizeObjectName(name) };
}

function singularizeDisplayName(value: string): string | null {
  const match = /^(.*?)([A-Za-z][A-Za-z0-9_-]*)$/.exec(value.trim());
  if (!match) return null;
  const [, prefix, token] = match;
  const singularToken = singularizeWord(token);
  return singularToken ? `${prefix}${singularToken}` : null;
}

function singularizeWord(value: string): string | null {
  const lower = value.toLowerCase();
  if (isInvariantWord(lower) || lower.endsWith("ss") || lower.endsWith("us") || lower.endsWith("sis")) return null;
  if (lower.endsWith("ies") && value.length > 3) return `${value.slice(0, -3)}y`;
  if (/(ches|shes|xes|zes|sses)$/i.test(value)) return value.slice(0, -2);
  if (lower.endsWith("s") && value.length > 1) return value.slice(0, -1);
  return null;
}

function isInvariantDisplayName(value: string): boolean {
  const match = /([A-Za-z][A-Za-z0-9_-]*)$/.exec(value.trim());
  return Boolean(match && isInvariantWord(match[1].toLowerCase()));
}

function isInvariantWord(value: string): boolean {
  return value === "sales" || value === "news" || value === "analytics" || value === "series" || value === "species";
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stringArrayValue(value: unknown): string[] {
  return Array.isArray(value) ? value.map(textValue).filter((item): item is string => Boolean(item)) : [];
}

function generatedActionKindsFromUnknown(value: unknown): CreateObjectTypeWizardValue["generatedActionKinds"] | undefined {
  if (!Array.isArray(value)) return undefined;
  return stringArrayValue(value).filter((item): item is NonNullable<CreateObjectTypeWizardValue["generatedActionKinds"]>[number] =>
    item === "create" || item === "modify" || item === "delete"
  );
}

function developmentStatusValue(value: unknown): CreateObjectTypeWizardValue["developmentStatus"] | undefined {
  return value === "promoted" || value === "active" || value === "experimental" || value === "deprecated" || value === "example"
    ? value
    : undefined;
}

function propertyDevelopmentStatusValue(value: unknown): CreateObjectTypeProperty["developmentStatus"] | undefined {
  return value === "active" || value === "experimental" || value === "deprecated" || value === "example"
    ? value
    : undefined;
}

function displayVisibilityValue(value: unknown): CreateObjectTypeWizardValue["displayVisibility"] | undefined {
  return value === "prominent" || value === "normal" || value === "hidden" ? value : undefined;
}

function dataSourceFromUnknown(value: unknown): DataSource | undefined {
  if (!isPlainRecord(value)) return undefined;
  const id = textValue(value.id);
  if (!id) return undefined;
  const status = value.status === "partial" || value.status === "blocked" ? value.status : "ready";
  return {
    id,
    label: textValue(value.label) ?? textValue(value.name) ?? id,
    name: textValue(value.name) ?? textValue(value.label) ?? id,
    kind: textValue(value.kind) ?? "uploaded-dataset",
    status,
    ...(value.objectBackingMode === "dataset" || value.objectBackingMode === "restricted_view" || value.objectBackingMode === "streaming"
      ? { objectBackingMode: value.objectBackingMode }
      : {}),
    ...(value.objectStorageVersion === "osv2" ? { objectStorageVersion: value.objectStorageVersion } : {}),
    description: textValue(value.description) ?? "",
    evidence: stringArrayValue(value.evidence),
    coverage: stringArrayValue(value.coverage),
    gaps: stringArrayValue(value.gaps)
  };
}

function projectBindingFromUnknown(value: Record<string, unknown>): ProjectResourceBinding | undefined {
  const nested = isPlainRecord(value.projectBinding) ? value.projectBinding : {};
  const projectId = textValue(value.projectId) ?? textValue(nested.projectId);
  if (!projectId) return undefined;
  return {
    projectId,
    ...(textValue(value.resourceId) ?? textValue(nested.resourceId) ? { resourceId: textValue(value.resourceId) ?? textValue(nested.resourceId) } : {}),
    ...(textValue(value.resourceType) ?? textValue(nested.resourceType) ? { resourceType: textValue(value.resourceType) ?? textValue(nested.resourceType) } : {}),
    ...(textValue(value.resourceName) ?? textValue(nested.resourceName) ? { resourceName: textValue(value.resourceName) ?? textValue(nested.resourceName) } : {}),
    ...(textValue(value.source) ?? textValue(nested.source) ? { source: textValue(value.source) ?? textValue(nested.source) } : {})
  };
}

function createObjectTypePropertiesFromUnknown(value: unknown): CreateObjectTypeProperty[] {
  if (!Array.isArray(value)) return [];
  const usedIds = new Set<string>();
  const properties: CreateObjectTypeProperty[] = [];
  value.forEach((item, index) => {
    if (!isPlainRecord(item)) return;
    const baseId = slugifyPropertyId(textValue(item.id) ?? textValue(item.label) ?? `property_${index + 1}`);
    const id = uniquePropertyId(baseId, usedIds);
    properties.push({
      id,
      apiName: textValue(item.apiName) ?? id,
      label: textValue(item.label) ?? id,
      required: Boolean(item.required),
      sourceField: textValue(item.sourceField) ?? id,
      type: textValue(item.type) ?? "string",
      developmentStatus: propertyDevelopmentStatusValue(item.developmentStatus) ?? "experimental",
      displayVisibility: displayVisibilityValue(item.displayVisibility) ?? "normal"
    });
  });
  return properties;
}

function selectedPropertyId(value: string, properties: CreateObjectTypeProperty[]): string | undefined {
  const selected = slugifyPropertyId(value);
  return properties.find((property) => property.id === selected)?.id;
}

function slugifyObjectTypeId(value: string): string {
  const trimmed = value.trim();
  const cleaned = value
    .replace(/[^a-zA-Z0-9\s_-]/g, " ")
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
  if (!cleaned) return trimmed ? `ObjectType${stableObjectTypeSuffix(trimmed)}` : "NewObjectType";
  return /^[A-Za-z]/.test(cleaned) ? cleaned : `ObjectType${cleaned}`;
}

function normalizeObjectTypeIconColor(value: string | undefined): string {
  const trimmed = value?.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed ?? "") ? trimmed!.toLowerCase() : defaultObjectTypeIconColor;
}

function stableObjectTypeSuffix(value: string): string {
  let hash = 2166136261;
  for (const char of value) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(36).toUpperCase().padStart(6, "0").slice(0, 6);
}

function slugifyPropertyId(value: string): string {
  return value
    .trim()
    .replace(/[^a-zA-Z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    || "property";
}

function uniquePropertyId(baseId: string, usedIds: Set<string>): string {
  let id = baseId;
  let suffix = 2;
  while (usedIds.has(id)) {
    id = `${baseId}_${suffix}`;
    suffix += 1;
  }
  usedIds.add(id);
  return id;
}
