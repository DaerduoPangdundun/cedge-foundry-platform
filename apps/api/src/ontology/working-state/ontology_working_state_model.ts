import type {
  OntologySchemaBreakingChange,
  OntologySchemaMigrationInstruction,
  OntologySchemaMigrationPlan,
  OntologyRegistryResponse,
  OntologyWorkingState,
  OntologyWorkingStateConflict,
  OntologyWorkingStateConflictResolution,
  OntologyWorkingStateConflictResolutionRecord,
  OntologyWorkingStateMetadata,
  OntologyWorkingStatePolicyIssue,
  OntologyWorkingStateProtectionPolicy,
  OntologyWorkingStateResourceKind,
  OntologyWorkingStateResourceRef,
  OntologyWorkingStateResourceReview,
  OntologyWorkingStateResourceSnapshot,
  OntologyWorkingStateResponse,
  OntologyWorkingStatesResponse
} from "#shared/ontology";
import type { ActionTypeRegistryResponse } from "#shared/actions";
import { normalizedOntologyPhysicalType } from "#shared/ontology";
import type {
  FoundryConfigDraftKind,
  FoundryConfigDraftRecord,
  FoundryConfigValidation
} from "#shared/foundry-config";
import { validatePlatformOntologyPromotion } from "../promotion/platform_ontology_promotion_validation.js";
import { isExactlyScopedOntologyDeletion, isOntologyDefinitionDeletionPayload } from "../promotion/platform_ontology_promotion_apply.js";
import { projectScopeFields } from "../promotion/platform_ontology_promotion_validation_payload.js";
import { refreshResolvedOntologyLinkChangeImpact } from "../change-impact/platform_ontology_link_change_impact_validation.js";
import { canonicalOntologyGroupId } from "../registry/ontology_resource_derivation.js";

export const ONTOLOGY_WORKING_STATE_UNAVAILABLE_VERSION = "ontology-version-unavailable";

type OntologyDraftKind = Extract<FoundryConfigDraftKind, "ontology_object_type" | "ontology" | "action_type">;

interface OntologyResourceSpec {
  kind: Exclude<OntologyWorkingStateResourceKind, "ontology">;
  collectionKey: keyof OntologyRegistryResponse;
  payloadKey: string;
  idCollectionKey: string;
  singularKey: string;
}

type OntologyResourcePayloadSpec = Pick<OntologyResourceSpec, "payloadKey" | "idCollectionKey" | "singularKey">;

const ONTOLOGY_RESOURCE_SPECS: OntologyResourceSpec[] = [
  { kind: "object_type", collectionKey: "objectTypes", payloadKey: "objectTypes", idCollectionKey: "objectTypeIds", singularKey: "objectType" },
  { kind: "link_type", collectionKey: "links", payloadKey: "links", idCollectionKey: "linkIds", singularKey: "link" },
  { kind: "data_source", collectionKey: "dataSources", payloadKey: "dataSources", idCollectionKey: "dataSourceIds", singularKey: "dataSource" },
  { kind: "source_mapping", collectionKey: "sourceMappings", payloadKey: "sourceMappings", idCollectionKey: "sourceMappingIds", singularKey: "sourceMapping" },
  { kind: "query_pattern", collectionKey: "queryPatterns", payloadKey: "queryPatterns", idCollectionKey: "queryPatternIds", singularKey: "queryPattern" },
  { kind: "shared_property", collectionKey: "sharedProperties", payloadKey: "sharedProperties", idCollectionKey: "sharedPropertyIds", singularKey: "sharedProperty" },
  { kind: "group", collectionKey: "groups", payloadKey: "groups", idCollectionKey: "groupIds", singularKey: "group" },
  { kind: "interface", collectionKey: "interfaces", payloadKey: "interfaces", idCollectionKey: "interfaceIds", singularKey: "interface" },
  { kind: "value_type", collectionKey: "valueTypes", payloadKey: "valueTypes", idCollectionKey: "valueTypeIds", singularKey: "valueType" },
  { kind: "ontology_code_repository", collectionKey: "ontologyCodeRepositories", payloadKey: "ontologyCodeRepositories", idCollectionKey: "ontologyCodeRepositoryIds", singularKey: "ontologyCodeRepository" }
];

const PROTECTED_ONTOLOGY_RESOURCE_KINDS = new Set<OntologyWorkingStateResourceKind>([
  "object_type",
  "action_type",
  "link_type",
  "shared_property",
  "interface"
]);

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
    ? value.map(stringValue).filter(Boolean)
    : [];
}

