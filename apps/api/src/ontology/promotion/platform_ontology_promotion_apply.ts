import { createPlatformOntologyPromotionPromoted, dedupePromotedIds } from "./platform_ontology_promotion_result.js";
import type {
  OntologyObjectTypeDefinition,
  OntologyValueTypeDefinition
} from "#shared/ontology";
import { validateValueTypeVersionChange } from "./platform_ontology_promotion_value_type_versions.js";
import { ontologySharedPropertyIdsEqual } from "#shared/ontology";
import {
  ontologyLinkReferencesObjectType,
  ontologyObjectTypeMatchesEndpoint
} from "../registry/platform_ontology_endpoints.js";
import {
  canonicalOntologyGroupId,
  detachOntologyGroupMembership,
  preserveOntologyCategoryGroupExclusions,
  withOntologyGroupMemberExclusions
} from "../registry/ontology_resource_derivation.js";
import { definitionTenantProjectScopesSame } from "./platform_ontology_multi_datasource_validation.js";
import {
  absentDeletionIssue,
  dataSourceFromPayload,
  definitionSpaceId,
  groupFromPayload,
  dependencyScopeMatches,
  implicitDataSources,
  interfaceFromPayload,
  isRecord,
  issue,
  linkFromPayload,
  objectTypeFromPayload,
  ontologyCodeRepositoryFromPayload,
  projectDependencyScope,
  projectScopeFields,
  projectScopeMatches,
  projectScopesSame,
  queryPatternFromPayload,
  recordArray,
  recordImplicitDataSourceIds,
  resolveScopedOntologyObjectTypeEndpoint,
  scopedDefinitionKey,
  sharedPropertyFromPayload,
  sourceMappingFromPayload,
  stringArray,
  stringValue,
  uniqueStrings,
  upsertByScopedId,
  valueTypeFromPayload
} from "./platform_ontology_promotion_validation_payload.js";
import type {
  PlatformOntologyPromotionDraft,
  PlatformOntologyPromotionValidationIssue,
  PlatformOntologyDefinitions,
  OntologyProjectScopeFields,
  OntologyValueTypeScopeFields,
  PlatformOntologyPromotionPromoted,
  PlatformOntologyPromotionApplyOptions
} from "./platform_ontology_promotion_contract.js";

export function applyPlatformOntologyPromotionDraft(
  definitions: PlatformOntologyDefinitions,
  draft: PlatformOntologyPromotionDraft,
  promoted: PlatformOntologyPromotionPromoted = createPlatformOntologyPromotionPromoted(),
  issues: PlatformOntologyPromotionValidationIssue[] = [],
  options: PlatformOntologyPromotionApplyOptions = {}
): PlatformOntologyPromotionPromoted {
  if (draft.kind === "ontology_object_type") {
    const objectType = objectTypeFromPayload(draft.payload, issues);
    if (objectType) {
      upsertByScopedId(definitions.objectTypes, objectType, { merge: preserveOntologyCategoryGroupExclusions });
      promoted.objectTypeIds.push(objectType.id);
      options.changedObjectTypeKeys?.add(scopedDefinitionKey(objectType));
      recordImplicitDataSourceIds(objectType.dataSources, promoted);
      for (const dataSource of implicitDataSources(objectType.dataSources, definitions.dataSources)) {
        definitions.dataSources.push(dataSource);
        promoted.dataSourceIds.push(dataSource.id);
      }
    }
  } else if (draft.kind === "ontology") {
    mergeOntologyPayload(draft.payload, definitions, promoted, issues, options);
  } else {
    issues.push(issue("warning", "draft", String(draft.kind), `Draft kind ${draft.kind} has no ontology promotion validation rules.`));
  }
  dedupePromotedIds(promoted);
  return promoted;
}

