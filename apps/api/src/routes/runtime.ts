import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  PlatformRuntimeResponse,
  RuntimeBusinessCapabilityValidationResponse,
  RuntimeCapabilitiesResponse,
  RuntimePluginsResponse,
  RuntimePresetsResponse
} from "#shared/runtime";
import { sendJson } from "../http/http.js";
import type { PlatformPluginRegistryStatus } from "../core/plugins/platform_plugin_registry.js";
import type { PlatformPluginRegistrySnapshot } from "../core/runtime/plugins/platform_runtime_plugins.js";
import type {
  PlatformRuntime,
  PlatformRuntimePresetSummary
} from "../core/runtime/platform_runtime_core.js";
import type { PlatformPluginDescriptor, PlatformPluginSummary } from "../core/plugins/platform_plugins.js";
import { buildRuntimePluginsResponse } from "../core/runtime/plugins/platform_runtime_plugin_summary.js";
import { validateRuntimeBusinessCapabilities } from "../core/runtime/validation/runtime_business_capability_validation.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { projectContextFiltersFromUrl } from "../platform/projects/access/project_context_filtering.js";
import { requireRoutePermission, requireRouteUser } from "./route_auth.js";
import { requireRouteProjectAccess } from "./access/route_project_access.js";

interface RuntimeRouteContext {
  runtime: PlatformRuntime;
  presets: PlatformRuntimePresetSummary[];
  plugins: PlatformPluginSummary[];
  pluginDescriptors: PlatformPluginDescriptor[];
  pluginRegistry: PlatformPluginRegistryStatus;
  pluginRegistrySnapshot?: () => Promise<PlatformPluginRegistrySnapshot>;
  auth?: PlatformAuthService;
  projects?: PlatformProjectService;
}

function shouldIncludeRuntimeCapabilityValidation(url: URL): boolean {
  const value = url.searchParams.get("includeValidation");
  return value === "true" || value === "1";
}

export async function handleRuntimeRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: RuntimeRouteContext
): Promise<boolean> {
  if (request.method === "GET" && url.pathname === "/api/runtime") {
    await requireRouteUser(request, context.auth);
    const body: PlatformRuntimeResponse = await context.runtime.metadata();
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/presets") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "runtime presets require platform admin permission"
    );
    const body: RuntimePresetsResponse = {
      ok: true,
      selectedPresetId: context.runtime.id,
      presets: context.presets
    };
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/plugins") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "runtime plugins require platform admin permission"
    );
    const snapshot = context.pluginRegistrySnapshot
      ? await context.pluginRegistrySnapshot()
      : {
          plugins: context.plugins,
          pluginDescriptors: context.pluginDescriptors,
          pluginRegistry: context.pluginRegistry
        };
    const body: RuntimePluginsResponse = buildRuntimePluginsResponse({
      runtime: context.runtime,
      ...snapshot
    });
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/capabilities") {
    const scope = projectContextFiltersFromUrl(url);
    const includeValidation = shouldIncludeRuntimeCapabilityValidation(url);
    const access = scope.projectId
      ? await requireRouteProjectAccess(request, {
          auth: context.auth,
          projects: context.projects,
          scope,
          mode: "read",
          area: "runtime capabilities"
        })
      : undefined;
    if (!scope.projectId && !includeValidation) {
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_PLATFORM_ADMIN,
        "platform runtime capabilities require platform admin permission"
      );
    }
    if (!scope.projectId && includeValidation) {
      await requireRouteProjectAccess(request, {
        auth: context.auth,
        projects: context.projects,
        scope,
        mode: "read",
        area: "runtime capabilities"
      });
    }
    const metadata = await context.runtime.metadata();
    const body: RuntimeCapabilitiesResponse = {
      ok: true,
      runtimeId: context.runtime.id,
      capabilities: context.runtime.capabilities.list(),
      businessCapabilities: metadata.businessCapabilities ?? []
    };
    if (includeValidation && access) {
      body.businessCapabilityValidation = await validateRuntimeBusinessCapabilities(context.runtime, metadata, {
        ...scope,
        ...access.accessOptions,
        ...(access.actor ? { actor: access.actor } : {}),
        ...(access.actorGroups ? { actorGroups: access.actorGroups } : {})
      });
    }
    sendJson(response, body);
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/business-capabilities/validation") {
    const access = await requireRouteProjectAccess(request, {
      auth: context.auth,
      projects: context.projects,
      scope: projectContextFiltersFromUrl(url),
      mode: "read",
      area: "runtime capability validation"
    });
    const metadata = await context.runtime.metadata();
    const validation = await validateRuntimeBusinessCapabilities(context.runtime, metadata, {
      ...projectContextFiltersFromUrl(url),
      ...access.accessOptions,
      ...(access.actor ? { actor: access.actor } : {}),
      ...(access.actorGroups ? { actorGroups: access.actorGroups } : {})
    });
    const body: RuntimeBusinessCapabilityValidationResponse = {
      ok: validation.ok,
      runtimeId: context.runtime.id,
      validation
    };
    sendJson(response, body, validation.ok ? 200 : 409);
    return true;
  }

  return false;
}