function upperFirst(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function resourceRef(
  kind: OntologyWorkingStateResourceKind,
  id: string,
  value?: Record<string, unknown>
): OntologyWorkingStateResourceRef {
  const label = stringValue(value?.label) || stringValue(value?.title) || stringValue(value?.name);
  const projectBinding = isRecord(value?.projectBinding) ? value.projectBinding : {};
  const projectId = stringValue(value?.projectId) || stringValue(projectBinding.projectId);
  const resourceId = stringValue(value?.resourceId) || stringValue(projectBinding.resourceId);
  const resourceType = stringValue(value?.resourceType) || stringValue(projectBinding.resourceType);
  return {
    kind,
    id,
    ...(label ? { label } : {}),
    ...(projectId ? { projectId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {})
  };
}

function resourceKey(resource: OntologyWorkingStateResourceRef): string {
  return [
    resource.projectId ?? "global",
    resource.resourceType ?? "*",
    resource.resourceId ?? "*",
    resource.kind,
    resource.id
  ].join(":");
}

function workingStateResourceRef(
  kind: OntologyWorkingStateResourceKind,
  id: string,
  payload: Record<string, unknown>,
  candidate: Record<string, unknown>
): OntologyWorkingStateResourceRef {
  if (supportsExactDeletion(kind) && isExactlyScopedOntologyDeletion(candidate)) return resourceRef(kind, id, candidate);
  const scope = projectScopeFields(candidate, projectScopeFields(payload));
  return resourceRef(kind, id, { ...payload, ...candidate, ...scope });
}

function supportsExactDeletion(kind: OntologyWorkingStateResourceKind): boolean {
  return kind === "object_type" || kind === "link_type";
}

function protectionPolicy(resource: OntologyWorkingStateResourceRef): OntologyWorkingStateProtectionPolicy {
  return {
    policyId: `ontology-project-policy:${resourceKey(resource)}`,
    resource,
    permissionModel: "project",
    protected: PROTECTED_ONTOLOGY_RESOURCE_KINDS.has(resource.kind),
    requiredApprovals: 1,
    requireDistinctApprover: true
  };
}

export function ontologyWorkingStateProtectionPolicies(
  metadata: Pick<OntologyWorkingStateMetadata, "affectedResources" | "protectionPolicies">
): OntologyWorkingStateProtectionPolicy[] {
  const configured = metadata.protectionPolicies ?? [];
  const byResource = new Map(configured.map((policy) => [resourceKey(policy.resource), policy]));
  return metadata.affectedResources.map((resource) => byResource.get(resourceKey(resource)) ?? protectionPolicy(resource));
}

function resourceReviews(draft: FoundryConfigDraftRecord): OntologyWorkingStateResourceReview[] {
  return draft.review?.resourceReviews ?? [];
}

export function ontologyWorkingStatePolicyIssues(
  draft: FoundryConfigDraftRecord,
  metadata: OntologyWorkingStateMetadata
): OntologyWorkingStatePolicyIssue[] {
  const reviews = resourceReviews(draft);
  const issues: OntologyWorkingStatePolicyIssue[] = [];
  for (const policy of ontologyWorkingStateProtectionPolicies(metadata)) {
    if (!policy.resource.projectId) {
      issues.push({
        code: "project_permissioning_required",
        severity: "error",
        resource: policy.resource,
        policyId: policy.policyId,
        detail: `${policy.resource.kind} ${policy.resource.id} must be saved in a project before it can be reviewed or published.`,
        blocksPublication: true
      });
      continue;
    }
    const decisions = reviews.filter((review) => resourceKey(review.resource) === resourceKey(policy.resource));
    const rejection = decisions.find((review) => review.decision === "rejected");
    if (rejection) {
      issues.push({
        code: "resource_review_rejected",
        severity: "error",
        resource: policy.resource,
        policyId: policy.policyId,
        detail: `${policy.resource.kind} ${policy.resource.id} was rejected by ${rejection.reviewer}.`,
        blocksPublication: true
      });
      continue;
    }
    const distinctApprovals = new Set(
      decisions
        .filter((review) => review.decision === "approved" && (
          !policy.requireDistinctApprover
          || review.reviewer !== draft.createdBy
          || review.administrativeOverride === true
        ))
        .map((review) => review.reviewer)
    );
    if (distinctApprovals.size < policy.requiredApprovals) {
      issues.push({
        code: "resource_approval_required",
        severity: "error",
        resource: policy.resource,
        policyId: policy.policyId,
        detail: `${policy.resource.kind} ${policy.resource.id} requires ${policy.requiredApprovals} approval(s) from reviewer(s) other than the author.`,
        blocksPublication: true
      });
    }
  }
  return issues;
}

export function applyOntologyWorkingStateResourceReview(
  draft: FoundryConfigDraftRecord,
  requestedResource: OntologyWorkingStateResourceRef,
  review: Omit<OntologyWorkingStateResourceReview, "resource">,
  options: { allowAuthorReview?: boolean } = {}
): FoundryConfigDraftRecord {
  return applyOntologyWorkingStateResourceReviews(draft, [requestedResource], review, options).draft;
}

export function applyOntologyWorkingStateResourceReviews(
  draft: FoundryConfigDraftRecord,
  requestedResources: readonly OntologyWorkingStateResourceRef[],
  review: Omit<OntologyWorkingStateResourceReview, "resource">,
  options: { allowAuthorReview?: boolean } = {}
): { draft: FoundryConfigDraftRecord; policies: OntologyWorkingStateProtectionPolicy[] } {
  if (!draft.ontologyWorkingState) throw new Error("ontology working state metadata is unavailable");
  if (!requestedResources.length) throw new Error("at least one ontology resource is required for review");

  const policiesByResource = new Map<string, OntologyWorkingStateProtectionPolicy[]>();
  for (const policy of ontologyWorkingStateProtectionPolicies(draft.ontologyWorkingState)) {
    const key = `${policy.resource.kind}:${policy.resource.id}`;
    const group = policiesByResource.get(key);
    if (group) group.push(policy);
    else policiesByResource.set(key, [policy]);
  }

  const selected = new Map<string, OntologyWorkingStateProtectionPolicy>();
  for (const resource of requestedResources) {
    const candidates = policiesByResource.get(`${resource.kind}:${resource.id}`) ?? [];
    const exact = resource.projectId ? candidates.filter((policy) =>
      policy.resource.projectId === resource.projectId
      && policy.resource.resourceId === resource.resourceId
      && policy.resource.resourceType === resource.resourceType
    ) : [];
    const matches = exact.length ? exact : candidates.filter((policy) =>
      (!resource.projectId || policy.resource.projectId === resource.projectId)
      && (!resource.resourceId || policy.resource.resourceId === resource.resourceId)
      && (!resource.resourceType || policy.resource.resourceType === resource.resourceType)
    );
    if (matches.length !== 1) throw new Error("reviewed ontology resource is not uniquely affected by this working state");
    const policy = matches[0]!;
    if (!policy.resource.projectId) throw new Error("ontology resource must use project permissioning before review");
    if (policy.requireDistinctApprover && review.reviewer === draft.createdBy && !options.allowAuthorReview) {
      throw new Error("ontology working state authors cannot approve or reject their own resource changes");
    }
    const key = resourceKey(policy.resource);
    if (selected.has(key)) throw new Error("each ontology resource may be reviewed only once per request");
    selected.set(key, policy);
  }

  const policies = [...selected.values()];
  const previous = resourceReviews(draft).filter((candidate) =>
    candidate.reviewer !== review.reviewer || !selected.has(resourceKey(candidate.resource))
  );
  const submitted = policies.map(({ resource }) => ({
    ...review,
    resource,
    ...(options.allowAuthorReview ? { administrativeOverride: true } : {})
  }));
  return {
    draft: {
      ...draft,
      review: {
        ...draft.review,
        resourceReviews: [...previous, ...submitted]
          .sort((left, right) => resourceKey(left.resource).localeCompare(resourceKey(right.resource)) || left.reviewer.localeCompare(right.reviewer))
      }
    },
    policies
  };
}

function deletionShorthandKeys(spec: OntologyResourcePayloadSpec): string[] {
  return [`deleted${upperFirst(spec.payloadKey)}`, `deleted${upperFirst(spec.idCollectionKey)}`, `remove${upperFirst(spec.payloadKey)}`];
}

function deletionIds(payload: Record<string, unknown>, spec: OntologyResourcePayloadSpec): string[] {
  const deletions = isRecord(payload.deletions) ? payload.deletions : {};
  return [
    ...deletionShorthandKeys(spec).flatMap((key) => stringArray(payload[key])),
    ...stringArray(deletions[spec.payloadKey]),
    ...stringArray(deletions[spec.idCollectionKey]),
    ...recordArray(deletions[spec.payloadKey]).map((item) => stringValue(item.id)),
    ...recordArray(deletions[spec.singularKey]).map((item) => stringValue(item.id))
  ].filter(Boolean);
}

const ACTION_TYPE_PAYLOAD_SPEC = {
  kind: "action_type" as const,
  payloadKey: "actionTypes",
  idCollectionKey: "actionTypeIds",
  singularKey: "actionType"
};

function actionTypeDeletionIds(payload: Record<string, unknown>): string[] {
  const deletions = isRecord(payload.deletions) ? payload.deletions : {};
  return [
    ...stringArray(payload.deletedActionTypes),
    ...stringArray(payload.deletedActionTypeIds),
    ...stringArray(payload.removeActionTypes),
    ...stringArray(deletions.actionTypes),
    ...stringArray(deletions.actionTypeIds),
    ...recordArray(deletions.actionTypes).map((item) => stringValue(item.id)),
    ...recordArray(deletions.actionType).map((item) => stringValue(item.id))
  ].filter(Boolean);
}

export function ontologyWorkingStateAffectedResources(
  kind: OntologyDraftKind,
  payload: Record<string, unknown>
): OntologyWorkingStateResourceRef[] {
  if (kind === "ontology_object_type") {
    const id = stringValue(payload.id);
    return id ? [resourceRef("object_type", id, payload)] : [resourceRef("ontology", "ontology", payload)];
  }
  if (kind === "action_type") {
    const id = stringValue(payload.id);
    return id ? [resourceRef("action_type", id, payload)] : [resourceRef("ontology", "ontology", payload)];
  }

  const resources = new Map<string, OntologyWorkingStateResourceRef>();
  for (const spec of ONTOLOGY_RESOURCE_SPECS) {
    const candidates = [
      ...recordArray(payload[spec.payloadKey]),
      ...(isRecord(payload[spec.singularKey]) ? [payload[spec.singularKey] as Record<string, unknown>] : [])
    ];
    const exactDeletionIds = new Set<string>();
    for (const candidate of candidates) {
      const id = stringValue(candidate.id);
      if (!id) continue;
      if (supportsExactDeletion(spec.kind) && isExactlyScopedOntologyDeletion(candidate)) exactDeletionIds.add(id);
      const ref = workingStateResourceRef(spec.kind, id, payload, candidate);
      resources.set(resourceKey(ref), ref);
    }
    for (const id of deletionIds(payload, spec)) {
      if (exactDeletionIds.has(id)) continue;
      const ref = resourceRef(spec.kind, id, payload);
      const key = resourceKey(ref);
      if (!resources.has(key)) resources.set(key, ref);
    }
  }
  const actionCandidates = [
    ...recordArray(payload[ACTION_TYPE_PAYLOAD_SPEC.payloadKey]),
    ...(isRecord(payload[ACTION_TYPE_PAYLOAD_SPEC.singularKey])
      ? [payload[ACTION_TYPE_PAYLOAD_SPEC.singularKey] as Record<string, unknown>]
      : [])
  ];
  for (const candidate of actionCandidates) {
    const id = stringValue(candidate.id);
    if (!id) continue;
    const ref = resourceRef("action_type", id, { ...payload, ...candidate });
    resources.set(resourceKey(ref), ref);
  }
  for (const id of actionTypeDeletionIds(payload)) {
    const ref = resourceRef("action_type", id, payload);
    const key = resourceKey(ref);
    if (!resources.has(key)) resources.set(key, ref);
  }
  return resources.size
    ? [...resources.values()].sort((left, right) => left.kind.localeCompare(right.kind) || left.id.localeCompare(right.id))
    : [resourceRef("ontology", "ontology", payload)];
}

function registryResource(
  registry: OntologyRegistryResponse | undefined,
  actions: ActionTypeRegistryResponse | undefined,
  resource: OntologyWorkingStateResourceRef
): Record<string, unknown> | undefined {
  if (resource.kind === "ontology") return undefined;
  if (resource.kind === "action_type") {
    const candidates = (actions?.actionTypes ?? []).filter((candidate) => candidate.id === resource.id);
    const exact = candidates.find((candidate) => {
      const binding = candidate.projectBinding;
      return (candidate.projectId ?? binding?.projectId ?? "") === (resource.projectId ?? "")
        && (candidate.resourceId ?? binding?.resourceId ?? "") === (resource.resourceId ?? "")
        && (candidate.resourceType ?? binding?.resourceType ?? "") === (resource.resourceType ?? "");
    });
    const inherited = candidates.find((candidate) => {
      const binding = candidate.projectBinding;
      return !(candidate.projectId ?? binding?.projectId)
        && !(candidate.resourceId ?? binding?.resourceId)
        && !(candidate.resourceType ?? binding?.resourceType);
    });
    return (exact ?? inherited) as unknown as Record<string, unknown> | undefined;
  }
  if (!registry) return undefined;
  const spec = ONTOLOGY_RESOURCE_SPECS.find((candidate) => candidate.kind === resource.kind);
  if (!spec) return undefined;
  const collection = registry[spec.collectionKey];
  if (!Array.isArray(collection)) return undefined;
  const resourceId = resource.kind === "group" ? canonicalOntologyGroupId(resource.id) : resource.id;
  const candidates: Record<string, unknown>[] = [];
  for (const candidate of collection as unknown[]) {
    if (!isRecord(candidate)) continue;
    const id = stringValue(candidate.id);
    if ((resource.kind === "group" ? canonicalOntologyGroupId(id) : id) === resourceId) candidates.push(candidate);
  }
  const exact = candidates.find((candidate) => {
    const binding = isRecord(candidate.projectBinding) ? candidate.projectBinding : {};
    const candidateProjectId = stringValue(candidate.projectId) || stringValue(binding.projectId);
    const candidateResourceId = stringValue(candidate.resourceId) || stringValue(binding.resourceId);
    const candidateResourceType = stringValue(candidate.resourceType) || stringValue(binding.resourceType);
    return candidateProjectId === (resource.projectId ?? "")
      && candidateResourceId === (resource.resourceId ?? "")
      && candidateResourceType === (resource.resourceType ?? "");
  });
  const inherited = candidates.find((candidate) => {
    const binding = isRecord(candidate.projectBinding) ? candidate.projectBinding : {};
    return !(stringValue(candidate.projectId) || stringValue(binding.projectId))
      && !(stringValue(candidate.resourceId) || stringValue(binding.resourceId))
      && !(stringValue(candidate.resourceType) || stringValue(binding.resourceType));
  });
  return exact ?? inherited;
}

function snapshotsForResources(
  resources: OntologyWorkingStateResourceRef[],
  registry: OntologyRegistryResponse | undefined,
  actions?: ActionTypeRegistryResponse
): OntologyWorkingStateResourceSnapshot[] {
  return resources.map((resource) => {
    if (resource.kind === "ontology") return { resource, exists: true };
    const value = registryResource(registry, actions, resource);
    return value ? { resource, exists: true, value } : { resource, exists: false };
  });
}

function workingStateRegistryVersion(
  resources: OntologyWorkingStateResourceRef[],
  registry: OntologyRegistryResponse | undefined,
  actions?: ActionTypeRegistryResponse
): string {
  const includesActionTypes = resources.some((resource) => resource.kind === "action_type");
  const includesOntologyResources = resources.some((resource) => resource.kind !== "action_type");
  const ontologyVersion = registry?.version || ONTOLOGY_WORKING_STATE_UNAVAILABLE_VERSION;
  const actionVersion = actions?.version || ONTOLOGY_WORKING_STATE_UNAVAILABLE_VERSION;
  if (includesActionTypes && includesOntologyResources) return `ontology:${ontologyVersion}|actions:${actionVersion}`;
  if (includesActionTypes) return actionVersion;
  return ontologyVersion;
}

export function createOntologyWorkingStateMetadata(
  kind: OntologyDraftKind,
  payload: Record<string, unknown>,
  registry: OntologyRegistryResponse | undefined,
  actions?: ActionTypeRegistryResponse
): OntologyWorkingStateMetadata {
  const affectedResources = ontologyWorkingStateAffectedResources(kind, payload);
  const baseVersion = workingStateRegistryVersion(affectedResources, registry, actions);
  return {
    baseVersion,
    ...(stringValue(payload.branchId) ? { branchId: stringValue(payload.branchId) } : {}),
    affectedResources,
    baseSnapshots: snapshotsForResources(affectedResources, registry, actions),
    protectionPolicies: affectedResources.map(protectionPolicy),
    checkedAgainstVersion: baseVersion,
    conflicts: []
  };
}

function comparable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comparable);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, comparable(value[key])])
  );
}

function equalValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(comparable(left)) === JSON.stringify(comparable(right));
}

function payloadSpecForResource(resource: OntologyWorkingStateResourceRef): OntologyResourcePayloadSpec | undefined {
  if (resource.kind === "action_type") return ACTION_TYPE_PAYLOAD_SPEC;
  return ONTOLOGY_RESOURCE_SPECS.find((candidate) => candidate.kind === resource.kind);
}

function scopedResourceValue(resource: OntologyWorkingStateResourceRef, value: Record<string, unknown>): Record<string, unknown> {
  const { projectId: _projectId, resourceId: _resourceId, resourceType: _resourceType, projectBinding, ...fields } = value;
  const { projectId: _bindingProject, resourceId: _bindingResource, resourceType: _bindingType, ...bindingDetails } =
    isRecord(projectBinding) ? projectBinding : {};
  return {
    ...fields,
    id: resource.id,
    ...(resource.projectId ? { projectId: resource.projectId } : {}),
    ...(resource.resourceId ? { resourceId: resource.resourceId } : {}),
    ...(resource.resourceType ? { resourceType: resource.resourceType } : {}),
    ...(resource.projectId
      ? {
          projectBinding: {
            ...bindingDetails,
            projectId: resource.projectId,
            ...(resource.resourceId ? { resourceId: resource.resourceId } : {}),
            ...(resource.resourceType ? { resourceType: resource.resourceType } : {})
          }
        }
      : {})
  };
}

function workingResourceValue(
  draft: FoundryConfigDraftRecord,
  resource: OntologyWorkingStateResourceRef
): Record<string, unknown> | undefined {
  if (draft.kind === "ontology_object_type" && resource.kind === "object_type" && stringValue(draft.payload.id) === resource.id) {
    return draft.payload;
  }
  if (draft.kind === "action_type" && resource.kind === "action_type" && stringValue(draft.payload.id) === resource.id) {
    return draft.payload;
  }
  const spec = payloadSpecForResource(resource);
  if (!spec) return undefined;
  const candidates = [
    ...recordArray(draft.payload[spec.payloadKey]),
    ...(isRecord(draft.payload[spec.singularKey]) ? [draft.payload[spec.singularKey] as Record<string, unknown>] : [])
  ];
  return candidates.find((candidate) => stringValue(candidate.id) === resource.id
    && resourceKey(workingStateResourceRef(resource.kind, resource.id, draft.payload, candidate)) === resourceKey(resource));
}

function sortedStrings(value: unknown): string[] {
  return [...new Set(stringArray(value))].sort();
}

function schemaChangeId(
  resource: OntologyWorkingStateResourceRef,
  code: OntologySchemaBreakingChange["code"],
  ...parts: string[]
): string {
  const sourceIdentity = resource.resourceId ? [resource.resourceType ?? "", resource.resourceId] : [];
  return [resource.kind, resource.id, code, ...sourceIdentity, ...parts].map((part) => encodeURIComponent(part)).join(":");
}

function propertyMap(value: Record<string, unknown>): Map<string, Record<string, unknown>> {
  return new Map(recordArray(value.properties)
    .map((property) => [stringValue(property.id), property] as const)
    .filter(([id]) => Boolean(id)));
}

function structFieldMap(property: Record<string, unknown>): Map<string, Record<string, unknown>> {
  if (Array.isArray(property.fields)) {
    return new Map(recordArray(property.fields)
      .map((field) => [stringValue(field.id), field] as const)
      .filter(([id]) => Boolean(id)));
  }
  if (!isRecord(property.fields)) return new Map();
  return new Map(Object.entries(property.fields).map(([id, field]) => [
    id,
    isRecord(field) ? { id, ...field } : { id, type: field }
  ]));
}

