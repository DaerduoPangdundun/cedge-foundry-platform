import type { I18nApi } from "../../../i18n";
import {
  isLegacyOntologyConfigurationNotice,
  legacyValidationMessageMentionsResource,
  ontologyValidationResourceKey
} from "../ontology-validation-warnings";
import {
  ontologyConditionalFormattingValidation,
  ontologyPropertyRenderHintsAreValid,
  ontologyPropertyTypeClassesValidation,
  ontologyPropertyTypeAcceptsSourceType,
  ontologyPropertyValueFormattingValidation,
  ontologySourceMappingAppliesToObjectType,
  ontologySourceMappingMatchesTargetBinding,
  ontologyStructFieldTypes,
  parseOntologyProjectDatasetDataSourceId,
  type OntologyPropertyDefinition,
  type OntologyProjectScope,
  type OntologyConditionalFormattingRule,
  type OntologyPropertyRenderHint,
  type OntologyPropertyTypeClass,
  type OntologyPropertyValueFormatting,
  type OntologyStructFieldDefinition
} from "#shared/ontology";
export { ontologyPropertyTypeAcceptsSourceType } from "#shared/ontology";
import { businessCapabilitiesForObjectType } from "../../../shared/business-capabilities";
import type {
  ActionType,
  DataSource,
  FoundryConfigValidation,
  LinkType,
  ObjectType,
  ObjectTypeConfigForm,
  OntologySourceMapping,
  PlatformRuntimeResponse,
  ProjectResourceBinding,
  QueryPattern,
  RuntimeBusinessCapability
} from "../../../shared/types";
import type { PlatformObjectRecord } from "#shared/objects";
import { count } from "../../../shared/utils";
import {
  actionName,
  actionToolboxes
} from "../../../shared/action-type-model";
import {
  displayText,
  isLocalDraftObject,
  isRelatedAction,
  isRelatedSource,
  linkName,
  objectLinkDirection,
  objectTypeDisplayName,
  objectTypeDescription,
  objectTypeProperties,
  patternDescription,
  patternDisplayName,
  propertyDisplayName,
  sourceCoverage,
  sourceDescription,
  sourceDisplayName
} from "../../../shared/foundry-model";
import { generatedActionRowsForObject, pluralizeObjectName, type ObjectActionRow } from "../../../shared/ontology-model";
import { objectRecordCountStatus } from "../../../shared/ontology-relations";
import { ontologyLinkDisplayStatus } from "../../../shared/ontology-link-status";
import { projectBindingFromUnknown } from "../../../shared/project-binding-model";

export type ObjectBackingDatasourceRow = {
  id: string;
  name: string;
  path: string;
  description: string;
  coverageCount: number;
  status: string;
  statusIntent: "success" | "warning";
  sourceKind: "generated" | "project-dataset" | "registered";
};

export type ObjectRegistryValidation = Pick<
  FoundryConfigValidation,
  "ok" | "errors" | "warnings" | "promotion"
> & { checkedAt?: string };

export type ObjectPropertyRow = {
  id: string;
  apiName: string;
  rid?: string;
  name: string;
  role: string;
  source: string;
  sourceKind: "mapped" | "registry" | "system";
  type: string;
  arrayItemType?: string;
  structTypeId?: string;
  structFields?: OntologyStructFieldDefinition[];
  mediaSourceRid?: string;
  sharedPropertyId?: string;
  valueTypeId?: string;
  renderHints?: OntologyPropertyRenderHint[];
  valueFormatting?: OntologyPropertyValueFormatting;
  conditionalFormatting?: OntologyConditionalFormattingRule[];
  typeClasses?: OntologyPropertyTypeClass[];
  inlineEditActionTypeId?: string;
  description?: string;
  required: boolean;
  title: boolean;
  isMapped: boolean;
  columnLabel: string;
  derived?: boolean;
  developmentStatus: "active" | "experimental" | "deprecated" | "example" | "unknown";
  displayVisibility: "prominent" | "normal" | "hidden" | "unknown";
  primary: boolean;
};

export type ObjectSourceColumn = {
  sourceField: string;
  sourceType?: string;
  nullable?: boolean;
  mappedPropertyId?: string;
  mappingIds: string[];
  ambiguous: boolean;
};

export type ObjectPropertyAutomapResult = {
  assignments: Record<string, string>;
  mappedCount: number;
  skippedCount: number;
};

export type ObjectValidationItem = {
  severity: "error" | "warning";
  message: string;
};

export type ObjectValidationStatus = "error" | "warning" | "validated" | "unknown";

export type ObjectOverviewMetaRow = {
  id: string;
  label: string;
  value: string;
  placeholder?: boolean;
};

export type ObjectOverviewTagRow = {
  id: string;
  label: string;
  value: string;
  icon?: string;
  intentStatus?: string | boolean;
  rightIcon?: string;
};

export type ObjectOverviewStat = {
  id: string;
  label: string;
  value: string;
};

export type ObjectOverviewActionReference = {
  generatedCount: string | null;
  label: string;
  totalCount: string;
};

export type ObjectOverviewLinkRow = {
  id: string;
  name: string;
  payload: LinkType;
};

export type ObjectOverviewModel = {
  actionReference: ObjectOverviewActionReference | null;
  businessCapabilities: RuntimeBusinessCapability[];
  identifierRows: ObjectOverviewMetaRow[];
  linkRows: ObjectOverviewLinkRow[];
  metaRows: ObjectOverviewMetaRow[];
  stats: ObjectOverviewStat[];
  statusRows: ObjectOverviewTagRow[];
};

export function objectTypeManualEditsAllowed(objectType: ObjectType): boolean {
  return objectType.sourceBlueprint?.manualEditsAllowed !== false;
}

