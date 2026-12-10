import { intersectPlatformPrincipal } from "../../identity/access/platform_principal_authority.js";
import { createHash } from "node:crypto";
import type { ToolResultRecord } from "#shared";
import { PLATFORM_FREE_APPLICATION_RESOURCE_TYPE } from "#shared/applications";
import type { FreeApplicationContext } from "../runtime/free_application_context.js";
import type { FreeApplicationJob, FreeApplicationJobScope } from "../jobs/free_application_job_contract.js";
import type { PlatformProjectAccessOptions } from "../../projects/platform_project_contract.js";
import type { PlatformObjectSetPrincipal } from "#shared/objects";
import { projectManageAccessElevation } from "../../projects/access/platform_project_access_elevation.js";
import { projectPrincipalRole } from "../../projects/model/platform_project_model.js";
import { assertProjectLifecycleOperation } from "../../projects/lifecycle/platform_project_lifecycle.js";
import { freeApplicationPublication, resolveFreeApplicationBridge } from "../publication/free_application_publication.js";
import { canonicalApplicationJson } from "../runtime/free_application_json.js";
import { FreeApplicationTaskError as TaskError } from "./free_application_task_error.js";

export interface FreeApplicationTaskPublicationPin { expectedApplicationVersion: number; expectedArtifactSha256?: string }
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

/** Re-resolve current identity; neither a browser request nor a stored principal authorizes a worker. */
export async function resolveFreeApplicationTaskAuthority(context: FreeApplicationContext, scope: FreeApplicationJobScope,
  expected?: FreeApplicationTaskPublicationPin, mode: "read" | "write" = "read", ceiling?:PlatformObjectSetPrincipal) {
  const freshPrincipal = await context.auth?.resolveObjectSecurityPrincipal?.(scope.actor, { organizationId: scope.organizationId, spaceId: scope.spaceId });
  if (!freshPrincipal || freshPrincipal.id !== scope.actor) throw new TaskError("application task actor is unavailable", 403);
  const principal=ceiling?intersectPlatformPrincipal(freshPrincipal,ceiling):freshPrincipal;
  if (!context.projects?.getResource) throw new TaskError("application resource service is unavailable", 503);
  const permissions = principal.permissions ?? [], elevated = permissions.includes("project.manage");
  const access: PlatformProjectAccessOptions = { actor: scope.actor, actorGroups: principal.groups, actorPermissions: permissions, actorMarkingIds: principal.markingIds,
    organizationId: scope.organizationId, spaceId: scope.spaceId, ...(elevated ? projectManageAccessElevation(scope.actor) : {}) };
  const project = (await context.projects.getProject(scope.projectId, access)).project;
  if (!project || project.projectId !== scope.projectId) throw new TaskError("application task project access was revoked", 403);
  assertProjectLifecycleOperation(project, mode);
  if (mode === "write") {
    const role = projectPrincipalRole(project, { actor: scope.actor, groups: principal.groups });
    if (!elevated && role !== "owner" && role !== "member") throw new TaskError("application task project write access was revoked", 403);
  }
  const resource = (await context.projects.getResource(scope.projectId, scope.applicationResourceId, access)).resource;
  const value = resource && freeApplicationPublication(resource);
  if (!resource || resource.projectId !== scope.projectId || resource.resourceId !== scope.applicationResourceId || resource.status !== "active" || !value
    || expected && (value.version !== expected.expectedApplicationVersion
      || expected.expectedArtifactSha256 !== undefined && value.artifact.sha256 !== expected.expectedArtifactSha256)) {
    throw new TaskError("application task publication changed", 409);
  }
  const publication = structuredClone(value);
  const bridge = await resolveFreeApplicationBridge({ projects: context.projects, agents: context.agents, projectId: scope.projectId, access, bridge: publication.bridge });
  if (!context.persistence?.freeApplicationAnalysis || !context.persistence.withAdvisoryLock || !context.tools || !bridge.agent) {
    throw new TaskError("durable application tasks are unavailable", 503);
  }
  const fingerprint = createHash("sha256").update(canonicalApplicationJson({ scope, version: publication.version,
    artifact: publication.artifact, sourceTransactionId: publication.sourceTransactionId, bridge })).digest("hex");
  return { principal, access, project, resource, publication: structuredClone(publication), bridge, fingerprint };
}

