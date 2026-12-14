import {
  ontologySupportedPropertyTypes,
  type OntologyPropertyType
} from "#shared/ontology-property-types";
import type { OntologyCoordinateTransformDefinition } from "#shared/ontology";
import { localizedText } from "./localized-text";
import type {
  ActionType,
  FoundryConfigDraftRecord,
  FoundryConfigWorkspaceResponse,
  LocalObjectType,
  LocalizedText,
  ObjectType,
  ProjectResourceBinding
} from "./types";

export {
  mergeActionTypesWithDrafts,
  mergeObjectTypesWithDrafts,
  upsertDraftObject
} from "./foundry-draft-collection";

function isDraftRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function trimString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => isDraftRecord(item))
    : [];
}

function uniqueStrings(values: Array<string | undefined>): string[] {
  return [...new Set(values.map((value) => value?.trim()).filter((value): value is string => Boolean(value)))];
}

function localizedTextValue(value: unknown): LocalizedText | undefined {
  const direct = trimString(value);
  if (direct) return direct;
  if (!isDraftRecord(value)) return undefined;

  const nestedTranslations = isDraftRecord(value.translations) ? value.translations : {};
  const translations = Object.fromEntries(
    Object.entries({ ...nestedTranslations, ...value })
      .filter(([key, text]) => key !== "default" && key !== "translations" && typeof text === "string" && text.trim())
      .map(([key, text]) => [key, (text as string).trim()])
  );
  const fallback = trimString(value.default)
    ?? translations["en-US"]
    ?? translations["zh-CN"]
    ?? Object.values(translations)[0];
  if (!fallback) return undefined;
  return Object.keys(translations).length ? { default: fallback, translations } : fallback;
}

function defaultText(value: LocalizedText | null | undefined): string | undefined {
  return localizedText(value, "en-US") ?? undefined;
}

function stringField(record: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = trimString(record[key]);
    if (value) return value;
  }
  return undefined;
}

function stringArrayField(record: Record<string, unknown>, ...keys: string[]): string[] {
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value)) return uniqueStrings(value.map(trimString));
  }
  return [];
}

function stringRecordField(record: Record<string, unknown>, key: string): Record<string, string> | undefined {
  const value = record[key];
  if (!isDraftRecord(value)) return undefined;
  const entries = Object.entries(value).flatMap(([entryKey, entryValue]) => {
    const normalizedKey = entryKey.trim();
    const normalizedValue = typeof entryValue === "string" ? entryValue.trim() : "";
    return normalizedKey && normalizedValue ? [[normalizedKey, normalizedValue] as const] : [];
  });
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function localizedTextField(record: Record<string, unknown>, ...keys: string[]): LocalizedText | undefined {
  for (const key of keys) {
    const value = localizedTextValue(record[key]);
    if (value) return value;
  }
  return undefined;
}

function localizedStringField(record: Record<string, unknown>, ...keys: string[]): string | undefined {
  return stringField(record, ...keys) ?? defaultText(localizedTextField(record, ...keys));
}

function typeDevelopmentStatusField(record: Record<string, unknown>): "active" | "experimental" | "deprecated" | "example" | undefined {
  const value = stringField(record, "developmentStatus");
  return value === "active" || value === "experimental" || value === "deprecated" || value === "example"
    ? value
    : undefined;
}

function objectTypeDevelopmentStatusField(
  record: Record<string, unknown>
): "promoted" | "active" | "experimental" | "deprecated" | "example" | undefined {
  const value = stringField(record, "developmentStatus");
  return value === "promoted" ? value : typeDevelopmentStatusField(record);
}

function displayVisibilityField(record: Record<string, unknown>): "prominent" | "normal" | "hidden" | undefined {
  const value = stringField(record, "displayVisibility");
  return value === "prominent" || value === "normal" || value === "hidden" ? value : undefined;
}

function projectBindingFromRecord(record: Record<string, unknown>, fallback?: FoundryConfigDraftRecord): ProjectResourceBinding | undefined {
  const nested = isDraftRecord(record.projectBinding) ? record.projectBinding : {};
  const projectId = stringField(record, "projectId") ?? stringField(nested, "projectId") ?? fallback?.projectId;
  if (!projectId) return undefined;
  const resourceId = stringField(record, "resourceId") ?? stringField(nested, "resourceId") ?? fallback?.resourceId;
  const resourceType = stringField(record, "resourceType") ?? stringField(nested, "resourceType") ?? fallback?.resourceType;
  const resourceName = stringField(record, "resourceName") ?? stringField(nested, "resourceName") ?? fallback?.resourceName;
  const source = stringField(record, "source") ?? stringField(nested, "source");
  return {
    projectId,
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {}),
    ...(resourceName ? { resourceName } : {}),
    ...(source ? { source } : {})
  };
}

