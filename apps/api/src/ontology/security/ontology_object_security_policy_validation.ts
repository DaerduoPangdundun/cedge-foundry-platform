import type {
  OntologyObjectSecurityPolicySummary,
  OntologyObjectTypeDefinition,
  OntologySecurityConditionExpression,
  OntologySecurityValueSource
} from "#shared/ontology";
import { validateObjectSourceEvidenceProperties, validateObjectSourceEvidenceReferences } from "./ontology_object_source_evidence.js";

const MAX_OBJECT_POLICIES = 20;
const MAX_PROPERTY_POLICIES = 100;
const MAX_POLICY_PROPERTIES = 500;
const MAX_REQUIREMENT_VALUES = 500;
const MAX_CONDITION_DEPTH = 8;
const MAX_CONDITION_NODES = 200;

export function validateOntologyObjectSecurityPolicyConfiguration(
  objectType: OntologyObjectTypeDefinition,
  sourceObjectTypes?: readonly OntologyObjectTypeDefinition[]
): string[] {
  const security = objectType.security;
  if (!security) return [];
  if (security.inheritance === "unknown") {
    return [`Object type ${objectType.id} security inheritance cannot be unknown in a published definition.`];
  }
  const objectPolicies = security.objectPolicies ?? [];
  const propertyPolicies = security.propertyPolicies ?? [];
  const issues: string[] = [...validateObjectSourceEvidenceProperties(objectType),
    ...(sourceObjectTypes ? validateObjectSourceEvidenceReferences(objectType, sourceObjectTypes) : [])];
  if (objectPolicies.length > MAX_OBJECT_POLICIES) {
    issues.push(`Object type ${objectType.id} supports at most ${MAX_OBJECT_POLICIES} object security policies.`);
  }
  if (propertyPolicies.length > MAX_PROPERTY_POLICIES) {
    issues.push(`Object type ${objectType.id} supports at most ${MAX_PROPERTY_POLICIES} property security policies.`);
  }
  if (security.inheritance === "override" && !objectPolicies.some(activePolicy)) {
    issues.push(`Object type ${objectType.id} object-policy mode requires at least one ready object security policy.`);
  }
  if (security.inheritance !== "override" && propertyPolicies.some(activePolicy)) {
    issues.push(`Object type ${objectType.id} property policies require object-policy mode.`);
  }
  const definedProperties = new Set(objectType.properties.map((property) => property.id));
  const policyIds = new Set<string>();
  for (const policy of [...objectPolicies, ...propertyPolicies]) {
    const id = policy.id.trim();
    if (!id) issues.push(`Object type ${objectType.id} contains a security policy with an empty id.`);
    if (id && policyIds.has(id)) issues.push(`Object type ${objectType.id} contains duplicate security policy id ${id}.`);
    if (id) policyIds.add(id);
    if (!localizedLabelPresent(policy.label)) {
      issues.push(`Object type ${objectType.id} security policy ${id || "<unknown>"} requires a label.`);
    }
    issues.push(...validateRequirements(objectType.id, policy));
    if (policy.condition) {
      if (!validOntologySecurityCondition(policy.condition)) {
        issues.push(`Object type ${objectType.id} security policy ${id || "<unknown>"} contains an invalid or over-complex condition.`);
      } else {
        for (const attribute of retiredPrincipalAuthorityAttributes(policy.condition)) {
          issues.push(`Object type ${objectType.id} security policy ${id || "<unknown>"} uses retired principal ${attribute}; use project roles for resource access and user or group attributes for granular object security.`);
        }
        for (const propertyId of conditionObjectPropertyIds(policy.condition)) {
          if (!definedProperties.has(propertyId)) {
            issues.push(`Object type ${objectType.id} security policy ${id || "<unknown>"} condition references unknown property ${propertyId}.`);
          }
        }
      }
    }
  }

  const assignedProperties = new Set<string>();
  for (const policy of objectPolicies) {
    if (policy.propertyIds?.length) {
      issues.push(`Object security policy ${policy.id} cannot target individual properties.`);
    }
  }
  for (const policy of propertyPolicies.filter(activePolicy)) {
    const propertyIds = policy.propertyIds ?? [];
    if (!propertyIds.length) issues.push(`Property security policy ${policy.id} has no properties.`);
    if (propertyIds.length > MAX_POLICY_PROPERTIES) {
      issues.push(`Property security policy ${policy.id} supports at most ${MAX_POLICY_PROPERTIES} properties.`);
    }
    for (const propertyId of propertyIds) {
      if (!definedProperties.has(propertyId)) {
        issues.push(`Property security policy ${policy.id} references unknown property ${propertyId}.`);
      }
      if (propertyId === objectType.primaryKey) {
        issues.push(`Primary key ${propertyId} cannot be protected by a property security policy.`);
      }
      if (assignedProperties.has(propertyId)) {
        issues.push(`Property ${propertyId} belongs to more than one active property security policy.`);
      }
      assignedProperties.add(propertyId);
    }
  }
  return issues;
}