function mergeOntologyPayload(
  payload: Record<string, unknown>,
  candidate: PlatformOntologyDefinitions,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[],
  { publishedValueTypeBaseline, changedObjectTypeKeys, changedLinkKeys, replayPublished = false }: PlatformOntologyPromotionApplyOptions
): void {
  const payloadScope = projectScopeFields(payload);
  const topLevelDeletedObjectTypeIds = new Set(deletedObjectTypeIds(payload));
  const objectTypePayloads = recordArray(payload.objectTypes);
  const exactObjectTypeDeletes = new Set(objectTypePayloads
    .filter(isExactlyScopedOntologyDeletion)
    .map((item) => stringValue(item.id)));
  const topLevelDeletedLinkIds = new Set(deletedDefinitionIds(payload, "links", "linkIds", "link"));
  const linkPayloads = recordArray(payload.links);
  const exactLinkDeletes = new Set(linkPayloads
    .filter(isExactlyScopedOntologyDeletion)
    .map((link) => stringValue(link.id)));
  const topLevelDeletedQueryPatternIds = new Set(deletedDefinitionIds(payload, "queryPatterns", "queryPatternIds", "queryPattern"));
  const topLevelDeletedSharedPropertyIds = new Set(deletedDefinitionIds(payload, "sharedProperties", "sharedPropertyIds", "sharedProperty"));
  const topLevelDeletedGroupIds = new Set(deletedDefinitionIds(payload, "groups", "groupIds", "group"));
  const topLevelDeletedInterfaceIds = new Set(deletedDefinitionIds(payload, "interfaces", "interfaceIds", "interface"));
  const topLevelDeletedValueTypeIds = new Set(deletedDefinitionIds(payload, "valueTypes", "valueTypeIds", "valueType"));
  const topLevelDeletedOntologyCodeRepositoryIds = new Set(deletedDefinitionIds(
    payload,
    "ontologyCodeRepositories",
    "ontologyCodeRepositoryIds",
    "ontologyCodeRepository"
  ));
  for (const objectTypeId of topLevelDeletedObjectTypeIds) {
    if (exactObjectTypeDeletes.has(objectTypeId)) continue;
    deleteObjectTypeDefinition(candidate, objectTypeId, promoted, issues, payloadScope);
  }
  for (const linkId of topLevelDeletedLinkIds) {
    if (exactLinkDeletes.has(linkId)) continue;
    deleteLinkDefinition(candidate, linkId, promoted, issues, payloadScope, { replayPublished });
  }
  for (const queryPatternId of topLevelDeletedQueryPatternIds) {
    deleteQueryPatternDefinition(candidate, queryPatternId, promoted, issues, payloadScope);
  }
  for (const sharedPropertyId of topLevelDeletedSharedPropertyIds) {
    deleteSharedPropertyDefinition(candidate, sharedPropertyId, promoted, issues, payloadScope);
  }
  for (const groupId of topLevelDeletedGroupIds) {
    deleteGroupDefinition(candidate, groupId, promoted, issues, payloadScope);
  }
  for (const interfaceId of topLevelDeletedInterfaceIds) {
    deleteInterfaceDefinition(candidate, interfaceId, promoted, issues, payloadScope);
  }
  for (const valueTypeId of topLevelDeletedValueTypeIds) {
    const scope = valueTypeScopeFields(payload, payloadScope);
    if (valueTypeDraftScopeIsValid(valueTypeId, scope, payloadScope, publishedValueTypeBaseline, issues, true)) {
      deleteValueTypeDefinition(candidate, valueTypeId, promoted, issues, scope);
    }
  }
  for (const repositoryId of topLevelDeletedOntologyCodeRepositoryIds) {
    deleteOntologyCodeRepositoryDefinition(candidate, repositoryId, promoted, issues, payloadScope);
  }
  for (const dataSource of recordArray(payload.dataSources)) {
    const normalized = dataSourceFromPayload(dataSource, issues);
    if (!normalized) continue;
    upsertByScopedId(candidate.dataSources, normalized);
    promoted.dataSourceIds.push(normalized.id);
  }
  for (const sourceMappingPayload of recordArray(payload.sourceMappings)) {
    const mapping = sourceMappingFromPayload(sourceMappingPayload, issues);
    if (!mapping) continue;
    candidate.sourceMappings ??= [];
    upsertByScopedId(candidate.sourceMappings, mapping);
    promoted.sourceMappingIds.push(mapping.id);
  }
  for (const objectTypePayload of objectTypePayloads) {
    if (isObjectTypeDeletionPayload(objectTypePayload)) {
      const objectTypeId = stringValue(objectTypePayload.id);
      if (!objectTypeId) {
        issues.push(issue("error", "objectTypes", "", "Object type id is required for ontology deletion."));
        continue;
      }
      const exact = objectTypePayload.exactScope === true;
      if (!exact && topLevelDeletedObjectTypeIds.has(objectTypeId)) continue;
      const scope = exact ? projectScopeFields(objectTypePayload) : projectScopeFields(objectTypePayload, payloadScope);
      if (exact && (!scope.projectId || (payloadScope.projectId && scope.projectId !== payloadScope.projectId))) {
        issues.push(issue("error", "objectTypes", objectTypeId, "Object type deletion requires an exact project scope."));
        continue;
      }
      deleteObjectTypeDefinition(candidate, objectTypeId, promoted, issues, scope, exact);
      continue;
    }
    const objectType = objectTypeFromPayload(objectTypePayload, issues);
    if (!objectType) continue;
    upsertByScopedId(candidate.objectTypes, objectType, { merge: preserveOntologyCategoryGroupExclusions });
    promoted.objectTypeIds.push(objectType.id);
    changedObjectTypeKeys?.add(scopedDefinitionKey(objectType));
    recordImplicitDataSourceIds(objectType.dataSources, promoted);
    for (const dataSource of implicitDataSources(objectType.dataSources, candidate.dataSources)) {
      candidate.dataSources.push(dataSource);
      promoted.dataSourceIds.push(dataSource.id);
    }
  }
  for (const linkPayload of linkPayloads) {
    if (isOntologyDefinitionDeletionPayload(linkPayload)) {
      const linkId = stringValue(linkPayload.id);
      if (!linkId) {
        issues.push(issue("error", "links", "", "Link id is required for ontology deletion."));
        continue;
      }
      const exact = linkPayload.exactScope === true;
      if (!exact && topLevelDeletedLinkIds.has(linkId)) continue;
      const scope = exact ? projectScopeFields(linkPayload) : projectScopeFields(linkPayload, payloadScope);
      if (exact && ((payloadScope.projectId && payloadScope.projectId !== scope.projectId)
        || (payloadScope.resourceId && payloadScope.resourceId !== scope.resourceId)
        || (payloadScope.resourceType && payloadScope.resourceType !== scope.resourceType))) {
        issues.push(issue("error", "links", linkId, `Link ${linkId} deletion does not match the draft's project and resource binding.`));
        continue;
      }
      deleteLinkDefinition(candidate, linkId, promoted, issues, scope, { exact, replayPublished });
      continue;
    }
    const link = linkFromPayload(linkPayload, issues);
    if (!link) continue;
    upsertByScopedId(candidate.links, link);
    promoted.linkIds.push(link.id);
    changedLinkKeys?.add(scopedDefinitionKey(link));
    recordImplicitDataSourceIds(link.dataSources, promoted);
    for (const dataSource of implicitDataSources(link.dataSources, candidate.dataSources)) {
      candidate.dataSources.push(dataSource);
      promoted.dataSourceIds.push(dataSource.id);
    }
  }
  for (const patternPayload of recordArray(payload.queryPatterns)) {
    if (isOntologyDefinitionDeletionPayload(patternPayload)) {
      const patternId = stringValue(patternPayload.id);
      if (!patternId) {
        issues.push(issue("error", "queryPatterns", "", "Query pattern id is required for ontology deletion."));
        continue;
      }
      if (topLevelDeletedQueryPatternIds.has(patternId)) continue;
      deleteQueryPatternDefinition(candidate, patternId, promoted, issues, projectScopeFields(patternPayload, payloadScope));
      continue;
    }
    const pattern = queryPatternFromPayload(patternPayload, issues);
    if (!pattern) continue;
    upsertByScopedId(candidate.queryPatterns, pattern);
    promoted.queryPatternIds.push(pattern.id);
  }
  for (const sharedPropertyPayload of recordArray(payload.sharedProperties)) {
    if (isOntologyDefinitionDeletionPayload(sharedPropertyPayload)) {
      const sharedPropertyId = stringValue(sharedPropertyPayload.id);
      if (!sharedPropertyId) {
        issues.push(issue("error", "sharedProperties", "", "Shared property id is required for ontology deletion."));
        continue;
      }
      if (topLevelDeletedSharedPropertyIds.has(sharedPropertyId)) continue;
      deleteSharedPropertyDefinition(candidate, sharedPropertyId, promoted, issues, projectScopeFields(sharedPropertyPayload, payloadScope));
      continue;
    }
    const sharedProperty = sharedPropertyFromPayload(sharedPropertyPayload, issues);
    if (!sharedProperty) continue;
    upsertByScopedId(candidate.sharedProperties, sharedProperty);
    promoted.sharedPropertyIds.push(sharedProperty.id);
  }
  for (const groupPayload of recordArray(payload.groups)) {
    if (isOntologyDefinitionDeletionPayload(groupPayload)) {
      const groupId = stringValue(groupPayload.id);
      if (!groupId) {
        issues.push(issue("error", "groups", "", "Group id is required for ontology deletion."));
        continue;
      }
      if (topLevelDeletedGroupIds.has(groupId)) continue;
      deleteGroupDefinition(candidate, groupId, promoted, issues, projectScopeFields(groupPayload, payloadScope));
      continue;
    }
    const groupScope = projectScopeFields(groupPayload, payloadScope);
    const group = groupFromPayload({ ...groupPayload, ...groupScope }, issues);
    if (!group) continue;
    const groupId = canonicalOntologyGroupId(group.id);
    const memberIds = new Set(group.objectTypeIds);
    const removedMemberIds = new Set(stringArray(groupPayload.removedMemberObjectTypeIds).filter((id) => !memberIds.has(id)));
    const removedSharedMembers = new Set(removedMemberIds);
    if (removedMemberIds.size) {
      detachGroupMembers(candidate, groupId, promoted, (objectType) => {
        if (!removedMemberIds.has(objectType.id) || !definitionTenantProjectScopesSame(groupScope, objectType)) return false;
        removedSharedMembers.delete(objectType.id);
        return true;
      });
    }
    const sharedMemberIds = [...removedSharedMembers];
    upsertByScopedId(candidate.groups, { ...group, id: groupId }, {
      canonicalId: canonicalOntologyGroupId,
      merge: (previous, next) => withOntologyGroupMemberExclusions(next, sharedMemberIds, previous)
    });
    promoted.groupIds.push(groupId);
  }
  for (const interfacePayload of recordArray(payload.interfaces)) {
    if (isOntologyDefinitionDeletionPayload(interfacePayload)) {
      const interfaceId = stringValue(interfacePayload.id);
      if (!interfaceId) {
        issues.push(issue("error", "interfaces", "", "Interface id is required for ontology deletion."));
        continue;
      }
      if (topLevelDeletedInterfaceIds.has(interfaceId)) continue;
      deleteInterfaceDefinition(candidate, interfaceId, promoted, issues, projectScopeFields(interfacePayload, payloadScope));
      continue;
    }
    const item = interfaceFromPayload(interfacePayload, issues);
    if (!item) continue;
    upsertByScopedId(candidate.interfaces, item);
    promoted.interfaceIds.push(item.id);
  }
  for (const valueTypePayload of recordArray(payload.valueTypes)) {
    if (isOntologyDefinitionDeletionPayload(valueTypePayload)) {
      const valueTypeId = stringValue(valueTypePayload.id);
      if (!valueTypeId) {
        issues.push(issue("error", "valueTypes", "", "Value type id is required for ontology deletion."));
        continue;
      }
      if (topLevelDeletedValueTypeIds.has(valueTypeId)) continue;
      const scope = valueTypeScopeFields(valueTypePayload, valueTypeScopeFields(payload, payloadScope));
      if (valueTypeDraftScopeIsValid(valueTypeId, scope, payloadScope, publishedValueTypeBaseline, issues, true)) {
        deleteValueTypeDefinition(candidate, valueTypeId, promoted, issues, scope);
      }
      continue;
    }
    const valueType = valueTypeFromPayload(valueTypePayload, issues);
    if (!valueType) continue;
    if (!valueTypeDraftScopeIsValid(valueType.id, valueTypeScopeFields(valueTypePayload, payloadScope), payloadScope, publishedValueTypeBaseline, issues)) continue;
    validateValueTypeVersionChange(candidate, valueType, issues, publishedValueTypeBaseline);
    upsertByScopedId(candidate.valueTypes, valueType);
    promoted.valueTypeIds.push(valueType.id);
  }
  for (const repositoryPayload of recordArray(payload.ontologyCodeRepositories)) {
    if (isOntologyDefinitionDeletionPayload(repositoryPayload)) {
      const repositoryId = stringValue(repositoryPayload.id);
      if (!repositoryId) {
        issues.push(issue("error", "ontologyCodeRepositories", "", "Ontology as Code repository id is required for ontology deletion."));
        continue;
      }
      if (topLevelDeletedOntologyCodeRepositoryIds.has(repositoryId)) continue;
      deleteOntologyCodeRepositoryDefinition(candidate, repositoryId, promoted, issues, projectScopeFields(repositoryPayload, payloadScope));
      continue;
    }
    const repository = ontologyCodeRepositoryFromPayload(repositoryPayload, issues);
    if (!repository) continue;
    upsertByScopedId(candidate.ontologyCodeRepositories, repository);
    promoted.ontologyCodeRepositoryIds.push(repository.id);
  }
  if (!hasPromotedOntologyDefinitions(promoted)) {
    issues.push(issue("warning", "draft", "ontology", "Ontology draft contains no objectTypes, links, dataSources, sourceMappings, queryPatterns, sharedProperties, groups, interfaces, valueTypes, or ontologyCodeRepositories to promote."));
  }
}

