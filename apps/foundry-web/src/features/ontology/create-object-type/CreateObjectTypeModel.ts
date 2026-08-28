import type {
  OntologyObjectTypeCreationPreviewRequest,
  OntologyObjectTypeCreationPreviewResponse
} from "#shared/ontology";
import type { MessageKey } from "../../../i18n";
import type { I18nApi } from "../../../i18n";
import type { ActionSubmitterPrincipal, ActionSubmitterScope, ActionType, CreateObjectTypeProperty, CreateObjectTypeWizardValue, DataSource, FileExplorerRecord, GeneratedActionKind, OntologyGroup, OntologyInterface, OntologySourceMapping, ValueType } from "../../../shared/types";
import { sourceDescription, sourceDisplayName } from "../../../shared/foundry-model";
import type { CreateObjectTypeInitialState } from "../../../shared/create-object-type-model";

export type CreateObjectTypeDialogProps = {
  actionTypes: ActionType[];
  dataSources: DataSource[];
  groups: OntologyGroup[];
  interfaces: OntologyInterface[];
  valueTypes?: ValueType[];
  projectOptions: FileExplorerRecord[];
  sourceMappings: OntologySourceMapping[];
  submitterPrincipals: ActionSubmitterPrincipal[];
  existingObjectTypeIds?: string[];
  initialState?: CreateObjectTypeInitialState | null;
  open: boolean;
  projectContext?: FileExplorerRecord | null;
  saving: boolean;
  onClose: () => void;
  onCreate: (value: CreateObjectTypeWizardValue) => void;
};

export const steps = [
  { id: "datasource", titleKey: "objectWizard.step.datasource" },
  { id: "metadata", titleKey: "objectWizard.step.metadata" },
  { id: "properties", titleKey: "objectWizard.step.properties" },
  { id: "actions", titleKey: "objectWizard.step.actions" },
  { id: "saveLocation", titleKey: "objectWizard.step.saveLocation" }
] as const;
export const maxCreateObjectTypeStepIndex = steps.length - 1;
const createObjectTypeStepTitleKeys: MessageKey[] = [
  "objectWizard.datasourceTitle",
  "objectWizard.metadataTitle",
  "objectWizard.propertiesTitle",
  "objectWizard.actionsTitle",
  "objectWizard.saveLocationTitle"
];

export const defaultProperties: CreateObjectTypeProperty[] = [
  { id: "Primary Key", label: "Primary Key", type: "string", required: true, sourceField: "primary-key" }
];

export const defaultBackingDatasetLocations = ["data", "ontology", "permissions", "drafts"];
export const defaultBackingDatasetName = "platform_object_type";
export const defaultGeneratedActionKinds: GeneratedActionKind[] = ["create", "modify", "delete"];
export const defaultObjectTypeIconColor = "#2d72d2";
export const objectTypeIconPalette = [
  "#2d72d2",
  "#1c8dd6",
  "#14b8a6",
  "#8fc93a",
  "#6f5fba",
  "#9b72d0",
  "#d45087",
  "#db2c6f",
  "#f59e2e",
  "#e85d3f",
  "#a87952",
  "#111827"
];
export const objectTypeIconOptions = [
  "flash",
  "cube",
  "cubes",
  "cube-add",
  "applications",
  "database",
  "th",
  "diagram-tree",
  "git-merge",
  "flows",
  "flow-linear",
  "layers",
  "new-layers",
  "endorsed",
  "office",
  "people",
  "user",
  "learning",
  "briefcase",
  "shopping-cart",
  "truck",
  "map",
  "locate",
  "build",
  "control",
  "timeline-line-chart",
  "tag",
  "citation",
  "document",
  "folder-close",
  "globe-network",
  "widget",
  "function",
  "numerical",
  "code",
  "graph",
  "heatmap",
  "panel-table"
];
export const submitterLabelKeys: Record<ActionSubmitterScope, MessageKey> = {
  organization: "objectWizard.submitterOrganization",
  group: "objectWizard.submitterGroup",
  user: "objectWizard.submitterUser"
};
export const submitterDetailKeys: Record<ActionSubmitterScope, MessageKey> = {
  organization: "objectWizard.submitterDetail.organization",
  group: "objectWizard.submitterDetail.group",
  user: "objectWizard.submitterDetail.user"
};

