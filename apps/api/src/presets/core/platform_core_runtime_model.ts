import type { OntologyDataSourceDefinition, OntologyRegistryResponse } from "#shared/ontology";
import type { ActionTypeDefinition } from "#shared/actions";
import type { DataConnectionConnectorAdapter } from "../../data_connection/connectors/adapter.js";
import type { MarketplaceCatalogSeed } from "#shared/marketplace";
import type { MarketplaceFoundryProductStatusReporter } from "../../marketplace/products/marketplace_foundry_product_reporting.js";
import type { MarketplaceConnectedHubClient } from "../../marketplace/hubs/marketplace_connected_hubs.js";
import type {
  PlatformDataConnectionObjectRecordExtension,
  PlatformObjectProviderRegistryScope,
  PlatformObjectProviderRegistryResponse,
  PlatformObjectProviderRegistryExtension,
  PlatformObjectRecord
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformRuntime, PlatformRuntimeCompositionOptions } from "../../core/runtime/platform_runtime_core.js";
import type {
  PlatformActionSideEffectDispatcher,
  PlatformGovernedWriteExecutorBinding
} from "../../actions/proposals/write_proposal_service.js";
import type { PlatformActionScheduleService } from "../../actions/execution/action_side_effect_dispatcher.js";
import type { PlatformActionBranchService } from "../../actions/branching/action_branch_service.js";

export class PlatformCoreServiceError extends Error {
  constructor(message: string, readonly status = 404) {
    super(message);
  }
}

export interface PlatformCoreRuntimeServiceOptions extends PlatformRuntimeCompositionOptions {
  runtimeId: string;
  sourceConnector: string;
  sourceSystem: string;
  presetEnvHint: string;
  logicVersion: string;
  organizationId?: string;
  defaultSpaceId?: string;
  enableFoundryCoreServices?: boolean;
  marketplaceCatalog?: MarketplaceCatalogSeed;
  /** Real Apollo/provider adapter; omitted by default so readiness fails closed for managed products. */
  marketplaceFoundryProductStatusReporter?: MarketplaceFoundryProductStatusReporter;
  /** Real Apollo hub adapter; no endpoint is inferred when omitted. */
  marketplaceConnectedHubClient?: MarketplaceConnectedHubClient;
  actionTypes?: ActionTypeDefinition[];
  actionRuntimeAuthority?: import("../../actions/registry/action_runtime_authority.js").ActionRuntimeAuthority;
  governedWriteExecutorBindings?: PlatformGovernedWriteExecutorBinding[];
  actionSideEffectDispatcher?: PlatformActionSideEffectDispatcher;
  actionScheduleService?: PlatformActionScheduleService;
  actionBranchService?: PlatformActionBranchService;
  dataConnectionConnectorAdapters?: DataConnectionConnectorAdapter[];
  dataConnectionSourceRuntimeAuthority?: import("../../data_connection/scope/source_runtime_authority.js").ResolveDataConnectionSourceRuntimeAuthority;
  ontologyRegistry?: (scope?: PlatformObjectProviderRegistryScope) => OntologyRegistryResponse;
  ontologyDataSourceExtensions?: OntologyDataSourceDefinition[] | (() => OntologyDataSourceDefinition[]);
  objectRecords?: PlatformObjectRecord[] | (() => PlatformObjectRecord[]);
  objectProviderRegistry?: PlatformObjectProviderRegistryResponse;
  objectRecordExtensions?: Array<(ontology: OntologyRegistryResponse) => PlatformObjectRecord[]>;
  dataConnectionObjectRecordExtensions?: PlatformDataConnectionObjectRecordExtension[];
  ontologyObjectSourceProviders?: import("../../ontology/sources/ontology_native_object_source_provider.js").OntologyNativeObjectSourceProviderFactory[];
  objectProviderRegistryExtensions?: PlatformObjectProviderRegistryExtension[];
  runtime?: () => PlatformRuntime;
}

export const DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS: PlatformCoreRuntimeServiceOptions = {
  runtimeId: "platform-demo",
  sourceConnector: "none",
  sourceSystem: "local-platform",
  presetEnvHint: "PLATFORM_PRESET_ID=platform-demo",
  logicVersion: "platform-demo-logic-v1",
  enableFoundryCoreServices: false
};

export function nowIso(): string {
  return new Date().toISOString();
}

export function localized(defaultText: string, zhCN: string, jaJP?: string) {
  return {
    default: defaultText,
    translations: {
      "zh-CN": zhCN,
      ...(jaJP ? { "ja-JP": jaJP } : {})
    }
  };
}
