import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  ControlPanelApprovalCreateRequest,
  ControlPanelApprovalDecisionRequest,
  ControlPanelApprovalListQuery,
  ControlPanelApprovalStatus,
  ControlPanelModuleDescriptor,
  ControlPanelSettingsUpdateRequest
} from "#shared/control-panel";
import { sendJson } from "../http/http.js";
import type { PlatformAuthService, PlatformAuthUser } from "../platform/identity/platform_auth.js";
import type {
  PlatformControlPanelRetentionApprovalRequest,
  PlatformControlPanelService
} from "../core/runtime/platform_runtime_services.js";
import { createControlPanelIdentityAccessProvider } from "../control_panel/control_panel_identity_access.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../http/route_helpers.js";
import { requestIdSchema, requestIsoTimestampSchema, requestJsonObjectSchema, requestRequiredTextSchema, requestStrictObject } from "../http/request_schema.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../platform/identity/platform_auth.js";
import {
  requireRoutePermission,
  requireRouteSessionUser,
  routeSessionTenantScope
} from "./route_auth.js";

interface ControlPanelRouteContext {
  controlPanel: PlatformControlPanelService;
  auth?: PlatformAuthService;
}

const controlPanelApprovalCreateRequestSchema = requestStrictObject({
  moduleId: requestIdSchema,
  title: requestRequiredTextSchema.max(512),
  requestedBy: requestIdSchema.optional(),
  requestedByPrincipalId: requestIdSchema.optional(),
  summary: requestRequiredTextSchema.optional(),
  notes: z.array(requestRequiredTextSchema).max(1_000).optional(),
  payload: requestJsonObjectSchema.optional()
}) satisfies z.ZodType<ControlPanelApprovalCreateRequest>;
const controlPanelRetentionApprovalRequestSchema = requestStrictObject({
  expectedPolicyDigest: z.string().trim().regex(/^[a-f0-9]{64}$/iu)
});
const controlPanelApprovalDecisionRequestSchema = requestStrictObject({
  actor: requestIdSchema.optional(),
  actorPrincipalId: requestIdSchema.optional(),
  actorAliases: z.array(requestIdSchema).max(1_000).optional(),
  actorRoles: z.array(requestIdSchema).max(1_000).optional(),
  actorGroups: z.array(requestIdSchema).max(1_000).optional(),
  actorIsPlatformAdmin: z.boolean().optional(),
  allowSelfApproval: z.boolean().optional(),
  selfApprovalReason: requestRequiredTextSchema.optional(),
  notes: z.array(requestRequiredTextSchema).max(1_000).optional(),
  expectedStatus: z.enum(["pending", "approved", "rejected"]).optional(),
  expectedUpdatedAt: requestIsoTimestampSchema.optional()
}) satisfies z.ZodType<ControlPanelApprovalDecisionRequest>;
const controlPanelSettingsUpdateRequestSchema = requestStrictObject({
  settings: z.json(),
  actor: requestIdSchema.optional()
}) satisfies z.ZodType<ControlPanelSettingsUpdateRequest>;

