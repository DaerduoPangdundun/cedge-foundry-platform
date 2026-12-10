import type {
  OntologyObjectSecurityPolicySummary,
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse,
  OntologySecurityConditionExpression,
  OntologySecurityValueSource
} from "#shared/ontology";
import type {
  PlatformObjectHistoryResponse,
  PlatformObjectQueryResponse,
  PlatformObjectRecord,
  PlatformObjectSecurityDecision,
  PlatformObjectSecurityProjection,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetHistoryFrameResponse,
  PlatformObjectSetPrincipal
} from "#shared/objects";
import { validateOntologyObjectSecurityPolicyConfiguration } from "../../../ontology/security/ontology_object_security_policy_validation.js";
import {effectiveOntologyObjectReadRegistry} from "../../../ontology/registry/ontology_effective_object_contract.js";
import { objectRecordEvidenceFromAccess, objectRecordSourceEvidenceAllows } from "../evidence/platform_object_record_evidence.js";

const MAX_SECURITY_CONDITION_DEPTH = 8;
const MAX_SECURITY_CONDITION_NODES = 200;

export interface PlatformAuthorizedObjectRecord {
  decision: PlatformObjectSecurityDecision;
  record?: PlatformObjectRecord;
}

export type PlatformObjectSecurityRegistrySource = (
  scope?: Pick<PlatformObjectSetAccessRequest, "projectId" | "resourceId" | "resourceType" | "scope" | "organizationId" | "spaceId">
) => OntologyRegistryResponse | undefined;

export function authorizePlatformObjectRecord(
  record: PlatformObjectRecord,
  objectType: OntologyObjectTypeDefinition | undefined,
  access?: PlatformObjectSetAccessRequest,
  evaluatedAt = new Date().toISOString()
): PlatformAuthorizedObjectRecord {
  const principal = access?.principal;
  if (!objectType) {
    return denied("Object type definition is unavailable; object access fails closed.");
  }
  const security = objectType.security;
  if (!objectRecordSourceEvidenceAllows(record, objectType, principal, objectRecordEvidenceFromAccess(access)))
    return denied("Object source evidence is missing, changed or does not authorize this materialized record.");
  if (!security) {
    return allowed(record, {
      ok: true,
      mode: "datasource_policy",
      objectPolicyIds: [],
      propertyPolicyIds: [],
      redactedPropertyIds: [],
      reason: "No object-policy override is published; access remains governed by the object provider boundary."
    }, evaluatedAt);
  }
  if (security.inheritance === "datasource") {
    if (!datasourceAccessAllows(record.source?.dataSourceId, access?.datasourceAccess)) {
      return denied("Datasource-inherited object access requires authoritative server-owned datasource ACL evidence.");
    }
    return allowed(record, {
      ok: true,
      mode: "datasource_policy",
      objectPolicyIds: [],
      propertyPolicyIds: [],
      redactedPropertyIds: [],
      reason: "Datasource access is backed by authoritative server-owned ACL evidence."
    }, evaluatedAt);
  }
  if (security.inheritance !== "override") {
    return denied("Object security inheritance is unknown; object access fails closed.");
  }

  const objectPolicies = security.objectPolicies.filter(activePolicy);
  if (!objectPolicies.length) {
    return denied("Object-policy mode requires at least one active object security policy.");
  }
  const invalidConfiguration = validateOntologyObjectSecurityPolicyConfiguration(objectType);
  if (invalidConfiguration.length) return denied(invalidConfiguration[0]!);

  const rejectedObjectPolicy = objectPolicies.find((policy) => !policyAllows(policy, record, principal));
  if (rejectedObjectPolicy) {
    return {
      decision: {
        ok: false,
        mode: "object_policy",
        objectPolicyIds: objectPolicies.map((policy) => policy.id),
        propertyPolicyIds: [],
        redactedPropertyIds: [],
        reason: `Object security policy ${rejectedObjectPolicy.id} denied access.`
      }
    };
  }

  const propertyPolicies = security.propertyPolicies.filter(activePolicy);
  const redactedPropertyIds = propertyPolicies
    .filter((policy) => !policyAllows(policy, record, principal))
    .flatMap((policy) => policy.propertyIds ?? []);
  const uniqueRedactedPropertyIds = unique(redactedPropertyIds);
  const decision: PlatformObjectSecurityDecision = {
    ok: true,
    mode: "object_policy",
    objectPolicyIds: objectPolicies.map((policy) => policy.id),
    propertyPolicyIds: propertyPolicies.map((policy) => policy.id),
    redactedPropertyIds: uniqueRedactedPropertyIds,
    reason: uniqueRedactedPropertyIds.length
      ? "Object is visible with property-policy redactions."
      : "Object and property security policies allow access."
  };
  return allowed(projectRecord(record, objectType, uniqueRedactedPropertyIds), decision, evaluatedAt);
}

