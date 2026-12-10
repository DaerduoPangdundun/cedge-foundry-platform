import type {
  OntologyObjectSecurityPolicySummary,
  OntologyObjectTypeDefinition,
  OntologySecurityConditionExpression,
  OntologySecurityValueSource
} from "#shared/ontology";
import type { PlatformObjectSetPrincipal } from "#shared/objects";
import type { PlatformObjectIndexSecurityPlan } from "../../../platform/objects/index/platform_object_index_persistence.js";
import { serializedPostgresJsonbValue } from "./platform_persistence_postgres_jsonb_batches.js";
import { objectRecordCurrentSourceForType, objectRecordEvidenceForType } from "../../../platform/objects/evidence/platform_object_record_evidence.js";

const MAX_DEPTH = 8;
const MAX_NODES = 200;

export function postgresObjectSecurityPredicate(
  security: PlatformObjectIndexSecurityPlan | undefined,
  params: unknown[],
  objectAlias = "objects"
): string {
  if (!security) return "false";
  if (security.kind === "object_security_disabled") {
    return security.reason === "trusted_maintenance" ? "true" : "false";
  }
  if (!security.objectTypes.length) return "false";
  const initialParamCount = params.length;
  const predicates = security.objectTypes.map((objectType) => {
    params.push(objectType.id);
    const objectTypePredicate = `${objectAlias}.object_type_id = $${params.length}`;
    const policyParamStart = params.length;
    let policyPredicate = objectTypeSecurityPredicate(
      objectType,
      security.principal,
      security.datasourceAccess,
      params,
      objectAlias
    );
    if (security.recordEvidence?.currentSources && Object.hasOwn(security.recordEvidence.currentSources, objectType.id)) {
      const current = objectRecordCurrentSourceForType(objectType, security.principal, security.recordEvidence);
      if (!current) policyPredicate = "false";
      else {
        params.push(current.dataSourceId, objectType.primaryKey,
          serializedPostgresJsonbValue(current.records, { maxBytes: 2 * 1024 * 1024, valueLabel: "Current source rows" }).json);
        policyPredicate = `(${policyPredicate} and ${objectAlias}.data_source_id = $${params.length - 2}
          and ${objectAlias}.payload->'source'->>'dataSourceId' = ${objectAlias}.data_source_id
          and ${objectAlias}.payload->>'objectTypeId' = ${objectAlias}.object_type_id
          and ${objectAlias}.payload->>'objectId' = ${objectAlias}.object_id
          and ${objectAlias}.payload->'properties'->>$${params.length - 1} = ${objectAlias}.object_id
          and $${params.length}::jsonb -> ${objectAlias}.object_id = ${objectAlias}.payload->'properties')`;
      }
    }
    if (objectType.security?.sourceEvidence !== undefined && policyPredicate !== "false") {
      if (!objectRecordEvidenceForType(objectType, security.principal, security.recordEvidence)) policyPredicate = "false";
      else {
        const slots = [objectType, security.recordEvidence, security.principal].map(value => {
          params.push(serializedPostgresJsonbValue(value, { maxBytes: 2 * 1024 * 1024, valueLabel: "Object source evidence" }).json);
          return `$${params.length}::jsonb`;
        });
        policyPredicate = `(${policyPredicate} and ${objectAlias}.object_id = ${objectAlias}.payload->>'objectId' and `
          + `platform_object_source_evidence_allows(${slots[0]}, ${objectAlias}.payload, ${objectAlias}.data_source_id, ${slots[1]}, ${slots[2]}))`;
      }
    }
    // A rejected attestation replaces the entire policy expression. Remove its
    // abandoned parameters too; untyped holes make PostgreSQL reject the query.
    if (policyPredicate === "false") params.length = policyParamStart;
    return `(${objectTypePredicate} and ${policyPredicate})`;
  });
  if (predicates.length === 1 && predicates[0]?.endsWith(" and false)")) {
    params.length = initialParamCount;
    return "false";
  }
  return `(${predicates.join(" or ")})`;
}

function objectTypeSecurityPredicate(
  objectType: OntologyObjectTypeDefinition,
  principal: PlatformObjectSetPrincipal,
  datasourceAccess: import("#shared/objects").PlatformObjectSetAccessRequest["datasourceAccess"],
  params: unknown[],
  objectAlias: string
): string {
  if (!objectType.security) return "true";
  if (objectType.security.inheritance === "datasource") {
    return datasourceAccessPredicate(datasourceAccess, params, objectAlias);
  }
  if (objectType.security.inheritance !== "override") return "false";
  const policies = objectType.security.objectPolicies.filter((policy) => policy.status === "ready");
  if (!policies.length) return "false";
  const initialParamCount = params.length;
  const predicates = policies.map((policy) =>
    compilePolicy(policy, principal, params, objectAlias, { nodes: 0 })
  );
  if (predicates.some((predicate) => predicate === "false")) {
    params.length = initialParamCount;
    return "false";
  }
  return `(${predicates.join(" and ")})`;
}

function datasourceAccessPredicate(
  access: import("#shared/objects").PlatformObjectSetAccessRequest["datasourceAccess"],
  params: unknown[],
  objectAlias: string
): string {
  if (!access) return "false";
  if (access.source === "system") return "true";
  const clauses: string[] = [];
  if (access.dataSourceIds?.length) {
    params.push(access.dataSourceIds);
    clauses.push(`${objectAlias}.data_source_id = any($${params.length}::text[])`);
  }
  for (const projectId of access.projectIds ?? []) {
    params.push(`dataset:${encodeURIComponent(projectId)}:`);
    clauses.push(`starts_with(coalesce(${objectAlias}.data_source_id, ''), $${params.length}::text)`);
  }
  return clauses.length ? `(${clauses.join(" or ")})` : "false";
}

