import {
  PLATFORM_MIRROR_KERNEL_CONTRACT,
  PLATFORM_MIRROR_KERNEL_VERSION
} from "./platform_mirror_kernel_core.js";
import {
  platformKernelCatalogCapabilitySummaries,
  platformKernelCatalogCoverage
} from "./platform_kernel_catalog.js";
import type {
  PlatformMirrorKernel,
  PlatformMirrorKernelCapabilityIndex,
  PlatformMirrorKernelCatalog,
  PlatformMirrorKernelProvider,
  PlatformMirrorKernelProviderAdapterManifest,
  PlatformMirrorKernelProviderCapability,
  PlatformMirrorKernelProviderRegistry
} from "./platform_mirror_kernel_core.js";

export const PLATFORM_MIRROR_KERNEL_PROVIDER_ADAPTERS: PlatformMirrorKernelProviderAdapterManifest[] = [{
  provider: "data_connection_source_mirror",
  module: "platform_mirror_kernel_data_connection",
  label: "Data Connection Source Mirror",
  capabilities: ["source_mirror", "checkpoint", "schema_governance", "governance_snapshot"]
}];

export const PLATFORM_MIRROR_KERNEL_PROVIDER_REGISTRY: PlatformMirrorKernelProviderRegistry = {
  kind: "platform_mirror_kernel_provider_registry",
  version: PLATFORM_MIRROR_KERNEL_VERSION,
  adapters: PLATFORM_MIRROR_KERNEL_PROVIDER_ADAPTERS
};

const PLATFORM_MIRROR_KERNEL_PROVIDER_CAPABILITIES: PlatformMirrorKernelProviderCapability[] = [
  "source_mirror",
  "checkpoint",
  "schema_governance",
  "governance_snapshot"
];

export const PLATFORM_MIRROR_KERNEL_CAPABILITY_INDEX: PlatformMirrorKernelCapabilityIndex =
  platformMirrorKernelCapabilityIndex(PLATFORM_MIRROR_KERNEL_PROVIDER_ADAPTERS);

export const PLATFORM_MIRROR_KERNEL: PlatformMirrorKernel = {
  kind: "platform_mirror_kernel",
  version: PLATFORM_MIRROR_KERNEL_VERSION,
  contract: PLATFORM_MIRROR_KERNEL_CONTRACT,
  providerRegistry: PLATFORM_MIRROR_KERNEL_PROVIDER_REGISTRY,
  capabilityIndex: PLATFORM_MIRROR_KERNEL_CAPABILITY_INDEX
};

export function platformMirrorKernelProviderAdapter(
  provider: PlatformMirrorKernelProvider
): PlatformMirrorKernelProviderAdapterManifest | undefined {
  return PLATFORM_MIRROR_KERNEL_PROVIDER_ADAPTERS.find((adapter) => adapter.provider === provider);
}

export function platformMirrorKernelProviderCapabilities(
  provider: PlatformMirrorKernelProvider
): PlatformMirrorKernelProviderCapability[] {
  return platformMirrorKernelProviderAdapter(provider)?.capabilities ?? [];
}

export function platformMirrorKernelCapabilityIndex(
  adapters: PlatformMirrorKernelProviderAdapterManifest[]
): PlatformMirrorKernelCapabilityIndex {
  const index = PLATFORM_MIRROR_KERNEL_PROVIDER_CAPABILITIES.reduce((accumulator, capability) => {
    accumulator[capability] = [];
    return accumulator;
  }, {} as PlatformMirrorKernelCapabilityIndex);
  for (const adapter of adapters) {
    for (const capability of adapter.capabilities) {
      index[capability].push(adapter.provider);
    }
  }
  return index;
}

export function platformMirrorKernelCatalog(
  kernel: PlatformMirrorKernel = PLATFORM_MIRROR_KERNEL
): PlatformMirrorKernelCatalog {
  const coverage = platformKernelCatalogCoverage({
    contractProviders: kernel.contract.providers,
    adapterProviders: kernel.providerRegistry.adapters.map((adapter) => adapter.provider),
    contractPrimitives: kernel.contract.owns,
    capabilityProvidersByPrimitive: kernel.capabilityIndex
  });
  return {
    kind: "platform_mirror_kernel_catalog",
    version: kernel.version,
    kernel,
    providerCount: kernel.providerRegistry.adapters.length,
    capabilityCount: PLATFORM_MIRROR_KERNEL_PROVIDER_CAPABILITIES.length,
    coverage,
    capabilities: platformKernelCatalogCapabilitySummaries({
      capabilities: PLATFORM_MIRROR_KERNEL_PROVIDER_CAPABILITIES,
      providersByCapability: kernel.capabilityIndex
    })
  };
}

export function platformMirrorKernelProviderAdaptersForCapability(
  capability: PlatformMirrorKernelProviderCapability
): PlatformMirrorKernelProviderAdapterManifest[] {
  return platformMirrorKernelProvidersForCapability(capability).flatMap((provider) => {
    const adapter = platformMirrorKernelProviderAdapter(provider);
    return adapter ? [adapter] : [];
  });
}

export function platformMirrorKernelProvidersForCapability(
  capability: PlatformMirrorKernelProviderCapability
): PlatformMirrorKernelProvider[] {
  return PLATFORM_MIRROR_KERNEL_CAPABILITY_INDEX[capability];
}

export function platformMirrorKernelProviderAdapterManifests(
  providers: PlatformMirrorKernelProvider[]
): PlatformMirrorKernelProviderAdapterManifest[] {
  return providers.flatMap((provider) => {
    const adapter = platformMirrorKernelProviderAdapter(provider);
    return adapter ? [adapter] : [];
  });
}

export function platformMirrorKernelProviderRegistryCoverage(): {
  missingProviders: PlatformMirrorKernelProvider[];
  extraProviders: PlatformMirrorKernelProvider[];
} {
  const providers = new Set(PLATFORM_MIRROR_KERNEL_CONTRACT.providers);
  const adapters = new Set(PLATFORM_MIRROR_KERNEL_PROVIDER_ADAPTERS.map((adapter) => adapter.provider));
  return {
    missingProviders: PLATFORM_MIRROR_KERNEL_CONTRACT.providers.filter((provider) => !adapters.has(provider)),
    extraProviders: PLATFORM_MIRROR_KERNEL_PROVIDER_ADAPTERS
      .map((adapter) => adapter.provider)
      .filter((provider) => !providers.has(provider))
  };
}
