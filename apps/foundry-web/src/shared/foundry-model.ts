import type { I18nApi } from "../i18n";
import {
  ontologySupportedPropertyTypes,
  type OntologyPropertyType
} from "#shared/ontology-property-types";
import { payloadArrayCount, payloadValue, selectionDetailRows } from "./inspector-model";
import { localizedText } from "./localized-text";
import { objectTypeProperties, objectTypePropertyIds } from "./ontology-object-model";
import {
  objectTypeMatchesEndpoint,
  resourceVisibleForObjectScope
} from "./ontology-relations";
export { isRelatedAction, isRelatedSource } from "./ontology-relations";
import type {
  ActionType,
  DataSource,
  FoundryConfigDraftStatus,
  LinkType,
  LocalizedText,
  ObjectType,
  ObjectTypeConfigForm,
  ObjectTypeDraftPayload,
  ProjectResourceBinding,
  QueryPattern,
  Scenario
} from "./types";
import { firstDefined, matchesQuery } from "./utils";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function trimString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => isRecord(item))
    : [];
}

function uniqueStrings(values: Array<string | undefined>): string[] {
  return [...new Set(values.map((value) => value?.trim()).filter((value): value is string => Boolean(value)))];
}

function projectBindingPayload(binding: ProjectResourceBinding | undefined): Pick<ObjectTypeDraftPayload, "projectId" | "resourceId" | "resourceType" | "resourceName" | "projectBinding"> {
  if (!binding?.projectId) return {};
  return {
    projectId: binding.projectId,
    ...(binding.resourceId ? { resourceId: binding.resourceId } : {}),
    ...(binding.resourceType ? { resourceType: binding.resourceType } : {}),
    ...(binding.resourceName ? { resourceName: binding.resourceName } : {}),
    projectBinding: binding
  };
}

const ontologyPropertyTypes = new Set<OntologyPropertyType>(ontologySupportedPropertyTypes);

export function normalizeOntologyPropertyType(value: string | undefined): OntologyPropertyType {
  const normalized = value?.trim();
  return ontologyPropertyTypes.has(normalized as OntologyPropertyType) ? normalized as OntologyPropertyType : "string";
}

export function stringField(record: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = trimString(record[key]);
    if (value) return value;
  }
  return undefined;
}

export function stringArrayField(record: Record<string, unknown>, ...keys: string[]): string[] {
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value)) {
      return uniqueStrings(value.map(trimString));
    }
  }
  return [];
}

function localizedTextValue(value: unknown): LocalizedText | undefined {
  const direct = trimString(value);
  if (direct) return direct;
  if (!isRecord(value)) return undefined;

  const nestedTranslations = isRecord(value.translations) ? value.translations : {};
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

export function defaultText(value: LocalizedText | null | undefined): string | undefined {
  return localizedText(value, "en-US") ?? undefined;
}

export function displayText(value: LocalizedText | null | undefined, i18n: I18nApi): string | undefined {
  return localizedText(value, i18n.locale) ?? undefined;
}

export function objectTypeName(objectType: ObjectType): string {
  return objectType.name ?? defaultText(objectType.label) ?? objectType.id;
}

export function objectTypeDisplayName(objectType: ObjectType, i18n: I18nApi): string {
  return displayText(objectType.label, i18n) ?? objectType.name ?? objectType.id;
}

export function objectTypeDescription(objectType: ObjectType, i18n: I18nApi): string | undefined {
  return displayText(objectType.description, i18n);
}

export function linkName(link: LinkType): string {
  return link.name ?? defaultText(link.label) ?? link.id;
}

export function linkDisplayName(link: LinkType, i18n: I18nApi): string {
  return displayText(link.label, i18n) ?? link.name ?? link.id;
}

export function sourceName(source: DataSource): string {
  return source.name ?? defaultText(source.label) ?? source.id;
}

export function sourceDisplayName(source: DataSource, i18n: I18nApi): string {
  return displayText(source.label, i18n) ?? source.name ?? source.id;
}

export function sourceDescription(source: DataSource, i18n: I18nApi): string | undefined {
  return displayText(source.description, i18n);
}

export function patternName(pattern: QueryPattern): string {
  return pattern.name ?? defaultText(pattern.label) ?? pattern.id;
}

export function patternDisplayName(pattern: QueryPattern, i18n: I18nApi): string {
  return displayText(pattern.label, i18n) ?? pattern.name ?? pattern.id;
}

export function patternDescription(pattern: QueryPattern, i18n: I18nApi): string | undefined {
  return displayText(pattern.description, i18n);
}

export function propertyDisplayName(property: NonNullable<ObjectType["properties"]>[number], i18n: I18nApi): string {
  return displayText(property.label, i18n) ?? property.id;
}

export { objectTypeProperties, objectTypePropertyIds };

export function objectTypeLifecycleStates(objectType: ObjectType): string[] {
  return objectType.lifecycleStates ?? [];
}

export function objectTypeTools(objectType: ObjectType): string[] {
  return firstDefined(objectType.tools, objectType.mappedTools) ?? [];
}

export function listToConfigText(values: string[] | undefined): string {
  return (values ?? []).join("\n");
}

export function splitConfigList(value: string): string[] {
  return [...new Set(value
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean))];
}