export type CreateObjectTypeStepValidityInput = {
  backingMode: CreateObjectTypeWizardValue["backingMode"];
  generatedActionKinds: GeneratedActionKind[];
  hasBackingDataset: boolean;
  hasDuplicatePropertyIds: boolean;
  hasValidPropertyConfigurations?: boolean;
  hasPrimaryKeyProperty: boolean;
  hasSelectedDatasource: boolean;
  hasTitleProperty: boolean;
  hasSaveLocation: boolean;
  hasValidActionSubmitter?: boolean;
  id: string;
  name: string;
  pluralName: string;
};

export type CreateObjectTypeStepIssuesInput = CreateObjectTypeStepValidityInput & {
  activeStep: number;
  i18n: I18nApi;
  propertyCount: number;
};

export type CreateObjectTypeStepClassInput = {
  activeStep: number;
  canNavigate: boolean;
  index: number;
  valid: boolean;
};

export type CreateObjectTypeSubmitterScopeOption = {
  scope: ActionSubmitterScope;
  icon: string;
  principalId: string;
  label?: string;
  labelKey: MessageKey;
};

export type CreateObjectTypeDatasourceOption = {
  columnCount: number;
  description?: string;
  id: string;
  kind: string;
  label: string;
  projectId?: string;
  resourceName?: string;
  schemaStatus: "available" | "unavailable" | "unsupported";
  status: DataSource["status"];
  unsupportedFieldCount: number;
};

export type CreateObjectTypeDatasourceSchema = {
  fields: OntologySourceMapping["fields"];
  mapping?: OntologySourceMapping;
  unsupportedFields: OntologySourceMapping["fields"];
};

export type CreateObjectTypeNamePreviewState = {
  apiNameTouched: boolean;
  backingDatasetName: string;
  backingDatasetTouched: boolean;
  creationPreview: OntologyObjectTypeCreationPreviewResponse | null;
  pluralNameTouched: boolean;
};

export type CreateObjectTypeNamePreviewUpdate = {
  backingDatasetName?: string;
  id?: string;
  permissionDatasetLocation?: string;
  pluralName?: string;
};

export type CreateObjectTypeBackingDatasetSaveDraft = {
  backingDatasetLocation: string;
  backingDatasetName: string;
  id: string;
  name: string;
};

export type CreateObjectTypeBackingDatasetSaveUpdate = {
  backingDatasetLocation: string;
  backingDatasetName: string;
  permissionDatasetLocation: string;
};

export function projectBackingDatasetBase(projectContext: Pick<FileExplorerRecord, "name" | "portfolio"> | null | undefined): string | null {
  const segments = [projectContext?.portfolio, projectContext?.name]
    .map((segment) => segment?.trim().replace(/^\/+|\/+$/g, ""))
    .filter((segment): segment is string => Boolean(segment));
  return segments.length ? `/${segments.join("/")}` : null;
}

export function qualifyProjectBackingDatasetLocation(
  location: string | undefined,
  projectContext: Pick<FileExplorerRecord, "name" | "portfolio"> | null | undefined
): string {
  const defaultLocation = defaultBackingDatasetLocations[0] ?? "data";
  const trimmed = location?.trim() || defaultLocation;
  const base = projectBackingDatasetBase(projectContext);
  if (!base) return trimmed;
  if (trimmed === base || trimmed.startsWith(`${base}/`)) return trimmed;
  if (trimmed.startsWith("/")) return trimmed;
  return `${base}/${trimmed.replace(/^\/+/, "")}`;
}

export function buildProjectBackingDatasetLocations(
  locations: string[],
  projectContext: Pick<FileExplorerRecord, "name" | "portfolio"> | null | undefined
): string[] {
  const sourceLocations = locations.length ? locations : defaultBackingDatasetLocations;
  return Array.from(new Set(sourceLocations.map((location) => qualifyProjectBackingDatasetLocation(location, projectContext))));
}

export function normalizeBackingDatasetSaveUpdateForProject(
  update: CreateObjectTypeBackingDatasetSaveUpdate,
  projectContext: Pick<FileExplorerRecord, "name" | "portfolio"> | null | undefined
): CreateObjectTypeBackingDatasetSaveUpdate {
  const rawLocation = update.backingDatasetLocation.trim();
  const backingDatasetLocation = qualifyProjectBackingDatasetLocation(rawLocation, projectContext);
  const rawPermissionLocation = update.permissionDatasetLocation.trim();
  const permissionDatasetLocation = rawPermissionLocation.startsWith("/")
    ? rawPermissionLocation
    : `${backingDatasetLocation}/${update.backingDatasetName}`;
  return {
    backingDatasetName: update.backingDatasetName,
    backingDatasetLocation,
    permissionDatasetLocation
  };
}

