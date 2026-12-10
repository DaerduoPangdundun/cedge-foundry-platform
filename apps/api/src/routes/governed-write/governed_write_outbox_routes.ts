import {bodylessMutationRequestSchema} from "../../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  ActionNotificationInboxResponse,
  WriteExecutionOutboxDrainRequest,
  WriteExecutionOutboxDrainResponse,
  WriteExecutionOutboxAlertListResponse,
  WriteExecutionOutboxListResponse,
  WriteExecutionOutboxRetryRequest,
  WriteExecutionOutboxRetryResponse,
  WriteExecutionRevertRequest,
  WriteExecutionRevertResponse
} from "#shared/actions";
import type {
  PlatformObjectSetPrincipal,
  PlatformProjectService,
  PlatformWriteExecutionService,
  PlatformWriteProposalService,
  PlatformIdentityService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import { actionNotificationInbox } from "../../actions/notifications/action_notification_inbox.js";
import {sendGovernedWriteJson as sendJson} from "./governed_write_public_json.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam } from "../../http/route_helpers.js";
import { requestPositiveIntegerSchema, requestRequiredTextSchema, requestStrictObject } from "../../http/request_schema.js";
import { routeObjectSetPrincipal } from "../access/route_object_set_principal.js";
import { requireRouteUser } from "../route_auth.js";
import { assertProjectResourcePermission } from "../../platform/projects/model/platform_project_model.js";
import {
  governedWriteProjectScope,
  requireGovernedActionExecutionAccess
} from "./governed_write_route_common.js";

export interface GovernedWriteOutboxRouteContext {
  actionReminders?: import("../../actions/notifications/action_reminder_service.js").ActionReminderService;
  proposals: PlatformWriteProposalService;
  executions: PlatformWriteExecutionService;
  auth?: PlatformAuthService;
  identity?: PlatformIdentityService;
  projects?: PlatformProjectService;
  persistence?: PlatformPersistenceService;
}

type GovernedWriteOutboxScope = Awaited<ReturnType<typeof governedWriteProjectScope>>;

const writeExecutionOutboxDrainRequestSchema = requestStrictObject({
  limit: requestPositiveIntegerSchema.max(1_000).optional(),
  force: z.boolean().optional()
}) satisfies z.ZodType<WriteExecutionOutboxDrainRequest>;
const writeExecutionOutboxRetryRequestSchema = requestStrictObject({
  reason: requestRequiredTextSchema,
  externalReviewConfirmed: z.boolean().optional()
}) satisfies z.ZodType<WriteExecutionOutboxRetryRequest>;
const writeExecutionRevertRequestSchema = requestStrictObject({
  attestation: z.literal("revert_as_current_principal").optional(),
  reason: requestRequiredTextSchema.optional()
}) satisfies z.ZodType<WriteExecutionRevertRequest>;

export interface GovernedWriteOutboxRouteDependencies {
  requireProposalActionResourceAccess(
    request: IncomingMessage,
    url: URL,
    scope: GovernedWriteOutboxScope,
    principal: PlatformObjectSetPrincipal,
    proposal: Awaited<ReturnType<PlatformWriteProposalService["get"]>>
  ): Promise<void>;
}

export async function handleGovernedWriteOutboxRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: GovernedWriteOutboxRouteContext,
  dependencies: GovernedWriteOutboxRouteDependencies
): Promise<boolean> {
  const { proposals, executions } = context;

  if (request.method === "GET" && url.pathname === "/api/proposals/execution-outbox") {
    await requireRouteUser(request, context.auth);
    const scope = await governedWriteProjectScope(request, url, context, "read");
    const limit = readPositiveIntegerQueryParam(url, "limit", 20);
    const body: WriteExecutionOutboxListResponse = {
      ok: true,
      kind: "write_execution_outbox",
      generatedAt: new Date().toISOString(),
      outbox: executions.listOutbox ? await executions.listOutbox(limit, scope) : []
    };
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/proposals/execution-outbox/alerts") {
    await requireRouteUser(request, context.auth);
    const scope = await governedWriteProjectScope(request, url, context, "read");
    const limit = readPositiveIntegerQueryParam(url, "limit", 20);
    const body: WriteExecutionOutboxAlertListResponse = {
      ok: true,
      kind: "write_execution_outbox_alerts",
      generatedAt: new Date().toISOString(),
      alerts: executions.listOutboxAlerts ? await executions.listOutboxAlerts(limit, scope) : []
    };
    sendJson(response, body);
    return true;
  }

  const reminderAck = matchRoutePath(url, "/api/proposals/reminders/:reminderId/acknowledge");
  if ((request.method === "GET" && url.pathname === "/api/proposals/reminders") || (request.method === "POST" && reminderAck)) {
    await requireRouteUser(request, context.auth);
    const scope = await governedWriteProjectScope(request, url, context, "read");
    const principal = await routeObjectSetPrincipal(request, url, context);
    if (!scope.organizationId || !scope.spaceId || !scope.projectId || !context.actionReminders) throw new HttpRouteError("Project reminder service unavailable", 503);
    const tenant = {organizationId: scope.organizationId, spaceId: scope.spaceId, projectId: scope.projectId};
    if (reminderAck && request.method === "POST") await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    sendJson(response, reminderAck ? await context.actionReminders.acknowledge(tenant, principal, reminderAck.reminderId)
      : await context.actionReminders.list(tenant, principal, url.searchParams.get("cursor") ?? undefined));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/proposals/notifications") {
    await requireRouteUser(request, context.auth);
    const scope = await governedWriteProjectScope(request, url, context, "read");
    const principal = await routeObjectSetPrincipal(request, url, context);
    const limit = readPositiveIntegerQueryParam(url, "limit", 20, 100);
    const cursor = url.searchParams.get("cursor") ?? undefined;
    const body: ActionNotificationInboxResponse = executions.listNotifications
      ? await executions.listNotifications(limit, principal, cursor, scope)
      : {
          ok: true,
          kind: "action_notification_inbox",
          generatedAt: new Date().toISOString(),
          notifications: actionNotificationInbox(
            executions.listOutbox ? await executions.listOutbox(100, scope) : [],
            principal,
            limit
          ),
          page: { limit, nextCursor: null }
        };
    sendJson(response, body);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/proposals/execution-outbox/drain") {
    await requireRouteUser(request, context.auth);
    const scope = await governedWriteProjectScope(request, url, context, "write");
    const body = await readJsonBodyWithSchema(request, writeExecutionOutboxDrainRequestSchema);
    const responseBody: WriteExecutionOutboxDrainResponse = executions.drainOutbox
      ? await executions.drainOutbox(body, scope, context.auth?.resolveObjectSecurityPrincipal
        ? {
            resolvePrincipal: (principalId, executionScope) =>
              currentGovernedWriteExecutionPrincipal(context, principalId, executionScope)
          }
        : undefined)
      : {
          ok: true,
          kind: "write_execution_outbox_drain",
          drainedAt: new Date().toISOString(),
          summary: {
            requested: 0,
            processed: 0,
            rescheduled: 0,
            executed: 0,
            failed: 0,
            skipped: 0,
            realWriteEnabled: false,
            executorAttached: false
          },
          outbox: []
        };
    sendJson(response, responseBody);
    return true;
  }

  const outboxRetryRoute = matchRoutePath(url, "/api/proposals/execution-outbox/:outboxId/retry");
  if (request.method === "POST" && outboxRetryRoute) {
    await requireRouteUser(request, context.auth);
    const scope = await governedWriteProjectScope(request, url, context, "write");
    const body = await readJsonBodyWithSchema(request, writeExecutionOutboxRetryRequestSchema);
    if (!executions.retryOutbox) {
      sendJson(response, { error: "write execution outbox retry is not available" }, 501);
      return true;
    }
    const responseBody: WriteExecutionOutboxRetryResponse = await executions.retryOutbox(outboxRetryRoute.outboxId, body, scope);
    sendJson(response, responseBody);
    return true;
  }

  const outboxRevertRoute = matchRoutePath(url, "/api/proposals/execution-outbox/:outboxId/revert");
  if (request.method === "POST" && outboxRevertRoute) {
    await requireRouteUser(request, context.auth);
    const scope = await governedWriteProjectScope(request, url, context, "write");
    const body = await readJsonBodyWithSchema(request, writeExecutionRevertRequestSchema);
    if (!executions.revertOutbox || !executions.getOutbox) {
      sendJson(response, { error: "Action revert is not available" }, 501);
      return true;
    }
    const outbox = await executions.getOutbox(outboxRevertRoute.outboxId, scope);
    if (!outbox) throw new HttpRouteError(`write execution outbox '${outboxRevertRoute.outboxId}' was not found`, 404);
    const proposal = await proposals.get(outbox.proposalId, scope);
    const principal = await routeObjectSetPrincipal(request, url, context);
    await dependencies.requireProposalActionResourceAccess(request, url, scope, principal, proposal);
    await requireGovernedActionExecutionAccess({
      projectId: scope.projectId ?? proposal.projectId,
      actionTypeId: proposal.actionTypeId ?? proposal.operation,
      principal,
      persistence: context.persistence,
      tenant: scope
    });
    const responseBody: WriteExecutionRevertResponse = await executions.revertOutbox(
      outboxRevertRoute.outboxId,
      body,
      scope
    );
    sendJson(response, responseBody);
    return true;
  }

  return false;
}

export async function currentGovernedWriteExecutionPrincipal(
  context: GovernedWriteOutboxRouteContext,
  principalId: string,
  scope: {
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    organizationId?: string;
    spaceId?: string;
  }
): Promise<PlatformObjectSetPrincipal | null> {
  const principal = await context.auth!.resolveObjectSecurityPrincipal!(principalId, scope);
  if (!principal) return null;
  const resolvedId = principal.id?.trim();
  if (!resolvedId || resolvedId.toLowerCase() !== principalId.trim().toLowerCase()) return null;
  if (principal.permissions?.some((permission) => permission.toLowerCase() === "platform.admin")) {
    return principal;
  }
  const projectId = scope.projectId?.trim();
  if (!projectId || !context.projects) {
    throw new HttpRouteError("Current governed-write requester project authorization is unavailable", 503);
  }
  const response = await context.projects.getProject(projectId, {
    actor: resolvedId,
    actorGroups: principal.groups,
    organizationId: scope.organizationId,
    spaceId: scope.spaceId
  });
  if (!response.project) {
    throw new HttpRouteError("Current governed-write requester no longer has project access", 403);
  }
  assertProjectResourcePermission(response.project, {
    actor: resolvedId,
    groups: principal.groups
  }, "update");
  return principal;
}
