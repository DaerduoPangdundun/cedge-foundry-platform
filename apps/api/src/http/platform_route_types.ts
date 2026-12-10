import type { IncomingMessage, ServerResponse } from "node:http";
import type { PlatformPluginRegistryStatus } from "../core/plugins/platform_plugin_registry.js";
import type { PlatformPluginDescriptor, PlatformPluginSummary } from "../core/plugins/platform_plugins.js";
import type { PlatformRuntime, PlatformRuntimePresetSummary } from "../core/runtime/platform_runtime_core.js";
import type { PlatformPluginRegistrySnapshot } from "../core/runtime/plugins/platform_runtime_plugins.js";
import { runtimeCapabilityService } from "../core/runtime/runtime_capabilities.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformNotepadCollaborationSessionService } from "../notepad/collaboration/platform_notepad_collaboration_runtime.js";
import type { PlatformOpenApiExtension } from "./platform_openapi.js";

export type ApiRouteHandler = (request: IncomingMessage, response: ServerResponse, url: URL) => Promise<boolean>;
export type PlatformApiHandler = (request: IncomingMessage, response: ServerResponse, url: URL) => Promise<void>;

export interface ApiRouteEntry {
  id: string;
  pathPrefixes?: string[];
  handle: ApiRouteHandler;
}

export interface PlatformApiRouterContext {
  appRoot: string;
  runtime: PlatformRuntime;
  presets: PlatformRuntimePresetSummary[];
  plugins: PlatformPluginSummary[];
  pluginDescriptors: PlatformPluginDescriptor[];
  pluginRegistry: PlatformPluginRegistryStatus;
  pluginRegistrySnapshot?: () => Promise<PlatformPluginRegistrySnapshot>;
  plugin?: PlatformPluginDescriptor;
  pluginRouteContext?: unknown;
  auth?: PlatformAuthService;
  authExtension?: ApiRouteHandler;
  accountUsageReadPermissions?: readonly string[];
  openApiExtension?: PlatformOpenApiExtension;
  notepadCollaboration?: PlatformNotepadCollaborationSessionService;
}

export interface PlatformRouteContribution {
  id: string;
  requiredCapabilityIds?: string[];
  buildRouteEntry(context: PlatformApiRouterContext): ApiRouteEntry;
}

export interface PlatformServiceRouteContribution<K extends keyof PlatformRuntime["services"]>
  extends PlatformRouteContribution {
  capabilityId: string;
  service: K;
}

export const noopRouteHandler: ApiRouteHandler = async () => false;

export function serviceRoute<K extends keyof PlatformRuntime["services"]>(
  capabilityId: string,
  service: K,
  createHandler: (
    service: NonNullable<PlatformRuntime["services"][K]>,
    context: PlatformApiRouterContext
  ) => ApiRouteHandler,
  pathPrefixes: string[]
): PlatformServiceRouteContribution<K> {
  return {
    id: capabilityId,
    capabilityId,
    service,
    buildRouteEntry: (context) => {
      const { runtime } = context;
      const serviceImpl = runtimeCapabilityService(runtime, capabilityId, service);
      return route(capabilityId, serviceImpl ? createHandler(serviceImpl, context) : noopRouteHandler, pathPrefixes);
    }
  };
}

export function route(id: string, handle: ApiRouteHandler, pathPrefixes?: string[]): ApiRouteEntry {
  return pathPrefixes?.length ? { id, pathPrefixes, handle } : { id, handle };
}
