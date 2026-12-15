import type {
  PlatformOntologyDefinitionClearOperation,
  PlatformOntologyDefinitionProjectScope,
  PlatformOntologyDefinitionProjection,
  PlatformOntologyDefinitionReplaceOperation,
  PlatformOntologyDefinitionType
} from "../../../ontology/storage/platform_ontology_definition_persistence.js";
import { ontologyDefinitionScopeIdentity } from "../../../ontology/storage/platform_ontology_definition_persistence.js";
import { isExactlyScopedOntologyDeletion, isOntologyDefinitionDeletionPayload } from "../../../ontology/promotion/platform_ontology_promotion_apply.js";
import { projectScopeMatches } from "../../../ontology/promotion/platform_ontology_promotion_validation_payload.js";
import type { PlatformPersistenceWriteOperation } from "../../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { FoundryConfigDraftRecord } from "../contracts/foundry_config_types.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

type OntologyDefinitionPayloadKey =
  | "objectTypes"
  | "links"
  | "dataSources"
  | "sourceMappings"
  | "queryPatterns"
  | "sharedProperties"
  | "groups"
  | "interfaces"
  | "valueTypes"
  | "ontologyCodeRepositories";

const ONTOLOGY_PAYLOAD_KEYS: Array<{
  key: OntologyDefinitionPayloadKey;
  definitionType: PlatformOntologyDefinitionType;
  idCollectionKey: string;
  singularKey: string;
}> = [
  { key: "objectTypes", definitionType: "object_type", idCollectionKey: "objectTypeIds", singularKey: "objectType" },
  { key: "links", definitionType: "link", idCollectionKey: "linkIds", singularKey: "link" },
  { key: "dataSources", definitionType: "data_source", idCollectionKey: "dataSourceIds", singularKey: "dataSource" },
  { key: "sourceMappings", definitionType: "source_mapping", idCollectionKey: "sourceMappingIds", singularKey: "sourceMapping" },
  { key: "queryPatterns", definitionType: "query_pattern", idCollectionKey: "queryPatternIds", singularKey: "queryPattern" },
  { key: "sharedProperties", definitionType: "shared_property", idCollectionKey: "sharedPropertyIds", singularKey: "sharedProperty" },
  { key: "groups", definitionType: "group", idCollectionKey: "groupIds", singularKey: "group" },
  { key: "interfaces", definitionType: "interface", idCollectionKey: "interfaceIds", singularKey: "interface" },
  { key: "valueTypes", definitionType: "value_type", idCollectionKey: "valueTypeIds", singularKey: "valueType" },
  { key: "ontologyCodeRepositories", definitionType: "ontology_code_repository", idCollectionKey: "ontologyCodeRepositoryIds", singularKey: "ontologyCodeRepository" }
];

function configPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim())
    : [];
}

function definitionId(payload: Record<string, unknown>): string {
  return stringValue(payload.id);
}

function sortedDefinitions(
  definitions: PlatformOntologyDefinitionReplaceOperation["definitions"]
): PlatformOntologyDefinitionReplaceOperation["definitions"] {
  const unique = new Map(definitions.map((definition) => [
    JSON.stringify([definition.definitionType, definition.definitionId, ...ontologyDefinitionScopeIdentity(definition)]), definition
  ]));
  return [...unique.values()].sort((left, right) =>
    left.definitionType.localeCompare(right.definitionType) || left.definitionId.localeCompare(right.definitionId)
    || (left.projectId ?? "").localeCompare(right.projectId ?? "")
    || (left.resourceId ?? "").localeCompare(right.resourceId ?? "")
    || (left.resourceType ?? "").localeCompare(right.resourceType ?? "")
  );
}

