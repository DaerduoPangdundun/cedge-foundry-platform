import { MarketplaceError } from "../core/marketplace.js";
import { marketplaceProductAuthoringOptions, marketplaceProductResourceOutputOptions } from "../products/marketplace_product_authoring.js";
import { marketplaceProductSourceFolderOptions } from "../products/marketplace_folder_tracking.js";
import { externalizeMarketplaceProductPackage } from "../packages/marketplace_product_blob_package.js";
import { createPlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import { marketplaceProjectFileAuthoringOptions } from "../products/marketplace_project_file_authoring.js";
import { marketplaceVertexGraphAuthoringPackages } from "../products/marketplace_vertex_graph_authoring.js";
import { marketplaceProductPublicationPolicy, marketplaceStoreWithSettings } from "../stores/marketplace_store_settings.js";
import { MARKETPLACE_PRODUCT_DRAFT_GROUP_LIST_LIMIT, MARKETPLACE_PRODUCT_DRAFT_GROUP_RESOURCE_TYPE, marketplaceProductDraftGroupDraftRequests, marketplaceProductDraftGroupFromDrafts, marketplaceProductDraftGroupId, marketplaceProductDraftGroupsFromDrafts, publishMarketplaceProductDraftGroup } from "../products/marketplace_product_draft_groups.js";
import type { PlatformMarketplaceService } from "../../core/runtime/platform_runtime_services.js";

import type { MarketplaceServiceDependencies } from "./marketplace_service_dependencies.js";
import { marketplaceDeveloperApplicationAuthoringOptions } from "./marketplace_authoring_preview.js";

export function createMarketplaceAuthoringOperations(dependencies: Pick<MarketplaceServiceDependencies, "appRoot" | "catalog" | "storage" | "context" | "scopedFilters" | "effectiveCatalog" | "authoringPreview" | "productDraftGroupPreview">): Pick<PlatformMarketplaceService, "createStoreDraft" | "createStoreSettingsDraft" | "createRemoteStorePolicyDraft" | "authoringOptions" | "previewProduct" | "createProductDraft" | "previewProductDraftGroup" | "createProductDraftGroup" | "productDraftGroups" | "productDraftGroup" | "publishProductDraftGroup"> {
 const { appRoot, catalog, storage, context, scopedFilters, effectiveCatalog, authoringPreview, productDraftGroupPreview } = dependencies;
 return {
createStoreDraft: async (body, filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace store authoring", 503);
      }
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace store draft requires projectId");
      const actor = body.createdBy?.trim();
      if (!actor) throw new MarketplaceError("Marketplace store draft requires verified actor", 401);
      const storeId = body.storeId?.trim() ?? "";
      const name = body.name?.trim() ?? "";
      const description = body.description?.trim() ?? "";
      if (!/^[a-z0-9][a-z0-9-]{2,63}$/u.test(storeId)) {
        throw new MarketplaceError(
          "Marketplace store ID must use 3-64 lowercase letters, numbers, or hyphens"
        );
      }
      if (!name) throw new MarketplaceError("Marketplace store name is required");
      if (!description) throw new MarketplaceError("Marketplace store description is required");
      const currentCatalog = await effectiveCatalog(filters);
      if (currentCatalog.stores.some((store) => store.storeId === storeId)) {
        throw new MarketplaceError("Marketplace store ID already exists", 409);
      }
      const store = marketplaceStoreWithSettings({
        storeId,
        projectId,
        name,
        description,
        kind: "local" as const,
        owner: actor,
        tags: [...new Set((body.tags ?? []).map((tag) => tag.trim()).filter(Boolean))],
        updatedAt: new Date().toISOString()
      }, body);
      const result = await context.foundryConfig.createDraft({
        kind: "workspace",
        title: `Marketplace store: ${name}`,
        createdBy: actor,
        projectId,
        payload: { marketplaceStore: store },
        notes: [
          "Governed local Marketplace store definition.",
          "Publish this Foundry Config draft to make the store available."
        ]
      });
      return { store, draft: result.draft };
    },
createStoreSettingsDraft: async (storeId, body, filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace store settings", 503);
      }
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace store settings require projectId");
      const actor = body.createdBy?.trim();
      if (!actor) throw new MarketplaceError("Marketplace store settings require verified actor", 401);
      const currentCatalog = await effectiveCatalog(filters);
      const existing = currentCatalog.stores.find((store) => store.storeId === storeId);
      if (!existing) throw new MarketplaceError("Marketplace store was not found", 404);
      if (existing.kind !== "local") {
        throw new MarketplaceError("Remote Marketplace store settings cannot be edited", 422);
      }
      if (existing.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace store settings require write access through the store project",
          403
        );
      }
      const store = marketplaceStoreWithSettings(
        existing,
        body,
        currentCatalog.stores,
        currentCatalog.products,
      );
      const result = await context.foundryConfig.createDraft({
        kind: "workspace",
        title: `Marketplace store settings: ${store.name}`,
        createdBy: actor,
        projectId,
        payload: { marketplaceStore: store },
        notes: [
          "Governed local Marketplace store settings.",
          "Deleting categories or tags is permanent after publication and removes them from the effective product catalog.",
          "Separate product-version approval is enforced at the Foundry Config publication boundary."
        ]
      });
      return { store, draft: result.draft };
    },