export function objectTypeConfigForm(objectType: ObjectType): ObjectTypeConfigForm {
  return {
    name: objectType.name ?? defaultText(objectType.label) ?? objectType.id,
    label: defaultText(objectType.label) ?? "",
    description: defaultText(objectType.description) ?? "",
    developmentStatus: objectType.developmentStatus ?? "",
    deprecationReason: defaultText(objectType.deprecation?.reason) ?? "",
    deprecationDeadline: objectType.deprecation?.deadline ?? "",
    replacementObjectTypeId: objectType.deprecation?.replacementObjectTypeId ?? "",
    displayVisibility: objectType.displayVisibility ?? "",
    primaryKey: objectType.primaryKey ?? "",
    displayField: objectType.displayField ?? "",
    keyProperties: listToConfigText(objectTypeProperties(objectType)),
    lifecycleStates: listToConfigText(objectTypeLifecycleStates(objectType)),
    mappedTools: listToConfigText(objectTypeTools(objectType)),
    derivedSignals: listToConfigText(objectType.derivedSignals),
    defaultSelectionPanel: objectType.defaultSelectionPanel ?? "properties",
    ...(objectType.searchAround ? { searchAround: {
      ...objectType.searchAround,
      incomingLinkTypeIdsToMerge: [...(objectType.searchAround.incomingLinkTypeIdsToMerge ?? [])],
      outgoingLinkTypeIdsToMerge: [...(objectType.searchAround.outgoingLinkTypeIdsToMerge ?? [])]
    } } : {}),
    h3Bindings: (objectType.spatial?.h3Bindings ?? []).map((binding) => ({ ...binding })),
    radiusPropertyId: objectType.spatial?.radiusPropertyId ?? "",
    ...(objectType.panelObjectView ? {
      panelObjectView: {
        ...objectType.panelObjectView,
        sections: objectType.panelObjectView.sections.map((section) => ({
          ...section,
          propertyIds: [...section.propertyIds]
        }))
      }
    } : {})
  };
}

