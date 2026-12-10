import { createHash } from "node:crypto";
import { ontologyDefinitionScope, ontologyPropertyTypeAcceptsSourceType, ontologyResourceBinding, ontologyScopedResourceKey, ontologySourceMappingMatchesTargetBinding } from "#shared/ontology";
import type {
  OntologyActiveVersion,
  OntologyCatalogHealthIssue,
  OntologyCatalogHealthIssueCode,
  OntologyDefinitionScope,
  OntologyHealthObservation,
  OntologyHealthResponse,
  OntologyObjectTypeDefinition,
  OntologyProjectScope,
  OntologyRegistryResponse,
  OntologySourceFieldMapping,
  OntologySourceMappingDefinition,
  OntologySourcePromotionRequest,
  OntologyVersion,
  OntologyVersionsResponse,
  OntologyWorkingStateResourceRef
} from "#shared/ontology";
import type { FoundryConfigDraftCreateRequest, FoundryConfigDraftRecord } from "#shared/foundry-config";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformOntologyDefinitionReplaceOperation,
  PlatformOntologyHealthObservationsReplaceOperation,
  PlatformOntologyHealthResolutionTarget,
  PlatformOntologyVersionActivateOperation
} from "../storage/platform_ontology_definition_persistence.js";
import {
  ontologyHealthReadMatcher, type OntologyHealthReadBoundary, type OntologyHealthReadOptions, type OntologyHealthReadTarget
} from "../storage/platform_ontology_health_read.js";
import { buildOntologyCatalogRouteResponse } from "../registry/ontology_catalog_model.js";
import { effectiveOntologySourceMappingStatuses } from "../promotion/platform_ontology_multi_datasource_validation.js";
import { projectScopeFields, projectScopesSame, scopedDefinitionKey } from "../promotion/platform_ontology_promotion_validation_payload.js";
import { ontologySourceMappingTargetResolver, resolveOntologySourceMappingTarget } from "../registry/platform_ontology_endpoints.js";

const ONTOLOGY_NAMESPACE = "foundry";
const DEFAULT_SOURCE_STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
// Only this evaluator's checks can be closed when absent from its next run.
const RESOURCE_HEALTH_CODES = [
  "duplicate_semantic_id", "missing_display_field", "missing_primary_key", "missing_properties",
  "orphan_link_endpoint", "indexing_failed", "source_missing", "source_inaccessible", "source_stale",
  "source_schema_change", "invalid_property_mapping", "primary_key_non_unique", "primary_key_non_deterministic"
] as const satisfies readonly OntologyCatalogHealthIssueCode[];
const DEFINITION_HEALTH_CODES = [...RESOURCE_HEALTH_CODES, "duplicate_api_name"] as const;
const PROJECT_HEALTH_CODES = [...DEFINITION_HEALTH_CODES, "branch_registry_invalid", "runtime_registry_diverged"] as const;
const RESOURCE_HEALTH_KINDS = ["object_type", "link_type", "source_mapping"] as const;
const PROJECT_HEALTH_KINDS = [...RESOURCE_HEALTH_KINDS, "working_state", "runtime"] as const;

export class OntologyLifecycleError extends Error {
  constructor(message: string, readonly status = 400, readonly details?: Record<string, unknown>) {
    super(message);
  }
}

export function ontologyVersionActivationOperation(input: {
  draft: FoundryConfigDraftRecord;
  publishedVersion: string;
  publishedAt: string;
  publishedBy: string;
  parent?: OntologyActiveVersion | null;
  projection?: PlatformOntologyDefinitionReplaceOperation;
  publishReceiptId?: string;
  namespace?: string;
  tenant?: PlatformTenantScope;
}): PlatformOntologyVersionActivateOperation {
  const affectedResources = input.draft.ontologyWorkingState?.affectedResources ?? [];
  const sourceMappingIds = sourceMappingIdsFromPayload(input.draft.payload);
  const changeSet = {
    draftKind: input.draft.kind,
    projectId: input.draft.projectId,
    ...(input.draft.branchId ? { branchId: input.draft.branchId } : {}),
    resourceId: input.draft.resourceId,
    resourceType: input.draft.resourceType,
    publishedVersion: input.publishedVersion,
    affectedResources,
    definitions: input.projection?.definitions ?? [],
    payload: input.draft.payload
  };
  const contentHash = sha256(stableSerialize({
    parentVersionId: input.parent?.versionId,
    registryBaseVersion: input.draft.ontologyWorkingState?.baseVersion ?? "unversioned",
    workingStateId: input.draft.draftId,
    workingStateRevision: input.draft.revision ?? 1,
    changeSet
  }));
  const versionId = `ontology-${input.publishedAt.replace(/[^0-9A-Za-z]+/g, "-")}-${contentHash.slice(0, 12)}`;
  return {
    kind: "ontology-version.activate",
    namespace: input.namespace ?? ONTOLOGY_NAMESPACE,
    ...input.tenant,
    version: {
      versionId,
      ...(input.parent?.versionId ? { parentVersionId: input.parent.versionId } : {}),
      registryBaseVersion: input.draft.ontologyWorkingState?.baseVersion ?? "unversioned",
      contentHash,
      workingStateId: input.draft.draftId,
      workingStateRevision: input.draft.revision ?? 1,
      publishedAt: input.publishedAt,
      publishedBy: input.publishedBy,
      affectedResources,
      definitionCount: input.projection?.definitions.length ?? affectedResources.length,
      sourceMappingIds,
      changeSet,
      ...(input.publishReceiptId ? { publishReceiptId: input.publishReceiptId } : {})
    },
    activation: {
      versionId,
      ...(input.parent?.versionId ? { previousVersionId: input.parent.versionId } : {}),
      activatedAt: input.publishedAt,
      activatedBy: input.publishedBy
    }
  };
}

