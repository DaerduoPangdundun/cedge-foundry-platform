import {
  PLATFORM_DATASET_KERNEL_CONTRACT,
  PLATFORM_DATASET_KERNEL_VERSION
} from "./platform_dataset_kernel_core.js";
import {
  platformKernelCatalogCapabilitySummaries,
  platformKernelCatalogCoverage
} from "./platform_kernel_catalog.js";
import type {
  PlatformDatasetKernel,
  PlatformDatasetKernelCapabilityIndex,
  PlatformDatasetKernelCatalog,
  PlatformDatasetKernelProvider,
  PlatformDatasetKernelProviderAdapterManifest,
  PlatformDatasetKernelProviderCapability,
  PlatformDatasetKernelProviderRegistry,
  PlatformDatasetKernelHistoricalWriteContract
} from "./platform_dataset_kernel_core.js";

export const PLATFORM_DATASET_KERNEL_PROVIDER_ADAPTERS: PlatformDatasetKernelProviderAdapterManifest[] = [{
  provider: "project_resource_files",
  module: "platform_dataset_kernel_project_resources",
  label: "Project Resource Files",
  capabilities: ["dataset_transaction", "active_view", "lineage_contract", "read_model"]
}, {
  provider: "data_connection_mirror",
  module: "platform_dataset_kernel_data_connection",
  label: "Data Connection Mirror",
  capabilities: ["row_event", "active_view", "schema_governance", "lineage_contract", "mirror_governance", "read_model"]
}, {
  provider: "data_connection_writeback",
  module: "platform_dataset_kernel_data_connection",
  label: "Data Connection Writeback",
  capabilities: ["dataset_transaction", "row_event", "active_view", "schema_governance", "lineage_contract", "read_model"]
}, {
  provider: "object_index",
  module: "platform_dataset_kernel_metadata",
  label: "Object Index",
  capabilities: ["dataset_transaction", "row_event", "lineage_contract", "read_model"],
  historicalWrite: {
    datasetId: "object-index",
    resourceType: "saved-object-set",
    sourceSystem: "platform_object_index",
    persistence: {
      area: "dataset-kernel",
      transactionStream: "historical-projections",
      committedEventType: "dataset-kernel.historical-transaction.committed"
    },
    diagnostics: {
      lineageEvidence: "historical transaction committed without changing Dataset Kernel active view",
      rowEvent: "historical replay row event; Dataset Kernel active view unchanged",
      activeViewUnchanged: "datasetKernelActiveViewChanged=false"
    }
  }
}, {
  provider: "global_search",
  module: "platform_dataset_kernel_metadata",
  label: "Global Search",
  capabilities: ["lineage_contract", "read_model"]
}, {
  provider: "ontology_projection",
  module: "platform_dataset_kernel_metadata",
  label: "Ontology Projection",
  capabilities: ["lineage_contract", "read_model"]
}, {
  provider: "marketplace_installation",
  module: "platform_dataset_kernel_marketplace",
  label: "Marketplace Installation",
  capabilities: ["dataset_transaction", "row_event", "active_view", "schema_governance", "lineage_contract", "read_model"]
}, {
  provider: "action_write_proposal",
  module: "platform_dataset_kernel_governed_actions",
  label: "Action Write Proposals",
  capabilities: ["dataset_transaction", "row_event", "active_view", "schema_governance", "lineage_contract", "read_model"]
}, {
  provider: "asset_graph",
  module: "platform_dataset_kernel_metadata",
  label: "Asset Graph",
  capabilities: ["lineage_contract", "read_model"]
}, {
  provider: "workflow_lineage",
  module: "platform_dataset_kernel_workflow_lineage",
  label: "Workflow Lineage",
  capabilities: ["active_view", "lineage_contract", "read_model"]
}, {
  provider: "code_repository",
  module: "platform_dataset_kernel_code",
  label: "Code Repository",
  capabilities: ["dataset_transaction", "row_event", "active_view", "schema_governance", "lineage_contract", "read_model"]
}, {
  provider: "logic_run_history",
  module: "platform_dataset_kernel_execution_history",
  label: "Logic Run History",
  capabilities: ["dataset_transaction", "row_event", "active_view", "lineage_contract", "read_model"]
}, {
  provider: "agent_run_history",
  module: "platform_dataset_kernel_execution_history",
  label: "Agent Run History",
  capabilities: ["dataset_transaction", "row_event", "active_view", "lineage_contract", "read_model"]
}];

export const PLATFORM_DATASET_KERNEL_PROVIDER_REGISTRY: PlatformDatasetKernelProviderRegistry = {
  kind: "platform_dataset_kernel_provider_registry",
  version: PLATFORM_DATASET_KERNEL_VERSION,
  adapters: PLATFORM_DATASET_KERNEL_PROVIDER_ADAPTERS
};

const PLATFORM_DATASET_KERNEL_PROVIDER_CAPABILITIES: PlatformDatasetKernelProviderCapability[] = [
  "dataset_transaction",
  "row_event",
  "active_view",
  "schema_governance",
  "lineage_contract",
  "read_model",
  "mirror_governance"
];

export const PLATFORM_DATASET_KERNEL_CAPABILITY_INDEX: PlatformDatasetKernelCapabilityIndex =
  platformDatasetKernelCapabilityIndex(PLATFORM_DATASET_KERNEL_PROVIDER_ADAPTERS);

