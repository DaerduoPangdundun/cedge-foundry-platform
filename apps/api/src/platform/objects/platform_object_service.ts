import {effectiveOntologyObjectReadRegistry} from "../../ontology/registry/ontology_effective_object_contract.js";
import { ontologySourceDigest } from "../../ontology/sources/ontology_source_errors.js";
import {PlatformObjectTileError} from "./spatial/platform_object_tiles.js";
import {nativeObjectAuthorityAttributes} from "./access/platform_object_authority_attributes.js";
import type {
  PlatformObjectLinkAggregationRequest,
  PlatformObjectLinkTraversalRequest,
  PlatformObjectProviderRegistryResponse,
  PlatformObjectProviderRegistryScope,
  PlatformObjectQueryRequest,
  PlatformObjectRecord,
  PlatformObjectSavedSetMembershipExpression,
  PlatformObjectSavedSetMembershipQueryRequest,
  PlatformObjectSavedSetMembershipRetention,
  PlatformObjectSavedSetMembershipScope,
  PlatformObjectSetAccessRequest,
  PlatformSavedObjectSetRecord,
  PlatformObjectService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformObjectSourceReadMode } from "../../core/runtime/services/platform_runtime_object_services.js";
import {
  objectSetAccessDecision,
  PlatformObjectSetAccessDeniedError
} from "./access/platform_object_set_access.js";
import {
  aggregatePlatformObjectRecords,
  objectRecordVisibleForRequest,
  queryPlatformObjectRecords,
  traversePlatformObjectLinks
} from "./query/platform_object_query.js";
import { aggregatePlatformObjectLinks } from "./query/platform_object_link_aggregation.js";
import { objectLinkTargetResolver } from "./query/platform_object_link_target.js";
import { PlatformObjectIndex } from "./platform_object_index.js";
import type { PlatformCacheService } from "../../core/cache/platform_cache.js";
import {
  InMemorySavedObjectSetStore,
  assertRequiredSavedObjectSetMembership,
  hashObjectSetRequest,
  objectQueryRequestWithAccessScope,
  objectSetSaveRequestWithAccessScope,
  objectSetQuery,
  recordsForSavedObjectSet,
  savedObjectSetRecord,
  savedObjectSetRecordForPage,
  savedObjectSetListResponse,
  savedObjectSetResponse,
  type PlatformSavedObjectSetPage
} from "./sets/platform_object_saved_sets.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { validatePlatformObjectRecordsAgainstOntology } from "./access/platform_object_ontology_validation.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import { parseOntologyProjectDatasetDataSourceId } from "../../ontology/registry/platform_ontology_dataset_sources.js";
import { accessCanUseFullObjectScope } from "./access/platform_object_scope_access.js";
import { platformDatasetKernelReadModelFromObjectProviders } from "#shared/platform-dataset-kernel";
import { buildPlatformObjectChoropleth } from "./spatial/platform_object_choropleth.js";
import type { OntologyObjectTypeDefinition, OntologyRegistryResponse } from "#shared/ontology";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import { membershipSecurityPushdownSafe } from "./access/platform_object_membership_security.js";
import { objectRecordEvidenceForType, objectRecordEvidenceFromAccess } from "./evidence/platform_object_record_evidence.js";
import { objectPersistenceNamespace } from "./index/platform_object_index_helpers.js";
import { readAuthorizedOntologyObjectIndex } from "./index/platform_object_index_lifecycle.js";
import {
  authorizePlatformObjectRecord,
  principalSatisfiesObjectSecurityPolicyRequirements,
  registryForObjectSecurity,
  registryHasActiveObjectPolicies,
  securePlatformObjectHistoryResponse,
  securePlatformObjectQueryResponse,
  securePlatformObjectRecords,
  securePlatformObjectSetHistoryFrameResponse,
  type PlatformObjectSecurityRegistrySource
} from "./access/platform_object_security.js";

const SAVED_OBJECT_SET_LIST_MEMBER_PREVIEW_LIMIT = 100;
const SAVED_OBJECT_SET_LIST_SECURITY_CONCURRENCY = 4;

export class PlatformObjectIndexReadRequiredError extends Error {
  readonly status = 503;
  readonly publicMessage: string;

  constructor(operation: string, detail = "an active Object Index snapshot is unavailable") {
    super(`${operation} requires an authoritative Object Index read: ${detail}.`);
    this.name = "PlatformObjectIndexReadRequiredError";
    this.publicMessage = `${operation} is temporarily unavailable because the governed Object Index cannot safely execute this read.`;
  }
}

export { queryPlatformObjectRecords, traversePlatformObjectLinks } from "./query/platform_object_query.js";

type PlatformObjectRecordPageSource = (
  access?: PlatformObjectSetAccessRequest,
  mode?: PlatformObjectSourceReadMode
) => AsyncIterable<readonly PlatformObjectRecord[]>;
type PlatformObjectRecordSourceFunction = ((
  access?: PlatformObjectSetAccessRequest,
  mode?: PlatformObjectSourceReadMode
) => PlatformObjectRecord[] | Promise<PlatformObjectRecord[]>) & {
  pages?: PlatformObjectRecordPageSource;
};
type PlatformObjectRecordSource =
  | PlatformObjectRecord[]
  | PlatformObjectRecordSourceFunction;
type PlatformObjectProviderRegistrySource =
  | PlatformObjectProviderRegistryResponse
  | ((scope?: PlatformObjectProviderRegistryScope) => PlatformObjectProviderRegistryResponse);

function objectIndexReaderSecurity(objectTypes: OntologyObjectTypeDefinition[], access?: PlatformObjectSetAccessRequest) {
  const recordEvidence = objectRecordEvidenceFromAccess(access);
  return {
    kind: "object_security" as const,
    objectTypes,
    principal: access?.principal ?? {},
    ...(recordEvidence ? { recordEvidence } : {}),
    ...(access?.datasourceAccess ? { datasourceAccess: access.datasourceAccess } : {})
  };
}

