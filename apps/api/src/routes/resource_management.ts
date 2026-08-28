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
  PLATFORM_PERMISSION_PROJECT_MANAGE,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import type { ResolvedPlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { projectManageAccessElevation } from "../platform/projects/platform_project_access_elevation.js";
import {
  buildResourceManagementSummary,
  resourceManagementSummaryForAccess
} from "../platform/resource-management/resource_management_summary.js";
import type { PlatformResourceManagementService } from "../platform/resource-management/platform_resource_management.js";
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
  defaultQueue: z.boolean().optional()
}) satisfies z.ZodType<ResourceManagementResourceQueueUpsertRequest>;

export async function handleResourceManagementRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ResourceManagementRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/resource-management")) return false;

  try {
    if (url.pathname === "/api/resource-management/summary" && request.method === "GET") {
      const projectAccess = await resourceManagementProjectAccess(request, context.auth);
      if (context.resourceManagement?.latestSummarySnapshot) {
        const snapshot = await context.resourceManagement.latestSummarySnapshot(projectAccess);
        if (snapshot) {
          sendJson(response, resourceManagementSummaryForAccess(snapshot.summary, projectAccess));
          return true;
        }
      }
      sendJson(response, await buildResourceManagementSummary({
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
      sendJson(response, await service.listAipUsage({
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
      sendJson(response, await requireResourceManagementService(context.resourceManagement)
        .recordAipUsage(body, session.user.userId, resourceManagementTenant(session)), 201);
      return true;
    }
    if (url.pathname === "/api/resource-management/usage" && request.method === "GET") {
      const session = await requireResourceManagementSession(request, context.auth);
      const tenant = resourceManagementTenant(session);
      sendJson(response, await requireResourceManagementService(context.resourceManagement).listUsageCost({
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
      sendJson(response, await requireResourceManagementService(context.resourceManagement)
        .recordUsage(body, session.user.userId, resourceManagementTenant(session)), 201);
      return true;
    }
    if (url.pathname === "/api/resource-management/budgets" && request.method === "GET") {
      const session = await requireResourceManagementSession(request, context.auth);
      sendJson(response, await requireResourceManagementService(context.resourceManagement)
        .listBudgets(resourceManagementTenant(session)));
      return true;
    }
    const budgetRoute = matchRoutePath(url, "/api/resource-management/budgets/:budgetId");
    if (budgetRoute && request.method === "PUT") {
      const session = await requireResourceManagementAdminSession(request, context.auth);
      const body = await readJsonBodyWithSchema(request, resourceManagementBudgetUpsertRequestSchema);
      sendJson(response, await requireResourceManagementService(context.resourceManagement)
        .upsertBudget({
          ...body,
          budgetId: budgetRoute.budgetId
        }, session.user.userId, resourceManagementTenant(session)));
      return true;
    }
    if (url.pathname === "/api/resource-management/anomaly-detectors" && request.method === "GET") {
      const session = await requireResourceManagementSession(request, context.auth);
      sendJson(response, await requireResourceManagementService(context.resourceManagement)
        .listAnomalyDetectors(resourceManagementTenant(session)));
      return true;
    }
    const anomalyDetectorRoute = matchRoutePath(url, "/api/resource-management/anomaly-detectors/:detectorId");
    if (anomalyDetectorRoute && request.method === "PUT") {
      const session = await requireResourceManagementAdminSession(request, context.auth);
      const body = await readJsonBodyWithSchema(request, resourceManagementAnomalyDetectorUpsertRequestSchema);
      sendJson(response, await requireResourceManagementService(context.resourceManagement)
        .upsertAnomalyDetector({
          ...body,
          detectorId: anomalyDetectorRoute.detectorId
        }, session.user.userId, resourceManagementTenant(session)));
      return true;
    }
    if (url.pathname === "/api/resource-management/resource-queues" && request.method === "GET") {
      const session = await requireResourceManagementSession(request, context.auth);
      sendJson(response, await requireResourceManagementService(context.resourceManagement)
        .listResourceQueues(resourceManagementTenant(session)));
      return true;
    }
    const resourceQueueRoute = matchRoutePath(url, "/api/resource-management/resource-queues/:queueId");
    if (resourceQueueRoute && request.method === "PUT") {
      const session = await requireResourceManagementAdminSession(request, context.auth);
      const body = await readJsonBodyWithSchema(request, resourceManagementResourceQueueUpsertRequestSchema);
      sendJson(response, await requireResourceManagementService(context.resourceManagement)
        .upsertResourceQueue({
          ...body,
          queueId: resourceQueueRoute.queueId
        }, session.user.userId, resourceManagementTenant(session)));
      return true;
    }
    throw new HttpRouteError("resource management route not found", 404);
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
}

type VerifiedResourceManagementSession = Awaited<ReturnType<NonNullable<PlatformAuthService["currentSession"]>>> & {
  user: NonNullable<Awaited<ReturnType<NonNullable<PlatformAuthService["currentSession"]>>>["user"]>;
};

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
    actorGroups: Array.from(new Set([...(session.principal?.groups ?? []), ...(session.user.groups ?? [])])),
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