export function applyObjectTypeConfigForm(objectType: ObjectType, form: ObjectTypeConfigForm): ObjectType {
  const mappedTools = splitConfigList(form.mappedTools);
  const h3Bindings = (form.h3Bindings ?? []).map((binding) => ({
    bindingId: binding.bindingId.trim(),
    propertyId: binding.propertyId.trim()
  })).filter((binding) => binding.bindingId && binding.propertyId);
  const radiusPropertyId = form.radiusPropertyId?.trim() || undefined;
  const name = form.name.trim() || objectType.name || defaultText(objectType.label) || objectType.id;
  return {
    ...objectType,
    name,
    label: form.label.trim(),
    description: form.description.trim(),
    developmentStatus: form.developmentStatus || undefined,
    ...(form.developmentStatus === "deprecated" ? {
      deprecation: {
        reason: form.deprecationReason?.trim() ?? "",
        deadline: form.deprecationDeadline?.trim() ?? "",
        ...(form.replacementObjectTypeId?.trim()
          ? { replacementObjectTypeId: form.replacementObjectTypeId.trim() }
          : {})
      }
    } : { deprecation: undefined }),
    displayVisibility: form.displayVisibility || undefined,
    primaryKey: form.primaryKey.trim(),
    displayField: form.displayField.trim(),
    keyProperties: splitConfigList(form.keyProperties),
    lifecycleStates: splitConfigList(form.lifecycleStates),
    mappedTools,
    tools: mappedTools,
    derivedSignals: splitConfigList(form.derivedSignals),
    ...(objectType.spatial || h3Bindings.length || radiusPropertyId ? {
      spatial: {
        ...(objectType.spatial ?? { pointBindings: [] }),
        ...(h3Bindings.length ? { h3Bindings } : { h3Bindings: undefined }),
        radiusPropertyId
      }
    } : {}),
    defaultSelectionPanel: form.defaultSelectionPanel,
    ...(form.searchAround ? { searchAround: {
      ...form.searchAround,
      incomingLinkTypeIdsToMerge: uniqueStrings(form.searchAround.incomingLinkTypeIdsToMerge ?? []),
      outgoingLinkTypeIdsToMerge: uniqueStrings(form.searchAround.outgoingLinkTypeIdsToMerge ?? [])
    } } : { searchAround: undefined }),
    ...(form.panelObjectView ? {
      panelObjectView: {
        ...form.panelObjectView,
        sections: form.panelObjectView.sections.map((section) => ({
          ...section,
          propertyIds: [...section.propertyIds]
        }))
      }
    } : { panelObjectView: undefined })
  };
}

