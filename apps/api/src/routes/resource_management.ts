import {createRouteAipModelAccess} from "../http/route_aip_model_access.js";
import {resourceManagementProjectionDigest} from "../platform/resource-management/resource_management_project_projection.js";
import {resourceManagementLegacyProjectResponse} from "../platform/resource-management/resource_management_legacy_projection.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  ResourceManagementAnomalyDetectorUpsertRequest,
  ResourceManagementAipUsageRecordRequest,
  ResourceManagementBudgetUpsertRequest,
  ResourceManagementUsageMetricKind,
  ResourceManagementUsageRecordRequest,
  ResourceManagementResourceQueueUpsertRequest
} from "#shared/resource-management";
import { sendJson } from "../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam, sendRouteError } from "../http/route_helpers.js";
import { requestFiniteNumberSchema, requestIdSchema, requestIsoTimestampSchema, requestNonNegativeIntegerSchema, requestRequiredTextSchema, requestStrictObject } from "../http/request_schema.js";
import type { PlatformAipControlService } from "../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  PLATFORM_PERMISSION_PROJECT_MANAGE,
  type PlatformAuthRouteSession,
  type PlatformAuthService,
  type PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import type { ResolvedPlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { projectManageAccessElevation } from "../platform/projects/access/platform_project_access_elevation.js";
import {
  buildResourceManagementSummary,
  resourceManagementSummaryForAccess
} from "../platform/resource-management/resource_management_summary.js";
import type { PlatformResourceManagementService } from "../platform/resource-management/platform_resource_management.js";
import { resourceQueuePriorityBranchesSchema } from "../platform/resource-management/resource_management_queue_bindings.js";
import {
  requireRouteSessionUser,
  routeSessionTenantScope,
  sessionHasPlatformPermission
} from "./route_auth.js";

interface ResourceManagementRouteContext {
  aipControl?: PlatformAipControlService;
  auth?: PlatformAuthService;
  projects: PlatformProjectService;
  resourceManagement?: PlatformResourceManagementService;
}

const resourceManagementAipUsageRecordRequestSchema = requestStrictObject({
  usageId: requestIdSchema.optional(),
  recordedAt: requestIsoTimestampSchema.optional(),
  projectId: requestIdSchema,
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  userId: requestIdSchema.optional(),
  modelId: requestIdSchema,
  model: requestRequiredTextSchema.optional(),
  provider: requestIdSchema.optional(),
  requestCount: requestNonNegativeIntegerSchema.optional(),
  promptTokens: requestNonNegativeIntegerSchema.optional(),
  completionTokens: requestNonNegativeIntegerSchema.optional(),
  totalTokens: requestNonNegativeIntegerSchema.optional(),
  rateLimitHits: requestNonNegativeIntegerSchema.optional()
}) satisfies z.ZodType<ResourceManagementAipUsageRecordRequest>;
const resourceManagementUsageRecordRequestSchema = requestStrictObject({
  usageId: requestIdSchema.optional(),
  recordedAt: requestIsoTimestampSchema.optional(),
  usageDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).optional(),
  metric: z.enum(["compute_seconds", "storage_gb_months", "ontology_gb_months", "spend"]),
  quantity: requestFiniteNumberSchema.nonnegative(),
  unit: requestRequiredTextSchema.max(160).optional(),
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  usageAccountId: requestIdSchema.optional(),
  ontologyId: requestIdSchema.optional(),
  sourceId: requestIdSchema.optional(),
  userId: requestIdSchema.optional(),
  costUsd: requestFiniteNumberSchema.nonnegative().optional(),
  billingCategory: requestRequiredTextSchema.max(160).optional(),
  finishedAt: requestIsoTimestampSchema.optional(),
  description: requestRequiredTextSchema.optional()
}) satisfies z.ZodType<ResourceManagementUsageRecordRequest>;
const resourceManagementBudgetScopeSchema = requestStrictObject({
  kind: z.enum(["enrollment", "usage_account", "project", "resource"]),
  id: requestIdSchema.optional(),
  label: requestRequiredTextSchema.max(512).optional()
});
const resourceManagementBudgetUpsertRequestSchema = requestStrictObject({
  budgetId: requestIdSchema.optional(),
  name: requestRequiredTextSchema.max(512),
  scope: resourceManagementBudgetScopeSchema,
  frequency: z.enum(["monthly", "quarterly", "yearly", "non_recurring"]),
  periodStart: requestIsoTimestampSchema,
  periodEnd: requestIsoTimestampSchema.optional(),
  amount: requestFiniteNumberSchema.nonnegative(),
  currency: z.string().trim().regex(/^[A-Z]{3}$/u).optional(),
  thresholds: z.array(requestStrictObject({
    percent: requestFiniteNumberSchema.min(0).max(100),
    subscriberIds: z.array(requestIdSchema).max(1_000).optional()
  })).max(100).optional(),
  subscribers: z.array(requestIdSchema).max(1_000).optional(),
  description: requestRequiredTextSchema.optional()
}) satisfies z.ZodType<ResourceManagementBudgetUpsertRequest>;
const resourceManagementAnomalyDetectorUpsertRequestSchema = requestStrictObject({
  detectorId: requestIdSchema.optional(),
  name: requestRequiredTextSchema.max(512),
  scope: requestStrictObject({
    kind: z.enum(["enrollment", "usage_account"]),
    id: requestIdSchema.optional(),
    label: requestRequiredTextSchema.max(512).optional()
  }),
  strategy: z.enum(["moving_average_deviation", "zero_usage"]),
  status: z.enum(["active", "paused"]).optional(),
  subscribers: z.array(requestIdSchema).max(1_000).optional(),
  thresholdPercent: requestFiniteNumberSchema.min(0).max(100).optional(),
  windowDays: requestNonNegativeIntegerSchema.max(3_650).optional(),
  zeroUsageHours: requestNonNegativeIntegerSchema.max(87_600).optional(),
  recentAnomalyCount: requestNonNegativeIntegerSchema.optional(),
  lastAnomalyAt: requestIsoTimestampSchema.optional()
}) satisfies z.ZodType<ResourceManagementAnomalyDetectorUpsertRequest>;
const resourceManagementResourceQueueUpsertRequestSchema = requestStrictObject({
  queueId: requestIdSchema.optional(),
  name: requestRequiredTextSchema.max(512),
  type: z.enum(["vcpu", "vgpu"]),
  computeGroup: requestIdSchema.optional(),
  limit: requestNonNegativeIntegerSchema.optional(),
  used: requestNonNegativeIntegerSchema.optional(),
  queued: requestNonNegativeIntegerSchema.optional(),
  projectIds: z.array(requestIdSchema).max(10_000).optional(),
  priorityBranches: resourceQueuePriorityBranchesSchema,
  defaultQueue: z.boolean().optional()
}) satisfies z.ZodType<ResourceManagementResourceQueueUpsertRequest>;

