import { createHash } from "node:crypto";
import type { DataConnectionSource } from "#shared/data-connection";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";
import type { ResolveDataConnectionSourceRuntimeAuthority } from "../../data_connection/scope/source_runtime_authority.js";
import type { PlatformOperationScopeAuthority } from "#shared/platform-operations";
import { readPlatformPluginRegistryManifest, type PlatformPluginRegistryEntry } from "./platform_plugin_registry.js";

export interface PlatformPluginSourceOwner { sourceTypeId: string; entry: PlatformPluginRegistryEntry }
export interface PlatformPluginSourceAuthorityOptions {
  appRoot: string;
  manifestPath?: string;
  /** Captured from actual composed adapter manifests and their loaded registry entries. */
  owners: readonly PlatformPluginSourceOwner[];
  resolveInstallationAuthority(entry: PlatformPluginRegistryEntry, scope: Readonly<DataConnectionProjectScope>): Promise<PlatformOperationScopeAuthority>;
}
const identity = (entry: PlatformPluginRegistryEntry) => JSON.stringify([
  entry.id, entry.module, entry.exportName ?? null, entry.moduleSha256 ?? null,
  entry.descriptorVersion ?? null, entry.activationScope ?? null, entry.builtIn === true
]);
const denied = () => Object.assign(new Error("The connector plugin is unavailable in this project."), { status: 404 });

/** Adapter ownership comes from executable composition, never an editable source's pluginId field. */
export function createPlatformPluginSourceRuntimeAuthority(options: PlatformPluginSourceAuthorityOptions): ResolveDataConnectionSourceRuntimeAuthority {
  const owners = new Map<string, PlatformPluginRegistryEntry>();
  for (const item of options.owners) {
    if (owners.has(item.sourceTypeId)) throw new Error(`Connector source type '${item.sourceTypeId}' has ambiguous plugin ownership.`);
    owners.set(item.sourceTypeId, structuredClone(item.entry));
  }
  return async (source: Readonly<DataConnectionSource>, scope: Readonly<DataConnectionProjectScope>) => {
    const composed = owners.get(source.kind);
    if (!composed) return undefined;
    if (!scope.actor || !scope.organizationId || !scope.spaceId || !scope.projectId) throw denied();
    const { manifest } = await readPlatformPluginRegistryManifest(options);
    const current = manifest.plugins.find(entry => entry.id === composed.id);
    if (!current || current.enabled === false || identity(current) !== identity(composed)) throw denied();
    const managed = current.activationScope === "marketplace" || (current.activationScope !== "platform" && !current.builtIn);
    if (managed) return options.resolveInstallationAuthority(current, scope);
    return { provider: "platform.plugin-registry.v1", revision: createHash("sha256").update(JSON.stringify([identity(current), current.activationId ?? null])).digest("hex") };
  };
}