function normalizeOntologyPropertyType(value: string | undefined): OntologyPropertyType {
  const normalized = value?.trim();
  return ontologySupportedPropertyTypes.includes(normalized as OntologyPropertyType)
    ? normalized as OntologyPropertyType
    : "string";
}

export function actionTypeFromFoundryDraft(draft: FoundryConfigDraftRecord): ActionType | null {
  if (draft.kind !== "action_type" || !["draft", "validated", "in_review", "published"].includes(draft.status) || !isDraftRecord(draft.payload)) return null;
  const payload = draft.payload;
  const id = stringField(payload, "id") ?? draft.draftId;
  const title = localizedStringField(payload, "title", "name", "label") ?? draft.title ?? id;
  if (!id || !title) return null;
  const projectBinding = projectBindingFromRecord(payload, draft);

  const parameters = actionTypeParametersFromPayload(payload.parameters);
  const effects = actionTypeEffectsFromPayload(payload.effects);
  const ontologyEffects = effects.filter((effect) => effect.kind !== "webhook" && effect.kind !== "notify");
  const ontology = isDraftRecord(payload.ontology) ? payload.ontology : {};
  const executor = isDraftRecord(payload.executor) ? payload.executor : {};
  const executorFunction = isDraftRecord(executor.function) ? executor.function : {};
  const configuredPrimaryObjectType = stringField(ontology, "primaryObjectType");
  const affectedObjectTypes = stringArrayField(ontology, "affectedObjectTypes");
  const effectObjectTypes = stringArrayField(ontology, "effectObjectTypes");
  const objectTypes = uniqueStrings([
    ...stringArrayField(payload, "objectTypes"),
    ...stringArrayField(executorFunction, "objectTypeIds"),
    configuredPrimaryObjectType,
    ...affectedObjectTypes,
    ...effectObjectTypes,
    ...parameters.map((parameter) => parameter.objectType),
    ...ontologyEffects.map((effect) => effect.target)
  ]);
  const primaryObjectType = configuredPrimaryObjectType ?? objectTypes[0] ?? "";
  const requiredToolboxes = stringArrayField(payload, "requiredToolboxes", "toolboxes");
  const formPayload = isDraftRecord(payload.form) ? payload.form : null;
  const formContentOrder = formPayload
    ? stringArrayField(formPayload, "contentOrder")
    : stringArrayField(payload, "formContentOrder");
  const submissionCriteria = isDraftRecord(payload.submissionCriteria)
    ? payload.submissionCriteria as unknown as ActionType["submissionCriteria"]
    : undefined;

  return {
    id,
    version: stringField(payload, "version") ?? "1.0.0",
    title,
    name: localizedStringField(payload, "name", "title", "label") ?? title,
    description: localizedStringField(payload, "description") ?? "",
    icon: stringField(payload, "icon"),
    iconColor: stringField(payload, "iconColor"),
    operation: (stringField(payload, "operation") ?? "unknown") as ActionType["operation"],
    objectTypes,
    ontology: {
      primaryObjectType,
      affectedObjectTypes,
      effectObjectTypes
    },
    riskLevel: (stringField(payload, "riskLevel") ?? "medium") as ActionType["riskLevel"],
    executionMode: (stringField(payload, "executionMode") ?? "blocked") as ActionType["executionMode"],
    approvalRequired: payload.approvalRequired !== false,
    realWriteEnvironmentFlag: stringField(payload, "realWriteEnvironmentFlag") ?? "PLATFORM_REAL_WRITE_ENABLED",
    parameters,
    ...(formPayload || formContentOrder.length ? {
      form: {
        layout: formPayload?.layout === "table" ? "table" : "form",
        contentOrder: formContentOrder
      },
      formContentOrder
    } : {}),
    ...(submissionCriteria ? { submissionCriteria } : {}),
    ...(typeof payload.revertButtonAfterSubmission === "boolean"
      ? { revertButtonAfterSubmission: payload.revertButtonAfterSubmission }
      : {}),
    ...(isDraftRecord(payload.monitoring)
      ? { monitoring: payload.monitoring as unknown as ActionType["monitoring"] }
      : {}),
    validationRules: recordArray(payload.validationRules) as unknown as ActionType["validationRules"],
    effects,
    requiredToolboxes,
    preflight: isDraftRecord(payload.preflight) ? payload.preflight as unknown as ActionType["preflight"] : undefined,
    modelBinding: isDraftRecord(payload.modelBinding) ? payload.modelBinding as unknown as ActionType["modelBinding"] : undefined,
    authorization: isDraftRecord(payload.authorization) ? payload.authorization as ActionType["authorization"] : undefined,
    executor: actionTypeExecutorFromPayload(payload.executor),
    guardrails: stringArrayField(payload, "guardrails"),
    actionKind: stringField(payload, "actionKind"),
    source: stringField(payload, "source"),
    requiredContext: objectTypes.length ? objectTypes : parameters.map((parameter) => parameter.id),
    toolboxes: requiredToolboxes,
    projectId: projectBinding?.projectId,
    resourceId: projectBinding?.resourceId,
    resourceType: projectBinding?.resourceType,
    resourceName: projectBinding?.resourceName,
    projectBinding,
    localDraft: draft.status !== "published",
    editedAt: draft.updatedAt,
    draftId: draft.draftId,
    draftStatus: draft.status,
    validation: draft.validation
  };
}

