import type {
  PlatformRuntime,
  PlatformRuntimePluginState
} from "../platform_runtime_core.js";
import type {
  PlatformRuntimeCapabilityDescriptor,
  PlatformRuntimeCapabilityRegistry
} from "../platform_runtime_capabilities.js";
import type { PlatformPluginDescriptor } from "../../plugins/platform_plugins.js";
import type { PlatformPluginRegistry } from "../../plugins/platform_plugin_registry.js";
import { runtimePluginOperationLifecycle } from "../plugins/platform_runtime_plugin_operations.js";
import type { PlatformRouteContribution } from "../../../http/platform_route_registry.js";
import type { PlatformRuntimeServices } from "../platform_runtime_services.js";
import {
  PLATFORM_SERVICE_CAPABILITIES,
  createPlatformRuntimeCapabilityRegistry
} from "../runtime_capabilities.js";

export interface PlatformRuntimeCompositionOptions {
  services: PlatformRuntimeServices;
  plugins?: PlatformPluginDescriptor[];
  pluginRegistry?: PlatformPluginRegistry;
  capabilityDescriptors?: PlatformRuntimeCapabilityDescriptor[];
  pluginStateReason?: string;
}

export interface PlatformRuntimeComposition {
  services: PlatformRuntimeServices;
  capabilities: PlatformRuntimeCapabilityRegistry;
  capabilityDescriptors: PlatformRuntimeCapabilityDescriptor[];
  pluginStates: PlatformRuntimePluginState[];
}

function pluginCapabilityIds(plugin: PlatformPluginDescriptor): string[] {
  return plugin.capabilities?.map((capability) => capability.id) ?? [];
}

function pluginRouteIds(plugin: PlatformPluginDescriptor): string[] {
  return plugin.routes?.map((route) => route.id) ?? [];
}

function pluginCapabilityDescriptors(plugins: PlatformPluginDescriptor[]): PlatformRuntimeCapabilityDescriptor[] {
  return plugins.flatMap((plugin) => plugin.capabilities ?? []);
}

function composeRuntimeServices(
  services: PlatformRuntimeServices,
  plugins: PlatformPluginDescriptor[]
): PlatformRuntimeServices {
  const merged: PlatformRuntimeServices = { ...services };
  for (const plugin of plugins) {
    const pluginServices = typeof plugin.services === "function"
      ? plugin.services(merged)
      : plugin.services;
    for (const [service, implementation] of Object.entries(pluginServices ?? {})) {
      const serviceKey = service as keyof PlatformRuntimeServices;
      if (merged[serviceKey] && implementation && merged[serviceKey] !== implementation) {
        throw new Error(`Plugin '${plugin.id}' attempted to override runtime service '${service}'.`);
      }
      Object.assign(merged, { [serviceKey]: implementation });
    }
  }
  return merged;
}

function selectedPluginState(
  plugin: PlatformPluginDescriptor,
  reason: string | undefined
): PlatformRuntimePluginState {
  return {
    id: plugin.id,
    active: true,
    capabilityIds: pluginCapabilityIds(plugin),
    routeIds: pluginRouteIds(plugin),
    sourceSystemId: plugin.sourceSystem?.id,
    reason: reason ?? "runtime composition selected plugin"
  };
}

export function composePlatformRuntime(
  options: PlatformRuntimeCompositionOptions
): PlatformRuntimeComposition {
  const plugins = options.plugins ?? [];
  const services = composeRuntimeServices(options.services, plugins);
  const capabilityDescriptors = [
    ...(options.capabilityDescriptors ?? PLATFORM_SERVICE_CAPABILITIES),
    ...pluginCapabilityDescriptors(plugins)
  ];
  const capabilities = createPlatformRuntimeCapabilityRegistry(services, capabilityDescriptors);
  const operationLifecycle = runtimePluginOperationLifecycle(services.tools);
  operationLifecycle?.bind(services, plugins, options.pluginRegistry);
  const operationOwners = plugins.filter((plugin) => plugin.operationContributions).map((plugin) => ({
    owner: { kind: "plugin" as const, id: plugin.id, ...(plugin.version ? { version: plugin.version } : {}) },
    operations: operationLifecycle ? operationLifecycle.contributions(plugin) : plugin.operationContributions!(services)
  }));
  if (operationOwners.length && !services.tools?.operations) {
    throw new Error("Plugin operations require an executable platform operation registry.");
  }
  // Activation is the last mutation, after service and capability composition have succeeded.
  services.tools?.operations?.replace("plugin", operationOwners);
  return {
    services,
    capabilities,
    capabilityDescriptors,
    pluginStates: plugins.map((plugin) => selectedPluginState(plugin, options.pluginStateReason))
  };
}