export function createStaticObjectService(
  records: PlatformObjectRecordSource,
  providerRegistry?: PlatformObjectProviderRegistrySource,
  securityRegistry?: PlatformObjectSecurityRegistrySource
): PlatformObjectService {
  const getRecords = (access?: PlatformObjectSetAccessRequest) => resolveObjectRecords(records, access);
  const authorizedRecords = async (access?: PlatformObjectSetAccessRequest) => securePlatformObjectRecords(
    await getRecords(access),
    registryForObjectSecurity(securityRegistry, access),
    access
  );
  const savedObjectSets = new InMemorySavedObjectSetStore(authorizedRecords);
  const assertMembership = (scopes: PlatformObjectSavedSetMembershipScope[], target: string | undefined,
    identity: PlatformObjectSavedSetMembershipQueryRequest["targetIdentity"], access?: PlatformObjectSetAccessRequest) => {
    if (!membershipSecurityPushdownSafe(scopes, target, identity, registryForObjectSecurity(securityRegistry, access), access,
      () => true, object => protectedPropertiesUnsafeForPushdown(object, access?.principal)))
      throw new PlatformObjectIndexReadRequiredError("Saved ObjectSet membership", "the membership graph or predicate fields cannot be authorized");
  };
  const query: PlatformObjectService["query"] = async (request, access, options) =>
    queryPlatformObjectRecords(
      await authorizedRecords(access),
      objectQueryRequestWithAccessScope(request, access),
      options?.maximumResponseRecords
    );
  const aggregate: NonNullable<PlatformObjectService["aggregate"]> = async (request, access) =>
    aggregatePlatformObjectRecords(
      await authorizedRecords(access),
      { ...request, ...objectQueryRequestWithAccessScope(request, access) }
    );
  const aggregateBySavedObjectSetMembership: NonNullable<
    PlatformObjectService["aggregateBySavedObjectSetMembership"]
  > = async (request, access) => {
    assertMembership(savedSetMembershipScopes(request.membership), request.aggregation.objectTypeId, request.targetIdentity, access);
    const authorized = await authorizedRecords(access);
    const savedById = new Map<string, PlatformSavedObjectSetRecord>();
    for (const scope of savedSetMembershipScopes(request.membership)) {
      const resolved = await savedObjectSets.resolveMembers(scope.sourceObjectSetId, access);
      if (!resolved) throw new Error(`Saved ObjectSet '${scope.sourceObjectSetId}' was not found.`);
      savedById.set(scope.sourceObjectSetId, resolved.objectSet);
    }
    return aggregatePlatformObjectRecords(
      recordsBySavedObjectSetMembershipExpression(authorized, savedById, {
        membership: request.membership,
        targetIdentity: request.targetIdentity,
        query: request.aggregation,
      }),
      { ...request.aggregation, ...objectQueryRequestWithAccessScope(request.aggregation, access) }
    );
  };
  const queryBySavedObjectSetMembership: NonNullable<
    PlatformObjectService["queryBySavedObjectSetMembership"]
  > = async (request, access, options) => {
    assertMembership(savedSetMembershipScopes(request.membership), request.query.objectTypeId, request.targetIdentity, access);
    const authorized = await authorizedRecords(access);
    const savedById = new Map<string, PlatformSavedObjectSetRecord>();
    for (const scope of savedSetMembershipScopes(request.membership)) {
      const resolved = await savedObjectSets.resolveMembers(scope.sourceObjectSetId, access);
      if (!resolved) throw new Error(`Saved ObjectSet '${scope.sourceObjectSetId}' was not found.`);
      savedById.set(scope.sourceObjectSetId, resolved.objectSet);
    }
    return queryPlatformObjectRecords(
      recordsBySavedObjectSetMembershipExpression(authorized, savedById, request),
      objectQueryRequestWithAccessScope(request.query, access),
      options?.maximumResponseRecords
    );
  };
  return {
    query,
    aggregate,
    aggregateBySavedObjectSetMembership,
    queryBySavedObjectSetMembership,
    aggregateLinks: async (request, access) => {
      const scopedRequest = linkAggregationRequestWithAccessScope(request, access);
      return aggregatePlatformObjectLinks(
        scopedObjectRecordsForLookup(await authorizedRecords(access), scopedRequest),
        scopedRequest
      );
    },
    choropleth: async (request, access) =>
      buildPlatformObjectChoropleth(request, access, { query, aggregate }),
    objectSet: async (request, access) => objectSetQuery(await authorizedRecords(access), objectQueryRequestWithAccessScope(request, access)),
    saveObjectSet: async (request, access) => savedObjectSets.save(request, access),
    listSavedObjectSets: async (limit, access) => savedObjectSets.list(limit, access),
    getSavedObjectSet: async (objectSetId, access, options) => savedObjectSets.get(objectSetId, access, options),
    deleteSavedObjectSet: async (objectSetId, request, access) => savedObjectSets.delete(objectSetId, request, access),
    listObjectSetPolicies: async (access) => savedObjectSets.policies(access),
    saveObjectSetPolicy: async (request, access) => savedObjectSets.savePolicy(request, access),
    traverse: async (request, access) => {
      const scopedRequest = traversalRequestWithAccessScope(request, access);
      const sourceRecords = scopedObjectRecordsForLookup(await getRecords(access), scopedRequest);
      const registry = registryForObjectSecurity(securityRegistry, access);
      const providers = providerRegistry ? providerRegistryForScope(providerRegistry, scopedRequest, access) : undefined;
      // A row removed by security must not cause a legacy link to bind to a different type.
      const targetType = objectLinkTargetResolver(sourceRecords, providers, registry?.links);
      const result = traversePlatformObjectLinks(securePlatformObjectRecords(sourceRecords, registry, access), scopedRequest, targetType);
      if (!access?.datasourceAccess && !registryHasActiveObjectPolicies(registry)) return result;
      return {
        ...result,
        source: result.source ? { ...result.source, links: undefined } : null,
        objectIds: result.records.map(record => record.objectId),
        missingObjectIds: []
      };
    },
    search: async (query, limit, access) =>
      queryPlatformObjectRecords(await authorizedRecords(access), objectQueryRequestWithAccessScope({ query, limit }, access)),
    get: async (objectTypeId, objectId, access, scope) =>
      scopedObjectRecordsForLookup(await authorizedRecords(access), objectQueryRequestWithAccessScope({ objectTypeId, ...scope }, access))
        .find((record) => record.objectTypeId === objectTypeId && record.objectId === objectId) ?? null,
    explainSecurity: async (objectTypeId, objectId, access, scope) => {
      const record = scopedObjectRecordsForLookup(
        await getRecords(access),
        objectQueryRequestWithAccessScope({ objectTypeId, ...scope }, access)
      ).find((candidate) => candidate.objectTypeId === objectTypeId && candidate.objectId === objectId);
      return record
        ? objectSecurityExplainResponse(record, registryForObjectSecurity(securityRegistry, access), access)
        : null;
    },
    ...(providerRegistry ? {
      providers: async (scope?: PlatformObjectProviderRegistryScope, access?: PlatformObjectSetAccessRequest) =>
        providerRegistryForScope(providerRegistry, scope, access)
    } : {}),
    validateOntologyProviders: async (ontology, scope) =>
      validatePlatformObjectRecordsAgainstOntology(
        [],
        ontology,
        scopedProviderRegistrySnapshot(providerRegistry, scope)
      ),
    validateOntology: async (ontology) =>
      validatePlatformObjectRecordsAgainstOntology(await getRecords(), ontology, providerRegistrySnapshot(providerRegistry))
  };
}

