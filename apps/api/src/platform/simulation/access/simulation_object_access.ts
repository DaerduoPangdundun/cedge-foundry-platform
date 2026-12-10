import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { SimulationProjectScope } from "#shared/simulation";
import { SimulationServiceError } from "../contracts/simulation_errors.js";
import { scopePatch } from "../runtime/simulation_runtime_helpers.js";

export function simulationObjectSetAccess(input: {
  requestAccess?: PlatformObjectSetAccessRequest;
  defaultAccess?: PlatformObjectSetAccessRequest;
  scope?: SimulationProjectScope;
  actor?: string;
  mode?: PlatformObjectSetAccessRequest["mode"];
}): PlatformObjectSetAccessRequest {
  if (input.defaultAccess && input.requestAccess) {
    assertSameAccessBoundary(input.defaultAccess, input.requestAccess);
  }
  const verified = input.defaultAccess ?? input.requestAccess;
  const principalId = verified?.principal?.id?.trim();
  const organizationId = verified?.organizationId?.trim();
  const spaceId = verified?.spaceId?.trim();
  if (!verified || !principalId || !organizationId || !spaceId) {
    throw new SimulationServiceError("simulation object access requires a complete server-verified principal and tenant", 401);
  }
  const actor = input.actor?.trim();
  if (actor && actor !== principalId) {
    throw new SimulationServiceError("simulation actor does not match the server-verified object principal", 403);
  }
  const scoped = scopePatch(input.scope);
  if (scoped.projectId && verified.projectId?.trim() && scoped.projectId !== verified.projectId.trim()) {
    throw new SimulationServiceError("simulation object access is outside the verified project scope", 403);
  }
  return {
    organizationId,
    spaceId,
    mode: input.mode ?? verified.mode ?? "use",
    principal: verified.principal,
    ...(scoped.projectId ? { projectId: scoped.projectId, scope: "project" as const } : {}),
    ...(scoped.resourceId ? { resourceId: scoped.resourceId } : {}),
    ...(scoped.resourceType ? { resourceType: scoped.resourceType } : {}),
    ...(verified.datasourceAccess ? { datasourceAccess: verified.datasourceAccess } : {})
  };
}

function assertSameAccessBoundary(
  authoritative: PlatformObjectSetAccessRequest,
  request: PlatformObjectSetAccessRequest
): void {
  for (const [label, expected, supplied] of [
    ["organization", authoritative.organizationId, request.organizationId],
    ["space", authoritative.spaceId, request.spaceId],
    ["project", authoritative.projectId, request.projectId],
    ["principal", authoritative.principal?.id, request.principal?.id]
  ] as const) {
    if (expected?.trim() && supplied?.trim() && expected.trim() !== supplied.trim()) {
      throw new SimulationServiceError(`simulation ${label} object access does not match the authoritative boundary`, 403);
    }
  }
}