export function draftActionTypesFromWorkspace(workspace: FoundryConfigWorkspaceResponse | null): ActionType[] {
  return (workspace?.drafts ?? [])
    .map(actionTypeFromFoundryDraft)
    .filter((actionType): actionType is ActionType => Boolean(actionType));
}

function actionTypeParametersFromPayload(value: unknown): NonNullable<ActionType["parameters"]> {
  const parameters: NonNullable<ActionType["parameters"]> = [];
  for (const parameter of recordArray(value)) {
    const id = stringField(parameter, "id");
    if (!id) continue;
    const typeClasses = recordArray(parameter.typeClasses).flatMap((typeClass) => {
      const kind = stringField(typeClass, "kind");
      const name = stringField(typeClass, "name", "value");
      return kind && name ? [{ kind, name }] : [];
    });
    parameters.push({
      id,
      label: localizedStringField(parameter, "label", "name") ?? id,
      type: (stringField(parameter, "type") ?? "string") as NonNullable<ActionType["parameters"]>[number]["type"],
      required: parameter.required === true,
      description: localizedStringField(parameter, "description"),
      objectType: stringField(parameter, "objectType"),
      interfaceId: stringField(parameter, "interfaceId"),
      ...(stringField(parameter, "structTypeId")
        ? { structTypeId: stringField(parameter, "structTypeId") }
        : {}),
      ...(Array.isArray(parameter.structFields)
        ? { structFields: parameter.structFields as NonNullable<NonNullable<ActionType["parameters"]>[number]["structFields"]> }
        : {}),
      ...(stringArrayField(parameter, "allowedObjectTypeIds").length
        ? { allowedObjectTypeIds: stringArrayField(parameter, "allowedObjectTypeIds") }
        : {}),
      ...(parameter.allowMultiple === true ? { allowMultiple: true } : {}),
      ...(stringField(parameter, "mediaSourceRid")
        ? { mediaSourceRid: stringField(parameter, "mediaSourceRid") }
        : {}),
      ...(typeof parameter.secret === "boolean" ? { secret: parameter.secret } : {}),
      ...(typeClasses.length ? { typeClasses } : {}),
      ...(stringArrayField(parameter, "enumValues", "options").length
        ? { enumValues: stringArrayField(parameter, "enumValues", "options") }
        : {}),
      ...(parameter.inputMode === "user_input" || parameter.inputMode === "multiple_choice" || parameter.inputMode === "read_only"
        ? { inputMode: parameter.inputMode }
        : {}),
      ...(parameter.visibility === "visible" || parameter.visibility === "hidden"
        ? { visibility: parameter.visibility }
        : {}),
      ...(isDraftRecord(parameter.defaultValue)
        ? { defaultValue: parameter.defaultValue as unknown as NonNullable<ActionType["parameters"]>[number]["defaultValue"] }
        : {}),
      ...(isDraftRecord(parameter.dropdown)
        ? { dropdown: parameter.dropdown as unknown as NonNullable<ActionType["parameters"]>[number]["dropdown"] }
        : {}),
      ...(Array.isArray(parameter.overrides)
        ? { overrides: parameter.overrides as NonNullable<ActionType["parameters"]>[number]["overrides"] }
        : {})
    });
  }
  return parameters;
}