export function createIndexedObjectService(
  records: PlatformObjectRecordSource,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  providerRegistry?: PlatformObjectProviderRegistrySource,
  tenant: PlatformTenantScope = {},
  cache?: PlatformCacheService,
  securityRegistry?: PlatformObjectSecurityRegistrySource
): PlatformObjectService {
  if (!persistence) return createStaticObjectService(records, providerRegistry, securityRegistry);
  const getRecords = (access?: PlatformObjectSetAccessRequest, mode?: PlatformObjectSourceReadMode) =>
    resolveObjectRecords(records, access, mode);
  const index = new PlatformObjectIndex(
    getRecords,
    storage,
    persistence,
    (scope) => providerRegistrySnapshot(providerRegistry, scope),
    tenant,
    cache,
    typeof records === "function" ? records.pages : undefined
  );
  const objectSecurityRegistry = (access?: PlatformObjectSetAccessRequest, objectTypeId?: string) =>
    registryForObjectSecurity(securityRegistry, access, objectTypeId ? [objectTypeId] : undefined);
  const membershipSecurityRegistry = (scopes: ReturnType<typeof savedSetMembershipScopes>, target: string, access?: PlatformObjectSetAccessRequest) =>
    registryForObjectSecurity(securityRegistry, access, [target, ...scopes.flatMap(scope => [scope.sourceObjectTypeId,
      ...scope.traversal.flatMap(step => [step.sourceObjectTypeId, step.targetObjectTypeId]),
      ...(scope.retention ? "logObjectTypeId" in scope.retention
        ? [scope.retention.processObjectTypeId, scope.retention.logObjectTypeId] : [scope.retention.objectTypeId] : [])])]);
  const activeObjectPolicies = (objectTypeId: string | undefined, access?: PlatformObjectSetAccessRequest) =>
    registryHasActiveObjectPolicies(objectSecurityRegistry(access, objectTypeId), objectTypeId);
  const securityPushdown = (objectTypeId: string | undefined, access?: PlatformObjectSetAccessRequest,
    registry = registryForObjectSecurity(securityRegistry, access, objectTypeId ? [objectTypeId] : undefined)) => {
    if (!registry) {
      return {
        kind: "object_security_disabled" as const,
        reason: "registry_not_configured" as const
      };
    }
    const selected = effectiveOntologyObjectReadRegistry(registry, access, undefined, objectTypeId ? {objectTypeIds: [objectTypeId]} : {});
    return objectIndexReaderSecurity(selected.objectTypes, access);
  };
  const canPushSecurity = (request: PlatformObjectQueryRequest, access?: PlatformObjectSetAccessRequest) => {
    if (!index.supportsObjectSecurityPushdown()) return false;
    const objectTypes = objectSecurityRegistry(access, request.objectTypeId)?.objectTypes ?? [];
    return objectTypes.every(objectType => {
      if (request.objectTypeId && objectType.id !== request.objectTypeId || !objectType.security) return true;
      if (objectType.security.inheritance === "datasource") return Boolean(access?.datasourceAccess)
        && !filterExpressionTouchesProtectedData(request.filterExpression, new Set());
      if (objectType.security.inheritance !== "override") return false;
      if (filterExpressionTouchesProtectedData(request.filterExpression, new Set())) return false;
      const protectedProperties = protectedPropertiesUnsafeForPushdown(objectType, access?.principal);
      return !protectedProperties.size || (!request.query?.trim()
        && !Object.keys(request.filters ?? {}).some(propertyId => protectedProperties.has(propertyId))
        && !filterExpressionTouchesProtectedData(request.filterExpression, protectedProperties));
    });
  };
  const requireSecurityPushdown = (
    safe: boolean,
    operation: string,
    detail = "the active object-security policy cannot be represented by the server-owned index predicate"
  ) => {
    if (!safe) throw new PlatformObjectIndexReadRequiredError(operation, detail);
  };
  const savedObjectSetReadSecurity = (saved: PlatformSavedObjectSetRecord, access?: PlatformObjectSetAccessRequest) => {
    const objectTypeId = saved.objectTypeId ?? saved.query.objectTypeId;
    const pushdown = securityPushdown(objectTypeId, access);
    if (activeObjectPolicies(objectTypeId, access)) {
      requireSecurityPushdown(
        !saved.derivation && canPushSecurity(saved.query, access) && index.supportsObjectSecurityPushdown(),
        "Saved ObjectSet read"
      );
    }
    return {
      security: pushdown,
      ...(saved.derivation ? { securityForSourceType: (sourceTypeId: string) => securityPushdown(sourceTypeId, access) } : {})
    };
  };
  const requireIndexedRead = <T>(value: T | null | undefined, operation: string): T => {
    if (value == null) throw new PlatformObjectIndexReadRequiredError(operation);
    return value;
  };
  const materializeObjectSet = async (
    request: Parameters<PlatformObjectService["objectSet"]>[0],
    access?: PlatformObjectSetAccessRequest
  ) => {
    const scopedRequest = securityScopedObjectSetRequest(
      objectQueryRequestWithAccessScope(request, access),
      objectSecurityRegistry(access,request.objectTypeId),
      access
    );
    const policyActive = activeObjectPolicies(scopedRequest.objectTypeId, access);
    if (policyActive) {
      requireSecurityPushdown(canPushSecurity(scopedRequest, access), "ObjectSet query");
    }
    const indexed = requireIndexedRead(await index.queryIndexedObjectSet(
      scopedRequest,
      access,
      securityPushdown(scopedRequest.objectTypeId, access)
    ), "ObjectSet query");
    const records = securePlatformObjectRecords(
      indexed.records,
      objectSecurityRegistry(access),
      access,
      indexed.generatedAt
    );
    if (records.length !== indexed.records.length) {
      throw new PlatformObjectIndexReadRequiredError(
        "ObjectSet query",
        "the indexed security result did not match server authorization"
      );
    }
    const secured = { ...indexed, records };
    await index.upsertObjectSet(scopedRequest, secured, {
      indexedMembership: true,
      security: securityPushdown(scopedRequest.objectTypeId, access)
    }, access);
    return secured;
  };
  const query: PlatformObjectService["query"] = async (request, access, options) => {
    const scopedRequest = objectQueryRequestWithAccessScope(request, access);
    if (activeObjectPolicies(scopedRequest.objectTypeId, access)) {
      requireSecurityPushdown(canPushSecurity(scopedRequest, access), "Object query");
    }
    const indexed = requireIndexedRead(await index.queryIndexedObjects(
      scopedRequest,
      access,
      options?.maximumResponseRecords,
      securityPushdown(scopedRequest.objectTypeId, access)
    ), "Object query");
    return securePlatformObjectQueryResponse(indexed, objectSecurityRegistry(access), access);
  };
  const aggregate: NonNullable<PlatformObjectService["aggregate"]> = async (request, access) => {
    const scopedRequest = { ...request, ...objectQueryRequestWithAccessScope(request, access) };
    const policyActive = activeObjectPolicies(scopedRequest.objectTypeId, access);
    const aggregationObjectType = objectSecurityRegistry(access, scopedRequest.objectTypeId)?.objectTypes.find((candidate) =>
      candidate.id === scopedRequest.objectTypeId
    );
    const protectedProperties = protectedPropertiesUnsafeForPushdown(aggregationObjectType, access?.principal);
    const aggregationProperties = [
      scopedRequest.groupBy?.propertyId,
      scopedRequest.segmentBy?.propertyId,
      scopedRequest.metric.propertyId
    ].filter((propertyId): propertyId is string => Boolean(propertyId));
    const pushdownSafe = canPushSecurity({
      objectTypeId: scopedRequest.objectTypeId,
      query: scopedRequest.query,
      filterExpression: scopedRequest.filterExpression
    }, access) && !aggregationProperties.some((propertyId) => protectedProperties.has(propertyId));
    if (policyActive) requireSecurityPushdown(pushdownSafe, "Object aggregation");
    return requireIndexedRead(await index.aggregateIndexedObjects(
      scopedRequest,
      securityPushdown(scopedRequest.objectTypeId, access),
      access
    ), "Object aggregation");
  };
  const readOntologyIndexCounts: NonNullable<PlatformObjectService["readOntologyIndexCounts"]> = async (request, access) => {
    if (!access.principal?.id || access.mode !== "read" || !access.organizationId || !access.spaceId) {
      return { state: { status: "unavailable" } };
    }
    const registry = objectSecurityRegistry(access);
    if (!registry?.ok) return { state: { status: "unavailable" } };
    const inventory = effectiveOntologyObjectReadRegistry(registry, access, undefined, {
      inventory: true, objectTypeIds: request.objectTypeIds
    });
    const contracts = new Map<string, OntologyObjectTypeDefinition | null>();
    for (const type of inventory.objectTypes) {
      const previous = contracts.get(type.id);
      if (previous === undefined) contracts.set(type.id, type);
      else if (previous && ontologySourceDigest(previous) !== ontologySourceDigest(type)) contracts.set(type.id, null);
    }
    const evidence = objectRecordEvidenceFromAccess(access);
    const types = [...contracts.values()].filter((type): type is OntologyObjectTypeDefinition => Boolean(type
      && (type.security?.inheritance !== "datasource" || access.datasourceAccess)
      && (!type.security?.sourceEvidence || objectRecordEvidenceForType(type, access.principal, evidence))));
    const scope = objectQueryRequestWithAccessScope({}, access);
    const result = await readAuthorizedOntologyObjectIndex(persistence, {
      namespace: objectPersistenceNamespace(storage),
      options: {
        organizationId: access.organizationId, spaceId: access.spaceId,
        projectId: scope.projectId, resourceId: scope.resourceId, scope: scope.scope
      },
      expectedActiveOntologyVersionId: request.expectedActiveOntologyVersionId,
      security: objectIndexReaderSecurity(types, access)
    });
    if (!result.objectTypes) return result;
    const counts = result.objectTypes;
    return { ...result, objectTypes: Object.fromEntries(types.map(({ id }) => [id, Object.hasOwn(counts, id) ? counts[id]! : 0])) };
  };
  const aggregateBySavedObjectSetMembership: NonNullable<
    PlatformObjectService["aggregateBySavedObjectSetMembership"]
  > = async (request, access) => {
    const policies = await index.listObjectSetPolicyRecords(access);
    const scopes = savedSetMembershipScopes(request.membership);
    for (const scope of scopes) {
      const saved = await index.getSavedObjectSet(scope.sourceObjectSetId, access);
      if (!saved) throw new Error(`Saved ObjectSet '${scope.sourceObjectSetId}' was not found.`);
      const decision = objectSetAccessDecision(saved, access, "read", policies);
      if (!decision.ok) throw new PlatformObjectSetAccessDeniedError(decision);
      assertSavedSetMembershipSource(saved, scope);
      if (activeObjectPolicies(scope.sourceObjectTypeId, access)) {
        requireSecurityPushdown(canPushSecurity(saved.query, access), "Saved ObjectSet membership source query");
      }
    }

    const aggregation = {
      ...request.aggregation,
      ...objectQueryRequestWithAccessScope(request.aggregation, access)
    };
    const governedRequest = { ...request, aggregation };
    const targetPolicyActive = activeObjectPolicies(aggregation.objectTypeId, access);
    const targetDefinition = objectSecurityRegistry(access)?.objectTypes.find((candidate) =>
      candidate.id === aggregation.objectTypeId
    );
    const protectedProperties = protectedPropertiesUnsafeForPushdown(targetDefinition, access?.principal);
    const aggregationProperties = [
      aggregation.groupBy?.propertyId,
      aggregation.segmentBy?.propertyId,
      aggregation.metric.propertyId,
      request.targetIdentity.kind === "property" ? request.targetIdentity.propertyId : undefined
    ].filter((propertyId): propertyId is string => Boolean(propertyId));
    const targetPushdownSafe = canPushSecurity({
      objectTypeId: aggregation.objectTypeId,
      query: aggregation.query,
      filterExpression: aggregation.filterExpression
    }, access) && !aggregationProperties.some((propertyId) => protectedProperties.has(propertyId));
    requireSecurityPushdown(
      membershipSecurityPushdownSafe(scopes, aggregation.objectTypeId, request.targetIdentity,
        objectSecurityRegistry(access), access, query => canPushSecurity(query, access),
        object => protectedPropertiesUnsafeForPushdown(object, access?.principal)),
      "Saved ObjectSet membership aggregation",
      "the membership graph, filter fields or complete log visibility cannot be authorized"
    );
    if (targetPolicyActive) {
      requireSecurityPushdown(targetPushdownSafe, "Saved ObjectSet membership aggregation");
    }
    return requireIndexedRead(await index.aggregateIndexedObjectsBySavedSetMembership(
      governedRequest,
      securityPushdown(undefined, access, membershipSecurityRegistry(scopes, aggregation.objectTypeId, access)),
      access
    ), "Saved ObjectSet membership aggregation");
  };
  const queryBySavedObjectSetMembership: NonNullable<
    PlatformObjectService["queryBySavedObjectSetMembership"]
  > = async (request, access, options) => {
    const policies = await index.listObjectSetPolicyRecords(access);
    const scopes = savedSetMembershipScopes(request.membership);
    for (const scope of scopes) {
      const saved = await index.getSavedObjectSet(scope.sourceObjectSetId, access);
      if (!saved) throw new Error(`Saved ObjectSet '${scope.sourceObjectSetId}' was not found.`);
      const decision = objectSetAccessDecision(saved, access, "read", policies);
      if (!decision.ok) throw new PlatformObjectSetAccessDeniedError(decision);
      assertSavedSetMembershipSource(saved, scope);
      if (activeObjectPolicies(scope.sourceObjectTypeId, access)) {
        requireSecurityPushdown(canPushSecurity(saved.query, access), "Saved ObjectSet membership source query");
      }
    }

    const query = objectQueryRequestWithAccessScope(request.query, access) as typeof request.query;
    const governedRequest = { ...request, query };
    const targetPolicyActive = activeObjectPolicies(query.objectTypeId, access);
    const targetDefinition = objectSecurityRegistry(access)?.objectTypes.find((candidate) =>
      candidate.id === query.objectTypeId
    );
    const protectedProperties = protectedPropertiesUnsafeForPushdown(targetDefinition, access?.principal);
    const targetIdentityProtected = request.targetIdentity.kind === "property"
      && protectedProperties.has(request.targetIdentity.propertyId);
    const targetPushdownSafe = canPushSecurity(query, access) && !targetIdentityProtected;
    requireSecurityPushdown(
      membershipSecurityPushdownSafe(scopes, query.objectTypeId, request.targetIdentity,
        objectSecurityRegistry(access), access, query => canPushSecurity(query, access),
        object => protectedPropertiesUnsafeForPushdown(object, access?.principal)),
      "Saved ObjectSet membership query",
      "the membership graph, filter fields or complete log visibility cannot be authorized"
    );
    if (targetPolicyActive) {
      requireSecurityPushdown(targetPushdownSafe, "Saved ObjectSet membership query");
    }
    const indexed = requireIndexedRead(await index.queryIndexedObjectsBySavedSetMembership(
      governedRequest,
      access,
      options?.maximumResponseRecords,
      securityPushdown(undefined, access, membershipSecurityRegistry(scopes, query.objectTypeId, access))
    ), "Saved ObjectSet membership query");
    return securePlatformObjectQueryResponse(indexed, objectSecurityRegistry(access), access);
  };
  const planSavedObjectSetInstallation: NonNullable<PlatformObjectService["planSavedObjectSetInstallation"]> = async (
    rawRequest,
    access
  ) => {
    if (rawRequest.derivation) {
      throw new Error("Atomic Saved ObjectSet installation requires a direct declarative query.");
    }
    const scopedSaveRequest = objectSetSaveRequestWithAccessScope(rawRequest, access);
    const request = {
      ...scopedSaveRequest,
      query: securityScopedObjectSetRequest(
        scopedSaveRequest.query,
        objectSecurityRegistry(access),
        access
      )
    };
    const policyActive = activeObjectPolicies(request.query.objectTypeId, access);
    if (policyActive && !canPushSecurity(request.query, access)) {
      throw new Error(
        "Atomic Saved ObjectSet installation requires an object-security policy that supports server-side pushdown."
      );
    }
    const security = securityPushdown(request.query.objectTypeId, access);
    const indexedCandidate = await index.queryIndexedObjectSet(
      request.query,
      access,
      security
    );
    if (!indexedCandidate) {
      throw new Error("Atomic Saved ObjectSet installation requires the governed Object Index active view.");
    }
    const records = securePlatformObjectRecords(
      indexedCandidate.records,
      objectSecurityRegistry(access),
      access,
      indexedCandidate.generatedAt
    );
    if (records.length !== indexedCandidate.records.length) {
      throw new Error("Atomic Saved ObjectSet installation could not prove complete object-security pushdown.");
    }
    const objectSet = { ...indexedCandidate, records };
    assertRequiredSavedObjectSetMembership(request, objectSet.total);
    const candidate = savedObjectSetRecord(request, objectSet);
    const existing = await index.getSavedObjectSet(candidate.objectSetId, access);
    const saved = savedObjectSetRecord(request, objectSet, existing ?? undefined);
    const decision = objectSetAccessDecision(
      saved,
      access,
      "write",
      await index.listObjectSetPolicyRecords(access)
    );
    if (!decision.ok) throw new PlatformObjectSetAccessDeniedError(decision);
    return {
      objectSet: savedObjectSetResponse(saved, records, decision),
      operations: index.savedObjectSetUpsertOperations(
        saved,
        decision,
        { indexedMembershipQuery: request.query, security },
        access
      )
    };
  };
  return {
    query,
    aggregate,
    readOntologyIndexCounts,
    aggregateBySavedObjectSetMembership,
    queryBySavedObjectSetMembership,
    aggregateLinks: async (request, access) => {
      const scopedRequest = linkAggregationRequestWithAccessScope(request, access);
      const sourcePolicyActive = activeObjectPolicies(scopedRequest.objectTypeId, access);
      const linkedPolicyActive = activeObjectPolicies(scopedRequest.linkedObjectTypeId, access);
      const sourceSecurity = securityPushdown(scopedRequest.objectTypeId, access);
      const linkedSecurity = securityPushdown(scopedRequest.linkedObjectTypeId, access);
      const sourcePushdownSafe = !sourcePolicyActive || (
        Boolean(sourceSecurity)
        && canPushSecurity({ objectTypeId: scopedRequest.objectTypeId }, access)
      );
      const linkedPushdownSafe = !linkedPolicyActive || (
        Boolean(linkedSecurity)
        && canPushSecurity({
          objectTypeId: scopedRequest.linkedObjectTypeId,
          filterExpression: scopedRequest.filterExpression
        }, access)
      );
      if (sourcePolicyActive || linkedPolicyActive) {
        requireSecurityPushdown(
          index.supportsObjectSecurityPushdown() && sourcePushdownSafe && linkedPushdownSafe,
          "Object link aggregation"
        );
      }
      return requireIndexedRead(await index.aggregateIndexedLinks(scopedRequest, {
        sourceSecurity,
        linkedSecurity
      }, access), "Object link aggregation");
    },
    choropleth: async (request, access) =>
      buildPlatformObjectChoropleth(request, access, { query, aggregate }),
    objectSet: materializeObjectSet,
    objectTileProvider: async (request, access) => {
      const objectSet = await materializeObjectSet({
        ...request.query,
        limit: 1,
        objectIdsLimit: 1,
        objectIdsCursor: undefined
      }, access);
      return index.objectTileProvider(
        objectSet.objectSetId,
        request.bindingIds,
        access,
        objectSecurityContextDigest(request.query.objectTypeId, objectSecurityRegistry(access,request.query.objectTypeId), access),
        securityPushdown(request.query.objectTypeId, access)
      );
    },
    readExistingObjectTileProvider:async(request,access,options)=>index.readExistingObjectTileProvider(request,access,
      objectTypeId=>objectSecurityContextDigest(objectTypeId,objectSecurityRegistry(access,objectTypeId),access),
      objectTypeId=>securityPushdown(objectTypeId,access),options),
    readExistingObjectTileSnapshotWitness:async(request,access,options)=>index.readExistingObjectTileSnapshotWitness(request,access,
      objectTypeId=>objectSecurityContextDigest(objectTypeId,objectSecurityRegistry(access,objectTypeId),access),
      objectTypeId=>securityPushdown(objectTypeId,access),options),
    objectTile: async (request, access,options) => index.objectTile(
      request,
      access,
      (objectTypeId) => objectSecurityContextDigest(objectTypeId, objectSecurityRegistry(access,objectTypeId), access),options,
      objectTypeId=>securityPushdown(objectTypeId,access),objectTypeId=>{
        const type=objectSecurityRegistry(access,objectTypeId)?.objectTypes.find(candidate=>candidate.id===objectTypeId);
        if(!type)throw new PlatformObjectTileError("Native binary tile fields require an authorized native projection owner",403);
        const hidden=protectedPropertiesUnsafeForPushdown(type,access?.principal);
        for(const bindingId of request.bindingIds){
          const point=type.spatial?.pointBindings?.find(binding=>binding.bindingId===bindingId),shape=type.spatial?.shapeBindings?.find(binding=>binding.bindingId===bindingId);
          if(point&&(hidden.has(point.longitudePropertyId)||hidden.has(point.latitudePropertyId))||shape&&hidden.has(shape.propertyId))
            throw new PlatformObjectTileError("Native tile geometry references a hidden current property",403);
        }
        if(hidden.has(type.displayField))hidden.add("displayName");
        return hidden;
      }
    ),
    saveObjectSet: async (rawRequest, access) => {
      const scopedSaveRequest = objectSetSaveRequestWithAccessScope(rawRequest, access);
      const request = {
        ...scopedSaveRequest,
        query: securityScopedObjectSetRequest(scopedSaveRequest.query, objectSecurityRegistry(access), access)
      };
      if (request.derivation) {
        await validateDerivedObjectSetRequest(index, request, access);
      }
      const policyActive = activeObjectPolicies(request.query.objectTypeId, access);
      if (policyActive) {
        requireSecurityPushdown(canPushSecurity(request.query, access), "Saved ObjectSet creation");
      }
      const indexedCandidate = request.derivation
        ? null
        : requireIndexedRead(await index.queryIndexedObjectSet(
            request.query,
            access,
            securityPushdown(request.query.objectTypeId, access)
          ), "Saved ObjectSet creation");
      const indexedRecords = indexedCandidate
        ? securePlatformObjectRecords(
            indexedCandidate.records,
            objectSecurityRegistry(access),
            access,
            indexedCandidate.generatedAt
          )
        : [];
      if (indexedCandidate && indexedRecords.length !== indexedCandidate.records.length) {
        throw new PlatformObjectIndexReadRequiredError(
          "Saved ObjectSet creation",
          "the indexed security result did not match server authorization"
        );
      }
      const indexed = indexedCandidate ? { ...indexedCandidate, records: indexedRecords } : null;
      const objectSet = request.derivation
        ? objectSetQuery([], request.query)
        : requireIndexedRead(indexed, "Saved ObjectSet creation");
      if (!request.derivation) {
        assertRequiredSavedObjectSetMembership(request, objectSet.total);
        await index.upsertObjectSet(request.query, objectSet, {
          indexedMembership: Boolean(indexed),
          security: securityPushdown(request.query.objectTypeId, access)
        }, access);
      }
      const candidate = savedObjectSetRecord(request, objectSet);
      const existing = await index.getSavedObjectSet(candidate.objectSetId, access);
      const saved = savedObjectSetRecord(request, objectSet, existing ?? undefined);
      const decision = objectSetAccessDecision(saved, access, "write", await index.listObjectSetPolicyRecords(access));
      if (!decision.ok) throw new PlatformObjectSetAccessDeniedError(decision);
      if (request.derivation) {
        const page = await index.recordsForSavedObjectSet(saved, access, {
          objectIdsLimit: request.query.objectIdsLimit,
          objectIdsCursor: request.query.objectIdsCursor,
          security: securityPushdown(request.query.objectTypeId, access),
          securityForSourceType: (objectTypeId) => securityPushdown(objectTypeId, access)
        });
        if (!page) throw new PlatformObjectSetDerivationError("Derived ObjectSet could not be resolved from the active Object Index snapshot.");
        const securedPage = secureSavedObjectSetPage(page, objectSecurityRegistry(access), access);
        assertRequiredSavedObjectSetMembership(request, securedPage.total);
        const resolved = savedObjectSetRecordForPage(saved, securedPage);
        await index.upsertSavedObjectSet(resolved, decision, {}, access);
        const persisted = await index.getSavedObjectSet(resolved.objectSetId, access) ?? resolved;
        return savedObjectSetResponse(persisted, securedPage.records, decision);
      }
      await index.upsertSavedObjectSet(
        saved,
        decision,
        indexed ? {
          indexedMembershipQuery: request.query,
          security: securityPushdown(request.query.objectTypeId, access)
        } : {},
        access
      );
      const persisted = await index.getSavedObjectSet(saved.objectSetId, access) ?? saved;
      return savedObjectSetResponse(persisted, objectSet.records, decision);
    },
    planSavedObjectSetInstallation,
    listSavedObjectSets: async (limit, access) => {
      const listed = await index.listSavedObjectSets(limit, access);
      const securedSets = listed.objectSets.filter((saved) =>
        activeObjectPolicies(saved.objectTypeId ?? saved.query.objectTypeId, access)
      );
      if (!securedSets.length) return listed;
      const securedById = new Map<string, PlatformSavedObjectSetRecord>();
      const indexedCandidates = securedSets.map((saved) => {
        const pushdown = securityPushdown(saved.objectTypeId ?? saved.query.objectTypeId, access);
        requireSecurityPushdown(
          index.supportsObjectSecurityPushdown()
          && !saved.derivation
          && canPushSecurity(saved.query, access)
          && Boolean(pushdown),
          "Saved ObjectSet listing"
        );
        return { saved, pushdown: pushdown! };
      });
      const indexedResults = await mapWithConcurrency(
        indexedCandidates,
        SAVED_OBJECT_SET_LIST_SECURITY_CONCURRENCY,
        async ({ saved, pushdown }) => {
          const page = requireIndexedRead(await index.recordsForSavedObjectSet(saved, access, {
            objectIdsLimit: SAVED_OBJECT_SET_LIST_MEMBER_PREVIEW_LIMIT,
            security: pushdown
          }), "Saved ObjectSet listing");
          return [saved.objectSetId, savedObjectSetRecordForPage(
            saved,
            secureSavedObjectSetPage(page, objectSecurityRegistry(access), access)
          )] as const;
        }
      );
      for (const result of indexedResults) {
        securedById.set(result[0], result[1]);
      }
      const objectSets = listed.objectSets.map((saved) => securedById.get(saved.objectSetId) ?? saved);
      return savedObjectSetListResponse(objectSets, listed.access);
    },
    deleteSavedObjectSet: async (objectSetId, request, access) => index.deleteSavedObjectSet(
      objectSetId, request, access, (saved) => savedObjectSetReadSecurity(saved, access)
    ),
    listObjectSetPolicies: async (access) => index.listObjectSetPolicies(access),
    saveObjectSetPolicy: async (request, access) => index.upsertObjectSetPolicy(request, access),
    getSavedObjectSet: async (objectSetId, access, options) => {
      const saved = await index.getSavedObjectSet(objectSetId, access);
      if (!saved) return null;
      const decision = objectSetAccessDecision(saved, access, "read", await index.listObjectSetPolicyRecords(access));
      if (!decision.ok) return savedObjectSetResponse(saved, [], decision);
      const indexedRecords = requireIndexedRead(await index.recordsForSavedObjectSet(saved, access, {
        ...options,
        ...savedObjectSetReadSecurity(saved, access)
      }), "Saved ObjectSet read");
      const securedPage = secureSavedObjectSetPage(indexedRecords, objectSecurityRegistry(access), access);
      return savedObjectSetResponse(
        savedObjectSetRecordForPage(saved, securedPage),
        securedPage.records,
        decision
      );
    },
    traverse: async (request, access) => {
      const scopedRequest = traversalRequestWithAccessScope(request, access);
      const inventory = objectSecurityRegistry(access);
      const endpoints = new Set([scopedRequest.objectTypeId]);
      let declared = false;
      for (const link of inventory?.links ?? []) {
        if (scopedRequest.linkTypeId && link.id !== scopedRequest.linkTypeId) continue;
        if (link.from !== scopedRequest.objectTypeId && link.to !== scopedRequest.objectTypeId) continue;
        declared = true; endpoints.add(link.from); endpoints.add(link.to);
      }
      const securityRegistrySnapshot = declared ? registryForObjectSecurity(securityRegistry, access, [...endpoints]) : inventory;
      const indexed = await index.traverseIndexedLinks(
        scopedRequest,
        {
          sourceSecurity: securityPushdown(scopedRequest.objectTypeId, access, securityRegistrySnapshot),
          linkedSecurity: securityPushdown(undefined, access, securityRegistrySnapshot)
        },
        access,
        (record) => {
          if (!securityRegistrySnapshot) return record;
          const definition = securityRegistrySnapshot.objectTypes.find((objectType) => objectType.id === record.objectTypeId);
          return authorizePlatformObjectRecord(record, definition, access).record ?? null;
        }
      );
      return requireIndexedRead(indexed, "Object link traversal");
    },
    search: async (searchText, limit, access) => query({ query: searchText, limit }, access),
    get: async (objectTypeId, objectId, access, scope) => {
      const indexed = await index.getIndexedObject(
        objectTypeId,
        objectId,
        securityPushdown(objectTypeId, access),
        access,
        scope
      );
      const record = indexed === undefined
        ? requireIndexedRead(indexed, "Object read")
        : indexed;
      if (!record) return null;
      const securityRegistrySnapshot = objectSecurityRegistry(access);
      if (!securityRegistrySnapshot) return record;
      const definition = securityRegistrySnapshot.objectTypes.find((objectType) => objectType.id === objectTypeId);
      return authorizePlatformObjectRecord(record, definition, access).record ?? null;
    },
    explainSecurity: async (objectTypeId, objectId, access, scope) => {
      const indexed = await index.getIndexedObject(
        objectTypeId,
        objectId,
        securityPushdown(objectTypeId, access),
        access,
        scope
      );
      const record = indexed === undefined
        ? requireIndexedRead(indexed, "Object security explanation")
        : indexed;
      return record
        ? objectSecurityExplainResponse(record, objectSecurityRegistry(access), access)
        : null;
    },
    history: async (objectTypeId, objectId, options, access, scope) => {
      const response = await index.objectHistory(
        objectTypeId,
        objectId,
        options ?? {},
        securityPushdown(objectTypeId, access),
        access,
        scope
      );
      return response
        ? securePlatformObjectHistoryResponse(response, objectSecurityRegistry(access), access)
        : null;
    },
    historyFrame: async (objectSetId, options, access) => {
      const response = await index.objectSetHistoryFrame(
        objectSetId,
        options,
        securityPushdown(options.objectTypeId, access),
        access
      );
      return response
        ? securePlatformObjectSetHistoryFrameResponse(response, objectSecurityRegistry(access), access)
        : null;
    },
    indexRebuildPreflight: async (objectSetId, options, access) =>
      index.objectSetIndexRebuildPreflight(
        objectSetId,
        options,
        securityPushdown(options.objectTypeId, access),
        access
      ),
    ...(providerRegistry ? {
      providers: async (scope?: PlatformObjectProviderRegistryScope, access?: PlatformObjectSetAccessRequest) =>
        providerRegistryForScope(providerRegistry, scope, access)
    } : {}),
    validateOntologyProviders: async (ontology, scope) =>
      validatePlatformObjectRecordsAgainstOntology(
        [],
        ontology,
        scopedProviderRegistrySnapshot(providerRegistry, scope)
      ),
    validateOntology: async (ontology) =>
      validatePlatformObjectRecordsAgainstOntology(await index.records(), ontology, providerRegistrySnapshot(providerRegistry)),
    rebuildIndex: async (access, options) => index.rebuild(access, options),
    rebuildProjectIndex: async (options, access) => index.rebuildProject(options, access),
    compactIndex: async (options) => index.compact(options)
  };
}