function hasPromotedOntologyDefinitions(promoted: PlatformOntologyPromotionPromoted): boolean {
  return Boolean(
    promoted.objectTypeIds.length ||
    promoted.linkIds.length ||
    promoted.dataSourceIds.length ||
    promoted.sourceMappingIds.length ||
    promoted.queryPatternIds.length ||
    promoted.sharedPropertyIds.length ||
    promoted.groupIds.length ||
    promoted.interfaceIds.length ||
    promoted.valueTypeIds.length ||
    promoted.ontologyCodeRepositoryIds.length
  );
}

function deletedObjectTypeIds(payload: Record<string, unknown>): string[] {
  const deletions: Record<string, unknown> = isRecord(payload.deletions) ? payload.deletions : {};
  return uniqueStrings([
    ...stringArray(payload.deletedObjectTypes),
    ...stringArray(payload.deletedObjectTypeIds),
    ...stringArray(payload.removeObjectTypes),
    ...stringArray(deletions.objectTypes),
    ...stringArray(deletions.objectTypeIds),
    ...recordArray(deletions.objectTypes).map((item) => stringValue(item.id) ?? "")
  ]);
}

function deletedDefinitionIds(
  payload: Record<string, unknown>,
  collectionKey: string,
  idCollectionKey: string,
  singularKey: string
): string[] {
  const deletions: Record<string, unknown> = isRecord(payload.deletions) ? payload.deletions : {};
  const deletedCollectionKey = `deleted${upperFirst(collectionKey)}`;
  const deletedIdCollectionKey = `deleted${upperFirst(idCollectionKey)}`;
  const removeCollectionKey = `remove${upperFirst(collectionKey)}`;
  return uniqueStrings([
    ...stringArray(payload[deletedCollectionKey]),
    ...stringArray(payload[deletedIdCollectionKey]),
    ...stringArray(payload[removeCollectionKey]),
    ...stringArray(deletions[collectionKey]),
    ...stringArray(deletions[idCollectionKey]),
    ...recordArray(deletions[collectionKey]).map((item) => stringValue(item.id) ?? ""),
    ...recordArray(deletions[singularKey]).map((item) => stringValue(item.id) ?? "")
  ]);
}

