import type {
  DataConnectionConnectorManifest,
  DataConnectionConnectorOperation
} from "#shared/data-connection";
import {
  connectorAdapterOperationNames,
  type DataConnectionConnectorAdapter
} from "./adapter.js";

export interface DataConnectionConnectorRegistry {
  adapters: DataConnectionConnectorAdapter[];
  manifests: DataConnectionConnectorManifest[];
  findByConnectorId(connectorId: string): DataConnectionConnectorAdapter | undefined;
  findBySourceTypeId(sourceTypeId: string): DataConnectionConnectorAdapter | undefined;
  operationAdapter(
    connectorId: string,
    operation: DataConnectionConnectorOperation
  ): DataConnectionConnectorAdapter | undefined;
  gaps: string[];
}

export interface DataConnectionConnectorRegistryOptions {
  adapters: DataConnectionConnectorAdapter[];
}

export function createDataConnectionConnectorRegistry(
  options: DataConnectionConnectorRegistryOptions
): DataConnectionConnectorRegistry {
  const adapters = [...options.adapters];
  const manifests = adapters.map((adapter) => adapter.manifest);
  const adaptersByConnectorId = new Map(adapters.map((adapter) => [adapter.manifest.id, adapter]));
  const adaptersBySourceTypeId = new Map<string, DataConnectionConnectorAdapter>();
  const gaps: string[] = [];

  for (const adapter of adapters) {
    const sourceTypeId = adapter.manifest.sourceTypeId;
    if (adaptersBySourceTypeId.has(sourceTypeId)) {
      gaps.push(`Connector source type ${sourceTypeId} has multiple runtime adapters; first adapter is active.`);
      continue;
    }
    adaptersBySourceTypeId.set(sourceTypeId, adapter);

    const implementedOperations = new Set(connectorAdapterOperationNames(adapter));
    for (const operation of adapter.manifest.operations) {
      if (!implementedOperations.has(operation)) {
        gaps.push(`Connector ${adapter.manifest.id} declares ${operation} but the adapter does not implement it.`);
      }
    }
  }

  return {
    adapters,
    manifests,
    findByConnectorId: (connectorId) => adaptersByConnectorId.get(connectorId),
    findBySourceTypeId: (sourceTypeId) => adaptersBySourceTypeId.get(sourceTypeId),
    operationAdapter: (connectorId, operation) => {
      const adapter = adaptersByConnectorId.get(connectorId);
      if (!adapter) return undefined;
      if (!adapter.manifest.operations.includes(operation)) return undefined;
      return connectorAdapterOperationNames(adapter).includes(operation) ? adapter : undefined;
    },
    gaps
  };
}