function objectSecurityExplainResponse(
  record: PlatformObjectRecord,
  registry: OntologyRegistryResponse | undefined,
  access?: PlatformObjectSetAccessRequest
): import("#shared/objects").PlatformObjectSecurityExplainResponse {
  const generatedAt = new Date().toISOString();
  const definition = registry?.objectTypes.find((objectType) => objectType.id === record.objectTypeId);
  const authorized = authorizePlatformObjectRecord(record, definition, access, generatedAt);
  return {
    ok: true,
    kind: "object_security_explain",
    generatedAt,
    objectTypeId: record.objectTypeId,
    objectId: record.objectId,
    ...(access?.principal?.id ? { principalId: access.principal.id } : {}),
    decision: authorized.decision,
    ...(authorized.record ? { record: authorized.record } : {})
  };
}

function filterExpressionTouchesProtectedData(
  expression: PlatformObjectQueryRequest["filterExpression"],
  protectedProperties: Set<string>
): boolean {
  if (!expression) return false;
  if (expression.kind === "group") {
    return expression.clauses.some((clause) =>
      filterExpressionTouchesProtectedData(clause, protectedProperties)
    );
  }
  if (expression.kind === "not") {
    return filterExpressionTouchesProtectedData(expression.clause, protectedProperties);
  }
  if (expression.kind === "link"
    || expression.kind === "linked_property"
    || expression.kind === "linked_object") {
    return true;
  }
  if ("propertyId" in expression && protectedProperties.has(expression.propertyId)) return true;
  if (expression.kind === "spatial_point") {
    return protectedProperties.has(expression.longitudePropertyId)
      || protectedProperties.has(expression.latitudePropertyId);
  }
  return false;
}

