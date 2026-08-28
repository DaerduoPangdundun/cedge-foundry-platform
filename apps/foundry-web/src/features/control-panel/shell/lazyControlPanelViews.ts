import { lazy } from "react";

export const AdvancedSettings = lazy(() =>
  import("../model-registry/ModelRegistry").then((module) => ({ default: module.AdvancedSettings }))
);
export const ModelCredentialInventory = lazy(() =>
  import("../model-registry/ModelRegistry").then((module) => ({ default: module.ModelCredentialInventory }))
);
export const ModelRegistry = lazy(() =>
  import("../model-registry/ModelRegistry").then((module) => ({ default: module.ModelRegistry }))
);
export const ProviderConnectionRegistry = lazy(() =>
  import("../model-registry/ModelRegistry").then((module) => ({ default: module.ProviderConnectionRegistry }))
);

export const ControlPanelActionRegistry = lazy(() =>
  import("../panels/ActionRegistryPanel").then((module) => ({ default: module.ControlPanelActionRegistry }))
);
export const ControlPanelApprovals = lazy(() =>
  import("../panels/ApprovalsPanel").then((module) => ({ default: module.ControlPanelApprovals }))
);
export const ControlPanelAuditLog = lazy(() =>
  import("../panels/AuditLogPanel").then((module) => ({ default: module.ControlPanelAuditLog }))
);
export const ControlPanelAuthentication = lazy(() =>
  import("../panels/authentication/AuthenticationPanel").then((module) => ({ default: module.ControlPanelAuthentication }))
);
export const ControlPanelCodeWorkbookProfiles = lazy(() =>
  import("../panels/CodeWorkbookProfilesPanel").then((module) => ({ default: module.ControlPanelCodeWorkbookProfiles }))
);
export const ControlPanelContentSecurityPolicy = lazy(() =>
  import("../panels/ContentSecurityPolicyPanel").then((module) => ({ default: module.ControlPanelContentSecurityPolicy }))
);
export const ControlPanelContactInformation = lazy(() =>
  import("../panels/ContactInformationPanel").then((module) => ({ default: module.ControlPanelContactInformation }))
);
export const ControlPanelDataConnectionGovernance = lazy(() =>
  import("../panels/DataConnectionGovernancePanel").then((module) => ({ default: module.ControlPanelDataConnectionGovernance }))
);
export const ControlPanelEmailSettings = lazy(() =>
  import("../panels/EmailSettingsPanel").then((module) => ({ default: module.ControlPanelEmailSettings }))
);
export const ControlPanelFoundrySuite = lazy(() =>
  import("../panels/FoundrySuitePanel").then((module) => ({ default: module.ControlPanelFoundrySuite }))
);
export const ControlPanelGovernanceOverview = lazy(() =>
  import("../panels/GovernanceOverviewPanel").then((module) => ({ default: module.ControlPanelGovernanceOverview }))
);
export const ControlPanelLogicGovernance = lazy(() =>
  import("../panels/LogicGovernancePanel").then((module) => ({ default: module.ControlPanelLogicGovernance }))
);
export const ControlPanelLongTurnMemory = lazy(() =>
  import("../long-turn-memory/LongTurnMemoryPanel").then((module) => ({ default: module.ControlPanelLongTurnMemory }))
);
export const ControlPanelModelingObjective = lazy(() =>
  import("../panels/ModelingObjectivePanel").then((module) => ({ default: module.ControlPanelModelingObjective }))
);
export const ControlPanelNetworkEgress = lazy(() =>
  import("../panels/NetworkEgressPanel").then((module) => ({ default: module.ControlPanelNetworkEgress }))
);
export const ControlPanelObjectDatabases = lazy(() =>
  import("../panels/ObjectDatabasesPanel").then((module) => ({ default: module.ControlPanelObjectDatabases }))
);
export const ControlPanelOrganizationPermissions = lazy(() =>
  import("../panels/permissions/OrganizationPermissionsPanel").then((module) => ({ default: module.ControlPanelOrganizationPermissions }))
);
export const ControlPanelPersistence = lazy(() =>
  import("../panels/PersistencePanel").then((module) => ({ default: module.ControlPanelPersistence }))
);
export const ControlPanelPlatformExperience = lazy(() =>
  import("../panels/PlatformExperiencePanel").then((module) => ({ default: module.ControlPanelPlatformExperience }))
);
export const ControlPanelPluginRegistry = lazy(() =>
  import("../panels/PluginRegistryPanel").then((module) => ({ default: module.ControlPanelPluginRegistry }))
);
export const ControlPanelResourceManagement = lazy(() =>
  import("../panels/ResourceManagementPanel").then((module) => ({ default: module.ControlPanelResourceManagement }))
);
export const ControlPanelRemoteMarketplaceStores = lazy(() =>
  import("../marketplace/RemoteMarketplaceStoresPanel").then((module) => ({ default: module.ControlPanelRemoteMarketplaceStores }))
);
export const ControlPanelFoundryProducts = lazy(() =>
  import("../marketplace/FoundryProductsPanel").then((module) => ({ default: module.ControlPanelFoundryProducts }))
);
export const ControlPanelConnectedHubs = lazy(() =>
  import("../marketplace/ConnectedHubsPanel").then((module) => ({ default: module.ControlPanelConnectedHubs }))
);
export const ControlPanelRuntimeCapabilities = lazy(() =>
  import("../panels/RuntimeCapabilitiesPanel").then((module) => ({ default: module.ControlPanelRuntimeCapabilities }))
);
export const ControlPanelSimulationPlanning = lazy(() =>
  import("../panels/SimulationPlanningPanel").then((module) => ({ default: module.ControlPanelSimulationPlanning }))
);
export const ControlPanelServiceAccounts = lazy(() =>
  import("../panels/service-accounts/ServiceAccountsPanel").then((module) => ({ default: module.ControlPanelServiceAccounts }))
);
export const ControlPanelSessionManagement = lazy(() =>
  import("../panels/SessionManagementPanel").then((module) => ({ default: module.ControlPanelSessionManagement }))
);
export const ControlPanelToolboxRegistry = lazy(() =>
  import("../panels/ToolboxRegistryPanel").then((module) => ({ default: module.ControlPanelToolboxRegistry }))
);
export const ControlPanelUserActivityMetrics = lazy(() =>
  import("../panels/UserActivityMetricsPanel").then((module) => ({ default: module.ControlPanelUserActivityMetrics }))
);
