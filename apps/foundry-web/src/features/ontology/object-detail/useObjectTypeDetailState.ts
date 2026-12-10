import { useEffect, useRef, useState } from "react";
import type { OntologyPropertyDefinition } from "#shared/ontology";
import { useI18n } from "../../../i18n/context";
import { objectRecordCount, objectRecordCountStatus, relatedOntologyLinks } from "../../../shared/ontology-relations";
import type { ActionType, CreateObjectTypeProperty, DataSource, LinkType, ObjectDetailTab, ObjectType, ObjectTypeConfigForm, OntologySourceMapping, QueryPattern, SaveObjectTypeConfig } from "../../../shared/types";
import { applyObjectTypeConfigForm, isRelatedAction, isRelatedPattern, isRelatedSource, objectTypeConfigChanged, objectTypeConfigForm, objectTypeDisplayName, objectTypeProperties } from "../../../shared/foundry-model";
import {
  actionSummaryCounts,
  automapObjectProperties,
  buildBackingDatasources,
  buildObjectActionRows,
  buildObjectProperties,
  buildObjectSourceColumns,
  mappedColumnCount as getMappedColumnCount,
  objectConfigReferenceValidation,
  objectPropertyDraftValidation,
  objectSourceColumnAvailable,
  objectValidationState,
  requiredPropertyCount as getRequiredPropertyCount
} from "./ObjectTypeDetailModel";
import type { ObjectRegistryValidation } from "./ObjectTypeDetailModel";

type UseObjectTypeDetailStateArgs = {
  objectType: ObjectType;
  objectScopeKey: string;
  projectId?: string | null;
  objectTypes: ObjectType[];
  links: LinkType[];
  actionTypes: ActionType[];
  dataSources: DataSource[];
  queryPatterns: QueryPattern[];
  sourceMappings: OntologySourceMapping[];
  registryValidation?: ObjectRegistryValidation;
  activeTab: ObjectDetailTab;
  configurationLocked?: boolean;
  onTabChange: (tab: ObjectDetailTab) => void;
  onSaveConfig: SaveObjectTypeConfig;
};