function actionTypeEffectsFromPayload(value: unknown): ActionType["effects"] {
  return recordArray(value)
    .map((effect, index) => {
      const kind = stringField(effect, "kind") ?? "blocked";
      const target = stringField(effect, "target") ?? "";
      const fallbackId = uniqueStrings([kind, target]).join("-") || `effect-${index + 1}`;
      const id = stringField(effect, "id") ?? fallbackId;
      return {
        id,
        kind: kind as ActionType["effects"][number]["kind"],
        target,
        description: localizedStringField(effect, "description") ?? (target || id),
        ...(stringField(effect, "endpoint") ? { endpoint: stringField(effect, "endpoint") } : {}),
        ...(stringField(effect, "objectParameterId") ? { objectParameterId: stringField(effect, "objectParameterId") } : {}),
        ...(Array.isArray(effect.propertyMappings)
          ? { propertyMappings: effect.propertyMappings as NonNullable<ActionType["effects"][number]["propertyMappings"]> }
          : {}),
        ...(isDraftRecord(effect.link)
          ? { link: effect.link as unknown as NonNullable<ActionType["effects"][number]["link"]> }
          : {}),
        ...(isDraftRecord(effect.interface)
          ? { interface: effect.interface as unknown as NonNullable<ActionType["effects"][number]["interface"]> }
          : {}),
        ...(isDraftRecord(effect.function)
          ? { function: effect.function as unknown as NonNullable<ActionType["effects"][number]["function"]> }
          : {}),
        ...(isDraftRecord(effect.webhook)
          ? { webhook: effect.webhook as unknown as NonNullable<ActionType["effects"][number]["webhook"]> }
          : {}),
        ...(isDraftRecord(effect.notification)
          ? { notification: effect.notification as unknown as NonNullable<ActionType["effects"][number]["notification"]> }
          : {})
      };
    });
}

function actionTypeExecutorFromPayload(value: unknown): ActionType["executor"] | undefined {
  if (!isDraftRecord(value)) return undefined;
  const governedTaskId = stringField(value, "governedTaskId", "taskId");
  const isolation = stringField(value, "isolation") === "external_worker" ? "external_worker" as const : undefined;
  const dataConnection = isDraftRecord(value.dataConnection)
    ? {
        sourceTypeId: stringField(value.dataConnection, "sourceTypeId") ?? "",
        sourceId: stringField(value.dataConnection, "sourceId") ?? "",
        objectRef: stringField(value.dataConnection, "objectRef") ?? "",
        action: stringField(value.dataConnection, "action") === "create" ? "create" as const : "update" as const,
        ...(stringField(value.dataConnection, "createdObjectTypeId")
          ? { createdObjectTypeId: stringField(value.dataConnection, "createdObjectTypeId") }
          : {}),
        ...(value.dataConnection.objectStorageVersion === "osv2"
          ? { objectStorageVersion: "osv2" as const }
          : {}),
        ...(stringField(value.dataConnection, "recordIdParameterId")
          ? { recordIdParameterId: stringField(value.dataConnection, "recordIdParameterId") }
          : {}),
        ...(stringField(value.dataConnection, "expectedRevisionParameterId")
          ? { expectedRevisionParameterId: stringField(value.dataConnection, "expectedRevisionParameterId") }
          : {}),
        ...(stringRecordField(value.dataConnection, "expectedRevisionParameterIdsByObjectParameterId")
          ? {
              expectedRevisionParameterIdsByObjectParameterId: stringRecordField(
                value.dataConnection,
                "expectedRevisionParameterIdsByObjectParameterId"
              )
            }
          : {}),
        ...(value.dataConnection.multiRecordWriteMode === "partial_with_reconciliation"
          ? { multiRecordWriteMode: "partial_with_reconciliation" as const }
          : {})
      }
    : undefined;
  return {
    name: stringField(value, "name") ?? "pending",
    supported: value.supported === true,
    ...(typeof value.revertSupported === "boolean"
      ? { revertSupported: value.revertSupported }
      : {}),
    notes: stringArrayField(value, "notes"),
    ...(governedTaskId ? { governedTaskId } : {}),
    ...(isolation ? { isolation } : {}),
    ...(dataConnection ? { dataConnection } : {})
  };
}