function datasourceAccessAllows(
  dataSourceId: string | undefined,
  proof: PlatformObjectSetAccessRequest["datasourceAccess"]
): boolean {
  if (!dataSourceId || !proof) return false;
  if (proof.source === "system") return true;
  if ((proof.dataSourceIds ?? []).some((candidate) => candidate === dataSourceId)) return true;
  const projectId = datasetProjectId(dataSourceId);
  return Boolean(projectId && (proof.projectIds ?? []).some((candidate) => candidate === projectId));
}

function datasetProjectId(dataSourceId: string): string | undefined {
  const match = /^dataset:([^:]+):/.exec(dataSourceId);
  if (!match?.[1]) return undefined;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return undefined;
  }
}

export function securePlatformObjectRecords(
  records: readonly PlatformObjectRecord[],
  registry: OntologyRegistryResponse | undefined,
  access?: PlatformObjectSetAccessRequest,
  evaluatedAt = new Date().toISOString()
): PlatformObjectRecord[] {
  if (!registry) return [...records];
  const selected = registry && effectiveOntologyObjectReadRegistry(registry, access, undefined, {objectTypeIds: [...new Set(records.map(record => record.objectTypeId))]});
  const objectTypes = new Map((selected?.objectTypes ?? []).map((objectType) => [objectType.id, objectType]));
  return records.flatMap((record) => {
    const authorized = authorizePlatformObjectRecord(record, objectTypes.get(record.objectTypeId), access, evaluatedAt);
    return authorized.record ? [authorized.record] : [];
  });
}

export function securePlatformObjectQueryResponse(
  response: PlatformObjectQueryResponse,
  registry: OntologyRegistryResponse | undefined,
  access?: PlatformObjectSetAccessRequest
): PlatformObjectQueryResponse {
  if (!registry) return response;
  const records = securePlatformObjectRecords(response.items, registry, access, response.generatedAt);
  const removed = response.items.length - records.length;
  return {
    ...response,
    items: records,
    ...(removed > 0 ? {
      total: records.length,
      totalMode: "lower_bound"
    } : {})
  };
}

export function securePlatformObjectHistoryResponse(
  response: PlatformObjectHistoryResponse,
  registry: OntologyRegistryResponse | undefined,
  access?: PlatformObjectSetAccessRequest
): PlatformObjectHistoryResponse | null {
  if (!registry) return response;
  const objectType = registry?.objectTypes.find((candidate) => candidate.id === response.objectTypeId);
  const versions = response.items.flatMap((version) => {
    if (!version.record) return [];
    const authorized = authorizePlatformObjectRecord(version.record, objectType, access, response.generatedAt);
    return authorized.record ? [{ ...version, state: "present" as const, record: authorized.record }] : [];
  });
  if (!versions.length) return null;
  return {
    ...response,
    items: versions,
    diagnostics: [
      ...response.diagnostics,
      "Historical versions without an authorized object projection are omitted at the object-security boundary."
    ]
  };
}