export type ObjectDataPipelineNode = {
  id: string;
  icon: string;
  label: string;
  progress?: string;
  status?: "ready" | "running" | "partial" | "blocked" | "failed" | "not_started" | "unknown";
};

export type ObjectDataPreviewColumn = {
  id: string;
  label: string;
  type: string;
};

export type ObjectDataPreviewRow = {
  id: string;
  values: Record<string, string>;
};

export type ObjectDataTabModel = {
  conflictSourceName: string;
  conflictSourcePropertiesLabel: string;
  hasRealBackingDatasource: boolean;
  livePipelineAvailable: boolean;
  pipelineNodes: ObjectDataPipelineNode[];
  previewDescription: string;
  previewLabel: string;
  previewColumns: ObjectDataPreviewColumn[];
  previewMode: "schema" | "records";
  previewRows: ObjectDataPreviewRow[];
  storageDataStatus: string;
  storageDataStatusIntent: "primary" | "warning";
  storageSchemaStatus: string;
  storageSchemaStatusIntent: "success" | "warning";
};

export type ObjectLinkRow = {
  cardinality: string;
  direction: "outgoing" | "incoming" | "self" | "unrelated";
  directionLabel: string;
  from: string;
  id: string;
  name: string;
  payload: LinkType;
  sourceProperty: string;
  targetProperty: string;
  status: string;
  to: string;
};

export type ObjectUsagePatternRow = {
  description?: string;
  id: string;
  name: string;
  payload: QueryPattern;
  traverses: string[];
};

export type ObjectUsageModel = {
  patternRows: ObjectUsagePatternRow[];
  stats: ObjectOverviewStat[];
};

export type ObjectSecurityControlModel = {
  icon: string;
  id: string;
  label: string;
  status: string;
  value: string;
};

export function buildBackingDatasources(
  objectType: ObjectType,
  relatedSources: DataSource[],
  i18n: I18nApi
): ObjectBackingDatasourceRow[] {
  const objectBinding = objectType.projectBinding ?? projectBindingFromUnknown(objectType);
  const registeredRows = relatedSources.map((source) => {
    const datasetReference = parseOntologyProjectDatasetDataSourceId(source.id);
    const sourceProjectBinding = source.projectBinding ?? projectBindingFromUnknown(source);
    const projectDataset = Boolean(datasetReference || sourceProjectBinding);
    const projectId = datasetReference?.projectId ?? sourceProjectBinding?.projectId ?? i18n.t("ontology.contextSpace");
    const resourceId = datasetReference?.resourceId ?? sourceProjectBinding?.resourceId ?? source.id;
    return {
      id: source.id,
      name: projectDataset
        ? projectDatasetDisplayName({ projectId, resourceId }, objectBinding, sourceProjectBinding?.resourceName ?? source.resourceName)
        : sourceDisplayName(source, i18n),
      path: projectDataset
        ? `/${projectId}/${resourceId}`
        : source.kind ? `${source.kind} / ${source.id}` : source.id,
      description: projectDataset
        ? i18n.t("detail.projectFileBackingDataset")
        : sourceDescription(source, i18n) ?? i18n.t("common.notAvailable"),
      coverageCount: projectDataset ? objectTypePropertyCount(objectType) : count(sourceCoverage(source)),
      status: i18n.status(source.status ?? "ready"),
      statusIntent: source.status === "ready" ? "success" as const : "warning" as const,
      sourceKind: projectDataset ? "project-dataset" as const : "registered" as const
    };
  });

  const registeredIds = new Set(registeredRows.map((source) => source.id));
  const fallbackSourceIds = objectType.dataSources?.length
    ? objectType.dataSources.filter((sourceId) => !registeredIds.has(sourceId))
    : registeredRows.length
      ? []
      : [`generated:data/${objectType.id.toLowerCase()}`];

  return [...registeredRows, ...fallbackSourceIds.map((sourceId) => {
    const datasetReference = parseOntologyProjectDatasetDataSourceId(sourceId);
    const cleanId = sourceId.replace(/^generated:/, "");
    const sourceName = datasetReference
      ? projectDatasetDisplayName(datasetReference, objectBinding)
      : cleanId.split("/").filter(Boolean).at(-1) ?? cleanId;
    return {
      id: sourceId,
      name: sourceName,
      path: datasetReference
        ? `/${datasetReference.projectId}/${datasetReference.resourceId}`
        : `/${i18n.t("ontology.contextSpace")}/${cleanId}`,
      description: datasetReference
        ? i18n.t("detail.projectFileBackingDataset")
        : i18n.t("detail.generatedBackingDatasource"),
      coverageCount: objectTypePropertyCount(objectType),
      status: datasetReference ? i18n.status("ready") : i18n.t("detail.schemaOnly"),
      statusIntent: datasetReference ? "success" as const : "warning" as const,
      sourceKind: datasetReference ? "project-dataset" as const : "generated" as const
    };
  })];
}

