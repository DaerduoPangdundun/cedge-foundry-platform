import type {
  MarketplaceInstallationPreflightIssue,
  MarketplaceInstallRequest,
  MarketplaceOntologyObjectTypePackage,
  MarketplaceProduct,
} from "#shared/marketplace";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { ontologyProjectDatasetDataSourceId } from "../../ontology/registry/platform_ontology_dataset_sources.js";
import {
  resolvePipelineDatasetInput,
  type MarketplacePipelineResourceRuntimeContext,
} from "../installers/marketplace_pipeline_resource_installer.js";

/** Resolve only authorized target-project files; never require a pre-existing copy of the packaged Object Type. */
export async function resolveMarketplaceOntologyDatasetInputs(
  product: MarketplaceProduct,
  ontologyObjects: MarketplaceOntologyObjectTypePackage[],
  projectId: string,
  request: MarketplaceInstallRequest,
  context: MarketplacePipelineResourceRuntimeContext,
  tenant: PlatformTenantScope,
): Promise<{ ontologyObjects: MarketplaceOntologyObjectTypePackage[]; issues: MarketplaceInstallationPreflightIssue[] }> {
  const issues: MarketplaceInstallationPreflightIssue[] = [];
  const resolved: MarketplaceOntologyObjectTypePackage[] = [];
  for (const packaged of ontologyObjects) {
    if (!packaged.datasetInputId) {
      resolved.push(packaged);
      continue;
    }
    const inputId = packaged.datasetInputId;
    try {
      const declaration = product.inputs.find((input) => input.id === inputId);
      if (!declaration || declaration.type !== "project_dataset") {
        throw new Error("the package must declare a project_dataset input");
      }
      if (packaged.datasourceMode !== "batch" || packaged.definition.dataSources.length) {
        throw new Error("a dataset-bound batch object must not carry source-project datasource identities");
      }
      if (!context.projectResources) throw new Error("the governed project resource service is unavailable");
      const expectedColumns = packaged.definition.properties.map((property) => ({
        key: property.sourceField || property.id,
        label: typeof property.label === "string" ? property.label : property.label.default,
        type: property.type,
      }));
      const { resource } = await resolvePipelineDatasetInput(
        inputId,
        expectedColumns,
        projectId,
        request.inputValues ?? {},
        context.projectResources,
        tenant,
        context,
      );
      resolved.push({
        ...packaged,
        definition: {
          ...packaged.definition,
          dataSources: [ontologyProjectDatasetDataSourceId(projectId, resource.resourceId)],
          properties: packaged.definition.properties.map((property) => ({
            ...property,
            sourceField: property.sourceField || property.id,
          })),
        },
      });
    } catch (error) {
      issues.push({
        code: "ontology_dataset_binding_invalid",
        inputId,
        objectTypeId: packaged.definition.id,
        message: `Ontology dataset input '${inputId}' is invalid: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }
  return { ontologyObjects: issues.length ? [] : resolved, issues };
}
