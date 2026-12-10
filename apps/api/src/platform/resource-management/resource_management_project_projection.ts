import {hydrateBudget} from "./platform_resource_management.js";
import {resourceQueueBoundToProject} from "./resource_management_queue_bindings.js";
import {createHash} from "node:crypto";
import {intersectPlatformPrincipal} from "../identity/access/platform_principal_authority.js";
import {projectPrincipalRole} from "../projects/model/platform_project_model.js";
import {projectManageAccessElevation} from "../projects/access/platform_project_access_elevation.js";
import type {ResourceManagementProjectQueue, ResourceManagementProjectQueueSummary, ResourceManagementResourceQueueRecord} from "#shared/resource-management";
import type {PlatformProjectService, PlatformProjectAccessOptions} from "../projects/platform_project_contract.js";
import type {ResourceManagementProjectionRequest, ResourceManagementProjectProjection, ResourceManagementProjectionRecords} from "./resource_management_projection_contract.js";
export class ResourceManagementProjectionError extends Error {
  readonly code = "resource_management_unavailable";
  constructor(readonly status = 403) {super("Current project resource-management records or authority are unavailable.");}
}
export function resourceManagementProjectionDigest(value: unknown): string {
  const canonical = (item: unknown): unknown => Array.isArray(item) ? item.map(canonical) : item && typeof item === "object"
    ? Object.fromEntries(Object.entries(item).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => [key, canonical(value)])) : item;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}
const deny = (status = 403): never => {throw new ResourceManagementProjectionError(status);};

function projectProjectionAuthority(projects: PlatformProjectService | undefined, request: ResourceManagementProjectionRequest) {
  const {consumer} = request;
  if (!projects?.getResource || !consumer || consumer.actorId !== consumer.principal.id || consumer.organizationId !== request.organizationId || consumer.spaceId !== request.spaceId) return deny();
  const resolvePrincipal = async () => {try {return await consumer.resolvePrincipal(consumer.actorId, request);} catch {return deny();}};
  const readAccess = async () => {
    const current = await resolvePrincipal();
    if (!current || current.id !== consumer.actorId) return deny();
    const principal = intersectPlatformPrincipal(current, consumer.principal);
    const access: PlatformProjectAccessOptions = {organizationId: request.organizationId, spaceId: request.spaceId, actor: consumer.actorId,
      actorGroups: principal.groups ?? [], actorPermissions: principal.permissions ?? [], actorMarkingIds: principal.markingIds ?? [],
      ...(principal.permissions?.includes("project.manage") ? projectManageAccessElevation(consumer.actorId) : {})};
    const project = (await projects.getProject(request.projectId, access)).project;
    if (!project || project.metadata?.directoryVisibility === "internal" || project.status !== "active") return deny();
    return {project, principal, access};
  };
  return {projects, readAccess, resolvePrincipal};
}

function projectQueue({queueId, name, type, limit, defaultQueue, updatedAt}: ResourceManagementResourceQueueRecord): ResourceManagementProjectQueue {
  return {queueId, name, type, limit, defaultQueue, updatedAt};
}

const PROJECT_QUEUE_LIMIT = 500;

export async function readResourceManagementProjectQueueProjection(
  projects: PlatformProjectService | undefined,
  request: ResourceManagementProjectionRequest,
  load: (limit: number) => Promise<ResourceManagementResourceQueueRecord[]>
): Promise<ResourceManagementProjectQueueSummary> {
  const {readAccess} = projectProjectionAuthority(projects, request);
  const {projectId} = request;
  const readQueues = async (): Promise<ResourceManagementProjectQueueSummary> => {
    const rows = await load(PROJECT_QUEUE_LIMIT);
    if (rows.length >= PROJECT_QUEUE_LIMIT) return deny(413);
    const queues = rows.filter(row => resourceQueueBoundToProject(row, projectId)).map(row => ({
      ...projectQueue(row), assignment: row.projectIds.includes(projectId) ? "explicit" as const : "branch-only" as const
    }));
    const explicitTypes = new Set(queues.filter(queue => queue.assignment === "explicit").map(queue => queue.type));
    const defaultQueues = rows.filter(row => row.defaultQueue && !explicitTypes.has(row.type)).map(projectQueue);
    return {status: "connected", queues, defaultQueues};
  };
  const before = await readAccess();
  const summary = await readQueues();
  const fresh = await readQueues();
  const after = await readAccess();
  if (resourceManagementProjectionDigest({before, summary}) !== resourceManagementProjectionDigest({before: after, summary: fresh})) return deny(409);
  return fresh;
}