export function validOntologySecurityCondition(condition: OntologySecurityConditionExpression): boolean {
  return visitCondition(condition, 1, { nodes: 0 });
}

function visitCondition(
  condition: OntologySecurityConditionExpression,
  depth: number,
  state: { nodes: number }
): boolean {
  state.nodes += 1;
  if (depth > MAX_CONDITION_DEPTH || state.nodes > MAX_CONDITION_NODES) return false;
  if (condition.kind === "comparison") {
    if (!validSource(condition.left)) return false;
    if (!["equals", "not_equals", "in", "contains", "overlaps", "exists"].includes(condition.operator)) return false;
    return condition.operator === "exists" ? condition.right === undefined : Boolean(condition.right && validSource(condition.right));
  }
  if (condition.kind === "not") return visitCondition(condition.clause, depth + 1, state);
  if (condition.kind !== "group" || !["all", "any"].includes(condition.operator)) return false;
  if (!condition.clauses.length || condition.clauses.length > 50) return false;
  return condition.clauses.every((clause) => visitCondition(clause, depth + 1, state));
}

function validSource(source: OntologySecurityValueSource): boolean {
  if (source.kind === "literal") return validLiteral(source.value);
  if (source.kind === "object_property") return validId(source.propertyId);
  return source.kind === "principal" && validId(source.attribute);
}

function validLiteral(value: unknown): boolean {
  if (value === null || ["string", "number", "boolean"].includes(typeof value)) return true;
  return Array.isArray(value)
    && value.length <= MAX_REQUIREMENT_VALUES
    && value.every((item) => item === null || ["string", "number", "boolean"].includes(typeof item));
}

function validateRequirements(
  objectTypeId: string,
  policy: OntologyObjectSecurityPolicySummary
): string[] {
  const issues: string[] = [];
  if (policy.principalRequirements?.roleIds?.length) {
    issues.push(`Object type ${objectTypeId} security policy ${policy.id} uses retired row-policy roles; grant resource access at the project boundary and use groups for granular object security.`);
  }
  if (policy.principalRequirements?.permissionIds?.length) {
    issues.push(`Object type ${objectTypeId} security policy ${policy.id} uses retired row-policy permissions; enforce account permissions before object security and use groups or user attributes for granular object security.`);
  }
  for (const [label, values] of [
    ["markings", policy.markingIds],
    ["organizations", policy.organizationIds],
    ["classifications", policy.classificationIds],
    ["users", policy.principalRequirements?.userIds],
    ["groups", policy.principalRequirements?.groupIds],
    ["roles", policy.principalRequirements?.roleIds],
    ["permissions", policy.principalRequirements?.permissionIds]
  ] as const) {
    if ((values?.length ?? 0) > MAX_REQUIREMENT_VALUES) {
      issues.push(`Object type ${objectTypeId} security policy ${policy.id} supports at most ${MAX_REQUIREMENT_VALUES} ${label}.`);
    }
    if (values?.some((value) => !validId(value))) {
      issues.push(`Object type ${objectTypeId} security policy ${policy.id} contains an invalid ${label} identifier.`);
    }
  }
  return issues;
}

function retiredPrincipalAuthorityAttributes(
  condition: OntologySecurityConditionExpression
): string[] {
  const attributes = new Set<string>();
  const visitSource = (source: OntologySecurityValueSource | undefined): void => {
    if (source?.kind === "principal" && ["roles", "permissions"].includes(source.attribute)) {
      attributes.add(source.attribute);
    }
  };
  const visit = (entry: OntologySecurityConditionExpression): void => {
    if (entry.kind === "comparison") {
      visitSource(entry.left);
      visitSource(entry.right);
      return;
    }
    if (entry.kind === "not") return visit(entry.clause);
    entry.clauses.forEach(visit);
  };
  visit(condition);
  return [...attributes];
}

function activePolicy(policy: OntologyObjectSecurityPolicySummary): boolean {
  return policy.status === "ready";
}

function conditionObjectPropertyIds(condition: OntologySecurityConditionExpression): Set<string> {
  const ids = new Set<string>();
  const visit = (entry: OntologySecurityConditionExpression): void => {
    if (entry.kind === "comparison") {
      if (entry.left.kind === "object_property") ids.add(entry.left.propertyId);
      if (entry.right?.kind === "object_property") ids.add(entry.right.propertyId);
      return;
    }
    if (entry.kind === "not") {
      visit(entry.clause);
      return;
    }
    entry.clauses.forEach(visit);
  };
  visit(condition);
  return ids;
}

function localizedLabelPresent(value: unknown): boolean {
  if (typeof value === "string") return Boolean(value.trim());
  return Boolean(value && typeof value === "object"
    && Object.values(value as Record<string, unknown>).some(localizedLabelPresent));
}

function validId(value: string): boolean {
  return Boolean(value.trim()) && value.length <= 500;
}