function propertyRenameTarget(
  removed: Record<string, unknown>,
  added: Map<string, Record<string, unknown>>
): Record<string, unknown> | undefined {
  const sourceField = stringValue(removed.sourceField);
  if (!sourceField) return undefined;
  const matches = [...added.values()].filter((candidate) =>
    stringValue(candidate.sourceField) === sourceField
    && stringValue(candidate.type) === stringValue(removed.type)
  );
  return matches.length === 1 ? matches[0] : undefined;
}

function supportsPropertyCast(before: string, after: string): boolean {
  const supported = new Set([
    "boolean:string",
    "datetime:string",
    "enum:string",
    "number:string",
    "string:boolean",
    "string:datetime",
    "string:number"
  ]);
  return supported.has(`${before}:${after}`);
}

function breakingChange(
  input: Omit<OntologySchemaBreakingChange, "editImpact" | "migrationSupported" | "blocksPublication">
): OntologySchemaBreakingChange {
  return {
    ...input,
    editImpact: "unknown",
    migrationSupported: input.allowedStrategies.length > 0,
    blocksPublication: true
  };
}

function retainedEditStorageType(value: unknown): string {
  const type = stringValue(value);
  return ({ number: "double", enum: "string", datetime: "timestamp" } as Record<string, string>)[type]
    ?? normalizedOntologyPhysicalType(type);
}

function editValuesRetained(before: Record<string, unknown>, after: Record<string, unknown>): boolean {
  return retainedEditStorageType(before.type) === retainedEditStorageType(after.type)
    && (stringValue(before.apiName) || stringValue(before.id)) === (stringValue(after.apiName) || stringValue(after.id))
    && equalValue(before.security ?? null, after.security ?? null)
    && (!before.fields || equalValue(before.fields, after.fields))
    && (!before.arrayItemType || retainedEditStorageType(before.arrayItemType) === retainedEditStorageType(after.arrayItemType))
    && (!Array.isArray(before.enumValues) || equalValue(before.enumValues, after.enumValues));
}

function retainedProjectContract(
  draft: FoundryConfigDraftRecord,
  resource: OntologyWorkingStateResourceRef,
  before: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (draft.kind !== "ontology" || !resource.resourceId || !resource.projectId) return undefined;
  return recordArray(draft.payload.objectTypes).find(candidate => {
    if (stringValue(candidate.id) !== resource.id || candidate.deleted === true || candidate.operation === "delete") return false;
    const target = resourceRef("object_type", resource.id, { ...draft.payload, ...candidate });
    if (target.projectId !== resource.projectId || target.resourceId || target.resourceType) return false;
    if (candidate.primaryKey !== before.primaryKey || !equalValue(before.security ?? null, candidate.security ?? null)) return false;
    const afterProperties = propertyMap(candidate);
    return [...propertyMap(before)].every(([id, property]) => {
      const replacement = afterProperties.get(id);
      return Boolean(replacement && editValuesRetained(property, replacement));
    });
  });
}

export function ontologySchemaBreakingChanges(draft: FoundryConfigDraftRecord): OntologySchemaBreakingChange[] {
  const metadata = draft.ontologyWorkingState;
  if (!metadata) return [];
  const baseByResource = new Map(metadata.baseSnapshots.map((snapshot) => [resourceKey(snapshot.resource), snapshot]));
  const changes: OntologySchemaBreakingChange[] = [];
  for (const resource of metadata.affectedResources) {
    if (resource.kind !== "object_type") continue;
    const baseSnapshot = baseByResource.get(resourceKey(resource));
    if (!baseSnapshot?.exists || !isRecord(baseSnapshot.value)) continue;
    const before = baseSnapshot.value;
    const after = workingResourceValue(draft, resource);
    const deleted = !after || after.deleted === true || stringValue(after.operation) === "delete";
    if (deleted) {
      const retained = retainedProjectContract(draft, resource, before);
      if (retained) {
        changes.push(breakingChange({
          changeId: schemaChangeId(resource, "definition_source_retired"),
          code: "definition_source_retired",
          resource,
          objectTypeId: resource.id,
          before: resource.resourceId,
          after: { projectId: resource.projectId, objectTypeId: resource.id },
          allowedStrategies: ["retain_all_edits"],
          recommendedStrategy: "retain_all_edits",
          detail: `Retiring definition source ${resource.resourceId} keeps the compatible project contract ${resource.id} and all existing edits.`
        }));
        continue;
      }
      changes.push(breakingChange({
        changeId: schemaChangeId(resource, "object_type_deleted"),
        code: "object_type_deleted",
        resource,
        objectTypeId: resource.id,
        before: resource.id,
        allowedStrategies: ["drop_all_edits"],
        recommendedStrategy: "drop_all_edits",
        detail: `Deleting object type ${resource.id} requires an explicit plan for all existing object edits.`
      }));
      continue;
    }

    const beforeSources = sortedStrings(before.dataSources);
    const afterSources = sortedStrings(after.dataSources);
    if (!equalValue(beforeSources, afterSources)) {
      changes.push(breakingChange({
        changeId: schemaChangeId(resource, "input_data_sources_changed"),
        code: "input_data_sources_changed",
        resource,
        objectTypeId: resource.id,
        before: beforeSources,
        after: afterSources,
        allowedStrategies: ["move_all_edits", "drop_all_edits"],
        recommendedStrategy: "move_all_edits",
        detail: `Changing input data sources for ${resource.id} requires moving or dropping existing object edits.`
      }));
    }

    const beforePrimaryKey = stringValue(before.primaryKey);
    const afterPrimaryKey = stringValue(after.primaryKey);
    if (beforePrimaryKey !== afterPrimaryKey && stringValue(before.developmentStatus) === "active") {
      changes.push(breakingChange({
        changeId: schemaChangeId(resource, "primary_key_changed", beforePrimaryKey, afterPrimaryKey),
        code: "primary_key_changed",
        resource,
        objectTypeId: resource.id,
        propertyId: beforePrimaryKey,
        targetPropertyId: afterPrimaryKey,
        before: beforePrimaryKey,
        after: afterPrimaryKey,
        allowedStrategies: [],
        detail: `Changing the primary key of ${resource.id} from ${beforePrimaryKey} to ${afterPrimaryKey} is unsupported and must be reverted or handled by an offline replacement object type.`
      }));
    }

    const beforeProperties = propertyMap(before);
    const afterProperties = propertyMap(after);
    const addedProperties = new Map([...afterProperties].filter(([id]) => !beforeProperties.has(id)));
    for (const [propertyId, beforeProperty] of beforeProperties) {
      const afterProperty = afterProperties.get(propertyId);
      if (!afterProperty) {
        const activeProperty = stringValue(beforeProperty.developmentStatus) === "active";
        const renameTarget = propertyRenameTarget(beforeProperty, addedProperties);
        const targetPropertyId = renameTarget ? stringValue(renameTarget.id) : "";
        changes.push(breakingChange({
          changeId: schemaChangeId(
            resource,
            activeProperty ? "active_property_removed" : targetPropertyId ? "property_id_changed" : "property_removed",
            propertyId,
            targetPropertyId
          ),
          code: activeProperty ? "active_property_removed" : targetPropertyId ? "property_id_changed" : "property_removed",
          resource,
          objectTypeId: resource.id,
          propertyId,
          ...(targetPropertyId ? { targetPropertyId } : {}),
          before: propertyId,
          ...(targetPropertyId ? { after: targetPropertyId } : {}),
          allowedStrategies: activeProperty
            ? []
            : targetPropertyId
            ? ["move_property_edits"]
            : ["move_property_edits", "drop_property_edits"],
          ...(!activeProperty ? {
            recommendedStrategy: targetPropertyId ? "move_property_edits" as const : "drop_property_edits" as const
          } : {}),
          detail: activeProperty
            ? `Active property ${resource.id}.${propertyId} cannot be deleted or renamed.`
            : targetPropertyId
            ? `Changing property ID ${resource.id}.${propertyId} to ${targetPropertyId} requires moving existing property edits.`
            : `Deleting property ${resource.id}.${propertyId} requires moving or dropping existing property edits.`
        }));
        continue;
      }
      const beforeApiName = stringValue(beforeProperty.apiName) || propertyId;
      const afterApiName = stringValue(afterProperty.apiName) || propertyId;
      if (
        stringValue(beforeProperty.developmentStatus) === "active"
        && beforeApiName !== afterApiName
      ) {
        changes.push(breakingChange({
          changeId: schemaChangeId(resource, "active_property_api_name_changed", propertyId, beforeApiName, afterApiName),
          code: "active_property_api_name_changed",
          resource,
          objectTypeId: resource.id,
          propertyId,
          before: beforeApiName,
          after: afterApiName,
          allowedStrategies: [],
          detail: `Changing the API name of active property ${resource.id}.${propertyId} is unsupported and must be reverted.`
        }));
      }
      const beforeType = stringValue(beforeProperty.type);
      const afterType = stringValue(afterProperty.type);
      if (beforeType !== afterType) {
        const retainedAlias = ["number:double", "datetime:timestamp", "enum:string"].includes(`${beforeType}:${afterType}`)
          && editValuesRetained(beforeProperty, afterProperty);
        const castSupported = supportsPropertyCast(beforeType, afterType);
        changes.push(breakingChange({
          changeId: schemaChangeId(resource, "property_type_changed", propertyId, beforeType, afterType),
          code: "property_type_changed",
          resource,
          objectTypeId: resource.id,
          propertyId,
          before: beforeType,
          after: afterType,
          allowedStrategies: retainedAlias ? ["retain_property_edits"] : castSupported
            ? ["cast_property_edits", "drop_property_edits"]
            : ["drop_property_edits"],
          recommendedStrategy: retainedAlias ? "retain_property_edits" : castSupported ? "cast_property_edits" : "drop_property_edits",
          detail: `Changing ${resource.id}.${propertyId} from ${beforeType} to ${afterType} requires an explicit edit migration.`
        }));
      }

      const beforeFields = structFieldMap(beforeProperty);
      const afterFields = structFieldMap(afterProperty);
      for (const [fieldId, beforeField] of beforeFields) {
        const afterField = afterFields.get(fieldId);
        if (!afterField) {
          changes.push(breakingChange({
            changeId: schemaChangeId(resource, "struct_field_removed", propertyId, fieldId),
            code: "struct_field_removed",
            resource,
            objectTypeId: resource.id,
            propertyId,
            structFieldId: fieldId,
            before: fieldId,
            allowedStrategies: ["move_struct_field_edits", "drop_struct_field_edits"],
            recommendedStrategy: "drop_struct_field_edits",
            detail: `Deleting struct field ${resource.id}.${propertyId}.${fieldId} requires moving or dropping existing field edits.`
          }));
          continue;
        }
        const beforeFieldType = stringValue(beforeField.type);
        const afterFieldType = stringValue(afterField.type);
        if (beforeFieldType !== afterFieldType) {
          const castSupported = supportsPropertyCast(beforeFieldType, afterFieldType);
          changes.push(breakingChange({
            changeId: schemaChangeId(resource, "struct_field_type_changed", propertyId, fieldId, beforeFieldType, afterFieldType),
            code: "struct_field_type_changed",
            resource,
            objectTypeId: resource.id,
            propertyId,
            structFieldId: fieldId,
            before: beforeFieldType,
            after: afterFieldType,
            allowedStrategies: castSupported
              ? ["cast_struct_field_edits", "drop_struct_field_edits"]
              : ["drop_struct_field_edits"],
            recommendedStrategy: castSupported ? "cast_struct_field_edits" : "drop_struct_field_edits",
            detail: `Changing struct field ${resource.id}.${propertyId}.${fieldId} from ${beforeFieldType} to ${afterFieldType} requires an explicit edit migration.`
          }));
        }
      }
    }
  }
  return changes.sort((left, right) => left.changeId.localeCompare(right.changeId));
}

