import { PlatformProjectError } from "../model/platform_project_errors.js";
import type {
  PlatformProjectAccessElevation,
  PlatformProjectAccessOptions
} from "../platform_project_contract.js";
import {
  PLATFORM_PROJECT_SERVICE_ELEVATION_CAPABILITIES,
  registeredProjectServiceElevationAllows,
  registeredProjectServiceElevationPurpose,
  type PlatformProjectServiceElevationCapability,
  type PlatformRegisteredProjectServiceId,
  type PlatformRegisteredProjectServiceReason
} from "./platform_project_service_elevation_registry.js";

const PROJECT_MANAGE_PERMISSION = "project.manage" as const;
const PLATFORM_ADMIN_PERMISSION = "platform.admin" as const;
const ELEVATION_TEXT_MAX_LENGTH = 256;
type PlatformProjectServiceAccessElevationScope = Extract<
  PlatformProjectAccessElevation,
  { kind: "service" }
>["scope"];
interface IssuedProjectAccessElevation {
  kind: PlatformProjectAccessElevation["kind"];
  capabilities?: ReadonlySet<PlatformProjectServiceElevationCapability>;
  principalId?: string;
  permission?: "project.manage" | "platform.admin";
  registryBound?: boolean;
  reason: string;
  serviceId?: string;
  scope?: PlatformProjectServiceAccessElevationScope;
}

export interface PlatformProjectServiceElevationTarget {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
}

const issuedProjectAccessElevations = new WeakMap<object, IssuedProjectAccessElevation>();

export function projectManageAccessElevation(
  principalId: string
): Pick<PlatformProjectAccessOptions, "unrestricted" | "elevation"> {
  return projectPermissionAccessElevation(principalId, PROJECT_MANAGE_PERMISSION);
}

export function projectPermissionAccessElevation(
  principalId: string,
  permission: "project.manage" | "platform.admin"
): Pick<PlatformProjectAccessOptions, "unrestricted" | "elevation"> {
  const normalizedPrincipalId = requiredElevationText(principalId, "project access principal");
  if (permission !== PROJECT_MANAGE_PERMISSION && permission !== PLATFORM_ADMIN_PERMISSION) {
    throw new PlatformProjectError("project elevation permission is invalid", 403);
  }
  const elevation: PlatformProjectAccessElevation = Object.freeze({
    kind: "platform_permission",
    principalId: normalizedPrincipalId,
    permission,
    reason: permission
  });
  issuedProjectAccessElevations.set(elevation, {
    kind: "platform_permission",
    principalId: normalizedPrincipalId,
    permission,
    reason: permission
  });
  return {
    unrestricted: true,
    elevation
  };
}

export function projectServiceAccessElevation<ServiceId extends PlatformRegisteredProjectServiceId>(
  serviceId: ServiceId,
  reason: PlatformRegisteredProjectServiceReason<ServiceId>,
  target: PlatformProjectServiceElevationTarget = {}
): Pick<PlatformProjectAccessOptions, "actor" | "unrestricted" | "elevation"> {
  const normalizedServiceId = requiredElevationText(serviceId, "project service identity");
  const normalizedReason = requiredElevationText(reason, "project service elevation reason");
  const purpose = registeredProjectServiceElevationPurpose(normalizedServiceId, normalizedReason);
  if (!purpose) {
    throw new PlatformProjectError("project service elevation is not registered", 403);
  }
  const scope = serviceElevationScope(purpose.scope, target);
  const elevation: PlatformProjectAccessElevation = Object.freeze({
    kind: "service",
    serviceId: normalizedServiceId,
    reason: normalizedReason,
    scope
  });
  issuedProjectAccessElevations.set(elevation, {
    kind: "service",
    serviceId: normalizedServiceId,
    reason: normalizedReason,
    scope,
    registryBound: true,
    capabilities: new Set(purpose.capabilities)
  });
  return {
    actor: normalizedServiceId,
    unrestricted: true,
    elevation
  };
}

