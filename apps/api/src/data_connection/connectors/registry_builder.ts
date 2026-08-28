import type {
  DataConnectionCapabilityContract,
  DataConnectionRegistryResponse,
  DataConnectionSourceAccessPolicy,
  DataConnectionSourceType,
  DataConnectionSourceTypeOperation
} from "#shared/data-connection";
import {
  buildDataConnectionRegistryFromCatalog
} from "../registry/registry.js";
import type { LoadedDataConnectionConfig } from "../config/config_types.js";
import {
  duplicateDataConnectionConnectorSourceTypeGaps,
  mergeDataConnectionConnectorCatalogs
} from "./catalog_composer.js";
import {
  connectorAdapterOperationNames,
  type DataConnectionConnectorAdapter
} from "./adapter.js";
import type { DataConnectionConnectorCatalog } from "./adapter.js";
import { createDataConnectionConnectorRegistry } from "./registry.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";

export interface DataConnectionConnectorRegistryBuildOptions {
  adapters: DataConnectionConnectorAdapter[];
  loadedConfig: LoadedDataConnectionConfig;
  version?: string;
  syncSchedulerEnabled?: boolean;
  credentialVaultEnabled?: boolean;
  adapterCatalogTimeoutMs?: number;
}

const DEFAULT_ADAPTER_CATALOG_TIMEOUT_MS = 3_000;
export const DATA_CONNECTION_ADAPTER_CATALOG_CONCURRENCY = 8;

export async function createDataConnectionRegistryFromConnectors(
  options: DataConnectionConnectorRegistryBuildOptions
): Promise<DataConnectionRegistryResponse> {
  const generatedAt = new Date().toISOString();
  const adapterCatalogs = await mapWithConcurrency(
    options.adapters,
    DATA_CONNECTION_ADAPTER_CATALOG_CONCURRENCY,
    (adapter) => loadAdapterCatalog(
      adapter,
      generatedAt,
      options.adapterCatalogTimeoutMs ?? DEFAULT_ADAPTER_CATALOG_TIMEOUT_MS
    )
  );
  const connectorRegistry = createDataConnectionConnectorRegistry({ adapters: options.adapters });
  const mergedCatalog = mergeDataConnectionConnectorCatalogs(adapterCatalogs.map(({ adapter, catalog }) =>
    catalogWithConnectorSecurity(adapter, catalog)
  ));
  const runtimeAdapters = adapterCatalogs
    .filter((result) => !result.gap)
    .map((result) => result.adapter);
  return buildDataConnectionRegistryFromCatalog({
    catalog: {
      ...mergedCatalog,
      sourceTypes: sourceTypesWithRuntimeEvidence(mergedCatalog.sourceTypes, runtimeAdapters)
    },
    loadedConfig: options.loadedConfig,
    generatedAt,
    ...(options.version ? { version: options.version } : {}),
    ...(options.syncSchedulerEnabled !== undefined ? { syncSchedulerEnabled: options.syncSchedulerEnabled } : {}),
    ...(options.credentialVaultEnabled !== undefined ? { credentialVaultEnabled: options.credentialVaultEnabled } : {}),
    extraGaps: [
      ...connectorRegistry.gaps,
      ...adapterCatalogs.flatMap(({ gap }) => gap ? [gap] : []),
      ...duplicateDataConnectionConnectorSourceTypeGaps(adapterCatalogs)
    ],
    extraNextActions: [
      "Migrate remaining legacy Data Connection connectors to native connector adapters.",
      "Route schema, preview, and sync execution through connector operations instead of connector snapshots."
    ]
  });
}

const EFFECTIVE_CAPABILITY_BY_OPERATION: Record<DataConnectionSourceTypeOperation, string> = {
  testConnection: "test_connection",
  discoverSources: "source_exploration",
  inspectSchema: "inspect_schema",
  previewRecords: "preview_records",
  planSync: "plan_sync",
  runSync: "batch_sync",
  writeBackRecords: "governed_writeback"
};