export async function ontologyVersionsResponse(
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {},
  limit = 100,
  namespace = ONTOLOGY_NAMESPACE
): Promise<OntologyVersionsResponse> {
  const store = persistence.ontologyDefinitions;
  if (!store?.getActiveVersion || !store.listVersions) throw new OntologyLifecycleError("ontology version persistence is unavailable", 503);
  const [activeVersion, records] = await Promise.all([
    store.getActiveVersion(namespace, tenant),
    store.listVersions(namespace, limit, tenant)
  ]);
  const versions: OntologyVersion[] = records.map((version) => ({
    ...version,
    state: version.versionId === activeVersion?.versionId ? "active" : "superseded"
  }));
  return {
    ok: true,
    kind: "ontology_versions",
    generatedAt: new Date().toISOString(),
    ...(activeVersion ? { activeVersion } : {}),
    versions,
    nextCursor: null
  };
}

export async function ontologyHealthResponse(
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {},
  limit = 1000,
  namespace = ONTOLOGY_NAMESPACE,
  registry?: OntologyRegistryResponse,
  visibleResources: OntologyHealthVisibleResources = {},
  options: Omit<OntologyHealthReadOptions, "limit" | "after" | "targets"> & {
    cursor?: string;
    physicalScope?: OntologyDefinitionScope;
  } = {}
): Promise<OntologyHealthResponse> {
  const store = persistence.ontologyDefinitions;
  if (!store?.pageHealthObservations || (!registry && !store.getActiveVersion)) {
    throw new OntologyLifecycleError("ontology health persistence is unavailable", 503);
  }
  const query = options.query?.trim() ?? "";
  if (query.length > 300 || query.includes("\u0000")) throw new OntologyLifecycleError("invalid ontology health query", 400);
  const key = sha256(JSON.stringify([tenant.organizationId, tenant.spaceId, namespace,
    ontologyDefinitionScope(options.physicalScope ?? {}), query, options.codes, options.activeOnly]));
  const after = options.cursor === undefined ? undefined : parseOntologyHealthCursor(options.cursor, key);
  const [activeVersion, page] = await Promise.all([
    registry ? visibleResources.activeVersion : store.getActiveVersion!(namespace, tenant),
    store.pageHealthObservations(namespace, {
      limit, after, query, codes: options.codes, activeOnly: options.activeOnly,
      targets: registry ? ontologyHealthReadTargets(registry, visibleResources) : undefined
    }, tenant)
  ]);
  return {
    ok: true,
    kind: "ontology_health",
    generatedAt: new Date().toISOString(),
    ...(activeVersion ? { activeVersion } : {}),
    summary: page.summary,
    observations: registry ? page.observations.map(observation => redactHealthVersion(observation, visibleResources)) : page.observations,
    nextCursor: page.next ? Buffer.from(JSON.stringify([key, page.next])).toString("base64url") : null
  };
}

function parseOntologyHealthCursor(cursor: string, key: string): OntologyHealthReadBoundary {
  try {
    if (/^[A-Za-z0-9_-]{1,2048}$/.test(cursor)) {
      const decoded: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
      if (Array.isArray(decoded) && decoded.length === 2 && decoded[0] === key) {
        const value: Partial<OntologyHealthReadBoundary> | null = decoded[1];
        if (value && typeof value.active === "boolean" && typeof value.blocking === "boolean"
          && (value.severity === "error" || value.severity === "warning")
          && typeof value.issueId === "string" && value.issueId.length > 0 && !value.issueId.includes("\u0000")
          && typeof value.lastObservedAt === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}(?:\d{3})?Z$/.test(value.lastObservedAt)
          && new Date(value.lastObservedAt).toISOString().slice(0, 23) === value.lastObservedAt.slice(0, 23)) {
          return { active: value.active, blocking: value.blocking, severity: value.severity,
            issueId: value.issueId, lastObservedAt: value.lastObservedAt };
        }
      }
    }
  } catch {
    // Malformed and differently scoped cursors share the same response.
  }
  throw new OntologyLifecycleError("invalid ontology health cursor", 400);
}

export interface OntologyHealthVisibleResources {
  actionTypeIds?: ReadonlySet<string>;
  functionIds?: ReadonlySet<string>;
  ontologyVersionIds?: ReadonlySet<string>;
  activeVersion?: OntologyActiveVersion;
  definitionResourceFiltered?: boolean;
  projectCoverage?: OntologyHealthResourceCoverage;
}