/** Test-only elevation seam. Architecture guards forbid this helper in production modules. */
export function projectTestServiceAccessElevation(
  serviceId: string,
  reason: string,
  capabilities: readonly PlatformProjectServiceElevationCapability[] = PLATFORM_PROJECT_SERVICE_ELEVATION_CAPABILITIES,
  target: PlatformProjectServiceElevationTarget = {}
): Pick<PlatformProjectAccessOptions, "actor" | "unrestricted" | "elevation"> {
  if (!isProjectElevationTestProcess()) {
    throw new PlatformProjectError("test project service elevation is unavailable outside tests", 403);
  }
  const normalizedServiceId = requiredElevationText(serviceId, "project test service identity");
  const normalizedReason = requiredElevationText(reason, "project test service elevation reason");
  const scope = serviceElevationScope(
    target.resourceId ? "resource" : target.projectId ? "project" : "tenant",
    target
  );
  const elevation: PlatformProjectAccessElevation = Object.freeze({
    kind: "service",
    serviceId: normalizedServiceId,
    reason: normalizedReason,
    scope
  });
  issuedProjectAccessElevations.set(elevation, {
    kind: "service",
    serviceId: normalizedServiceId,
    reason: normalizedReason,
    scope,
    registryBound: false,
    capabilities: new Set(capabilities)
  });
  return { actor: normalizedServiceId, unrestricted: true, elevation };
}

export function assertProjectAccessElevation(
  access: PlatformProjectAccessOptions,
  requiredCapability?: PlatformProjectServiceElevationCapability,
  target?: PlatformProjectServiceElevationTarget
): PlatformProjectAccessElevation | undefined {
  if (access.unrestricted !== true) {
    if (access.elevation) {
      throw new PlatformProjectError("project access elevation requires unrestricted access", 403);
    }
    return undefined;
  }
  const elevation = access.elevation;
  if (!elevation) {
    throw new PlatformProjectError("elevated project access requires authorization evidence", 403);
  }
  const issued = issuedProjectAccessElevations.get(elevation);
  if (!issued) {
    throw new PlatformProjectError("project access elevation was not issued by the trusted server boundary", 403);
  }
  if (elevation.kind === "platform_permission") {
    const actor = requiredElevationText(access.actor, "elevated project access actor");
    const principalId = requiredElevationText(elevation.principalId, "project access principal");
    if (issued.kind !== "platform_permission"
      || issued.principalId !== principalId
      || issued.permission !== elevation.permission
      || issued.reason !== elevation.reason
      || actor !== principalId
      || (elevation.permission !== PROJECT_MANAGE_PERMISSION && elevation.permission !== PLATFORM_ADMIN_PERMISSION)
      || elevation.reason !== elevation.permission) {
      throw new PlatformProjectError("project permission elevation does not match the verified actor", 403);
    }
    return elevation;
  }
  const serviceId = requiredElevationText(elevation.serviceId, "project service identity");
  const reason = requiredElevationText(elevation.reason, "project service elevation reason");
  const scope = normalizedIssuedServiceScope(elevation.scope);
  if (issued.kind !== "service"
    || issued.serviceId !== serviceId
    || issued.reason !== reason
    || !serviceElevationScopesEqual(issued.scope, scope)) {
    throw new PlatformProjectError("project service elevation does not match its issued identity", 403);
  }
  if (requiredCapability
    && (!issued.capabilities?.has(requiredCapability)
      || (issued.registryBound === true
        && (!registeredProjectServiceElevationPurpose(serviceId, reason)
          || !registeredProjectServiceElevationAllows(serviceId, reason, requiredCapability))))) {
    throw new PlatformProjectError(
      `project service elevation does not allow capability '${requiredCapability}'`,
      403
    );
  }
  if (requiredCapability && scope.kind !== "tenant" && !target) {
    throw new PlatformProjectError("scoped project service elevation requires an explicit access target", 403);
  }
  if (target) assertServiceElevationTarget(scope, target);
  return elevation;
}

export function projectAccessIsElevated(
  access: PlatformProjectAccessOptions,
  requiredCapability: PlatformProjectServiceElevationCapability,
  target?: PlatformProjectServiceElevationTarget
): boolean {
  return Boolean(assertProjectAccessElevation(access, requiredCapability, target));
}

export function propagatedProjectAccessElevation(
  access: PlatformProjectAccessOptions
): Pick<PlatformProjectAccessOptions, "unrestricted" | "elevation"> | Record<string, never> {
  const elevation = assertProjectAccessElevation(access);
  return elevation ? { unrestricted: true, elevation } : {};
}