/** Native tenant records are evidence, never an authorization grant or a reusable global summary. */
export async function readResourceManagementProjectProjection(projectService: PlatformProjectService | undefined, request: ResourceManagementProjectionRequest,
  load: () => Promise<ResourceManagementProjectionRecords>): Promise<ResourceManagementProjectProjection> {
  const {projects, readAccess, resolvePrincipal} = projectProjectionAuthority(projectService, request);
  const {consumer} = request;
  async function read() {
    const {project, principal, access} = await readAccess();
    const manager = principal.permissions?.includes("project.manage") || projectPrincipalRole(project, {actor: consumer.actorId, groups: principal.groups ?? []}) === "owner";
    const resourcePage = await projects.listResources(request.projectId, {...access, limit: 500, status: null});
    if (resourcePage.page.nextCursor || resourcePage.items.length >= 500) return deny(413);
    const visible = new Map(resourcePage.items.map(row => [row.resourceId, row.resourceType])), records = await load();
    if (Object.values(records).some(rows => rows.length >= 500)) return deny(413);
    const permitted = (row: {projectId?: string; resourceId?: string; userId?: string}) => row.projectId === request.projectId && (!row.resourceId || visible.has(row.resourceId) && (!(row as {resourceType?: string}).resourceType || visible.get(row.resourceId) === (row as {resourceType?: string}).resourceType)) && (manager || row.userId === consumer.actorId);
    const aipUsage = records.aipUsage.filter(permitted).map(row => ({usageId: row.usageId, recordedAt: row.recordedAt, projectId: row.projectId,
      ...(row.resourceId ? {resourceId: row.resourceId, resourceType: row.resourceType} : {}), ...(row.userId ? {userId: row.userId} : {}),
      modelId: row.modelId, requestCount: row.requestCount, promptTokens: row.promptTokens, completionTokens: row.completionTokens, totalTokens: row.totalTokens, rateLimitHits: row.rateLimitHits}));
    const usage = records.usage.filter(permitted).map(row => ({usageId: row.usageId, recordedAt: row.recordedAt, usageDate: row.usageDate, metric: row.metric,
      quantity: row.quantity, unit: row.unit, projectId: row.projectId, ...(row.resourceId ? {resourceId: row.resourceId, resourceType: row.resourceType} : {}),
      ...(row.userId ? {userId: row.userId} : {}), ...(row.costUsd !== undefined ? {costUsd: row.costUsd} : {})}));
    const budgets: ResourceManagementProjectProjection["budgets"] = [];
    if (manager) for (const row of records.budgets) {
      if (!(row.scope.kind === "project" && row.scope.id === request.projectId)) continue;
      const {currentSpend, usageRatio, status} = hydrateBudget(row, records.usage.filter(permitted));
      budgets.push({budgetId: row.budgetId, name: row.name, scope: {kind: "project", id: row.scope.id!}, frequency: row.frequency,
        periodStart: row.periodStart, ...(row.periodEnd ? {periodEnd: row.periodEnd} : {}), amount: row.amount, currency: row.currency, currentSpend, usageRatio,
        status, updatedAt: row.updatedAt});
    }
    const queues = records.queues.filter(row => resourceQueueBoundToProject(row, request.projectId)).map(projectQueue);
    const value = {projectId: request.projectId, view: manager ? "project_manager" as const : "owner" as const,
      inventory: {resources: visible.size, active: resourcePage.items.filter(row => row.status === "active").length, draft: resourcePage.items.filter(row => row.status === "draft").length, archived: resourcePage.items.filter(row => row.status === "archived").length, files: resourcePage.items.reduce((sum, row) => sum + (typeof row.fileCount === "number" ? row.fileCount : row.files?.length || row.fileNames?.length || 0), 0)}, aipUsage, usage, budgets, queues,
      coverage: {complete: false as const, limitations: ["project_bound_records_only", "unknown_row_owner_hidden_for_non_managers", "manager_budgets_only", "legacy_resource_budget_project_ownership_unproven", "queue_tenant_utilization_not_project_attributed", "tenant_anomalies_and_model_control_not_exposed", "bounded_500_records_fail_closed"]}};
    const postProject = (await projects.getProject(request.projectId, access)).project;
    const postResources = await projects.listResources(request.projectId, {...access, limit: 500, status: null});
    const postPrincipal = await resolvePrincipal();
    if (!postPrincipal || postPrincipal.id !== consumer.actorId
      || resourceManagementProjectionDigest({project, resources: resourcePage.items, principal}) !== resourceManagementProjectionDigest({project: postProject, resources: postResources.items, principal: intersectPlatformPrincipal(postPrincipal, consumer.principal)})
      || postResources.page.nextCursor) return deny(409);
    return {value, witness: resourceManagementProjectionDigest({project, resources: resourcePage.items, value})};
  }
  const first = await read(), fresh = await read();
  if (first.witness !== fresh.witness) return deny(409);
  return {...fresh.value, revision: fresh.witness};
}