function ontologyHealthReadTargets(
  registry: OntologyRegistryResponse, visible: OntologyHealthVisibleResources
): OntologyHealthReadTarget[] {
  const targets: OntologyHealthReadTarget[] = [];
  const definitions = (resourceKind: "object_type" | "link_type" | "interface", rows: readonly (OntologyProjectScope & { id: string })[]) => {
    const scopes = new Map<string, Map<string, OntologyDefinitionScope>>();
    for (const row of rows) {
      const byScope = scopes.get(row.id) ?? new Map();
      byScope.set(ontologyScopedResourceKey(row), ontologyDefinitionScope(row));
      scopes.set(row.id, byScope);
    }
    for (const [resourceId, byScope] of scopes) {
      for (const resourceScope of byScope.values()) targets.push({ resourceKind, resourceId, resourceScope, scope: "exact" });
      if (!visible.definitionResourceFiltered && byScope.size === 1) {
        targets.push({ resourceKind, resourceId, scope: "exact", exceptCodes: resourceKind === "object_type" ? ["duplicate_semantic_id"] : [] });
      }
    }
  };
  definitions("object_type", registry.objectTypes);
  definitions("link_type", registry.links);
  definitions("interface", registry.interfaces ?? []);
  if (!registry.interfaces && !visible.definitionResourceFiltered) targets.push({ resourceKind: "interface", scope: "exact" });
  if (!visible.definitionResourceFiltered && !visible.projectCoverage) {
    targets.push({ resourceKind: "runtime", scope: "any" }, { resourceKind: "working_state", scope: "any" });
  }
  for (const resourceId of new Set(registry.sourceMappings.map(mapping => mapping.id))) {
    targets.push({ resourceKind: "source_mapping", resourceId, scope: "any", exceptCodes: visible.projectCoverage?.sourceExclusions.get(resourceId) });
  }
  for (const resourceId of visible.actionTypeIds ?? []) targets.push({ resourceKind: "action_type", resourceId, scope: "any" });
  for (const resourceId of visible.functionIds ?? []) targets.push({ resourceKind: "function", resourceId, scope: "any" });
  return targets;
}

/**
 * Health observations are tenant-scoped in persistence, while the Ontology
 * Manager is project-scoped. Only expose resource observations that resolve in
 * the current registry; otherwise a previous project's durable issue can look
 * like a current source-mapping defect and cannot be opened or triaged here.
 */
export function ontologyHealthObservationsForRegistry(
  observations: OntologyHealthObservation[],
  registry: OntologyRegistryResponse,
  visibleResources: OntologyHealthVisibleResources = {}
): OntologyHealthObservation[] {
  const visible = ontologyHealthReadMatcher(ontologyHealthReadTargets(registry, visibleResources));
  return observations.filter(visible).map(observation => redactHealthVersion(observation, visibleResources));
}

function redactHealthVersion(observation: OntologyHealthObservation, visible: OntologyHealthVisibleResources): OntologyHealthObservation {
  if (!observation.ontologyVersionId || visible.ontologyVersionIds?.has(observation.ontologyVersionId)) return observation;
  const { ontologyVersionId: _hiddenVersionId, ...redacted } = observation;
  return redacted;
}

/**
 * Health observations are persisted by namespace. Ontology Manager reads and
 * evaluates a project-scoped registry, so project evaluations must not share
 * the tenant-wide health namespace with another project. Keep the unscoped
 * namespace for platform-admin/global evaluations and isolate project data
 * with a deterministic, URL-safe suffix.
 */
export function ontologyHealthPersistenceNamespace(namespace: string, projectId?: string, branchId?: string): string {
  const base = namespace.trim() || ONTOLOGY_NAMESPACE;
  const project = projectId?.trim();
  if (!project) return base;
  const projectNamespace = `${base}::project::${encodeURIComponent(project)}`;
  const branch = branchId?.trim();
  return branch && branch !== "main" ? `${projectNamespace}::branch::${encodeURIComponent(branch)}` : projectNamespace;
}

export function ontologyHealthObservations(
  registry: OntologyRegistryResponse,
  options: { now?: string; ontologyVersionId?: string; branchId?: string; sourceStaleAfterMs?: number } = {}
): OntologyHealthObservation[] {
  const now = options.now ?? new Date().toISOString();
  const issues: OntologyCatalogHealthIssue[] = [...buildOntologyCatalogRouteResponse(registry).healthIssues];
  issues.push(...duplicateApiNameIssues(registry));
  issues.push(...sourceMappingHealthIssues(registry, now, options.sourceStaleAfterMs ?? DEFAULT_SOURCE_STALE_AFTER_MS));
  issues.push(...indexingHealthIssues(registry));
  if (!registry.configuration.validation.ok) {
    const workingBranch = options.branchId && options.branchId !== "main" ? options.branchId : undefined;
    issues.push({
      code: workingBranch ? "branch_registry_invalid" : "runtime_registry_diverged",
      detail: workingBranch
        ? "The definitions in this working branch failed validation."
        : "The active runtime registry failed validation and cannot be treated as the published semantic truth.",
      resourceId: workingBranch ?? registry.version,
      resourceKind: workingBranch ? "working_state" : "runtime",
      severity: "error",
      blocksPublication: true,
      evidence: registry.configuration.validation.errors
    });
  }
  return dedupeHealthIssues(issues).map((issue) => ({
    ...issue,
    issueId: ontologyHealthIssueId(issue),
    status: "open",
    firstObservedAt: now,
    lastObservedAt: now,
    occurrenceCount: 1,
    ...(options.ontologyVersionId ? { ontologyVersionId: options.ontologyVersionId } : {})
  }));
}

