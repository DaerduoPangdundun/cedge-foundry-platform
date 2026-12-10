import { activeRuntimePluginDescriptors, resolveRuntimePluginContext, runtimePluginRouteContributionEnabled } from "../core/runtime/composition/platform_runtime_composition.js";
import { runtimeCapabilityService } from "../core/runtime/runtime_capabilities.js";
import { runtimePluginOperationLifecycle } from "../core/runtime/plugins/platform_runtime_plugin_operations.js";
import { handleAuthRoutes } from "../routes/auth.js";
import { handleSupportRoutes } from "../routes/support.js";
import { createPlatformSupportService } from "../platform/support/platform_support_service.js";
import { createPlatformMobilePushService } from "../platform/mobile/platform_mobile_push_service.js";
import { createPlatformSecretStore } from "../platform/secrets/platform_secret_store.js";
import { handleMobilePushRoutes } from "../routes/mobile_push.js";
import { createPlatformMobileUploadService } from "../platform/mobile/platform_mobile_upload_service.js";
import { createPlatformBlobStore } from "../core/persistence/platform_blob_store.js";
import {
  platformBlobBackendConfig,
  platformBlobObjectStoreConfig,
  platformMobileWorkspaceProvisioningConfig
} from "../core/runtime/runtime_env.js";
import { handleMobileUploadRoutes } from "../routes/mobile_upload.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import { bindPlatformCoreOperationAuth } from "../presets/core/platform_core_runtime_operation_auth.js";
import { createPlatformMobileMutationService } from "../platform/mobile/platform_mobile_mutation_service.js";
import { handleMobileMutationRoutes } from "../routes/mobile_mutations.js";
import { createPlatformMobileWorkspaceProvisioningService } from "../platform/mobile/platform_mobile_workspace_provisioning_service.js";
import { handleMobileWorkspaceProvisioningRoutes } from "../routes/mobile_workspace_provisioning.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import { handlePlatformOpenApiRoute, preparePlatformOpenApi } from "./platform_openapi.js";
import { createPlatformRouteAuthentication } from "./platform_route_authentication.js";
import {
  PLATFORM_SERVICE_ROUTES_AFTER_PLUGINS,
  PLATFORM_SERVICE_ROUTES_BEFORE_PLUGINS,
  runtimeRoute
} from "./platform_core_route_contributions.js";
import {
  route,
  type ApiRouteEntry,
  type ApiRouteHandler,
  type PlatformApiRouterContext
} from "./platform_route_types.js";

export type {
  ApiRouteEntry,
  ApiRouteHandler,
  PlatformApiHandler,
  PlatformApiRouterContext,
  PlatformRouteContribution,
  PlatformServiceRouteContribution
} from "./platform_route_types.js";

export function buildPlatformRouteAuthentication(context: PlatformApiRouterContext) {
  return createPlatformRouteAuthentication({
    auth: context.auth,
    oauth: () => runtimeCapabilityService(context.runtime, "core.mcp-oauth", "mcpOAuth")
  });
}

export function buildPlatformRouteEntries(context: PlatformApiRouterContext): ApiRouteEntry[] {
  bindPlatformCoreOperationAuth(context.runtime, context.appRoot, context.auth);
  const persistence = runtimeCapabilityService(context.runtime, "core.persistence", "persistence");
  const mobileRoutes = context.auth && persistence ? platformMobileRouteEntries(context, persistence) : [];
  const openApi = preparePlatformOpenApi(context.openApiExtension);
  return [
    route("openapi", (request, response, url) => handlePlatformOpenApiRoute(request, response, url, context.auth, openApi), ["/api/openapi.json"]),
    ...(context.auth ? [route("auth", async (request, response, url) => await handleAuthRoutes(request, response, url, {
      auth: context.auth as PlatformAuthService,
      persistence,
      accountUsageReadPermissions: context.accountUsageReadPermissions
    }) || (await context.authExtension?.(request, response, url) ?? false), ["/api/auth"])] : []),
    ...mobileRoutes,
    route("support", (request, response, url) => handleSupportRoutes(request, response, url, {
      auth: context.auth,
      support: createPlatformSupportService()
    }), ["/api/support"]),
    runtimeRoute().buildRouteEntry(context),
    ...PLATFORM_SERVICE_ROUTES_BEFORE_PLUGINS.map((contribution) => contribution.buildRouteEntry(context)),
    ...activePluginRouteEntries(context),
    ...PLATFORM_SERVICE_ROUTES_AFTER_PLUGINS.map((contribution) => contribution.buildRouteEntry(context)),
    ...dynamicPluginRouteEntries(context)
  ];
}

export async function refreshPlatformRuntimePluginOperations(context: PlatformApiRouterContext): Promise<void> {
  await runtimePluginOperationLifecycle(runtimeCapabilityService(context.runtime, "core.tools", "tools"))?.refresh();
}