export function ontologySchemaChangeFingerprint(changes: OntologySchemaBreakingChange[]): string {
  return JSON.stringify(changes.map((change) => ({
    changeId: change.changeId,
    before: comparable(change.before),
    after: comparable(change.after),
    allowedStrategies: change.allowedStrategies
  })));
}

const DESTRUCTIVE_MIGRATION_STRATEGIES = new Set([
  "drop_all_edits",
  "drop_property_edits",
  "drop_struct_field_edits"
]);

function workingPropertyIds(draft: FoundryConfigDraftRecord, objectTypeId: string): Set<string> {
  const resource = draft.ontologyWorkingState?.affectedResources.find((candidate) =>
    candidate.kind === "object_type" && candidate.id === objectTypeId
  );
  const value = resource ? workingResourceValue(draft, resource) : undefined;
  return new Set(value ? [...propertyMap(value).keys()] : []);
}

export function ontologySchemaMigrationIssues(
  draft: FoundryConfigDraftRecord,
  changes: OntologySchemaBreakingChange[],
  plan: OntologySchemaMigrationPlan | undefined = draft.ontologyWorkingState?.schemaMigrationPlan
): string[] {
  if (!changes.length) return [];
  const issues: string[] = [];
  for (const change of changes.filter((candidate) => !candidate.migrationSupported)) {
    issues.push(`unsupported schema migration (${change.code}): ${change.detail}`);
  }
  if (!plan) {
    issues.push(`schema migration plan is required for ${changes.length} breaking change(s)`);
    for (const change of changes) {
      issues.push(`${change.code}: ${change.detail}`);
    }
    return issues;
  }
  const fingerprint = ontologySchemaChangeFingerprint(changes);
  if (plan.changeFingerprint !== fingerprint) issues.push("schema migration plan is stale because the breaking changes changed");
  const instructionsByChange = new Map<string, OntologySchemaMigrationInstruction[]>();
  for (const instruction of plan.instructions) {
    const items = instructionsByChange.get(instruction.changeId) ?? [];
    items.push(instruction);
    instructionsByChange.set(instruction.changeId, items);
  }
  for (const change of changes) {
    const instructions = instructionsByChange.get(change.changeId) ?? [];
    if (instructions.length !== 1) {
      issues.push(`exactly one migration instruction is required for ${change.changeId}`);
      continue;
    }
    const instruction = instructions[0]!;
    if (!change.allowedStrategies.includes(instruction.strategy)) {
      issues.push(`${instruction.strategy} is not supported for ${change.changeId}`);
      continue;
    }
    if (DESTRUCTIVE_MIGRATION_STRATEGIES.has(instruction.strategy) && !stringValue(instruction.justification)) {
      issues.push(`${instruction.strategy} requires an explicit justification for ${change.changeId}`);
    }
    if (instruction.strategy === "move_property_edits") {
      const target = stringValue(instruction.targetPropertyId) || change.targetPropertyId;
      const propertyIds = workingPropertyIds(draft, change.objectTypeId);
      if (!target || target === change.propertyId || !propertyIds.has(target)) {
        issues.push(`move_property_edits requires an existing target property for ${change.changeId}`);
      }
    }
    if (instruction.strategy === "move_struct_field_edits" && !stringValue(instruction.targetStructFieldId)) {
      issues.push(`move_struct_field_edits requires a target struct field for ${change.changeId}`);
    }
  }
  for (const changeId of instructionsByChange.keys()) {
    if (!changes.some((change) => change.changeId === changeId)) issues.push(`migration instruction references unknown change ${changeId}`);
  }
  return [...new Set(issues)];
}

export function applyOntologySchemaMigrationPlan(
  draft: FoundryConfigDraftRecord,
  instructions: OntologySchemaMigrationInstruction[],
  actor: string,
  updatedAt: string
): FoundryConfigDraftRecord {
  if (!draft.ontologyWorkingState) throw new Error("ontology working state metadata is unavailable");
  const changes = draft.ontologyWorkingState.breakingChanges ?? ontologySchemaBreakingChanges(draft);
  if (!changes.length) throw new Error("working state has no breaking schema changes to migrate");
  const previous = draft.ontologyWorkingState.schemaMigrationPlan;
  const plan: OntologySchemaMigrationPlan = {
    planId: previous?.planId ?? `ontology-schema-migration:${draft.draftId}`,
    status: "ready",
    changeFingerprint: ontologySchemaChangeFingerprint(changes),
    instructions: instructions.map((instruction) => ({ ...instruction })),
    createdAt: previous?.createdAt ?? updatedAt,
    createdBy: previous?.createdBy ?? actor,
    updatedAt,
    updatedBy: actor
  };
  const issues = ontologySchemaMigrationIssues(draft, changes, plan);
  if (issues.length) throw new Error(issues.join("; "));
  return {
    ...draft,
    ontologyWorkingState: {
      ...draft.ontologyWorkingState,
      breakingChanges: changes,
      schemaMigrationPlan: plan
    }
  };
}