function panelObjectViewFromDraft(value: unknown): LocalObjectType["panelObjectView"] | undefined {
  if (!isDraftRecord(value)) return undefined;
  const id = stringField(value, "id");
  if (!id) return undefined;
  return {
    id,
    ...(localizedTextField(value, "title") ? { title: localizedTextField(value, "title") } : {}),
    sections: recordArray(value.sections).flatMap((section) => {
      const sectionId = stringField(section, "id");
      if (!sectionId) return [];
      const columns = section.columns === 2 ? 2 : 1;
      return [{
        id: sectionId,
        ...(localizedTextField(section, "title") ? { title: localizedTextField(section, "title") } : {}),
        propertyIds: stringArrayField(section, "propertyIds"),
        columns
      }];
    })
  };
}

export function objectTypeFromFoundryDraft(draft: FoundryConfigDraftRecord): LocalObjectType | null {
  if (draft.kind !== "ontology_object_type" || !["draft", "validated", "in_review"].includes(draft.status) || !isDraftRecord(draft.payload)) return null;
  const payload = draft.payload;
  const id = stringField(payload, "id");
  const label = localizedTextField(payload, "label") ?? stringField(payload, "name", "title") ?? draft.title;
  const description = localizedTextField(payload, "description") ?? stringField(payload, "name", "title") ?? draft.title;
  const name = stringField(payload, "name", "title") ?? defaultText(label) ?? id;
  if (!id || !name) return null;
  const properties: LocalObjectType["properties"] = Array.isArray(payload.properties)
    ? payload.properties
      .filter(isDraftRecord)
      .map((property) => {
        const propertyId = stringField(property, "id") ?? "";
        const propertyLabel = localizedTextField(property, "label") ?? stringField(property, "name") ?? propertyId;
        return {
          id: propertyId,
          apiName: stringField(property, "apiName"),
          rid: stringField(property, "rid"),
          developmentStatus: typeDevelopmentStatusField(property),
          displayVisibility: displayVisibilityField(property),
          label: propertyLabel || "Property",
          type: normalizeOntologyPropertyType(stringField(property, "type")),
          arrayItemType: stringField(property, "arrayItemType") as NonNullable<LocalObjectType["properties"]>[number]["arrayItemType"],
          structTypeId: stringField(property, "structTypeId"),
          mediaSourceRid: stringField(property, "mediaSourceRid"),
          required: property.required === true,
          sourceField: stringField(property, "sourceField"),
          description: localizedTextField(property, "description"),
          enumValues: stringArrayField(property, "enumValues"),
          sharedPropertyId: stringField(property, "sharedPropertyId"),
          valueTypeId: stringField(property, "valueTypeId"),
          ...(Array.isArray(property.renderHints) ? { renderHints: property.renderHints as LocalObjectType["properties"][number]["renderHints"] } : {}),
          ...(isDraftRecord(property.valueFormatting) ? { valueFormatting: property.valueFormatting as unknown as LocalObjectType["properties"][number]["valueFormatting"] } : {}),
          ...(Array.isArray(property.conditionalFormatting) ? { conditionalFormatting: property.conditionalFormatting as LocalObjectType["properties"][number]["conditionalFormatting"] } : {}),
          ...(Array.isArray(property.typeClasses) ? { typeClasses: property.typeClasses as LocalObjectType["properties"][number]["typeClasses"] } : {}),
          inlineEditActionTypeId: stringField(property, "inlineEditActionTypeId")
        };
      })
      .filter((property) => property.id)
    : [];
  const propertyIdsFromProperties = Array.isArray(payload.properties)
    ? payload.properties
      .filter(isDraftRecord)
      .filter((property) => property.required === true)
      .map((property) => stringField(property, "id"))
      .filter((value): value is string => Boolean(value))
    : [];
  const keyProperties = stringArrayField(payload, "keyProperties");
  const normalizedKeyProperties = keyProperties.length ? keyProperties : propertyIdsFromProperties;
  const primaryKey = stringField(payload, "primaryKey") ?? normalizedKeyProperties[0] ?? properties[0]?.id ?? id;
  const displayField = stringField(payload, "displayField") ?? stringField(payload, "titleProperty") ?? properties[0]?.id ?? primaryKey;
  const panelObjectView = panelObjectViewFromDraft(payload.panelObjectView);
  const defaultSelectionPanel = (
    payload.defaultSelectionPanel === "properties"
    || payload.defaultSelectionPanel === "series"
    || payload.defaultSelectionPanel === "events"
    || payload.defaultSelectionPanel === "object_view"
  ) ? payload.defaultSelectionPanel : undefined;
  return {
    id,
    apiName: stringField(payload, "apiName"),
    rid: stringField(payload, "rid"),
    developmentStatus: objectTypeDevelopmentStatusField(payload),
    displayVisibility: displayVisibilityField(payload),
    name,
    pluralName: stringField(payload, "pluralName"),
    icon: stringField(payload, "icon"),
    iconColor: stringField(payload, "iconColor"),
    label,
    description,
    category: stringField(payload, "category") ?? "custom",
    groups: stringArrayField(payload, "groups"),
    interfaces: stringArrayField(payload, "interfaces"),
    primaryKey,
    displayField,
    dataSources: stringArrayField(payload, "dataSources"),
    lifecycleStates: stringArrayField(payload, "lifecycleStates"),
    keyProperties: normalizedKeyProperties,
    properties,
    ...(Array.isArray(payload.timeSeriesProperties)
      ? { timeSeriesProperties: payload.timeSeriesProperties as NonNullable<LocalObjectType["timeSeriesProperties"]> }
      : {}),
    ...(isDraftRecord(payload.event) ? { event: payload.event as unknown as NonNullable<LocalObjectType["event"]> } : {}),
    derivedSignals: stringArrayField(payload, "derivedSignals"),
    tools: stringArrayField(payload, "tools"),
    mappedTools: stringArrayField(payload, "mappedTools"),
    ...(panelObjectView ? { panelObjectView } : {}),
    ...(defaultSelectionPanel ? { defaultSelectionPanel } : {}),
    ...(isDraftRecord(payload.sourceBlueprint)
      ? { sourceBlueprint: payload.sourceBlueprint as unknown as NonNullable<LocalObjectType["sourceBlueprint"]> }
      : {}),
    ...(isDraftRecord(payload.spatial)
      ? { spatial: payload.spatial as unknown as NonNullable<LocalObjectType["spatial"]> }
      : {}),
    ...(Array.isArray(payload.coordinateTransforms)
      ? {
          coordinateTransforms: payload.coordinateTransforms
            .filter(isDraftRecord)
            .map((transform) => ({
              ...transform,
              ...(isDraftRecord(transform.source) ? { source: { ...transform.source } } : {}),
              ...(isDraftRecord(transform.target) ? { target: { ...transform.target } } : {})
            })) as OntologyCoordinateTransformDefinition[]
        }
      : {}),
    projectBinding: projectBindingFromRecord(payload, draft),
    generatedActionKinds: stringArrayField(payload, "generatedActionKinds")
      .filter((value): value is "create" | "modify" | "delete" => value === "create" || value === "modify" || value === "delete"),
    actionSubmission: actionSubmissionFromPayload(payload.actionSubmission),
    localDraft: true,
    editedAt: draft.updatedAt,
    draftId: draft.draftId,
    draftRevision: draft.revision,
    draftStatus: draft.status,
    validation: draft.validation
  };
}