export async function handleControlPanelRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ControlPanelRouteContext
): Promise<boolean> {
  if (url.pathname === "/api/control-panel/modules" && request.method === "GET") {
    try {
      await requireControlPanelReader(request, context);
      sendJson(response, await (await controlPanelForRequest(request, context)).modules());
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === "/api/control-panel/approvals" && request.method === "GET") {
    try {
      await requireControlPanelReader(request, context);
      sendJson(response, await (await controlPanelForRequest(request, context)).approvals(readControlPanelApprovalListQuery(url)));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === "/api/control-panel/approvals" && request.method === "POST") {
    try {
      const actor = await requireControlPanelReader(request, context);
      const controlPanel = await controlPanelForRequest(request, context);
      const body = await readJsonBodyWithSchema(request, controlPanelApprovalCreateRequestSchema);
      requireGenericApprovalOperation(body.payload, "create");
      sendJson(response, await controlPanel.createApproval({
        ...body,
        requestedBy: actor.userId,
        requestedByPrincipalId: actor.userId
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === "/api/control-panel/data-connection-retention/requests" && request.method === "GET") {
    try {
      await requireControlPanelReader(request, context);
      const controlPanel = await controlPanelForRequest(request, context);
      if (!controlPanel.retentionRequests) throw new HttpRouteError("Data Connection retention requests are unavailable", 503);
      const projectId = url.searchParams.get("projectId")?.trim() || undefined;
      if (projectId && !/^[a-zA-Z0-9_.:-]+$/.test(projectId)) {
        throw new HttpRouteError("invalid Data Connection retention project id", 400);
      }
      const rawLimit = url.searchParams.get("limit")?.trim();
      const limit = rawLimit ? Number(rawLimit) : undefined;
      if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 250)) {
        throw new HttpRouteError("Data Connection retention request limit must be an integer between 1 and 250", 400);
      }
      sendJson(response, await controlPanel.retentionRequests({
        ...(projectId ? { projectId } : {}),
        ...(limit !== undefined ? { limit } : {})
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const retentionRequestRoute = matchRoutePath(url, "/api/control-panel/data-connection-retention/requests/:requestId");
  if (retentionRequestRoute && request.method === "POST") {
    try {
      const actor = await requireControlPanelReader(request, context);
      const controlPanel = await controlPanelForRequest(request, context);
      if (!controlPanel.createRetentionApproval) throw new HttpRouteError("Data Connection retention requests are unavailable", 503);
      const body = await readJsonBodyWithSchema(request, controlPanelRetentionApprovalRequestSchema);
      const expectedPolicyDigest = body.expectedPolicyDigest;
      const createRequest: PlatformControlPanelRetentionApprovalRequest = {
        requestId: retentionRequestRoute.requestId,
        expectedPolicyDigest,
        requestedBy: actor.userId,
        requestedByPrincipalId: actor.userId
      };
      sendJson(response, await controlPanel.createRetentionApproval(createRequest));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const approvalDecisionRoute = matchRoutePath(url, "/api/control-panel/approvals/:approvalId/:decision");
  if (approvalDecisionRoute && request.method === "POST") {
    try {
      const decision = approvalDecisionRoute.decision;
      if (decision !== "approve" && decision !== "reject") {
        throw new HttpRouteError(`Unknown Control Panel approval decision: ${decision}`, 404);
      }
      const actor = await requireControlPanelReader(request, context);
      const controlPanel = await controlPanelForRequest(request, context);
      const approval = await findControlPanelApproval(controlPanel, approvalDecisionRoute.approvalId);
      const projectId = readControlPanelApprovalListQuery(url).projectId;
      if (projectId && approval?.payload?.projectId !== projectId) {
        throw new HttpRouteError("Control Panel approval does not belong to this project", 404);
      }
      requireGenericApprovalOperation(approval?.payload, "decide");
      const body = await readJsonBodyWithSchema(request, controlPanelApprovalDecisionRequestSchema);
      if (body.allowSelfApproval && !body.selfApprovalReason?.trim()) {
        throw new HttpRouteError("Administrator self approval requires a review reason", 400);
      }
      sendJson(response, await controlPanel.decideApproval(
        approvalDecisionRoute.approvalId,
        decision === "approve" ? "approved" : "rejected",
        {
          ...body,
          actor: actor.userId,
          actorPrincipalId: actor.userId,
          actorAliases: [actor.userId, actor.username, actor.displayName].filter((value): value is string => Boolean(value?.trim())),
          actorRoles: actor.roles,
          // Identity and admin permission come from the authenticated route guard.
          // Explicit self approval is recorded by the service as an audited exception.
          actorIsPlatformAdmin: true,
          allowSelfApproval: body.allowSelfApproval === true,
          selfApprovalReason: body.allowSelfApproval ? body.selfApprovalReason?.trim() : undefined
        }
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname === "/api/control-panel/modules/map/effective" && request.method === "GET") {
    try {
      await requireRouteSessionUser(request, context.auth);
      sendJson(response, await (await controlPanelForRequest(request, context)).readSettings("map"));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const settingsRoute = matchRoutePath(url, "/api/control-panel/modules/:moduleId/settings");
  if (!settingsRoute) return false;
  const moduleId = settingsRoute.moduleId;

  if (request.method === "GET") {
    try {
      const actor = await requireControlPanelModuleReader(request, context, moduleId);
      const controlPanel = await controlPanelForRequest(request, context);
      sendJson(response, await controlPanel.readSettings(moduleId, {
        actor,
        ...(context.auth ? { identityAccess: createControlPanelIdentityAccessProvider(context.auth) } : {})
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "PUT" || request.method === "PATCH") {
    try {
      const actor = await requireControlPanelModuleManager(request, context, moduleId);
      const controlPanel = await controlPanelForRequest(request, context);
      const body = await readJsonBodyWithSchema(request, controlPanelSettingsUpdateRequestSchema);
      sendJson(response, await controlPanel.writeSettings(moduleId, {
        ...body,
        actor: actor.username || actor.displayName || actor.userId
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  return false;
}

async function controlPanelForRequest(
  request: IncomingMessage,
  context: ControlPanelRouteContext
): Promise<PlatformControlPanelService> {
  const session = await requireRouteSessionUser(request, context.auth);
  return context.controlPanel.forTenant(routeSessionTenantScope(session));
}

function requireGenericApprovalOperation(
  payload: Record<string, unknown> | undefined,
  operation: "create" | "decide"
): void {
  if (payload?.kind !== "action_training_label") return;
  throw new HttpRouteError(
    `Action training-label approvals cannot be ${operation === "create" ? "created" : "decided"} through the generic Control Panel route; use the governed Action training-label endpoint`,
    409
  );
}

async function findControlPanelApproval(
  controlPanel: PlatformControlPanelService,
  approvalId: string
): Promise<Awaited<ReturnType<NonNullable<PlatformControlPanelService["getApproval"]>>> | undefined> {
  if (controlPanel.getApproval) return controlPanel.getApproval(approvalId);
  let cursor: ControlPanelApprovalListQuery["cursor"];
  const seen = new Set<string>();
  do {
    const page = await controlPanel.approvals({ limit: 500, ...(cursor ? { cursor } : {}) });
    const approval = page.items.find((candidate) => candidate.approvalId === approvalId);
    if (approval) return approval;
    cursor = page.page.nextCursor ?? undefined;
    if (cursor) {
      const key = `${cursor.createdAt}:${cursor.approvalId}`;
      if (seen.has(key)) throw new HttpRouteError("Control Panel approval cursor did not advance", 503);
      seen.add(key);
    }
  } while (cursor);
  return undefined;
}

function readControlPanelApprovalListQuery(url: URL): ControlPanelApprovalListQuery {
  const projectId = url.searchParams.get("projectId")?.trim();
  if (url.searchParams.has("projectId") && (!projectId || !/^[a-zA-Z0-9_.:-]+$/.test(projectId))) {
    throw new HttpRouteError("invalid control panel approval project id", 400);
  }
  const rawLimit = url.searchParams.get("limit")?.trim();
  const rawStatus = url.searchParams.get("status")?.trim();
  const moduleId = url.searchParams.get("moduleId")?.trim();
  const cursorCreatedAt = url.searchParams.get("cursorCreatedAt")?.trim();
  const cursorApprovalId = url.searchParams.get("cursorApprovalId")?.trim();
  const limit = rawLimit ? Number(rawLimit) : undefined;
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 500)) {
    throw new HttpRouteError("control panel approval limit must be an integer between 1 and 500", 400);
  }
  const statuses: ControlPanelApprovalStatus[] = ["pending", "approved", "rejected"];
  if (rawStatus && !statuses.includes(rawStatus as ControlPanelApprovalStatus)) {
    throw new HttpRouteError("invalid control panel approval status", 400);
  }
  if (moduleId && !/^[a-zA-Z0-9_-]+$/.test(moduleId)) {
    throw new HttpRouteError("invalid control panel approval module id", 400);
  }
  if (Boolean(cursorCreatedAt) !== Boolean(cursorApprovalId)) {
    throw new HttpRouteError("control panel approval cursor requires cursorCreatedAt and cursorApprovalId", 400);
  }
  if (cursorCreatedAt && Number.isNaN(Date.parse(cursorCreatedAt))) {
    throw new HttpRouteError("invalid control panel approval cursor timestamp", 400);
  }
  return {
    ...(limit !== undefined ? { limit } : {}),
    ...(projectId ? { projectId } : {}),
    ...(rawStatus ? { status: rawStatus as ControlPanelApprovalStatus } : {}),
    ...(moduleId ? { moduleId } : {}),
    ...(cursorCreatedAt && cursorApprovalId ? {
      cursor: { createdAt: cursorCreatedAt, approvalId: cursorApprovalId }
    } : {})
  };
}

async function requireControlPanelReader(
  request: IncomingMessage,
  context: ControlPanelRouteContext
): Promise<PlatformAuthUser> {
  return requireRoutePermission(
    request,
    context.auth,
    PLATFORM_PERMISSION_PLATFORM_ADMIN,
    "Control panel reads require platform admin permission"
  );
}

async function requireControlPanelModuleReader(
  request: IncomingMessage,
  context: ControlPanelRouteContext,
  moduleId: string
): Promise<PlatformAuthUser> {
  const module = await controlPanelModule(context.controlPanel, moduleId);
  return requireRoutePermission(
    request,
    context.auth,
    module.readPermission ?? PLATFORM_PERMISSION_PLATFORM_ADMIN,
    `Control panel settings reads require ${module.readPermission ?? PLATFORM_PERMISSION_PLATFORM_ADMIN} permission`
  );
}

async function requireControlPanelModuleManager(
  request: IncomingMessage,
  context: ControlPanelRouteContext,
  moduleId: string
): Promise<PlatformAuthUser> {
  const module = await controlPanelModule(context.controlPanel, moduleId);
  return requireRoutePermission(
    request,
    context.auth,
    module.managePermission ?? PLATFORM_PERMISSION_PLATFORM_ADMIN,
    `Control panel settings require ${module.managePermission ?? PLATFORM_PERMISSION_PLATFORM_ADMIN} permission`
  );
}

async function controlPanelModule(
  controlPanel: PlatformControlPanelService,
  moduleId: string
): Promise<ControlPanelModuleDescriptor> {
  const modules = (await controlPanel.modules()).modules;
  const module = modules.find((item) => item.moduleId === moduleId);
  if (!module) throw new HttpRouteError(`Unknown control panel module: ${moduleId}`, 404);
  return module;
}
