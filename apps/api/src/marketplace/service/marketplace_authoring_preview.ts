import { MarketplaceError } from "../core/marketplace.js";
import { marketplaceProductAuthoringOptions, marketplaceProductResourceOutputOptions, previewMarketplaceProduct } from "../products/marketplace_product_authoring.js";
import { applyMarketplaceFolderDiscovery, marketplaceProductSourceFolderOptions, resolveMarketplaceProductSourceFolder } from "../products/marketplace_folder_tracking.js";
import { validateMarketplaceProductPackage } from "../packages/marketplace_product_package_validation.js";
import { marketplaceProjectFileAuthoringOptions, marketplaceProjectFileAuthoringPackages } from "../products/marketplace_project_file_authoring.js";
import { marketplaceVertexGraphAuthoringPackages } from "../products/marketplace_vertex_graph_authoring.js";
import { marketplaceCodeSourcePackagesForRepositories } from "../packages/marketplace_code_template_package.js";
import { marketplaceLinkedStoreIdsByStore, marketplaceProductsWithDependencyLinks } from "../products/marketplace_linked_products.js";
import { marketplaceProductDraftGroupId, previewMarketplaceProductDraftGroup } from "../products/marketplace_product_draft_groups.js";
import type { DeveloperApplicationService } from "../../platform/developer-applications/developer_application_service.js";
import type { MarketplaceDeveloperApplicationPackage } from "#shared/marketplace";
import type { DeveloperApplicationMarketplacePackage } from "#shared/developer-applications";
import type { PlatformMarketplaceService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

import type { MarketplaceServiceScope } from "./marketplace_service_scope.js";
import type { MarketplaceCatalogReader } from "./marketplace_service_dependencies.js";

export async function marketplaceDeveloperApplicationAuthoringOptions(
  service: DeveloperApplicationService,
  projectId: string,
  scope: PlatformTenantScope & { actor?: string; actorGroups?: string[]; actorPermissions?: string[] }
) {
  const actor = scope.actor?.trim();
  if (!actor) return [];
  const applications = await service.list(projectId, 1_000, {
    actor,
    actorGroups: scope.actorGroups,
    actorPermissions: scope.actorPermissions,
    projectId,
    organizationId: scope.organizationId,
    spaceId: scope.spaceId
  });
  return applications
    .filter((application) => application.status !== "archived" && !application.legacyOauthClient)
    .map((application) => ({
      id: application.applicationId,
      kind: "developer_application" as const,
      label: application.displayName,
      description: application.description || application.slug,
      icon: application.icon || "application"
    }))
    .sort((left, right) => left.label.localeCompare(right.label));
}

export async function marketplaceDeveloperApplicationPackages(
  selectedIds: string[],
  supplied: MarketplaceDeveloperApplicationPackage[],
  service: DeveloperApplicationService | undefined,
  projectId: string | undefined,
  scope: PlatformTenantScope & { actor?: string; actorGroups?: string[]; actorPermissions?: string[] }
): Promise<MarketplaceDeveloperApplicationPackage[]> {
  const packages = new Map(supplied.map((packaged) => [packaged.applicationId, packaged]));
  const missingIds = [...new Set(selectedIds.map((id) => id.trim()).filter(Boolean))]
    .filter((id) => !packages.has(id));
  if (!missingIds.length) return [...packages.values()];
  const actor = scope.actor?.trim();
  if (!service || !projectId || !actor) {
    throw new MarketplaceError("Developer Application packaging requires an authenticated project-scoped registry", 503);
  }
  for (const applicationId of missingIds) {
    const portable: DeveloperApplicationMarketplacePackage = await service.exportMarketplacePackage(
      applicationId,
      {
        actor,
        actorGroups: scope.actorGroups,
        actorPermissions: scope.actorPermissions,
        projectId,
        organizationId: scope.organizationId,
        spaceId: scope.spaceId
      }
    );
    packages.set(applicationId, { applicationId, package: portable });
  }
  return [...packages.values()];
}

export function createMarketplaceAuthoringPreview(dependencies: MarketplaceServiceScope & MarketplaceCatalogReader) {
 const { appRoot, catalog, storage, persistence, context, scopedFilters, effectiveCatalog } = dependencies;
const authoringPreview = async (
    body: Parameters<PlatformMarketplaceService["previewProduct"]>[0],
    filters: Parameters<PlatformMarketplaceService["previewProduct"]>[1] = {},
    projectAccess: Parameters<PlatformMarketplaceService["previewProduct"]>[2] = undefined
  ) => {
    const projectId = filters.projectId;
    const scope = scopedFilters(filters);
    const authorizedScope = projectAccess ? { ...scope, ...projectAccess } : scope;
    const authoringCatalog = await effectiveCatalog(filters);
    const authoringStore = authoringCatalog.stores.find((store) =>
      store.storeId === body.storeId && store.kind === "local" && store.projectId === projectId
    );
    const records = context.workshop
      ? await context.workshop.listPublishedApps(authorizedScope)
      : [];
    const actions = context.actionRegistryForScope
      ? await context.actionRegistryForScope(authorizedScope)
      : context.actions?.();
    const ontology = context.ontologyRegistryForScope
      ? await context.ontologyRegistryForScope(authorizedScope)
      : context.ontology?.();
    const sourceFolderTracking = body.sourceFolderTracking;
    const folderTracking = sourceFolderTracking?.mode === "tracked" || sourceFolderTracking?.mode === "strict";
    const hasModelResources = folderTracking || (body.resourceManifest?.resources.some((resource) =>
      resource.kind === "model"
    ) ?? false);
    const hasAgentResources = folderTracking || (body.resourceManifest?.resources.some((resource) =>
      resource.kind === "agent" || resource.kind === "chatbot"
    ) ?? false);
    const modelResources = hasModelResources && context.modelResources
      ? await context.modelResources.registry(authorizedScope)
      : undefined;
    const agentRecords = hasAgentResources && context.agents
      ? (await context.agents.list(500, authorizedScope)).items
      : undefined;
    const dataConnectionRegistry = context.dataConnection
      ? await context.dataConnection.registry(authorizedScope)
      : undefined;
    const simulationScenarios = context.simulation
      ? (await context.simulation.listScenarios(500, authorizedScope)).scenarios
      : undefined;
    const codeProvider = context.code?.forTenant(authorizedScope).repositories;
    const codeTemplates = codeProvider
      ? await codeProvider.listRepositoryTemplates()
      : undefined;
    const codeRepositories = codeProvider
      ? (await codeProvider.listRepositories()).filter((repository) =>
          repository.status !== "archived"
          && (repository.projectId ?? repository.projectContext?.projectId) === projectId
        )
      : [];
    const projectFileOptions = context.projectResources && projectId
      ? await marketplaceProjectFileAuthoringOptions(
          context.projectResources,
          projectId,
          scope,
          projectAccess,
        )
      : undefined;
    const vertexGraphPackages = projectId
      ? await marketplaceVertexGraphAuthoringPackages(
          context.vertexProjects,
          context.vertexObjects,
          projectId,
          scope,
          projectAccess
        )
      : [];
    const developerApplicationOptions = context.developerApplications && projectId
      ? await marketplaceDeveloperApplicationAuthoringOptions(
          context.developerApplications,
          projectId,
          authorizedScope,
        )
      : undefined;
    const authoringApplications = marketplaceProductAuthoringOptions(records);
    const resourceOptions = marketplaceProductResourceOutputOptions(
      actions,
      ontology,
      modelResources,
      agentRecords,
      dataConnectionRegistry,
      simulationScenarios,
      codeTemplates,
      projectFileOptions?.mediaPackages,
      projectFileOptions?.documentPackages,
      vertexGraphPackages,
      codeRepositories,
    );
    const sourceFolders = context.projectResources && projectId
      ? await marketplaceProductSourceFolderOptions(
          context.projectResources,
          projectId,
          scope,
          projectAccess,
        )
      : [];
    const authoringOptions = {
      applications: authoringApplications,
      ...resourceOptions,
      ...(developerApplicationOptions ? { developerApplications: developerApplicationOptions } : {}),
      sourceFolders,
      stores: authoringCatalog.stores.map((store) => ({
        ...store,
        productCount: store.productCount ?? authoringCatalog.products.filter((product) =>
          product.storeId === store.storeId
        ).length,
      })),
    };
    let resolvedBody = body;
    const folderTrackingIssues: string[] = [];
    if (folderTracking) {
      if (!context.projectResources || !projectId) {
        throw new MarketplaceError("Strict folder tracking requires the project resource service.", 503);
      }
      const resolution = await resolveMarketplaceProductSourceFolder(
        context.projectResources,
        projectId,
        sourceFolderTracking?.folderId,
        sourceFolderTracking?.ignoredFolderIds ?? [],
        scope,
        projectAccess,
      );
      resolvedBody = applyMarketplaceFolderDiscovery(body, resolution, authoringOptions);
      folderTrackingIssues.push(...resolution.unresolvedResources.map((resource) =>
        `Source-folder resource '${resource.name}' (${resource.resourceType}:${resource.resourceId}) cannot be packaged by Marketplace.`
      ));
    }
    const selectedSourceRepositories = new Set(resolvedBody.codeTemplates ?? []);
    const codeSourcePackages = codeProvider
      ? await marketplaceCodeSourcePackagesForRepositories(
          codeProvider,
          codeRepositories.filter((repository) => selectedSourceRepositories.has(repository.repoId)),
        )
      : [];
    const configuredCodeSourcePackages = codeSourcePackages.map((packaged) => ({
      ...packaged,
      ...(resolvedBody.codeSourceTemplating?.enabled && packaged.source
        ? {
            source: {
              ...packaged.source,
              templating: {
                enabled: true as const,
                parameters: { ...resolvedBody.codeSourceTemplating.parameters },
              },
            },
          }
        : {}),
    }));
    const projectFilePackages = context.projectResources && projectId
      ? await marketplaceProjectFileAuthoringPackages(context.projectResources, projectId, scope, {
          mediaIds: [
            ...(resolvedBody.media ?? []),
            ...(resolvedBody.mediaPackages ?? []).map((packaged) => packaged.mediaId),
          ],
          documentIds: [
            ...(resolvedBody.documents ?? []),
            ...(resolvedBody.documentPackages ?? []).map((packaged) => packaged.documentId),
          ],
        }, projectAccess)
      : undefined;
    const developerApplicationPackages = await marketplaceDeveloperApplicationPackages(
      resolvedBody.developerApplicationIds ?? [],
      resolvedBody.developerApplicationPackages ?? [],
      context.developerApplications,
      projectId,
      authorizedScope,
    );
    const preview = previewMarketplaceProduct(
      {
        ...resolvedBody,
        developerApplicationPackages,
        inputs: [
          ...(resolvedBody.inputs ?? []),
          ...Object.entries(resolvedBody.codeSourceTemplating?.parameters ?? {}).flatMap(([parameter, inputId], index, entries) =>
            (resolvedBody.inputs ?? []).some((input) => input.id === inputId)
              || entries.findIndex(([, candidateInputId]) => candidateInputId === inputId) !== index
              ? []
              : [{
                  id: inputId,
                  label: parameter.replaceAll("_", " "),
                  type: "string" as const,
                  required: true,
                  description: `Value for source code template parameter {{${parameter}}}.`
                }]
          )
        ],
        codeTemplatePackages: [
          ...(resolvedBody.codeTemplatePackages ?? []),
          ...configuredCodeSourcePackages.filter((packaged) =>
            !(resolvedBody.codeTemplatePackages ?? []).some((existing) => existing.templateId === packaged.templateId)
          )
        ]
      },
      records,
      actions,
      ontology,
      modelResources,
      agentRecords,
      dataConnectionRegistry,
      simulationScenarios,
      codeTemplates,
      projectFilePackages?.mediaPackages,
      projectFilePackages?.documentPackages,
      vertexGraphPackages,
      authoringStore,
      folderTrackingIssues,
    );
    const linkedStoreIdsByStore = marketplaceLinkedStoreIdsByStore(authoringCatalog.stores);
    const linkedProduct = marketplaceProductsWithDependencyLinks(
      [preview.product],
      authoringCatalog.products,
      { linkedStoreIdsByStore },
    )[0]!;
    const linkedProductIssues: string[] = [];
    if ((authoringCatalog.productVersions ?? []).some((version) =>
      version.productId === linkedProduct.productId
      && version.version === linkedProduct.version
    )) {
      linkedProductIssues.push(
        `Marketplace product version ${linkedProduct.productId}@${linkedProduct.version} already exists.`,
      );
    }
    if (preview.validation.ok) {
      try {
        validateMarketplaceProductPackage(linkedProduct);
      } catch (error) {
        linkedProductIssues.push(error instanceof Error ? error.message : String(error));
      }
    }
    return {
      ...preview,
      product: linkedProduct,
      validation: linkedProductIssues.length
        ? {
            ...preview.validation,
            ok: false,
            issues: [...preview.validation.issues, ...linkedProductIssues],
          }
        : preview.validation,
    };
  };
const productDraftGroupPreview = async (
    body: Parameters<NonNullable<PlatformMarketplaceService["previewProductDraftGroup"]>>[0],
    filters: Parameters<NonNullable<PlatformMarketplaceService["previewProductDraftGroup"]>>[1] = {},
    projectAccess: Parameters<NonNullable<PlatformMarketplaceService["previewProductDraftGroup"]>>[2] = undefined,
  ) => {
    const projectId = filters.projectId?.trim();
    if (!projectId) throw new MarketplaceError("Marketplace product draft group requires projectId.");
    const groupId = marketplaceProductDraftGroupId(body.groupId);
    const groupCatalog = await effectiveCatalog(filters);
    const store = groupCatalog.stores.find((candidate) => candidate.storeId === body.storeId);
    if (!store || store.kind !== "local" || store.projectId !== projectId) {
      throw new MarketplaceError(
        "Marketplace product draft groups require the owning local store project.",
        store ? 403 : 404,
      );
    }
    return previewMarketplaceProductDraftGroup(
      { ...body, groupId },
      {
        projectId,
        catalog: groupCatalog,
        previewProduct: (product) => authoringPreview(product, filters, projectAccess),
      },
    );
  };
 return { authoringPreview, productDraftGroupPreview };
}