export const PLATFORM_DATASET_KERNEL: PlatformDatasetKernel = {
  kind: "platform_dataset_kernel",
  version: PLATFORM_DATASET_KERNEL_VERSION,
  contract: PLATFORM_DATASET_KERNEL_CONTRACT,
  providerRegistry: PLATFORM_DATASET_KERNEL_PROVIDER_REGISTRY,
  capabilityIndex: PLATFORM_DATASET_KERNEL_CAPABILITY_INDEX
};

export function platformDatasetKernelProviderAdapter(
  provider: PlatformDatasetKernelProvider
): PlatformDatasetKernelProviderAdapterManifest | undefined {
  return PLATFORM_DATASET_KERNEL_PROVIDER_ADAPTERS.find((adapter) => adapter.provider === provider);
}

export function platformDatasetKernelProviderCapabilities(
  provider: PlatformDatasetKernelProvider
): PlatformDatasetKernelProviderCapability[] {
  return platformDatasetKernelProviderAdapter(provider)?.capabilities ?? [];
}

export function platformDatasetKernelHistoricalWriteContract(
  provider: PlatformDatasetKernelProvider,
  datasetScope: Omit<PlatformDatasetKernelHistoricalWriteContract["dataset"], "datasetId" | "resourceType">
): PlatformDatasetKernelHistoricalWriteContract | undefined {
  const profile = platformDatasetKernelProviderAdapter(provider)?.historicalWrite;
  if (!profile) return undefined;
  return {
    provider,
    dataset: {
      datasetId: profile.datasetId,
      resourceType: profile.resourceType,
      ...datasetScope
    },
    sourceSystem: profile.sourceSystem,
    persistence: { ...profile.persistence },
    diagnostics: { ...profile.diagnostics }
  };
}

export function platformDatasetKernelCapabilityIndex(
  adapters: PlatformDatasetKernelProviderAdapterManifest[]
): PlatformDatasetKernelCapabilityIndex {
  const index = PLATFORM_DATASET_KERNEL_PROVIDER_CAPABILITIES.reduce((accumulator, capability) => {
    accumulator[capability] = [];
    return accumulator;
  }, {} as PlatformDatasetKernelCapabilityIndex);
  for (const adapter of adapters) {
    for (const capability of adapter.capabilities) {
      index[capability].push(adapter.provider);
    }
  }
  return index;
}

export function platformDatasetKernelCatalog(
  kernel: PlatformDatasetKernel = PLATFORM_DATASET_KERNEL
): PlatformDatasetKernelCatalog {
  const coverage = platformKernelCatalogCoverage({
    contractProviders: kernel.contract.providers,
    adapterProviders: kernel.providerRegistry.adapters.map((adapter) => adapter.provider),
    contractPrimitives: kernel.contract.owns,
    capabilityProvidersByPrimitive: kernel.capabilityIndex
  });
  return {
    kind: "platform_dataset_kernel_catalog",
    version: kernel.version,
    kernel,
    providerCount: kernel.providerRegistry.adapters.length,
    capabilityCount: PLATFORM_DATASET_KERNEL_PROVIDER_CAPABILITIES.length,
    coverage,
    capabilities: platformKernelCatalogCapabilitySummaries({
      capabilities: PLATFORM_DATASET_KERNEL_PROVIDER_CAPABILITIES,
      providersByCapability: kernel.capabilityIndex
    })
  };
}

export function platformDatasetKernelProviderAdaptersForCapability(
  capability: PlatformDatasetKernelProviderCapability
): PlatformDatasetKernelProviderAdapterManifest[] {
  return platformDatasetKernelProvidersForCapability(capability).flatMap((provider) => {
    const adapter = platformDatasetKernelProviderAdapter(provider);
    return adapter ? [adapter] : [];
  });
}

export function platformDatasetKernelProvidersForCapability(
  capability: PlatformDatasetKernelProviderCapability
): PlatformDatasetKernelProvider[] {
  return PLATFORM_DATASET_KERNEL_CAPABILITY_INDEX[capability];
}

export function platformDatasetKernelProviderAdapterManifests(
  providers: PlatformDatasetKernelProvider[]
): PlatformDatasetKernelProviderAdapterManifest[] {
  return providers.flatMap((provider) => {
    const adapter = platformDatasetKernelProviderAdapter(provider);
    return adapter ? [adapter] : [];
  });
}

export function platformDatasetKernelProviderRegistryCoverage(): {
  missingProviders: PlatformDatasetKernelProvider[];
  extraProviders: PlatformDatasetKernelProvider[];
} {
  const providers = new Set(PLATFORM_DATASET_KERNEL_CONTRACT.providers);
  const adapters = new Set(PLATFORM_DATASET_KERNEL_PROVIDER_ADAPTERS.map((adapter) => adapter.provider));
  return {
    missingProviders: PLATFORM_DATASET_KERNEL_CONTRACT.providers.filter((provider) => !adapters.has(provider)),
    extraProviders: PLATFORM_DATASET_KERNEL_PROVIDER_ADAPTERS
      .map((adapter) => adapter.provider)
      .filter((provider) => !providers.has(provider))
  };
}
