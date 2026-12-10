import type { DataConnectionConnectorAdapter } from "../../data_connection/connectors/adapter.js";
import { builtInDataConnectionConnectorAdapters } from "../../data_connection/connectors/built_in.js";
import type { PlatformCoreRuntimeServiceOptions } from "./platform_core_runtime_model.js";

export function platformCoreDataConnectionConnectorAdapters(
  appRoot: string,
  options: PlatformCoreRuntimeServiceOptions
): DataConnectionConnectorAdapter[] {
  return dedupeDataConnectionConnectorAdapters([
    ...builtInDataConnectionConnectorAdapters({ appRoot,namespace:options.runtimeId }),
    ...(options.dataConnectionConnectorAdapters ?? [])
  ]);
}

function dedupeDataConnectionConnectorAdapters(
  adapters: DataConnectionConnectorAdapter[]
): DataConnectionConnectorAdapter[] {
  const selected = new Map<string, DataConnectionConnectorAdapter>();
  for (const adapter of adapters) {
    selected.set(adapterKey(adapter), adapter);
  }
  return Array.from(selected.values());
}

function adapterKey(adapter: DataConnectionConnectorAdapter): string {
  return `${adapter.manifest.id}:${adapter.manifest.sourceTypeId}`;
}