export function buildObjectProperties(
  objectType: ObjectType,
  i18n: I18nApi
): { configuredProperties: ObjectPropertyRow[]; properties: ObjectPropertyRow[] } {
  const configuredProperties: ObjectPropertyRow[] = objectType.properties?.length
    ? objectType.properties.map((property) => objectPropertyRow({
      id: property.id,
      apiName: property.apiName ?? property.id,
      ...(property.rid ? { rid: property.rid } : {}),
      name: propertyDisplayName(property, i18n),
      role: objectPropertyTypeRole(
        property.type ?? i18n.t("detail.registry"),
        property.id === objectType.primaryKey,
        Boolean(property.required),
        i18n
      ),
      source: property.sourceField ?? i18n.t("detail.registry"),
      type: property.type ?? "string",
      ...(property.arrayItemType ? { arrayItemType: property.arrayItemType } : {}),
      ...(property.structTypeId ? { structTypeId: property.structTypeId } : {}),
      ...(property.structFields?.length ? { structFields: property.structFields.map((field) => ({ ...field })) } : {}),
      ...(property.mediaSourceRid ? { mediaSourceRid: property.mediaSourceRid } : {}),
      ...(property.sharedPropertyId ? { sharedPropertyId: property.sharedPropertyId } : {}),
      ...(property.valueTypeId ? { valueTypeId: property.valueTypeId } : {}),
      ...(property.renderHints?.length ? { renderHints: property.renderHints } : {}),
      ...(property.valueFormatting ? { valueFormatting: property.valueFormatting } : {}),
      ...(property.conditionalFormatting?.length
        ? { conditionalFormatting: property.conditionalFormatting }
        : {}),
      ...(property.typeClasses?.length ? { typeClasses: property.typeClasses } : {}),
      ...(property.inlineEditActionTypeId
        ? { inlineEditActionTypeId: property.inlineEditActionTypeId }
        : {}),
      description: displayText(property.description, i18n),
      required: Boolean(property.required),
      title: property.id === objectType.displayField,
      primary: property.id === objectType.primaryKey,
      developmentStatus: property.developmentStatus ?? "unknown",
      displayVisibility: property.displayVisibility ?? "unknown"
    }, i18n))
    : objectTypeProperties(objectType).map((property) => objectPropertyRow({
      id: property,
      apiName: property,
      name: property,
      role: objectPropertyTypeRole("string", property === objectType.primaryKey, true, i18n),
      source: i18n.t("detail.registry"),
      type: "string",
      required: true,
      title: property === objectType.displayField,
      primary: property === objectType.primaryKey,
      developmentStatus: "unknown",
      displayVisibility: "unknown"
    }, i18n));

  const properties: ObjectPropertyRow[] = [
    ...configuredProperties,
    ...(objectType.derivedSignals ?? []).map((property) => objectPropertyRow({
      id: property,
      apiName: property,
      name: property,
      role: i18n.t("detail.derivedSignal"),
      source: i18n.t("detail.systemGenerated"),
      type: i18n.t("detail.derivedSignal"),
      required: false,
      title: false,
      primary: false,
      developmentStatus: "unknown",
      displayVisibility: "unknown",
      derived: true
    }, i18n))
  ];

  return { configuredProperties, properties };
}

function objectPropertyTypeRole(
  type: string,
  primary: boolean,
  required: boolean,
  i18n: I18nApi
): string {
  const constraint = primary
    ? i18n.t("detail.primaryKey")
    : required
      ? i18n.t("detail.required")
      : null;
  return constraint ? `${type} · ${constraint}` : type;
}

export function buildObjectActionRows(
  objectType: ObjectType,
  properties: ObjectPropertyRow[],
  relatedActions: ActionType[],
  i18n: I18nApi
): ObjectActionRow[] {
  const generatedActions = generatedActionRowsForObject(objectType, properties, i18n);
  const generatedActionIds = new Set(generatedActions.map((action) => action.id));
  return [
    ...generatedActions,
    ...relatedActions
      .filter((action) => !generatedActionIds.has(action.id))
      .map((action) => ({
        id: action.id,
        title: actionName(action),
        description: action.description ?? action.id,
        riskLevel: action.riskLevel,
        approvalRequired: action.approvalRequired,
        toolboxes: actionToolboxes(action),
        payload: action
      }))
  ];
}

export function objectValidationState(
  objectType: ObjectType,
  registryValidation?: ObjectRegistryValidation
): { validationItems: ObjectValidationItem[]; validationStatus: ObjectValidationStatus } {
  const resourceValidation = objectType.validation;
  const validation = resourceValidation ?? registryValidation;
  const promotionIssues = validation?.promotion?.issues ?? [];
  const promotionMessages = new Set(promotionIssues.map((issue) => issue.message));
  const resourceKey = ontologyValidationResourceKey({ ...objectType, kind: "object_type" });
  const resourcePromotionIssues = promotionIssues.filter((issue) =>
    issue.resource
      ? ontologyValidationResourceKey(issue.resource) === resourceKey
      : (issue.field === "objectTypes" && issue.value === objectType.id)
        || legacyValidationMessageMentionsResource(issue.message, `Object type ${objectType.id}`)
  );
  const validationErrors = [
    ...(resourceValidation?.errors ?? []).filter((message) => !promotionMessages.has(message)),
    ...resourcePromotionIssues
      .filter((issue) => issue.severity === "error")
      .map((issue) => issue.message)
  ];
  const validationWarnings = [
    ...(resourceValidation?.warnings ?? []).filter((message) => !promotionMessages.has(message)),
    ...resourcePromotionIssues
      .filter((issue) => issue.severity === "warning")
      .map((issue) => issue.message)
  ].filter((message) => !isLegacyOntologyConfigurationNotice(message));
  const validationItems = [
    ...validationErrors.map((message) => ({ severity: "error" as const, message })),
    ...validationWarnings.map((message) => ({ severity: "warning" as const, message }))
  ];
  const validationStatus: ObjectValidationStatus = resourceValidation
    ? validationErrors.length
      ? "error"
      : validationWarnings.length
        ? "warning"
        : "validated"
    : registryValidation
      ? validationErrors.length
        ? "error"
        : validationWarnings.length
          ? "warning"
          : registryValidation.ok
            ? "validated"
            : "unknown"
    : "unknown";

  return { validationItems, validationStatus };
}

