import type {
  OntologyActionSubmitterOption,
  OntologyGeneratedActionKind,
  OntologyObjectTypeCreationPreviewRequest,
  OntologyObjectTypeCreationPreviewResponse,
  OntologyObjectTypeCreationProperty
} from "#shared/ontology";

export const defaultObjectTypeCreationProperties: OntologyObjectTypeCreationProperty[] = [
  { id: "PrimaryKey", label: "Primary Key", type: "string", required: true, sourceField: "primary_key" }
];
export const defaultObjectTypeCreationBackingDatasetLocations = ["data", "ontology", "permissions", "drafts"];
export const defaultObjectTypeCreationBackingDatasetName = "platform_object_type";
export const defaultObjectTypeCreationBackingDatasetLocation = "data";
export const defaultObjectTypeCreationGroupIds: string[] = [];
export const defaultObjectTypeCreationInterfaceIds: string[] = [];
export const defaultObjectTypeCreationGeneratedActionKinds: OntologyGeneratedActionKind[] = ["create", "modify", "delete"];
export const defaultObjectTypeCreationIconColor = "#2d72d2";
export const defaultObjectTypeCreationDevelopmentStatus = "experimental" as const;
export const defaultObjectTypeCreationDisplayVisibility = "normal" as const;
export const defaultObjectTypeCreationSubmitterScopes: OntologyActionSubmitterOption[] = [];

const generatedActionKindSet = new Set<OntologyGeneratedActionKind>(defaultObjectTypeCreationGeneratedActionKinds);

export type ObjectTypeCreationPreviewBuildOptions = {
  now?: () => string;
};

function nowIso(): string {
  return new Date().toISOString();
}

export function slugifyObjectTypeId(value: string | undefined): string {
  const trimmed = (value ?? "").trim();
  const cleaned = trimmed
    .replace(/[^a-zA-Z0-9\s_-]/g, " ")
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
  if (!cleaned) return trimmed ? `ObjectType${stableObjectTypeSuffix(trimmed)}` : "NewObjectType";
  return /^[A-Za-z]/.test(cleaned) ? cleaned : `ObjectType${cleaned}`;
}

function stableObjectTypeSuffix(value: string): string {
  let hash = 2166136261;
  for (const char of value) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(36).toUpperCase().padStart(6, "0").slice(0, 6);
}

export function slugifyPropertyId(value: string | undefined): string {
  return (value ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    || "property";
}

export function slugifyDatasetName(value: string | undefined): string {
  return (value ?? "")
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^a-zA-Z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase()
    || "object_type_dataset";
}

export function pluralizeName(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (Array.from(trimmed).some((character) => (character.codePointAt(0) ?? 0) > 0x7f)) return trimmed;
  const match = /^(.*?)([A-Za-z]+)$/.exec(trimmed);
  if (!match) return trimmed;
  const [, prefix, word] = match;
  if (/[sxz]$/i.test(word) || /(sh|ch)$/i.test(word)) return `${prefix}${word}es`;
  if (/[^aeiou]y$/i.test(word)) return `${prefix}${word.slice(0, -1)}ies`;
  return `${prefix}${word}s`;
}

function selectedPropertyId(value: string | undefined, properties: OntologyObjectTypeCreationProperty[]): string | undefined {
  const selected = slugifyPropertyId(value);
  return properties.find((property) => property.id === selected)?.id;
}

function generatedActionId(objectTypeId: string, kind: OntologyGeneratedActionKind): string {
  return `${objectTypeId}.${kind}`;
}

function formatActionObjectName(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2 && /^[a-zA-Z0-9_-]+$/.test(parts[0])) {
    return `[${parts[0]}]${parts.slice(1).join("")}`;
  }
  return value.trim() || "ObjectType";
}

function defaultSubmitter(scope: OntologyObjectTypeCreationPreviewRequest["actionSubmission"] | undefined): {
  scope: "organization" | "group" | "user";
  principalId: string;
} {
  return {
    scope: scope?.scope ?? "user",
    principalId: scope?.principalId?.trim() || ""
  };
}