export function useObjectTypeDetailState({
  objectType,
  objectScopeKey,
  projectId,
  objectTypes,
  links,
  actionTypes,
  dataSources,
  queryPatterns,
  sourceMappings,
  registryValidation,
  configurationLocked = false,
  onTabChange,
  onSaveConfig
}: UseObjectTypeDetailStateArgs) {
  const i18n = useI18n();
  const [configForm, setConfigForm] = useState<ObjectTypeConfigForm>(() => objectTypeConfigForm(objectType));
  const [draftProperties, setDraftProperties] = useState(() => editablePropertiesForObjectType(objectType));
  const [appearanceDraft, setAppearanceDraft] = useState<Pick<ObjectType, "icon" | "iconColor">>();
  const [propertyEditorOpen, setPropertyEditorOpen] = useState(false);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null);
  const previousObjectTypeId = useRef(objectType.id);
  const objectConfigResetKey = JSON.stringify(objectTypeConfigForm(objectType));
  const objectPropertiesResetKey = JSON.stringify(editablePropertiesForObjectType(objectType));

  useEffect(() => {
    setConfigForm(objectTypeConfigForm(objectType));
  }, [objectScopeKey, objectType.draftId, objectConfigResetKey]);

  useEffect(() => {
    setDraftProperties(editablePropertiesForObjectType(objectType));
  }, [objectScopeKey, objectType.draftId, objectPropertiesResetKey]);

  useEffect(() => {
    setAppearanceDraft(undefined);
  }, [objectScopeKey, objectType.draftId, objectType.icon, objectType.iconColor]);

  useEffect(() => {
    if (previousObjectTypeId.current !== objectType.id) {
      previousObjectTypeId.current = objectType.id;
      onTabChange("overview");
    }
    setPropertyEditorOpen(false);
    setSelectedPropertyId(null);
  }, [objectScopeKey, objectType.id]);

  const editableObjectType = {
    ...applyObjectTypeConfigForm(objectType, configForm),
    ...appearanceDraft,
    properties: draftProperties
  };
  const configChanged = objectTypeConfigChanged(objectType, configForm)
    || objectTypePropertiesChanged(objectType, draftProperties)
    || Boolean(appearanceDraft);
  const relatedLinks = relatedOntologyLinks(editableObjectType, objectTypes, links, projectId);
  const relatedActions = actionTypes.filter((action) => isRelatedAction(editableObjectType, action));
  const relatedSources = dataSources.filter((source) => isRelatedSource(editableObjectType, source));
  const relatedPatterns = queryPatterns.filter((pattern) => isRelatedPattern(editableObjectType, pattern));
  const backingDatasources = buildBackingDatasources(editableObjectType, relatedSources, i18n);
  const { configuredProperties, properties } = buildObjectProperties(editableObjectType, i18n);
  const sourceColumns = buildObjectSourceColumns(
    editableObjectType.id,
    sourceMappings,
    editableObjectType.dataSources ?? [],
    editableObjectType
  );
  const selectedProperty = properties.find((property) => property.id === selectedPropertyId) ?? properties[0] ?? null;
  const mappedColumnCount = getMappedColumnCount(configuredProperties);
  const actionRows = buildObjectActionRows(editableObjectType, properties, relatedActions, i18n);

  const displayName = objectTypeDisplayName(editableObjectType, i18n);
  const objectCount = objectRecordCount(editableObjectType);
  const objectCountLabel = objectCount !== undefined
    ? i18n.t("detail.objectTypeSummary", { count: i18n.number(objectCount) })
    : i18n.t(`ontology.objectIndex.${objectRecordCountStatus(editableObjectType)}`);
  const remoteValidation = objectValidationState(editableObjectType, registryValidation);
  const configValidationItems = configChanged
    ? [
        ...objectConfigReferenceValidation(editableObjectType, configForm, i18n),
        ...objectPropertyDraftValidation(objectType, editableObjectType, configForm, i18n, sourceMappings)
      ]
    : [];
  const configHasValidationErrors = configValidationItems.some((item) => item.severity === "error");
  const validationItems = configChanged ? configValidationItems : remoteValidation.validationItems;
  const validationStatus = configChanged
    ? configHasValidationErrors
      ? "error"
      : "unknown"
    : remoteValidation.validationStatus;
  const requiredPropertyCount = getRequiredPropertyCount(configuredProperties);
  const { generatedActionCount, approvalActionCount } = actionSummaryCounts(actionRows);

  function updateConfigForm(patch: Partial<ObjectTypeConfigForm>) {
    if (configurationLocked) return;
    setConfigForm((current) => {
      const next = { ...current, ...patch };
      if (patch.name !== undefined && current.label.trim() === current.name.trim()) {
        next.label = patch.name;
      }
      return next;
    });
  }

  function resetConfigForm() {
    setConfigForm(objectTypeConfigForm(objectType));
    setDraftProperties(editablePropertiesForObjectType(objectType));
    setAppearanceDraft(undefined);
  }

  function createProperty(property: CreateObjectTypeProperty) {
    if (configurationLocked) return;
    const normalizedId = property.id.trim();
    if (
      !normalizedId
      || draftProperties.some((item) => item.id.trim() === normalizedId || (item.apiName ?? item.id).trim() === normalizedId)
    ) return;
    const sourceField = property.sourceField?.trim();
    if (sourceField && !sourceColumns.some((column) => column.sourceField === sourceField
      && objectSourceColumnAvailable(column, { id: normalizedId, type: property.type }, properties))) return;
    setDraftProperties((current) => [
      ...current,
      {
        id: normalizedId,
        label: property.label?.trim() || normalizedId,
        type: property.type,
        apiName: normalizedId,
        displayVisibility: "normal",
        developmentStatus: "experimental",
        required: property.required,
        ...(property.arrayItemType ? { arrayItemType: property.arrayItemType } : {}),
        ...(property.type === "struct"
          ? { structFields: property.structFields?.length
              ? property.structFields.map((field) => ({ ...field }))
              : [{ id: "field_1", apiName: "field_1", label: "Field 1", type: "string" as const }] }
          : {}),
        ...(property.mediaSourceRid?.trim() ? { mediaSourceRid: property.mediaSourceRid.trim() } : {}),
        ...(sourceField ? { sourceField } : {})
      }
    ]);
    setSelectedPropertyId(normalizedId);
    setPropertyEditorOpen(true);
  }

  function updateProperty(propertyId: string, patch: Partial<OntologyPropertyDefinition>) {
    if (configurationLocked) return;
    setDraftProperties((current) => updateEditableProperty(current, propertyId, patch));
  }

  function copyConditionalFormatting(sourcePropertyId: string, targetPropertyId: string): boolean {
    if (configurationLocked || !targetPropertyId || sourcePropertyId === targetPropertyId) return false;
    const source = draftProperties.find((property) => property.id === sourcePropertyId);
    if (!source?.conditionalFormatting?.length) return false;
    const copiedRules = source.conditionalFormatting.map((rule) => ({
      ...rule,
      formatting: { ...rule.formatting },
      ...(rule.kind === "standard" && rule.operand ? { operand: { ...rule.operand } } : {})
    }));
    updateProperty(targetPropertyId, { conditionalFormatting: copiedRules });
    return true;
  }

  function deleteProperty(propertyId: string) {
    if (configurationLocked) return;
    if (!canDeleteEditableProperty(draftProperties, propertyId, configForm)) return;
    setDraftProperties((current) => current.filter((candidate) => candidate.id !== propertyId));
    setSelectedPropertyId((current) => current === propertyId ? null : current);
    setPropertyEditorOpen(false);
  }

  function mapPropertyToSourceField(propertyId: string, sourceField?: string) {
    if (configurationLocked) return false;
    const property = properties.find((candidate) => candidate.id === propertyId);
    if (!property || property.derived) return false;
    if (!sourceField) {
      updateProperty(propertyId, { sourceField: undefined });
      return true;
    }
    const column = sourceColumns.find((candidate) => candidate.sourceField === sourceField);
    if (!column || !objectSourceColumnAvailable(column, property, properties)) return false;
    updateProperty(propertyId, { sourceField });
    return true;
  }

  function automapProperties() {
    if (configurationLocked) return { assignments: {}, mappedCount: 0, skippedCount: 0 };
    const result = automapObjectProperties(properties, sourceColumns);
    if (!result.mappedCount) return result;
    setDraftProperties((current) => current.map((property) => {
      return Object.hasOwn(result.assignments, property.id)
        ? { ...property, sourceField: result.assignments[property.id] }
        : property;
    }));
    return result;
  }

  function saveConfigDraft() {
    if (configHasValidationErrors || configurationLocked) return;
    void onSaveConfig(editableObjectType, { retainLocalOnFailure: false });
  }

  return {
    actionRows,
    approvalActionCount,
    backingDatasources,
    configChanged,
    configForm,
    configSaveDisabled: configHasValidationErrors || configurationLocked,
    configuredProperties,
    displayName,
    editableObjectType,
    generatedActionCount,
    i18n,
    mappedColumnCount,
    properties,
    propertyEditorOpen,
    relatedLinks,
    relatedPatterns,
    requiredPropertyCount,
    objectCountLabel,
    selectedProperty,
    sourceColumns,
    validationItems,
    validationStatus,
    closePropertyEditor: () => setPropertyEditorOpen(false),
    createProperty,
    copyConditionalFormatting,
    deleteProperty,
    automapProperties,
    mapPropertyToSourceField,
    openPropertyEditor: () => setPropertyEditorOpen(true),
    resetConfigForm,
    saveConfigDraft,
    setAppearanceDraft,
    selectProperty: setSelectedPropertyId,
    updateProperty,
    updateConfigForm
  };
}