export function objectConfigReferenceValidation(
  objectType: ObjectType,
  form: ObjectTypeConfigForm,
  i18n: I18nApi
): ObjectValidationItem[] {
  const registryPropertyIds = objectType.properties?.length
    ? objectType.properties.map((property) => property.id)
    : objectTypeProperties(objectType);
  const referenceIds = new Set(uniqueStrings([
    ...registryPropertyIds,
    ...splitConfigText(form.derivedSignals)
  ]));
  const items: ObjectValidationItem[] = [];
  const primaryKey = form.primaryKey.trim();
  const displayField = form.displayField.trim();
  const keyProperties = splitConfigText(form.keyProperties);
  if (!form.name.trim()) {
    items.push({ severity: "error", message: i18n.t("detail.validation.objectNameRequired") });
  }
  if (!form.label.trim()) {
    items.push({ severity: "error", message: i18n.t("detail.validation.objectLabelRequired") });
  }

  if (form.developmentStatus === "deprecated") {
    if (!form.deprecationReason?.trim()) {
      items.push({ severity: "error", message: i18n.t("detail.validation.deprecationReasonRequired") });
    }
    const deadline = form.deprecationDeadline?.trim() ?? "";
    if (!deadline || !Number.isFinite(new Date(deadline).getTime())) {
      items.push({ severity: "error", message: i18n.t("detail.validation.deprecationDeadlineRequired") });
    }
  }

  if (!primaryKey) {
    items.push({ severity: "error", message: i18n.t("detail.validation.primaryKeyRequired") });
  } else if (!referenceIds.has(primaryKey)) {
    items.push({ severity: "error", message: i18n.t("detail.validation.primaryKeyMissing", { property: primaryKey }) });
  }

  if (!displayField) {
    items.push({ severity: "error", message: i18n.t("detail.validation.displayFieldRequired") });
  } else if (!referenceIds.has(displayField)) {
    items.push({ severity: "error", message: i18n.t("detail.validation.displayFieldMissing", { property: displayField }) });
  }

  for (const property of keyProperties) {
    if (!referenceIds.has(property)) {
      items.push({ severity: "error", message: i18n.t("detail.validation.keyPropertyMissing", { property }) });
    }
  }

  const objectView = form.panelObjectView;
  if (form.defaultSelectionPanel === "object_view" && !objectView) {
    items.push({ severity: "error", message: i18n.t("detail.validation.objectViewDefaultRequiresView") });
  }
  if (objectView) {
    if (!objectView.sections.length) {
      items.push({ severity: "error", message: i18n.t("detail.validation.objectViewSectionRequired") });
    }
    const sectionIds = objectView.sections.map((section) => section.id);
    if (new Set(sectionIds).size !== sectionIds.length) {
      items.push({ severity: "error", message: i18n.t("detail.validation.objectViewSectionIdsUnique") });
    }
    for (const section of objectView.sections) {
      if (!section.propertyIds.length) {
        items.push({
          severity: "error",
          message: i18n.t("detail.validation.objectViewSectionPropertyRequired", { section: section.id })
        });
      }
      if (new Set(section.propertyIds).size !== section.propertyIds.length) {
        items.push({
          severity: "error",
          message: i18n.t("detail.validation.objectViewSectionPropertiesUnique", { section: section.id })
        });
      }
      for (const propertyId of section.propertyIds) {
        if (!referenceIds.has(propertyId)) {
          items.push({
            severity: "error",
            message: i18n.t("detail.validation.objectViewPropertyMissing", {
              section: section.id,
              property: propertyId
            })
          });
        }
      }
    }
  }

  return items;
}