export function ontologyHealthReplaceOperation(
  registry: OntologyRegistryResponse,
  input: {
    evaluatedAt?: string;
    activeVersionId?: string;
    namespace?: string;
    tenant?: PlatformTenantScope;
    branchId?: string;
    projectRegistry?: OntologyRegistryResponse;
  } = {}
): PlatformOntologyHealthObservationsReplaceOperation {
  const evaluatedAt = input.evaluatedAt ?? new Date().toISOString();
  const coverage = input.projectRegistry && ontologyHealthResourceCoverage(registry, input.projectRegistry);
  const codes = coverage?.resources ? RESOURCE_HEALTH_CODES : coverage ? DEFINITION_HEALTH_CODES : PROJECT_HEALTH_CODES;
  const checkedCodes = coverage ? new Set<OntologyCatalogHealthIssueCode>(codes) : undefined;
  const observations = ontologyHealthObservations(registry, {
    now: evaluatedAt,
    branchId: input.branchId,
    ...(input.activeVersionId ? { ontologyVersionId: input.activeVersionId } : {})
  });
  return {
    kind: "ontology-health.observations.replace",
    namespace: input.namespace ?? ONTOLOGY_NAMESPACE,
    ...input.tenant,
    ...(input.activeVersionId ? { activeVersionId: input.activeVersionId } : {}),
    evaluatedAt,
    observations: coverage
      ? observations.filter((issue) => checkedCodes?.has(issue.code)
        && (issue.resourceKind !== "source_mapping" || !coverage.sourceExclusions.get(issue.resourceId)?.includes(issue.code)))
      : observations,
    resolution: {
      codes,
      resourceKinds: coverage ? RESOURCE_HEALTH_KINDS : PROJECT_HEALTH_KINDS,
      ...(coverage?.resources ? { resources: coverage.resources } : {})
    }
  };
}

export interface OntologyHealthResourceCoverage {
  sourceExclusions: ReadonlyMap<string, readonly OntologyCatalogHealthIssueCode[]>;
  resources?: readonly PlatformOntologyHealthResolutionTarget[];
}

export function ontologyHealthResourceCoverage(
  registry: OntologyRegistryResponse,
  project: OntologyRegistryResponse
): OntologyHealthResourceCoverage | undefined {
  const checkedResourceLists = [
    "objectTypes", "links", "dataSources", "sourceMappings", "queryPatterns",
    "interfaces", "sharedProperties", "groups", "valueTypes", "ontologyCodeRepositories"
  ] as const;
  if (checkedResourceLists.every((list) => (registry[list]?.length ?? 0) === (project[list]?.length ?? 0))) return undefined;

  const visibleSources = new Set(registry.dataSources.map((source) => source.id));
  const projectSources = new Set(project.dataSources.map((source) => source.id));
  const targetChanged = registry.objectTypes.length !== project.objectTypes.length;
  const projectTarget = targetChanged ? ontologySourceMappingTargetResolver(project.objectTypes) : undefined;
  const scopedTarget = targetChanged ? ontologySourceMappingTargetResolver(registry.objectTypes) : undefined;
  const sourceExclusions = new Map<string, OntologyCatalogHealthIssueCode[]>();
  const mappings = registry.sourceMappings.map((mapping): PlatformOntologyHealthResolutionTarget => {
    const exceptCodes: OntologyCatalogHealthIssueCode[] = [];
    // A hidden dependency provides no evidence that the source is missing or recovered.
    if (projectSources.has(mapping.dataSourceId) && !visibleSources.has(mapping.dataSourceId)) {
      exceptCodes.push("source_missing", "source_inaccessible");
    }
    const target = projectTarget?.(mapping);
    const visibleTarget = scopedTarget?.(mapping);
    if ((target && ontologyScopedResourceKey(target)) !== (visibleTarget && ontologyScopedResourceKey(visibleTarget))) {
      exceptCodes.push("invalid_property_mapping");
    }
    if (exceptCodes.length) sourceExclusions.set(mapping.id, exceptCodes);
    return { resourceKind: "source_mapping", resourceId: mapping.id, exceptCodes };
  });
  const definitionsNarrowed = targetChanged || registry.links.length !== project.links.length
    || registry.sourceMappings.length !== project.sourceMappings.length || sourceExclusions.size > 0;
  if (!definitionsNarrowed) return { sourceExclusions };
  return {
    sourceExclusions,
    resources: [
      ...registry.objectTypes.map((definition) => ({
        resourceKind: "object_type" as const, resourceId: definition.id, resourceScope: ontologyDefinitionScope(definition)
      })),
      ...registry.links.map((definition) => ({
        resourceKind: "link_type" as const, resourceId: definition.id, resourceScope: ontologyDefinitionScope(definition)
      })),
      ...mappings
    ]
  };
}

interface SourcePromotionDraftInput {
  registry: OntologyRegistryResponse;
  mappingId: string;
  request: OntologySourcePromotionRequest;
  projectId: string;
  branchId?: string;
  resourceId?: string;
  resourceType?: string;
  actor: string;
  now?: string;
}