function explicitPluginState(
  runtime: PlatformRuntime,
  pluginId: string
): PlatformRuntimePluginState | undefined {
  return runtime.pluginStates?.find((state) => state.id === pluginId);
}

export function resolveRuntimePluginContext(
  runtime: PlatformRuntime,
  plugin: PlatformPluginDescriptor
): unknown {
  return plugin.routeContext?.(runtime)
    ?? runtime.getPluginContext?.(plugin.id)
    ?? runtime.pluginContexts?.[plugin.id];
}

function pluginLoadedFromRegistry(plugin: PlatformPluginDescriptor): boolean {
  return pluginCapabilityIds(plugin).length > 0 || pluginRouteIds(plugin).length > 0;
}

export function runtimePluginState(
  runtime: PlatformRuntime,
  plugin: PlatformPluginDescriptor
): PlatformRuntimePluginState {
  const explicit = explicitPluginState(runtime, plugin.id);
  if (explicit) {
    return {
      ...explicit,
      capabilityIds: explicit.capabilityIds.length ? explicit.capabilityIds : pluginCapabilityIds(plugin),
      routeIds: explicit.routeIds.length ? explicit.routeIds : pluginRouteIds(plugin),
      sourceSystemId: explicit.sourceSystemId ?? plugin.sourceSystem?.id
    };
  }

  const capabilityIds = pluginCapabilityIds(plugin);
  const installedCapabilityIds = capabilityIds.filter((capabilityId) => runtime.capabilities.has(capabilityId));
  const hasContext = Boolean(resolveRuntimePluginContext(runtime, plugin));
  const registeredOperations = runtime.services.tools?.operations?.snapshot().definitions
    .some((definition) => definition.owner.kind === "plugin" && definition.owner.id === plugin.id) ?? false;
  const loadedFromRegistry = pluginLoadedFromRegistry(plugin) || registeredOperations;
  const active = installedCapabilityIds.length > 0 || hasContext || loadedFromRegistry;
  return {
    id: plugin.id,
    active,
    capabilityIds: installedCapabilityIds.length ? installedCapabilityIds : capabilityIds,
    routeIds: pluginRouteIds(plugin),
    sourceSystemId: plugin.sourceSystem?.id,
    reason: active
      ? installedCapabilityIds.length
        ? "runtime capability registry contains plugin capabilities"
        : hasContext
          ? "runtime exposes plugin context"
          : "plugin descriptor is loaded from the platform plugin registry"
      : "runtime did not install plugin capabilities or context"
  };
}

export function runtimePluginStates(
  runtime: PlatformRuntime,
  plugins: PlatformPluginDescriptor[]
): PlatformRuntimePluginState[] {
  return plugins.map((plugin) => runtimePluginState(runtime, plugin));
}

export function activeRuntimePluginDescriptors(
  runtime: PlatformRuntime,
  plugins: PlatformPluginDescriptor[]
): PlatformPluginDescriptor[] {
  return plugins.filter((plugin) => runtimePluginState(runtime, plugin).active);
}

export function runtimePluginRouteContributionEnabled(
  runtime: PlatformRuntime,
  contribution: PlatformRouteContribution,
  plugin?: PlatformPluginDescriptor
): boolean {
  const requiredCapabilityIds = contribution.requiredCapabilityIds ?? [];
  const pluginCapabilitySet = new Set(plugin ? pluginCapabilityIds(plugin) : []);
  return requiredCapabilityIds.every((capabilityId) =>
    runtime.capabilities.has(capabilityId) || pluginCapabilitySet.has(capabilityId)
  );
}