function compilePolicy(
  policy: OntologyObjectSecurityPolicySummary,
  principal: PlatformObjectSetPrincipal,
  params: unknown[],
  objectAlias: string,
  state: { nodes: number }
): string {
  if (policy.principalRequirements?.roleIds?.length
    || policy.principalRequirements?.permissionIds?.length
    || (policy.condition && conditionUsesRetiredPrincipalAuthority(policy.condition))
    || !containsAll(principal.markingIds, policy.markingIds)
    || !overlapsOrUnrestricted(principal.organizationIds, policy.organizationIds)
    || !containsAll(principal.classificationIds, policy.classificationIds)
    || !principalRequirementsAllow(policy, principal)) {
    return "false";
  }
  return policy.condition
    ? compileCondition(policy.condition, principal, params, objectAlias, state, 1)
    : "true";
}

function compileCondition(
  condition: OntologySecurityConditionExpression,
  principal: PlatformObjectSetPrincipal,
  params: unknown[],
  objectAlias: string,
  state: { nodes: number },
  depth: number
): string {
  state.nodes += 1;
  if (depth > MAX_DEPTH || state.nodes > MAX_NODES) return "false";
  if (condition.kind === "group") {
    if (!condition.clauses.length) return "false";
    const clauses = condition.clauses.map((clause) =>
      compileCondition(clause, principal, params, objectAlias, state, depth + 1)
    );
    return `(${clauses.join(condition.operator === "all" ? " and " : " or ")})`;
  }
  if (condition.kind === "not") {
    return `not (${compileCondition(condition.clause, principal, params, objectAlias, state, depth + 1)})`;
  }
  const left = valueExpression(condition.left, principal, params, objectAlias);
  if (condition.operator === "exists") return `(${left} is not null and ${left} <> 'null'::jsonb)`;
  if (!condition.right) return "false";
  const right = valueExpression(condition.right, principal, params, objectAlias);
  if (condition.operator === "equals") return `${left} is not distinct from ${right}`;
  if (condition.operator === "not_equals") return `${left} is distinct from ${right}`;
  if (condition.operator === "in") return arrayContains(right, left);
  if (condition.operator === "contains") return arrayContains(left, right);
  return `exists (
    select 1
    from jsonb_array_elements(${asArray(left)}) security_left(value)
    join jsonb_array_elements(${asArray(right)}) security_right(value)
      on security_left.value = security_right.value
  )`;
}

function valueExpression(
  source: OntologySecurityValueSource,
  principal: PlatformObjectSetPrincipal,
  params: unknown[],
  objectAlias: string
): string {
  if (source.kind === "object_property") {
    params.push(source.propertyId);
    return `${objectAlias}.payload -> 'properties' -> $${params.length}`;
  }
  const value = source.kind === "literal" ? source.value : principalValue(principal, source.attribute);
  if (value === undefined) return "null";
  params.push(serializedPostgresJsonbValue(value ?? null, {
    valueLabel: "object security policy value"
  }).json);
  return `$${params.length}::jsonb`;
}

function arrayContains(array: string, value: string): string {
  return `exists (
    select 1 from jsonb_array_elements(${asArray(array)}) security_value(value)
    where security_value.value = ${value}
  )`;
}

function asArray(expression: string): string {
  return `case
    when ${expression} is null then '[]'::jsonb
    when jsonb_typeof(${expression}) = 'array' then ${expression}
    else jsonb_build_array(${expression})
  end`;
}

function principalValue(principal: PlatformObjectSetPrincipal, attribute: string): unknown {
  const standard: Record<string, unknown> = {
    id: principal.id,
    groups: principal.groups,
    organizationIds: principal.organizationIds,
    markingIds: principal.markingIds,
    classificationIds: principal.classificationIds
  };
  return Object.hasOwn(standard, attribute) ? standard[attribute] : principal.attributes?.[attribute];
}

function principalRequirementsAllow(
  policy: OntologyObjectSecurityPolicySummary,
  principal: PlatformObjectSetPrincipal
): boolean {
  const requirements = policy.principalRequirements;
  return !(requirements?.userIds?.length && !includesId(requirements.userIds, principal.id ?? ""))
    && !(requirements?.groupIds?.length && !overlaps(principal.groups, requirements.groupIds));
}

function conditionUsesRetiredPrincipalAuthority(condition: OntologySecurityConditionExpression): boolean {
  if (condition.kind === "comparison") {
    return [condition.left, condition.right].some((source) => source?.kind === "principal"
      && (source.attribute === "roles" || source.attribute === "permissions"));
  }
  if (condition.kind === "not") return conditionUsesRetiredPrincipalAuthority(condition.clause);
  return condition.clauses.some(conditionUsesRetiredPrincipalAuthority);
}

function containsAll(actual: string[] | undefined, required: string[] | undefined): boolean {
  if (!required?.length) return true;
  const values = new Set((actual ?? []).map((value) => value.toLowerCase()));
  return required.every((value) => values.has(value.toLowerCase()));
}

function overlapsOrUnrestricted(actual: string[] | undefined, required: string[] | undefined): boolean {
  return !required?.length || overlaps(actual, required);
}

function overlaps(actual: string[] | undefined, required: string[]): boolean {
  const values = new Set((actual ?? []).map((value) => value.toLowerCase()));
  return required.some((value) => values.has(value.toLowerCase()));
}

function includesId(values: string[], expected: string): boolean {
  return values.some((value) => value.toLowerCase() === expected.toLowerCase());
}
