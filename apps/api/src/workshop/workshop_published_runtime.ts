import {actionRuntimeAuthorityProof} from "../actions/registry/action_runtime_authority.js";
import { workshopActionSavedObjectSetId } from "./workshop_action_object_set.js";
import type { WorkshopWidgetRunRequest } from "#shared/workshop";
import type { PlatformProjectContextFilters } from "../platform/projects/access/project_context_filtering.js";
import { runResolvedWorkshopWidget, validateResolvedWorkshopWidget, WorkshopRunError, type WorkshopRunDependencies } from "./workshop_run_service.js";
import type { WorkshopPublicationAuthority } from "./workshop_publication_authority.js";
import { resolvePublishedWorkshopAction, resolvePublishedWorkshopLogic, workshopPublicationSha256 } from "./workshop_publication_sealing.js";

function widgetFor(publication: WorkshopPublicationAuthority, widgetId: unknown) {
  const widget = publication.payload.widgets.find(widget => widget.id === widgetId);
  if (!widget) throw new WorkshopRunError("Published Workshop widget not found", 404);
  return widget;
}
function scopedDependencies(publication: WorkshopPublicationAuthority, deps: WorkshopRunDependencies): WorkshopRunDependencies {
  if (deps.principal?.id !== publication.actor || deps.organizationId !== publication.organizationId || deps.spaceId !== publication.spaceId
    || deps.objectAccess?.projectId !== publication.projectId || deps.objectAccess?.principal?.id !== publication.actor
    || deps.objectAccess?.organizationId !== publication.organizationId || deps.objectAccess?.spaceId !== publication.spaceId) throw new WorkshopRunError("Workshop publication execution scope mismatch", 403);
  return { ...deps, principal: publication.access.principal, objectAccess: { ...deps.objectAccess, principal: publication.access.principal } };
}

/** Pure authorization/dependency inspection; never runs Logic or creates a proposal. */
export async function authorizePublishedWorkshopWidget(publication: WorkshopPublicationAuthority, request: { widgetId: string; mode?: "query" | "preview" | "submit" | "validate"; variableId?: string }, dependencies: WorkshopRunDependencies) {
  const deps = scopedDependencies(publication, dependencies);
  await publication.reauthorize();
  const widget = widgetFor(publication, request.widgetId);
  if (request.mode === "query") {
    const bindings = Object.values(widget.inputs).map(binding => binding.variableId);
    const variableId = request.variableId ?? (bindings.length === 1 ? bindings[0] : undefined);
    if (!variableId || !bindings.includes(variableId)) throw new WorkshopRunError("Query variable must be bound to the published widget", 422);
    const variable = publication.payload.variables.find(variable => variable.id === variableId);
    if (!variable || variable.definition.kind !== "ontology_object_set" || variable.definition.objectTypeIds.length !== 1
      || variable.definition.baseVariableId || variable.definition.filterVariableIds?.length || variable.definition.filters?.length || variable.definition.searchAround?.length) throw new WorkshopRunError("This published ObjectSet expression is not supported by the public query runtime", 422);
    const source = variable.definition;
    if (!source.savedObjectSetId) throw new WorkshopRunError("Published queries require a bound governed Saved ObjectSet", 422);
    const saved = await deps.objects?.getSavedObjectSet?.(source.savedObjectSetId, deps.objectAccess);
    if (!saved || saved.access && !saved.access.ok || saved.objectSet.objectTypeId !== source.objectTypeIds[0]) throw new WorkshopRunError("Published Workshop ObjectSet is unavailable", 403);
    return { widget, variable, sourceSeal: workshopPublicationSha256({ variable, objectSet: saved.objectSet }), source };
  }
  if (!["actionForm", "buttonGroup"].includes(widget.kind)) throw new WorkshopRunError("Widget has no published Action binding", 422);
  const action = await resolvePublishedWorkshopAction(widget, publication.projectId, deps);
  const sources: unknown[] = [];
  for (const binding of Object.values(widget.inputs)) {
    const variable = publication.payload.variables.find(variable => variable.id === binding.variableId);
    if (variable?.definition.kind !== "ontology_object_set") continue;
    if (!variable.definition.savedObjectSetId) throw new WorkshopRunError("Published Action ObjectSet must bind a governed Saved ObjectSet", 422);
    const saved = await deps.objects?.getSavedObjectSet?.(variable.definition.savedObjectSetId, deps.objectAccess);
    if (!saved || saved.access && !saved.access.ok || !saved.objectSet.objectTypeId || !variable.definition.objectTypeIds.includes(saved.objectSet.objectTypeId)) throw new WorkshopRunError("Published Action source is unavailable", 403);
    sources.push({ variable, objectSet: saved.objectSet });
  }
  if (request.mode === "preview") await resolvePublishedWorkshopLogic(action, widget, publication.projectId, deps);
  return { widget, action, sourceSeal: workshopPublicationSha256({ widget, action, plugin: actionRuntimeAuthorityProof(action), sources }) };
}