export function sourceTypesWithRuntimeEvidence(
  sourceTypes: DataConnectionSourceType[],
  adapters: DataConnectionConnectorAdapter[]
): DataConnectionSourceType[] {
  return sourceTypes.map((sourceType) => {
    const matchingAdapters = adapters.filter((adapter) =>
      adapter.manifest.sourceTypeId === sourceType.id ||
      adapter.configuredSourceRuntime?.sourceTypeIds.includes(sourceType.id)
    );
    const effectiveOperations = uniqueOperations(matchingAdapters.flatMap((adapter) => [
      ...(adapter.manifest.sourceTypeId === sourceType.id
        ? connectorAdapterOperationNames(adapter)
        : []),
      ...(adapter.configuredSourceRuntime?.sourceTypeIds.includes(sourceType.id)
        ? adapter.configuredSourceRuntime.operations
        : [])
    ]));
    const runtimeAvailability = effectiveOperations.length
      ? "executable" as const
      : sourceType.configuration
        ? "configuration_only" as const
        : "unavailable" as const;
    const creationAvailability = runtimeAvailability === "executable" && sourceType.configuration && sourceType.status !== "planned"
      ? "wizard" as const
      : runtimeAvailability === "executable"
        ? "preconfigured" as const
        : "unavailable" as const;
    const capabilityContracts = capabilityContractsFromRuntime(
      sourceType,
      matchingAdapters,
      effectiveOperations
    );
    const effectiveCapabilities = Array.from(new Set([
      ...effectiveOperations
        .filter((operation) => operation !== "runSync")
        .map((operation) => EFFECTIVE_CAPABILITY_BY_OPERATION[operation]),
      ...capabilityContracts
        .filter((contract) => contract.availability !== "planned")
        .map((contract) => contract.kind)
    ]));
    const runtimeAdapterIds = Array.from(new Set(matchingAdapters.map((adapter) => adapter.manifest.id)));
    const runtimeDiagnostics = runtimeAvailability === "executable"
      ? [`Runtime operations are provided by: ${runtimeAdapterIds.join(", ")}.`]
      : runtimeAvailability === "configuration_only"
        ? ["A configuration contract exists, but no loaded adapter exposes callable operations for this source type."]
        : ["No loaded adapter or configured-source runtime supports this source type."];
    const runtimeSummary = runtimeAvailability === "executable"
      ? `Loaded runtime capabilities: ${effectiveCapabilities.join(", ")}.${creationAvailability === "preconfigured" ? " This source type is preconfigured and cannot be created through the source wizard." : ""}`
      : runtimeAvailability === "configuration_only"
        ? "Configuration metadata is available, but no executable runtime adapter is loaded."
        : "No executable runtime adapter is loaded for this source type.";
    return {
      ...sourceType,
      status: sourceType.status === "planned" || runtimeAvailability !== "executable"
        ? "planned"
        : sourceType.status,
      declaredStatus: sourceType.declaredStatus ?? sourceType.status,
      declaredCapabilities: [...(sourceType.declaredCapabilities ?? sourceType.capabilities)],
      effectiveCapabilities,
      capabilityContracts,
      runtimeAvailability,
      creationAvailability,
      runtimeSummary,
      effectiveOperations,
      runtimeAdapterIds,
      runtimeDiagnostics
    };
  });
}

