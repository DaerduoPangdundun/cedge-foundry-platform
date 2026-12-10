import type { IncomingMessage } from "node:http";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformMaterializationWorkerService } from "../../core/persistence/platform_materialization_worker.js";
import {
  HttpRouteError
} from "../../http/route_helpers.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService,
  type PlatformAuthUser
} from "../../platform/identity/platform_auth.js";
import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  requireRouteSessionPermission,
  routeSessionTenantScope
} from "../route_auth.js";

export interface PersistenceRouteContext {
  persistence: PlatformPersistenceService;
  materializationWorker?: PlatformMaterializationWorkerService;
  materializationNamespace?: string;
  auth?: PlatformAuthService;
  scaleEvidenceOutputDir?: string;
  scaleSnapshotOutputDir?: string;
  scaleEvidenceNow?: string;
}

export async function requirePersistenceAdminContext(
  request: IncomingMessage,
  context: PersistenceRouteContext,
  message: string
): Promise<{ user: PlatformAuthUser; tenant: ResolvedPlatformTenantScope }> {
  const session = await requireRouteSessionPermission(
    request,
    context.auth,
    PLATFORM_PERMISSION_PLATFORM_ADMIN,
    message
  );
  return {
    user: session.user,
    tenant: routeSessionTenantScope(session)
  };
}

export function objectBody(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new HttpRouteError("request body must be an object", 400);
  }
  return input as Record<string, unknown>;
}

export function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function requiredText(value: unknown, message: string): string {
  const text = optionalText(value);
  if (!text) throw new HttpRouteError(message, 400);
  return text;
}

export function requiredStringList(value: unknown, name: string): string[] {
  if (!Array.isArray(value)) {
    throw new HttpRouteError(`${name} must be a non-empty array of strings`, 400);
  }
  const parsed = value.map((item) => requiredText(item, `${name} entries must be non-empty strings`));
  if (!parsed.length) {
    throw new HttpRouteError(`${name} must be a non-empty array of strings`, 400);
  }
  return parsed;
}

export function enumValue<T extends string>(
  value: unknown,
  values: readonly T[],
  message: string,
  defaultValue?: T
): T {
  if (value === undefined || value === null || value === "") {
    if (defaultValue !== undefined) return defaultValue;
    throw new HttpRouteError(message, 400);
  }
  if (typeof value !== "string" || !values.includes(value as T)) {
    throw new HttpRouteError(message, 400);
  }
  return value as T;
}

export function optionalBoundedLimit(value: unknown, defaultLimit: number, maxLimit: number): number {
  if (value === undefined || value === null || value === "") return defaultLimit;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return defaultLimit;
  return Math.max(1, Math.min(Math.floor(parsed), maxLimit));
}
