export type MarketplaceRuntimeActivationStatus =
  | "not_required"
  | "active"
  | "failed_registry_activation"
  | "requires_registry_activation"
  | "requires_restart";

export interface MarketplaceRuntimePluginPackage {
  pluginId: string;
  module: string;
  exportName?: string;
  moduleSha256?: string;
  descriptorVersion?: string;
}

export interface MarketplaceRuntimeActivation {
  status: MarketplaceRuntimeActivationStatus;
  /** Fresh live activation epoch; pending registrations never grant operation access. */
  activationId?: string;
  operationApiNames?: string[];
  capabilityIds: string[];
  reason: string;
  plugin?: MarketplaceRuntimePluginPackage;
  registrySource?: string;
  configuredPluginIds?: string[];
  loadedPluginIds?: string[];
}
