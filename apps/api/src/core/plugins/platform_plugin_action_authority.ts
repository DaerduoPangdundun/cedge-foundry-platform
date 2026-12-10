import type {ActionTypeDefinition} from "#shared/actions";
import type {PlatformOperationScopeAuthority} from "#shared/platform-operations";
import type {ActionRuntimeAuthority, ActionRuntimeAuthorityScope} from "../../actions/registry/action_runtime_authority.js";
import {platformOperationAuthorityDigest as hash} from "../../platform/operations/platform_operation_project_authority.js";
import {readPlatformPluginRegistryManifest, type PlatformPluginRegistryEntry} from "./platform_plugin_registry.js";

export interface PlatformPluginActionOwner {action: ActionTypeDefinition; entry: PlatformPluginRegistryEntry}
const identity = (entry: PlatformPluginRegistryEntry) => hash([entry.id, entry.module, entry.exportName ?? null,
  entry.moduleSha256 ?? null, entry.descriptorVersion ?? null, entry.activationScope ?? null, entry.builtIn === true]);
const denied = () => Object.assign(new Error("The contributed Action plugin is unavailable in this project."), {status: 404});
/** Ownership is captured from actual descriptor contributions, not editable Action metadata. */
export function createPlatformPluginActionRuntimeAuthority(options: {
  appRoot: string; manifestPath?: string; owners: readonly PlatformPluginActionOwner[];
  resolveInstallationAuthority(entry: PlatformPluginRegistryEntry, scope: Readonly<ActionRuntimeAuthorityScope>): Promise<PlatformOperationScopeAuthority>;
}): ActionRuntimeAuthority {
  const owners = new Map<string, Array<{definition: string; entry: PlatformPluginRegistryEntry}>>();
  for (const {action, entry} of options.owners) {
    const existing = owners.get(action.id) ?? [];
    if (existing.some(owner => owner.entry.id !== entry.id)) throw new Error(`Action '${action.id}' has ambiguous plugin ownership.`);
    existing.push({definition: hash(action), entry: structuredClone(entry)}); owners.set(action.id, existing);
  }
  return {owns: id => owners.has(id), resolve: async (action, scope) => {
    const candidates = owners.get(action.id);
    if (!candidates) return undefined;
    if (!scope.actor || !scope.projectId || !scope.organizationId || !scope.spaceId) throw denied();
    const captured = candidates.find(owner => owner.definition === hash(action));
    if (!captured) throw denied();
    const {manifest} = await readPlatformPluginRegistryManifest(options);
    const current = manifest.plugins.find(entry => entry.id === captured.entry.id);
    if (!current || current.enabled === false || identity(current) !== identity(captured.entry)) throw denied();
    if (current.activationScope === "platform" || current.builtIn) return {provider: "platform.plugin-registry.v1", revision: hash([identity(current), current.activationId ?? null])};
    const proof = await options.resolveInstallationAuthority(current, scope);
    return {provider: "platform.plugin-action.v1", revision: hash({plugin: identity(current), definition: captured.definition, installation: proof, activationId: current.activationId ?? null})};
  }};
}