function normalizedBackingMode(value: unknown): "generated" | "existing" {
  return value === "existing" ? "existing" : "generated";
}

function normalizedOptionalString(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function normalizedBackingDatasetLocation(value: string | undefined): string {
  const requested = normalizedOptionalString(value);
  if (!requested) return defaultObjectTypeCreationBackingDatasetLocation;
  if (defaultObjectTypeCreationBackingDatasetLocations.includes(requested)) return requested;
  return requested.includes("/") ? requested.replace(/\/+$/g, "") : defaultObjectTypeCreationBackingDatasetLocation;
}

function normalizedIconColor(value: string | undefined): string {
  const trimmed = value?.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed ?? "") ? trimmed!.toLowerCase() : defaultObjectTypeCreationIconColor;
}

function normalizedDevelopmentStatus(
  value: OntologyObjectTypeCreationPreviewRequest["developmentStatus"]
): NonNullable<OntologyObjectTypeCreationPreviewRequest["developmentStatus"]> {
  return value === "promoted" || value === "active" || value === "deprecated" || value === "example"
    ? value
    : defaultObjectTypeCreationDevelopmentStatus;
}

function normalizedDisplayVisibility(
  value: OntologyObjectTypeCreationPreviewRequest["displayVisibility"]
): NonNullable<OntologyObjectTypeCreationPreviewRequest["displayVisibility"]> {
  return value === "prominent" || value === "hidden" ? value : defaultObjectTypeCreationDisplayVisibility;
}

function normalizedStringList(value: string[] | undefined, fallback: string[]): string[] {
  const values = value === undefined ? fallback : value;
  return Array.from(new Set(values.map((item) => item.trim()).filter(Boolean)));
}

function normalizedGeneratedActionKinds(value: unknown): OntologyGeneratedActionKind[] {
  if (!Array.isArray(value)) return defaultObjectTypeCreationGeneratedActionKinds;
  const kinds = value.filter((item): item is OntologyGeneratedActionKind => generatedActionKindSet.has(item as OntologyGeneratedActionKind));
  return [...new Set(kinds)];
}

function normalizeProperties(request: OntologyObjectTypeCreationPreviewRequest): OntologyObjectTypeCreationProperty[] {
  if (!request.properties?.length) return defaultObjectTypeCreationPropertiesForName(request.name);
  const requested = request.properties;
  const normalizedPrimaryKey = slugifyPropertyId(request.primaryKey ?? requested.find((property) => property.required)?.id ?? requested[0]?.id);
  return requested
    .filter((property) => property.id.trim())
    .map((property) => {
      const id = slugifyPropertyId(property.id);
      return {
        ...property,
        id,
        apiName: property.apiName?.trim() || id,
        label: property.label?.trim() || property.id.trim(),
        required: Boolean(property.required || id === normalizedPrimaryKey),
        sourceField: property.sourceField?.trim() || id,
        developmentStatus: property.developmentStatus ?? defaultObjectTypeCreationDevelopmentStatus,
        displayVisibility: property.displayVisibility ?? defaultObjectTypeCreationDisplayVisibility
      };
    });
}

export function defaultObjectTypeCreationPropertiesForName(name: string | undefined): OntologyObjectTypeCreationProperty[] {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  const base = parts.at(-1) ?? "Primary";
  const label = `${base.charAt(0).toUpperCase()}${base.slice(1)} ID`;
  const id = slugifyPropertyId(label);
  return [{
    id,
    apiName: id,
    label,
    type: "string",
    required: true,
    sourceField: "primary-key",
    developmentStatus: defaultObjectTypeCreationDevelopmentStatus,
    displayVisibility: defaultObjectTypeCreationDisplayVisibility
  }];
}

