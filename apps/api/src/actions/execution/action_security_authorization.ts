import type {
  ActionAccessConstraintsDefinition,
  ActionSecurityBoundaryDefinition
} from "#shared/actions";
import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import type {
  PlatformObjectSecurityDecision,
  PlatformObjectSecurityProjection
} from "#shared/objects";

type SecurityDecisionEvidence = Pick<
  PlatformObjectSecurityDecision | PlatformObjectSecurityProjection,
  "mode" | "objectPolicyIds" | "propertyPolicyIds"
>;

export interface ActionSecurityEvidence {
  coverage: "verified" | "unavailable";
  mandatoryMarkingIds: string[];
  organizationIds: string[];
  classificationIds: string[];
  reason?: string;
}

export function actionSecurityBoundaryConfigured(
  boundary: ActionSecurityBoundaryDefinition | undefined
): boolean {
  return Boolean(
    boundary?.classification.markingIds.length
    || boundary?.mandatoryMarkingIds.length
    || boundary?.organizationIds.length
  );
}

export function actionAccessConstraintsDiffer(
  constraints: ActionAccessConstraintsDefinition | undefined
): boolean {
  if (!constraints) return false;
  return canonicalBoundary(constraints.read) !== canonicalBoundary(constraints.write);
}

export function actionSecurityEvidence(
  objectType: OntologyObjectTypeDefinition | undefined,
  security: SecurityDecisionEvidence | undefined
): ActionSecurityEvidence {
  if (!objectType) return unavailable("The authoritative Ontology object type is unavailable.");
  if (!objectType.security) return verified();
  if (security?.mode === "unrestricted") return verified();
  if (objectType.security.inheritance !== "override" || security?.mode === "datasource_policy") {
    return unavailable("Datasource security does not expose verified marking evidence to the Action runtime.");
  }
  if (!security) return unavailable("Object-security decision evidence is unavailable.");

  const policyIds = new Set([...security.objectPolicyIds, ...security.propertyPolicyIds]);
  const policies = [
    ...objectType.security.objectPolicies,
    ...objectType.security.propertyPolicies
  ].filter((policy) => policy.status === "ready" && policyIds.has(policy.id));
  const resolvedIds = new Set(policies.map((policy) => policy.id));
  const missingPolicyIds = [...policyIds].filter((policyId) => !resolvedIds.has(policyId));
  if (missingPolicyIds.length) {
    return unavailable(`Security policy evidence is missing: ${missingPolicyIds.join(", ")}.`);
  }
  return verified(
    policies.flatMap((policy) => policy.markingIds ?? []),
    policies.flatMap((policy) => policy.organizationIds ?? []),
    policies.flatMap((policy) => policy.classificationIds ?? [])
  );
}

export function actionReadSecurityBlockers(
  boundary: ActionSecurityBoundaryDefinition | undefined,
  evidence: ActionSecurityEvidence,
  label: string
): string[] {
  if (!actionSecurityBoundaryConfigured(boundary)) return [];
  if (evidence.coverage !== "verified") {
    return [`${label} read security cannot be verified: ${evidence.reason ?? "security evidence is unavailable"}`];
  }
  const blockers: string[] = [];
  const unexpectedMarkings = outside(evidence.mandatoryMarkingIds, boundary!.mandatoryMarkingIds);
  const unexpectedOrganizations = outside(evidence.organizationIds, boundary!.organizationIds);
  const unexpectedClassifications = outside(
    evidence.classificationIds,
    boundary!.classification.markingIds
  );
  if (unexpectedMarkings.length) {
    blockers.push(`${label} exceeds the Action read mandatory-marking boundary: ${unexpectedMarkings.join(", ")}.`);
  }
  if (unexpectedOrganizations.length) {
    blockers.push(`${label} exceeds the Action read organization boundary: ${unexpectedOrganizations.join(", ")}.`);
  }
  if (unexpectedClassifications.length) {
    blockers.push(`${label} exceeds the Action read classification boundary: ${unexpectedClassifications.join(", ")}.`);
  }
  return blockers;
}

export function actionWriteSecurityBlockers(
  boundary: ActionSecurityBoundaryDefinition | undefined,
  evidence: ActionSecurityEvidence,
  label: string
): string[] {
  if (!actionSecurityBoundaryConfigured(boundary)) return [];
  if (evidence.coverage !== "verified") {
    return [`${label} write security cannot be verified: ${evidence.reason ?? "security evidence is unavailable"}`];
  }
  const blockers: string[] = [];
  const missingMarkings = outside(boundary!.mandatoryMarkingIds, evidence.mandatoryMarkingIds);
  if (missingMarkings.length) {
    blockers.push(`${label} is below the Action write mandatory-marking boundary: ${missingMarkings.join(", ")}.`);
  }
  if (boundary!.organizationIds.length && !overlaps(boundary!.organizationIds, evidence.organizationIds)) {
    blockers.push(`${label} is below the Action write organization boundary: one of ${boundary!.organizationIds.join(", ")} is required.`);
  }
  const requiredClassifications = boundary!.classification.markingIds;
  const classificationSatisfied = boundary!.classification.mode === "any"
    ? !requiredClassifications.length || overlaps(requiredClassifications, evidence.classificationIds)
    : outside(requiredClassifications, evidence.classificationIds).length === 0;
  if (!classificationSatisfied) {
    blockers.push(
      `${label} is below the Action write classification boundary (${boundary!.classification.mode} of ${requiredClassifications.join(", ")}).`
    );
  }
  return blockers;
}

function verified(
  mandatoryMarkingIds: string[] = [],
  organizationIds: string[] = [],
  classificationIds: string[] = []
): ActionSecurityEvidence {
  return {
    coverage: "verified",
    mandatoryMarkingIds: unique(mandatoryMarkingIds),
    organizationIds: unique(organizationIds),
    classificationIds: unique(classificationIds)
  };
}

function unavailable(reason: string): ActionSecurityEvidence {
  return {
    coverage: "unavailable",
    mandatoryMarkingIds: [],
    organizationIds: [],
    classificationIds: [],
    reason
  };
}

function canonicalBoundary(boundary: ActionSecurityBoundaryDefinition): string {
  return JSON.stringify({
    classification: {
      mode: boundary.classification.mode,
      markingIds: unique(boundary.classification.markingIds).sort()
    },
    mandatoryMarkingIds: unique(boundary.mandatoryMarkingIds).sort(),
    organizationIds: unique(boundary.organizationIds).sort()
  });
}

function outside(values: string[], boundary: string[]): string[] {
  const allowed = new Set(boundary);
  return unique(values).filter((value) => !allowed.has(value));
}

function overlaps(left: string[], right: string[]): boolean {
  const values = new Set(right);
  return left.some((value) => values.has(value));
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