export function projectAccessAuditEvidence(
  access: PlatformProjectAccessOptions,
  requiredCapability?: PlatformProjectServiceElevationCapability,
  target?: PlatformProjectServiceElevationTarget
): Record<string, unknown> | undefined {
  const elevation = assertProjectAccessElevation(access, requiredCapability, target);
  const actor = typeof access.actor === "string" && access.actor.trim() ? access.actor.trim() : undefined;
  const actorGroups = Array.from(new Set((access.actorGroups ?? [])
    .map((group) => group.trim())
    .filter(Boolean)))
    .sort();
  if (!actor && !actorGroups.length && !elevation) return undefined;
  return {
    kind: "project_access",
    mode: elevation ? "elevated" : "membership",
    ...(actor ? { actor } : {}),
    ...(actorGroups.length ? { actorGroups } : {}),
    ...(requiredCapability ? { capability: requiredCapability } : {}),
    ...(elevation ? { elevation } : {})
  };
}

function requiredElevationText(value: unknown, label: string): string {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized || normalized.length > ELEVATION_TEXT_MAX_LENGTH || /[\r\n]/.test(normalized)) {
    throw new PlatformProjectError(`${label} is invalid`, 403);
  }
  return normalized;
}

function serviceElevationScope(
  kind: "tenant" | "project" | "resource",
  target: PlatformProjectServiceElevationTarget
): PlatformProjectServiceAccessElevationScope {
  if (kind === "tenant") return Object.freeze({ kind: "tenant" });
  const projectId = requiredElevationText(target.projectId, "project service elevation project");
  if (kind === "project") return Object.freeze({ kind: "project", projectId });
  const resourceId = requiredElevationText(target.resourceId, "project service elevation resource");
  const resourceType = target.resourceType === undefined
    ? undefined
    : requiredElevationText(target.resourceType, "project service elevation resource type");
  return Object.freeze({
    kind: "resource",
    projectId,
    resourceId,
    ...(resourceType ? { resourceType } : {})
  });
}

function normalizedIssuedServiceScope(
  scope: PlatformProjectServiceAccessElevationScope
): PlatformProjectServiceAccessElevationScope {
  if (!scope || typeof scope !== "object") {
    throw new PlatformProjectError("project service elevation scope is invalid", 403);
  }
  if (scope.kind === "tenant") return scope;
  const projectId = requiredElevationText(scope.projectId, "project service elevation project");
  if (scope.kind === "project") return { kind: "project", projectId };
  if (scope.kind !== "resource") {
    throw new PlatformProjectError("project service elevation scope is invalid", 403);
  }
  return {
    kind: "resource",
    projectId,
    resourceId: requiredElevationText(scope.resourceId, "project service elevation resource"),
    ...(scope.resourceType
      ? { resourceType: requiredElevationText(scope.resourceType, "project service elevation resource type") }
      : {})
  };
}

function serviceElevationScopesEqual(
  left: IssuedProjectAccessElevation["scope"],
  right: PlatformProjectServiceAccessElevationScope
): boolean {
  if (!left || left.kind !== right.kind) return false;
  if (left.kind === "tenant") return true;
  if (right.kind === "tenant") return false;
  if (left.projectId !== right.projectId) return false;
  return left.kind === "project"
    || (right.kind === "resource"
      && left.resourceId === right.resourceId
      && left.resourceType === right.resourceType);
}

function assertServiceElevationTarget(
  scope: PlatformProjectServiceAccessElevationScope,
  target: PlatformProjectServiceElevationTarget
): void {
  if (scope.kind === "tenant") return;
  const projectId = requiredElevationText(target.projectId, "project access target project");
  if (scope.projectId !== projectId) {
    throw new PlatformProjectError("project service elevation does not allow the requested project", 403);
  }
  if (scope.kind === "project") return;
  const resourceId = requiredElevationText(target.resourceId, "project access target resource");
  const targetResourceType = target.resourceType === undefined
    ? undefined
    : requiredElevationText(target.resourceType, "project access target resource type");
  if (scope.resourceId !== resourceId
    || (scope.resourceType && targetResourceType && scope.resourceType !== targetResourceType)) {
    throw new PlatformProjectError("project service elevation does not allow the requested resource", 403);
  }
}

function isProjectElevationTestProcess(): boolean {
  return process.env.NODE_ENV === "test"
    || process.env.NODE_TEST_CONTEXT !== undefined
    || process.argv.some((argument) => argument.includes("vitest") || argument === "--test");
}