export function buildSourcePromotionDraft(input: SourcePromotionDraftInput): FoundryConfigDraftCreateRequest & { payload: Record<string, unknown> } {
  const now = input.now ?? new Date().toISOString();
  const mappings = input.registry.sourceMappings.filter((candidate) =>
    candidate.id === input.mappingId && promotionDefinitionInProject(candidate, input.projectId));
  if (mappings.length > 1) throw new OntologyLifecycleError("source mapping is ambiguous in this project", 409);
  const mapping = mappings[0];
  if (!mapping) throw new OntologyLifecycleError(`unknown source mapping: ${input.mappingId}`, 404);
  if (mapping.status !== "ready" && mapping.status !== "mapped") {
    throw new OntologyLifecycleError(`source mapping ${mapping.id} is not promotion-ready`, 409, { status: mapping.status });
  }
  if (mapping.mirrorGovernance?.schemaChange?.status === "changed") {
    throw new OntologyLifecycleError("source mapping has unreviewed schema drift", 409, {
      schemaChange: mapping.mirrorGovernance.schemaChange
    });
  }
  if (input.request.expectedSchemaDigest && input.request.expectedSchemaDigest !== mapping.schemaDigest) {
    throw new OntologyLifecycleError("source mapping schema changed after the promotion request was prepared", 409, {
      expectedSchemaDigest: input.request.expectedSchemaDigest,
      currentSchemaDigest: mapping.schemaDigest
    });
  }
  const sources = input.registry.dataSources.filter((candidate) =>
    candidate.id === mapping.dataSourceId && promotionDefinitionInProject(candidate, input.projectId));
  const ownedSources = sources.filter((candidate) => projectScopesSame(candidate, projectScopeFields({ ...mapping })));
  const matchingSources = ownedSources.length ? ownedSources : sources;
  if (matchingSources.length > 1) throw new OntologyLifecycleError("backing data source is ambiguous in this project", 409);
  const dataSource = matchingSources[0];
  if (!dataSource || dataSource.status !== "ready") {
    throw new OntologyLifecycleError("backing data source is missing or not ready", 409, {
      dataSourceId: mapping.dataSourceId,
      status: dataSource?.status ?? "missing"
    });
  }
  const { target, inheritedTarget, targetScope, targetDefinitions } = sourcePromotionTarget(input);
  const replacementId = input.request.replaceDataSourceId?.trim();
  if (replacementId && (!inheritedTarget?.dataSources.includes(replacementId) || replacementId === mapping.dataSourceId)) {
    throw new OntologyLifecycleError("the datasource selected for replacement must be attached to the target and differ from the new datasource", 409);
  }
  const fields = promotionFieldMappings(mapping, target, input.request);
  const primaryKeyField = input.request.primaryKeyField
    ?? mapping.primaryKeyField
    ?? fields.find((field) => field.targetPropertyId === target.primaryKey)?.sourceField;
  const displayField = input.request.displayField
    ?? mapping.displayField
    ?? fields.find((field) => field.targetPropertyId === target.displayField)?.sourceField;
  const scope = projectScopeFields({ projectId: input.projectId });
  const scopedTarget: OntologyObjectTypeDefinition = {
    ...target,
    ...targetScope,
    dataSources: Array.from(new Set([
      ...target.dataSources.map((id) => id === replacementId ? mapping.dataSourceId : id),
      mapping.dataSourceId
    ])),
    properties: target.properties.map((property) => {
      const field = fields.find((candidate) => candidate.targetPropertyId === property.id);
      return field ? { ...property, sourceField: field.sourceField } : property;
    })
  };
  const previousMappings = input.registry.sourceMappings
    .filter((candidate) => candidate.id !== mapping.id
      && candidate.targetObjectTypeId === target.id
      && projectScopeFields({ ...candidate }).projectId === input.projectId
      && (candidate.promotion?.targetObjectTypeBinding !== undefined
        ? ontologySourceMappingMatchesTargetBinding(candidate, scopedTarget)
        : inheritedTarget !== undefined && resolveOntologySourceMappingTarget(targetDefinitions, candidate) === inheritedTarget)
      && candidate.promotion?.state !== "superseded"
      && ((candidate.dataSourceId === mapping.dataSourceId && candidate.status === "active")
        || (candidate.dataSourceId === replacementId && (candidate.status === "stale" || effectiveOntologySourceMappingStatuses.has(candidate.status)))))
    .map((candidate) => ({
      ...candidate,
      status: "stale" as const,
      promotion: {
        ...(candidate.promotion ?? { targetObjectTypeId: target.id }),
        state: "superseded" as const
      }
    }));
  const previousMapping = previousMappings.find((candidate) => candidate.dataSourceId === replacementId) ?? previousMappings[0];
  const supersededKeys = new Set(previousMappings.map(scopedDefinitionKey));
  if (mapping.mirrorGovernance?.source === "data_connection_mirror" && input.registry.sourceMappings.some((candidate) =>
    candidate.id !== mapping.id && candidate.status === "active" && candidate.promotion?.state === "active"
    && projectScopeFields({ ...candidate }).projectId === input.projectId
    && candidate.dataSourceId === mapping.dataSourceId && candidate.sourceId === mapping.sourceId
    && candidate.entityId === mapping.entityId
    && (!mapping.sourceInstanceId || !candidate.sourceInstanceId || mapping.sourceInstanceId === candidate.sourceInstanceId)
    && !supersededKeys.has(scopedDefinitionKey(candidate))
  )) {
    throw new OntologyLifecycleError("the mirrored source already has an active promotion to another object type binding", 409);
  }
  const targetObjectTypeBinding = ontologyResourceBinding(targetScope);
  const promotedMapping: OntologySourceMappingDefinition = {
    ...mapping,
    ...projectScopeFields({ ...mapping }, scope),
    status: "active",
    targetObjectTypeId: target.id,
    ...(primaryKeyField ? { primaryKeyField } : {}),
    ...(displayField ? { displayField } : {}),
    fields,
    promotion: {
      state: "active",
      targetObjectTypeId: target.id,
      targetObjectTypeBinding,
      requestedAt: now,
      requestedBy: input.actor,
      ...(previousMapping ? { previousMappingId: previousMapping.id } : {})
    }
  };
  return {
    kind: "ontology",
    title: input.request.title?.trim() || `Promote ${mapping.id} to ${target.id}`,
    createdBy: input.actor,
    projectId: input.projectId,
    ...(input.branchId ? { branchId: input.branchId } : {}),
    notes: input.request.notes ?? [],
    payload: {
      operation: "source_mapping_promotion",
      ...scope,
      sourcePromotion: {
        sourceMappingId: mapping.id,
        targetObjectTypeId: target.id,
        targetObjectTypeBinding,
        requestedAt: now,
        requestedBy: input.actor,
        expectedSchemaDigest: input.request.expectedSchemaDigest ?? mapping.schemaDigest,
        ...(replacementId ? { replaceDataSourceId: replacementId } : {})
      },
      objectTypes: [scopedTarget],
      dataSources: [{ ...dataSource, ...projectScopeFields({ ...dataSource }, scope) }],
      sourceMappings: [...previousMappings, promotedMapping]
    }
  };
}

