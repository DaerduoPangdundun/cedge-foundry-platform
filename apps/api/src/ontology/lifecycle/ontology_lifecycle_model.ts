import { createHash } from "node:crypto";
import type {
  OntologyActiveVersion,
  OntologyCatalogHealthIssue,
  OntologyHealthObservation,
  OntologyHealthResponse,
  OntologyObjectTypeDefinition,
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
  PlatformOntologyVersionActivateOperation
} from "../storage/platform_ontology_definition_persistence.js";
import { buildOntologyCatalogRouteResponse } from "../registry/ontology_catalog_model.js";

const ONTOLOGY_NAMESPACE = "foundry";
const DEFAULT_SOURCE_STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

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
    versions
  };
}

export async function ontologyHealthResponse(
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope = {},
  limit = 1000,
  namespace = ONTOLOGY_NAMESPACE,
  registry?: OntologyRegistryResponse,
  visibleResources: OntologyHealthVisibleResources = {}
): Promise<OntologyHealthResponse> {
  const store = persistence.ontologyDefinitions;
  if (!store?.getActiveVersion || !store.listHealthObservations) throw new OntologyLifecycleError("ontology health persistence is unavailable", 503);
  const [activeVersion, persistedObservations] = await Promise.all([
    store.getActiveVersion(namespace, tenant),
    store.listHealthObservations(namespace, limit, tenant)
  ]);
  const observations = registry
    ? ontologyHealthObservationsForRegistry(persistedObservations, registry, visibleResources)
    : persistedObservations;
  return {
    ok: true,
    kind: "ontology_health",
    generatedAt: new Date().toISOString(),
    ...(activeVersion ? { activeVersion } : {}),
    summary: ontologyHealthSummary(observations),
    observations
  };
}

export interface OntologyHealthVisibleResources {
  actionTypeIds?: ReadonlySet<string>;
  functionIds?: ReadonlySet<string>;
  ontologyVersionIds?: ReadonlySet<string>;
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
  const resourceIds = {
    object_type: new Set(registry.objectTypes.map((resource) => resource.id)),
    link_type: new Set(registry.links.map((resource) => resource.id)),
    source_mapping: new Set(registry.sourceMappings.map((resource) => resource.id)),
    interface: registry.interfaces ? new Set(registry.interfaces.map((resource) => resource.id)) : undefined
  };
  return observations.flatMap((observation) => {
    let visible = false;
    if (observation.resourceKind === "runtime" || observation.resourceKind === "working_state") visible = true;
    if (observation.resourceKind === "object_type" && resourceIds.object_type.has(observation.resourceId)) visible = true;
    if (observation.resourceKind === "object_type" && observation.code === "duplicate_api_name") {
      visible = observation.evidence.some((resourceId) => resourceIds.object_type.has(resourceId));
    }
    if (observation.resourceKind === "link_type") visible = resourceIds.link_type.has(observation.resourceId);
    if (observation.resourceKind === "source_mapping") visible = resourceIds.source_mapping.has(observation.resourceId);
    if (observation.resourceKind === "interface") {
      visible = resourceIds.interface ? resourceIds.interface.has(observation.resourceId) : true;
    }
    // Action and Logic definitions are separate registries. A project-scoped
    // caller must provide the already-authorized IDs; otherwise fail closed
    // instead of exposing an unrelated action/function health record.
    if (observation.resourceKind === "action_type") {
      visible = visibleResources.actionTypeIds?.has(observation.resourceId) ?? false;
    }
    if (observation.resourceKind === "function") {
      visible = visibleResources.functionIds?.has(observation.resourceId) ?? false;
    }
    if (!visible) return [];
    const ontologyVersionId = observation.ontologyVersionId;
    if (!ontologyVersionId || visibleResources.ontologyVersionIds?.has(ontologyVersionId)) {
      return [observation];
    }
    const { ontologyVersionId: _hiddenVersionId, ...redactedObservation } = observation;
    return [redactedObservation];
  });
}

/**
 * Health observations are persisted by namespace. Ontology Manager reads and
 * evaluates a project-scoped registry, so project evaluations must not share
 * the tenant-wide health namespace with another project. Keep the unscoped
 * namespace for platform-admin/global evaluations and isolate project data
 * with a deterministic, URL-safe suffix.
 */
export function ontologyHealthPersistenceNamespace(namespace: string, projectId?: string): string {
  const base = namespace.trim() || ONTOLOGY_NAMESPACE;
  const project = projectId?.trim();
  return project ? `${base}::project::${encodeURIComponent(project)}` : base;
}