export function buildOntologyObjectTypeCreationPreview(
  request: OntologyObjectTypeCreationPreviewRequest = {},
  options: ObjectTypeCreationPreviewBuildOptions = {}
): OntologyObjectTypeCreationPreviewResponse {
  const name = request.name?.trim() || "New object type";
  const objectTypeId = slugifyObjectTypeId(request.id?.trim() || name);
  const backingMode = normalizedBackingMode(request.backingMode);
  const properties = normalizeProperties(request);
  const primaryKey = selectedPropertyId(request.primaryKey, properties)
    ?? properties.find((property) => property.required)?.id
    ?? properties[0]?.id;
  const titleProperty = selectedPropertyId(request.titleProperty, properties)
    ?? properties.find((property) => ["name", "title", "number"].includes(property.id.toLowerCase()))?.id;
  const datasourceId = normalizedOptionalString(request.datasourceId);
  const backingDatasetName = slugifyDatasetName(request.backingDatasetName || name || objectTypeId);
  const backingDatasetLocation = normalizedBackingDatasetLocation(request.backingDatasetLocation);
  const permissionDatasetLocation = normalizedOptionalString(request.permissionDatasetLocation)
    || `${backingDatasetLocation}/${backingDatasetName}`;
  const groupIds = normalizedStringList(request.groupIds, defaultObjectTypeCreationGroupIds);
  const interfaceIds = normalizedStringList(request.interfaceIds, defaultObjectTypeCreationInterfaceIds);
  const generatedActionKinds = normalizedGeneratedActionKinds(request.generatedActionKinds);
  const actionIds = generatedActionKinds.map((kind) => generatedActionId(objectTypeId, kind));
  const actionObjectName = formatActionObjectName(name);
  const actionSubmission = defaultSubmitter(request.actionSubmission);

  return {
    ok: true,
    kind: "ontology_object_type_creation_preview",
    generatedAt: options.now?.() ?? nowIso(),
    defaults: {
      properties: defaultObjectTypeCreationPropertiesForName(name),
      backingDatasetName: defaultObjectTypeCreationBackingDatasetName,
      backingDatasetLocation: defaultObjectTypeCreationBackingDatasetLocation,
      backingDatasetLocations: defaultObjectTypeCreationBackingDatasetLocations,
      developmentStatus: defaultObjectTypeCreationDevelopmentStatus,
      displayVisibility: defaultObjectTypeCreationDisplayVisibility,
      groupIds: defaultObjectTypeCreationGroupIds,
      interfaceIds: defaultObjectTypeCreationInterfaceIds,
      generatedActionKinds: defaultObjectTypeCreationGeneratedActionKinds,
      submitterScopes: defaultObjectTypeCreationSubmitterScopes
    },
    normalized: {
      backingMode,
      datasourceId: backingMode === "existing" ? datasourceId : undefined,
      backingDatasetName: backingMode === "generated" ? backingDatasetName : undefined,
      backingDatasetLocation: backingMode === "generated" ? backingDatasetLocation : undefined,
      permissionDatasetLocation: backingMode === "generated" ? permissionDatasetLocation : undefined,
      name,
      pluralName: request.pluralName?.trim() || pluralizeName(name),
      icon: request.icon?.trim() || "cube",
      iconColor: normalizedIconColor(request.iconColor),
      developmentStatus: normalizedDevelopmentStatus(request.developmentStatus),
      displayVisibility: normalizedDevelopmentStatus(request.developmentStatus) === "promoted"
        ? "prominent"
        : normalizedDisplayVisibility(request.displayVisibility),
      groupIds,
      id: objectTypeId,
      description: request.description?.trim() ?? "",
      properties,
      primaryKey,
      titleProperty,
      interfaceIds,
      generatedActionKinds,
      actionSubmission,
      actionIds
    },
    generatedActions: generatedActionKinds.map((kind) => ({
      kind,
      id: generatedActionId(objectTypeId, kind),
      objectTypeId,
      objectName: actionObjectName,
      propertyIds: properties.map((property) => property.id),
      primaryKey
    })),
    provenance: {
      provider: "ontology_creation_policy",
      diagnostics: []
    }
  };
}
