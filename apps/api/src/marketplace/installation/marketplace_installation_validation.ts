import type { FoundryConfigValidationContext } from "../../platform/foundry-config/foundry_config.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { projectContextFilters, type PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";
import type {
  MarketplaceCatalogSeed,
  MarketplaceInstallation,
  MarketplaceInstallationBatchReference,
  MarketplaceInstallationPreflightResponse,
  MarketplaceInstallRequest,
  MarketplaceOntologyObjectTypePackage,
  MarketplaceProduct,
} from "#shared/marketplace";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformPipelineService,
  PlatformToolService,
} from "../../core/runtime/platform_runtime_services.js";
import type { MarketplaceModelResourceRuntimeContext } from "../installers/marketplace_model_resource_installer.js";
import type { MarketplaceAgentResourceRuntimeContext } from "../installers/marketplace_agent_resource_installer.js";
import type { MarketplaceFunctionResourceRuntimeContext } from "../installers/marketplace_function_resource_installer.js";
import type { MarketplaceWorkshopResourceRuntimeContext } from "../installers/marketplace_workshop_resource_installer.js";
import type { MarketplaceDataSourceResourceRuntimeContext } from "../installers/marketplace_data_source_resource_installer.js";
import type { MarketplaceScenarioResourceRuntimeContext } from "../installers/marketplace_scenario_resource_installer.js";
import type { MarketplaceCodeTemplateResourceRuntimeContext } from "../installers/marketplace_code_template_resource_installer.js";
import type { MarketplaceProjectFileResourceRuntimeContext } from "../installers/marketplace_project_file_resource_installer.js";
import type { MarketplacePipelineResourceRuntimeContext } from "../installers/marketplace_pipeline_resource_installer.js";
import type { MarketplaceVertexGraphResourceRuntimeContext } from "../installers/marketplace_vertex_graph_resource_installer.js";
import type { MarketplaceDeveloperApplicationRuntimeContext } from "../installers/marketplace_developer_application_installer.js";
import {
  getMarketplaceProduct,
  resolveMarketplaceInputPresets,
  validateMarketplaceInputs,
  withMarketplaceCatalog,
} from "../core/marketplace_product_contract.js";
import { validateMarketplaceProductPackage } from "../packages/marketplace_product_package_validation.js";
import { marketplaceInstallationPreflightResult } from "../core/marketplace_preflight_orchestration.js";
import {
  MARKETPLACE_INSTALLATION_FULL_READ_MAX_ROWS,
  getMarketplaceInstallationByIdInternal,
  listInstallationsInternal,
  marketplaceTenantScope,
  requireMarketplacePersistence,
} from "../core/marketplace_installation_repository.js";
import { readMarketplaceInstallationValidationState } from "../core/marketplace_read_concurrency.js";
import {
  marketplaceInstallationModeForRequest,
  resolveMarketplaceInstallationTransition,
  validateMarketplaceProductInstallationMode,
} from "./marketplace_installation_transition.js";
import type { MarketplaceFoundryProductExecution } from "../products/marketplace_foundry_products.js";
import { MarketplaceError } from "../core/marketplace_error.js";

export type MarketplaceContext = PlatformProjectContextFilters & PlatformTenantScope;

export interface MarketplaceRuntimeContext
  extends FoundryConfigValidationContext,
    MarketplaceModelResourceRuntimeContext,
    MarketplaceAgentResourceRuntimeContext,
    MarketplaceFunctionResourceRuntimeContext,
    MarketplaceWorkshopResourceRuntimeContext,
    MarketplaceDataSourceResourceRuntimeContext,
    MarketplaceScenarioResourceRuntimeContext,
    MarketplaceCodeTemplateResourceRuntimeContext,
    MarketplaceProjectFileResourceRuntimeContext,
    MarketplacePipelineResourceRuntimeContext,
    MarketplaceDeveloperApplicationRuntimeContext,
    MarketplaceVertexGraphResourceRuntimeContext {
  runtimePluginOperations?: () => import("../../core/runtime/plugins/platform_runtime_plugin_operations.js").RuntimePluginOperationLifecycle | undefined;
  tools?: PlatformToolService;
  pipelineBuilds?: Pick<PlatformPipelineService, "workspace" | "deployWorkspace">;
  /** Server-derived, request-scoped authority for Pipeline Ontology outputs. */
  pipelineOntologyAuthorization?: import("../../core/runtime/platform_runtime_services.js").PlatformPipelineOntologyAuthorization;
  ontologyRegistryForScope?: (
    scope: MarketplaceContext
  ) => OntologyRegistryResponse | Promise<OntologyRegistryResponse>;
}