export function objectPropertyDraftValidation(
  originalObjectType: ObjectType,
  draftObjectType: ObjectType,
  form: ObjectTypeConfigForm,
  i18n: I18nApi,
  sourceMappings: readonly OntologySourceMapping[] = []
): ObjectValidationItem[] {
  const items: ObjectValidationItem[] = [];
  const draftProperties = draftObjectType.properties ?? [];
  const columnsBySource = new Map(buildObjectSourceColumns(draftObjectType.id, sourceMappings, draftObjectType.dataSources, draftObjectType)
    .map((column) => [column.sourceField, column]));
  const draftIds = draftProperties.map((property) => property.id.trim()).filter(Boolean);
  const originalById = new Map((originalObjectType.properties ?? []).map((property) => [property.id, property]));
  const draftById = new Map(draftProperties.map((property) => [property.id, property]));
  const mappedSourceFields = draftProperties
    .map((property) => property.sourceField?.trim())
    .filter((sourceField): sourceField is string => Boolean(sourceField));

  if (!draftProperties.length) {
    items.push({ severity: "error", message: i18n.t("objectWizard.validation.propertiesRequired") });
  }
  if (new Set(draftIds).size !== draftIds.length) {
    items.push({ severity: "error", message: i18n.t("objectWizard.validation.propertyIdsUnique") });
  }
  const draftApiNames = draftProperties
    .map((property) => property.apiName?.trim() || property.id.trim())
    .filter(Boolean);
  for (const duplicate of duplicateValues(draftApiNames)) {
    items.push({
      severity: "error",
      message: i18n.t("detail.validation.propertyApiNamesUnique", { apiName: duplicate })
    });
  }
  for (const duplicate of duplicateValues(mappedSourceFields)) {
    items.push({
      severity: "error",
      message: i18n.t("detail.validation.sourceFieldMappedMoreThanOnce", { sourceField: duplicate })
    });
  }
  for (const property of draftProperties) {
    if (property.apiName !== undefined && !property.apiName.trim()) {
      items.push({ severity: "error", message: i18n.t("detail.validation.propertyApiNameRequired") });
    }
    if (propertyTypeConfigurationMissing(property)) {
      items.push({
        severity: "error",
        message: i18n.t("detail.validation.propertyConfigurationRequired", { property: property.id })
      });
    }
    if (property.type === "struct" || (property.type === "array" && property.arrayItemType === "struct")) {
      const fields = property.structFields ?? [];
      for (const duplicate of duplicateValues(fields.map((field) => field.apiName.trim()).filter(Boolean))) {
        items.push({
          severity: "error",
          message: i18n.t("detail.validation.structFieldApiNamesUnique", { property: property.id, apiName: duplicate })
        });
      }
      if (fields.some((field) => !ontologyStructFieldTypes.includes(field.type))) {
        items.push({
          severity: "error",
          message: i18n.t("detail.validation.structFieldTypeUnsupported", { property: property.id })
        });
      }
    }
    if (!ontologyPropertyRenderHintsAreValid(property.renderHints)) {
      items.push({
        severity: "error",
        message: i18n.t("detail.validation.renderHintsRequireSearchable", { property: property.id })
      });
    }
    const formattingErrors = ontologyPropertyValueFormattingValidation(property.type, property.valueFormatting);
    if (formattingErrors.length) {
      items.push({
        severity: "error",
        message: i18n.t("detail.validation.valueFormattingInvalid", {
          property: property.id,
          reason: formattingErrors.join("; ")
        })
      });
    }
    const conditionalFormattingErrors = ontologyConditionalFormattingValidation(
      property.conditionalFormatting,
      draftIds
    );
    if (conditionalFormattingErrors.length) {
      items.push({
        severity: "error",
        message: i18n.t("detail.validation.conditionalFormattingInvalid", {
          property: property.id,
          reason: conditionalFormattingErrors.join("; ")
        })
      });
    }
    const typeClassErrors = ontologyPropertyTypeClassesValidation(property.typeClasses);
    if (typeClassErrors.length) {
      items.push({
        severity: "error",
        message: i18n.t("detail.validation.typeClassesInvalid", {
          property: property.id,
          reason: typeClassErrors.join("; ")
        })
      });
    }
    const mappedField = property.sourceField ? columnsBySource.get(property.sourceField) : undefined;
    if (
      property.sourceField
      && mappedField?.sourceType
      && !ontologyPropertyTypeAcceptsSourceType(property.type ?? "string", mappedField.sourceType)
    ) {
      items.push({
        severity: "error",
        message: i18n.t("detail.validation.incompatibleSourceType", {
          property: property.id,
          propertyType: property.type ?? "string",
          sourceType: mappedField.sourceType
        })
      });
    }
  }
  for (const [propertyId, original] of originalById) {
    const draft = draftById.get(propertyId);
    if (original.developmentStatus === "active" && !draft) {
      items.push({
        severity: "error",
        message: i18n.t("detail.validation.activePropertyDeleted", { property: propertyId })
      });
    }
    if (
      original.developmentStatus === "active"
      && draft
      && (draft.apiName ?? draft.id) !== (original.apiName ?? original.id)
    ) {
      items.push({
        severity: "error",
        message: i18n.t("detail.validation.activePropertyApiNameChanged", { property: propertyId })
      });
    }
  }
  if (
    originalObjectType.developmentStatus === "active"
    && form.primaryKey.trim() !== (originalObjectType.primaryKey ?? "").trim()
  ) {
    items.push({ severity: "error", message: i18n.t("detail.validation.activePrimaryKeyChanged") });
  }
  return items;
}

export function buildObjectSourceColumns(
  objectTypeId: string,
  sourceMappings: readonly OntologySourceMapping[],
  dataSourceIds: readonly string[] = [],
  objectTypeScope?: OntologyProjectScope
): ObjectSourceColumn[] {
  const backingDataSourceIds = new Set(dataSourceIds);
  const grouped = new Map<string, {
    sourceField: string;
    sourceTypes: Set<string>;
    nullableValues: Set<boolean>;
    mappedPropertyIds: Set<string>;
    mappingIds: Set<string>;
  }>();
  sourceMappings
    .filter((mapping) => ontologySourceMappingAppliesToObjectType(mapping, objectTypeId, backingDataSourceIds)
      && (!objectTypeScope || ontologySourceMappingMatchesTargetBinding(mapping, objectTypeScope)))
    .forEach((mapping) => {
      mapping.fields.forEach((field) => {
        const sourceField = field.sourceField.trim();
        if (!sourceField) return;
        const group = grouped.get(sourceField) ?? {
          sourceField,
          sourceTypes: new Set<string>(),
          nullableValues: new Set<boolean>(),
          mappedPropertyIds: new Set<string>(),
          mappingIds: new Set<string>()
        };
        if (field.sourceType?.trim()) group.sourceTypes.add(field.sourceType.trim());
        if (field.nullable !== undefined) group.nullableValues.add(field.nullable);
        if (field.targetPropertyId?.trim()) group.mappedPropertyIds.add(field.targetPropertyId.trim());
        group.mappingIds.add(mapping.id);
        grouped.set(sourceField, group);
      });
    });
  return [...grouped.values()]
    .map((group) => ({
      sourceField: group.sourceField,
      ...(group.sourceTypes.size === 1 ? { sourceType: [...group.sourceTypes][0] } : {}),
      ...(group.nullableValues.size === 1 ? { nullable: [...group.nullableValues][0] } : {}),
      ...(group.mappedPropertyIds.size === 1 ? { mappedPropertyId: [...group.mappedPropertyIds][0] } : {}),
      mappingIds: [...group.mappingIds].sort(),
      ambiguous: group.sourceTypes.size > 1 || group.mappedPropertyIds.size > 1
    }))
    .sort((left, right) => left.sourceField.localeCompare(right.sourceField));
}

export function objectSourceColumnAvailable(
  column: ObjectSourceColumn,
  property: Pick<ObjectPropertyRow, "id" | "type" | "derived">,
  properties: readonly ObjectPropertyRow[]
): boolean {
  return !property.derived
    && !column.ambiguous
    && (!column.mappedPropertyId || column.mappedPropertyId === property.id)
    && (!column.sourceType || ontologyPropertyTypeAcceptsSourceType(property.type, column.sourceType))
    && !properties.some((other) => other.id !== property.id && other.isMapped && other.source === column.sourceField);
}