export function securePlatformObjectSetHistoryFrameResponse(
  response: PlatformObjectSetHistoryFrameResponse,
  registry: OntologyRegistryResponse | undefined,
  access?: PlatformObjectSetAccessRequest
): PlatformObjectSetHistoryFrameResponse {
  if (!registry) return response;
  const objectTypes = new Map((registry?.objectTypes ?? []).map((objectType) => [objectType.id, objectType]));
  const members = response.items.flatMap((member) => {
    if (!member.record) return [];
    const objectTypeId = member.objectTypeId ?? member.record.objectTypeId;
    const authorized = authorizePlatformObjectRecord(
      member.record,
      objectTypes.get(objectTypeId),
      access,
      response.generatedAt
    );
    return authorized.record ? [{
      objectTypeId,
      objectId: member.objectId,
      ordinal: member.ordinal,
      state: "present" as const,
      record: authorized.record
    }] : [];
  });
  const hasMore = response.page.nextCursor !== null;
  const totalMode = hasMore ? "lower_bound" as const : "exact" as const;
  return {
    ...response,
    coverage: members.length ? "available" : "unavailable",
    membership: {
      ...response.membership,
      total: members.length,
      totalMode
    },
    page: {
      ...response.page,
      total: members.length,
      totalMode
    },
    items: members,
    spatialDensity: undefined,
    historyCoverage: undefined,
    diagnostics: [
      ...response.diagnostics,
      "Absent, unknown, and unauthorized historical members are omitted; aggregate density and coverage counts are suppressed under object security."
    ]
  };
}

export function registryForObjectSecurity(
  source: PlatformObjectSecurityRegistrySource | undefined,
  access?: PlatformObjectSetAccessRequest,
  objectTypeIds?: readonly string[]
): OntologyRegistryResponse | undefined {
  const registry = source?.({
    ...(access?.organizationId ? { organizationId: access.organizationId } : {}),
    ...(access?.spaceId ? { spaceId: access.spaceId } : {}),
    ...(access?.projectId ? { projectId: access.projectId } : {}),
    ...(access?.resourceId ? { resourceId: access.resourceId } : {}),
    ...(access?.resourceType ? { resourceType: access.resourceType } : {}),
    ...(access?.scope ? { scope: access.scope } : {})
  });
  // Registry providers may return their full schema inventory even when a
  // project is requested. Apply the native visibility contract before merging
  // endpoint security plans; another project's same-named Object is not an
  // authority for this read. Keep cross-resource endpoints in this project.
  if (!registry || !access?.projectId) return registry;
  return effectiveOntologyObjectReadRegistry(registry, access, undefined, objectTypeIds === undefined ? {inventory: true} : {objectTypeIds});
}

export function registryHasActiveObjectPolicies(
  registry: OntologyRegistryResponse | undefined,
  objectTypeId?: string
): boolean {
  return (registry?.objectTypes ?? []).some((objectType) => (
    (!objectTypeId || objectType.id === objectTypeId)
    && Boolean(objectType.security)
  ));
}

function allowed(
  record: PlatformObjectRecord,
  decision: PlatformObjectSecurityDecision,
  evaluatedAt: string
): PlatformAuthorizedObjectRecord {
  return {
    decision,
    record: {
      ...record,
      security: {
        decision: "allowed",
        mode: decision.mode,
        objectPolicyIds: [...decision.objectPolicyIds],
        propertyPolicyIds: [...decision.propertyPolicyIds],
        redactedPropertyIds: [...decision.redactedPropertyIds],
        evaluatedAt
      }
    }
  };
}

function denied(reason: string): PlatformAuthorizedObjectRecord {
  return {
    decision: {
      ok: false,
      mode: "object_policy",
      objectPolicyIds: [],
      propertyPolicyIds: [],
      redactedPropertyIds: [],
      reason
    }
  };
}

function activePolicy(policy: OntologyObjectSecurityPolicySummary): boolean {
  return policy.status === "ready";
}

