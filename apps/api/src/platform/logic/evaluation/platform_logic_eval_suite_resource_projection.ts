import type { LogicEvalObjectSetCaseSource, LogicEvalSuiteDefinition } from "#shared/logic";
import type { PlatformProjectAccessOptions } from "../../projects/platform_project_contract.js";
import { propagatedProjectAccessElevation } from "../../projects/access/platform_project_access_elevation.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";

export type PersistedLogicEvalSuite = LogicEvalSuiteDefinition & {
  projectId: string;
  resourceId: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
};

export function suiteFromResource(resource: {
  resourceId: string;
  projectId: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  metadata?: Record<string, unknown>;
}): PersistedLogicEvalSuite | null {
  if (resource.metadata?.artifactType !== "aip-eval-suite") return null;
  const suite = resource.metadata.suite as PersistedLogicEvalSuite | undefined;
  if (!suite || !validPersistedSuite(suite) || suite.id !== resource.resourceId || suite.projectId !== resource.projectId) {
    return null;
  }
  const legacySource = suite.objectSetCaseSource as (Omit<LogicEvalObjectSetCaseSource, "id"> & { id?: string }) | undefined;
  const objectSetCaseSources = suite.objectSetCaseSources ?? (legacySource ? [{
    ...legacySource,
    id: legacySource.id || "legacy-object-set"
  }] : undefined);
  const { objectSetCaseSource: _legacyObjectSetCaseSource, ...canonicalSuite } = suite;
  return {
    ...canonicalSuite,
    ...(objectSetCaseSources?.length ? { objectSetCaseSources } : {}),
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    createdAt: resource.createdAt,
    createdBy: resource.createdBy,
    updatedAt: resource.updatedAt,
    updatedBy: resource.updatedBy
  };
}

export function serviceErrorStatus(error: unknown): number | null {
  const status = error && typeof error === "object" && "status" in error
    ? (error as { status?: unknown }).status
    : null;
  return typeof status === "number" ? status : null;
}

export function evaluationSuiteReadAccess(
  scope: PlatformTenantScope & PlatformProjectAccessOptions
): PlatformProjectAccessOptions {
  if (!scope.unrestricted && !scope.actor) {
    throw new LogicServiceError("Evaluation Suite reader is required", 401);
  }
  return {
    ...(scope.actor ? { actor: scope.actor } : {}),
    ...(scope.actorGroups?.length ? { actorGroups: scope.actorGroups } : {}),
    ...propagatedProjectAccessElevation(scope),
    ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
    ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
  };
}

function validPersistedSuite(suite: PersistedLogicEvalSuite): boolean {
  return Boolean(suite && typeof suite.id === "string" && typeof suite.functionId === "string"
    && typeof suite.projectId === "string" && typeof suite.resourceId === "string");
}
