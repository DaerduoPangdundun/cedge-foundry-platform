import type { OntologyObjectSecurityMetadata } from "#shared/ontology";
import { isRecord } from "./platform_ontology_payload_primitives.js";
import { parseOntologyObjectSourceEvidence } from "#shared/ontology";

/** Preserve policy expressions for semantic validation; never silently drop a supplied policy. */
export function objectSecurityFromPayload(value: unknown): OntologyObjectSecurityMetadata | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value) || !["datasource", "override", "unknown"].includes(String(value.inheritance)))
    throw new Error("Object security requires a valid inheritance mode");
  for (const key of ["objectPolicies", "propertyPolicies"]) {
    if (!Array.isArray(value[key])) throw new Error(`Object security ${key} must be an array`);
    for (const policy of value[key]) {
      if (!isRecord(policy) || typeof policy.id !== "string"
        || !(typeof policy.label === "string" || isRecord(policy.label))
        || !["ready", "running", "partial", "blocked", "failed", "not_started", "unknown"].includes(String(policy.status)))
        throw new Error("Object security contains an invalid policy");
      for (const field of ["propertyIds", "markingIds", "organizationIds", "classificationIds"])
        if (policy[field] !== undefined && !stringList(policy[field]))
          throw new Error(`Object security ${field} must be a string array`);
      if (policy.principalRequirements !== undefined) {
        if (!isRecord(policy.principalRequirements)) throw new Error("Invalid security principal requirements");
        for (const field of ["userIds", "groupIds", "roleIds", "permissionIds"])
          if (policy.principalRequirements[field] !== undefined && !stringList(policy.principalRequirements[field]))
            throw new Error(`Security principal ${field} must be a string array`);
      }
    }
  }
  return structuredClone({
    inheritance: value.inheritance,
    objectPolicies: value.objectPolicies,
    propertyPolicies: value.propertyPolicies,
    ...(value.sourceEvidence !== undefined ? { sourceEvidence: parseOntologyObjectSourceEvidence(value.sourceEvidence) } : {}),
  }) as OntologyObjectSecurityMetadata;
}

function stringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}