export function objectTypeDraftPayload(objectType: ObjectType): ObjectTypeDraftPayload {
  const mappedTools = uniqueStrings([...(objectType.mappedTools ?? []), ...(objectType.tools ?? [])]);
  const properties = (objectType.properties ?? []).map((property) => ({
    id: property.id.trim(),
    ...(property.apiName?.trim() ? { apiName: property.apiName.trim() } : {}),
    ...(property.rid?.trim() ? { rid: property.rid.trim() } : {}),
    ...(property.developmentStatus ? { developmentStatus: property.developmentStatus } : {}),
    ...(property.displayVisibility ? { displayVisibility: property.displayVisibility } : {}),
    label: property.label || property.id.trim(),
    type: normalizeOntologyPropertyType(property.type),
    ...(property.arrayItemType ? { arrayItemType: property.arrayItemType } : {}),
    ...(property.structTypeId?.trim() ? { structTypeId: property.structTypeId.trim() } : {}),
    ...(property.structFields ? { structFields: cloneJson(property.structFields) } : {}),
    ...(property.mediaSourceRid?.trim() ? { mediaSourceRid: property.mediaSourceRid.trim() } : {}),
    required: property.required === true,
    ...(property.sourceField?.trim() ? { sourceField: property.sourceField.trim() } : {}),
    ...(property.description ? { description: property.description } : {}),
    ...(property.enumValues ? { enumValues: [...property.enumValues] } : {}),
    ...(property.sharedPropertyId ? { sharedPropertyId: property.sharedPropertyId } : {}),
    ...(property.valueTypeId ? { valueTypeId: property.valueTypeId } : {}),
    ...(property.renderHints ? { renderHints: cloneJson(property.renderHints) } : {}),
    ...(property.valueFormatting ? { valueFormatting: cloneJson(property.valueFormatting) } : {}),
    ...(property.conditionalFormatting ? { conditionalFormatting: cloneJson(property.conditionalFormatting) } : {}),
    ...(property.typeClasses ? { typeClasses: cloneJson(property.typeClasses) } : {}),
    ...(property.inlineEditActionTypeId ? { inlineEditActionTypeId: property.inlineEditActionTypeId } : {})
  })).filter((property) => property.id);
  return {
    id: objectType.id.trim(),
    ...(objectType.apiName?.trim() ? { apiName: objectType.apiName.trim() } : {}),
    ...(objectType.rid?.trim() ? { rid: objectType.rid.trim() } : {}),
    ...(objectType.developmentStatus ? { developmentStatus: objectType.developmentStatus } : {}),
    ...(objectType.deprecation ? {
      deprecation: {
        reason: objectType.deprecation.reason,
        deadline: objectType.deprecation.deadline,
        ...(objectType.deprecation.replacementObjectTypeId
          ? { replacementObjectTypeId: objectType.deprecation.replacementObjectTypeId }
          : {})
      }
    } : {}),
    ...(objectType.displayVisibility ? { displayVisibility: objectType.displayVisibility } : {}),
    ...(objectType.name?.trim() ? { name: objectType.name.trim() } : {}),
    ...(objectType.pluralName?.trim() ? { pluralName: objectType.pluralName.trim() } : {}),
    ...(objectType.icon?.trim() ? { icon: objectType.icon.trim() } : {}),
    ...(objectType.iconColor?.trim() ? { iconColor: objectType.iconColor.trim() } : {}),
    ...(objectType.label ? { label: objectType.label } : {}),
    ...(objectType.description ? { description: objectType.description } : {}),
    ...(objectType.category?.trim() ? { category: objectType.category.trim() } : {}),
    groups: uniqueStrings(objectType.groups ?? []),
    interfaces: uniqueStrings(objectType.interfaces ?? []),
    ...(objectType.primaryKey?.trim() ? { primaryKey: objectType.primaryKey.trim() } : {}),
    ...(objectType.displayField?.trim() ? { displayField: objectType.displayField.trim() } : {}),
    dataSources: uniqueStrings(objectType.dataSources ?? []),
    lifecycleStates: uniqueStrings(objectType.lifecycleStates ?? []),
    keyProperties: uniqueStrings(objectType.keyProperties ?? []),
    properties,
    ...(objectType.timeSeriesProperties ? { timeSeriesProperties: cloneJson(objectType.timeSeriesProperties) } : {}),
    ...(objectType.event ? { event: cloneJson(objectType.event) } : {}),
    derivedSignals: uniqueStrings(objectType.derivedSignals ?? []),
    tools: mappedTools,
    mappedTools,
    ...(objectType.sourceBlueprint ? { sourceBlueprint: cloneJson(objectType.sourceBlueprint) } : {}),
    ...projectBindingPayload(objectType.projectBinding),
    ...(objectType.generatedActionKinds !== undefined
      ? { generatedActionKinds: objectType.generatedActionKinds.filter((value) => value === "create" || value === "modify" || value === "delete") }
      : {}),
    ...(objectType.actionSubmission ? { actionSubmission: objectType.actionSubmission } : {}),
    ...(objectType.defaultSelectionPanel
      ? { defaultSelectionPanel: objectType.defaultSelectionPanel }
      : {}),
    ...(objectType.panelObjectView ? {
      panelObjectView: {
        ...objectType.panelObjectView,
        sections: objectType.panelObjectView.sections.map((section) => ({
          ...section,
          propertyIds: [...section.propertyIds]
        }))
      }
    } : {}),
    ...(objectType.searchAround ? { searchAround: {
      ...objectType.searchAround,
      incomingLinkTypeIdsToMerge: uniqueStrings(objectType.searchAround.incomingLinkTypeIdsToMerge ?? []),
      outgoingLinkTypeIdsToMerge: uniqueStrings(objectType.searchAround.outgoingLinkTypeIdsToMerge ?? [])
    } } : {}),
    ...(objectType.security ? {
      security: {
        inheritance: objectType.security.inheritance,
        objectPolicies: cloneJson(objectType.security.objectPolicies),
        propertyPolicies: cloneJson(objectType.security.propertyPolicies)
      }
    } : {}),
    ...(objectType.spatial ? {
      spatial: {
        pointBindings: objectType.spatial.pointBindings.map((binding) => ({
          ...binding,
          ...(binding.spatialReference
            ? { spatialReference: { ...binding.spatialReference } }
            : {})
        })),
        ...(objectType.spatial.trackBindings ? {
          trackBindings: objectType.spatial.trackBindings.map((binding) => ({
            ...binding,
            ...(binding.spatialReference
              ? { spatialReference: { ...binding.spatialReference } }
              : {})
          }))
        } : {}),
        ...(objectType.spatial.shapeBindings ? {
          shapeBindings: objectType.spatial.shapeBindings.map((binding) => ({
            ...binding,
            ...(binding.spatialReference
              ? { spatialReference: { ...binding.spatialReference } }
              : {})
          }))
        } : {}),
        ...(objectType.spatial.h3Bindings ? {
          h3Bindings: objectType.spatial.h3Bindings.map((binding) => ({ ...binding }))
        } : {}),
        ...(objectType.spatial.radiusPropertyId
          ? { radiusPropertyId: objectType.spatial.radiusPropertyId }
          : {})
      }
    } : {}),
    ...(objectType.coordinateTransforms?.length ? {
      coordinateTransforms: objectType.coordinateTransforms.map((transform) => ({
        ...transform,
        source: { ...transform.source },
        target: { ...transform.target }
      }))
    } : {})
  };
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function objectTypeConfigChanged(objectType: ObjectType, form: ObjectTypeConfigForm): boolean {
  return JSON.stringify(objectTypeConfigForm(objectType)) !== JSON.stringify(form);
}

export function objectTypeDraftStatus(objectType: object): FoundryConfigDraftStatus | undefined {
  if (!("draftStatus" in objectType)) return undefined;
  const status = objectType.draftStatus;
  return typeof status === "string" ? status as FoundryConfigDraftStatus : undefined;
}

export function isLocalDraftObject(objectType: object): boolean {
  return "localDraft" in objectType && objectType.localDraft === true;
}

export function sourceCoverage(source: DataSource): string[] {
  return firstDefined(source.coverage, source.evidence) ?? [];
}

export function scenarioGaps(scenario: Scenario): string[] {
  return firstDefined(scenario.currentGaps, scenario.gaps) ?? [];
}

export function scenarioDisplayName(scenario: Scenario): string {
  return firstDefined(scenario.title, scenario.name, scenario.id) ?? scenario.id;
}

export function scenarioOntologyObjects(scenario: Scenario): string[] {
  return scenario.ontology?.objectTypeIds ?? [];
}

export function scenarioOntologyLinks(scenario: Scenario): string[] {
  return scenario.ontology?.linkTypeIds ?? [];
}

export function scenarioOntologyActions(scenario: Scenario): string[] {
  return scenario.ontology?.actionTypeIds ?? [];
}

export function scenarioNextAction(scenario: Scenario, i18n: I18nApi): string {
  return firstDefined(scenario.nextAction, scenario.nextActions?.[0]) ?? i18n.t("scenarios.defaultNextAction");
}

export function collectionIncludes(values: string[] | undefined, ...needles: Array<string | undefined>): boolean {
  const normalizedNeedles = needles
    .filter((needle): needle is string => Boolean(needle))
    .map((needle) => needle.toLowerCase());
  return (values ?? []).some((value) => {
    const normalizedValue = value.toLowerCase();
    return normalizedNeedles.some((needle) => normalizedValue.includes(needle) || needle.includes(normalizedValue));
  });
}

export function objectLinkDirection(objectType: ObjectType, link: LinkType): "outgoing" | "incoming" | "self" | "unrelated" {
  const fromMatches = objectTypeMatchesEndpoint(objectType, link.from);
  const toMatches = objectTypeMatchesEndpoint(objectType, link.to);
  if (fromMatches && toMatches) return "self";
  if (fromMatches) return "outgoing";
  if (toMatches) return "incoming";
  return "unrelated";
}

export function isRelatedPattern(objectType: ObjectType, pattern: QueryPattern): boolean {
  if (!resourceVisibleForObjectScope(objectType, pattern)) return false;
  return collectionIncludes(pattern.traverses, objectType.id, objectTypeName(objectType))
    || collectionIncludes(pattern.startTypes, objectType.id, objectTypeName(objectType))
    || matchesQuery(objectType.id, patternName(pattern), defaultText(pattern.description), pattern.traverses)
    || matchesQuery(objectTypeName(objectType), patternName(pattern), defaultText(pattern.description), pattern.traverses);
}

export { payloadArrayCount, payloadValue, selectionDetailRows };