createRemoteStorePolicyDraft: async (storeId, body, filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for remote Marketplace store policy", 503);
      }
      const actor = body.createdBy?.trim();
      if (!actor) {
        throw new MarketplaceError("Remote Marketplace store policy requires verified actor", 401);
      }
      const store = catalog.stores.find((candidate) => candidate.storeId === storeId);
      if (!store || store.kind !== "remote" || !store.remote) {
        throw new MarketplaceError("Remote Marketplace store was not found", 404);
      }
      const allowedGroupIds = [...new Set(
        (body.allowedGroupIds ?? []).map((groupId) => groupId.trim()).filter(Boolean)
      )];
      const policy = {
        storeId,
        enabled: body.enabled !== false,
        allowedGroupIds,
        ...(filters.organizationId ? { organizationId: filters.organizationId } : {}),
        updatedAt: new Date().toISOString(),
        updatedBy: actor
      };
      const result = await context.foundryConfig.createDraft({
        kind: "workspace",
        title: `Remote Marketplace store policy: ${store.name}`,
        createdBy: actor,
        payload: { marketplaceRemoteStorePolicy: policy },
        notes: [
          "Organization-scoped remote Marketplace store visibility policy.",
          "Publishing controls storefront visibility; remote stores cannot be created or edited locally."
        ]
      });
      return { policy, draft: result.draft };
    },
authoringOptions: async (filters = {}, projectAccess) => {
      const projectId = filters.projectId;
      const authoredCatalog = await effectiveCatalog(filters);
      const scope = scopedFilters(filters);
      const authorizedScope = projectAccess ? { ...scope, ...projectAccess } : scope;
      const actions = context.actionRegistryForScope
        ? await context.actionRegistryForScope(authorizedScope)
        : context.actions?.();
      const ontology = context.ontologyRegistryForScope
        ? await context.ontologyRegistryForScope(authorizedScope)
        : context.ontology?.();
      const modelResources = context.modelResources
        ? await context.modelResources.registry(authorizedScope)
        : undefined;
      const agentRecords = context.agents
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
        : undefined;
      const projectFileOptions = context.projectResources && projectId
        ? await marketplaceProjectFileAuthoringOptions(context.projectResources, projectId, scope, projectAccess)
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
      const developerApplications = context.developerApplications && projectId
        ? await marketplaceDeveloperApplicationAuthoringOptions(
            context.developerApplications,
            projectId,
            authorizedScope
          )
        : undefined;
      const sourceFolders = context.projectResources && projectId
        ? await marketplaceProductSourceFolderOptions(
            context.projectResources,
            projectId,
            scope,
            projectAccess,
          )
        : [];
      return {
        stores: authoredCatalog.stores.filter((store) =>
          store.kind === "local" && Boolean(projectId) && store.projectId === projectId
        ).map((store) => ({
          ...store,
          productCount: authoredCatalog.products.filter((product) =>
            product.storeId === store.storeId
          ).length
        })),
        applications: context.workshop
        ? marketplaceProductAuthoringOptions(
            await context.workshop.listPublishedApps(authorizedScope)
          )
        : [],
        ...marketplaceProductResourceOutputOptions(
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
          codeRepositories
        ),
        ...(developerApplications ? { developerApplications } : {}),
        sourceFolders,
      };
    },