export type CreateObjectTypePreviewRequestState = {
  backingDatasetLocation: string;
  backingDatasetName: string;
  backingMode: CreateObjectTypeWizardValue["backingMode"];
  datasourceId: string;
  description: string;
  developmentStatus: NonNullable<CreateObjectTypeWizardValue["developmentStatus"]>;
  displayVisibility: NonNullable<CreateObjectTypeWizardValue["displayVisibility"]>;
  generatedActionKinds: GeneratedActionKind[];
  icon: string;
  iconColor: string;
  groupIds: string[];
  id: string;
  interfaceIds: string[];
  name: string;
  permissionDatasetLocation: string;
  pluralName: string;
  primaryKeyId: string;
  properties: CreateObjectTypeProperty[];
  submitterPrincipalId: string;
  submitterScope: ActionSubmitterScope;
  titlePropertyId: string;
};

export function buildStepValidity({
  backingMode,
  hasBackingDataset,
  hasDuplicatePropertyIds,
  hasValidPropertyConfigurations = true,
  hasPrimaryKeyProperty,
  hasSelectedDatasource,
  hasTitleProperty,
  hasSaveLocation,
  hasValidActionSubmitter = true,
  id,
  name,
  pluralName
}: CreateObjectTypeStepValidityInput): boolean[] {
  return [
    backingMode === "existing" ? hasSelectedDatasource : hasBackingDataset,
    Boolean(name.trim() && pluralName.trim() && id.trim()),
    Boolean(hasPrimaryKeyProperty && hasTitleProperty && !hasDuplicatePropertyIds && hasValidPropertyConfigurations),
    hasValidActionSubmitter,
    hasSaveLocation
  ];
}

export function buildStepIssues({
  activeStep,
  backingMode,
  hasBackingDataset,
  hasDuplicatePropertyIds,
  hasValidPropertyConfigurations = true,
  hasPrimaryKeyProperty,
  hasSelectedDatasource,
  hasTitleProperty,
  hasSaveLocation,
  hasValidActionSubmitter = true,
  i18n,
  id,
  name,
  pluralName,
  propertyCount
}: CreateObjectTypeStepIssuesInput): string[] {
  const issues: string[] = [];
  if (activeStep === 0) {
    if (backingMode === "existing" && !hasSelectedDatasource) issues.push(i18n.t("objectWizard.validation.datasourceRequired"));
    if (backingMode === "generated" && !hasBackingDataset) issues.push(i18n.t("objectWizard.validation.locationRequired"));
  } else if (activeStep === 1) {
    if (!name.trim()) issues.push(i18n.t("objectWizard.validation.nameRequired"));
    if (!pluralName.trim()) issues.push(i18n.t("objectWizard.validation.pluralNameRequired"));
    if (!id.trim()) issues.push(i18n.t("objectWizard.validation.apiNameRequired"));
  } else if (activeStep === 2) {
    if (!propertyCount) issues.push(i18n.t("objectWizard.validation.propertiesRequired"));
    if (!hasPrimaryKeyProperty) issues.push(i18n.t("objectWizard.validation.primaryKeyRequired"));
    if (!hasTitleProperty) issues.push(i18n.t("objectWizard.validation.titlePropertyRequired"));
    if (hasDuplicatePropertyIds) issues.push(i18n.t("objectWizard.validation.propertyIdsUnique"));
    if (!hasValidPropertyConfigurations) issues.push(i18n.t("objectWizard.validation.propertyConfigurationRequired"));
  } else if (activeStep === 3 && !hasValidActionSubmitter) {
    issues.push(i18n.t("objectWizard.validation.actionSubmitterRequired"));
  } else if (activeStep === 4 && !hasSaveLocation) {
    issues.push(i18n.t("objectWizard.validation.projectRequired"));
  }
  return issues;
}

export function createObjectTypeStepTitleKey(activeStep: number): MessageKey {
  return createObjectTypeStepTitleKeys[Math.max(0, Math.min(maxCreateObjectTypeStepIndex, activeStep))]
    ?? createObjectTypeStepTitleKeys[0];
}

export function createObjectTypeStepClassName({
  activeStep,
  canNavigate,
  index,
  valid
}: CreateObjectTypeStepClassInput): string {
  return [
    "object-wizard-step",
    index === activeStep ? "active" : "",
    index < activeStep ? "complete" : "",
    !valid && index <= activeStep ? "needs-attention" : "",
    !canNavigate ? "blocked" : ""
  ].filter(Boolean).join(" ");
}