function promotionDefinitionInProject(definition: OntologyProjectScope, projectId: string): boolean {
  const owner = projectScopeFields({ ...definition }).projectId;
  return !owner || owner === projectId;
}

function sourcePromotionTarget(input: SourcePromotionDraftInput) {
  const { targetObjectType: supplied, targetObjectTypeId, targetObjectTypeBinding } = input.request;
  if (supplied && !promotionDefinitionInProject(supplied, input.projectId)) {
    throw new OntologyLifecycleError("target object type is outside the requested project", 400);
  }
  const suppliedScope = projectScopeFields({ ...supplied });
  const suppliedBinding = ontologyResourceBinding(suppliedScope);
  const hasSuppliedBinding = Boolean(suppliedBinding.resourceId || suppliedBinding.resourceType);
  const exactBinding = targetObjectTypeBinding ?? (hasSuppliedBinding ? suppliedBinding : undefined);
  if (exactBinding && ((input.resourceId && input.resourceId !== exactBinding.resourceId)
    || (input.resourceType && input.resourceType !== exactBinding.resourceType)
    || (suppliedBinding.resourceId && suppliedBinding.resourceId !== exactBinding.resourceId)
    || (suppliedBinding.resourceType && suppliedBinding.resourceType !== exactBinding.resourceType))) {
    throw new OntologyLifecycleError("conflicting target object type resource bindings", 400);
  }

  const targetDefinitions = input.registry.objectTypes.filter((candidate) =>
    candidate.id === targetObjectTypeId && promotionDefinitionInProject(candidate, input.projectId));
  let matches = targetDefinitions;
  if (exactBinding) {
    matches = matches.filter((candidate) => {
      const scope = ontologyResourceBinding(candidate);
      return scope.resourceId === exactBinding.resourceId && scope.resourceType === exactBinding.resourceType;
    });
    const owned = matches.filter((candidate) => projectScopeFields({ ...candidate }).projectId === input.projectId);
    if (owned.length) matches = owned;
  } else if (input.resourceId || input.resourceType) {
    const scoped = matches.filter((candidate) => {
      const binding = ontologyResourceBinding(candidate);
      return (!input.resourceId || binding.resourceId === input.resourceId)
        && (!input.resourceType || binding.resourceType === input.resourceType);
    });
    matches = scoped.length ? scoped : matches.filter((candidate) => !ontologyResourceBinding(candidate).resourceId);
  }
  if (matches.length > 1) {
    throw new OntologyLifecycleError("target object type is ambiguous; select its project resource", 409, { targetObjectTypeId });
  }
  const inheritedTarget = matches[0];
  const target = supplied ?? inheritedTarget;
  if (!target || target.id !== targetObjectTypeId) {
    throw new OntologyLifecycleError("target object type must exist or be supplied explicitly", 400, { targetObjectTypeId });
  }
  const inheritedScope = projectScopeFields({ ...inheritedTarget });
  const binding = exactBinding ?? {
    resourceId: input.resourceId ?? inheritedScope.resourceId,
    resourceType: input.resourceType ?? inheritedScope.resourceType
  };
  const targetScope = projectScopeFields({
    projectId: input.projectId,
    ...binding,
    resourceName: inheritedScope.resourceName ?? suppliedScope.resourceName
  });
  return { target, inheritedTarget, targetScope, targetDefinitions };
}