export async function authorizeFreeApplicationTaskSources(context: FreeApplicationContext, scope: FreeApplicationJobScope,
  job: Pick<FreeApplicationJob, "sources">, resources: string[], access: PlatformProjectAccessOptions) {
  for (const source of job.sources) {
    let found = false;
    for (const resourceId of resources) {
      let cursor: string | undefined; const seen = new Set<string>();
      for (let pageNumber = 0; pageNumber < 20; pageNumber++) {
        const page = await context.projects!.listResourceFiles(scope.projectId, resourceId, { ...access, limit: 200, cursor });
        const file = page.items.find((file) => file.fileId === source.fileId);
        if (file) { if (file.sha256 !== source.sha256) throw new TaskError("application task source file changed", 409); found = true; break; }
        cursor = page.page.nextCursor ?? undefined;
        if (!cursor) break;
        if (seen.has(cursor)) throw new TaskError("application task source directory repeated a cursor", 409);
        seen.add(cursor);
        if (pageNumber === 19) throw new TaskError("application task source directory exceeds its supported page limit", 413);
      }
      if (found) break;
    }
    if (!found) throw new TaskError("task source is outside this application's resources", 403);
  }
}

export async function authorizeFreeApplicationTask(context: FreeApplicationContext, scope: FreeApplicationJobScope, job: FreeApplicationJob, exactPublication: boolean, ceiling?:PlatformObjectSetPrincipal, write=exactPublication) {
  const authority = await resolveFreeApplicationTaskAuthority(context, scope, undefined, write ? "write" : "read", ceiling);
  const { publication, bridge, access } = authority;
  if (exactPublication && (publication.version !== job.applicationVersion || publication.artifact.sha256 !== job.applicationArtifactSha256)) throw new TaskError("application task publication changed", 409);
  if (exactPublication && job.applicationAuthorityFingerprint && job.applicationAuthorityFingerprint !== authority.fingerprint) {
    throw new TaskError("application task publication authority changed", 409);
  }
  if (!bridge.agent || bridge.agent.agentId !== job.agentId || bridge.agent.resourceId !== job.agentResourceId
    || exactPublication && bridge.agent.version !== job.agentVersion) throw new TaskError("application task Agent publication changed", 409);
  for (const step of job.steps) {
    const descriptor = context.tools!.describe(step.tool);
    if (!bridge.tools.includes(step.tool) || !descriptor) throw new TaskError("task tool is outside its published application capabilities", 403);
    if (descriptor.permission !== "read") throw new TaskError("background tools must use governed read capabilities", 422);
  }
  await authorizeFreeApplicationTaskSources(context, scope, job, bridge.resourceIds, access);
  if (exactPublication) assertFreeApplicationTaskOperation(context, scope, job, authority.principal,write);
  return authority;
}

/** Synchronous fence after the final asynchronous worker/queue boundary. */
export function assertFreeApplicationTaskOperation(context: FreeApplicationContext, scope: FreeApplicationJobScope, job: FreeApplicationJob, principal: PlatformObjectSetPrincipal,write=true): void {
  if (!job.operationBinding) return;
  const binding = job.operationBinding;
  if (!context.tools?.operations) throw new TaskError("application task operation is unavailable", 409);
  const access={ organizationId: scope.organizationId, spaceId: scope.spaceId, projectId: scope.projectId,
    resourceId: scope.applicationResourceId, resourceType: PLATFORM_FREE_APPLICATION_RESOURCE_TYPE, mode: write?"use" as const:"read" as const, principal };
  if(write)context.tools.operations.assertContract(binding.operation,access,binding.surface);
  else context.tools.operations.assertResultOriginContract(binding.operation,access,binding.surface);
}

export async function readFreeApplicationTaskResult(context: FreeApplicationContext, scope: FreeApplicationJobScope, job: FreeApplicationJob,
  stepId: string, id: string, sha?: string): Promise<ToolResultRecord> {
  const step = job.steps.find((step) => step.id === stepId);
  const result = await context.tools!.getResult(id, { ...scope, resourceId: job.agentResourceId, resourceType: "runtime-agent" });
  const input = object(result?.input), binding = object(input.applicationBinding);
  const taskBinding = object(input.taskBinding);
  if (!step || !result || result.resultId !== id || result.projectId !== scope.projectId || result.resourceId !== job.agentResourceId || result.resourceType !== "runtime-agent"
    || result.tool.name !== step.tool || input.actor !== scope.actor || input.agentId !== job.agentId
    || binding.resourceId !== scope.applicationResourceId || binding.version !== job.applicationVersion
    || input.taskBinding !== undefined && (taskBinding.jobId !== job.jobId || taskBinding.stepId !== stepId)) throw new TaskError("task result is outside its authorized execution scope", 404);
  if (!/^[a-f0-9]{64}$/u.test(result.sha256) || sha !== undefined && result.sha256 !== sha) throw new TaskError("task result seal changed", 409);
  if (object(result.result).ok === false) throw new TaskError("application task tool failed", 422);
  return result;
}