type EditableObjectProperty = NonNullable<ObjectType["properties"]>[number];

export function editablePropertiesForObjectType(objectType: ObjectType): EditableObjectProperty[] {
  if (objectType.properties?.length) {
    return objectType.properties.map((property) => ({ ...property }));
  }
  return objectTypeProperties(objectType).map((id) => ({
    id,
    label: id,
    type: "string",
    required: true
  }));
}

export function objectTypePropertiesChanged(
  objectType: ObjectType,
  properties: EditableObjectProperty[]
): boolean {
  return JSON.stringify(editablePropertiesForObjectType(objectType)) !== JSON.stringify(properties);
}

export function updateEditableProperty(
  properties: EditableObjectProperty[],
  propertyId: string,
  patch: Partial<OntologyPropertyDefinition>
): EditableObjectProperty[] {
  return properties.map((property) => {
    if (property.id !== propertyId) return property;
    const next = { ...property, ...patch };
    if (patch.type !== undefined && patch.type !== property.type) {
      if (patch.type !== "array") delete next.arrayItemType;
      if (patch.type !== "media_reference") delete next.mediaSourceRid;
      // Value Types and Shared Properties are base-type contracts. Keeping
      // them across a base-type change would leave a draft with a stale,
      // incompatible reference that the editor no longer offers as a valid
      // choice. Formatting is also typed, so it must be rebuilt for the new
      // property type instead of being silently carried forward.
      delete next.valueTypeId;
      delete next.sharedPropertyId;
      delete next.valueFormatting;
    }
    const isStructProperty = next.type === "struct"
      || (next.type === "array" && next.arrayItemType === "struct");
    if (isStructProperty) {
      delete next.structTypeId;
      if (!next.structFields?.length) {
        next.structFields = [{ id: "field_1", apiName: "field_1", label: "Field 1", type: "string" }];
      }
    } else if (patch.type !== undefined || patch.arrayItemType !== undefined) {
      delete next.structTypeId;
      delete next.structFields;
    }
    return next;
  });
}

export function canDeleteEditableProperty(
  properties: EditableObjectProperty[],
  propertyId: string,
  configForm: Pick<ObjectTypeConfigForm, "primaryKey" | "displayField">
): boolean {
  const property = properties.find((candidate) => candidate.id === propertyId);
  return Boolean(
    property
    && property.developmentStatus !== "active"
    && propertyId !== configForm.primaryKey
    && propertyId !== configForm.displayField
  );
}
