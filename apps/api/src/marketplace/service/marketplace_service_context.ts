import type { FoundryConfigValidationContext } from "../../platform/foundry-config/foundry_config.js";
import type { ActionTypeRegistryResponse } from "#shared/actions";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformActionRegistryScope, PlatformAipControlService, PlatformFoundryConfigService, PlatformLogicService,
  PlatformPipelineService, PlatformToolService, PlatformWorkshopService, PlatformCodeService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformObjectService, PlatformSimulationService } from "../../core/runtime/services/platform_runtime_object_services.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformModelResourceRegistryService } from "../../platform/model-resources/platform_model_resource_registry.js";
import type { PlatformAgentStudioService } from "../../platform/agents/platform_agent_contract.js";
import type { DeveloperApplicationService } from "../../platform/developer-applications/developer_application_service.js";
import type { DataConnectionService } from "../../data_connection/service_contract.js";
import type { MarketplaceProductTransferDownloadRegistry } from "../products/marketplace_product_transfer_download.js";
import type { MarketplaceFoundryProductStatusReporter } from "../products/marketplace_foundry_product_reporting.js";
import type { MarketplaceConnectedHubClient } from "../hubs/marketplace_connected_hubs.js";
import type { PlatformSecretStore } from "../../platform/secrets/platform_secret_store.js";

/** Marketplace composition dependencies, separate from service implementation and transport identity. */
export type PlatformMarketplaceContext = FoundryConfigValidationContext & {
  foundryConfig?: PlatformFoundryConfigService;
  workshop?: PlatformWorkshopService;
  workshopProjects?: PlatformProjectService;
  dataConnection?: Pick<DataConnectionService, "registry">;
  dataConnectionProjects?: PlatformProjectService;
  simulation?: Pick<PlatformSimulationService, "getScenario" | "listScenarios" | "listRuns">;
  scenarioProjects?: PlatformProjectService;
  projectResources?: PlatformProjectService;
  pipelineBuilds?: Pick<PlatformPipelineService, "workspace" | "deployWorkspace">;
  vertexProjects?: PlatformProjectService;
  vertexObjects?: Pick<PlatformObjectService,
    "getSavedObjectSet" | "planSavedObjectSetInstallation"
  >;
  code?: Pick<PlatformCodeService, "forTenant">;
  actionRegistryForScope?: (
    scope: PlatformActionRegistryScope & PlatformTenantScope
  ) => Promise<ActionTypeRegistryResponse>;
  ontologyRegistryForScope?: (
    scope: PlatformActionRegistryScope & PlatformTenantScope
  ) => Promise<OntologyRegistryResponse>;
  aipControl?: Pick<PlatformAipControlService, "readSettings">;
  modelResources?: PlatformModelResourceRegistryService;
  agents?: Pick<PlatformAgentStudioService, "list" | "get">;
  agentProjects?: PlatformProjectService;
  logic?: Pick<PlatformLogicService, "getDraft">;
  logicProjects?: PlatformProjectService;
  runtimePluginOperations?: () => import("../../core/runtime/plugins/platform_runtime_plugin_operations.js").RuntimePluginOperationLifecycle | undefined;
  tools?: PlatformToolService;
  developerApplications?: DeveloperApplicationService;
  productTransferSigningKey?: string;
  productTransferSigningKeyId?: string;
  productTransferTrustedKeys?: string;
  productTransferDownloads?: MarketplaceProductTransferDownloadRegistry;
  installationSchedulerStatus?: () => (
    import("../installation/marketplace_installation_reconciliation_scheduler.js")
      .MarketplaceInstallationReconciliationSchedulerStatus & { started: boolean }
  ) | undefined;
  foundryProductStatusReporter?: MarketplaceFoundryProductStatusReporter;
  connectedHubClient?: MarketplaceConnectedHubClient;
  connectedHubSecrets?: PlatformSecretStore;
};