export async function handleResourceManagementRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ResourceManagementRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/resource-management")) return false;

  let readConsumer: ReturnType<typeof createRouteAipModelAccess> | undefined;
  try {
    if (request.method === "GET") {
      const session = await requireResourceManagementSession(request, context.auth);
      readConsumer = createRouteAipModelAccess(request, context.auth!, session);
      const projectId = queryText(url, "projectId");
      if (projectId) {
        const native = requireResourceManagementService(context.resourceManagement);
        const input = {...resourceManagementTenant(session), projectId, consumer: readConsumer};
        if (url.pathname === "/api/resource-management/resource-queues" && native.readProjectQueueProjection) {
          await sendResourceManagementJson(request, response, context, readConsumer, await native.readProjectQueueProjection(input));
          return true;
        }
        if (!native.readProjectProjection) throw new HttpRouteError("project resource management projection is unavailable", 503);
        const projection = await native.readProjectProjection(input);
        const body = resourceManagementLegacyProjectResponse(projection, url);
        const fresh = await native.readProjectProjection(input);
        if (resourceManagementProjectionDigest(projection) !== resourceManagementProjectionDigest(fresh)) throw new HttpRouteError("project resource management changed during read", 409);
        await sendResourceManagementJson(request, response, context, readConsumer, body); return true;
      }
      if (!sessionHasPlatformPermission(session, PLATFORM_PERMISSION_PLATFORM_ADMIN)) throw new HttpRouteError("platform.admin is required for tenant resource-management reads", 403);
    }
    if (url.pathname === "/api/resource-management/summary" && request.method === "GET") {
      const projectAccess = await resourceManagementProjectAccess(request, context.auth);
      if (context.resourceManagement?.latestSummarySnapshot) {
        const snapshot = await context.resourceManagement.latestSummarySnapshot(projectAccess);
        if (snapshot) {
          await sendResourceManagementJson(request, response, context, readConsumer, resourceManagementSummaryForAccess(snapshot.summary, projectAccess));
          return true;
        }
      }
      await sendResourceManagementJson(request, response, context, readConsumer, await buildResourceManagementSummary({
        projects: context.projects,
        aipControl: context.aipControl,
        projectAccess,
        resourceManagement: context.resourceManagement
      }));
      return true;
    }
    if (url.pathname === "/api/resource-management/aip-usage" && request.method === "GET") {
      const session = await requireResourceManagementSession(request, context.auth);
      const tenant = resourceManagementTenant(session);
      const service = requireResourceManagementService(context.resourceManagement);
      await sendResourceManagementJson(request, response, context, readConsumer, await service.listAipUsage({
        ...tenant,
        limit: readPositiveIntegerQueryParam(url, "limit", 200),
        ...(queryText(url, "projectId") ? { projectId: queryText(url, "projectId") } : {}),
        ...(queryText(url, "resourceId") ? { resourceId: queryText(url, "resourceId") } : {}),
        ...(queryText(url, "modelId") ? { modelId: queryText(url, "modelId") } : {}),
        ...(queryText(url, "userId") ? { userId: queryText(url, "userId") } : {})
      }));
      return true;
    }
    if (url.pathname === "/api/resource-management/aip-usage" && request.method === "POST") {
      const session = await requireResourceManagementAdminSession(request, context.auth);
      const body = await readJsonBodyWithSchema(request, resourceManagementAipUsageRecordRequestSchema);
      await sendResourceManagementJson(request, response, context, readConsumer, await requireResourceManagementService(context.resourceManagement)
        .recordAipUsage(body, session.user.userId, resourceManagementTenant(session)), 201);
      return true;
    }
    if (url.pathname === "/api/resource-management/usage" && request.method === "GET") {
      const session = await requireResourceManagementSession(request, context.auth);
      const tenant = resourceManagementTenant(session);
      await sendResourceManagementJson(request, response, context, readConsumer, await requireResourceManagementService(context.resourceManagement).listUsageCost({
        ...tenant,
        limit: readPositiveIntegerQueryParam(url, "limit", 200),
        ...(usageMetricQuery(url) ? { metric: usageMetricQuery(url) } : {}),
        ...(queryText(url, "projectId") ? { projectId: queryText(url, "projectId") } : {}),
        ...(queryText(url, "resourceId") ? { resourceId: queryText(url, "resourceId") } : {}),
        ...(queryText(url, "usageAccountId") ? { usageAccountId: queryText(url, "usageAccountId") } : {})
      }));
      return true;
    }
    if (url.pathname === "/api/resource-management/usage" && request.method === "POST") {
      const session = await requireResourceManagementAdminSession(request, context.auth);
      const body = await readJsonBodyWithSchema(request, resourceManagementUsageRecordRequestSchema);
      await sendResourceManagementJson(request, response, context, readConsumer, await requireResourceManagementService(context.resourceManagement)
        .recordUsage(body, session.user.userId, resourceManagementTenant(session)), 201);
      return true;
    }
    if (url.pathname === "/api/resource-management/budgets" && request.method === "GET") {
      const session = await requireResourceManagementSession(request, context.auth);
      await sendResourceManagementJson(request, response, context, readConsumer, await requireResourceManagementService(context.resourceManagement)
        .listBudgets(resourceManagementTenant(session)));
      return true;
    }
    const budgetRoute = matchRoutePath(url, "/api/resource-management/budgets/:budgetId");
    if (budgetRoute && request.method === "PUT") {
      const session = await requireResourceManagementAdminSession(request, context.auth);
      const body = await readJsonBodyWithSchema(request, resourceManagementBudgetUpsertRequestSchema);
      await sendResourceManagementJson(request, response, context, readConsumer, await requireResourceManagementService(context.resourceManagement)
        .upsertBudget({
          ...body,
          budgetId: budgetRoute.budgetId
        }, session.user.userId, resourceManagementTenant(session)));
      return true;
    }
    if (url.pathname === "/api/resource-management/anomaly-detectors" && request.method === "GET") {
      const session = await requireResourceManagementSession(request, context.auth);
      await sendResourceManagementJson(request, response, context, readConsumer, await requireResourceManagementService(context.resourceManagement)
        .listAnomalyDetectors(resourceManagementTenant(session)));
      return true;
    }
    const anomalyDetectorRoute = matchRoutePath(url, "/api/resource-management/anomaly-detectors/:detectorId");
    if (anomalyDetectorRoute && request.method === "PUT") {
      const session = await requireResourceManagementAdminSession(request, context.auth);
      const body = await readJsonBodyWithSchema(request, resourceManagementAnomalyDetectorUpsertRequestSchema);
      await sendResourceManagementJson(request, response, context, readConsumer, await requireResourceManagementService(context.resourceManagement)
        .upsertAnomalyDetector({
          ...body,
          detectorId: anomalyDetectorRoute.detectorId
        }, session.user.userId, resourceManagementTenant(session)));
      return true;
    }
    if (url.pathname === "/api/resource-management/resource-queues" && request.method === "GET") {
      const session = await requireResourceManagementSession(request, context.auth);
      await sendResourceManagementJson(request, response, context, readConsumer, await requireResourceManagementService(context.resourceManagement)
        .listResourceQueues(resourceManagementTenant(session)));
      return true;
    }
    const resourceQueueRoute = matchRoutePath(url, "/api/resource-management/resource-queues/:queueId");
    if (resourceQueueRoute && request.method === "PUT") {
      const session = await requireResourceManagementSession(request, context.auth);
      const permissionError = "platform.admin is required for resource queue writes";
      if (!sessionHasPlatformPermission(session, PLATFORM_PERMISSION_PLATFORM_ADMIN)) throw new HttpRouteError(permissionError, 403);
      const body = await readJsonBodyWithSchema(request, resourceManagementResourceQueueUpsertRequestSchema);
      const tenant = resourceManagementTenant(session);
      const consumer = createRouteAipModelAccess(request, context.auth!, session);
      const principal = await consumer.resolvePrincipal(session.user.userId, tenant);
      if (!principal?.permissions?.includes(PLATFORM_PERMISSION_PLATFORM_ADMIN)) throw new HttpRouteError(permissionError, 403);
      await sendResourceManagementJson(request, response, context, readConsumer, await requireResourceManagementService(context.resourceManagement)
        .upsertResourceQueue({
          ...body,
          queueId: resourceQueueRoute.queueId
        }, session.user.userId, tenant));
      return true;
    }
    throw new HttpRouteError("resource management route not found", 404);
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
}