previewProduct: authoringPreview,
createProductDraft: async (body, filters = {}, projectAccess) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace product authoring", 503);
      }
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace product draft requires projectId");
      const authoredCatalog = await effectiveCatalog(filters);
      const store = authoredCatalog.stores.find((item) => item.storeId === body.storeId);
      if (!store) throw new MarketplaceError("Marketplace authoring store was not found", 404);
      if (store.kind !== "local") {
        throw new MarketplaceError("Marketplace products cannot be authored into a remote store", 422);
      }
      if (store.projectId && store.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace product authoring requires write access through the store project",
          403
        );
      }
      const preview = await authoringPreview(body, filters, projectAccess);
      if (!preview.validation.ok) {
        throw new MarketplaceError(
          `Marketplace product validation failed: ${preview.validation.issues.join(" ")}`
        );
      }
      const externalized = await externalizeMarketplaceProductPackage(
        preview.product,
        createPlatformBlobStore(appRoot, storage),
        scopedFilters(filters)
      );
      const draft = await context.foundryConfig.createDraft({
        kind: "workspace",
        title: `Marketplace product: ${preview.product.name}`,
        createdBy: body.createdBy,
        projectId,
        payload: {
          marketplaceProduct: externalized.descriptor,
          marketplaceProductPublicationPolicy: marketplaceProductPublicationPolicy(store),
          ...(externalized.packageReference
            ? { marketplaceProductPackageRef: externalized.packageReference }
            : {}),
          marketplaceDependencies: preview.dependencies
        },
        notes: [
          "Created from the Marketplace Workshop dependency panel.",
          "Publish this Foundry Config draft before the product is available for installation."
        ]
      });
      return { ...preview, draft: draft.draft };
    },
previewProductDraftGroup: productDraftGroupPreview,
createProductDraftGroup: async (body, filters = {}, projectAccess) => {
      if (!context.foundryConfig?.createDrafts) {
        throw new MarketplaceError(
          "Foundry Config batch draft persistence is required for Marketplace product draft groups.",
          503,
        );
      }
      const projectId = filters.projectId?.trim();
      if (!projectId) throw new MarketplaceError("Marketplace product draft group requires projectId.");
      const actor = body.createdBy?.trim();
      if (!actor) throw new MarketplaceError("Marketplace product draft group requires an authenticated author.");
      const groupId = marketplaceProductDraftGroupId(body.groupId);
      const existing = await context.foundryConfig.listDrafts({
        limit: 100,
        kind: "workspace",
        projectId,
        resourceId: groupId,
        resourceType: MARKETPLACE_PRODUCT_DRAFT_GROUP_RESOURCE_TYPE,
        ...scopedFilters(filters),
      });
      if (existing.length) {
        throw new MarketplaceError(`Marketplace product draft group '${groupId}' already exists.`, 409);
      }
      const preview = await productDraftGroupPreview({ ...body, groupId }, filters, projectAccess);
      if (!preview.group.validation.ok) {
        throw new MarketplaceError(
          `Marketplace product draft group validation failed: ${preview.group.validation.issues.join(" ")}`,
        );
      }
      const groupCatalog = await effectiveCatalog(filters);
      const store = groupCatalog.stores.find((candidate) => candidate.storeId === preview.group.storeId);
      if (!store || store.kind !== "local") {
        throw new MarketplaceError("Marketplace product draft group store was not found.", 404);
      }
      const blobStore = createPlatformBlobStore(appRoot, storage);
      const externalizedProducts = new Map(await Promise.all(preview.products.map(async (productPreview) => [
        productPreview.product.productId,
        await externalizeMarketplaceProductPackage(
          productPreview.product,
          blobStore,
          scopedFilters(filters),
        ),
      ] as const)));
      const requests = marketplaceProductDraftGroupDraftRequests(
        preview,
        externalizedProducts,
        marketplaceProductPublicationPolicy(store),
        actor,
      );
      const result = await context.foundryConfig.createDrafts(requests);
      const group = marketplaceProductDraftGroupFromDrafts(result.drafts, groupId);
      if (!group) {
        throw new MarketplaceError("Marketplace product draft group persistence returned no group.", 500);
      }
      return { ...preview, group, drafts: result.drafts };
    },