export function automapObjectProperties(
  properties: readonly ObjectPropertyRow[],
  sourceColumns: readonly ObjectSourceColumn[]
): ObjectPropertyAutomapResult {
  const eligibleProperties = properties.filter((property) => !property.derived && !property.isMapped);
  const claimCount = new Map<string, number>();
  const candidates = eligibleProperties.map((property) => {
    const names = new Set([property.id, property.apiName, property.name].map(normalizedMappingName).filter(Boolean));
    const matches = sourceColumns.filter((column) =>
      names.has(normalizedMappingName(column.sourceField)) && objectSourceColumnAvailable(column, property, properties)
    );
    for (const { sourceField } of matches) {
      claimCount.set(sourceField, (claimCount.get(sourceField) ?? 0) + 1);
    }
    return { id: property.id, matches };
  });
  const entries = candidates.flatMap(({ id, matches }) => {
    const match = matches[0];
    return matches.length === 1 && match && claimCount.get(match.sourceField) === 1
      ? [[id, match.sourceField] as const]
      : [];
  });
  return {
    assignments: Object.fromEntries(entries),
    mappedCount: entries.length,
    skippedCount: eligibleProperties.length - entries.length
  };
}

function normalizedMappingName(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
}

function duplicateValues(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  values.forEach((value) => {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  });
  return [...duplicates];
}

function propertyTypeConfigurationMissing(property: {
  type: string;
  arrayItemType?: string;
  structTypeId?: string;
  structFields?: OntologyStructFieldDefinition[];
  mediaSourceRid?: string;
}): boolean {
  return (property.type === "array" && !property.arrayItemType)
    || ((property.type === "struct" || (property.type === "array" && property.arrayItemType === "struct"))
      && (!property.structFields?.length || Boolean(property.structTypeId?.trim())))
    || (property.type === "media_reference" && !property.mediaSourceRid?.trim());
}

function uniqueStrings(values: Array<string | undefined>): string[] {
  return [...new Set(values.map((value) => value?.trim()).filter((value): value is string => Boolean(value)))];
}

function splitConfigText(value: string): string[] {
  return [...new Set(value.split(/[\n,]/).map((item) => item.trim()).filter(Boolean))];
}

export function buildObjectOverviewModel({
  actionRows,
  backingDatasources,
  configuredProperties,
  displayName,
  generatedActionCount,
  i18n,
  objectType,
  relatedLinks,
  runtime,
  validationStatus
}: {
  actionRows: ObjectActionRow[];
  backingDatasources: ObjectBackingDatasourceRow[];
  configuredProperties: ObjectPropertyRow[];
  displayName: string;
  generatedActionCount: number;
  i18n: I18nApi;
  objectType: ObjectType;
  relatedLinks: LinkType[];
  runtime: PlatformRuntimeResponse | null;
  validationStatus: ObjectValidationStatus;
}): ObjectOverviewModel {
  const description = objectTypeDescription(objectType, i18n);
  const setOnSave = i18n.t("detail.setOnSave");
  const localDraft = isLocalDraftObject(objectType);
  const developmentStatus = localDraft ? objectType.draftStatus ?? "draft" : objectType.developmentStatus ?? "unknown";
  const indexStatus = objectRecordCountStatus(objectType);
  const manualEditsAllowed = objectTypeManualEditsAllowed(objectType);

  return {
    actionReference: actionRows.length
      ? {
        generatedCount: generatedActionCount ? i18n.number(generatedActionCount) : null,
        label: i18n.t("detail.referencesObject", { object: displayName }),
        totalCount: i18n.number(actionRows.length)
      }
      : null,
    businessCapabilities: businessCapabilitiesForObjectType(runtime, objectType.id),
    identifierRows: [
      {
        id: "identifier",
        label: i18n.t("detail.identifier"),
        value: localDraft ? setOnSave : objectType.id
      },
      {
        id: "rid",
        label: "RID",
        value: objectType.rid ?? (localDraft ? setOnSave : i18n.t("common.notAvailable"))
      }
    ],
    linkRows: relatedLinks.map((link) => ({
      id: link.id,
      name: linkName(link),
      payload: link
    })),
    metaRows: [
      {
        id: "pluralName",
        label: i18n.t("detail.pluralName"),
        value: fallbackPluralName(objectType, i18n, pluralizeObjectName)
      },
      {
        id: "description",
        label: i18n.t("detail.description"),
        placeholder: !description,
        value: description ?? i18n.t("detail.typeHere")
      },
      {
        id: "aliases",
        label: i18n.t("detail.aliases"),
        placeholder: true,
        value: i18n.t("detail.addAliases")
      },
      {
        id: "pointOfContact",
        label: i18n.t("detail.pointOfContact"),
        value: i18n.t("common.notAvailable")
      },
      {
        id: "contributors",
        label: i18n.t("detail.contributors"),
        value: i18n.t("common.notAvailable")
      },
      {
        id: "ontology",
        label: i18n.t("detail.ontology"),
        value: objectType.resourceName ?? objectType.projectBinding?.resourceName ?? i18n.t("common.notAvailable")
      },
      {
        id: "apiName",
        label: i18n.t("detail.apiName"),
        value: objectType.apiName ?? objectType.id
      }
    ],
    stats: [
      { id: "properties", label: i18n.t("detail.properties"), value: i18n.number(configuredProperties.length) },
      { id: "actions", label: i18n.t("detail.actions"), value: i18n.number(actionRows.length) },
      { id: "data", label: i18n.t("detail.data"), value: i18n.number(backingDatasources.length) },
      { id: "links", label: i18n.t("detail.links"), value: i18n.number(relatedLinks.length) }
    ],
    statusRows: [
      {
        id: "status",
        label: i18n.t("table.status"),
        intentStatus: developmentStatus === "active"
          ? "success"
          : developmentStatus === "deprecated"
            ? "danger"
            : developmentStatus === "unknown"
              ? false
              : "warning",
        rightIcon: "caret-down",
        value: i18n.status(developmentStatus)
      },
      {
        id: "validation",
        label: i18n.t("table.validation"),
        intentStatus: validationStatus,
        value: i18n.status(validationStatus)
      },
      {
        id: "visibility",
        label: i18n.t("detail.visibility"),
        icon: "eye-open",
        intentStatus: objectType.displayVisibility ? "primary" : false,
        rightIcon: "caret-down",
        value: displayVisibilityLabel(objectType.displayVisibility, i18n)
      },
      {
        id: "indexStatus",
        label: i18n.t("detail.indexStatus"),
        icon: indexStatus === "ready" ? "tick-circle" : indexStatus === "indexing" ? "refresh" : "warning-sign",
        intentStatus: indexStatus === "ready" ? "success" : indexStatus === "indexing" ? "primary" : indexStatus === "stale" ? "warning" : "danger",
        value: i18n.t(`ontology.objectIndex.${indexStatus}`)
      },
      {
        id: "edits",
        label: i18n.t("detail.edits"),
        intentStatus: manualEditsAllowed ? "success" : "warning",
        value: i18n.t(manualEditsAllowed ? "detail.enabled" : "detail.disabled")
      }
    ]
  };
}