function policyAllows(
  policy: OntologyObjectSecurityPolicySummary,
  record: PlatformObjectRecord,
  principal: PlatformObjectSetPrincipal | undefined
): boolean {
  if (!principalSatisfiesObjectSecurityPolicyRequirements(policy, principal)) return false;
  return policy.condition ? evaluateCondition(policy.condition, record, principal!) : true;
}

export function principalSatisfiesObjectSecurityPolicyRequirements(
  policy: OntologyObjectSecurityPolicySummary,
  principal: PlatformObjectSetPrincipal | undefined
): boolean {
  if (!principal?.id) return false;
  if (!containsAll(principal.markingIds, policy.markingIds)) return false;
  if (!overlapsOrUnrestricted(principal.organizationIds, policy.organizationIds)) return false;
  if (!containsAll(principal.classificationIds, policy.classificationIds)) return false;
  const requirements = policy.principalRequirements;
  if (requirements?.roleIds?.length || requirements?.permissionIds?.length) return false;
  if (policy.condition && conditionUsesRetiredPrincipalAuthority(policy.condition)) return false;
  if (requirements?.userIds?.length && !includesId(requirements.userIds, principal.id)) return false;
  if (requirements?.groupIds?.length && !overlapsId(principal.groups, requirements.groupIds)) return false;
  return true;
}

function conditionUsesRetiredPrincipalAuthority(condition: OntologySecurityConditionExpression): boolean {
  if (condition.kind === "comparison") {
    return [condition.left, condition.right].some((source) => source?.kind === "principal"
      && (source.attribute === "roles" || source.attribute === "permissions"));
  }
  if (condition.kind === "not") return conditionUsesRetiredPrincipalAuthority(condition.clause);
  return condition.clauses.some(conditionUsesRetiredPrincipalAuthority);
}

function evaluateCondition(
  condition: OntologySecurityConditionExpression,
  record: PlatformObjectRecord,
  principal: PlatformObjectSetPrincipal
): boolean {
  const state = { nodes: 0 };
  return visitCondition(condition, 1, state, (clause) => evaluateComparison(clause, record, principal));
}

function visitCondition(
  condition: OntologySecurityConditionExpression,
  depth: number,
  state: { nodes: number },
  compare: (condition: Extract<OntologySecurityConditionExpression, { kind: "comparison" }>) => boolean
): boolean {
  state.nodes += 1;
  if (depth > MAX_SECURITY_CONDITION_DEPTH || state.nodes > MAX_SECURITY_CONDITION_NODES) return false;
  if (condition.kind === "comparison") {
    if (!condition.left || !["equals", "not_equals", "in", "contains", "overlaps", "exists"].includes(condition.operator)) return false;
    return compare(condition);
  }
  if (condition.kind === "not") return !visitCondition(condition.clause, depth + 1, state, compare);
  if (condition.kind !== "group" || !condition.clauses.length) return false;
  return condition.operator === "all"
    ? condition.clauses.every((clause) => visitCondition(clause, depth + 1, state, compare))
    : condition.operator === "any"
      ? condition.clauses.some((clause) => visitCondition(clause, depth + 1, state, compare))
      : false;
}

function evaluateComparison(
  condition: Extract<OntologySecurityConditionExpression, { kind: "comparison" }>,
  record: PlatformObjectRecord,
  principal: PlatformObjectSetPrincipal
): boolean {
  const left = securityValue(condition.left, record, principal);
  if (condition.operator === "exists") return left !== undefined && left !== null;
  if (!condition.right) return false;
  const right = securityValue(condition.right, record, principal);
  if (condition.operator === "equals") return valuesEqual(left, right);
  if (condition.operator === "not_equals") return !valuesEqual(left, right);
  if (condition.operator === "in") return valueArray(right).some((value) => valuesEqual(left, value));
  if (condition.operator === "contains") return valueArray(left).some((value) => valuesEqual(value, right));
  if (condition.operator === "overlaps") {
    const rightValues = valueArray(right);
    return valueArray(left).some((leftValue) => rightValues.some((rightValue) => valuesEqual(leftValue, rightValue)));
  }
  return false;
}