function projectScopeFields(
  payload: Record<string, unknown>,
  fallback: PlatformOntologyDefinitionProjectScope = {}
): PlatformOntologyDefinitionProjectScope {
  const binding = isRecord(payload.projectBinding) ? payload.projectBinding : {};
  const projectId = stringValue(payload.projectId) || stringValue(binding.projectId) || fallback.projectId;
  if (!projectId) return {};
  const resourceId = stringValue(payload.resourceId) || stringValue(binding.resourceId) || fallback.resourceId;
  const resourceType = stringValue(payload.resourceType) || stringValue(binding.resourceType) || fallback.resourceType;
  const resourceName = stringValue(payload.resourceName) || stringValue(binding.resourceName) || fallback.resourceName;
  return {
    projectId,
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {}),
    ...(resourceName ? { resourceName } : {}),
    projectBinding: {
      projectId,
      ...(resourceId ? { resourceId } : {}),
      ...(resourceType ? { resourceType } : {}),
      ...(resourceName ? { resourceName } : {})
    }
  };
}

function scopedPayload(payload: Record<string, unknown>, scope: PlatformOntologyDefinitionProjectScope): Record<string, unknown> {
  if (!scope.projectId) return payload;
  return {
    ...payload,
    projectId: scope.projectId,
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
    ...(scope.resourceName ? { resourceName: scope.resourceName } : {}),
    projectBinding: {
      projectId: scope.projectId,
      ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
      ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
      ...(scope.resourceName ? { resourceName: scope.resourceName } : {})
    }
  };
}

function projectionDefinition(
  definitionType: PlatformOntologyDefinitionType,
  definitionId: string,
  payload: Record<string, unknown>,
  fallbackScope: PlatformOntologyDefinitionProjectScope
): PlatformOntologyDefinitionReplaceOperation["definitions"][number] {
  const exact = (definitionType === "link" || definitionType === "object_type") && isExactlyScopedOntologyDeletion(payload);
  const scope = projectScopeFields(payload, exact ? {} : fallbackScope);
  return {
    definitionType,
    definitionId,
    ...scope,
    payload: scopedPayload(payload, scope)
  };
}

export function foundryConfigOntologyDefinitionProjectionOperation(
  draft: FoundryConfigDraftRecord,
  storage: PlatformStorageOptions = {},
  tenant: PlatformTenantScope = {}
): PlatformPersistenceWriteOperation | undefined {
  if (draft.status !== "published") return undefined;
  if (draft.kind !== "ontology_object_type" && draft.kind !== "ontology") return undefined;
  const publishedAt = draft.publishedAt ?? draft.updatedAt;
  const publishedVersion = draft.publishedVersion ?? "imported";
  const definitions: PlatformOntologyDefinitionReplaceOperation["definitions"] = [];
  const draftScope = projectScopeFields(draft as unknown as Record<string, unknown>);

  if (draft.kind === "ontology_object_type") {
    const id = definitionId(draft.payload);
    if (id) {
      definitions.push(projectionDefinition("object_type", id, draft.payload, draftScope));
    }
  } else {
    const deletionScope = projectScopeFields(draft.payload, draftScope);
    for (const { key, definitionType, idCollectionKey, singularKey } of ONTOLOGY_PAYLOAD_KEYS) {
      const coveredDeletes = new Set<string>();
      for (const payload of recordArray(draft.payload[key])) {
        const id = definitionId(payload);
        if (!id) continue;
        const definition = projectionDefinition(definitionType, id, payload, deletionScope);
        definitions.push(definition);
        // A replacement in another binding must not suppress the old binding's tombstone.
        if ((definitionType !== "object_type" && definitionType !== "link")
          || isOntologyDefinitionDeletionPayload(payload) || projectScopeMatches(definition, deletionScope)) {
          coveredDeletes.add(id);
        }
      }
      for (const id of deletedDefinitionIds(draft.payload, key, idCollectionKey, singularKey)) {
        if (coveredDeletes.has(id)) continue;
        definitions.push(projectionDefinition(definitionType, id, { id, operation: "delete", deleted: true }, deletionScope));
      }
    }
  }

  return {
    kind: "ontology-definition.projections.replace",
    namespace: configPersistenceNamespace(storage),
    ...(tenant.organizationId ? { organizationId: tenant.organizationId } : {}),
    ...(tenant.spaceId ? { spaceId: tenant.spaceId } : {}),
    status: "published",
    draftId: draft.draftId,
    sourceKind: draft.kind,
    title: draft.title,
    publishedVersion,
    publishedAt,
    updatedAt: draft.updatedAt,
    definitions: sortedDefinitions(definitions)
  };
}