export function buildObjectDataTabModel(
  backingDatasources: ObjectBackingDatasourceRow[],
  displayName: string,
  i18n: I18nApi,
  properties: ObjectPropertyRow[] = [],
  objectType?: ObjectType,
  records: PlatformObjectRecord[] = []
): ObjectDataTabModel {
  const conflictSource = backingDatasources[0];
  const conflictSourceName = conflictSource?.name ?? displayName;
  const hasRealBackingDatasource = backingDatasources.some((source) => source.sourceKind !== "generated");
  const previewColumns = objectDataPreviewColumns(properties);
  const previewRows = objectDataPreviewRows(records, previewColumns);
  const previewMode = previewRows.length ? "records" : "schema";
  const runtimeStages = objectType?.runtime?.pipelineStages ?? [];
  return {
    conflictSourceName,
    conflictSourcePropertiesLabel: i18n.t("common.properties", { count: i18n.number(conflictSource?.coverageCount ?? 0) }),
    hasRealBackingDatasource,
    livePipelineAvailable: runtimeStages.length > 0,
    pipelineNodes: runtimeStages.map((stage) => ({
      id: stage.id,
      label: displayText(stage.label, i18n) ?? stage.id,
      icon: stage.id === "objectStorageV2" ? "database" : "data-lineage",
      status: stage.status,
      ...(stage.progressPercent !== undefined ? { progress: `${stage.progressPercent}%` } : {})
    })),
    previewDescription: previewRows.length
      ? i18n.t("preview.callout")
      : hasRealBackingDatasource
        ? i18n.t("detail.schemaSamplePreviewWithDatasource")
        : i18n.t("detail.schemaSamplePreviewNoDatasource"),
    previewLabel: previewRows.length
      ? i18n.t("detail.objectPreview")
      : i18n.t("detail.schemaSamplePreview"),
    previewColumns,
    previewMode,
    previewRows,
    storageDataStatus: objectType?.runtime?.objectStorageStatus
      ? i18n.status(objectType.runtime.objectStorageStatus)
      : i18n.status("unknown"),
    storageDataStatusIntent: objectType?.runtime?.objectStorageStatus === "ready" ? "primary" : "warning",
    storageSchemaStatus: objectType?.runtime?.schemaStatus
      ? i18n.status(objectType.runtime.schemaStatus)
      : i18n.status("unknown"),
    storageSchemaStatusIntent: objectType?.runtime?.schemaStatus === "ready" ? "success" : "warning"
  };
}

export function buildObjectLinkRows(
  objectType: ObjectType,
  relatedLinks: LinkType[],
  i18n: I18nApi
): ObjectLinkRow[] {
  return relatedLinks.map((link) => {
    const direction = objectLinkDirection(objectType, link);
    return {
      cardinality: link.cardinality ? i18n.t(`detail.cardinality.${link.cardinality}`) : i18n.t("common.notAvailable"),
      direction,
      directionLabel: direction === "incoming"
        ? i18n.t("detail.incoming")
        : direction === "outgoing" || direction === "self"
          ? i18n.t("detail.outgoing")
          : i18n.t("common.notAvailable"),
      from: link.from,
      id: link.id,
      name: linkName(link),
      payload: link,
      sourceProperty: link.sourceProperty ?? i18n.t("common.notAvailable"),
      targetProperty: link.targetProperty ?? i18n.t("common.notAvailable"),
      status: i18n.status(ontologyLinkDisplayStatus(link)),
      to: link.to
    };
  });
}

export function buildObjectUsageModel({
  actionRows,
  i18n,
  objectType,
  relatedLinks,
  relatedPatterns
}: {
  actionRows: ObjectActionRow[];
  i18n: I18nApi;
  objectType: ObjectType;
  relatedLinks: LinkType[];
  relatedPatterns: QueryPattern[];
}): ObjectUsageModel {
  const directions = relatedLinks.map((link) => objectLinkDirection(objectType, link));
  const dependentCount = relatedPatterns.length + actionRows.length + relatedLinks.length;
  const outboundCount = directions.filter((direction) => direction === "outgoing" || direction === "self").length;
  return {
    patternRows: relatedPatterns.map((pattern) => ({
      description: patternDescription(pattern, i18n),
      id: pattern.id,
      name: patternDisplayName(pattern, i18n),
      payload: pattern,
      traverses: pattern.traverses ?? []
    })),
    stats: [
      { id: "dependents", label: i18n.t("detail.dependents"), value: i18n.number(dependentCount) },
      { id: "outboundLinks", label: i18n.t("detail.outboundLinks"), value: i18n.number(outboundCount) },
      { id: "queryPatterns", label: i18n.t("detail.queryPatterns"), value: i18n.number(relatedPatterns.length) },
      { id: "actionCoverage", label: i18n.t("detail.actionCoverage"), value: i18n.number(actionRows.length) }
    ]
  };
}

