import type { LogicFunctionDefinition, LogicFunctionRunRequest } from "#shared/logic";
import type {
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPrincipal
} from "#shared/objects";
import { LogicServiceError } from "../models/platform_logic_errors.js";
import {copyPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import { platformTenantScope, type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { LogicProjectExecutionCredential } from "../functions/platform_logic_function_execution_access.js";

export interface LogicObjectAccessRuntime {
  tenant?: PlatformTenantScope;
  principal?: PlatformObjectSetPrincipal;
  objectAccess?: PlatformObjectSetAccessRequest;
  projectCredential?: LogicProjectExecutionCredential;
}

/**
 * Builds the project-scoped object read boundary from server-owned execution
 * context. The public Logic request only carries an actor audit identifier; it
 * must never be used to reconstruct roles, groups, permissions, or markings.
 */
export function logicObjectReadAccess(
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  runtime: LogicObjectAccessRuntime
): PlatformObjectSetAccessRequest {
  const projectId = definition.projectBinding?.projectId?.trim();
  if (!projectId) {
    throw new LogicServiceError("Logic object access requires a project-bound Function.", 400);
  }
  const actor = request.actor?.trim();
  if (!actor) {
    throw new LogicServiceError("Logic object access requires an authenticated actor.", 401);
  }
  const principal = runtime.principal ?? runtime.objectAccess?.principal;
  if (!principal?.id?.trim()) {
    throw new LogicServiceError("Logic object access requires a server-verified principal.", 401);
  }
  if (!runtime.projectCredential && principal.id.trim() !== actor) {
    throw new LogicServiceError("Logic actor does not match the server-verified principal.", 403);
  }
  if (runtime.projectCredential) {
    if (
      runtime.projectCredential.projectId !== projectId
      || runtime.projectCredential.principalId !== principal.id.trim()
      || runtime.principal?.source !== "function_runtime"
    ) {
      throw new LogicServiceError("Logic project credential does not match the verified execution principal.", 403);
    }
    const expiresAt = Date.parse(runtime.projectCredential.expiresAt);
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      throw new LogicServiceError("Logic project credential is invalid or expired.", 401);
    }
  }
  if (
    runtime.principal?.id?.trim()
    && runtime.objectAccess?.principal?.id?.trim()
    && runtime.principal.id.trim() !== runtime.objectAccess.principal.id.trim()
  ) {
    throw new LogicServiceError("Logic execution principal and object access principal do not match.", 403);
  }

  const tenant = platformTenantScope(runtime.tenant);
  assertScopeMatch("organization", runtime.objectAccess?.organizationId, tenant.organizationId);
  assertScopeMatch("space", runtime.objectAccess?.spaceId, tenant.spaceId);
  assertScopeMatch("project", runtime.objectAccess?.projectId, projectId);

  const access:PlatformObjectSetAccessRequest={
    ...tenant,
    mode: "read",
    principal,
    projectId,
    scope: "project",
    ...(runtime.objectAccess?.datasourceAccess
      ? { datasourceAccess: runtime.objectAccess.datasourceAccess }
      : {})
  };
  if(runtime.objectAccess)copyPlatformModelAccessContext(runtime.objectAccess,access);
  return access;
}

function assertScopeMatch(label: string, supplied: string | undefined, expected: string): void {
  const normalized = supplied?.trim();
  if (normalized && normalized !== expected) {
    throw new LogicServiceError(`Logic object access ${label} scope does not match the verified execution scope.`, 403);
  }
}
