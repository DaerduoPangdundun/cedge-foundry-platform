import {bodylessMutationRequestSchema} from "../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { sendJson } from "../http/http.js";
import { HttpRouteError, readJsonBodyWithSchema } from "../http/route_helpers.js";
import { requestPositiveIntegerSchema, requestStrictObject } from "../http/request_schema.js";
import type { PlatformProjectionScheduler } from "../core/persistence/platform_projection_scheduler.js";
import type { PlatformProjectionWorkerService } from "../core/persistence/platform_projection_workers.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import { requireRoutePermission } from "./route_auth.js";

interface ProjectionRouteContext {
  projections: PlatformProjectionWorkerService;
  scheduler?: PlatformProjectionScheduler;
  auth?: PlatformAuthService;
}

interface ProjectionDrainRequest {
  maxBatchesPerWorker?: number;
}

const projectionDrainRequestSchema = requestStrictObject({
  maxBatchesPerWorker: requestPositiveIntegerSchema.max(10_000).optional()
}) satisfies z.ZodType<ProjectionDrainRequest>;

export async function handleProjectionRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ProjectionRouteContext
): Promise<boolean> {
  if (request.method === "GET" && url.pathname === "/api/runtime/projections") {
    await requireProjectionAdmin(request, context.auth, "projection worker listing requires platform admin permission");
    sendJson(response, {
      ok: true,
      kind: "platform_projection_workers",
      generatedAt: new Date().toISOString(),
      workers: context.projections.listWorkers()
    });
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/runtime/projections/drain") {
    await requireProjectionAdmin(request, context.auth, "projection worker drain requires platform admin permission");
    const body = await readJsonBodyWithSchema(request, projectionDrainRequestSchema);
    const maxBatchesPerWorker = numericOption(body.maxBatchesPerWorker);
    sendJson(response, await context.projections.drain(
      maxBatchesPerWorker === undefined ? {} : { maxBatchesPerWorker }
    ));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/projections/scheduler") {
    await requireProjectionAdmin(request, context.auth, "projection scheduler status requires platform admin permission");
    const scheduler = requireProjectionScheduler(context);
    sendJson(response, {
      ok: true,
      kind: "platform_projection_scheduler",
      generatedAt: new Date().toISOString(),
      scheduler: scheduler.status()
    });
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/runtime/projections/scheduler/start") {
    await requireProjectionAdmin(request, context.auth, "projection scheduler start requires platform admin permission");
    const scheduler = requireProjectionScheduler(context);
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    scheduler.start();
    sendJson(response, {
      ok: true,
      kind: "platform_projection_scheduler",
      generatedAt: new Date().toISOString(),
      scheduler: scheduler.status()
    });
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/runtime/projections/scheduler/stop") {
    await requireProjectionAdmin(request, context.auth, "projection scheduler stop requires platform admin permission");
    const scheduler = requireProjectionScheduler(context);
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    scheduler.stop();
    sendJson(response, {
      ok: true,
      kind: "platform_projection_scheduler",
      generatedAt: new Date().toISOString(),
      scheduler: scheduler.status()
    });
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/runtime/projections/scheduler/run") {
    await requireProjectionAdmin(request, context.auth, "projection scheduler run requires platform admin permission");
    const scheduler = requireProjectionScheduler(context);
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    sendJson(response, {
      ok: true,
      kind: "platform_projection_scheduler_run",
      generatedAt: new Date().toISOString(),
      result: await scheduler.runOnce(),
      scheduler: scheduler.status()
    });
    return true;
  }

  const runMatch = url.pathname.match(/^\/api\/runtime\/projections\/([^/]+)\/run$/);
  if (request.method === "POST" && runMatch) {
    await requireProjectionAdmin(request, context.auth, "projection worker run requires platform admin permission");
    const workerId = decodeURIComponent(runMatch[1] ?? "");
    sendJson(response, await context.projections.runWorker(workerId));
    return true;
  }

  return false;
}

function requireProjectionScheduler(context: ProjectionRouteContext): PlatformProjectionScheduler {
  if (!context.scheduler) {
    throw new HttpRouteError("projection scheduler is not available", 404);
  }
  return context.scheduler;
}

async function requireProjectionAdmin(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined,
  message: string
): Promise<void> {
  await requireRoutePermission(request, auth, PLATFORM_PERMISSION_PLATFORM_ADMIN, message);
}

function numericOption(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