export function buildSubmitterScopeOptions(
  _creationPreview: OntologyObjectTypeCreationPreviewResponse | null,
  submitterPrincipals: ActionSubmitterPrincipal[] = []
): CreateObjectTypeSubmitterScopeOption[] {
  const scopeOrder: Record<ActionSubmitterScope, number> = { organization: 0, group: 1, user: 2 };
  return submitterPrincipals
    .map((principal) => ({
      ...principal,
      icon: principal.scope === "organization" ? "office" : principal.scope === "group" ? "people" : "user",
      labelKey: submitterLabelKeys[principal.scope]
    }))
    .sort((left, right) => scopeOrder[left.scope] - scopeOrder[right.scope]);
}

export function selectSubmitterScopeOption(
  submitterScopes: CreateObjectTypeSubmitterScopeOption[],
  scope: ActionSubmitterScope
): CreateObjectTypeSubmitterScopeOption | undefined {
  return submitterScopes.find((item) => item.scope === scope) ?? submitterScopes[0];
}

export function buildCreateObjectTypeDatasourceOptions(
  dataSources: DataSource[],
  i18n: I18nApi,
  sourceMappings: OntologySourceMapping[] = []
): CreateObjectTypeDatasourceOption[] {
  return dataSources.map((source) => {
    const schema = datasourceSchemaForObjectType(sourceMappings, source.id);
    return {
      columnCount: schema.fields.length,
      description: sourceDescription(source, i18n),
      id: source.id,
      kind: source.kind,
      label: sourceDisplayName(source, i18n),
      projectId: source.projectId,
      resourceName: source.resourceName,
      schemaStatus: schema.unsupportedFields.length
        ? "unsupported" as const
        : schema.fields.length
          ? "available" as const
          : "unavailable" as const,
      status: source.status,
      unsupportedFieldCount: schema.unsupportedFields.length
    };
  }).sort((left, right) => left.label.localeCompare(right.label));
}

export function selectedCreateObjectTypeDatasourceLabel(
  datasourceOptions: CreateObjectTypeDatasourceOption[],
  datasourceId: string,
  i18n: I18nApi
): string {
  return datasourceOptions.find((option) => option.id === datasourceId)?.label
    ?? i18n.t("objectWizard.noDatasourceSelected");
}

export function datasourceSchemaForObjectType(
  sourceMappings: OntologySourceMapping[],
  datasourceId: string
): CreateObjectTypeDatasourceSchema {
  const candidates = sourceMappings
    .filter((mapping) => mapping.dataSourceId === datasourceId)
    .sort((left, right) => {
      const statusRank = (value: OntologySourceMapping["status"]) => value === "ready" ? 2 : value === "stale" ? 1 : 0;
      return statusRank(right.status) - statusRank(left.status)
        || right.fields.length - left.fields.length
        || (right.observedAt ?? "").localeCompare(left.observedAt ?? "");
    });
  const mapping = candidates[0];
  const fields = mapping?.fields ?? [];
  return {
    fields,
    mapping,
    unsupportedFields: fields.filter((field) => isUnsupportedObjectTypeBackingFieldType(field.sourceType))
  };
}

export function isUnsupportedObjectTypeBackingFieldType(type: string | undefined): boolean {
  const normalized = type?.trim().toLowerCase().replace(/\s+/g, "") ?? "";
  return normalized === "map"
    || normalized === "struct"
    || normalized.includes("maptype")
    || normalized.includes("structtype")
    || normalized.startsWith("map<")
    || normalized.startsWith("struct<");
}

export function createObjectTypePropertiesFromSourceFields(
  fields: OntologySourceMapping["fields"]
): CreateObjectTypeProperty[] {
  const usedIds = new Set<string>();
  return fields.map((field, index) => {
    const baseId = slugifyPropertyId(field.targetPropertyId || field.sourceField || `property_${index + 1}`);
    let id = baseId;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${baseId}_${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);
    return {
      id,
      label: field.targetPropertyId || field.sourceField || id,
      type: objectTypePropertyTypeFromSourceType(field.sourceType),
      required: field.nullable === false,
      sourceField: field.sourceField || id
    };
  });
}

