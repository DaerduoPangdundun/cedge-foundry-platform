import type {
  MarketplaceActivationStatus,
  MarketplaceInstallation,
  MarketplaceProduct,
  MarketplaceProductInstallationMode,
  MarketplaceRuntimeActivation
} from "#shared/marketplace";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { MarketplaceRuntimeContext } from "../core/marketplace.js";
import { marketplaceInstallationResourceStates } from "../packages/marketplace_resource_manifest.js";
import { prepareMarketplaceAgentResourceInstallation } from "../installers/marketplace_agent_resource_installer.js";
import { prepareMarketplaceCodeTemplateResourceInstallation } from "../installers/marketplace_code_template_resource_installer.js";
import { prepareMarketplaceDataSourceResourceInstallation } from "../installers/marketplace_data_source_resource_installer.js";
import {
  materializeMarketplaceDeveloperApplications,
  marketplaceDeveloperApplicationTemplateParameters
} from "../installers/marketplace_developer_application_installer.js";
import { prepareMarketplaceFunctionResourceInstallation } from "../installers/marketplace_function_resource_installer.js";
import { prepareMarketplaceModelResourceInstallation } from "../installers/marketplace_model_resource_installer.js";
import { prepareMarketplacePipelineResourceInstallation } from "../installers/marketplace_pipeline_resource_installer.js";
import { prepareMarketplaceProjectFileResourceInstallation } from "../installers/marketplace_project_file_resource_installer.js";
import { prepareMarketplaceScenarioResourceInstallation } from "../installers/marketplace_scenario_resource_installer.js";
import { prepareMarketplaceVertexGraphResourceInstallation } from "../installers/marketplace_vertex_graph_resource_installer.js";
import { prepareMarketplaceWorkshopResourceInstallation } from "../installers/marketplace_workshop_resource_installer.js";

export interface MarketplaceInstallationResourcePlanOptions {
  active: boolean;
  actor: string;
  appRoot: string;
  context: MarketplaceRuntimeContext;
  inputValues: MarketplaceInstallation["inputValues"];
  installationId: string;
  installationMode: MarketplaceProductInstallationMode | undefined;
  persistence: PlatformPersistenceService;
  product: MarketplaceProduct;
  projectId: string;
  sourceInstallation?: MarketplaceInstallation;
  storage: PlatformStorageOptions;
  tenant: PlatformTenantScope;
  functionResolutions: NonNullable<MarketplaceInstallation["functionResolutions"]>;
  /** Stage portable data and read-only Functions so Action Test Runs can precede publication. */
  stageValidationResources?: boolean;
}

/**
 * Prepares every non-governed Marketplace resource as one transaction plan.
 * Keeping the resource families together makes install and reconciliation use
 * the same ordering, dependency wiring, and persistence operations.
 */