export function foundryConfigRequiredOntologyDefinitionProjectionOperation(
  draft: FoundryConfigDraftRecord,
  storage: PlatformStorageOptions = {},
  tenant: PlatformTenantScope = {}
): PlatformOntologyDefinitionReplaceOperation {
  const operation = foundryConfigOntologyDefinitionProjectionOperation(draft, storage, tenant);
  if (operation?.kind !== "ontology-definition.projections.replace") {
    throw new Error("Published ontology drafts must produce an ontology definition projection operation");
  }
  return operation;
}

export function foundryConfigOntologyDefinitionProjectionClearOperation(
  storage: PlatformStorageOptions = {},
  tenant: PlatformTenantScope = {}
): PlatformOntologyDefinitionClearOperation {
  return {
    kind: "ontology-definition.projections.clear",
    namespace: configPersistenceNamespace(storage),
    ...(tenant.organizationId ? { organizationId: tenant.organizationId } : {}),
    ...(tenant.spaceId ? { spaceId: tenant.spaceId } : {}),
    status: "published"
  };
}

export function foundryConfigOntologyDefinitionProjectionRebuildOperations(
  drafts: FoundryConfigDraftRecord[],
  storage: PlatformStorageOptions = {},
  tenant: PlatformTenantScope = {}
): PlatformPersistenceWriteOperation[] {
  return [
    foundryConfigOntologyDefinitionProjectionClearOperation(storage, tenant),
    ...drafts
      .map((draft) => foundryConfigOntologyDefinitionProjectionOperation(draft, storage, tenant))
      .filter((operation): operation is PlatformPersistenceWriteOperation => Boolean(operation))
  ];
}

function deletedDefinitionIds(
  payload: Record<string, unknown>,
  collectionKey: string,
  idCollectionKey: string,
  singularKey: string
): string[] {
  const deletions = isRecord(payload.deletions) ? payload.deletions : {};
  const deletedCollectionKey = `deleted${upperFirst(collectionKey)}`;
  const deletedIdCollectionKey = `deleted${upperFirst(idCollectionKey)}`;
  const removeCollectionKey = `remove${upperFirst(collectionKey)}`;
  return Array.from(new Set([
    ...stringArray(payload[deletedCollectionKey]),
    ...stringArray(payload[deletedIdCollectionKey]),
    ...stringArray(payload[removeCollectionKey]),
    ...stringArray(deletions[collectionKey]),
    ...stringArray(deletions[idCollectionKey]),
    ...recordArray(deletions[collectionKey]).map((item) => definitionId(item)),
    ...recordArray(deletions[singularKey]).map((item) => definitionId(item))
  ].filter(Boolean)));
}