function replaceWorkingResourceValue(
  draft: FoundryConfigDraftRecord,
  payload: Record<string, unknown>,
  resource: OntologyWorkingStateResourceRef,
  value: Record<string, unknown>
): Record<string, unknown> {
  const scoped = scopedResourceValue(resource, value);
  if ((draft.kind === "ontology_object_type" && resource.kind === "object_type") || (draft.kind === "action_type" && resource.kind === "action_type")) {
    return scoped;
  }
  const spec = payloadSpecForResource(resource);
  if (!spec) throw new Error(`unsupported conflict resource kind: ${resource.kind}`);
  const key = resourceKey(resource);
  const matches = (candidate: Record<string, unknown>) => stringValue(candidate.id) === resource.id
    && resourceKey(workingStateResourceRef(resource.kind, resource.id, payload, candidate)) === key;
  const collection = recordArray(payload[spec.payloadKey]);
  const index = collection.findIndex(matches);
  const singular = payload[spec.singularKey];
  const matchingSingular = isRecord(singular) && matches(singular) ? singular : undefined;
  const previous = collection[index] ?? matchingSingular;
  const clearsLegacyDeletion = !isOntologyDefinitionDeletionPayload(value)
    && (resourceKey(resourceRef(resource.kind, resource.id, payload)) === key
      || (previous && supportsExactDeletion(resource.kind) && isExactlyScopedOntologyDeletion(previous)))
    && deletionIds(payload, spec).includes(resource.id);
  const nextPayload = clearsLegacyDeletion ? withoutDeletionShorthand(payload, spec, resource.id) : payload;
  if (index >= 0) {
    const next = [...collection];
    next[index] = scoped;
    return { ...nextPayload, [spec.payloadKey]: next };
  }
  if (matchingSingular) {
    return { ...nextPayload, [spec.singularKey]: scoped };
  }
  return { ...nextPayload, [spec.payloadKey]: [...collection, scoped] };
}

function withoutDeletionShorthand(payload: Record<string, unknown>, spec: OntologyResourcePayloadSpec, id: string): Record<string, unknown> {
  const omitId = (source: Record<string, unknown>, keys: string[]) => {
    const next = { ...source };
    for (const key of keys) {
      const items = source[key];
      if (Array.isArray(items)) next[key] = items.filter((item) => stringValue(isRecord(item) ? item.id : item) !== id);
    }
    return next;
  };
  const next = omitId(payload, deletionShorthandKeys(spec));
  if (isRecord(payload.deletions)) {
    next.deletions = omitId(payload.deletions, [spec.payloadKey, spec.idCollectionKey, spec.singularKey]);
  }
  return next;
}

function keepMainDeletion(
  draft: FoundryConfigDraftRecord,
  payload: Record<string, unknown>,
  resource: OntologyWorkingStateResourceRef
): Record<string, unknown> {
  const existing = workingResourceValue({ ...draft, payload }, resource) ?? { id: resource.id };
  if ((draft.kind === "ontology_object_type" && resource.kind === "object_type") || (draft.kind === "action_type" && resource.kind === "action_type")) {
    return scopedResourceValue(resource, { ...existing, operation: "delete", deleted: true });
  }
  if (supportsExactDeletion(resource.kind) && resource.projectId) {
    return replaceWorkingResourceValue(draft, payload, resource, { ...existing, operation: "delete", deleted: true, exactScope: true });
  }
  const spec = payloadSpecForResource(resource);
  if (!spec) throw new Error(`unsupported deleted conflict resource kind: ${resource.kind}`);
  const collection = recordArray(payload[spec.payloadKey]).filter((candidate) => stringValue(candidate.id) !== resource.id);
  const deletedKey = `deleted${upperFirst(spec.payloadKey)}`;
  return {
    ...payload,
    [spec.payloadKey]: collection,
    [deletedKey]: [...new Set([...stringArray(payload[deletedKey]), resource.id])]
  };
}

function parseFieldPath(path: string): Array<string | number> {
  if (path === "$") return [];
  const tokens: Array<string | number> = [];
  let offset = 0;
  const matcher = /(?:^|\.)([A-Za-z0-9_$-]+)|\[(\d+)\]/g;
  for (const match of path.matchAll(matcher)) {
    if (match.index !== offset) throw new Error(`invalid conflict field path: ${path}`);
    tokens.push(match[1] ?? Number(match[2]));
    offset = match.index + match[0].length;
  }
  if (offset !== path.length) throw new Error(`invalid conflict field path: ${path}`);
  return tokens;
}

function valueAtFieldPath(value: unknown, path: string): unknown {
  let current = value;
  for (const token of parseFieldPath(path)) {
    if (typeof token === "number") {
      if (!Array.isArray(current)) return undefined;
      current = current[token];
    } else {
      if (!isRecord(current)) return undefined;
      current = current[token];
    }
  }
  return current;
}

function setValueAtFieldPath(value: unknown, path: string, nextValue: unknown): unknown {
  const tokens = parseFieldPath(path);
  if (!tokens.length) return nextValue;
  const [head, ...tail] = tokens;
  const childPath = tail.map((token, index) => typeof token === "number" ? `[${token}]` : `${index ? "." : ""}${token}`).join("");
  if (typeof head === "number") {
    const array = Array.isArray(value) ? [...value] : [];
    array[head] = setValueAtFieldPath(array[head], childPath || "$", nextValue);
    return array;
  }
  const record = isRecord(value) ? { ...value } : {};
  record[head] = setValueAtFieldPath(record[head], childPath || "$", nextValue);
  return record;
}

export function resolveOntologyWorkingStateDraftConflicts(
  draft: FoundryConfigDraftRecord,
  registry: OntologyRegistryResponse,
  actions: ActionTypeRegistryResponse | undefined,
  resolutions: OntologyWorkingStateConflictResolution[],
  actor: string,
  resolvedAt: string
): FoundryConfigDraftRecord {
  if (!draft.ontologyWorkingState) throw new Error("ontology working state metadata is unavailable");
  const conflicts = evaluateOntologyWorkingStateConflicts(draft.ontologyWorkingState, registry, actions);
  if (!conflicts.length) throw new Error("ontology working state has no conflicts to resolve");
  if (conflicts.some((conflict) => conflict.code === "base_version_unavailable" || conflict.code === "base_version_stale")) {
    throw new Error("base version conflicts must be recreated or rebased; they cannot be resolved as resource conflicts");
  }
  const conflictKeys = new Set(conflicts.map((conflict) => resourceKey(conflict.resource)));
  const resolutionsByResource = new Map<string, OntologyWorkingStateConflictResolution>();
  for (const resolution of resolutions) {
    const key = resourceKey(resolution.resource);
    if (!conflictKeys.has(key)) {
      throw new Error("conflict resolution includes a resource that is not currently conflicted");
    }
    if (resolutionsByResource.has(key)) {
      throw new Error(`exactly one resolution is required for ${resolution.resource.kind} ${resolution.resource.id}`);
    }
    resolutionsByResource.set(key, resolution);
  }
  const currentSnapshots = new Map(
    snapshotsForResources(draft.ontologyWorkingState.affectedResources, registry, actions)
      .map((snapshot) => [resourceKey(snapshot.resource), snapshot])
  );
  let payload = draft.payload;
  const records: OntologyWorkingStateConflictResolutionRecord[] = [];
  for (const conflict of conflicts) {
    const resolution = resolutionsByResource.get(resourceKey(conflict.resource));
    if (!resolution) {
      throw new Error(`exactly one resolution is required for ${conflict.resource.kind} ${conflict.resource.id}`);
    }
    const current = currentSnapshots.get(resourceKey(conflict.resource));
    const working = workingResourceValue({ ...draft, payload }, conflict.resource);
    if (resolution.fieldResolutions?.length) {
      if (conflict.code !== "resource_modified" || !working || !current?.value) {
        throw new Error("field-level resolutions require a modified resource with main and working values");
      }
      const byPath = new Map(resolution.fieldResolutions.map((field) => [field.fieldPath, field]));
      if (conflict.fieldPaths.some((path) => !byPath.has(path)) || [...byPath.keys()].some((path) => !conflict.fieldPaths.includes(path))) {
        throw new Error(`field-level resolution must decide every conflicted field for ${conflict.resource.kind} ${conflict.resource.id}`);
      }
      let resolvedValue: unknown = working;
      for (const path of conflict.fieldPaths) {
        const field = byPath.get(path)!;
        if (field.strategy === "keep_working") continue;
        if (field.strategy === "use_main") {
          resolvedValue = setValueAtFieldPath(resolvedValue, path, valueAtFieldPath(current.value, path));
          continue;
        }
        if (!Object.prototype.hasOwnProperty.call(field, "value")) throw new Error(`custom field resolution requires a value for ${path}`);
        resolvedValue = setValueAtFieldPath(resolvedValue, path, field.value);
      }
      if (!isRecord(resolvedValue)) throw new Error("resolved ontology resource must be an object");
      payload = replaceWorkingResourceValue(draft, payload, conflict.resource, resolvedValue);
    } else if (resolution.strategy === "use_main") {
      payload = current?.exists && current.value
        ? replaceWorkingResourceValue(draft, payload, conflict.resource, current.value)
        : keepMainDeletion(draft, payload, conflict.resource);
    } else if (resolution.strategy === "keep_working") {
      if (!working) throw new Error(`working value is unavailable for ${conflict.resource.kind} ${conflict.resource.id}`);
    } else if (resolution.strategy === "custom") {
      if (!resolution.customValue) throw new Error("custom conflict resolution requires customValue");
      payload = replaceWorkingResourceValue(draft, payload, conflict.resource, resolution.customValue);
    } else {
      throw new Error(`resolution strategy is required for ${conflict.resource.kind} ${conflict.resource.id}`);
    }
    records.push({
      ...resolution,
      resource: conflict.resource,
      resolvedAt,
      resolvedBy: actor,
      previousBaseVersion: draft.ontologyWorkingState.baseVersion,
      resolvedAgainstVersion: conflict.currentVersion
    });
  }
  const metadata = rebasedOntologyWorkingStateMetadata(draft.ontologyWorkingState, registry, actions, actor, resolvedAt);
  return withResolvedLinkChangeImpacts({
    ...draft,
    payload,
    ontologyWorkingState: {
      ...metadata,
      lastConflictResolutions: records
    }
  }, records.map(({ resource }) => resource), registry, resolvedAt);
}