export function objectTypePropertyTypeFromSourceType(type: string | undefined): string {
  const normalized = type?.trim().toLowerCase() ?? "";
  if (/(bool)/.test(normalized)) return "boolean";
  if (normalized === "date") return "date";
  if (/(time|timestamp|datetime)/.test(normalized)) return "timestamp";
  if (/(tinyint|byte)/.test(normalized)) return "byte";
  if (/(smallint|short)/.test(normalized)) return "short";
  if (/(bigint|long)/.test(normalized)) return "long";
  if (/(^|[^a-z])int(eger)?($|[^a-z])/.test(normalized)) return "integer";
  if (/(float|real)/.test(normalized)) return "float";
  if (/(double)/.test(normalized)) return "double";
  if (/(decimal|numeric)/.test(normalized)) return "decimal";
  if (/(number)/.test(normalized)) return "number";
  if (/(array|list)/.test(normalized)) return "array";
  return "string";
}

export function deriveNamePreviewStateUpdate(
  preview: OntologyObjectTypeCreationPreviewResponse,
  state: CreateObjectTypeNamePreviewState
): CreateObjectTypeNamePreviewUpdate {
  const update: CreateObjectTypeNamePreviewUpdate = {};
  if (!state.apiNameTouched) update.id = preview.normalized.id;
  if (!state.pluralNameTouched) update.pluralName = preview.normalized.pluralName;
  if (shouldRefreshBackingDatasetName(state)) {
    update.backingDatasetName = preview.normalized.backingDatasetName ?? "";
    update.permissionDatasetLocation = preview.normalized.permissionDatasetLocation ?? "";
  }
  return update;
}

export function defaultCreateObjectTypePropertiesForName(name: string | undefined): CreateObjectTypeProperty[] {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  const base = parts.at(-1) ?? "Primary";
  const label = `${base.charAt(0).toUpperCase()}${base.slice(1)} ID`;
  return [{ id: label, label, type: "string", required: true, sourceField: "primary-key" }];
}

export function buildBackingDatasetSaveDraftUpdate({
  backingDatasetLocation,
  backingDatasetName,
  id,
  name
}: CreateObjectTypeBackingDatasetSaveDraft): CreateObjectTypeBackingDatasetSaveUpdate {
  const datasetName = slugifyDatasetName(backingDatasetName || name || id);
  const datasetLocation = backingDatasetLocation.trim() || "data";
  return {
    backingDatasetName: datasetName,
    backingDatasetLocation: datasetLocation,
    permissionDatasetLocation: `${datasetLocation}/${datasetName}`
  };
}

export function deriveBackingDatasetSaveUpdate(
  preview: OntologyObjectTypeCreationPreviewResponse,
  draft: CreateObjectTypeBackingDatasetSaveUpdate
): CreateObjectTypeBackingDatasetSaveUpdate {
  return {
    backingDatasetName: preview.normalized.backingDatasetName ?? draft.backingDatasetName,
    backingDatasetLocation: preview.normalized.backingDatasetLocation ?? draft.backingDatasetLocation,
    permissionDatasetLocation: preview.normalized.permissionDatasetLocation ?? draft.permissionDatasetLocation
  };
}

export function buildCreationPreviewRequest(
  {
    backingDatasetLocation,
    backingDatasetName,
    backingMode,
    datasourceId,
    description,
    developmentStatus,
    displayVisibility,
    generatedActionKinds,
    groupIds,
    icon,
    iconColor,
    id,
    interfaceIds,
    name,
    permissionDatasetLocation,
    pluralName,
    primaryKeyId,
    properties,
    submitterPrincipalId,
    submitterScope,
    titlePropertyId
  }: CreateObjectTypePreviewRequestState,
  overrides: Partial<OntologyObjectTypeCreationPreviewRequest> = {}
): OntologyObjectTypeCreationPreviewRequest {
  return {
    backingMode,
    datasourceId: backingMode === "existing" ? datasourceId : undefined,
    backingDatasetName,
    backingDatasetLocation,
    permissionDatasetLocation,
    name,
    pluralName,
    icon,
    iconColor: normalizeObjectTypeIconColor(iconColor),
    developmentStatus,
    displayVisibility,
    groupIds,
    id,
    description,
    properties,
    primaryKey: primaryKeyId,
    titleProperty: titlePropertyId,
    interfaceIds,
    generatedActionKinds,
    actionSubmission: {
      scope: submitterScope,
      principalId: submitterPrincipalId
    },
    ...overrides
  };
}

