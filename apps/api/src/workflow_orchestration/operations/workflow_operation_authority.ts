import {readPlatformModelAccessContext,copyPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";
import type {WorkflowNativeInvocationOptions} from "../workflow_native_authority.js";
import {intersectPlatformPrincipal} from "../../platform/identity/access/platform_principal_authority.js";
import {createHash} from "node:crypto";
import type {WorkflowRunSummary, WorkflowVersionRecord} from "#shared/workflow-orchestration";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import type {PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import {projectPrincipalRole} from "../../platform/projects/model/platform_project_model.js";
import {projectManageAccessElevation} from "../../platform/projects/access/platform_project_access_elevation.js";
import {assertProjectLifecycleOperation} from "../../platform/projects/lifecycle/platform_project_lifecycle.js";
import {PlatformOperationError, type PlatformOperationContext} from "../../platform/operations/platform_operation_registry.js";
import type {WorkflowCatalogService, WorkflowProjectScope} from "../workflow_catalog_service.js";
import type {WorkflowExecutionService} from "../workflow_execution_service.js";
import {workflowRunDefinition} from "../workflow_run_model.js";

export type WorkflowOperationServices = Readonly<{
  catalog: () => WorkflowCatalogService | undefined;
  execution: () => WorkflowExecutionService | undefined;
  executionEnabled: (scope: WorkflowProjectScope) => boolean;
  auth: () => PlatformAuthService | undefined;
  projects: () => PlatformProjectService | undefined;
}>;
const canonical = (value: unknown): string => JSON.stringify(value && typeof value === "object" ? Array.isArray(value)
  ? value.map(item => JSON.parse(canonical(item))) : Object.fromEntries(Object.entries(value).filter(([,item]) => item !== undefined)
    .sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, JSON.parse(canonical(item))])) : value);
export const workflowOperationHash = (value: unknown) => createHash("sha256").update(canonical(value)).digest("hex");

/** Current principal AND the presented credential must permit every project/permission/role check. */
export async function workflowOperationAuthority(services: WorkflowOperationServices, context: PlatformOperationContext, mutation = false, needsDispatch = mutation) {
  const credential = context.access.principal;
  if (!context.access.projectId || context.access.resourceId || context.access.resourceType || credential?.id !== context.actor
    || !["verified_session", "api_key", "mcp_oauth"].includes(credential.source ?? "") || mutation && credential.source !== "verified_session") {
    throw new PlatformOperationError("workflow_scope_forbidden", "Workflow operations require an exact project and supported primary identity.", 403);
  }
  const scope = {organizationId: context.organizationId, spaceId: context.spaceId, projectId: context.access.projectId};
  const auth = services.auth(), projects = services.projects();
  if (!auth?.resolveObjectSecurityPrincipal || !projects) throw new PlatformOperationError("workflow_unavailable", "Workflow authority is unavailable.", 503);
  const current = await auth.resolveObjectSecurityPrincipal(context.actor, scope);
  if (!current || current.id !== context.actor) throw new PlatformOperationError("workflow_actor_unavailable", "Workflow caller is unavailable.", 403);
  const original = readPlatformModelAccessContext(context.access);
  if (!original || original.actorId !== context.actor || original.organizationId !== scope.organizationId || original.spaceId !== scope.spaceId)
    throw new PlatformOperationError("workflow_credential_forbidden", "Workflow requires its original transport credential.", 403);
  const presented = await original.resolvePrincipal(context.actor, scope);
  if (!presented || presented.id !== context.actor) throw new PlatformOperationError("workflow_credential_forbidden", "Workflow original credential is unavailable.", 403);
  const principal = intersectPlatformPrincipal(intersectPlatformPrincipal(current, presented), credential);
  const access = {...context.access, principal}; copyPlatformModelAccessContext(context.access, access);
  const manage = principal.permissions.includes("project.manage");
  const project = (await projects.getProject(scope.projectId, {...scope, actor: context.actor, actorGroups: principal.groups,
    actorPermissions: principal.permissions, actorMarkingIds: principal.markingIds, ...(manage ? projectManageAccessElevation(context.actor) : {})})).project;
  if (!project || project.projectId !== scope.projectId) throw new PlatformOperationError("workflow_project_forbidden", "Workflow project access is unavailable.", 403);
  const role = projectPrincipalRole(project, {actor: context.actor, groups: principal.groups});
  if (!manage && !["owner", "member", "viewer"].includes(role ?? "")) throw new PlatformOperationError("workflow_project_forbidden", "Workflow project access is unavailable.", 403);
  assertProjectLifecycleOperation(project, mutation ? "write" : "read");
  const canWrite = project.status === "active" && (manage || role === "owner" || role === "member");
  if (mutation && !canWrite) throw new PlatformOperationError("workflow_project_forbidden", "Workflow write access is unavailable.", 403);
  if (needsDispatch && !services.executionEnabled(scope)) throw new PlatformOperationError("workflow_execution_unavailable", "Workflow execution is disabled for this project.", 503);
  let nativeOptions: WorkflowNativeInvocationOptions | undefined;
  if (context.operation && (context.surface === "http" || context.surface === "mcp")) {
    const {generation: _activation, ...identity} = context.operation;
    nativeOptions = {access, origin: {kind: "operation", identity: structuredClone(identity), surface: context.surface}, signal: context.signal};
  }
  return {scope, actor: context.actor, principal, access, nativeOptions, canWrite, session: credential.source === "verified_session",
    fingerprint: workflowOperationHash({scope, actor: context.actor, principal, role, status: project.status})};
}
export type WorkflowOperationAuthority = Awaited<ReturnType<typeof workflowOperationAuthority>>;