function promotionFieldMappings(
  mapping: OntologySourceMappingDefinition,
  target: OntologyObjectTypeDefinition,
  request: OntologySourcePromotionRequest
): OntologySourceFieldMapping[] {
  const requestedFields = request.fieldMappings ?? mapping.fields.filter((field) => field.targetPropertyId?.trim());
  if (!requestedFields.length) throw new OntologyLifecycleError("source promotion requires explicit field mappings", 400);
  const sourceFields = new Map<string, OntologySourceFieldMapping[]>();
  for (const field of mapping.fields) {
    const sourceField = field.sourceField.trim();
    const matches = sourceFields.get(sourceField) ?? [];
    matches.push(field);
    sourceFields.set(sourceField, matches);
  }
  const targetProperties = new Map(target.properties.map((property) => [property.id, property]));
  const sourceSeen = new Set<string>();
  const targetSeen = new Set<string>();
  const fields = requestedFields.map((requested) => {
    const sourceField = requested.sourceField.trim();
    const matches = sourceFields.get(sourceField);
    if (!sourceField || !matches?.length) {
      throw new OntologyLifecycleError(`unknown source field: ${sourceField}`, 400);
    }
    if (matches.length !== 1) {
      throw new OntologyLifecycleError(`source field is ambiguous: ${sourceField}`, 409);
    }
    const targetPropertyId = requested.targetPropertyId?.trim();
    const property = targetPropertyId ? targetProperties.get(targetPropertyId) : undefined;
    if (!property) {
      throw new OntologyLifecycleError(`unknown target property: ${targetPropertyId ?? "missing"}`, 400);
    }
    if (sourceSeen.has(sourceField) || targetSeen.has(property.id)) {
      throw new OntologyLifecycleError("source promotion field mappings must be one-to-one", 400);
    }
    const observed = matches[0]!;
    if (observed.sourceType && !ontologyPropertyTypeAcceptsSourceType(property.type, observed.sourceType)) {
      throw new OntologyLifecycleError(
        `property ${property.id} (${property.type}) is incompatible with source field ${sourceField} (${observed.sourceType})`, 400
      );
    }
    sourceSeen.add(sourceField);
    targetSeen.add(property.id);
    return { ...observed, sourceField, targetPropertyId: property.id };
  });
  const primaryKeyField = request.primaryKeyField
    ?? mapping.primaryKeyField
    ?? fields.find((field) => field.targetPropertyId === target.primaryKey)?.sourceField;
  if (!primaryKeyField || !fields.some((field) => field.sourceField === primaryKeyField && field.targetPropertyId === target.primaryKey)) {
    throw new OntologyLifecycleError(`source promotion must map a field to primary key ${target.primaryKey}`, 400);
  }
  const displayField = request.displayField
    ?? mapping.displayField
    ?? fields.find((field) => field.targetPropertyId === target.displayField)?.sourceField;
  if (!displayField || !fields.some((field) => field.sourceField === displayField && field.targetPropertyId === target.displayField)) {
    throw new OntologyLifecycleError(`source promotion must map a field to display property ${target.displayField}`, 400);
  }
  return fields;
}

function sourceMappingIdsFromPayload(payload: Record<string, unknown>): string[] {
  const mappings = Array.isArray(payload.sourceMappings) ? payload.sourceMappings : [];
  return Array.from(new Set(mappings.flatMap((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const id = (value as Record<string, unknown>).id;
    return typeof id === "string" && id.trim() ? [id.trim()] : [];
  })));
}

function duplicateApiNameIssues(registry: OntologyRegistryResponse): OntologyCatalogHealthIssue[] {
  const groups = new Map<string, { apiName: string; resourceScope: OntologyDefinitionScope; ids: Set<string> }>();
  for (const objectType of registry.objectTypes) {
    const apiName = stringField(objectType, "apiName");
    if (!apiName) continue;
    const key = scopedDefinitionKey({ ...objectType, id: apiName });
    const group = groups.get(key);
    if (group) group.ids.add(objectType.id);
    else groups.set(key, { apiName, resourceScope: ontologyDefinitionScope(objectType), ids: new Set([objectType.id]) });
  }
  const issues: OntologyCatalogHealthIssue[] = [];
  for (const { apiName, resourceScope, ids } of groups.values()) {
    if (ids.size < 2) continue;
    const evidence = [...ids].sort();
    issues.push({
      code: "duplicate_api_name",
      detail: `API name ${apiName} is shared by ${evidence.join(", ")}.`,
      resourceId: apiName,
      resourceKind: "object_type",
      resourceScope,
      severity: "error",
      blocksPublication: true,
      evidence
    });
  }
  return issues;
}