function protectedPropertiesUnsafeForPushdown(
  objectType: OntologyObjectTypeDefinition | undefined,
  principal: PlatformObjectSetAccessRequest["principal"] | undefined
): Set<string> {
  return new Set(
    (objectType?.security?.propertyPolicies ?? [])
      .filter((policy) => policy.status === "ready")
      .filter((policy) => (
        Boolean(policy.condition)
        || !principalSatisfiesObjectSecurityPolicyRequirements(policy, principal)
      ))
      .flatMap((policy) => policy.propertyIds ?? [])
  );
}

function securityScopedObjectSetRequest(
  request: PlatformObjectQueryRequest,
  registry: OntologyRegistryResponse | undefined,
  access?: PlatformObjectSetAccessRequest
): PlatformObjectQueryRequest {
  if (!request.objectTypeId) return request;
  const objectType = registry?.objectTypes.find((candidate) => candidate.id === request.objectTypeId);
  // Tile authority is required for a known published type even if it has no
  // row/cell policies. An absent registry/type cannot mint a native authority.
  if (!objectType) return request;
  return {
    ...request,
    securityContextDigest: hashObjectSetRequest({
      ontologyVersion: registry?.version ?? "",
      objectTypeId: request.objectTypeId,
      security: objectType?.security ?? null,
      ...(objectType?.security?.sourceEvidence !== undefined ? { sourceEvidence: objectRecordEvidenceFromAccess(access) ?? null } : {}),
      principal: {
        id: access?.principal?.id ?? "",
        groups: [...(access?.principal?.groups ?? [])].sort(),
        roles: [...(access?.principal?.roles ?? [])].sort(),
        permissions: [...(access?.principal?.permissions ?? [])].sort(),
        organizationIds: [...(access?.principal?.organizationIds ?? [])].sort(),
        markingIds: [...(access?.principal?.markingIds ?? [])].sort(),
        classificationIds: [...(access?.principal?.classificationIds ?? [])].sort(),
        attributes: nativeObjectAuthorityAttributes(access)
      },
      scope: {
        organizationId: access?.organizationId ?? "",
        spaceId: access?.spaceId ?? "",
        projectId: access?.projectId ?? "",
        resourceId: access?.resourceId ?? "",
        resourceType: access?.resourceType ?? ""
      }
    })
  };
}

