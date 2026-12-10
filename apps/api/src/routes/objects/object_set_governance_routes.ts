import {bodylessMutationRequestSchema} from "../../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import {readNativeJsonBodyWithSchema} from "../../http/read_native_json_body_with_schema.js";
import {objectApprovalDecisionBodySchema,objectMaterializationBodySchema,objectMaterializationCancelBodySchema} from "../../platform/objects/http/object_route_request_schemas.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { DeveloperApplicationVerifiedContext } from "#shared/developer-applications";
import { MAX_REQUEST_BODY_BYTES, sendJson } from "../../http/http.js";
import { matchRoutePath } from "../../http/route_helpers.js";
import {
  objectSetHistoryFrameRouteOptions,
  objectSetIndexRebuildPreflightRouteOptions,
  ObjectRouteError
} from "../../platform/objects/http/route_model.js";
import { createPlatformObjectIndexRebuildGovernanceService } from "../../platform/objects/index/platform_object_index_rebuild_governance.js";
import { createPlatformObjectEventReplayPreflightService } from "../../platform/objects/replay/platform_object_event_replay_preflight.js";
import { createPlatformObjectEventReplayGovernanceService } from "../../platform/objects/replay/platform_object_event_replay_governance.js";
import type {
  PlatformIdentityService,
  PlatformObjectSetAccessMode,
  PlatformObjectService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import {
  routeObjectReadAccessRequest,
  routeObjectSetPrincipal,
  type RouteObjectSetPrincipalContext
} from "../access/route_object_set_principal.js";

export interface ObjectSetGovernanceRouteContext extends RouteObjectSetPrincipalContext {
  objects: PlatformObjectService;
  projects?: PlatformProjectService;
  developerApplications?: import("../../platform/developer-applications/developer_application_service.js").DeveloperApplicationService;
  persistence?: PlatformPersistenceService;
  auth?: PlatformAuthService;
  identity?: PlatformIdentityService;
}

export interface ObjectSetGovernanceRouteDependencies {
  requireObjectScopeAccess(
    request: IncomingMessage,
    url: URL,
    context: ObjectSetGovernanceRouteContext,
    mode: PlatformObjectSetAccessMode
  ): Promise<void>;
  requireObjectApplicationAccess(
    request: IncomingMessage,
    url: URL,
    context: ObjectSetGovernanceRouteContext,
    operation: "objects.query" | "objects.read",
    objectTypeId: string | undefined
  ): Promise<DeveloperApplicationVerifiedContext | null>;
  objectRouteScopeFromUrl(url: URL): PlatformProjectContextFilters & { scope?: "all" | "global" | "project" };
  objectRecordBody(value: unknown): Record<string, unknown>;
  optionalBodyString(value: unknown): string | undefined;
  requiredBodyString(value: unknown, name: string): string;
}

export async function handleObjectSetGovernanceRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ObjectSetGovernanceRouteContext,
  dependencies: ObjectSetGovernanceRouteDependencies
): Promise<boolean> {
  const {
    requireObjectScopeAccess,
    requireObjectApplicationAccess,
    objectRouteScopeFromUrl,
    objectRecordBody,
    optionalBodyString,
    requiredBodyString
  } = dependencies;
  const { objects } = context;

  const savedObjectSetHistoryFrameRoute = matchRoutePath(url, "/api/object-sets/saved/:objectSetId/history-frame");
  if (request.method === "GET" && savedObjectSetHistoryFrameRoute) {
    if (!objects.historyFrame) throw new ObjectRouteError("saved ObjectSet history frames are not supported", 501);
    await requireObjectScopeAccess(request, url, context, "read");
    const options = objectSetHistoryFrameRouteOptions(url);
    await requireObjectApplicationAccess(request, url, context, "objects.read", options.objectTypeId);
    const frame = await objects.historyFrame(
      savedObjectSetHistoryFrameRoute.objectSetId,
      options,
      await routeObjectReadAccessRequest(request, url, context)
    );
    if (!frame) {
      sendJson(response, { error: "saved object set history frame not found" }, 404);
      return true;
    }
    sendJson(response, frame);
    return true;
  }

  const savedObjectSetIndexRebuildPreflightRoute = matchRoutePath(url, "/api/object-sets/saved/:objectSetId/index-rebuild-preflight");
  if (request.method === "GET" && savedObjectSetIndexRebuildPreflightRoute) {
    if (!objects.indexRebuildPreflight) throw new ObjectRouteError("Object Index rebuild preflight is not supported", 501);
    await requireObjectScopeAccess(request, url, context, "read");
    const options = objectSetIndexRebuildPreflightRouteOptions(url);
    await requireObjectApplicationAccess(request, url, context, "objects.read", options.objectTypeId);
    const preflight = await objects.indexRebuildPreflight(
      savedObjectSetIndexRebuildPreflightRoute.objectSetId,
      options,
      await routeObjectReadAccessRequest(request, url, context)
    );
    if (!preflight) {
      sendJson(response, { error: "saved object set index rebuild preflight not found" }, 404);
      return true;
    }
    sendJson(response, preflight);
    return true;
  }

  const savedObjectSetEventReplayPreflightRoute = matchRoutePath(url, "/api/object-sets/saved/:objectSetId/event-replay-preflight");
  if (request.method === "GET" && savedObjectSetEventReplayPreflightRoute) {
    await requireObjectScopeAccess(request, url, context, "read");
    const options = objectSetIndexRebuildPreflightRouteOptions(url);
    await requireObjectApplicationAccess(request, url, context, "objects.read", options.objectTypeId);
    const access = await routeObjectReadAccessRequest(request, url, context);
    const preflight = await createPlatformObjectEventReplayPreflightService({
      objects,
      projects: context.projects
    }).preflight(savedObjectSetEventReplayPreflightRoute.objectSetId, options, access);
    sendJson(response, preflight);
    return true;
  }

  const savedObjectSetIndexRebuildApprovalRoute = matchRoutePath(url, "/api/object-sets/saved/:objectSetId/index-rebuild-approvals");
  const savedObjectSetEventReplayApprovalRoute = matchRoutePath(url, "/api/object-sets/saved/:objectSetId/event-replay-approvals");
  if (request.method === "POST" && savedObjectSetEventReplayApprovalRoute) {
    if (!context.persistence) throw new ObjectRouteError("Event replay approval is not supported", 501);
    await requireObjectScopeAccess(request, url, context, "write");
    const options = objectSetIndexRebuildPreflightRouteOptions(url);
    await requireObjectApplicationAccess(request, url, context, "objects.read", options.objectTypeId);
    const access = await routeObjectReadAccessRequest(request, url, context);
    const preflight = await createPlatformObjectEventReplayPreflightService({ objects, projects: context.projects })
      .preflight(savedObjectSetEventReplayApprovalRoute.objectSetId, options, access);
    const principal = await routeObjectSetPrincipal(request, url, context);
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    const approval = await createPlatformObjectEventReplayGovernanceService({ persistence: context.persistence })
      .requestApproval(preflight, requiredBodyString(principal.id, "principal id"));
    sendJson(response, approval, 201);
    return true;
  }

  const eventReplayApprovalDecisionRoute = matchRoutePath(url, "/api/object-event-replay-approvals/:approvalId/:decision");
  if (request.method === "POST" && eventReplayApprovalDecisionRoute) {
    if (!context.persistence) throw new ObjectRouteError("Event replay approval is not supported", 501);
    const decision = eventReplayApprovalDecisionRoute.decision;
    if (decision !== "approved" && decision !== "rejected") throw new ObjectRouteError("invalid event replay approval decision", 400);
    await requireObjectScopeAccess(request, url, context, "write");
    const principal = await routeObjectSetPrincipal(request, url, context);
    const body = await readNativeJsonBodyWithSchema(request, MAX_REQUEST_BODY_BYTES, objectApprovalDecisionBodySchema, objectRecordBody);
    const approval = await createPlatformObjectEventReplayGovernanceService({ persistence: context.persistence })
      .decideApproval(
        eventReplayApprovalDecisionRoute.approvalId,
        decision,
        requiredBodyString(principal.id, "principal id"),
        optionalBodyString(body.expectedUpdatedAt),
        {},
        objectRouteScopeFromUrl(url).projectId
      );
    sendJson(response, approval);
    return true;
  }

  const eventReplayApprovalRoute = matchRoutePath(url, "/api/object-event-replay-approvals/:approvalId");
  if (request.method === "GET" && eventReplayApprovalRoute) {
    if (!context.persistence) throw new ObjectRouteError("Event replay approval is not supported", 501);
    await requireObjectScopeAccess(request, url, context, "read");
    const approval = await createPlatformObjectEventReplayGovernanceService({ persistence: context.persistence })
      .getApproval(eventReplayApprovalRoute.approvalId, {}, objectRouteScopeFromUrl(url).projectId);
    sendJson(response, approval);
    return true;
  }

  const savedObjectSetEventReplayMaterializationRoute = matchRoutePath(
    url,
    "/api/object-sets/saved/:objectSetId/event-replay-materializations"
  );
  if (request.method === "POST" && savedObjectSetEventReplayMaterializationRoute) {
    if (!context.persistence || !context.projects) throw new ObjectRouteError("Event replay materialization is not supported", 501);
    await requireObjectScopeAccess(request, url, context, "write");
    const options = objectSetIndexRebuildPreflightRouteOptions(url);
    await requireObjectApplicationAccess(request, url, context, "objects.read", options.objectTypeId);
    const access = await routeObjectReadAccessRequest(request, url, context);
    const preflight = await createPlatformObjectEventReplayPreflightService({ objects, projects: context.projects })
      .preflight(savedObjectSetEventReplayMaterializationRoute.objectSetId, options, access);
    const body = await readNativeJsonBodyWithSchema(request, MAX_REQUEST_BODY_BYTES, objectMaterializationBodySchema, objectRecordBody);
    const principal = await routeObjectSetPrincipal(request, url, context);
    const materialization = await createPlatformObjectEventReplayGovernanceService({ persistence: context.persistence })
      .enqueueApproved(
        preflight,
        requiredBodyString(body.approvalId, "approvalId"),
        requiredBodyString(principal.id, "principal id")
      );
    sendJson(response, {
      ok: true,
      kind: "object_event_replay_materialization",
      generatedAt: new Date().toISOString(),
      ...materialization
    }, materialization.created ? 201 : 200);
    return true;
  }

  const eventReplayMaterializationReconciliationRoute = matchRoutePath(
    url,
    "/api/object-event-replay-materializations/:jobId/reconciliation"
  );
  if (request.method === "GET" && eventReplayMaterializationReconciliationRoute) {
    if (!context.persistence) throw new ObjectRouteError("Event replay materialization reconciliation is not supported", 501);
    await requireObjectScopeAccess(request, url, context, "read");
    const result = await createPlatformObjectEventReplayGovernanceService({ persistence: context.persistence })
      .reconcile(
        eventReplayMaterializationReconciliationRoute.jobId,
        {},
        objectRouteScopeFromUrl(url).projectId
      );
    sendJson(response, result);
    return true;
  }

  if (request.method === "POST" && savedObjectSetIndexRebuildApprovalRoute) {
    if (!objects.indexRebuildPreflight || !context.persistence) {
      throw new ObjectRouteError("Object Index rebuild approval is not supported", 501);
    }
    await requireObjectScopeAccess(request, url, context, "write");
    const options = objectSetIndexRebuildPreflightRouteOptions(url);
    const access = await routeObjectReadAccessRequest(request, url, context);
    const preflight = await objects.indexRebuildPreflight(savedObjectSetIndexRebuildApprovalRoute.objectSetId, options, access);
    if (!preflight) throw new ObjectRouteError("saved object set index rebuild preflight not found", 404);
    const principal = await routeObjectSetPrincipal(request, url, context);
    const actor = requiredBodyString(principal.id, "principal id");
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    const approval = await createPlatformObjectIndexRebuildGovernanceService({ persistence: context.persistence })
      .requestApproval(preflight, actor);
    sendJson(response, { ok: true, kind: "object_index_rebuild_approval", generatedAt: new Date().toISOString(), approval }, 201);
    return true;
  }

  const objectIndexRebuildApprovalDecisionRoute = matchRoutePath(url, "/api/object-index-rebuild-approvals/:approvalId/:decision");
  if (request.method === "POST" && objectIndexRebuildApprovalDecisionRoute) {
    if (!context.persistence) throw new ObjectRouteError("Object Index rebuild approval is not supported", 501);
    const decision = objectIndexRebuildApprovalDecisionRoute.decision;
    if (decision !== "approved" && decision !== "rejected") throw new ObjectRouteError("invalid Object Index rebuild approval decision", 400);
    await requireObjectScopeAccess(request, url, context, "write");
    const principal = await routeObjectSetPrincipal(request, url, context);
    const actor = requiredBodyString(principal.id, "principal id");
    const body = await readNativeJsonBodyWithSchema(request, MAX_REQUEST_BODY_BYTES, objectApprovalDecisionBodySchema, objectRecordBody);
    const approval = await createPlatformObjectIndexRebuildGovernanceService({ persistence: context.persistence })
      .decideApproval(
        objectIndexRebuildApprovalDecisionRoute.approvalId,
        decision,
        actor,
        optionalBodyString(body.expectedUpdatedAt),
        {},
        objectRouteScopeFromUrl(url).projectId
      );
    sendJson(response, { ok: true, kind: "object_index_rebuild_approval", generatedAt: new Date().toISOString(), approval });
    return true;
  }

  const objectIndexRebuildApprovalRoute = matchRoutePath(url, "/api/object-index-rebuild-approvals/:approvalId");
  if (request.method === "GET" && objectIndexRebuildApprovalRoute) {
    if (!context.persistence) throw new ObjectRouteError("Object Index rebuild approval is not supported", 501);
    await requireObjectScopeAccess(request, url, context, "read");
    const approval = await createPlatformObjectIndexRebuildGovernanceService({ persistence: context.persistence })
      .getApproval(
        objectIndexRebuildApprovalRoute.approvalId,
        {},
        objectRouteScopeFromUrl(url).projectId
      );
    sendJson(response, { ok: true, kind: "object_index_rebuild_approval", generatedAt: new Date().toISOString(), approval });
    return true;
  }

  const savedObjectSetIndexRebuildMaterializationRoute = matchRoutePath(url, "/api/object-sets/saved/:objectSetId/index-rebuild-materializations");
  if (request.method === "POST" && savedObjectSetIndexRebuildMaterializationRoute) {
    if (!objects.indexRebuildPreflight || !context.persistence) {
      throw new ObjectRouteError("Object Index rebuild materialization is not supported", 501);
    }
    await requireObjectScopeAccess(request, url, context, "write");
    const options = objectSetIndexRebuildPreflightRouteOptions(url);
    const access = await routeObjectReadAccessRequest(request, url, context);
    const preflight = await objects.indexRebuildPreflight(savedObjectSetIndexRebuildMaterializationRoute.objectSetId, options, access);
    if (!preflight) throw new ObjectRouteError("saved object set index rebuild preflight not found", 404);
    const body = await readNativeJsonBodyWithSchema(request, MAX_REQUEST_BODY_BYTES, objectMaterializationBodySchema, objectRecordBody);
    const approvalId = requiredBodyString(body.approvalId, "approvalId");
    const principal = await routeObjectSetPrincipal(request, url, context);
    const actor = requiredBodyString(principal.id, "principal id");
    const materialization = await createPlatformObjectIndexRebuildGovernanceService({ persistence: context.persistence })
      .enqueueApproved(preflight, approvalId, actor);
    sendJson(response, {
      ok: true,
      kind: "object_index_rebuild_materialization",
      generatedAt: new Date().toISOString(),
      ...materialization
    }, materialization.created ? 201 : 200);
    return true;
  }

  const objectIndexRebuildMaterializationCancelRoute = matchRoutePath(
    url,
    "/api/object-index-rebuild-materializations/:jobId/cancel"
  );
  if (request.method === "POST" && objectIndexRebuildMaterializationCancelRoute) {
    if (!context.persistence) throw new ObjectRouteError("Object Index rebuild materialization cancellation is not supported", 501);
    await requireObjectScopeAccess(request, url, context, "write");
    const principal = await routeObjectSetPrincipal(request, url, context);
    const body = await readNativeJsonBodyWithSchema(request, MAX_REQUEST_BODY_BYTES, objectMaterializationCancelBodySchema, objectRecordBody);
    const result = await createPlatformObjectIndexRebuildGovernanceService({ persistence: context.persistence })
      .cancelQueued(
        objectIndexRebuildMaterializationCancelRoute.jobId,
        requiredBodyString(body.reason, "reason"),
        requiredBodyString(principal.id, "principal id"),
        {},
        objectRouteScopeFromUrl(url).projectId
      );
    sendJson(response, {
      ok: true,
      kind: "object_index_rebuild_materialization_cancellation",
      generatedAt: new Date().toISOString(),
      ...result
    });
    return true;
  }

  const objectIndexRebuildMaterializationReconciliationRoute = matchRoutePath(
    url,
    "/api/object-index-rebuild-materializations/:jobId/reconciliation"
  );
  if (request.method === "GET" && objectIndexRebuildMaterializationReconciliationRoute) {
    if (!context.persistence) throw new ObjectRouteError("Object Index rebuild materialization reconciliation is not supported", 501);
    await requireObjectScopeAccess(request, url, context, "read");
    const result = await createPlatformObjectIndexRebuildGovernanceService({ persistence: context.persistence })
      .reconcile(
        objectIndexRebuildMaterializationReconciliationRoute.jobId,
        {},
        objectRouteScopeFromUrl(url).projectId
      );
    sendJson(response, result);
    return true;
  }

  return false;
}
