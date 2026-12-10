import {
  actionInlineEditEligibility, actionParameterIsTimestamp, parseActionReminder, parseActionPrincipalAssignment, parseActionAutomation, parseActionAgentInput, parseActionAgentLifecycle
} from "#shared/actions";
import {
  ontologyConditionalFormattingValidation,
  ontologyPropertyRenderHintsAreValid,
  ontologyPropertyTypeClassesValidation,
  ontologyPropertyTypeAcceptsSourceType,
  ontologyPropertyValueFormattingValidation,
  ontologyScopedResourceKey,
  ontologySourceMappingAppliesToObjectType,
  ontologySourceMappingMatchesTargetBinding,
  type OntologyPropertyRenderHint,
  type OntologyRegistryResponse
} from "#shared/ontology";
import {
  ontologyLinkReferencesObjectType,
  ontologyQueryPatternReferencesObjectType
} from "../../../ontology/registry/platform_ontology_endpoints.js";
import {
  type PlatformOntologyPromotionDraft,
  validatePlatformOntologyPromotion
} from "../../../ontology/promotion/platform_ontology_promotion_validation.js";
import type { OntologyProjectScopeFields } from "../../../ontology/promotion/platform_ontology_promotion_contract.js";
import { dependencyScopeMatches, projectDependencyScope, projectScopeFields, projectScopesSame, resolveScopedOntologyObjectTypeEndpoint } from "../../../ontology/promotion/platform_ontology_promotion_validation_payload.js";
import {
  FoundryConfigError,
  type FoundryConfigDraftCreateRequest,
  type FoundryConfigDraftKind,
  type FoundryConfigDraftRecord,
  type FoundryConfigDraftStatus,
  type FoundryConfigTransitionRequest,
  type FoundryConfigValidation,
  type FoundryConfigValidationContext
} from "../contracts/foundry_config_types.js";

export function nowIso(): string {
  return new Date().toISOString();
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function requiredFoundryConfigActor(actor: unknown, operation: string): string {
  const value = stringValue(actor);
  if (!value) {
    throw new FoundryConfigError(`verified actor is required for ${operation}`, 401);
  }
  return value;
}

export function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];
}

function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => isRecord(item))
    : [];
}

export function isoString(value: unknown, fallback = nowIso()): string {
  if (typeof value !== "string" || !value.trim()) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date.toISOString();
}

export function draftRevision(draft: FoundryConfigDraftRecord): number {
  return typeof draft.revision === "number" && Number.isFinite(draft.revision) && draft.revision > 0
    ? Math.floor(draft.revision)
    : 1;
}

export function nextDraftRevision(draft: FoundryConfigDraftRecord): number {
  return draftRevision(draft) + 1;
}

export function normalizePayload(input: unknown): Record<string, unknown> {
  if (!isRecord(input)) {
    throw new FoundryConfigError("payload must be an object", 400);
  }
  return { ...input };
}

export function payloadTitle(kind: FoundryConfigDraftKind, payload: Record<string, unknown>, explicitTitle?: string): string {
  const title = stringValue(explicitTitle);
  if (title) return title;
  return (
    stringValue(payload.name) ||
    stringValue(payload.label) ||
    stringValue(payload.title) ||
    stringValue(payload.id) ||
    `${kind} draft`
  );
}