/** Selection is an identity inside the published governed membership, never arbitrary project-visible rows. */
export async function authorizePublishedWorkshopCurrentObject(publication: WorkshopPublicationAuthority, request: Pick<WorkshopWidgetRunRequest, "widgetId" | "currentObject">, dependencies: WorkshopRunDependencies): Promise<void> {
  if (request.currentObject === undefined) return;
  const deps = scopedDependencies(publication, dependencies), widget = widgetFor(publication, request.widgetId);
  const candidate = request.currentObject as { objectId?: unknown; objectTypeId?: unknown } | null;
  if (!candidate || typeof candidate.objectId !== "string" || typeof candidate.objectTypeId !== "string") throw new WorkshopRunError("Published current-object identity is invalid", 422);
  const savedObjectSetId = workshopActionSavedObjectSetId(widget, publication.payload.variables, publication.payload.widgets);
  if (!savedObjectSetId || !deps.objects?.queryBySavedObjectSetMembership) throw new WorkshopRunError("Published current-object selection requires governed ObjectSet membership", 422);
  const saved = await deps.objects.getSavedObjectSet?.(savedObjectSetId, deps.objectAccess);
  if (!saved || saved.access && !saved.access.ok || saved.objectSet.objectTypeId !== candidate.objectTypeId) throw new WorkshopRunError("Published current-object source is unavailable", 403);
  const seal = workshopPublicationSha256(saved.objectSet);
  const result = await deps.objects.queryBySavedObjectSetMembership({ membership: { kind: "scope", scope: { sourceObjectSetId: savedObjectSetId, sourceObjectTypeId: candidate.objectTypeId, traversal: [] } }, targetIdentity: { kind: "object_id" },
    query: { objectTypeId: candidate.objectTypeId, projectId: publication.projectId, scope: "project", limit: 1, filterExpression: { kind: "object_ids", objectIds: [candidate.objectId] } } }, deps.objectAccess);
  if (result.items.length !== 1 || result.items[0].objectId !== candidate.objectId || result.items[0].objectTypeId !== candidate.objectTypeId) throw new WorkshopRunError("Current object is outside the published ObjectSet", 403);
  const after = await deps.objects.getSavedObjectSet?.(savedObjectSetId, deps.objectAccess);
  if (!after || after.access && !after.access.ok || workshopPublicationSha256(after.objectSet) !== seal) throw new WorkshopRunError("Published current-object source changed during selection", 409);
  await publication.reauthorize();
}

export async function queryPublishedWorkshopWidget(publication: WorkshopPublicationAuthority, request: { widgetId: string; variableId?: string; limit?: number }, deps: WorkshopRunDependencies) {
  if (request.limit !== undefined && (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 200)) throw new WorkshopRunError("Query limit must be between 1 and 200", 400);
  const bound = await authorizePublishedWorkshopWidget(publication, { ...request, mode: "query" }, deps);
  if (!bound.source || !deps.objects?.queryBySavedObjectSetMembership) throw new WorkshopRunError("Governed ObjectSet querying is unavailable", 503);
  const result = await deps.objects.queryBySavedObjectSetMembership({
    membership: { kind: "scope", scope: { sourceObjectSetId: bound.source.savedObjectSetId!, sourceObjectTypeId: bound.source.objectTypeIds[0], traversal: [] } }, targetIdentity: { kind: "object_id" },
    query: { objectTypeId: bound.source.objectTypeIds[0], projectId: publication.projectId, scope: "project", limit: request.limit ?? 50 }
  }, deps.objectAccess);
  const after = await authorizePublishedWorkshopWidget(publication, { ...request, mode: "query" }, deps);
  if (after.sourceSeal !== bound.sourceSeal) throw new WorkshopRunError("Published Workshop query source changed during execution", 409);
  return { result, sourceSeal: bound.sourceSeal };
}

/** Native proposal identity binds one caller key to the complete immutable Workshop target. */
export function publishedWorkshopProposalKey(publication: Pick<WorkshopPublicationAuthority, "organizationId" | "spaceId" | "projectId" | "resourceId" | "draftId" | "version" | "payloadSha256">, widgetId: string, idempotencyKey: string): string {
  if (!/^[A-Za-z0-9_-]{16,160}$/.test(idempotencyKey)) throw new WorkshopRunError("Proposal idempotency key is invalid", 400);
  return workshopPublicationSha256({ organizationId: publication.organizationId, spaceId: publication.spaceId, projectId: publication.projectId, resourceId: publication.resourceId,
    draftId: publication.draftId, version: publication.version, payloadSha256: publication.payloadSha256, widgetId, idempotencyKey });
}