function objectSecurityContextDigest(
  objectTypeId: string | undefined,
  registry: OntologyRegistryResponse | undefined,
  access?: PlatformObjectSetAccessRequest
): string | undefined {
  if (!objectTypeId) return undefined;
  return securityScopedObjectSetRequest({ objectTypeId }, registry, access).securityContextDigest;
}

function secureSavedObjectSetPage(
  page: PlatformSavedObjectSetPage,
  registry: OntologyRegistryResponse | undefined,
  access?: PlatformObjectSetAccessRequest
): PlatformSavedObjectSetPage {
  const records = securePlatformObjectRecords(page.records, registry, access);
  if (!registryHasActiveObjectPolicies(registry)) return { ...page, records };
  return {
    ...page,
    objectIds: records.map((record) => record.objectId),
    total: records.length,
    totalMode: page.hasMore ? "lower_bound" : "exact",
    records
  };
}

class PlatformObjectSetDerivationError extends Error {
  readonly status = 400;
}

async function validateDerivedObjectSetRequest(
  index: PlatformObjectIndex,
  request: Parameters<NonNullable<PlatformObjectService["saveObjectSet"]>>[0],
  access?: PlatformObjectSetAccessRequest
): Promise<void> {
  const derivation = request.derivation;
  if (!derivation) return;
  if (!request.objectSetId) {
    throw new PlatformObjectSetDerivationError("Derived ObjectSets require an explicit stable objectSetId.");
  }
  if (derivation.sourceObjectSetId === request.objectSetId) {
    throw new PlatformObjectSetDerivationError("A derived ObjectSet cannot reference itself.");
  }
  if (!request.query.objectTypeId || request.query.objectTypeId !== derivation.targetObjectTypeId) {
    throw new PlatformObjectSetDerivationError("The query objectTypeId must equal derivation.targetObjectTypeId.");
  }
  if (request.query.query || request.query.filters || request.query.filterExpression) {
    throw new PlatformObjectSetDerivationError(
      "Link-target derivations require a target query without text, property, or relationship filters."
    );
  }
  const source = await index.getSavedObjectSet(derivation.sourceObjectSetId, access);
  if (!source) {
    throw new PlatformObjectSetDerivationError(`Source ObjectSet ${derivation.sourceObjectSetId} does not exist.`);
  }
  const sourceDecision = objectSetAccessDecision(source, access, "read", await index.listObjectSetPolicyRecords(access));
  if (!sourceDecision.ok) throw new PlatformObjectSetAccessDeniedError(sourceDecision);
  const sourceProjectId = source.projectId ?? source.query.projectId;
  const targetProjectId = request.projectId ?? request.query.projectId;
  if (sourceProjectId && targetProjectId && sourceProjectId !== targetProjectId) {
    throw new PlatformObjectSetDerivationError("Derived ObjectSets cannot cross project boundaries.");
  }
}

export function recordsBySavedObjectSetMembershipExpression(
  records: PlatformObjectRecord[],
  savedById: ReadonlyMap<string, PlatformSavedObjectSetRecord>,
  request: PlatformObjectSavedSetMembershipQueryRequest
): PlatformObjectRecord[] {
  if (request.targetIdentity.kind === "property" && !request.targetIdentity.propertyId.trim()) {
    throw new Error("Saved ObjectSet membership requires a target property identifier.");
  }
  const memberIds = membershipExpressionObjectIds(records, savedById, request.membership);
  return records.filter((record) => {
    if (request.targetIdentity.kind === "object_id") return memberIds.has(record.objectId);
    const value = record.properties[request.targetIdentity.propertyId];
    return (typeof value === "string" || typeof value === "number") && memberIds.has(String(value));
  });
}

