import type { BusinessCapability } from "#shared/business-capability";
import type { ActionTypeDefinition } from "#shared/actions";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { DataConnectionConnectorAdapter } from "../../data_connection/connectors/adapter.js";
import type { PlatformRuntime } from "../runtime/platform_runtime_core.js";
import type { PlatformRuntimeCapabilityDescriptor } from "../runtime/platform_runtime_capabilities.js";
import type {
  PlatformRuntimeAssetPack,
  PlatformRuntimeHomeAction,
  PlatformRuntimeLocalizedText,
  PlatformRuntimeNavigationAsset,
  PlatformRuntimeScenarioAsset,
  PlatformRuntimeToolModule
} from "../runtime/platform_runtime_metadata.js";
import type {
  PlatformDataConnectionObjectRecordExtension,
  PlatformObjectProviderRegistryExtension,
  PlatformRuntimeServices
} from "../runtime/platform_runtime_services.js";
import type { PlatformRouteContribution } from "../../http/platform_route_registry.js";
import type { PlatformGovernedWriteExecutorBinding } from "../../actions/proposals/write_proposal_service.js";
import type { PlatformOperationContribution } from "../../platform/operations/platform_operation_registry.js";
import type { OntologyNativeObjectSourceProviderFactory } from "../../ontology/sources/ontology_native_object_source_provider.js";

export interface PlatformSourceSystemDescriptor {
  id: string;
  name: PlatformRuntimeLocalizedText;
  description?: PlatformRuntimeLocalizedText;
}

export interface PlatformPluginAssetContributions {
  sections?: PlatformRuntimeNavigationAsset[];
  applications?: PlatformRuntimeNavigationAsset[];
  homeActions?: PlatformRuntimeHomeAction[];
  scenarioAssets?: PlatformRuntimeScenarioAsset[];
  assetPacks?: PlatformRuntimeAssetPack[];
  toolModules?: PlatformRuntimeToolModule[];
}

export interface PlatformPluginDescriptor {
  id: string;
  version?: string;
  title: PlatformRuntimeLocalizedText;
  description?: PlatformRuntimeLocalizedText;
  sourceSystem?: PlatformSourceSystemDescriptor;
  capabilities?: PlatformRuntimeCapabilityDescriptor[];
  services?: Partial<PlatformRuntimeServices> | ((services: PlatformRuntimeServices) => Partial<PlatformRuntimeServices>);
  operationContributions?: (services: Readonly<PlatformRuntimeServices>) => PlatformOperationContribution[];
  actionContributions?: (runtime: PlatformRuntime) => ActionTypeDefinition[];
  governedWriteExecutorContributions?: (runtime: PlatformRuntime) => PlatformGovernedWriteExecutorBinding[];
  dataConnectionConnectorAdapters?: (runtime: PlatformRuntime) => DataConnectionConnectorAdapter[];
  ontologyContributions?: (runtime: PlatformRuntime) => Array<Pick<OntologyRegistryResponse, "dataSources" | "objectTypes" | "links" | "queryPatterns">>;
  dataConnectionObjectRecordExtensions?: (runtime: PlatformRuntime) => PlatformDataConnectionObjectRecordExtension[];
  objectProviderRegistryExtensions?: (runtime: PlatformRuntime) => PlatformObjectProviderRegistryExtension[];
  ontologyObjectSourceContributions?: (runtime: PlatformRuntime) => OntologyNativeObjectSourceProviderFactory[];
  routes?: PlatformRouteContribution[];
  routeContext?: (runtime: PlatformRuntime) => unknown;
  assets?: PlatformPluginAssetContributions;
  businessCapabilities?: BusinessCapability[];
}

export interface PlatformPluginSummary {
  id: string;
  version?: string;
  hasOperationContributions?: boolean;
  title: PlatformRuntimeLocalizedText;
  description?: PlatformRuntimeLocalizedText;
  sourceSystem?: PlatformSourceSystemDescriptor;
  capabilityIds: string[];
  routeIds: string[];
  businessCapabilityIds: string[];
}

export function platformPluginSummary(plugin: PlatformPluginDescriptor): PlatformPluginSummary {
  return {
    id: plugin.id,
    ...(plugin.version ? { version: plugin.version } : {}),
    ...(plugin.operationContributions ? { hasOperationContributions: true } : {}),
    title: plugin.title,
    description: plugin.description,
    sourceSystem: plugin.sourceSystem,
    capabilityIds: plugin.capabilities?.map((capability) => capability.id) ?? [],
    routeIds: plugin.routes?.map((route) => route.id) ?? [],
    businessCapabilityIds: plugin.businessCapabilities?.map((capability) => capability.id) ?? []
  };
}