export async function workflowOperationPublication(services: WorkflowOperationServices, authority: WorkflowOperationAuthority, id: string, version: number) {
  const publication = await services.catalog()?.getVersion(authority.scope, id, version);
  if (!publication) throw new PlatformOperationError("workflow_version_unavailable", "Published workflow version is unavailable.", 404);
  const snapshot = structuredClone(publication), definition = workflowRunDefinition(snapshot);
  if (definition.id !== id || definition.projectId !== authority.scope.projectId || snapshot.version !== version) throw new PlatformOperationError("workflow_publication_changed", "Workflow publication binding changed.", 409);
  return snapshot;
}

/** The domain still decides visibility; this extra fence prevents broad human grants from expanding an API key. */
export function requireWorkflowCredentialRunAccess(authority: WorkflowOperationAuthority, summary: WorkflowRunSummary, publication: WorkflowVersionRecord) {
  if (summary.projectId !== authority.scope.projectId) throw new PlatformOperationError("workflow_run_forbidden", "Workflow run is unavailable.", 404);
  if (summary.requesterId === authority.actor) return;
  const approval = publication.definition.nodes.find(node => node.id === summary.nodeId && node.kind === "approval");
  if (summary.status !== "waiting_approval" || approval?.kind !== "approval" || !approval.reviewerRoleIds.some(role => authority.principal.roles.includes(role))) {
    throw new PlatformOperationError("workflow_run_forbidden", "Workflow run is unavailable to this credential.", 403);
  }
}
export function workflowPublicPublication(publication: WorkflowVersionRecord) {
  return {workflowId: publication.definition.id, version: publication.version, digest: publication.digest, title: publication.definition.title,
    publishedAt: publication.publishedAt, nodeCount: publication.definition.nodes.length,
    kinds: [...new Set(publication.definition.nodes.map(node => node.kind))].sort()};
}
export function workflowPublicRun(run: WorkflowRunSummary, authority: WorkflowOperationAuthority) {
  return {runId: run.runId, workflowId: run.workflowId, workflowVersion: run.workflowVersion, requesterId: run.requesterId,
    revision: run.revision, status: run.status, nodeId: run.nodeId, createdAt: run.createdAt, updatedAt: run.updatedAt,
    attempt: run.attempt, canCancel: authority.session && authority.canWrite && run.canCancel,
    canRetry: authority.session && authority.canWrite && run.canRetry,
    ...(run.workflowTitle ? {workflowTitle: run.workflowTitle} : {}), ...(run.nodeLabel ? {nodeLabel: run.nodeLabel} : {}),
    ...(run.finishedAt ? {finishedAt: run.finishedAt} : {}), ...(run.retryAt ? {retryAt: run.retryAt} : {}),
    ...(run.cancellationRequestedAt ? {cancellationRequestedAt: run.cancellationRequestedAt} : {}),
    ...(run.cancellationCompletedAt ? {cancellationCompletedAt: run.cancellationCompletedAt} : {})};
}