function isObjectTypeDeletionPayload(payload: Record<string, unknown>): boolean {
  return isOntologyDefinitionDeletionPayload(payload);
}

export function isExactlyScopedOntologyDeletion(payload: Record<string, unknown>): boolean {
  return payload.exactScope === true && isOntologyDefinitionDeletionPayload(payload);
}

export function isOntologyDefinitionDeletionPayload(payload: Record<string, unknown>): boolean {
  const operation = stringValue(payload.operation) ?? stringValue(payload.action) ?? stringValue(payload.change);
  return payload.deleted === true
    || payload.delete === true
    || payload.remove === true
    || operation === "delete"
    || operation === "remove"
    || operation === "deleted";
}

function upperFirst(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function deleteObjectTypeDefinition(
  candidate: PlatformOntologyDefinitions,
  objectTypeId: string,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[],
  scope: OntologyProjectScopeFields = {},
  exact = false
): void {
  const targetObjectType = exact
    ? candidate.objectTypes.find((objectType) => objectType.id === objectTypeId && projectScopesSame(objectType, scope))
    : resolveScopedOntologyObjectTypeEndpoint(candidate.objectTypes, objectTypeId, scope);
  if (exact && !targetObjectType) {
    issues.push(absentDeletionIssue("objectTypes", "object_type", "Object type", objectTypeId, scope));
    return;
  }
  const deletedObjectTypeId = targetObjectType?.id ?? objectTypeId;
  const targetScope = targetObjectType && isRecord(targetObjectType)
    ? projectScopeFields(targetObjectType, scope)
    : scope;
  const beforeObjectTypes = candidate.objectTypes.length;
  candidate.objectTypes = candidate.objectTypes.filter((objectType) =>
    !(exact ? objectType.id === deletedObjectTypeId : ontologyObjectTypeMatchesEndpoint(objectType, deletedObjectTypeId))
      || (targetScope.projectId
        ? !projectScopesSame(objectType, targetScope)
        : !projectScopeMatches(objectType, targetScope))
  );
  if (candidate.objectTypes.length === beforeObjectTypes) {
    issues.push(absentDeletionIssue("objectTypes", "object_type", "Object type", objectTypeId, scope));
  }

  const dependencyScope = projectDependencyScope(targetScope);
  const removedLinkIds = new Set<string>();
  candidate.links = candidate.links.filter((link) => {
    const remove = targetObjectType
      ? ontologyLinkReferencesObjectType(targetObjectType, link)
      : link.from === objectTypeId || link.to === objectTypeId;
    const removeInScope = remove && dependencyScopeMatches(link, dependencyScope);
    if (removeInScope) removedLinkIds.add(link.id);
    return !removeInScope;
  });

  const removedQueryPatternIds = new Set<string>();
  candidate.queryPatterns = candidate.queryPatterns.filter((pattern) => {
    const startsAtDeletedObject = targetObjectType
      ? pattern.startTypes.some((startType) => ontologyObjectTypeMatchesEndpoint(targetObjectType, startType))
      : pattern.startTypes.includes(objectTypeId);
    const remove = startsAtDeletedObject || pattern.traverses.some((linkId) => removedLinkIds.has(linkId));
    const removeInScope = remove && dependencyScopeMatches(pattern, dependencyScope);
    if (removeInScope) removedQueryPatternIds.add(pattern.id);
    return !removeInScope;
  });

  if (removedLinkIds.size || removedQueryPatternIds.size) {
    issues.push(issue(
      "warning",
      "objectTypes",
      deletedObjectTypeId,
      `Deleting object type ${deletedObjectTypeId} will remove ${removedLinkIds.size} related link(s) and ${removedQueryPatternIds.size} related query pattern(s).`
    ));
  }

  promoted.objectTypeIds.push(deletedObjectTypeId);
  promoted.linkIds.push(...removedLinkIds);
  promoted.queryPatternIds.push(...removedQueryPatternIds);
}

function deleteLinkDefinition(
  candidate: PlatformOntologyDefinitions,
  linkId: string,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[],
  scope: OntologyProjectScopeFields,
  { exact = false, replayPublished = false }: { exact?: boolean; replayPublished?: boolean }
): void {
  const legacy = replayPublished && !exact;
  const matchesScope = exact ? projectScopesSame : projectScopeMatches;
  const targets = candidate.links.filter((link) => link.id === linkId && matchesScope(link, scope));
  if (!legacy && targets.length > 1) {
    issues.push(issue("error", "links", linkId, `Link ${linkId} exists in multiple resource bindings. Specify which binding to delete.`));
    return;
  }
  const [target] = targets;
  if (!target) {
    issues.push(absentDeletionIssue("links", "link_type", "Link", linkId, scope));
    if (!legacy) return;
  }
  const removed = new Set(targets);
  candidate.links = candidate.links.filter((link) => !removed.has(link));

  const dependencyScope = projectDependencyScope(legacy ? scope : projectScopeFields({ ...target }));
  const dependencyMatches = legacy ? projectScopeMatches : dependencyScopeMatches;
  const affectedQueryPatternIds = new Set<string>();
  candidate.queryPatterns = candidate.queryPatterns.map((pattern) => {
    if (!dependencyMatches(pattern, dependencyScope) || !pattern.traverses.includes(linkId)) return pattern;
    affectedQueryPatternIds.add(pattern.id);
    return {
      ...pattern,
      traverses: pattern.traverses.filter((item) => item !== linkId)
    };
  });

  const affectedInterfaceIds = new Set<string>();
  candidate.interfaces = candidate.interfaces.map((item) => {
    if (!dependencyMatches(item, dependencyScope) || !item.linkTypeConstraints?.length) return item;
    const linkTypeConstraints = item.linkTypeConstraints.map((constraint) => ({
      ...constraint,
      fulfilledByLinkTypeIds: constraint.fulfilledByLinkTypeIds.filter((item) => item !== linkId)
    }));
    if (JSON.stringify(linkTypeConstraints) === JSON.stringify(item.linkTypeConstraints)) return item;
    affectedInterfaceIds.add(item.id);
    return { ...item, linkTypeConstraints };
  });

  promoted.linkIds.push(linkId);
  promoted.queryPatternIds.push(...affectedQueryPatternIds);
  promoted.interfaceIds.push(...affectedInterfaceIds);
}

function deleteQueryPatternDefinition(
  candidate: PlatformOntologyDefinitions,
  queryPatternId: string,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[],
  scope: OntologyProjectScopeFields = {}
): void {
  const removed = removeScopedDefinitions(candidate.queryPatterns, queryPatternId, scope);
  candidate.queryPatterns = removed.remaining;
  if (!removed.removed.length) {
    issues.push(absentDeletionIssue("queryPatterns", "query_pattern", "Query pattern", queryPatternId, scope));
  }
  promoted.queryPatternIds.push(queryPatternId);
}

function deleteSharedPropertyDefinition(
  candidate: PlatformOntologyDefinitions,
  sharedPropertyId: string,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[],
  scope: OntologyProjectScopeFields = {}
): void {
  const removed = removeScopedDefinitions(candidate.sharedProperties, sharedPropertyId, scope);
  candidate.sharedProperties = removed.remaining;
  if (!removed.removed.length) {
    issues.push(absentDeletionIssue("sharedProperties", "shared_property", "Shared property", sharedPropertyId, scope));
  }

  const dependencyScope = projectDependencyScope(scope);
  const affectedObjectTypeIds = new Set<string>();
  candidate.objectTypes = candidate.objectTypes.map((objectType) => {
    if (!projectScopeMatches(objectType, dependencyScope)) return objectType;
    let changed = false;
    const properties = objectType.properties.map((property) => {
      if (!ontologySharedPropertyIdsEqual(property.sharedPropertyId, sharedPropertyId)) return property;
      changed = true;
      const { sharedPropertyId: _sharedPropertyId, ...next } = property;
      return next;
    });
    if (!changed) return objectType;
    affectedObjectTypeIds.add(objectType.id);
    return { ...objectType, properties };
  });

  const affectedInterfaceIds = new Set<string>();
  candidate.interfaces = candidate.interfaces.map((item) => {
    if (!projectScopeMatches(item, dependencyScope)) return item;
    const propertyIds = item.propertyIds.filter((propertyId) =>
      !ontologySharedPropertyIdsEqual(propertyId, sharedPropertyId)
    );
    const propertyRequirements = (item.propertyRequirements ?? []).map((requirement) => {
      if (!ontologySharedPropertyIdsEqual(requirement.sharedPropertyId, sharedPropertyId)) return requirement;
      const { sharedPropertyId: _sharedPropertyId, ...next } = requirement;
      return next;
    });
    if (propertyIds.length === item.propertyIds.length && JSON.stringify(propertyRequirements) === JSON.stringify(item.propertyRequirements ?? [])) {
      return item;
    }
    affectedInterfaceIds.add(item.id);
    return {
      ...item,
      propertyIds,
      ...(item.propertyRequirements ? { propertyRequirements } : {})
    };
  });

  promoted.sharedPropertyIds.push(sharedPropertyId);
  promoted.objectTypeIds.push(...affectedObjectTypeIds);
  promoted.interfaceIds.push(...affectedInterfaceIds);
}

function deleteGroupDefinition(
  candidate: PlatformOntologyDefinitions,
  groupId: string,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[],
  scope: OntologyProjectScopeFields = {}
): void {
  const canonicalId = canonicalOntologyGroupId(groupId);
  const removed = removeScopedDefinitions(candidate.groups, canonicalId, scope, canonicalOntologyGroupId);
  candidate.groups = removed.remaining;
  if (!removed.removed.length) {
    issues.push(absentDeletionIssue("groups", "group", "Group", groupId, scope));
  }

  const dependencyScope = projectDependencyScope(scope);
  detachGroupMembers(
    candidate,
    canonicalId,
    promoted,
    (objectType) => projectScopeMatches(objectType, dependencyScope),
    (objectType) => removed.removed.some((group) => definitionTenantProjectScopesSame(group, objectType))
  );
  promoted.groupIds.push(canonicalId);
}

function detachGroupMembers(
  candidate: PlatformOntologyDefinitions,
  groupId: string,
  promoted: PlatformOntologyPromotionPromoted,
  matchesMember: (objectType: OntologyObjectTypeDefinition) => boolean,
  suppressCategory: (objectType: OntologyObjectTypeDefinition) => boolean = () => true
): void {
  candidate.objectTypes = candidate.objectTypes.map((objectType) => {
    if (!matchesMember(objectType)) return objectType;
    const detached = detachOntologyGroupMembership(objectType, groupId, suppressCategory(objectType));
    if (detached.groups !== objectType.groups) promoted.objectTypeIds.push(objectType.id);
    return detached;
  });
}

function deleteInterfaceDefinition(
  candidate: PlatformOntologyDefinitions,
  interfaceId: string,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[],
  scope: OntologyProjectScopeFields = {}
): void {
  const removed = removeScopedDefinitions(candidate.interfaces, interfaceId, scope);
  candidate.interfaces = removed.remaining;
  if (!removed.removed.length) {
    issues.push(absentDeletionIssue("interfaces", "interface", "Interface", interfaceId, scope));
  }

  const dependencyScope = projectDependencyScope(scope);
  const affectedObjectTypeIds = new Set<string>();
  candidate.objectTypes = candidate.objectTypes.map((objectType) => {
    if (!projectScopeMatches(objectType, dependencyScope) || !objectType.interfaces?.includes(interfaceId)) return objectType;
    affectedObjectTypeIds.add(objectType.id);
    return {
      ...objectType,
      interfaces: objectType.interfaces.filter((item) => item !== interfaceId)
    };
  });

  const affectedInterfaceIds = new Set<string>();
  candidate.interfaces = candidate.interfaces.map((item) => {
    if (!projectScopeMatches(item, dependencyScope)) return item;
    const extendsInterfaceIds = (item.extendsInterfaceIds ?? []).filter((item) => item !== interfaceId);
    const linkTypeConstraints = (item.linkTypeConstraints ?? []).filter((constraint) =>
      constraint.targetKind !== "interface" || constraint.targetId !== interfaceId
    );
    if (
      extendsInterfaceIds.length === (item.extendsInterfaceIds ?? []).length &&
      linkTypeConstraints.length === (item.linkTypeConstraints ?? []).length
    ) {
      return item;
    }
    affectedInterfaceIds.add(item.id);
    return {
      ...item,
      ...(item.extendsInterfaceIds ? { extendsInterfaceIds } : {}),
      ...(item.linkTypeConstraints ? { linkTypeConstraints } : {})
    };
  });

  promoted.interfaceIds.push(interfaceId, ...affectedInterfaceIds);
  promoted.objectTypeIds.push(...affectedObjectTypeIds);
}

function deleteValueTypeDefinition(
  candidate: PlatformOntologyDefinitions,
  valueTypeId: string,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[],
  scope: OntologyValueTypeScopeFields = {}
): void {
  const removed = removeValueTypeDefinitions(candidate.valueTypes, valueTypeId, scope);
  candidate.valueTypes = removed.remaining;
  if (!removed.removed.length) {
    issues.push(absentDeletionIssue("valueTypes", "value_type", "Value type", valueTypeId, scope));
  }

  const dependencyScope = projectDependencyScope(scope);
  const affectedObjectTypeIds = new Set<string>();
  candidate.objectTypes = candidate.objectTypes.map((objectType) => {
    if (!projectScopeMatches(objectType, dependencyScope)) return objectType;
    let changed = false;
    const properties = objectType.properties.map((property) => {
      if (property.valueTypeId !== valueTypeId) return property;
      changed = true;
      const { valueTypeId: _valueTypeId, ...next } = property;
      return next;
    });
    if (!changed) return objectType;
    affectedObjectTypeIds.add(objectType.id);
    return { ...objectType, properties };
  });

  const affectedSharedPropertyIds = new Set<string>();
  candidate.sharedProperties = candidate.sharedProperties.map((property) => {
    if (!projectScopeMatches(property, dependencyScope) || property.valueTypeId !== valueTypeId) return property;
    affectedSharedPropertyIds.add(property.id);
    const { valueTypeId: _valueTypeId, ...next } = property;
    return next;
  });

  const affectedInterfaceIds = new Set<string>();
  candidate.interfaces = candidate.interfaces.map((item) => {
    if (!projectScopeMatches(item, dependencyScope) || !item.propertyRequirements?.length) return item;
    const propertyRequirements = item.propertyRequirements.map((requirement) => {
      if (requirement.valueTypeId !== valueTypeId) return requirement;
      const { valueTypeId: _valueTypeId, ...next } = requirement;
      return next;
    });
    if (JSON.stringify(propertyRequirements) === JSON.stringify(item.propertyRequirements)) return item;
    affectedInterfaceIds.add(item.id);
    return { ...item, propertyRequirements };
  });

  promoted.valueTypeIds.push(valueTypeId);
  promoted.objectTypeIds.push(...affectedObjectTypeIds);
  promoted.sharedPropertyIds.push(...affectedSharedPropertyIds);
  promoted.interfaceIds.push(...affectedInterfaceIds);
}

function valueTypeDraftScopeIsValid(
  id: string,
  requested: OntologyValueTypeScopeFields,
  draftScope: OntologyProjectScopeFields,
  baseline: PlatformOntologyPromotionApplyOptions["publishedValueTypeBaseline"],
  issues: PlatformOntologyPromotionValidationIssue[],
  deleting = false
): boolean {
  if (!baseline) return true;
  const publishedSpaceType = baseline.valueTypes.find((type) => type.id === id && type.spaceId
    && (!baseline.spaceId || type.spaceId === baseline.spaceId));
  if (!requested.spaceId && !publishedSpaceType) return true;
  if (requested.spaceId && baseline.spaceId && requested.spaceId !== baseline.spaceId) {
    issues.push(issue("error", "valueTypes", id, `Value type ${id} must be published in the current space.`));
    return false;
  }
  const ownerProject = publishedSpaceType?.projectId ?? publishedSpaceType?.projectBinding?.projectId;
  if ((ownerProject && ownerProject !== draftScope.projectId)
    || (draftScope.projectId && requested.projectId && requested.projectId !== draftScope.projectId)) {
    issues.push(issue("error", "valueTypes", id, `Value type ${id} can be managed only from its publishing project.`));
    return false;
  }
  if (publishedSpaceType && !deleting && requested.spaceId !== publishedSpaceType.spaceId) {
    issues.push(issue("error", "valueTypes", id, `Value type ${id} must keep its published space.`));
    return false;
  }
  return true;
}

function deleteOntologyCodeRepositoryDefinition(
  candidate: PlatformOntologyDefinitions,
  repositoryId: string,
  promoted: PlatformOntologyPromotionPromoted,
  issues: PlatformOntologyPromotionValidationIssue[],
  scope: OntologyProjectScopeFields = {}
): void {
  const removed = removeScopedDefinitions(candidate.ontologyCodeRepositories, repositoryId, scope);
  candidate.ontologyCodeRepositories = removed.remaining;
  if (!removed.removed.length) {
    issues.push(absentDeletionIssue("ontologyCodeRepositories", "ontology_code_repository", "Ontology as Code repository", repositoryId, scope));
  }
  promoted.ontologyCodeRepositoryIds.push(repositoryId);
}

function removeScopedDefinitions<T extends { id: string }>(
  items: T[],
  id: string,
  scope: OntologyProjectScopeFields,
  canonicalId: (id: string) => string = (id) => id
): { remaining: T[]; removed: T[] } {
  const removed: T[] = [];
  const targetId = canonicalId(id);
  const remaining = items.filter((item) => {
    const remove = canonicalId(item.id) === targetId && projectScopeMatches(item, scope);
    if (remove) removed.push(item);
    return !remove;
  });
  return { remaining, removed };
}

function removeValueTypeDefinitions(
  items: OntologyValueTypeDefinition[],
  id: string,
  scope: OntologyValueTypeScopeFields
): { remaining: OntologyValueTypeDefinition[]; removed: OntologyValueTypeDefinition[] } {
  const removed: OntologyValueTypeDefinition[] = [];
  const remaining = items.filter((item) => {
    const scopeMatches = scope.spaceId
      ? definitionSpaceId(item) === scope.spaceId
      : projectScopeMatches(item, scope);
    const remove = item.id === id && scopeMatches;
    if (remove) removed.push(item);
    return !remove;
  });
  return { remaining, removed };
}

function valueTypeScopeFields(
  payload: Record<string, unknown>,
  fallback: OntologyValueTypeScopeFields = {}
): OntologyValueTypeScopeFields {
  const projectScope = projectScopeFields(payload, fallback);
  const spaceId = stringValue(payload.spaceId) ?? fallback.spaceId;
  return {
    ...projectScope,
    ...(spaceId ? { spaceId } : {})
  };
}