type VerifiedResourceManagementSession = PlatformAuthRouteSession & { user: PlatformAuthUser };

async function requireResourceManagementSession(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined
): Promise<VerifiedResourceManagementSession> {
  return requireRouteSessionUser(request, auth);
}

async function requireResourceManagementAdminSession(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined
): Promise<VerifiedResourceManagementSession> {
  const session = await requireResourceManagementSession(request, auth);
  if (!sessionHasPlatformPermission(session, PLATFORM_PERMISSION_PROJECT_MANAGE)) {
    throw new HttpRouteError("project.manage permission is required", 403);
  }
  return session;
}

async function resourceManagementProjectAccess(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined
): Promise<PlatformProjectAccessOptions> {
  const session = await requireResourceManagementSession(request, auth);
  const tenant = resourceManagementTenant(session);
  return {
    ...tenant,
    actor: session.user.userId,
    actorGroups: session.principal?.groups ?? [],
    actorPermissions: session.principal?.permissions ?? [],
    actorMarkingIds: session.principal?.markingIds ?? [],
    ...(sessionHasPlatformPermission(session, PLATFORM_PERMISSION_PROJECT_MANAGE)
      ? projectManageAccessElevation(session.user.userId)
      : {})
  };
}

function resourceManagementTenant(session: VerifiedResourceManagementSession): ResolvedPlatformTenantScope {
  return routeSessionTenantScope(session);
}