function withResolvedLinkChangeImpacts(
  draft: FoundryConfigDraftRecord,
  resources: readonly OntologyWorkingStateResourceRef[],
  registry: OntologyRegistryResponse,
  refreshedAt: string
): FoundryConfigDraftRecord {
  let payload = draft.payload;
  for (const resource of resources) {
    if (resource.kind !== "link_type") continue;
    payload = refreshResolvedOntologyLinkChangeImpact(payload, resource, workingResourceValue(draft, resource), registry, refreshedAt);
  }
  return payload === draft.payload ? draft : { ...draft, payload };
}

/** Older resolved drafts retained stale impact evidence. The recorded resolution must still match main. */
export function refreshPreviouslyResolvedOntologyLinkChangeImpacts(
  draft: FoundryConfigDraftRecord,
  registry: OntologyRegistryResponse | undefined,
  actions: ActionTypeRegistryResponse | undefined,
  refreshedAt: string
): FoundryConfigDraftRecord {
  const metadata = draft.ontologyWorkingState;
  if (draft.kind !== "ontology" || draft.status !== "draft" || draft.review?.resourceReviews?.length || !metadata || !registry) return draft;
  const resources = (metadata.lastConflictResolutions ?? [])
    .filter(({ resource, resolvedAgainstVersion }) => resource.kind === "link_type" && resolvedAgainstVersion === metadata.baseVersion)
    .map(({ resource }) => resource);
  if (!resources.length || evaluateOntologyWorkingStateConflicts(metadata, registry, actions).length) return draft;
  return withResolvedLinkChangeImpacts(draft, resources, registry, refreshedAt);
}

function diffFieldPaths(left: unknown, right: unknown, path = "$", result: string[] = []): string[] {
  if (result.length >= 100 || equalValue(left, right)) return result;
  if (Array.isArray(left) && Array.isArray(right)) {
    const length = Math.max(left.length, right.length);
    for (let index = 0; index < length && result.length < 100; index += 1) {
      diffFieldPaths(left[index], right[index], `${path}[${index}]`, result);
    }
    return result;
  }
  if (isRecord(left) && isRecord(right)) {
    const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort();
    for (const key of keys) {
      if (result.length >= 100) break;
      diffFieldPaths(left[key], right[key], path === "$" ? key : `${path}.${key}`, result);
    }
    return result;
  }
  result.push(path);
  return result;
}

function unavailableConflict(
  metadata: OntologyWorkingStateMetadata,
  currentVersion: string
): OntologyWorkingStateConflict {
  return {
    code: "base_version_unavailable",
    severity: "error",
    resource: resourceRef("ontology", "ontology"),
    baseVersion: metadata.baseVersion,
    ...(metadata.branchId ? { branchId: metadata.branchId } : {}),
    currentVersion,
    fieldPaths: [],
    detail: "The working state has no authoritative ontology base version and must be recreated from the active ontology.",
    blocksPublication: true
  };
}

export function evaluateOntologyWorkingStateConflicts(
  metadata: OntologyWorkingStateMetadata,
  registry: OntologyRegistryResponse | undefined,
  actions?: ActionTypeRegistryResponse
): OntologyWorkingStateConflict[] {
  const currentVersion = workingStateRegistryVersion(metadata.affectedResources, registry, actions);
  if (metadata.baseVersion.includes(ONTOLOGY_WORKING_STATE_UNAVAILABLE_VERSION) || currentVersion.includes(ONTOLOGY_WORKING_STATE_UNAVAILABLE_VERSION)) {
    return [unavailableConflict(metadata, currentVersion)];
  }
  const sameVersion = metadata.baseVersion === currentVersion;

  // Replay can restore omitted fields without changing the publication version.
  const currentSnapshots = snapshotsForResources(metadata.affectedResources, registry, actions);
  const baseByResource = new Map(metadata.baseSnapshots.map((snapshot) => [resourceKey(snapshot.resource), snapshot]));
  const conflicts: OntologyWorkingStateConflict[] = [];
  for (const current of currentSnapshots) {
    if (current.resource.kind === "ontology") continue;
    const base = baseByResource.get(resourceKey(current.resource));
    if (!base) {
      conflicts.push(unavailableConflict(metadata, currentVersion));
      continue;
    }
    const code = !base.exists && current.exists
      ? "resource_created"
      : base.exists && !current.exists
        ? "resource_deleted"
        : base.exists && current.exists && !equalValue(base.value, current.value)
          ? "resource_modified"
          : undefined;
    if (!code) continue;
    const fieldPaths = code === "resource_modified" ? diffFieldPaths(base.value, current.value) : [];
    conflicts.push({
      code,
      severity: "error",
      resource: current.resource,
      baseVersion: metadata.baseVersion,
      currentVersion,
      fieldPaths,
      detail: `${current.resource.kind} ${current.resource.id} changed after this working state was created.`,
      blocksPublication: true
    });
  }
  if (conflicts.length || sameVersion) return conflicts;
  return [{
    code: "base_version_stale",
    severity: "error",
    resource: resourceRef("ontology", "ontology"),
    baseVersion: metadata.baseVersion,
    currentVersion,
    fieldPaths: [],
    detail: "The active ontology advanced without changing affected resources. Explicit rebase is required before review or publication.",
    blocksPublication: true
  }];
}

export function reconcileOntologyWorkingStateDraft(
  draft: FoundryConfigDraftRecord,
  registry: OntologyRegistryResponse | undefined,
  actions?: ActionTypeRegistryResponse
): FoundryConfigDraftRecord {
  if (draft.kind !== "ontology" && draft.kind !== "ontology_object_type" && draft.kind !== "action_type") return draft;
  const metadata = draft.ontologyWorkingState ?? {
    baseVersion: ONTOLOGY_WORKING_STATE_UNAVAILABLE_VERSION,
    affectedResources: ontologyWorkingStateAffectedResources(draft.kind, draft.payload),
    baseSnapshots: []
  };
  const currentVersion = workingStateRegistryVersion(metadata.affectedResources, registry, actions);
  const protectionPolicies = ontologyWorkingStateProtectionPolicies(metadata);
  const breakingChanges = ontologySchemaBreakingChanges({
    ...draft,
    ontologyWorkingState: metadata
  });
  return {
    ...draft,
    ontologyWorkingState: {
      ...metadata,
      protectionPolicies,
      breakingChanges,
      checkedAgainstVersion: currentVersion,
      conflicts: evaluateOntologyWorkingStateConflicts(metadata, registry, actions)
    }
  };
}

