import type {
  PlatformObjectSecurityReferenceUsageRecord,
  PlatformObjectSecurityReferenceUsageResponse,
  PlatformObjectSecurityReferenceValidationRequest
} from "#shared/identity";
import type { OntologyRegistryResponse } from "#shared/ontology";

const USAGE_SAMPLE_LIMIT = 20;

function normalized(values: string[]): Set<string> {
  return new Set(values.map((value) => value.trim().toLowerCase()).filter(Boolean));
}

function intersects(values: string[] | undefined, expected: Set<string>): boolean {
  return Boolean(values?.some((value) => expected.has(value.trim().toLowerCase())));
}

export function ontologyObjectSecurityReferenceUsage(
  registry: OntologyRegistryResponse,
  request: PlatformObjectSecurityReferenceValidationRequest
): PlatformObjectSecurityReferenceUsageResponse {
  const expected = {
    userIds: normalized(request.userIds),
    groupIds: normalized(request.groupIds),
    roleIds: normalized(request.roleIds),
    permissionIds: normalized(request.permissionIds)
  };
  const usages: PlatformObjectSecurityReferenceUsageRecord[] = [];
  let total = 0;
  for (const objectType of registry.objectTypes) {
    const security = objectType.security;
    if (!security) continue;
    for (const [layer, policies] of [
      ["object", security.objectPolicies],
      ["property", security.propertyPolicies]
    ] as const) {
      for (const policy of policies) {
        if (policy.status !== "ready") continue;
        const requirements = policy.principalRequirements;
        if (!requirements || !(
          intersects(requirements.userIds, expected.userIds)
          || intersects(requirements.groupIds, expected.groupIds)
          || intersects(requirements.roleIds, expected.roleIds)
          || intersects(requirements.permissionIds, expected.permissionIds)
        )) continue;
        total += 1;
        if (usages.length < USAGE_SAMPLE_LIMIT) {
          usages.push({
            objectTypeId: objectType.id,
            policyId: policy.id,
            layer,
            ...(objectType.projectId ? { projectId: objectType.projectId } : {})
          });
        }
      }
    }
  }
  return { total, usages };
}