function membershipExpressionObjectIds(
  records: PlatformObjectRecord[],
  savedById: ReadonlyMap<string, PlatformSavedObjectSetRecord>,
  expression: PlatformObjectSavedSetMembershipExpression
): Set<string> {
  if (expression.kind === "empty") return new Set();
  if (expression.kind === "scope") {
    const saved = savedById.get(expression.scope.sourceObjectSetId);
    if (!saved) throw new Error(`Saved ObjectSet '${expression.scope.sourceObjectSetId}' was not resolved.`);
    assertSavedSetMembershipSource(saved, expression.scope);
    return new Set(recordsForSavedObjectSetScope(records, saved, expression.scope).map((record) => record.objectId));
  }
  if (expression.kind === "difference") {
    const base = membershipExpressionObjectIds(records, savedById, expression.base);
    const subtract = membershipExpressionObjectIds(records, savedById, expression.subtract);
    return new Set([...base].filter((objectId) => !subtract.has(objectId)));
  }
  if (!expression.operands.length) {
    throw new Error(`Saved ObjectSet membership ${expression.kind} requires at least one operand.`);
  }
  const operands = expression.operands.map((operand) =>
    membershipExpressionObjectIds(records, savedById, operand)
  );
  if (expression.kind === "union") {
    return new Set(operands.flatMap((operand) => [...operand]));
  }
  return new Set([...operands[0]!].filter((objectId) =>
    operands.slice(1).every((operand) => operand.has(objectId))
  ));
}

function savedSetMembershipScopes(
  expression: PlatformObjectSavedSetMembershipExpression
): PlatformObjectSavedSetMembershipScope[] {
  return expression.kind === "empty"
    ? []
    : expression.kind === "scope"
    ? [expression.scope]
    : expression.kind === "difference"
    ? [
        ...savedSetMembershipScopes(expression.base),
        ...savedSetMembershipScopes(expression.subtract),
      ]
    : expression.operands.flatMap(savedSetMembershipScopes);
}

function recordsForSavedObjectSetScope(
  records: PlatformObjectRecord[],
  saved: PlatformSavedObjectSetRecord,
  request: Pick<PlatformObjectSavedSetMembershipScope, "sourceObjectTypeId" | "traversal" | "retention">
): PlatformObjectRecord[] {
  let currentObjectTypeId = request.sourceObjectTypeId;
  let currentRecords = recordsForSavedObjectSet(records, saved)
    .filter((record) => record.objectTypeId === currentObjectTypeId);
  if (request.retention?.afterTraversal === 0) {
    currentRecords = retainSavedSetMembership(records, currentRecords, request.retention);
  }
  for (const [index, step] of request.traversal.entries()) {
    if (step.sourceObjectTypeId !== currentObjectTypeId) {
      throw new Error(
        `Saved ObjectSet membership traversal[${index}] must start from '${currentObjectTypeId}'.`
      );
    }
    const sourceIds = new Set(currentRecords.map((record) => record.objectId));
    if (step.direction === "outgoing") {
      const targetIds = new Set(currentRecords.flatMap((record) =>
        record.links?.[step.linkTypeId] ?? []
      ));
      currentRecords = records.filter((record) =>
        record.objectTypeId === step.targetObjectTypeId
        && targetIds.has(record.objectId)
      );
    } else if (step.direction === "incoming") {
      currentRecords = records.filter((record) =>
        record.objectTypeId === step.targetObjectTypeId
        && (record.links?.[step.linkTypeId] ?? []).some((objectId) => sourceIds.has(objectId))
      );
    } else {
      throw new Error(`Saved ObjectSet membership traversal[${index}] has an invalid direction.`);
    }
    currentObjectTypeId = step.targetObjectTypeId;
    if (request.retention?.afterTraversal === index + 1) {
      currentRecords = retainSavedSetMembership(records, currentRecords, request.retention);
    }
  }
  return currentRecords;
}

function retainSavedSetMembership(
  records: PlatformObjectRecord[],
  current: PlatformObjectRecord[],
  retention: PlatformObjectSavedSetMembershipRetention
): PlatformObjectRecord[] {
  const currentIds = new Set(current.map((record) => record.objectId));
  if (retention.kind === "current_property") {
    const values = new Set(retention.values);
    return current.filter((record) =>
      record.objectTypeId === retention.objectTypeId
      && values.has(String(record.properties[retention.propertyId] ?? ""))
    );
  }
  if (retention.kind === "current_property_not_in") {
    const values = new Set(retention.values);
    return current.filter((record) =>
      record.objectTypeId === retention.objectTypeId
      && !values.has(String(record.properties[retention.propertyId] ?? ""))
    );
  }
  if (retention.kind === "process_history") {
    const seen = new Set<string>();
    const incomplete = new Set<string>();
    const segments = new Map<string, unknown>();
    for (const record of records) {
      if (record.objectTypeId !== retention.logObjectTypeId) continue;
      const processId = String(record.properties[retention.fields.processId] ?? "");
      if (!currentIds.has(processId)) continue;
      if (record.properties[retention.fields.historyComplete] !== true) incomplete.add(processId);
      if (retention.fields.historySegmentId) {
        const segment = record.properties[retention.fields.historySegmentId];
        if (typeof segment !== "string" || !segment.trim()
          || (seen.has(processId) && segments.get(processId) !== segment)) incomplete.add(processId);
        segments.set(processId, segment);
      }
      seen.add(processId);
    }
    return current.filter(record => !seen.has(record.objectId) || incomplete.has(record.objectId));
  }
  if (retention.kind === "process_conformance") {
    const allowedStates = new Set(retention.allowedStates);
    const allowedTransitions = new Set(retention.allowedTransitions.map(
      (transition) => `${transition.oldState}\u0000${transition.newState}`
    ));
    const allowedActions = new Set(retention.allowedActionTypeRids ?? []);
    const deviating = new Set<string>();
    for (const record of records) {
      if (record.objectTypeId !== retention.logObjectTypeId) continue;
      const processId = record.properties[retention.fields.processId];
      if ((typeof processId !== "string" && typeof processId !== "number")
        || !currentIds.has(String(processId))) continue;
      const oldState = String(record.properties[retention.fields.oldState] ?? "");
      const newState = String(record.properties[retention.fields.newState] ?? "");
      const action = retention.fields.actionTypeRid
        ? String(record.properties[retention.fields.actionTypeRid] ?? "")
        : "";
      if (!allowedStates.has(newState) || (
        oldState
        && !allowedTransitions.has(`${oldState}\u0000${newState}`)
        && !allowedActions.has(action)
      )) deviating.add(String(processId));
    }
    return current.filter((record) => deviating.has(record.objectId));
  }
  if (retention.kind === "process_path") {
    const selected = new Set(retention.paths.map((path) => JSON.stringify(path)));
    const latestByProcess = new Map<string, PlatformObjectRecord>();
    for (const record of records) {
      if (record.objectTypeId !== retention.logObjectTypeId) continue;
      const processId = record.properties[retention.fields.processId];
      if ((typeof processId !== "string" && typeof processId !== "number") || !currentIds.has(String(processId))) continue;
      const key = String(processId);
      const existing = latestByProcess.get(key);
      const timestamp = Date.parse(String(record.properties[retention.fields.timestamp] ?? ""));
      const existingTimestamp = existing
        ? Date.parse(String(existing.properties[retention.fields.timestamp] ?? ""))
        : Number.NEGATIVE_INFINITY;
      if (!existing || timestamp > existingTimestamp || (
        timestamp === existingTimestamp && record.objectId > existing.objectId
      )) latestByProcess.set(key, record);
    }
    const retained = new Set([...latestByProcess].flatMap(([processId, record]) => {
      if (retention.fields.historyComplete && record.properties[retention.fields.historyComplete] !== true) return [];
      const rawPath = record.properties[retention.fields.path];
      let canonical: string | null = null;
      if (Array.isArray(rawPath) && rawPath.every((value) => typeof value === "string")) {
        canonical = JSON.stringify(rawPath);
      } else if (typeof rawPath === "string") {
        try {
          const parsed = JSON.parse(rawPath);
          if (Array.isArray(parsed) && parsed.every((value) => typeof value === "string")) {
            canonical = JSON.stringify(parsed);
          }
        } catch {
          canonical = null;
        }
      }
      return canonical && selected.has(canonical) ? [processId] : [];
    }));
    return current.filter((record) => retained.has(record.objectId));
  }
  if (retention.kind === "process_duration") {
    const durationByProcess = new Map<string, number[]>();
    const eventMatches = (record: PlatformObjectRecord): boolean => {
      const oldState = String(record.properties[retention.fields.oldState] ?? "");
      const newState = String(record.properties[retention.fields.newState] ?? "");
      const action = retention.fields.actionTypeRid
        ? String(record.properties[retention.fields.actionTypeRid] ?? "")
        : "";
      const hasScope = Boolean(
        retention.oldStates?.length
        || retention.newStates?.length
        || retention.transitions?.length
        || retention.actionTypeRids?.length
      );
      return !hasScope || Boolean(
        retention.oldStates?.includes(oldState)
        || retention.newStates?.includes(newState)
        || retention.transitions?.some((pair) => pair.oldState === oldState && pair.newState === newState)
        || retention.actionTypeRids?.includes(action)
      );
    };
    for (const record of records) {
      if (record.objectTypeId !== retention.logObjectTypeId || !eventMatches(record)) continue;
      const processId = record.properties[retention.fields.processId];
      const rawDuration = record.properties[retention.fields.durationMillis];
      if (rawDuration === null || rawDuration === undefined || rawDuration === "") continue;
      const duration = Number(rawDuration);
      if ((typeof processId !== "string" && typeof processId !== "number")
        || !currentIds.has(String(processId))
        || !Number.isFinite(duration)
        || duration < 0) continue;
      const key = String(processId);
      durationByProcess.set(key, [...(durationByProcess.get(key) ?? []), duration]);
    }
    const inRange = (value: number) => retention.ranges.some((range) =>
      value >= range.minInclusive
      && (range.maxExclusive === undefined || value < range.maxExclusive)
    );
    const retained = new Set([...durationByProcess].flatMap(([processId, durations]) =>
      durations.some(inRange) ? [processId] : []
    ));
    return current.filter((record) => retained.has(record.objectId));
  }
  const logsByProcess = new Map<string, PlatformObjectRecord[]>();
  for (const record of records) {
    if (record.objectTypeId !== retention.logObjectTypeId) continue;
    const processId = record.properties[retention.fields.processId];
    if ((typeof processId !== "string" && typeof processId !== "number") || !currentIds.has(String(processId))) continue;
    const key = String(processId);
    logsByProcess.set(key, [...(logsByProcess.get(key) ?? []), record]);
  }
  const matches = (record: PlatformObjectRecord): boolean => {
    const oldState = String(record.properties[retention.fields.oldState] ?? "");
    const newState = String(record.properties[retention.fields.newState] ?? "");
    const action = retention.fields.actionTypeRid
      ? String(record.properties[retention.fields.actionTypeRid] ?? "")
      : "";
    return Boolean(
      retention.states?.includes(newState)
      || retention.transitions?.some((pair) => pair.oldState === oldState && pair.newState === newState)
      || retention.actionTypeRids?.includes(action)
    );
  };
  const retainedIds = new Set<string>();
  for (const [processId, logs] of logsByProcess) {
    if (retention.occurrence === "ever") {
      if (logs.some(matches)) retainedIds.add(processId);
      continue;
    }
    const latest = [...logs].sort((left, right) => {
      const time = Date.parse(String(right.properties[retention.fields.timestamp] ?? ""))
        - Date.parse(String(left.properties[retention.fields.timestamp] ?? ""));
      return time || right.objectId.localeCompare(left.objectId);
    })[0];
    if (latest && matches(latest)) retainedIds.add(processId);
  }
  return current.filter((record) => retainedIds.has(record.objectId));
}