export interface MarketplaceExecutionOptions {
  plannedOntologyObjects?: MarketplaceOntologyObjectTypePackage[];
  plannedUpstreamProducts?: MarketplaceProduct[];
  /** Server-verified existing installations selected as linked-product references. */
  linkedInstallations?: MarketplaceInstallation[];
  batch?: MarketplaceInstallationBatchReference;
  /** Server-only authority propagated from an authenticated project route. */
  projectAccess?: PlatformProjectAccessOptions;
  /** Server-only Apollo/artifact delivery metadata for portable Foundry products. */
  foundryProduct?: MarketplaceFoundryProductExecution;
}

export async function listMarketplaceInstallationValidationState(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  installationScope: MarketplaceContext,
  product: MarketplaceProduct,
  request: MarketplaceInstallRequest,
  identity?: { installationId: string },
): Promise<MarketplaceInstallation[]> {
  const exactInstallationIds = new Set<string>();
  if (identity?.installationId) exactInstallationIds.add(identity.installationId);
  const sourceInstallationId = marketplaceStringValue(request.sourceInstallationId);
  if (sourceInstallationId) exactInstallationIds.add(sourceInstallationId);
  const inputValues = request.inputValues ?? {};
  const inputIds = new Set(product.inputs
    .filter((input) => input.type === "marketplace_resource" && Boolean(marketplaceStringValue(inputValues[input.id])))
    .map((input) => input.id));
  const dependencyProductIds = [...new Set((product.linkedProducts ?? [])
    .filter((link) => link.resourceMappings?.some((mapping) => inputIds.has(mapping.inputId)))
    .map((link) => link.upstreamProductId)
    .filter(Boolean))].sort();
  return readMarketplaceInstallationValidationState({
    dependencyProductIds,
    exactInstallationIds: [...exactInstallationIds],
    projectId: installationScope.projectId,
    listInstalledByProductId: (productId) => listInstallationsInternal(
      storage,
      persistence,
      installationScope,
      { productId, statuses: ["installed"] },
      MARKETPLACE_INSTALLATION_FULL_READ_MAX_ROWS,
    ),
    getExactInstallation: (installationId) => getMarketplaceInstallationByIdInternal(
      storage,
      persistence,
      installationScope,
      installationId,
    ),
  });
}

export async function listMarketplaceInstallationValidationStateForRequest(
  product: MarketplaceProduct,
  request: MarketplaceInstallRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceContext = {},
): Promise<MarketplaceInstallation[]> {
  const persistenceService = requireMarketplacePersistence(persistence);
  const projectId = marketplaceInstallationProjectId(request, filters);
  return listMarketplaceInstallationValidationState(
    storage,
    persistenceService,
    { ...marketplaceTenantScope(filters), projectId },
    product,
    request,
  );
}

export function marketplaceStringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function marketplaceInstallationProjectId(
  request: MarketplaceInstallRequest,
  filters: MarketplaceContext,
): string {
  const scopedProjectId = projectContextFilters(filters).projectId;
  const requestProjectId = marketplaceStringValue(request.projectId);
  if (scopedProjectId && requestProjectId && scopedProjectId !== requestProjectId) {
    throw new MarketplaceError("marketplace installation projectId does not match request scope", 403);
  }
  const projectId = scopedProjectId || requestProjectId;
  if (!projectId) throw new MarketplaceError("marketplace installation requires projectId", 400);
  return projectId;
}

export async function preflightMarketplaceProductInstallation(
  catalogSeed: MarketplaceCatalogSeed,
  request: MarketplaceInstallRequest,
  filters: MarketplaceContext = {},
  context: MarketplaceRuntimeContext = {},
  existingInstallations: MarketplaceInstallation[] = [],
  plannedOntologyObjects: MarketplaceOntologyObjectTypePackage[] = [],
  plannedUpstreamProducts: MarketplaceProduct[] = [],
): Promise<MarketplaceInstallationPreflightResponse> {
  const catalog = withMarketplaceCatalog(catalogSeed);
  const product = getMarketplaceProduct(marketplaceStringValue(request.productId), catalog, request.version);
  const projectId = marketplaceInstallationProjectId(request, filters);
  const transition = resolveMarketplaceInstallationTransition(product, projectId, request, existingInstallations);
  const sourceInstallation = transition.sourceInstallationId
    ? existingInstallations.find((installation) => installation.installationId === transition.sourceInstallationId)
    : undefined;
  const effectiveRequest: MarketplaceInstallRequest = {
    ...request,
    ...resolveMarketplaceInputPresets(product, request, sourceInstallation),
  };
  validateMarketplaceInputs(product, effectiveRequest, catalog, projectId, existingInstallations, plannedUpstreamProducts);
  validateMarketplaceProductPackage(product);
  validateMarketplaceProductInstallationMode(
    product,
    transition,
    existingInstallations,
    marketplaceInstallationModeForRequest(product, request),
  );
  const response = (await marketplaceInstallationPreflightResult(
    product,
    projectId,
    effectiveRequest,
    filters,
    context,
    plannedOntologyObjects,
  )).response;
  return { ...response, transition };
}