function requireResourceManagementService(
  service: PlatformResourceManagementService | undefined
): PlatformResourceManagementService {
  if (!service) throw new HttpRouteError("resource management backend is not available", 501);
  return service;
}

function queryText(url: URL, name: string): string | undefined {
  const value = url.searchParams.get(name);
  return value?.trim() || undefined;
}

function usageMetricQuery(url: URL): ResourceManagementUsageMetricKind | undefined {
  const value = queryText(url, "metric");
  if (
    value === "compute_seconds"
    || value === "storage_gb_months"
    || value === "ontology_gb_months"
    || value === "spend"
  ) {
    return value;
  }
  return undefined;
}

async function sendResourceManagementJson(request: IncomingMessage, response: ServerResponse, context: ResourceManagementRouteContext, consumer: ReturnType<typeof createRouteAipModelAccess> | undefined, body: unknown, status?: number): Promise<void> {
  if (request.method === "GET" && !new URL(request.url ?? "/", "http://localhost").searchParams.get("projectId")) {
    if (!consumer) throw new HttpRouteError("authentication required", 401);
    const principal = await consumer.resolvePrincipal(consumer.actorId, {organizationId: consumer.organizationId, spaceId: consumer.spaceId});
    if (!principal?.permissions?.includes(PLATFORM_PERMISSION_PLATFORM_ADMIN)) throw new HttpRouteError("platform.admin is required for tenant resource-management reads", 403);
  }
  sendJson(response, body, status);
}