export function createValueFromPreview(
  preview: OntologyObjectTypeCreationPreviewResponse
): CreateObjectTypeWizardValue {
  const normalized = preview.normalized;
  return {
    backingMode: normalized.backingMode,
    datasourceId: normalized.datasourceId,
    backingDatasetName: normalized.backingDatasetName,
    backingDatasetLocation: normalized.backingDatasetLocation,
    permissionDatasetLocation: normalized.permissionDatasetLocation,
    name: normalized.name,
    pluralName: normalized.pluralName,
    icon: normalized.icon,
    iconColor: normalized.iconColor,
    developmentStatus: normalized.developmentStatus,
    displayVisibility: normalized.displayVisibility,
    groupIds: normalized.groupIds,
    id: normalized.id,
    description: normalized.description,
    properties: normalized.properties,
    primaryKey: normalized.primaryKey,
    titleProperty: normalized.titleProperty,
    interfaceIds: normalized.interfaceIds,
    generatedActionKinds: normalized.generatedActionKinds,
    actionSubmission: normalized.actionSubmission,
    actionIds: normalized.actionIds
  };
}

export function slugifyObjectTypeId(value: string): string {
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

export function normalizeObjectTypeIconColor(value: string | undefined): string {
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

export function slugifyPropertyId(value: string): string {
  return value
    .trim()
    .replace(/[^a-zA-Z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    || "property";
}

export function slugifyDatasetName(value: string): string {
  return value
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^a-zA-Z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase()
    || "object_type_dataset";
}

export function selectedPropertyId(value: string, properties: CreateObjectTypeProperty[]): string | undefined {
  const selected = slugifyPropertyId(value);
  return properties.find((property) => property.id === selected)?.id;
}

export function buildGeneratedActionOptions(
  objectName: string,
  properties: CreateObjectTypeProperty[],
  primaryKeyId: string,
  i18n: I18nApi
): Array<{ kind: GeneratedActionKind; icon: string; title: string; description: string }> {
  const propertyNames = properties.map((property) => property.label ?? property.id).filter(Boolean);
  const mutablePropertyNames = properties
    .filter((property) => property.id !== primaryKeyId)
    .map((property) => property.label ?? property.id)
    .filter(Boolean);
  const createFields = formatGeneratedActionPropertySummary(propertyNames, i18n);
  const modifyFields = mutablePropertyNames.length
    ? formatGeneratedActionPropertySummary(mutablePropertyNames, i18n)
    : i18n.t("objectWizard.generatedAction.objectProperties");

  return [
    {
      kind: "create",
      icon: "cube-add",
      title: i18n.t("objectWizard.generatedAction.createTitle", { object: objectName }),
      description: i18n.t("objectWizard.generatedAction.createDescription", { fields: createFields })
    },
    {
      kind: "modify",
      icon: "edit",
      title: i18n.t("objectWizard.generatedAction.modifyTitle", { object: objectName }),
      description: i18n.t("objectWizard.generatedAction.modifyDescription", { fields: modifyFields })
    },
    {
      kind: "delete",
      icon: "cube-remove",
      title: i18n.t("objectWizard.generatedAction.deleteTitle", { object: objectName }),
      description: i18n.t("objectWizard.generatedAction.deleteDescription")
    }
  ];
}

export function formatGeneratedActionPropertySummary(values: string[], i18n: I18nApi): string {
  const visibleValues = values.slice(0, 3);
  const remainingCount = values.length - visibleValues.length;
  const visibleSummary = remainingCount > 0 ? visibleValues.join(", ") : formatPropertyList(visibleValues, i18n);
  if (remainingCount <= 0) return visibleSummary;
  return i18n.t(
    remainingCount === 1
      ? "objectWizard.generatedAction.andMoreProperty"
      : "objectWizard.generatedAction.andMoreProperties",
    { count: remainingCount, fields: visibleSummary }
  );
}

export function formatPropertyList(values: string[], i18n: I18nApi): string {
  if (!values.length) return i18n.t("objectWizard.generatedAction.objectProperties");
  return new Intl.ListFormat(i18n.locale, { style: "long", type: "conjunction" }).format(values);
}

export function formatCreateObjectTypePropertyType(type: string | undefined): string {
  return type ? `${type.charAt(0).toUpperCase()}${type.slice(1)}` : "";
}

function shouldRefreshBackingDatasetName(state: CreateObjectTypeNamePreviewState): boolean {
  if (state.backingDatasetTouched) return false;
  return !state.backingDatasetName
    || state.backingDatasetName === (state.creationPreview?.defaults.backingDatasetName ?? defaultBackingDatasetName);
}