export function draftObjectsFromWorkspace(workspace: FoundryConfigWorkspaceResponse | null): LocalObjectType[] {
  return (workspace?.drafts ?? [])
    .flatMap((draft) => {
      const directObjectType = objectTypeFromFoundryDraft(draft);
      if (directObjectType) return [directObjectType];
      if (draft.kind !== "ontology" || !["draft", "validated", "in_review"].includes(draft.status) || !isDraftRecord(draft.payload)) {
        return [];
      }
      return recordArray(draft.payload.objectTypes)
        .filter((objectType) => Array.isArray(objectType.properties))
        .map((objectType) => objectTypeFromFoundryDraft({
          ...draft,
          kind: "ontology_object_type",
          title: stringField(objectType, "name") ?? defaultText(localizedTextField(objectType, "label")) ?? draft.title,
          payload: objectType
        }))
        .filter((objectType): objectType is LocalObjectType => Boolean(objectType));
    });
}

function actionSubmissionFromPayload(value: unknown): LocalObjectType["actionSubmission"] | undefined {
  if (!isDraftRecord(value)) return undefined;
  const scope = stringField(value, "scope");
  if (scope !== "organization" && scope !== "group" && scope !== "user") return undefined;
  const principalId = stringField(value, "principalId");
  return principalId ? { scope, principalId } : undefined;
}
