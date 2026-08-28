export type PlatformKernelCatalogCoverageStatus = "ready" | "partial";

export interface PlatformKernelCatalogCapabilitySummary<
  Capability extends string,
  Provider extends string
> {
  capability: Capability;
  providers: Provider[];
  providerCount: number;
}

export interface PlatformKernelCatalogCapabilitySummaryInput<
  Capability extends string,
  Provider extends string
> {
  capabilities: Capability[];
  providersByCapability: Record<Capability, Provider[]>;
}

export interface PlatformKernelCatalogCoverage<
  Provider extends string,
  ContractPrimitive extends string
> {
  status: PlatformKernelCatalogCoverageStatus;
  missingProviders: Provider[];
  extraProviders: Provider[];
  uncoveredContractPrimitives: ContractPrimitive[];
}

export interface PlatformKernelCatalogCoverageInput<
  Provider extends string,
  ContractPrimitive extends string
> {
  contractProviders: Provider[];
  adapterProviders: Provider[];
  contractPrimitives: ContractPrimitive[];
  capabilityProvidersByPrimitive: Record<ContractPrimitive, Provider[]>;
}

export function platformKernelCatalogCoverage<
  Provider extends string,
  ContractPrimitive extends string
>(
  input: PlatformKernelCatalogCoverageInput<Provider, ContractPrimitive>
): PlatformKernelCatalogCoverage<Provider, ContractPrimitive> {
  const contractProviderSet = new Set(input.contractProviders);
  const adapterProviderSet = new Set(input.adapterProviders);
  const missingProviders = input.contractProviders.filter((provider) => !adapterProviderSet.has(provider));
  const extraProviders = input.adapterProviders.filter((provider) => !contractProviderSet.has(provider));
  const uncoveredContractPrimitives = input.contractPrimitives.filter((capability) =>
    input.capabilityProvidersByPrimitive[capability].length === 0
  );

  return {
    status: missingProviders.length || extraProviders.length || uncoveredContractPrimitives.length ? "partial" : "ready",
    missingProviders,
    extraProviders,
    uncoveredContractPrimitives
  };
}

export function platformKernelCatalogCapabilitySummaries<
  Capability extends string,
  Provider extends string
>(
  input: PlatformKernelCatalogCapabilitySummaryInput<Capability, Provider>
): Array<PlatformKernelCatalogCapabilitySummary<Capability, Provider>> {
  return input.capabilities.map((capability) => {
    const providers = input.providersByCapability[capability];
    return {
      capability,
      providers,
      providerCount: providers.length
    };
  });
}