productDraftGroups: async (filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace product draft groups.", 503);
      }
      const projectId = filters.projectId?.trim();
      if (!projectId) throw new MarketplaceError("Marketplace product draft groups require projectId.");
      const drafts = await context.foundryConfig.listDrafts({
        limit: MARKETPLACE_PRODUCT_DRAFT_GROUP_LIST_LIMIT,
        kind: "workspace",
        projectId,
        resourceType: MARKETPLACE_PRODUCT_DRAFT_GROUP_RESOURCE_TYPE,
        ...scopedFilters(filters),
      });
      return {
        groups: marketplaceProductDraftGroupsFromDrafts(drafts),
        truncated: drafts.length >= MARKETPLACE_PRODUCT_DRAFT_GROUP_LIST_LIMIT,
      };
    },
productDraftGroup: async (groupId, filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace product draft groups.", 503);
      }
      const projectId = filters.projectId?.trim();
      if (!projectId) throw new MarketplaceError("Marketplace product draft group requires projectId.");
      const normalizedGroupId = marketplaceProductDraftGroupId(groupId);
      const drafts = await context.foundryConfig.listDrafts({
        limit: 100,
        kind: "workspace",
        projectId,
        resourceId: normalizedGroupId,
        resourceType: MARKETPLACE_PRODUCT_DRAFT_GROUP_RESOURCE_TYPE,
        ...scopedFilters(filters),
      });
      const group = marketplaceProductDraftGroupFromDrafts(drafts, normalizedGroupId);
      if (!group) throw new MarketplaceError("Marketplace product draft group was not found.", 404);
      return group;
    },
publishProductDraftGroup: async (groupId, body, filters = {}, projectAccess) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace product draft group publication.", 503);
      }
      const projectId = filters.projectId?.trim();
      if (!projectId) throw new MarketplaceError("Marketplace product draft group publication requires projectId.");
      const actor = body.actor?.trim();
      if (!actor) throw new MarketplaceError("Marketplace product draft group publication requires an authenticated actor.");
      const normalizedGroupId = marketplaceProductDraftGroupId(groupId);
      const draftFilters = {
        ...scopedFilters(filters),
        ...(projectAccess ?? {}),
      };
      const drafts = await context.foundryConfig.listDrafts({
        limit: 100,
        kind: "workspace",
        projectId,
        resourceId: normalizedGroupId,
        resourceType: MARKETPLACE_PRODUCT_DRAFT_GROUP_RESOURCE_TYPE,
        ...scopedFilters(filters),
      });
      return publishMarketplaceProductDraftGroup(
        drafts,
        actor,
        body,
        async (draftId, transition) => (
          await context.foundryConfig!.publishDraft(draftId, transition, draftFilters)
        ).draft,
      );
    }
 };
}