export async function prepareMarketplaceInstallationResourcePlan(
  options: MarketplaceInstallationResourcePlanOptions
) {
  if (!options.active) {
    const pipelinePlan = options.stageValidationResources
      ? await prepareMarketplacePipelineResourceInstallation(
          options.product,
          options.installationId,
          options.projectId,
          options.actor,
          options.storage,
          options.persistence,
          options.tenant,
          options.context,
          options.inputValues
        )
      : undefined;
    const functionPlan = options.stageValidationResources
      ? await prepareMarketplaceFunctionResourceInstallation(
          options.appRoot,
          options.product,
          options.installationId,
          options.projectId,
          options.actor,
          options.storage,
          options.persistence,
          options.tenant,
          options.context,
          options.functionResolutions
        )
      : undefined;
    return {
      model: undefined,
      agent: undefined,
      workshop: undefined,
      dataSource: undefined,
      scenario: undefined,
      vertexGraph: undefined,
      projectFile: undefined,
      pipeline: pipelinePlan,
      developerApplicationStates: undefined,
      codeTemplate: undefined,
      function: functionPlan
    };
  }

  const {
    actor,
    appRoot,
    context,
    functionResolutions,
    inputValues,
    installationId,
    installationMode,
    persistence,
    product,
    projectId,
    sourceInstallation,
    storage,
    tenant
  } = options;
  const model = await prepareMarketplaceModelResourceInstallation(
    appRoot,
    product,
    actor,
    storage,
    persistence,
    tenant,
    context
  );
  const agent = await prepareMarketplaceAgentResourceInstallation(
    product,
    installationId,
    projectId,
    actor,
    storage,
    persistence,
    tenant,
    context
  );
  const workshop = await prepareMarketplaceWorkshopResourceInstallation(
    product,
    installationId,
    projectId,
    actor,
    storage,
    persistence,
    tenant,
    context,
    functionResolutions
  );
  const dataSource = await prepareMarketplaceDataSourceResourceInstallation(
    product,
    installationId,
    projectId,
    actor,
    storage,
    persistence,
    tenant,
    context
  );
  const scenario = await prepareMarketplaceScenarioResourceInstallation(
    product,
    installationId,
    projectId,
    actor,
    storage,
    persistence,
    tenant,
    context
  );
  const vertexGraph = await prepareMarketplaceVertexGraphResourceInstallation(
    product,
    installationId,
    projectId,
    actor,
    storage,
    persistence,
    tenant,
    context,
    inputValues
  );
  const projectFile = await prepareMarketplaceProjectFileResourceInstallation(
    product,
    installationId,
    projectId,
    actor,
    storage,
    persistence,
    tenant,
    context
  );
  const pipeline = await prepareMarketplacePipelineResourceInstallation(
    product,
    installationId,
    projectId,
    actor,
    storage,
    persistence,
    tenant,
    context,
    inputValues
  );
  const developerApplicationStates = await materializeMarketplaceDeveloperApplications(
    product,
    sourceInstallation?.installationId ?? installationId,
    projectId,
    inputValues,
    tenant,
    context,
    sourceInstallation
  );
  const codeTemplateApplicationParameters = await marketplaceDeveloperApplicationTemplateParameters(
    product,
    developerApplicationStates,
    projectId,
    tenant,
    context
  );
  const codeTemplate = await prepareMarketplaceCodeTemplateResourceInstallation(
    product,
    installationId,
    projectId,
    actor,
    storage,
    persistence,
    tenant,
    {
      ...context,
      ...(codeTemplateApplicationParameters ? { codeTemplateApplicationParameters } : {})
    },
    installationMode,
    inputValues
  );
  const functionPlan = await prepareMarketplaceFunctionResourceInstallation(
    appRoot,
    product,
    installationId,
    projectId,
    actor,
    storage,
    persistence,
    tenant,
    context,
    functionResolutions
  );

  return {
    model,
    agent,
    workshop,
    dataSource,
    scenario,
    vertexGraph,
    projectFile,
    pipeline,
    developerApplicationStates,
    codeTemplate,
    function: functionPlan
  };
}

export type MarketplaceInstallationResourcePlan = Awaited<
  ReturnType<typeof prepareMarketplaceInstallationResourcePlan>
>;

export function marketplaceInstallationResourcePlanOperations(
  plan: MarketplaceInstallationResourcePlan
) {
  return [
    ...(plan.model?.operations ?? []),
    ...(plan.agent?.operations ?? []),
    ...(plan.workshop?.operations ?? []),
    ...(plan.dataSource?.operations ?? []),
    ...(plan.scenario?.operations ?? []),
    ...(plan.vertexGraph?.operations ?? []),
    ...(plan.codeTemplate?.operations ?? []),
    ...(plan.projectFile?.operations ?? []),
    ...(plan.pipeline?.operations ?? []),
    ...(plan.function?.operations ?? [])
  ];
}

export function marketplaceInstallationResourcePlanStates(
  product: MarketplaceProduct,
  generatedDraftIds: string[],
  functionResolutions: NonNullable<MarketplaceInstallation["functionResolutions"]>,
  runtime: MarketplaceRuntimeActivation,
  failedDraftIds: string[],
  activationStatus: MarketplaceActivationStatus,
  plan: MarketplaceInstallationResourcePlan
) {
  return marketplaceInstallationResourceStates(
    product,
    generatedDraftIds,
    functionResolutions,
    runtime,
    failedDraftIds,
    plan.model?.resourceStates,
    plan.agent?.resourceStates,
    plan.workshop?.resourceStates,
    plan.function?.resourceStates,
    activationStatus,
    plan.dataSource?.resourceStates,
    plan.scenario?.resourceStates,
    plan.vertexGraph?.resourceStates,
    plan.codeTemplate?.resourceStates,
    plan.projectFile?.resourceStates,
    plan.pipeline?.resourceStates,
    plan.developerApplicationStates
  );
}