export function ontologyHealthObservations(
  registry: OntologyRegistryResponse,
  options: { now?: string; ontologyVersionId?: string; sourceStaleAfterMs?: number } = {}
): OntologyHealthObservation[] {
  const now = options.now ?? new Date().toISOString();
  const issues: OntologyCatalogHealthIssue[] = [...buildOntologyCatalogRouteResponse(registry).healthIssues];
  issues.push(...duplicateApiNameIssues(registry));
  issues.push(...sourceMappingHealthIssues(registry, now, options.sourceStaleAfterMs ?? DEFAULT_SOURCE_STALE_AFTER_MS));
  issues.push(...indexingHealthIssues(registry));
  if (!registry.configuration.validation.ok) {
    issues.push({
      code: "runtime_registry_diverged",
      detail: "The active runtime registry failed validation and cannot be treated as the published semantic truth.",
      resourceId: registry.version,
      resourceKind: "runtime",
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
  input: { evaluatedAt?: string; activeVersionId?: string; namespace?: string; tenant?: PlatformTenantScope } = {}
): PlatformOntologyHealthObservationsReplaceOperation {
  const evaluatedAt = input.evaluatedAt ?? new Date().toISOString();
  return {
    kind: "ontology-health.observations.replace",
    namespace: input.namespace ?? ONTOLOGY_NAMESPACE,
    ...input.tenant,
    ...(input.activeVersionId ? { activeVersionId: input.activeVersionId } : {}),
    evaluatedAt,
    observations: ontologyHealthObservations(registry, {
      now: evaluatedAt,
      ...(input.activeVersionId ? { ontologyVersionId: input.activeVersionId } : {})
    })
  };
}

export function buildSourcePromotionDraft(input: {
  registry: OntologyRegistryResponse;
  mappingId: string;
  request: OntologySourcePromotionRequest;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  actor: string;
  now?: string;
}): FoundryConfigDraftCreateRequest {
  const now = input.now ?? new Date().toISOString();
  const mapping = input.registry.sourceMappings.find((candidate) => candidate.id === input.mappingId);
  if (!mapping) throw new OntologyLifecycleError(`unknown source mapping: ${input.mappingId}`, 404);
  if (mapping.projectId && mapping.projectId !== input.projectId) {
    throw new OntologyLifecycleError("source mapping is outside the requested project", 404);
  }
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
  const dataSource = input.registry.dataSources.find((candidate) => candidate.id === mapping.dataSourceId);
  if (!dataSource || dataSource.status !== "ready") {
    throw new OntologyLifecycleError("backing data source is missing or not ready", 409, {
      dataSourceId: mapping.dataSourceId,
      status: dataSource?.status ?? "missing"
    });
  }
  const requestedTarget = input.request.targetObjectType;
  const inheritedTarget = input.registry.objectTypes.find((candidate) => candidate.id === input.request.targetObjectTypeId);
  const target = requestedTarget ?? inheritedTarget;
  if (!target || target.id !== input.request.targetObjectTypeId) {
    throw new OntologyLifecycleError("target object type must exist or be supplied explicitly", 400, {
      targetObjectTypeId: input.request.targetObjectTypeId
    });
  }
  const fields = normalizedPromotionFields(input.request.fieldMappings ?? mapping.fields);
  assertPromotionFieldCompatibility(mapping, target, fields, input.request);
  const primaryKeyField = input.request.primaryKeyField
    ?? mapping.primaryKeyField
    ?? fields.find((field) => field.targetPropertyId === target.primaryKey)?.sourceField;
  const displayField = input.request.displayField
    ?? mapping.displayField
    ?? fields.find((field) => field.targetPropertyId === target.displayField)?.sourceField;
  const scope = {
    projectId: input.projectId,
    ...(input.resourceId ? { resourceId: input.resourceId } : {}),
    ...(input.resourceType ? { resourceType: input.resourceType } : {}),
    projectBinding: {
      projectId: input.projectId,
      ...(input.resourceId ? { resourceId: input.resourceId } : {}),
      ...(input.resourceType ? { resourceType: input.resourceType } : {})
    }
  };
  const scopedTarget: OntologyObjectTypeDefinition = {
    ...target,
    ...scope,
    dataSources: Array.from(new Set([...target.dataSources, mapping.dataSourceId])),
    properties: target.properties.map((property) => {
      const field = fields.find((candidate) => candidate.targetPropertyId === property.id);
      return field ? { ...property, sourceField: field.sourceField } : property;
    })
  };
  const previousMappings = input.registry.sourceMappings
    .filter((candidate) => candidate.id !== mapping.id && candidate.targetObjectTypeId === target.id && candidate.status === "active")
    .map((candidate) => ({
      ...candidate,
      status: "stale" as const,
      promotion: {
        ...(candidate.promotion ?? { targetObjectTypeId: target.id }),
        state: "superseded" as const
      }
    }));
  const promotedMapping: OntologySourceMappingDefinition = {
    ...mapping,
    ...scope,
    status: "active",
    targetObjectTypeId: target.id,
    ...(primaryKeyField ? { primaryKeyField } : {}),
    ...(displayField ? { displayField } : {}),
    fields,
    promotion: {
      state: "active",
      targetObjectTypeId: target.id,
      requestedAt: now,
      requestedBy: input.actor,
      ...(previousMappings[0]?.id ? { previousMappingId: previousMappings[0].id } : {})
    }
  };
  return {
    kind: "ontology",
    title: input.request.title?.trim() || `Promote ${mapping.id} to ${target.id}`,
    createdBy: input.actor,
    projectId: input.projectId,
    ...(input.resourceId ? { resourceId: input.resourceId } : {}),
    ...(input.resourceType ? { resourceType: input.resourceType } : {}),
    notes: input.request.notes ?? [],
    payload: {
      operation: "source_mapping_promotion",
      ...scope,
      sourcePromotion: {
        sourceMappingId: mapping.id,
        targetObjectTypeId: target.id,
        requestedAt: now,
        requestedBy: input.actor,
        expectedSchemaDigest: input.request.expectedSchemaDigest ?? mapping.schemaDigest
      },
      objectTypes: [scopedTarget],
      dataSources: [{ ...dataSource, ...scope }],
      sourceMappings: [...previousMappings, promotedMapping]
    }
  };
}

function assertPromotionFieldCompatibility(
  mapping: OntologySourceMappingDefinition,
  target: OntologyObjectTypeDefinition,
  fields: OntologySourceFieldMapping[],
  request: OntologySourcePromotionRequest
): void {
  if (!fields.length) throw new OntologyLifecycleError("source promotion requires explicit field mappings", 400);
  const sourceFields = new Set(mapping.fields.map((field) => field.sourceField));
  const targetProperties = new Set(target.properties.map((property) => property.id));
  const sourceSeen = new Set<string>();
  const targetSeen = new Set<string>();
  for (const field of fields) {
    if (!sourceFields.has(field.sourceField)) {
      throw new OntologyLifecycleError(`unknown source field: ${field.sourceField}`, 400);
    }
    if (!field.targetPropertyId || !targetProperties.has(field.targetPropertyId)) {
      throw new OntologyLifecycleError(`unknown target property: ${field.targetPropertyId ?? "missing"}`, 400);
    }
    if (sourceSeen.has(field.sourceField) || targetSeen.has(field.targetPropertyId)) {
      throw new OntologyLifecycleError("source promotion field mappings must be one-to-one", 400);
    }
    sourceSeen.add(field.sourceField);
    targetSeen.add(field.targetPropertyId);
  }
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
}

function normalizedPromotionFields(fields: OntologySourceFieldMapping[]): OntologySourceFieldMapping[] {
  return fields
    .filter((field) => field.sourceField.trim())
    .map((field) => ({
      ...field,
      sourceField: field.sourceField.trim(),
      ...(field.targetPropertyId?.trim() ? { targetPropertyId: field.targetPropertyId.trim() } : {})
    }));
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
  const groups = new Map<string, string[]>();
  for (const objectType of registry.objectTypes) {
    const apiName = stringField(objectType, "apiName");
    if (!apiName) continue;
    groups.set(apiName, [...(groups.get(apiName) ?? []), objectType.id]);
  }
  return Array.from(groups.entries()).flatMap(([apiName, ids]) => ids.length > 1 ? [{
    code: "duplicate_api_name" as const,
    detail: `API name ${apiName} is shared by ${ids.join(", ")}.`,
    resourceId: apiName,
    resourceKind: "object_type" as const,
    severity: "error" as const,
    blocksPublication: true,
    evidence: ids
  }] : []);
}

function sourceMappingHealthIssues(
  registry: OntologyRegistryResponse,
  now: string,
  staleAfterMs: number
): OntologyCatalogHealthIssue[] {
  const nowMs = Date.parse(now);
  return registry.sourceMappings.flatMap((mapping) => {
    // Physical source discovery candidates belong to the mapping and cleanup
    // workspaces until they are bound to a semantic object type. Treating an
    // unpromoted candidate as active ontology health makes source inventory
    // age look like a semantic-model defect.
    if (!mapping.targetObjectTypeId?.trim()) return [];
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
      const target = registry.objectTypes.find((candidate) => candidate.id === mapping.targetObjectTypeId);
      if (!target) {
        issues.push(healthIssue("invalid_property_mapping", mapping, "Source mapping targets an unknown semantic object type.", true, [mapping.targetObjectTypeId]));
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
  return `ontology-health-${sha256(stableSerialize({
    code: issue.code,
    resourceId: issue.resourceId,
    resourceKind: issue.resourceKind,
    evidence: [...issue.evidence].sort()
  })).slice(0, 24)}`;
}

function ontologyHealthSummary(observations: OntologyHealthObservation[]): OntologyHealthResponse["summary"] {
  return {
    total: observations.length,
    open: observations.filter((item) => item.status === "open").length,
    acknowledged: observations.filter((item) => item.status === "acknowledged").length,
    resolved: observations.filter((item) => item.status === "resolved").length,
    waived: observations.filter((item) => item.status === "waived").length,
    blocking: observations.filter((item) => item.blocksPublication && (item.status === "open" || item.status === "acknowledged")).length,
    errors: observations.filter((item) => item.severity === "error" && item.status !== "resolved").length,
    warnings: observations.filter((item) => item.severity === "warning" && item.status !== "resolved").length
  };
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