function upperFirst(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function foundryConfigDraftsFromOntologyDefinitionProjections(
  projections: PlatformOntologyDefinitionProjection[]
): FoundryConfigDraftRecord[] {
  const groups = new Map<string, {
    draftId: string;
    sourceKind: FoundryConfigDraftRecord["kind"];
    title: string;
    publishedVersion: string;
    publishedAt: string;
    updatedAt: string;
    scope: PlatformOntologyDefinitionProjectScope;
    objectType?: Record<string, unknown>;
    objectTypes: Record<string, unknown>[];
    links: Record<string, unknown>[];
    dataSources: Record<string, unknown>[];
    sourceMappings: Record<string, unknown>[];
    queryPatterns: Record<string, unknown>[];
    sharedProperties: Record<string, unknown>[];
    ontologyGroups: Record<string, unknown>[];
    interfaces: Record<string, unknown>[];
    valueTypes: Record<string, unknown>[];
    ontologyCodeRepositories: Record<string, unknown>[];
  }>();

  for (const projection of projections) {
    const key = [
      projection.draftId,
      projection.publishedVersion,
      projection.sourceKind,
      projection.publishedAt
    ].join("\n");
    const scope = projectScopeFromProjection(projection);
    let group = groups.get(key);
    if (!group) {
      group = {
        draftId: projection.draftId,
        sourceKind: projection.sourceKind,
        title: projection.title,
        publishedVersion: projection.publishedVersion,
        publishedAt: projection.publishedAt,
        updatedAt: projection.updatedAt,
        scope,
        objectTypes: [],
        links: [],
        dataSources: [],
        sourceMappings: [],
        queryPatterns: [],
        sharedProperties: [],
        ontologyGroups: [],
        interfaces: [],
        valueTypes: [],
        ontologyCodeRepositories: []
      };
      groups.set(key, group);
    }
    group.scope = commonProjectionScope(group.scope, scope);
    if (projection.updatedAt.localeCompare(group.updatedAt) > 0) {
      group.updatedAt = projection.updatedAt;
    }
    if (projection.sourceKind === "ontology_object_type") {
      group.objectType ??= scopedPayload(projection.payload, scope);
      continue;
    }
    const payload = scopedPayload(projection.payload, scope);
    if (projection.definitionType === "object_type") group.objectTypes.push(payload);
    if (projection.definitionType === "link") group.links.push(payload);
    if (projection.definitionType === "data_source") group.dataSources.push(payload);
    if (projection.definitionType === "source_mapping") group.sourceMappings.push(payload);
    if (projection.definitionType === "query_pattern") group.queryPatterns.push(payload);
    if (projection.definitionType === "shared_property") group.sharedProperties.push(payload);
    if (projection.definitionType === "group") group.ontologyGroups.push(payload);
    if (projection.definitionType === "interface") group.interfaces.push(payload);
    if (projection.definitionType === "value_type") group.valueTypes.push(payload);
    if (projection.definitionType === "ontology_code_repository") group.ontologyCodeRepositories.push(payload);
  }

  return [...groups.values()]
    .map((group): FoundryConfigDraftRecord | null => {
      if (group.sourceKind === "ontology_object_type" && !group.objectType) return null;
      const payload = group.sourceKind === "ontology_object_type"
        ? group.objectType ?? {}
        : scopedPayload({
            objectTypes: group.objectTypes,
            links: group.links,
            dataSources: group.dataSources,
            sourceMappings: group.sourceMappings,
            queryPatterns: group.queryPatterns,
            sharedProperties: group.sharedProperties,
            groups: group.ontologyGroups,
            interfaces: group.interfaces,
            valueTypes: group.valueTypes,
            ontologyCodeRepositories: group.ontologyCodeRepositories
          }, group.scope);
      return {
        draftId: group.draftId,
        kind: group.sourceKind,
        title: group.title,
        status: "published",
        createdAt: group.publishedAt,
        updatedAt: group.updatedAt,
        createdBy: "foundry-config-projection",
        ...group.scope,
        payload,
        notes: [],
        publishedAt: group.publishedAt,
        publishedBy: "foundry-config-projection",
        publishedVersion: group.publishedVersion
      };
    })
    .filter((record): record is FoundryConfigDraftRecord => Boolean(record))
    .sort((left, right) =>
      (left.publishedAt ?? left.updatedAt).localeCompare(right.publishedAt ?? right.updatedAt)
    );
}

function commonProjectionScope(left: PlatformOntologyDefinitionProjectScope, right: PlatformOntologyDefinitionProjectScope): PlatformOntologyDefinitionProjectScope {
  if (!left.projectId || left.projectId !== right.projectId) return {};
  if (left.resourceId !== right.resourceId || left.resourceType !== right.resourceType) return projectScopeFields({ projectId: left.projectId });
  return projectScopeFields({ projectId: left.projectId, resourceId: left.resourceId, resourceType: left.resourceType,
    resourceName: left.resourceName === right.resourceName ? left.resourceName : undefined });
}

function projectScopeFromProjection(projection: PlatformOntologyDefinitionProjection): PlatformOntologyDefinitionProjectScope {
  return projectScopeFields({
    ...(projection.projectId ? { projectId: projection.projectId } : {}),
    ...(projection.resourceId ? { resourceId: projection.resourceId } : {}),
    ...(projection.resourceType ? { resourceType: projection.resourceType } : {}),
    ...(projection.resourceName ? { resourceName: projection.resourceName } : {}),
    ...(projection.projectBinding ? { projectBinding: projection.projectBinding } : {})
  }, projectScopeFields(projection.payload));
}