function capabilityContractsFromRuntime(
  sourceType: DataConnectionSourceType,
  adapters: DataConnectionConnectorAdapter[],
  operations: DataConnectionSourceTypeOperation[]
): DataConnectionCapabilityContract[] {
  const explicit = adapters.flatMap((adapter) => [
    ...(adapter.manifest.sourceTypeId === sourceType.id ? adapter.capabilityContracts ?? [] : []),
    ...(adapter.configuredSourceRuntime?.sourceTypeIds.includes(sourceType.id)
      ? adapter.configuredSourceRuntime.capabilityContracts ?? []
      : [])
  ]).map(normalizeCapabilityContract);
  const inferred: DataConnectionCapabilityContract[] = [];
  if (operations.some((operation) =>
    operation === "discoverSources" || operation === "inspectSchema" || operation === "previewRecords"
  )) {
    inferred.push({
      kind: "source_exploration",
      availability: "available",
      operations: operations.filter((operation) =>
        operation === "discoverSources" || operation === "inspectSchema" || operation === "previewRecords"
      ),
      workerTypes: [...sourceType.workerSupport],
      targetKinds: []
    });
  }
  const hasExplicitIngestionContract = explicit.some((contract) =>
    contract.kind === "batch_sync"
    || contract.kind === "cdc_sync"
    || contract.kind === "streaming_sync"
    || contract.kind === "iceberg_sync"
    || contract.kind === "media_sync"
  );
  if (operations.includes("runSync") && !hasExplicitIngestionContract) {
    inferred.push({
      kind: "batch_sync",
      availability: "available",
      operations: operations.filter((operation) => operation === "planSync" || operation === "runSync"),
      workerTypes: [...sourceType.workerSupport],
      targetKinds: ["connector_snapshot", "mirror_dataset", "dataset"],
      prerequisites: ["A project-scoped run is required to publish a first-class Dataset resource."],
      limitations: ["Runs without project scope remain connector snapshots or internal mirrored datasets."]
    });
  }
  if (operations.includes("writeBackRecords")) {
    inferred.push({
      kind: "governed_writeback",
      availability: "available",
      operations: ["writeBackRecords"],
      workerTypes: [...sourceType.workerSupport],
      targetKinds: ["external_system"]
    });
  }
  const byKind = new Map<DataConnectionCapabilityContract["kind"], DataConnectionCapabilityContract>();
  for (const contract of [...explicit, ...inferred]) {
    if (!byKind.has(contract.kind)) byKind.set(contract.kind, contract);
  }
  return Array.from(byKind.values());
}

function cloneCapabilityContract(
  contract: DataConnectionCapabilityContract
): DataConnectionCapabilityContract {
  return {
    ...contract,
    operations: [...contract.operations],
    workerTypes: [...contract.workerTypes],
    targetKinds: [...contract.targetKinds],
    ...(contract.transactionTypes ? { transactionTypes: [...contract.transactionTypes] } : {}),
    ...(contract.continuousExecution
      ? {
          continuousExecution: {
            ...contract.continuousExecution,
            lease: { ...contract.continuousExecution.lease },
            retry: { ...contract.continuousExecution.retry },
            cancellation: { ...contract.continuousExecution.cancellation }
          }
        }
      : {}),
    ...(contract.streamingExecution
      ? {
          streamingExecution: {
            destination: { ...contract.streamingExecution.destination },
            schema: { ...contract.streamingExecution.schema },
            throughput: { ...contract.streamingExecution.throughput },
            storage: { ...contract.streamingExecution.storage }
          }
        }
      : {}),
    ...(contract.prerequisites ? { prerequisites: [...contract.prerequisites] } : {}),
    ...(contract.limitations ? { limitations: [...contract.limitations] } : {})
  };
}

function normalizeCapabilityContract(
  contract: DataConnectionCapabilityContract
): DataConnectionCapabilityContract {
  const cloned = cloneCapabilityContract(contract);
  if (cloned.kind !== "streaming_sync" || cloned.availability === "planned") return cloned;
  const missing: string[] = [];
  if (!cloned.operations.includes("planSync") || !cloned.operations.includes("runSync")) {
    missing.push("planSync and runSync operations");
  }
  if (!cloned.targetKinds.includes("stream")) missing.push("a first-class stream target");
  if (!cloned.continuousExecution) missing.push("a continuous checkpoint contract");
  if (!cloned.streamingExecution) missing.push("the core streaming destination, schema, throughput, and storage contract");
  if (!missing.length) return cloned;
  return {
    ...cloned,
    availability: "planned",
    limitations: [
      ...(cloned.limitations ?? []),
      `Streaming runtime evidence is incomplete: missing ${missing.join(", ")}.`
    ]
  };
}

