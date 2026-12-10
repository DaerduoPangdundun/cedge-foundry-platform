import type { IncomingMessage } from "node:http";
import type { PlatformMemoryService } from "../../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import type {
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { requireRouteSessionPermission, routeSessionTenantScope } from "../route_auth.js";

export interface MemoryRouteContext {
  memory: PlatformMemoryService;
  auth?: PlatformAuthService;
  projects?: PlatformProjectService;
}

export async function requireMemoryAdmin(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined,
  operation: string
) {
  return requireRouteSessionPermission(
    request,
    auth,
    PLATFORM_PERMISSION_PLATFORM_ADMIN,
    `memory ${operation} requires platform admin permission`
  );
}

export function memoryTenant(session: Awaited<ReturnType<typeof requireMemoryAdmin>>) {
  return routeSessionTenantScope(session);
}
