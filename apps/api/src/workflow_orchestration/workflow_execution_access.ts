import {requireWorkflowNativeCaller,type WorkflowNativeInvocationOptions} from "./workflow_native_authority.js";
import {isDeepStrictEqual} from "node:util";
import {intersectPlatformPrincipal} from "../platform/identity/access/platform_principal_authority.js";
import {copyPlatformModelAccessContext} from "../platform/model-resources/platform_model_access_context.js";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { projectPrincipalRole } from "../platform/projects/model/platform_project_model.js";
import { assertProjectLifecycleOperation } from "../platform/projects/lifecycle/platform_project_lifecycle.js";
import { projectManageAccessElevation } from "../platform/projects/access/platform_project_access_elevation.js";
import type { WorkflowProjectScope } from "./workflow_catalog_service.js";
import { WorkflowRunError, workflowActor } from "./workflow_run_model.js";

export type WorkflowExecutionActor = NonNullable<Awaited<ReturnType<NonNullable<PlatformAuthService["resolveExecutionActor"]>>>>;
export interface WorkflowExecutionAccess extends WorkflowExecutionActor { projectAccess: PlatformProjectAccessOptions; objectAccess: PlatformObjectSetAccessRequest; canWrite: boolean }

/** Current identity metadata is bounded by the real private caller or restored signed native admission. */
export async function resolveWorkflowExecutionAccess(scope: WorkflowProjectScope, requesterId: string, permission: "logic.run" | "agent.run", services: { auth?: PlatformAuthService; projects?: PlatformProjectService }, options?:WorkflowNativeInvocationOptions): Promise<WorkflowExecutionAccess> {
  return resolveWorkflowProjectAccess(scope, requesterId, "write", services, permission,options);
}

/** Current membership is also required for reads; resource outputs need their own access boundary. */
export async function resolveWorkflowProjectAccess(scope: WorkflowProjectScope, requesterId: string, mode: "read" | "write", services: { auth?: PlatformAuthService; projects?: PlatformProjectService }, permission?: "logic.run" | "agent.run",options?:WorkflowNativeInvocationOptions): Promise<WorkflowExecutionAccess> {
  scope = { ...scope };
  for (const field of [scope.organizationId, scope.spaceId, scope.projectId, requesterId]) workflowActor(field);
  if (!services.auth?.resolveExecutionActor || !services.projects) throw new WorkflowRunError("execution_authority_unavailable");
  const caller=await requireWorkflowNativeCaller(scope,requesterId,options,mode==="write");
  const identity = await services.auth.resolveExecutionActor(requesterId, { organizationId: scope.organizationId, spaceId: scope.spaceId });
  if (!identity || identity.user.userId !== requesterId || identity.user.organizationId !== scope.organizationId || identity.principal.id !== requesterId) throw new WorkflowRunError("requester_unavailable");
  const principal=intersectPlatformPrincipal(identity.principal,caller.access.principal!);
  const actor={...identity,principal,user:{...identity.user,groups:principal.groups??[],roles:principal.roles??[],permissions:principal.permissions??[]}};
  // These are already expanded by the current authorization model. Do not reapply legacy role defaults.
  if (permission && !actor.principal.permissions?.includes(permission)) throw new WorkflowRunError("execution_forbidden");
  const manage = actor.principal.permissions?.includes("project.manage") ?? false;
  const projectAccess: PlatformProjectAccessOptions = { organizationId: scope.organizationId, spaceId: scope.spaceId, actor: requesterId, actorGroups: actor.principal.groups ?? [], actorPermissions: actor.principal.permissions, actorMarkingIds: actor.principal.markingIds ?? [], ...(manage ? projectManageAccessElevation(requesterId) : {}) };
  const project = (await services.projects.getProject(scope.projectId, projectAccess)).project;
  if (!project || project.projectId !== scope.projectId) throw new WorkflowRunError("project_forbidden");
  const role = projectPrincipalRole(project, { actor: requesterId, groups: actor.principal.groups ?? [] });
  if (!manage && !(mode === "read" ? ["owner", "member", "viewer"] : ["owner", "member"]).includes(role ?? "")) throw new WorkflowRunError("project_forbidden");
  assertProjectLifecycleOperation(project, mode);
  const finalCaller=await requireWorkflowNativeCaller(scope,requesterId,options,mode==="write");
  // Membership resolution awaited IO using the first effective floor. A reduction while
  // that IO was pending invalidates this observation instead of returning its old groups.
  const finalPrincipal=intersectPlatformPrincipal(finalCaller.access.principal!,principal);
  if(!isDeepStrictEqual(finalPrincipal,principal))throw new WorkflowRunError("original_credential_forbidden");
  const objectAccess:PlatformObjectSetAccessRequest={...caller.access,mode:mode==="read"?"read":"use",principal};copyPlatformModelAccessContext(caller.access,objectAccess);
  return { ...actor, projectAccess, canWrite: project.status !== "archived" && (manage || role === "owner" || role === "member"), objectAccess };
}