export function normalizeCreateRequest(kind: FoundryConfigDraftKind, request: FoundryConfigDraftCreateRequest): {
  kind: FoundryConfigDraftKind;
  title: string;
  payload: Record<string, unknown>;
  createdBy: string;
  projectId?: string;
  branchId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  notes: string[];
} {
  const payload = normalizePayload(request.objectType ?? request.payload ?? request);
  const binding = isRecord(payload.projectBinding) ? payload.projectBinding : {};
  const projectId = stringValue(request.projectId) || stringValue(payload.projectId) || stringValue(binding.projectId);
  const branchId = stringValue(request.branchId) || stringValue(payload.branchId);
  const resourceId = stringValue(request.resourceId) || stringValue(payload.resourceId) || stringValue(binding.resourceId);
  const resourceType = stringValue(request.resourceType) || stringValue(payload.resourceType) || stringValue(binding.resourceType);
  const resourceName = stringValue(request.resourceName) || stringValue(payload.resourceName) || stringValue(binding.resourceName);
  const scopedPayload = {
    ...payload,
    ...(projectId ? { projectId } : {}),
    ...(branchId ? { branchId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {}),
    ...(resourceName ? { resourceName } : {}),
    ...(projectId
      ? {
          projectBinding: {
            ...(isRecord(payload.projectBinding) ? payload.projectBinding : {}),
            projectId,
            ...(resourceId ? { resourceId } : {}),
            ...(resourceType ? { resourceType } : {}),
            ...(resourceName ? { resourceName } : {})
          }
        }
      : {})
  };
  return {
    kind,
    title: payloadTitle(kind, scopedPayload, request.title),
    payload: scopedPayload,
    createdBy: requiredFoundryConfigActor(request.createdBy, "foundry config draft creation"),
    ...(projectId ? { projectId } : {}),
    ...(branchId ? { branchId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {}),
    ...(resourceName ? { resourceName } : {}),
    notes: stringArray(request.notes)
  };
}

function validateObjectTypePayload(
  payload: Record<string, unknown>,
  errors: string[],
  warnings: string[],
  context: FoundryConfigValidationContext
): void {
  const id = stringValue(payload.id);
  const name = stringValue(payload.name) || stringValue(payload.label);
  const keyProperties = stringArray(payload.keyProperties);
  const properties = recordArray(payload.properties);

  if (!id) {
    errors.push("object type id is required");
  } else if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(id)) {
    errors.push("object type id must start with a letter and contain only letters, numbers, dot, underscore, or dash");
  }
  if (!name) {
    errors.push("object type name or label is required");
  }
  if (!keyProperties.length && !properties.length) {
    warnings.push("object type has no keyProperties or properties");
  }
  for (const property of properties) {
    const inlineEditActionTypeId = stringValue(property.inlineEditActionTypeId);
    if (!ontologyPropertyRenderHintsAreValid(stringArray(property.renderHints) as OntologyPropertyRenderHint[])) {
      errors.push(`property ${stringValue(property.id) || "<unknown>"} render hints require searchable`);
    }
    for (const reason of ontologyPropertyValueFormattingValidation(
      stringValue(property.type),
      property.valueFormatting
    )) {
      errors.push(`property ${stringValue(property.id) || "<unknown>"} has invalid value formatting: ${reason}`);
    }
    for (const reason of ontologyConditionalFormattingValidation(
      property.conditionalFormatting,
      properties.map((candidate) => stringValue(candidate.id)).filter(Boolean)
    )) {
      errors.push(`property ${stringValue(property.id) || "<unknown>"} has invalid conditional formatting: ${reason}`);
    }
    for (const reason of ontologyPropertyTypeClassesValidation(property.typeClasses)) {
      errors.push(`property ${stringValue(property.id) || "<unknown>"} has invalid type classes: ${reason}`);
    }
    if (inlineEditActionTypeId) {
      const actionType = context.actions?.()?.actionTypes?.find((candidate) =>
        candidate.id === inlineEditActionTypeId
      );
      if (!actionType) {
        errors.push(
          `property ${stringValue(property.id) || "<unknown>"} references unknown inline edit Action ${inlineEditActionTypeId}`
        );
      } else {
        const eligibility = actionInlineEditEligibility(actionType);
        const propertyId = stringValue(property.id);
        if (
          !eligibility.eligible
          || eligibility.objectTypeId !== id
          || !eligibility.editablePropertyIds.includes(propertyId)
        ) {
          errors.push(
            `property ${propertyId || "<unknown>"} inline edit Action ${inlineEditActionTypeId} is not eligible for this object property`
          );
        }
        const objectProjectId = stringValue(payload.projectId);
        if (
          objectProjectId
          && actionType.projectId
          && actionType.projectId !== objectProjectId
        ) {
          errors.push(
            `property ${propertyId || "<unknown>"} inline edit Action ${inlineEditActionTypeId} belongs to another project`
          );
        }
      }
    }
  }
  validateObjectTypeSourceMappings(id, payload, properties, context.ontology?.(), errors);
}

function validateObjectTypeSourceMappings(
  objectTypeId: string,
  payload: Record<string, unknown>,
  properties: Record<string, unknown>[],
  ontology: OntologyRegistryResponse | undefined,
  errors: string[]
): void {
  const mappedProperties = properties
    .map((property) => ({
      id: stringValue(property.id),
      type: stringValue(property.type),
      sourceField: stringValue(property.sourceField)
    }))
    .filter((property) => property.id && property.sourceField);
  const propertiesBySourceField = new Map<string, string[]>();
  mappedProperties.forEach((property) => {
    propertiesBySourceField.set(property.sourceField, [
      ...(propertiesBySourceField.get(property.sourceField) ?? []),
      property.id
    ]);
  });
  for (const [sourceField, propertyIds] of propertiesBySourceField) {
    if (propertyIds.length > 1) {
      errors.push(`source column ${sourceField} cannot back more than one property: ${propertyIds.join(", ")}`);
    }
  }

  const scope = projectScopeFields(payload);
  const backingDataSourceIds = new Set(stringArray(payload.dataSources));
  const relevantMappings = (ontology?.sourceMappings ?? []).filter((mapping) =>
    ontologySourceMappingAppliesToObjectType(mapping, objectTypeId, backingDataSourceIds)
    && ontologySourceMappingMatchesTargetBinding(mapping, scope));
  if (!relevantMappings.length) return;

  for (const property of mappedProperties) {
    const fields = relevantMappings.flatMap((mapping) =>
      mapping.fields.filter((field) => field.sourceField === property.sourceField)
    );
    if (!fields.length) {
      errors.push(`property ${property.id} references unknown source column ${property.sourceField}`);
      continue;
    }
    const targetPropertyIds = uniqueStrings(fields.map((field) => field.targetPropertyId ?? ""));
    if (targetPropertyIds.some((targetPropertyId) => targetPropertyId !== property.id)) {
      errors.push(`source column ${property.sourceField} is already assigned to ${targetPropertyIds.join(", ")}`);
    }
    const sourceTypes = uniqueStrings(fields.map((field) => field.sourceType ?? ""));
    if (sourceTypes.length > 1) {
      errors.push(`source column ${property.sourceField} has ambiguous physical types: ${sourceTypes.join(", ")}`);
    } else if (
      property.type
      && sourceTypes[0]
      && !ontologyPropertyTypeAcceptsSourceType(property.type, sourceTypes[0])
    ) {
      errors.push(`property ${property.id} (${property.type}) is incompatible with source column ${property.sourceField} (${sourceTypes[0]})`);
    }
  }
}

export function objectTypeLabelFromOntology(
  objectType: OntologyRegistryResponse["objectTypes"][number] | undefined,
  fallback: string
): string {
  if (!objectType) return fallback;
  return stringValue(objectType.label)
    || (typeof objectType.label === "object" && objectType.label !== null && !Array.isArray(objectType.label)
      ? stringValue((objectType.label as Record<string, unknown>).default)
      : "")
    || fallback;
}

function localizedLabel(value: unknown, fallback: string): string {
  return stringValue(value)
    || (typeof value === "object" && value !== null && !Array.isArray(value)
      ? stringValue((value as Record<string, unknown>).default)
      : "")
    || fallback;
}

function compactImpactItem(item: Record<string, unknown>, fallbackId: string): Record<string, unknown> {
  const id = stringValue(item.id) || fallbackId;
  return {
    id,
    label: localizedLabel(item.label ?? item.name ?? item.title, id)
  };
}

function actionObjectTypeIds(action: Record<string, unknown>): string[] {
  const ontology = isRecord(action.ontology) ? action.ontology : {};
  return uniqueStrings([
    ...stringArray(action.objectTypes),
    stringValue(ontology.primaryObjectType),
    ...stringArray(ontology.affectedObjectTypes),
    ...stringArray(ontology.effectObjectTypes),
    ...recordArray(action.effects).map((effect) => stringValue(effect.target)),
    ...recordArray(action.parameters).map((parameter) => stringValue(parameter.objectType))
  ]);
}

function actionDeletionImpactItems(
  objectTypeId: string,
  context: FoundryConfigValidationContext
): Record<string, unknown>[] {
  return recordArray(context.actions?.()?.actionTypes)
    .filter((action) => actionObjectTypeIds(action).includes(objectTypeId))
    .map((action) => compactImpactItem(action, stringValue(action.id) || "action"));
}

function impactArray(impact: Record<string, unknown>, key: string): Record<string, unknown>[] {
  return recordArray(impact[key]);
}

function uniqueImpactRecords(value: unknown[]): Record<string, unknown>[] {
  const result: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  value.forEach((item, index) => {
    if (!isRecord(item)) return;
    const key = `${stringValue(item.kind)}:${stringValue(item.id) || stringValue(item.label) || `item-${index}`}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push(item);
  });
  return result;
}

function impactLabel(item: Record<string, unknown>, fallback: string): string {
  return localizedLabel(item.label ?? item.name ?? item.title, stringValue(item.id) || fallback);
}

function deletionPolicyItem(
  kind: string,
  item: Record<string, unknown>,
  reason: string,
  action: string
): Record<string, unknown> {
  const id = stringValue(item.id) || kind;
  return {
    kind,
    id,
    label: impactLabel(item, id),
    reason,
    action
  };
}

export function deletionPolicyFromImpact(impact: Record<string, unknown>): Record<string, unknown> {
  const objectTypeId = stringValue(impact.objectTypeId) || "object type";
  const objectLabel = stringValue(impact.objectTypeLabel) || objectTypeId;
  const developmentStatus = stringValue(impact.developmentStatus);
  const objectCount = numberValue(impact.objectCount);
  const objectCountReady = stringValue(impact.objectCountStatus) === "ready" && objectCount !== undefined;
  const resolvedObjectCount = objectCount ?? 0;
  const dataSources = stringArray(impact.dataSources);
  const links = impactArray(impact, "links");
  const queryPatterns = impactArray(impact, "queryPatterns");
  const actions = impactArray(impact, "actions");
  const applications = impactArray(impact, "applications");
  const capabilities = impactArray(impact, "businessCapabilities");
  const blockingDependencies = [
    ...(developmentStatus === "active" ? [{
      kind: "active_object_type",
      id: objectTypeId,
      label: objectLabel,
      reason: `Object type ${objectLabel} has active development status and cannot be deleted.`,
      action: "Use a governed deprecation and replacement flow before deleting this object type."
    }] : []),
    ...(!objectCountReady ? [{
      kind: "object_index",
      id: objectTypeId,
      label: "Object count unavailable",
      reason: `The active Object Index cannot provide an authoritative record count for ${objectLabel}.`,
      action: "Wait for the active ontology version to finish indexing, then run deletion preflight again."
    }] : []),
    ...actions.map((item) => deletionPolicyItem(
      "action_type",
      item,
      `Action type ${impactLabel(item, "action type")} still references ${objectLabel}.`,
      "Remove or retarget the action type before publishing this deletion."
    )),
    ...applications.map((item) => deletionPolicyItem(
      "application",
      item,
      `Application ${impactLabel(item, "application")} still depends on ${objectLabel}.`,
      "Remove the application binding or republish the application without this object type."
    )),
    ...capabilities.map((item) => deletionPolicyItem(
      "business_capability",
      item,
      `Business capability ${impactLabel(item, "business capability")} still declares ${objectLabel}.`,
      "Remove or retarget the capability reference before publishing this deletion."
    ))
  ];
  const transitionTasks = [
    ...(objectCountReady && resolvedObjectCount > 0 ? [{
      kind: "object_records",
      id: objectTypeId,
      label: `${resolvedObjectCount} object record(s)`,
      reason: `${objectLabel} has ${resolvedObjectCount} object record(s).`,
      action: "Archive or transition object records outside the ontology registry."
    }] : []),
    ...(dataSources.length ? [{
      kind: "data_sources",
      id: objectTypeId,
      label: `${dataSources.length} backing datasource(s)`,
      reason: `${objectLabel} is backed by ${dataSources.length} datasource(s).`,
      action: "Confirm the datasource can remain shared or retire it separately."
    }] : []),
    ...(links.length ? [{
      kind: "links",
      id: objectTypeId,
      label: `${links.length} related link type(s)`,
      reason: `Deleting ${objectLabel} removes ${links.length} related link type(s).`,
      action: "The ontology promotion will remove these link definitions automatically."
    }] : []),
    ...(queryPatterns.length ? [{
      kind: "query_patterns",
      id: objectTypeId,
      label: `${queryPatterns.length} query pattern(s)`,
      reason: `Deleting ${objectLabel} removes ${queryPatterns.length} query pattern(s).`,
      action: "The ontology promotion will remove these query patterns automatically."
    }] : [])
  ];
  return {
    canPublish: blockingDependencies.length === 0,
    blockingDependencies,
    transitionTasks
  };
}

export function objectTypeDeletionImpact(
  objectTypeId: string,
  ontology: OntologyRegistryResponse | undefined,
  clientImpact: unknown,
  context: FoundryConfigValidationContext = {},
  authoritativeObjectCount?: number,
  scope?: OntologyProjectScopeFields
): Record<string, unknown> {
  const objectType = ontology?.objectTypes.find((item) =>
    item.id === objectTypeId && (!scope || projectScopesSame(item, scope))
  );
  const dependencyScope = scope ? projectDependencyScope(scope) : undefined;
  const relatedLinks = objectType
    ? ontology?.links.filter((link) =>
      (!dependencyScope || dependencyScopeMatches(link, dependencyScope))
      && ontologyLinkReferencesObjectType(objectType, link)
    ) ?? []
    : ontology?.links.filter((link) => link.from === objectTypeId || link.to === objectTypeId) ?? [];
  const relatedLinkIds = new Set(relatedLinks.map((link) => link.id));
  const relatedQueryPatterns = objectType
    ? ontology?.queryPatterns.filter((pattern) =>
      (!dependencyScope || dependencyScopeMatches(pattern, dependencyScope))
      && ontologyQueryPatternReferencesObjectType(objectType, pattern, relatedLinkIds)
    ) ?? []
    : ontology?.queryPatterns.filter((pattern) =>
      pattern.startTypes.includes(objectTypeId) || pattern.traverses.some((linkId) => relatedLinkIds.has(linkId))
    ) ?? [];
  const inputImpact = isRecord(clientImpact) ? clientImpact : {};
  const actions = actionDeletionImpactItems(objectTypeId, context);
  const impact = {
    ...inputImpact,
    objectTypeId,
    objectTypeLabel: objectTypeLabelFromOntology(objectType, objectTypeId),
    ...(objectType?.developmentStatus ? { developmentStatus: objectType.developmentStatus } : {}),
    objectCount: authoritativeObjectCount,
    objectCountStatus: authoritativeObjectCount === undefined ? "unavailable" : "ready",
    dataSources: objectType?.dataSources ?? [],
    links: relatedLinks.map((link) => ({
      id: link.id,
      label: link.label,
      from: link.from,
      to: link.to
    })),
    queryPatterns: relatedQueryPatterns.map((pattern) => ({
      id: pattern.id,
      label: pattern.label
    })),
    ...(actions.length ? { actions } : {})
  };
  return {
    ...impact,
    deletionPolicy: deletionPolicyFromImpact(impact)
  };
}

export function affectedOntologyLinkTypeIds(
  baseImpact: Record<string, unknown>,
  selectedLinkTypeIds: string[]
): string[] {
  const impactedLinkTypeIds = (Array.isArray(baseImpact.links) ? baseImpact.links : []).map((item) =>
    isRecord(item) ? stringValue(item.id) : ""
  );
  return uniqueStrings([...impactedLinkTypeIds, ...selectedLinkTypeIds]);
}

export function deletedObjectTypeIdsFromPayload(payload: Record<string, unknown>): string[] {
  const deletions = isRecord(payload.deletions) ? payload.deletions : {};
  return uniqueStrings([
    ...stringArray(payload.deletedObjectTypes),
    ...stringArray(payload.deletedObjectTypeIds),
    ...stringArray(payload.removeObjectTypes),
    ...stringArray(deletions.objectTypes),
    ...stringArray(deletions.objectTypeIds),
    ...recordArray(deletions.objectTypes).map((item) => stringValue(item.id))
  ]);
}

function validateObjectTypeDeletionPolicy(
  payload: Record<string, unknown>,
  errors: string[],
  warnings: string[],
  context: FoundryConfigValidationContext
): void {
  const deletedObjectTypeIds = deletedObjectTypeIdsFromPayload(payload);
  const deletedObjectTypeId = deletedObjectTypeIds[0]
    || recordArray(payload.objectTypes).map((item) => stringValue(item.id)).find(Boolean)
    || "object type";
  const aggregateImpact = isRecord(payload.deletionImpact) ? payload.deletionImpact : {};
  const impactsById = new Map<string, Record<string, unknown>>();
  const impactsByScope = new Map<string, Record<string, unknown>>();
  for (const item of recordArray(payload.deletionImpacts)) {
    const id = stringValue(item.objectTypeId);
    if (!id) continue;
    const impact = isRecord(item.deletionImpact) ? item.deletionImpact : item;
    impactsById.set(id, impact);
    impactsByScope.set(ontologyScopedResourceKey({ id, ...projectScopeFields(item) }), impact);
  }
  const authoritativeOntology = context.ontology?.();
  const scope = projectScopeFields(payload);
  const exactScopes = new Map<string, OntologyProjectScopeFields[]>();
  for (const item of recordArray(payload.objectTypes)) {
    if (item.exactScope !== true || item.deleted !== true) continue;
    const id = stringValue(item.id);
    const scopes = exactScopes.get(id) ?? [];
    scopes.push(projectScopeFields(item));
    exactScopes.set(id, scopes);
  }
  const targets = deletedObjectTypeIds.flatMap(objectTypeId => (exactScopes.get(objectTypeId) ?? [undefined])
    .map(exactScope => ({ objectTypeId, exactScope })));
  const deletionSubject = targets.length > 1 ? `${targets.length} object types` : `Object type ${deletedObjectTypeId}`;
  const policies = targets.map(({ objectTypeId, exactScope }) => {
    const scopedImpact = exactScope ? impactsByScope.get(ontologyScopedResourceKey({ id: objectTypeId, ...exactScope })) : undefined;
    const multipleBindings = (exactScopes.get(objectTypeId)?.length ?? 0) > 1;
    if (multipleBindings && !scopedImpact) errors.push(`Object type ${objectTypeId} is missing deletion impact for a selected resource binding.`);
    const impact = scopedImpact ?? (!multipleBindings ? impactsById.get(objectTypeId) : undefined)
      ?? (targets.length === 1 ? aggregateImpact : {});
    const authoritativeObjectType = exactScope
      ? authoritativeOntology?.objectTypes.find((item) => item.id === objectTypeId && projectScopesSame(item, exactScope))
      : authoritativeOntology && resolveScopedOntologyObjectTypeEndpoint(authoritativeOntology.objectTypes, objectTypeId, scope);
    const effectiveImpact = {
      ...impact,
      objectTypeId,
      ...(authoritativeObjectType
        ? {
            objectTypeLabel: objectTypeLabelFromOntology(authoritativeObjectType, objectTypeId),
            developmentStatus: authoritativeObjectType.developmentStatus
          }
        : {})
    };
    return {
      direct: deletionPolicyFromImpact(effectiveImpact),
      nested: isRecord(impact.deletionPolicy) ? impact.deletionPolicy : {}
    };
  });
  if (targets.length > 1) {
    policies.push({
      direct: deletionPolicyFromImpact({ ...aggregateImpact, objectTypeId: deletedObjectTypeId }),
      nested: isRecord(aggregateImpact.deletionPolicy) ? aggregateImpact.deletionPolicy : {}
    });
  }
  const blockingDependencies = uniqueImpactRecords(policies.flatMap(({ direct, nested }) => [
    ...impactArray(direct, "blockingDependencies"),
    ...impactArray(nested, "blockingDependencies")
  ]));
  const transitionTasks = uniqueImpactRecords(policies.flatMap(({ direct, nested }) => [
    ...impactArray(direct, "transitionTasks"),
    ...impactArray(nested, "transitionTasks")
  ]));
  if (blockingDependencies.length) {
    errors.push(
      `${deletionSubject} ${targets.length > 1 ? "have" : "has"} ${blockingDependencies.length} blocking runtime dependenc${blockingDependencies.length === 1 ? "y" : "ies"}: ${blockingDependencies.map((item) => impactLabel(item, "dependency")).join(", ")}. Remove or retarget them before publishing deletion.`
    );
  }
  for (const task of transitionTasks) {
    warnings.push(`${impactLabel(task, "transition task")}: ${stringValue(task.action) || "Review before publishing deletion."}`);
  }
}

function validateActionTypePayload(payload: Record<string, unknown>, errors: string[], warnings: string[]): void {
  if (!stringValue(payload.id)) errors.push("action type id is required");
  if (!stringValue(payload.name) && !stringValue(payload.title)) errors.push("action type name or title is required");
  if (!stringValue(payload.riskLevel)) warnings.push("action type has no riskLevel");
  if (!Array.isArray(payload.parameters)) warnings.push("action type has no parameter definitions");
  for (const effect of Array.isArray(payload.effects) ? payload.effects : []) {
    if (effect?.notification?.reminder !== undefined) {
      try {
        const reminder = parseActionReminder(effect.notification.reminder);
        const parameters = Array.isArray(payload.parameters) ? payload.parameters : [];
        if (!parameters.some(p => p.id === reminder.atParameterId && actionParameterIsTimestamp(p))
          || !parameters.some(p => p.id === reminder.objectParameterId && p.type === "object_ref")) errors.push("Reminder requires declared timestamp and object parameters");
      } catch (error) {errors.push(error instanceof Error ? error.message : "Invalid reminder configuration");}
    }
  }
  if (payload.principalAssignment !== undefined) {
    try { parseActionPrincipalAssignment(payload.principalAssignment, Array.isArray(payload.parameters) ? payload.parameters.map(parameter => stringValue(parameter?.id)) : []); }
    catch (error) { errors.push(error instanceof Error ? error.message : "Invalid principal assignment"); }
  }
  if (payload.automation !== undefined) {
    try {
      const automation = parseActionAutomation(payload.automation, Array.isArray(payload.parameters) ? payload.parameters.map(parameter => stringValue(parameter?.id)) : []);
      if (automation.agent && (!payload.agentInput || !payload.agentLifecycle)) errors.push("Agent automation requires input and lifecycle configuration");
    } catch (error) { errors.push(error instanceof Error ? error.message : "Invalid automation configuration"); }
  }
  if (payload.agentInput !== undefined) {
    try {
      parseActionAgentInput(payload.agentInput, Array.isArray(payload.parameters)
        ? payload.parameters.map(parameter => stringValue(parameter?.id)) : []);
    } catch (error) { errors.push(error instanceof Error ? error.message : "Invalid agentInput configuration"); }
  }
  if (payload.agentLifecycle !== undefined) {
    try {
      parseActionAgentLifecycle(payload.agentLifecycle, Array.isArray(payload.parameters)
        ? payload.parameters.map(parameter => stringValue(parameter?.id)) : []);
    } catch (error) { errors.push(error instanceof Error ? error.message : "Invalid agentLifecycle configuration"); }
  }

}

export function validateDraft(
  kind: FoundryConfigDraftKind,
  payload: Record<string, unknown>,
  context: FoundryConfigValidationContext = {},
  draftId?: string,
  workspaceDrafts: PlatformOntologyPromotionDraft[] = []
): FoundryConfigValidation {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (kind === "ontology_object_type") {
    validateObjectTypePayload(payload, errors, warnings, context);
  } else if (kind === "action_type") {
    validateActionTypePayload(payload, errors, warnings);
  } else if (!Object.keys(payload).length) {
    warnings.push("draft payload is empty");
  }
  if (kind === "ontology" && deletedObjectTypeIdsFromPayload(payload).length) {
    validateObjectTypeDeletionPolicy(payload, errors, warnings, context);
  }

  const activeOntology = isOntologyDraftKind(kind) ? context.ontology?.() : undefined;
  const promotion = activeOntology
    ? validatePlatformOntologyPromotion({ draftId, kind, payload }, activeOntology, workspaceDrafts, context.tenant?.spaceId)
    : undefined;
  if (promotion) {
    for (const item of promotion.issues) {
      if (item.severity === "error") {
        errors.push(item.message);
      } else {
        warnings.push(item.message);
      }
    }
  }

  return {
    ok: errors.length === 0,
    checkedAt: nowIso(),
    errors,
    warnings,
    ...(promotion ? { promotion } : {})
  };
}

export function isOntologyDraftKind(kind: FoundryConfigDraftKind): boolean {
  return kind === "ontology_object_type" || kind === "ontology";
}

export function isOntologyWorkingStateDraftKind(
  kind: FoundryConfigDraftKind,
): kind is Extract<FoundryConfigDraftKind, "ontology" | "ontology_object_type" | "action_type"> {
  return isOntologyDraftKind(kind) || kind === "action_type";
}

export function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.filter((value) => value.trim()).map((value) => value.trim())));
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function assertTransitionPreconditions(
  draft: FoundryConfigDraftRecord,
  request: FoundryConfigTransitionRequest,
  action: string
): void {
  const expectedStatus = stringValue(request.expectedStatus);
  const expectedUpdatedAt = stringValue(request.expectedUpdatedAt);
  const expectedRevision = typeof request.expectedRevision === "number" && Number.isFinite(request.expectedRevision)
    ? Math.floor(request.expectedRevision)
    : undefined;
  if (expectedStatus && draft.status !== expectedStatus) {
    throw new FoundryConfigError(`draft status changed before ${action}; expected ${expectedStatus}, current status is ${draft.status}`, 409);
  }
  if (expectedUpdatedAt && draft.updatedAt !== expectedUpdatedAt) {
    throw new FoundryConfigError(`draft changed before ${action}; refresh and retry`, 409);
  }
  if (expectedRevision !== undefined && draftRevision(draft) !== expectedRevision) {
    throw new FoundryConfigError(`draft revision changed before ${action}; refresh and retry`, 409);
  }
}

export function assertDraftStatus(
  draft: FoundryConfigDraftRecord,
  allowed: FoundryConfigDraftStatus[],
  action: string
): void {
  if (!allowed.includes(draft.status)) {
    throw new FoundryConfigError(`draft must be ${allowed.join(", ")} before ${action}, current status is ${draft.status}`, 409);
  }
}