function platformMobileRouteEntries(
  context: PlatformApiRouterContext,
  persistence: PlatformPersistenceService
): ApiRouteEntry[] {
  const mobilePersistence = persistence.mobile;
  if (!mobilePersistence) return [];
  const auth = context.auth as PlatformAuthService;
  const push = createPlatformMobilePushService(
    mobilePersistence,
    createPlatformSecretStore(context.appRoot, {}, persistence)
  );
  const blobBackend = platformBlobBackendConfig();
  const uploads = createPlatformMobileUploadService(mobilePersistence, createPlatformBlobStore(context.appRoot, {
    namespace: context.runtime.id,
    blobBackend,
    blobObjectStore: platformBlobObjectStoreConfig(blobBackend)
  }));
  const mutations = createPlatformMobileMutationService(mobilePersistence, {
    "mobile.push_registration.upsert": async (payload, mutationContext) => {
      const applied = await push.register(payload as never, mutationContext.actor, mutationContext.tenant);
      return { result: applied as unknown as Record<string, unknown>, resourceVersion: applied.registration.updatedAt };
    },
    "mobile.push_registration.revoke": async (payload, mutationContext) => {
      const applied = await push.unregister(
        String(payload.registrationId),
        String(payload.expectedUpdatedAt),
        mutationContext.actor,
        mutationContext.tenant
      );
      return { result: applied as unknown as Record<string, unknown>, resourceVersion: applied.registration.updatedAt };
    },
    "mobile.upload.cancel": async (payload, mutationContext) => {
      const applied = await uploads.cancel(String(payload.uploadId), mutationContext.actor, mutationContext.tenant);
      return { result: applied as unknown as Record<string, unknown>, resourceVersion: applied.upload.updatedAt };
    }
  });
  const projects = runtimeCapabilityService(context.runtime, "core.projects", "projects");
  const marketplace = runtimeCapabilityService(context.runtime, "core.marketplace", "marketplace");
  const foundryConfig = runtimeCapabilityService(context.runtime, "core.foundry-config", "foundryConfig");
  const actionTestRuns = runtimeCapabilityService(context.runtime, "core.actions.test-runs", "actionTestRuns");
  const workspaceProvisioning = projects && marketplace
    ? createPlatformMobileWorkspaceProvisioningService({
        persistence: mobilePersistence,
        projects,
        marketplace,
        foundryConfig,
        actionTestRuns,
        policy: platformMobileWorkspaceProvisioningConfig()
      })
    : undefined;
  return [
    ...(workspaceProvisioning ? [route(
      "mobile-workspace-provisioning",
      (request, response, url) => handleMobileWorkspaceProvisioningRoutes(request, response, url, {
        auth,
        provisioning: workspaceProvisioning
      }),
      ["/api/mobile/workspace-provisioning"]
    )] : []),
    route("mobile-push", (request, response, url) => handleMobilePushRoutes(request, response, url, { auth, push }), ["/api/mobile/push-registrations"]),
    route("mobile-uploads", (request, response, url) => handleMobileUploadRoutes(request, response, url, { auth, uploads }), ["/api/mobile/uploads"]),
    route("mobile-mutations", (request, response, url) => handleMobileMutationRoutes(request, response, url, { auth, mutations }), ["/api/mobile/mutation-batches"])
  ];
}

function activePluginRouteEntries(context: PlatformApiRouterContext): ApiRouteEntry[] {
  return pluginRouteEntries(context, activeRuntimePluginDescriptors(context.runtime, context.pluginDescriptors));
}

function pluginRouteEntries(
  context: PlatformApiRouterContext,
  plugins: ReturnType<typeof activeRuntimePluginDescriptors>
): ApiRouteEntry[] {
  return plugins
    .flatMap((plugin) =>
      (plugin.routes ?? [])
        .filter((contribution) => runtimePluginRouteContributionEnabled(context.runtime, contribution, plugin))
        .map((contribution) => contribution.buildRouteEntry({
          ...context,
          plugin,
          pluginRouteContext: resolveRuntimePluginContext(context.runtime, plugin)
        })));
}

function dynamicPluginRouteEntries(context: PlatformApiRouterContext): ApiRouteEntry[] {
  if (!context.pluginRegistrySnapshot) {
    return [];
  }
  return [route("dynamic-plugin-registry", dynamicPluginRouteHandler(context))];
}

function dynamicPluginRouteHandler(context: PlatformApiRouterContext): ApiRouteHandler {
  return async (request, response, url) => {
    const staticPluginIds = new Set(context.pluginDescriptors.map((plugin) => plugin.id));
    const snapshot = await context.pluginRegistrySnapshot?.();
    const dynamicPlugins = (snapshot?.pluginDescriptors ?? [])
      .filter((plugin) => !staticPluginIds.has(plugin.id));
    for (const entry of pluginRouteEntries(context, activeRuntimePluginDescriptors(context.runtime, dynamicPlugins))) {
      if (!apiRouteEntryMatchesPath(entry, url.pathname)) {
        continue;
      }
      if (await entry.handle(request, response, url)) {
        return true;
      }
    }
    return false;
  };
}

function apiRouteEntryMatchesPath(routeEntry: ApiRouteEntry, pathname: string): boolean {
  return !routeEntry.pathPrefixes?.length ||
    routeEntry.pathPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