export function applyOntologyWorkingStateValidationGate(
  draft: FoundryConfigDraftRecord,
  validation: FoundryConfigValidation,
  registry: OntologyRegistryResponse | undefined,
  actions?: ActionTypeRegistryResponse
): { draft: FoundryConfigDraftRecord; validation: FoundryConfigValidation } {
  const reconciled = reconcileOntologyWorkingStateDraft(draft, registry, actions);
  if (reconciled.kind !== "ontology" && reconciled.kind !== "ontology_object_type" && reconciled.kind !== "action_type") {
    return { draft: reconciled, validation };
  }
  const conflicts = reconciled.ontologyWorkingState?.conflicts ?? [];
  const breakingChanges = reconciled.ontologyWorkingState?.breakingChanges ?? [];
  const migrationIssues = ontologySchemaMigrationIssues(reconciled, breakingChanges);
  if (!conflicts.length && !migrationIssues.length) return { draft: reconciled, validation };
  const errors = [...new Set([
    ...validation.errors,
    ...conflicts.map((conflict) => `ontology working state conflict (${conflict.code}): ${conflict.detail}`),
    ...migrationIssues.map((issue) => `ontology schema migration: ${issue}`)
  ])];
  return {
    draft: reconciled,
    validation: { ...validation, ok: false, errors }
  };
}

export function ontologyWorkingStateFromDraft(
  draft: FoundryConfigDraftRecord,
  registry: OntologyRegistryResponse | undefined,
  actions?: ActionTypeRegistryResponse,
  spaceId?: string
): OntologyWorkingState {
  if (draft.kind !== "ontology" && draft.kind !== "ontology_object_type" && draft.kind !== "action_type") {
    throw new Error("Only ontology drafts can be projected as ontology working states");
  }
  const reconciled = reconcileOntologyWorkingStateDraft(draft, registry, actions);
  const metadata = reconciled.ontologyWorkingState!;
  const conflicts = metadata.conflicts ?? [];
  const breakingChanges = metadata.breakingChanges ?? ontologySchemaBreakingChanges(reconciled);
  const schemaMigrationIssues = ontologySchemaMigrationIssues(reconciled, breakingChanges);
  const schemaMigrationsPassed = schemaMigrationIssues.length === 0;
  const protectionPolicies = ontologyWorkingStateProtectionPolicies(metadata);
  const reviews = resourceReviews(reconciled);
  const policyIssues = ontologyWorkingStatePolicyIssues(reconciled, metadata);
  const revision = reconciled.revision ?? 1;
  const currentVersion = workingStateRegistryVersion(metadata.affectedResources, registry, actions);
  const validationOk = reconciled.validation?.ok === true && conflicts.length === 0;
  const projectPermissioningPassed = !policyIssues.some((issue) => issue.code === "project_permissioning_required");
  const approvalIssues = policyIssues.filter((issue) => issue.code !== "project_permissioning_required");
  const approvalsPassed = approvalIssues.length === 0;
  const workspaceReady = projectPermissioningPassed && validationOk && schemaMigrationsPassed && approvalsPassed;
  // A branch can review drafts together, but a single publication can only use the published registry.
  const publicationErrors = workspaceReady && reconciled.status === "in_review" && registry && reconciled.kind !== "action_type"
    ? [...new Set(validatePlatformOntologyPromotion(reconciled, registry, [], spaceId).issues
        .filter((issue) => issue.severity === "error")
        .map((issue) => issue.message))]
    : [];
  const mergeChecks = {
    projectPermissioning: projectPermissioningPassed ? "passed" as const : "failed" as const,
    conflicts: conflicts.length ? "failed" as const : "passed" as const,
    validation: reconciled.validation
      ? (validationOk && !publicationErrors.length ? "passed" as const : "failed" as const)
      : "pending" as const,
    schemaMigrations: schemaMigrationsPassed
      ? "passed" as const
      : metadata.schemaMigrationPlan || breakingChanges.some((change) => !change.migrationSupported)
        ? "failed" as const
        : "pending" as const,
    approvals: approvalsPassed
      ? "passed" as const
      : reviews.length
        ? "failed" as const
        : "pending" as const,
    ready: workspaceReady && !publicationErrors.length
  };
  return {
    workingStateId: reconciled.draftId,
    draftKind: reconciled.kind as OntologyDraftKind,
    title: reconciled.title,
    ...(reconciled.projectId ? { projectId: reconciled.projectId } : {}),
    ...(reconciled.branchId ? { branchId: reconciled.branchId } : {}),
    ...(reconciled.resourceId ? { resourceId: reconciled.resourceId } : {}),
    ...(reconciled.resourceType ? { resourceType: reconciled.resourceType } : {}),
    baseVersion: metadata.baseVersion,
    currentVersion,
    workingVersion: `ontology-working:${reconciled.draftId}:r${revision}`,
    revision,
    phase: reconciled.status,
    stale: metadata.baseVersion !== currentVersion,
    rebaseRequired: conflicts.some((conflict) => conflict.code === "base_version_stale"),
    affectedResources: metadata.affectedResources,
    baseSnapshots: metadata.baseSnapshots,
    changes: reconciled.payload,
    conflicts,
    breakingChanges,
    ...(metadata.schemaMigrationPlan ? { schemaMigrationPlan: metadata.schemaMigrationPlan } : {}),
    schemaMigrationIssues,
    protectionPolicies,
    resourceReviews: reviews,
    policyIssues,
    mergeChecks,
    ...(publicationErrors.length ? { publicationErrors } : {}),
    ...(reconciled.validation ? { validation: reconciled.validation } : {}),
    ...(reconciled.review ? { proposal: reconciled.review } : {}),
    canRequestReview: (reconciled.status === "draft" || reconciled.status === "validated")
      && validationOk
      && projectPermissioningPassed
      && schemaMigrationsPassed,
    canPublish: reconciled.status === "in_review" && mergeChecks.ready,
    createdAt: reconciled.createdAt,
    updatedAt: reconciled.updatedAt,
    createdBy: reconciled.createdBy,
    ...(reconciled.publishedAt ? { publishedAt: reconciled.publishedAt } : {}),
    ...(reconciled.publishedBy ? { publishedBy: reconciled.publishedBy } : {}),
    ...(reconciled.publishedVersion ? { publishedVersion: reconciled.publishedVersion } : {})
  };
}

export function ontologyWorkingStatesResponse(
  drafts: FoundryConfigDraftRecord[],
  registry: OntologyRegistryResponse | undefined,
  actions?: ActionTypeRegistryResponse,
  spaceId?: string
): OntologyWorkingStatesResponse {
  const workingStates = drafts
    .filter((draft): draft is FoundryConfigDraftRecord & { kind: OntologyDraftKind } => draft.kind === "ontology" || draft.kind === "ontology_object_type" || draft.kind === "action_type")
    .map((draft) => ontologyWorkingStateFromDraft(draft, registry, actions, spaceId));
  return {
    ok: true,
    kind: "ontology_working_states",
    generatedAt: new Date().toISOString(),
    currentVersion: actions
      ? `ontology:${registry?.version || ONTOLOGY_WORKING_STATE_UNAVAILABLE_VERSION}|actions:${actions.version}`
      : registry?.version || ONTOLOGY_WORKING_STATE_UNAVAILABLE_VERSION,
    summary: {
      total: workingStates.length,
      draft: workingStates.filter((state) => state.phase === "draft").length,
      validated: workingStates.filter((state) => state.phase === "validated").length,
      inReview: workingStates.filter((state) => state.phase === "in_review").length,
      conflicted: workingStates.filter((state) => state.conflicts.length > 0).length,
      published: workingStates.filter((state) => state.phase === "published").length,
      rejected: workingStates.filter((state) => state.phase === "rejected").length
    },
    workingStates
  };
}

export function ontologyWorkingStateResponse(
  draft: FoundryConfigDraftRecord,
  registry: OntologyRegistryResponse | undefined,
  actions?: ActionTypeRegistryResponse,
  spaceId?: string
): OntologyWorkingStateResponse {
  return {
    ok: true,
    kind: "ontology_working_state",
    generatedAt: new Date().toISOString(),
    workingState: ontologyWorkingStateFromDraft(draft, registry, actions, spaceId)
  };
}

export function rebasedOntologyWorkingStateMetadata(
  metadata: OntologyWorkingStateMetadata,
  registry: OntologyRegistryResponse,
  actions: ActionTypeRegistryResponse | undefined,
  actor: string,
  rebasedAt: string
): OntologyWorkingStateMetadata {
  return {
    baseVersion: workingStateRegistryVersion(metadata.affectedResources, registry, actions),
    ...(metadata.branchId ? { branchId: metadata.branchId } : {}),
    affectedResources: metadata.affectedResources,
    baseSnapshots: snapshotsForResources(metadata.affectedResources, registry, actions),
    protectionPolicies: ontologyWorkingStateProtectionPolicies(metadata),
    checkedAgainstVersion: workingStateRegistryVersion(metadata.affectedResources, registry, actions),
    conflicts: [],
    rebasedAt,
    rebasedBy: actor
  };
}
