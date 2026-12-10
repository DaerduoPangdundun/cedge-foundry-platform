import type { LogicFunctionDefinition, LogicFunctionRunRequest } from "#shared/logic";
import type { PlatformObjectSetAccessRequest, PlatformObjectSetPrincipal } from "#shared/objects";
import type { PlatformProjectService } from "../../projects/platform_project_contract.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";

export type LogicFunctionExecutionAuthority =
  | { kind: "function_repository" }
  | { kind: "action_type"; actionTypeId: string };

/**
 * Server-issued proof that execution is using the project's authority rather
 * than the initiating user's session. This value is an internal runtime option
 * and is never accepted by a public request schema.
 */
export interface LogicProjectExecutionCredential {
  kind: "project_scope";
  projectId: string;
  principalId: string;
  importedResourceIds: string[];
  issuedAt: string;
  expiresAt: string;
}

export async function requireLogicFunctionExecutionAccess(options: {
  definition: LogicFunctionDefinition;
  request: LogicFunctionRunRequest;
  principal?: PlatformObjectSetPrincipal;
  objectAccess?: PlatformObjectSetAccessRequest;
  authority?: LogicFunctionExecutionAuthority;
  projectCredential?: LogicProjectExecutionCredential;
  projects?: PlatformProjectService;
}): Promise<void> {
  const binding = options.definition.projectBinding;
  const projectScoped = options.definition.execution.scope === "project_scoped";
  if (projectScoped && (!binding?.projectId || !binding.resourceId)) {
    throw new LogicServiceError("project-scoped Function execution requires a complete project binding", 409);
  }
  if (!binding?.projectId && options.authority?.kind !== "action_type") return;
  const actor = options.principal?.id?.trim();
  if (!actor || !options.principal?.source || options.principal.source === "unknown") {
    throw new LogicServiceError("published Function execution requires a server-verified principal", 401);
  }
  if (projectScoped) {
    requireProjectExecutionCredential(options.definition, options.projectCredential, actor);
    if (options.principal?.source !== "function_runtime") {
      throw new LogicServiceError("project-scoped Function execution requires a project runtime principal", 403);
    }
    if (!options.request.actor?.trim()) {
      throw new LogicServiceError("project-scoped Function execution requires an authenticated initiating actor", 401);
    }
  } else if (options.request.actor?.trim() !== actor) {
    throw new LogicServiceError("Function actor does not match the server-verified principal", 403);
  }
  const accessPrincipalId = options.objectAccess?.principal?.id?.trim();
  if (accessPrincipalId && accessPrincipalId !== actor) {
    throw new LogicServiceError("Function object access does not match the server-verified principal", 403);
  }
  if (binding?.projectId && options.objectAccess?.projectId && options.objectAccess.projectId !== binding.projectId) {
    throw new LogicServiceError("Function object access does not match the published repository project", 403);
  }
  if (projectScoped) return;
  if (options.authority?.kind === "action_type") {
    if (!options.authority.actionTypeId.trim()) {
      throw new LogicServiceError("Function-backed Action execution authority is invalid", 403);
    }
    return;
  }
  if (!binding?.projectId || !binding.resourceId) {
    throw new LogicServiceError("published Function repository binding is incomplete", 409);
  }
  if (!options.projects?.getResource) {
    throw new LogicServiceError("published Function repository authorization is unavailable", 503);
  }
  const resource = (await options.projects.getResource(binding.projectId, binding.resourceId, {
    actor,
    actorGroups: options.principal.groups,
    organizationId: options.request.organizationId,
    spaceId: options.request.spaceId
  })).resource;
  if (!resource || resource.status !== "active") {
    throw new LogicServiceError("published Function repository was not found", 404);
  }
  if (binding.resourceType && resource.resourceType !== binding.resourceType) {
    throw new LogicServiceError("published Function repository type does not match its binding", 409);
  }
}

export function requireLogicFunctionExecutionAccessForRun(
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  runOptions: {
    principal?: PlatformObjectSetPrincipal;
    objectAccess?: PlatformObjectSetAccessRequest;
    executionAuthority?: LogicFunctionExecutionAuthority;
    projectCredential?: LogicProjectExecutionCredential;
  },
  projects?: PlatformProjectService
): Promise<void> {
  return requireLogicFunctionExecutionAccess({
    definition,
    request,
    principal: runOptions.principal,
    objectAccess: runOptions.objectAccess,
    authority: runOptions.executionAuthority,
    projectCredential: runOptions.projectCredential,
    projects
  });
}

function requireProjectExecutionCredential(
  definition: LogicFunctionDefinition,
  credential: LogicProjectExecutionCredential | undefined,
  principalId: string
): void {
  if (!credential) {
    throw new LogicServiceError(
      "project-scoped Function execution requires a server-issued project runtime credential",
      503
    );
  }
  const binding = definition.projectBinding;
  if (!binding || credential.projectId !== binding.projectId || credential.principalId !== principalId) {
    throw new LogicServiceError("project runtime credential does not match the Function execution scope", 403);
  }
  if (!credential.importedResourceIds.includes(binding.resourceId)) {
    throw new LogicServiceError("project runtime credential does not include the Function repository", 403);
  }
  const issuedAt = Date.parse(credential.issuedAt);
  const expiresAt = Date.parse(credential.expiresAt);
  const now = Date.now();
  if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) || issuedAt > now || expiresAt <= now) {
    throw new LogicServiceError("project runtime credential is invalid or expired", 401);
  }
}
