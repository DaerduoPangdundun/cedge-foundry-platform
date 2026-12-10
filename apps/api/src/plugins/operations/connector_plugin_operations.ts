import type { DataConnectionSourceKind } from "#shared/data-connection";
import type { PlatformOperationOwner } from "#shared/platform-operations";
import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformOperationContribution } from "../../platform/operations/platform_operation_registry.js";
import { dataConnectionOperationContributions } from "../../data_connection/public_operations/data_connection_operations.js";
import type { DataConnectionService } from "../../data_connection/service_contract.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";

const identities = new WeakMap<object, PlatformAuthService>();
/** Identity is bound by the trusted bootstrap, not by a plugin or tool argument. */
export function attachConnectorPluginOperationAuthority(services: Readonly<PlatformRuntimeServices>, auth?: PlatformAuthService): void {
  if (services.tools?.operations && auth) identities.set(services.tools.operations, auth);
}

/** A connector owns a narrowed view of the native family, never a second vendor executor. */
export function connectorPluginOperationContributions(
  services: Readonly<PlatformRuntimeServices>,
  owner: PlatformOperationOwner,
  sourceKind: DataConnectionSourceKind
): PlatformOperationContribution[] {
  let original: DataConnectionService | undefined;
  let narrowed: DataConnectionService | undefined;
  const connection = () => {
    const current = services.dataConnection;
    if (!current) return undefined;
    if (original !== current) {
      original = current;
      narrowed = new Proxy(current, {
        get(target, key) {
          if (key === "registry") return async (...args: Parameters<DataConnectionService["registry"]>) => {
            const registry = await target.registry(...args);
            const sources = registry.sources.filter(source => source.kind === sourceKind);
            const ids = new Set(sources.map(source => source.id));
            return { ...registry, sources, syncs: registry.syncs.filter(sync => ids.has(sync.sourceId)) };
          };
          const value = Reflect.get(target, key, target);
          return typeof value === "function" ? value.bind(target) : value;
        }
      });
    }
    return narrowed;
  };
  return dataConnectionOperationContributions({
    dataConnection: connection,
    auth: () => services.tools?.operations ? identities.get(services.tools.operations) : undefined,
    projects: () => services.projects
  }).operations.map(contribution => {
    const suffix = contribution.definition.apiName.slice("platform.data-connection.".length);
    const apiName = `plugin.${owner.id}.${suffix}`;
    return { ...contribution, definition: { ...contribution.definition, owner, apiName,
      operationId: apiName.replace(/\.v1$/, ""), title: `${owner.id}: ${contribution.definition.title}` } };
  });
}