export function buildObjectSecurityControls(
  objectType: ObjectType,
  i18n: I18nApi
): ObjectSecurityControlModel[] {
  const security = objectType.security;
  const objectPolicies = security?.objectPolicies ?? [];
  const propertyPolicies = security?.propertyPolicies ?? [];
  const policyStatus = (statuses: string[]): string => {
    if (!statuses.length) return "unknown";
    if (statuses.some((status) => status === "blocked" || status === "failed")) return "blocked";
    if (statuses.some((status) => status !== "ready")) return "partial";
    return "ready";
  };
  return [
    {
      id: "accessRequirements",
      icon: "eye-open",
      label: i18n.t("detail.accessRequirements"),
      value: security
        ? i18n.t(`detail.securityInheritance.${security.inheritance}`)
        : i18n.status("unknown"),
      status: security?.inheritance === "unknown" || !security ? "unknown" : "ready"
    },
    {
      id: "objectPolicies",
      icon: "shield",
      label: i18n.t("detail.objectSecurityPolicies"),
      value: i18n.number(objectPolicies.length),
      status: policyStatus(objectPolicies.map((policy) => policy.status))
    },
    {
      id: "propertyPolicies",
      icon: "key",
      label: i18n.t("detail.propertySecurityPolicies"),
      value: i18n.number(propertyPolicies.length),
      status: policyStatus(propertyPolicies.map((policy) => policy.status))
    },
    {
      id: "policyEvaluation",
      icon: "history",
      label: i18n.t("detail.policyEvaluation"),
      value: security?.evaluatedAt ?? i18n.status("unknown"),
      status: security?.evaluatedAt ? "ready" : "unknown"
    }
  ];
}

export function mappedColumnCount(properties: ObjectPropertyRow[]): number {
  return properties.filter((property) => property.isMapped).length;
}

export function requiredPropertyCount(properties: ObjectPropertyRow[]): number {
  return properties.filter((property) => property.required).length;
}

export function actionSummaryCounts(actionRows: ObjectActionRow[]): { generatedActionCount: number; approvalActionCount: number } {
  return {
    generatedActionCount: actionRows.filter((action) => action.generated).length,
    approvalActionCount: actionRows.filter((action) => action.approvalRequired).length
  };
}

function objectTypePropertyCount(objectType: ObjectType): number {
  return objectType.properties?.length ? objectType.properties.length : count(objectTypeProperties(objectType));
}

function projectDatasetDisplayName(
  dataset: { projectId: string; resourceId: string },
  objectBinding: ProjectResourceBinding | undefined,
  sourceResourceName?: string
): string {
  const boundName = objectBinding?.projectId === dataset.projectId && objectBinding.resourceId === dataset.resourceId
    ? objectBinding.resourceName
    : undefined;
  const explicitName = sourceResourceName ?? boundName;
  return explicitName?.replace(/\.[^.]+$/, "") || dataset.resourceId;
}

function objectDataPreviewColumns(properties: ObjectPropertyRow[]): ObjectDataPreviewColumn[] {
  return properties
    .filter((property) => !property.derived)
    .slice(0, 10)
    .map((property) => ({
      id: property.id,
      label: property.sourceKind === "mapped" ? property.source : property.name,
      type: property.type
    }));
}

export function objectDataPreviewRows(
  records: PlatformObjectRecord[],
  columns: ObjectDataPreviewColumn[]
): ObjectDataPreviewRow[] {
  return records.map((record) => {
    const values: Record<string, string> = {};
    for (const column of columns) {
      values[column.id] = objectDataPreviewValue(record.properties[column.id]);
    }
    return {
      id: `${record.objectTypeId}:${record.objectId}`,
      values
    };
  });
}

function objectDataPreviewValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(objectDataPreviewValue).filter(Boolean).join(", ");
  return "";
}

export function fallbackPluralName(objectType: ObjectType, i18n: I18nApi, pluralize: (value: string) => string): string {
  return objectType.pluralName ?? pluralize(objectTypeDisplayName(objectType, i18n));
}

function objectPropertyRow(
  property: Omit<ObjectPropertyRow, "columnLabel" | "isMapped" | "sourceKind">,
  i18n: I18nApi
): ObjectPropertyRow {
  const sourceKind = objectPropertySourceKind(property.source, i18n);
  const isMapped = sourceKind === "mapped";
  return {
    ...property,
    columnLabel: isMapped ? property.source : i18n.t("detail.editOnly"),
    isMapped,
    sourceKind
  };
}

export function displayVisibilityLabel(
  visibility: ObjectType["displayVisibility"] | ObjectPropertyRow["displayVisibility"] | undefined,
  i18n: I18nApi
): string {
  if (visibility === "prominent") return i18n.t("detail.visibilityProminent");
  if (visibility === "normal") return i18n.t("detail.visibilityNormal");
  if (visibility === "hidden") return i18n.t("detail.visibilityHidden");
  return i18n.status("unknown");
}

function objectPropertySourceKind(source: string, i18n: I18nApi): ObjectPropertyRow["sourceKind"] {
  if (source === i18n.t("detail.systemGenerated")) return "system";
  if (source === i18n.t("detail.registry")) return "registry";
  return "mapped";
}
