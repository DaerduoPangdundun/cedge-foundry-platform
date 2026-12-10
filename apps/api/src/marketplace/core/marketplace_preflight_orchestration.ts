import type {
  MarketplaceInstallRequest,
  MarketplaceOntologyObjectTypePackage,
  MarketplaceProduct
} from "#shared/marketplace";
import { platformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  preflightMarketplaceInstallation,
  type MarketplaceInstallationPreflightResult
} from "../installation/marketplace_installation_preflight.js";
import { preflightMarketplaceAgentResources } from "../installers/marketplace_agent_resource_installer.js";
import { preflightMarketplaceCodeTemplateResources } from "../installers/marketplace_code_template_resource_installer.js";
import { preflightMarketplaceDataSourceResources } from "../installers/marketplace_data_source_resource_installer.js";
import { preflightMarketplaceDeveloperApplications } from "../installers/marketplace_developer_application_installer.js";
import { preflightMarketplaceFunctionResources } from "../installers/marketplace_function_resource_installer.js";
import { preflightMarketplaceModelResources } from "../installers/marketplace_model_resource_installer.js";
import { preflightMarketplacePipelineResources } from "../installers/marketplace_pipeline_resource_installer.js";
import { preflightMarketplaceProjectFileResources } from "../installers/marketplace_project_file_resource_installer.js";
import { preflightMarketplaceScenarioResources } from "../installers/marketplace_scenario_resource_installer.js";
import { preflightMarketplaceVertexGraphResources } from "../installers/marketplace_vertex_graph_resource_installer.js";
import { preflightMarketplaceWorkshopResources } from "../installers/marketplace_workshop_resource_installer.js";
import { marketplaceProductResourceManifest } from "../packages/marketplace_resource_manifest.js";
import { resolveMarketplaceInstallationTarget } from "../installation/marketplace_installation_target.js";
import { preflightMarketplaceInstallationFolderStructure } from "../installation/marketplace_installation_folder_structure.js";
import { preflightMarketplaceInstallationBuildSettings } from "../installation/marketplace_installation_build_settings.js";
import { resolveMarketplaceOntologyDatasetInputs } from "../installation/marketplace_ontology_dataset_inputs.js";
import type { MarketplaceContext, MarketplaceRuntimeContext } from "./marketplace.js";

/** One governed preflight boundary for every output materializer in an installation. */
export async function marketplaceInstallationPreflightResult(
  product: MarketplaceProduct,
  projectId: string,
  request: MarketplaceInstallRequest,
  filters: MarketplaceContext,
  context: MarketplaceRuntimeContext,
  plannedOntologyObjects: MarketplaceOntologyObjectTypePackage[] = [],
  installationId?: string
): Promise<MarketplaceInstallationPreflightResult> {
  const tenant = platformTenantScope(filters);
  const ontology = context.ontologyRegistryForScope
    ? await context.ontologyRegistryForScope({ ...filters, projectId })
    : context.ontology?.();
  const targetResolution = await resolveMarketplaceInstallationTarget(
    request,
    projectId,
    tenant,
    context,
    request.installationMode ?? product.installationMode ?? "production"
  );
  const result = preflightMarketplaceInstallation(
    product,
    projectId,
    request,
    ontology,
    plannedOntologyObjects,
    targetResolution.target
  );
  const targetRuntimeContext: MarketplaceRuntimeContext = {
    ...context,
    installationTarget: targetResolution.target
  };
  const datasetBindings = await resolveMarketplaceOntologyDatasetInputs(
    product, result.ontologyObjects, projectId, request, targetRuntimeContext, tenant,
  );
  const resourceIssues = [
    ...datasetBindings.issues,
    ...targetResolution.issues,
    ...preflightMarketplaceInstallationFolderStructure(product, targetRuntimeContext),
    ...preflightMarketplaceInstallationBuildSettings(product, targetRuntimeContext),
    ...await preflightMarketplaceModelResources(product, targetRuntimeContext, tenant),
    ...await preflightMarketplaceAgentResources(product, projectId, installationId, targetRuntimeContext, tenant),
    ...await preflightMarketplaceWorkshopResources(product, projectId, installationId, targetRuntimeContext, tenant),
    ...await preflightMarketplaceDataSourceResources(product, projectId, installationId, targetRuntimeContext, tenant),
    ...await preflightMarketplaceScenarioResources(product, projectId, installationId, targetRuntimeContext, tenant),
    ...await preflightMarketplaceVertexGraphResources(product, projectId, installationId, targetRuntimeContext, tenant),
    ...await preflightMarketplaceCodeTemplateResources(product, projectId, installationId, request, targetRuntimeContext, tenant),
    ...await preflightMarketplaceProjectFileResources(product, projectId, installationId, targetRuntimeContext, tenant),
    ...await preflightMarketplacePipelineResources(product, projectId, installationId, request.inputValues ?? {}, targetRuntimeContext, tenant),
    ...await preflightMarketplaceDeveloperApplications(product, request.inputValues ?? {}, targetRuntimeContext),
    ...preflightMarketplaceToolboxResources(product, targetRuntimeContext),
    ...await preflightMarketplaceFunctionResources(product, projectId, installationId, targetRuntimeContext, tenant)
  ];
  if (!resourceIssues.length) {
    return {
      ...result,
      ontologyObjects: datasetBindings.ontologyObjects,
      response: { ...result.response, target: targetResolution.target }
    };
  }
  return {
    response: {
      ...result.response,
      target: targetResolution.target,
      ok: false,
      status: "blocked",
      issues: [...result.response.issues, ...resourceIssues]
    },
    ontologyObjects: [],
    ontologyLinks: [],
    actionTypes: []
  };
}

function preflightMarketplaceToolboxResources(
  product: MarketplaceProduct,
  context: MarketplaceRuntimeContext
): MarketplaceInstallationPreflightResult["response"]["issues"] {
  const toolboxes = marketplaceProductResourceManifest(product).resources.filter((resource) =>
    resource.kind === "toolbox"
  );
  if (!toolboxes.length) return [];
  if (!context.tools) return [{
    code: "toolbox_registry_unavailable",
    message: "Marketplace toolbox outputs require the active platform tool registry."
  }];
  try {
    const available = new Set(context.tools.listToolboxes().map((toolbox) => toolbox.id));
    return toolboxes.flatMap((resource) => available.has(resource.resourceId) ? [] : [{
      code: "toolbox_not_found" as const,
      message: `Marketplace toolbox '${resource.resourceId}' is not registered in the active platform runtime.`
    }]);
  } catch (error) {
    return [{
      code: "toolbox_registry_unavailable",
      message: `The active platform tool registry could not be read: ${error instanceof Error ? error.message : String(error)}`
    }];
  }
}