function uniqueOperations(
  operations: DataConnectionSourceTypeOperation[]
): DataConnectionSourceTypeOperation[] {
  const order: DataConnectionSourceTypeOperation[] = [
    "testConnection",
    "discoverSources",
    "inspectSchema",
    "previewRecords",
    "planSync",
    "runSync",
    "writeBackRecords"
  ];
  const selected = new Set(operations);
  return order.filter((operation) => selected.has(operation));
}

function catalogWithConnectorSecurity(
  adapter: DataConnectionConnectorAdapter,
  catalog: DataConnectionConnectorCatalog
): DataConnectionConnectorCatalog {
  const connectorMarkings = uniqueSecurityMarkings(adapter.manifest.governance.dataClassification);
  if (!connectorMarkings.length) return catalog;
  return {
    ...catalog,
    sources: catalog.sources.map((source) => ({
      ...source,
      security: mergeSourceSecurity(source.security, {
        policyId: `connector:${adapter.manifest.id}`,
        markings: connectorMarkings
      })
    }))
  };
}

function mergeSourceSecurity(
  current: DataConnectionSourceAccessPolicy | undefined,
  fallback: DataConnectionSourceAccessPolicy
): DataConnectionSourceAccessPolicy {
  return {
    policyId: current?.policyId ?? fallback.policyId,
    markings: uniqueSecurityMarkings([...(current?.markings ?? []), ...fallback.markings]),
    ...(current?.read ? { read: clonePrincipals(current.read) } : {}),
    ...(current?.operate ? { operate: clonePrincipals(current.operate) } : {}),
    ...(current?.manage ? { manage: clonePrincipals(current.manage) } : {})
  };
}

function clonePrincipals(value: NonNullable<DataConnectionSourceAccessPolicy["read"]>) {
  return { actors: [...value.actors], groups: [...value.groups] };
}

function uniqueSecurityMarkings(values: readonly string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

async function loadAdapterCatalog(
  adapter: DataConnectionConnectorAdapter,
  generatedAt: string,
  timeoutMs: number
): Promise<{ adapter: DataConnectionConnectorAdapter; catalog: DataConnectionConnectorCatalog; gap?: string }> {
  const timeout = Math.max(1, Math.floor(timeoutMs));
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    const catalogPromise = Promise.resolve().then(() => adapter.catalog(generatedAt, {
      signal: controller.signal
    }));
    const catalog = await Promise.race([
      catalogPromise,
      new Promise<"timeout">((resolve) => {
        timeoutId = setTimeout(() => {
          resolve("timeout");
          controller.abort();
        }, timeout);
      })
    ]);
    if (catalog === "timeout") {
      return adapterCatalogFailure(
        adapter,
        generatedAt,
        `Connector adapter ${adapter.manifest.id} catalog timed out after ${timeout}ms.`
      );
    }
    return { adapter, catalog };
  } catch (error) {
    const message = error instanceof Error && error.message.trim() ? error.message : String(error);
    return adapterCatalogFailure(
      adapter,
      generatedAt,
      `Connector adapter ${adapter.manifest.id} catalog failed: ${message}.`
    );
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

function adapterCatalogFailure(
  adapter: DataConnectionConnectorAdapter,
  generatedAt: string,
  gap: string
): { adapter: DataConnectionConnectorAdapter; catalog: DataConnectionConnectorCatalog; gap: string } {
  return {
    adapter,
    gap,
    catalog: {
      sourceTypes: [],
      sources: [],
      syncs: [],
      agents: [],
      webhooks: [],
      governance: {
        credentialStorage: "Unavailable while connector catalog failed to materialize.",
        writebackPolicy: "Unavailable while connector catalog failed to materialize.",
        audit: [`Skipped ${adapter.manifest.id} connector catalog at ${generatedAt}: ${gap}`]
      }
    }
  };
}