export async function runPublishedWorkshopWidget(publication: WorkshopPublicationAuthority, request: WorkshopWidgetRunRequest & { idempotencyKey?: string }, filters: PlatformProjectContextFilters, deps: WorkshopRunDependencies) {
  deps = scopedDependencies(publication, deps);
  const snapshot = structuredClone(request);
  if (snapshot.actor !== undefined && snapshot.actor !== publication.actor || filters.projectId && filters.projectId !== publication.projectId || filters.resourceId && filters.resourceId !== publication.resourceId) throw new WorkshopRunError("Workshop caller scope mismatch", 403);
  if (snapshot.mode !== "submit" && snapshot.mode !== "preview") throw new WorkshopRunError("Published run mode must be preview or submit", 400);
  if (snapshot.dryRun === false) throw new WorkshopRunError("Published Workshop previews are read-only", 400);
  const bound = await authorizePublishedWorkshopWidget(publication, { widgetId: String(snapshot.widgetId), mode: snapshot.mode }, deps);
  if (!bound.action) throw new WorkshopRunError("Published Action unavailable", 409);
  if (snapshot.actionId !== undefined && snapshot.actionId !== bound.action.id) throw new WorkshopRunError("Action does not match the published widget", 409);
  if (snapshot.mode === "submit" && (publication.access.mode !== "use" || !/^[A-Za-z0-9_-]{16,160}$/.test(snapshot.idempotencyKey ?? ""))) throw new WorkshopRunError("Proposal creation requires write authority and an idempotency key", 400);
  await authorizePublishedWorkshopCurrentObject(publication, snapshot, deps);
  const digest = workshopPublicationSha256({ actor: publication.actor, organizationId: publication.organizationId, spaceId: publication.spaceId, projectId: publication.projectId, resourceId: publication.resourceId,
    draftId: publication.draftId, version: publication.version, payloadSha256: publication.payloadSha256, widgetId: snapshot.widgetId, action: bound.action, input: snapshot.input, currentObject: snapshot.currentObject });
  const key = snapshot.idempotencyKey ? publishedWorkshopProposalKey(publication, String(snapshot.widgetId), snapshot.idempotencyKey) : undefined;
  const beforeExecute = async () => {
    await authorizePublishedWorkshopCurrentObject(publication, snapshot, deps);
    await validateResolvedWorkshopWidget(publication, { ...snapshot, actor: publication.actor, actionId: bound.action!.id }, scopedDependencies(publication, deps), bound.action!);
    const after = await authorizePublishedWorkshopWidget(publication, { widgetId: String(snapshot.widgetId), mode: snapshot.mode as "submit" | "preview" }, deps);
    if (after.sourceSeal !== bound.sourceSeal) throw new WorkshopRunError("Workshop dependencies changed during execution", 409);
  };
  const result = await runResolvedWorkshopWidget(publication, { ...snapshot, actor: publication.actor, actionId: bound.action.id, dryRun: true }, { ...filters, projectId: publication.projectId, resourceId: publication.resourceId, resourceType: publication.resourceType }, deps,
    { action: bound.action, beforeExecute, idempotencyKey: key, idempotencyRequestDigest: digest });
  await beforeExecute();
  return result;
}


export async function validatePublishedWorkshopWidget(publication: WorkshopPublicationAuthority, request: WorkshopWidgetRunRequest, deps: WorkshopRunDependencies): Promise<{ valid: true }> {
  if (request.actor !== undefined && request.actor !== publication.actor) throw new WorkshopRunError("Workshop actor mismatch", 403);
  const bound = await authorizePublishedWorkshopWidget(publication, { widgetId: String(request.widgetId), mode: "validate" }, deps);
  if (!bound.action || request.actionId !== undefined && request.actionId !== bound.action.id) throw new WorkshopRunError("Action does not match the published widget", 409);
  await authorizePublishedWorkshopCurrentObject(publication, request, deps);
  const result = await validateResolvedWorkshopWidget(publication, { ...structuredClone(request), actor: publication.actor, actionId: bound.action.id }, deps, bound.action);
  const after = await authorizePublishedWorkshopWidget(publication, { widgetId: String(request.widgetId), mode: "validate" }, deps);
  if (after.sourceSeal !== bound.sourceSeal) throw new WorkshopRunError("Workshop dependencies changed during validation", 409);
  return result;
}
