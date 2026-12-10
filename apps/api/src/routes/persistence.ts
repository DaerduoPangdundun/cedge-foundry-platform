import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../http/http.js";
import { readPlatformPersistenceScaleEvidenceStatus } from "../core/persistence/platform_persistence_scale_evidence.js";
import { platformPersistenceProjectionHealth } from "../core/persistence/platform_persistence_projection_health.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../platform/identity/platform_auth.js";
import { requireRoutePermission } from "./route_auth.js";
import { handlePersistenceDatasetKernelRoutes } from "./persistence/persistence_dataset_kernel_routes.js";
import { handlePersistenceMaterializationRoutes } from "./persistence/persistence_materialization_routes.js";
import type { PersistenceRouteContext } from "./persistence/persistence_route_common.js";

export async function handlePersistenceRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: PersistenceRouteContext
): Promise<boolean> {
  if (request.method === "GET" && url.pathname === "/api/runtime/persistence") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "persistence health requires platform admin permission"
    );
    const health = await context.persistence.ping();
    sendJson(response, health, health.ok ? 200 : 503);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/persistence/summary") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "persistence summary requires platform admin permission"
    );
    const summary = await context.persistence.summary();
    const scaleEvidence = await readPlatformPersistenceScaleEvidenceStatus({
      rootDir: process.env.PLATFORM_APP_ROOT,
      outputDir: context.scaleEvidenceOutputDir,
      snapshotOutputDir: context.scaleSnapshotOutputDir,
      generatedAt: summary.generatedAt,
      now: context.scaleEvidenceNow ?? summary.generatedAt
    });
    sendJson(response, {
      ...summary,
      scaleEvidence
    }, summary.ok ? 200 : 503);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/persistence/projections") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "persistence projection health requires platform admin permission"
    );
    const healthQuery = {
      namespace: optionalSearchParam(url, "namespace"),
      area: optionalSearchParam(url, "area"),
      stream: optionalSearchParam(url, "stream"),
      projectionId: optionalSearchParam(url, "projectionId"),
      limit: boundedLimit(url.searchParams.get("limit"), 200, 500)
    };
    const health = typeof context.persistence.projectionHealth === "function"
      ? await context.persistence.projectionHealth(healthQuery)
      : platformPersistenceProjectionHealth({
          generatedAt: new Date().toISOString(),
          status: context.persistence.status()
        });
    sendJson(response, health, health.ok ? 200 : 503);
    return true;
  }

  if (await handlePersistenceDatasetKernelRoutes(request, response, url, context)) return true;

  if (await handlePersistenceMaterializationRoutes(request, response, url, context)) return true;

  return false;
}

function optionalSearchParam(url: URL, name: string): string | undefined {
  return url.searchParams.get(name) || undefined;
}

function boundedLimit(raw: string | null, defaultLimit: number, maxLimit: number): number {
  if (raw === null || raw.trim() === "") return defaultLimit;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return defaultLimit;
  return Math.max(1, Math.min(Math.floor(parsed), maxLimit));
}