function sourceMappingHealthIssues(
  registry: OntologyRegistryResponse,
  now: string,
  staleAfterMs: number
): OntologyCatalogHealthIssue[] {
  const nowMs = Date.parse(now);
  const resolveTarget = ontologySourceMappingTargetResolver(registry.objectTypes);
  return registry.sourceMappings.flatMap((mapping) => {
    // Physical source discovery candidates belong to the mapping and cleanup
    // workspaces until they are bound to a semantic object type. Treating an
    // unpromoted candidate as active ontology health makes source inventory
    // age look like a semantic-model defect.
    if (!mapping.targetObjectTypeId?.trim() || (mapping.status === "stale" && mapping.promotion?.state === "superseded")) return [];
    const issues: OntologyCatalogHealthIssue[] = [];
    const source = registry.dataSources.find((candidate) => candidate.id === mapping.dataSourceId);
    if (!source) {
      issues.push(healthIssue("source_missing", mapping, "Backing data source is absent from the active registry.", true, [mapping.dataSourceId]));
    } else if (source.status === "blocked") {
      issues.push(healthIssue("source_inaccessible", mapping, "Backing data source is blocked or inaccessible.", true, source.evidence));
    }
    const observedAtMs = mapping.observedAt ? Date.parse(mapping.observedAt) : Number.NaN;
    if (Number.isFinite(nowMs) && Number.isFinite(observedAtMs) && nowMs - observedAtMs > staleAfterMs) {
      issues.push(healthIssue("source_stale", mapping, "Source mapping evidence is older than the allowed freshness window.", false, [mapping.observedAt!]));
    }
    if (mapping.mirrorGovernance?.schemaChange?.status === "changed" || mapping.status === "stale") {
      issues.push(healthIssue("source_schema_change", mapping, "Source schema drift requires mapping review.", true, mapping.evidence));
    }
    if (mapping.targetObjectTypeId) {
      const target = resolveTarget(mapping);
      if (!target) {
        issues.push(healthIssue("invalid_property_mapping", mapping, "Source mapping needs an existing, unambiguous target object type.", true, [mapping.targetObjectTypeId]));
      } else {
        const propertyIds = new Set(target.properties.map((property) => property.id));
        const invalid = mapping.fields.filter((field) => field.targetPropertyId && !propertyIds.has(field.targetPropertyId));
        if (invalid.length) {
          issues.push(healthIssue("invalid_property_mapping", mapping, "Source mapping references properties that do not exist on the target object type.", true, invalid.map((field) => field.targetPropertyId!)));
        }
      }
    }
    if (mapping.evidence.some(evidenceReportsNonUniquePrimaryKey)) {
      issues.push(healthIssue("primary_key_non_unique", mapping, "Backing source reports duplicate primary-key evidence.", true, mapping.evidence));
    }
    if (mapping.evidence.some(evidenceReportsNonDeterministicPrimaryKey)) {
      issues.push(healthIssue("primary_key_non_deterministic", mapping, "Backing source reports non-deterministic primary-key evidence.", true, mapping.evidence));
    }
    return issues;
  });
}

function evidenceReportsNonUniquePrimaryKey(evidence: string): boolean {
  const normalized = evidence.normalize("NFKC").toLowerCase();
  return /\bprimary[_ -]?key[_ -]?unique\s*[:=]\s*(?:false|no|0)\b/.test(normalized)
    || /\bduplicate(?:d)?\s+primary[_ -]?key(?:s|\s+(?:values?|rows?))?\b/.test(normalized)
    || /\bprimary[_ -]?keys?\s+(?:is|are|was|were)\s+(?:not[_ -]?unique|non[_ -]?unique|duplicated)\b/.test(normalized)
    || /\bprimary[_ -]?keys?.{0,24}\bduplicates?\s+(?:detected|found|present)\b/.test(normalized);
}

function evidenceReportsNonDeterministicPrimaryKey(evidence: string): boolean {
  const normalized = evidence.normalize("NFKC").toLowerCase();
  return /\bprimary[_ -]?key[_ -]?deterministic\s*[:=]\s*(?:false|no|0)\b/.test(normalized)
    || /\bnon[_ -]?deterministic\s+primary[_ -]?keys?\b/.test(normalized)
    || /\bprimary[_ -]?keys?\s+(?:is|are|was|were)\s+non[_ -]?deterministic\b/.test(normalized);
}

function indexingHealthIssues(registry: OntologyRegistryResponse): OntologyCatalogHealthIssue[] {
  return registry.objectTypes.flatMap((objectType) => {
    const count = numberField(objectType, "indexingIssueCount");
    return count && count > 0 ? [{
      code: "indexing_failed" as const,
      detail: `Object type has ${count} unresolved indexing issue(s).`,
      resourceId: objectType.id,
      resourceKind: "object_type" as const,
      resourceScope: ontologyDefinitionScope(objectType),
      severity: "error" as const,
      blocksPublication: true,
      evidence: [`indexingIssueCount=${count}`]
    }] : [];
  });
}

function healthIssue(
  code: OntologyCatalogHealthIssue["code"],
  mapping: OntologySourceMappingDefinition,
  detail: string,
  blocksPublication: boolean,
  evidence: string[]
): OntologyCatalogHealthIssue {
  return {
    code,
    detail,
    resourceId: mapping.id,
    resourceKind: "source_mapping",
    severity: blocksPublication ? "error" : "warning",
    blocksPublication,
    evidence
  };
}

function dedupeHealthIssues(issues: OntologyCatalogHealthIssue[]): OntologyCatalogHealthIssue[] {
  const result = new Map<string, OntologyCatalogHealthIssue>();
  for (const issue of issues) result.set(ontologyHealthIssueId(issue), issue);
  return Array.from(result.values());
}

function ontologyHealthIssueId(issue: OntologyCatalogHealthIssue): string {
  const scope = issue.resourceScope;
  return `ontology-health-${sha256(stableSerialize({
    code: issue.code,
    resourceId: issue.resourceId,
    resourceKind: issue.resourceKind,
    ...(scope && Object.keys(scope).length ? { resourceScope: scope } : {}),
    evidence: [...issue.evidence].sort()
  })).slice(0, 24)}`;
}

function stringField(value: unknown, key: string): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const field = (value as Record<string, unknown>)[key];
  return typeof field === "string" && field.trim() ? field.trim() : undefined;
}

function numberField(value: unknown, key: string): number | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const field = (value as Record<string, unknown>)[key];
  return typeof field === "number" && Number.isFinite(field) ? field : undefined;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function stableSerialize(value: unknown): string {
  return JSON.stringify(stableValue(value));
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, item]) => [key, stableValue(item)]));
}

export const ontologyLifecycleInternals = {
  ontologyHealthIssueId,
  stableSerialize
};