function assertSavedSetMembershipSource(
  saved: PlatformSavedObjectSetRecord,
  request: Pick<PlatformObjectSavedSetMembershipScope, "sourceObjectSetId" | "sourceObjectTypeId" | "traversal" | "retention">
): void {
  const savedObjectTypeId = saved.objectTypeId ?? saved.query.objectTypeId;
  if (savedObjectTypeId !== request.sourceObjectTypeId) {
    throw new Error(
      `Saved ObjectSet '${request.sourceObjectSetId}' must contain '${request.sourceObjectTypeId}' objects.`
    );
  }
  let expectedSourceTypeId = request.sourceObjectTypeId;
  request.traversal.forEach((step, index) => {
    if (!step.linkTypeId.trim() || !step.targetObjectTypeId.trim()) {
      throw new Error(`Saved ObjectSet membership traversal[${index}] is incomplete.`);
    }
    if (step.sourceObjectTypeId !== expectedSourceTypeId) {
      throw new Error(
        `Saved ObjectSet membership traversal[${index}] must start from '${expectedSourceTypeId}'.`
      );
    }
    if (step.direction !== "outgoing" && step.direction !== "incoming") {
      throw new Error(`Saved ObjectSet membership traversal[${index}] has an invalid direction.`);
    }
    expectedSourceTypeId = step.targetObjectTypeId;
  });
  if (request.retention && (
    !Number.isSafeInteger(request.retention.afterTraversal)
    || request.retention.afterTraversal < 0
    || request.retention.afterTraversal > request.traversal.length
  )) {
    throw new Error("Saved ObjectSet membership retention position is outside the traversal.");
  }
}

async function resolveObjectRecords(
  source: PlatformObjectRecordSource,
  access?: PlatformObjectSetAccessRequest,
  mode?: PlatformObjectSourceReadMode
): Promise<PlatformObjectRecord[]> {
  return typeof source === "function" ? await source(access, mode) : source;
}

function traversalRequestWithAccessScope(
  request: PlatformObjectLinkTraversalRequest,
  access?: PlatformObjectSetAccessRequest
): PlatformObjectLinkTraversalRequest {
  const scoped = objectQueryRequestWithAccessScope(request, access);
  return {
    ...request,
    ...(scoped.projectId ? { projectId: scoped.projectId } : {}),
    ...(scoped.resourceId ? { resourceId: scoped.resourceId } : {}),
    ...(scoped.resourceType ? { resourceType: scoped.resourceType } : {})
  };
}

function linkAggregationRequestWithAccessScope(
  request: PlatformObjectLinkAggregationRequest,
  access?: PlatformObjectSetAccessRequest
): PlatformObjectLinkAggregationRequest {
  const scoped = objectQueryRequestWithAccessScope(request, access);
  return {
    ...request,
    ...(scoped.projectId ? { projectId: scoped.projectId } : {}),
    ...(scoped.resourceId ? { resourceId: scoped.resourceId } : {}),
    ...(scoped.resourceType ? { resourceType: scoped.resourceType } : {})
  };
}

function scopedObjectRecordsForLookup(
  records: PlatformObjectRecord[],
  request: PlatformObjectQueryRequest
): PlatformObjectRecord[] {
  return records.filter((record) => objectRecordVisibleForRequest(record, request));
}

function providerRegistrySnapshot(
  source?: PlatformObjectProviderRegistrySource,
  scope?: PlatformObjectProviderRegistryScope
): PlatformObjectProviderRegistryResponse | undefined {
  return typeof source === "function" ? source(scope) : source;
}

function scopedProviderRegistrySnapshot(
  source: PlatformObjectProviderRegistrySource | undefined,
  scope: PlatformObjectProviderRegistryScope | undefined
): PlatformObjectProviderRegistryResponse | undefined {
  if (!source || scope === undefined) return providerRegistrySnapshot(source);
  return providerRegistryForScope(source, scope);
}

function providerRegistryForScope(
  source: PlatformObjectProviderRegistrySource,
  scope: PlatformObjectProviderRegistryScope = {},
  access?: PlatformObjectSetAccessRequest
): PlatformObjectProviderRegistryResponse {
  const registry = typeof source === "function" ? source({
    ...scope,
    ...(access?.organizationId ? { organizationId: access.organizationId } : {}),
    ...(access?.spaceId ? { spaceId: access.spaceId } : {})
  }) : source;
  if (scope.scope === "all" && accessCanUseFullObjectScope(access)) {
    return objectProviderRegistryWithKernel(registry, registry.providers);
  }
  const providers = registry.providers.filter((provider) => objectProviderVisibleForScope(provider.dataSourceId, scope));
  return objectProviderRegistryWithKernel({
    ...registry,
    summary: objectProviderRegistrySummary(providers),
    providers
  }, providers);
}

function objectProviderRegistryWithKernel(
  registry: PlatformObjectProviderRegistryResponse,
  providers: PlatformObjectProviderRegistryResponse["providers"]
): PlatformObjectProviderRegistryResponse {
  const kernel = platformDatasetKernelReadModelFromObjectProviders(providers, {
    generatedAt: registry.generatedAt
  });
  return {
    ...registry,
    ...(kernel ? { kernel } : {})
  };
}

function objectProviderVisibleForScope(dataSourceId: string, scope: PlatformObjectProviderRegistryScope): boolean {
  const binding = parseOntologyProjectDatasetDataSourceId(dataSourceId);
  if (!binding) return true;
  if (scope.scope === "global") return false;
  if (!scope.projectId) return false;
  if (binding.projectId !== scope.projectId) return false;
  return !scope.resourceId || binding.resourceId === scope.resourceId;
}

function objectProviderRegistrySummary(
  providers: PlatformObjectProviderRegistryResponse["providers"]
): PlatformObjectProviderRegistryResponse["summary"] {
  const modes: Record<string, number> = {};
  for (const provider of providers) {
    modes[provider.mode] = (modes[provider.mode] ?? 0) + 1;
  }
  return {
    providers: providers.length,
    objectTypes: new Set(providers.map((provider) => provider.objectTypeId)).size,
    dataSources: new Set(providers.map((provider) => provider.dataSourceId)).size,
    links: providers.reduce((sum, provider) => sum + provider.links.length, 0),
    modes
  };
}