function securityValue(
  source: OntologySecurityValueSource,
  record: PlatformObjectRecord,
  principal: PlatformObjectSetPrincipal
): unknown {
  if (source.kind === "literal") return source.value;
  if (source.kind === "object_property") return record.properties[source.propertyId];
  const standard: Record<string, unknown> = {
    id: principal.id,
    groups: principal.groups,
    organizationIds: principal.organizationIds,
    markingIds: principal.markingIds,
    classificationIds: principal.classificationIds
  };
  return Object.prototype.hasOwnProperty.call(standard, source.attribute)
    ? standard[source.attribute]
    : principal.attributes?.[source.attribute];
}

function projectRecord(
  record: PlatformObjectRecord,
  objectType: OntologyObjectTypeDefinition,
  redactedPropertyIds: string[]
): PlatformObjectRecord {
  if (!redactedPropertyIds.length) return record;
  const redacted = new Set(redactedPropertyIds);
  const properties = { ...record.properties };
  for (const propertyId of redacted) properties[propertyId] = null;
  const timeSeries = record.timeSeries
    ? { properties: Object.fromEntries(Object.entries(record.timeSeries.properties).filter(([propertyId]) => !redacted.has(propertyId))) }
    : undefined;
  const spatial = record.spatial ? {
    ...record.spatial,
    pointBindings: record.spatial.pointBindings.filter((binding) => (
      !redacted.has(binding.longitudePropertyId) && !redacted.has(binding.latitudePropertyId)
    )),
    ...(record.spatial.trackBindings ? {
      trackBindings: record.spatial.trackBindings.filter((binding) => (
        !redacted.has(binding.latitudeTimeSeriesPropertyId) && !redacted.has(binding.longitudeTimeSeriesPropertyId)
      ))
    } : {}),
    ...(record.spatial.shapeBindings ? {
      shapeBindings: record.spatial.shapeBindings.filter((binding) => !redacted.has(binding.propertyId))
    } : {}),
    ...(record.spatial.h3Bindings ? {
      h3Bindings: record.spatial.h3Bindings.filter((binding) => !redacted.has(binding.propertyId))
    } : {}),
    ...(record.spatial.radiusPropertyId && redacted.has(record.spatial.radiusPropertyId)
      ? { radiusPropertyId: undefined }
      : {})
  } : undefined;
  return {
    ...record,
    properties,
    ...(objectType.displayField && redacted.has(objectType.displayField) ? { displayName: undefined } : {}),
    ...(spatial ? { spatial } : {}),
    ...(timeSeries ? { timeSeries } : {})
  };
}

function containsAll(actual: string[] | undefined, required: string[] | undefined): boolean {
  if (!required?.length) return true;
  const actualIds = idSet(actual);
  return required.every((item) => actualIds.has(item.toLowerCase()));
}

function overlapsOrUnrestricted(actual: string[] | undefined, required: string[] | undefined): boolean {
  return !required?.length || overlapsId(actual, required);
}

function overlapsId(actual: string[] | undefined, required: string[]): boolean {
  const actualIds = idSet(actual);
  return required.some((item) => actualIds.has(item.toLowerCase()));
}

function includesId(ids: string[], value: string): boolean {
  return ids.some((id) => id.toLowerCase() === value.toLowerCase());
}

function idSet(values: string[] | undefined): Set<string> {
  return new Set((values ?? []).map((value) => value.toLowerCase()));
}

function valueArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

function valuesEqual(left: unknown, right: unknown): boolean {
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left)
      && Array.isArray(right)
      && left.length === right.length
      && left.every((value, index) => valuesEqual(value, right[index]));
  }
  return typeof left === "string" && typeof right === "string"
    ? left === right
    : Object.is(left, right);
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values));
}
