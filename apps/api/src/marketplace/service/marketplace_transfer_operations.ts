import { MarketplaceError } from "../core/marketplace.js";
import { externalizeMarketplaceProductPackage } from "../packages/marketplace_product_blob_package.js";
import { createPlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import { marketplaceProductPublicationPolicy } from "../stores/marketplace_store_settings.js";
import { createMarketplaceProductTransferArtifact, createMarketplaceStoreContentTransferArtifact, marketplaceProductImportDraftPayload, marketplaceStoreContentTransferFileName, marketplaceProductTransferFileName, marketplaceProductTransferSigner, previewMarketplaceProductImport, previewMarketplaceStoreContentImport, MARKETPLACE_STORE_CONTENT_TRANSFER_MAX_PRODUCTS } from "../products/marketplace_product_transfer.js";
import { marketplaceProductTransferInfrastructureReadiness, marketplaceReleaseReadiness } from "../core/marketplace_release_readiness.js";
import type { PlatformMarketplaceService } from "../../core/runtime/platform_runtime_services.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";

import type { MarketplaceServiceDependencies } from "./marketplace_service_dependencies.js";

export function createMarketplaceTransferOperations(dependencies: Pick<MarketplaceServiceDependencies, "appRoot" | "storage" | "persistence" | "context" | "productTransferDownloads" | "scopedFilters" | "effectiveCatalog" | "service">): Pick<PlatformMarketplaceService, "exportProduct" | "exportStoreContent" | "downloadProductExport" | "previewProductImport" | "createProductImportDraft" | "previewStoreContentImport" | "createStoreContentImportDrafts" | "productTransferReadiness" | "releaseReadiness"> {
 const { appRoot, storage, persistence, context, productTransferDownloads, scopedFilters, effectiveCatalog, service } = dependencies;
 return {
exportProduct: async (productId, version, filters = {}) => {
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace product export requires projectId");
      const transferCatalog = await effectiveCatalog(filters);
      const productVersion = transferCatalog.productVersions?.find((candidate) =>
        candidate.productId === productId && candidate.version === version
      );
      if (!productVersion) throw new MarketplaceError("Marketplace product version was not found", 404);
      const store = transferCatalog.stores.find((candidate) =>
        candidate.storeId === productVersion.product.storeId
      );
      if (!store || store.kind !== "local" || store.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace products can be exported only through their owning local store project",
          403
        );
      }
      const signer = marketplaceProductTransferSigner(
        context.productTransferSigningKey,
        context.productTransferSigningKeyId,
        context.productTransferTrustedKeys
      );
      const exportedAt = new Date();
      return productTransferDownloads.issue({
        artifact: createMarketplaceProductTransferArtifact(
          productVersion,
          store,
          signer,
          scopedFilters(filters),
          exportedAt.toISOString()
        ),
        fileName: marketplaceProductTransferFileName(productVersion),
        scope: scopedFilters(filters),
      });
    },
exportStoreContent: async (storeId, body, filters = {}) => {
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace store content export requires projectId");
      if (!Array.isArray(body.products) || !body.products.length || body.products.length > MARKETPLACE_STORE_CONTENT_TRANSFER_MAX_PRODUCTS) {
        throw new MarketplaceError(
          `Marketplace store content export requires between 1 and ${MARKETPLACE_STORE_CONTENT_TRANSFER_MAX_PRODUCTS} products.`,
          400
        );
      }
      const transferCatalog = await effectiveCatalog(filters);
      const store = transferCatalog.stores.find((candidate) => candidate.storeId === storeId);
      if (!store || store.kind !== "local" || store.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace store contents can be exported only through their owning local store project",
          403
        );
      }
      const coordinates = new Set<string>();
      const versions = body.products.map((selection) => {
        const productId = selection?.productId?.trim();
        const version = selection?.version?.trim();
        if (!productId || !version) {
          throw new MarketplaceError("Marketplace store content export product coordinates are invalid", 400);
        }
        const coordinate = `${productId}\u0000${version}`;
        if (coordinates.has(coordinate)) {
          throw new MarketplaceError("Marketplace store content export contains duplicate product versions", 409);
        }
        coordinates.add(coordinate);
        const productVersion = transferCatalog.productVersions?.find((candidate) =>
          candidate.productId === productId
          && candidate.version === version
          && candidate.product.storeId === store.storeId
        );
        if (!productVersion) {
          throw new MarketplaceError(`Marketplace product version ${productId}@${version} was not found in the source store`, 404);
        }
        return productVersion;
      });
      const signer = marketplaceProductTransferSigner(
        context.productTransferSigningKey,
        context.productTransferSigningKeyId,
        context.productTransferTrustedKeys
      );
      return productTransferDownloads.issue({
        artifact: createMarketplaceStoreContentTransferArtifact(
          versions,
          store,
          signer,
          scopedFilters(filters)
        ),
        fileName: marketplaceStoreContentTransferFileName(store),
        scope: scopedFilters(filters),
      });
    },
downloadProductExport: async (token, filters = {}) => (
      productTransferDownloads.consume(token, scopedFilters(filters))
    ),
previewProductImport: async (storeId, body, filters = {}) => {
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace product import requires projectId");
      const importCatalog = await effectiveCatalog(filters);
      const store = importCatalog.stores.find((candidate) => candidate.storeId === storeId);
      if (!store || store.kind !== "local" || store.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace products can be imported only through the target local store project",
          403
        );
      }
      return previewMarketplaceProductImport(
        body.artifact,
        store,
        marketplaceProductTransferSigner(
          context.productTransferSigningKey,
          context.productTransferSigningKeyId,
          context.productTransferTrustedKeys
        )
      );
    },
createProductImportDraft: async (storeId, body, filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace product import", 503);
      }
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace product import requires projectId");
      const actor = body.createdBy?.trim();
      if (!actor) throw new MarketplaceError("Marketplace product import requires verified actor", 401);
      const importCatalog = await effectiveCatalog(filters);
      const store = importCatalog.stores.find((candidate) => candidate.storeId === storeId);
      if (!store || store.kind !== "local" || store.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace products can be imported only through the target local store project",
          403
        );
      }
      const preview = previewMarketplaceProductImport(
        body.artifact,
        store,
        marketplaceProductTransferSigner(
          context.productTransferSigningKey,
          context.productTransferSigningKeyId,
          context.productTransferTrustedKeys
        )
      );
      const externalized = await externalizeMarketplaceProductPackage(
        preview.product,
        createPlatformBlobStore(appRoot, storage),
        scopedFilters(filters)
      );
      const payload = marketplaceProductImportDraftPayload(
        body.artifact,
        preview,
        actor
      );
      payload.marketplaceProduct = {
        ...externalized.descriptor,
        transferProvenance: structuredClone(preview.source)
      };
      payload.marketplaceProductPublicationPolicy = marketplaceProductPublicationPolicy(store);
      if (externalized.packageReference) {
        payload.marketplaceProductPackageRef = externalized.packageReference;
      }
      const result = await context.foundryConfig.createDraft({
        kind: "workspace",
        title: `Imported Marketplace product: ${preview.product.name}`,
        createdBy: actor,
        projectId,
        payload,
        notes: [
          `Imported from Marketplace store ${preview.source.sourceStoreId}.`,
          "The signed source provenance and recall state are retained for publication review."
        ]
      });
      return { ...preview, draft: result.draft };
    },
previewStoreContentImport: async (storeId, body, filters = {}) => {
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace store content import requires projectId");
      const importCatalog = await effectiveCatalog(filters);
      const store = importCatalog.stores.find((candidate) => candidate.storeId === storeId);
      if (!store || store.kind !== "local" || store.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace store contents can be imported only through the target local store project",
          403
        );
      }
      const preview = previewMarketplaceStoreContentImport(
        body.artifact,
        store,
        marketplaceProductTransferSigner(
          context.productTransferSigningKey,
          context.productTransferSigningKeyId,
          context.productTransferTrustedKeys
        )
      );
      for (const product of preview.products) {
        const collision = importCatalog.productVersions?.some((candidate) =>
          candidate.productId === product.product.productId
          && candidate.version === product.product.version
          && candidate.product.storeId === store.storeId
        );
        if (collision) {
          throw new MarketplaceError(
            `Marketplace product ${product.product.productId}@${product.product.version} already exists in the target store`,
            409
          );
        }
      }
      return preview;
    },
createStoreContentImportDrafts: async (storeId, body, filters = {}) => {
      if (!context.foundryConfig?.createDrafts) {
        throw new MarketplaceError("Atomic Foundry Config batch drafts are required for Marketplace store content import", 503);
      }
      const actor = body.createdBy?.trim();
      if (!actor) throw new MarketplaceError("Marketplace store content import requires verified actor", 401);
      const preview = await service.previewStoreContentImport!(storeId, body, filters);
      const importCatalog = await effectiveCatalog(filters);
      const store = importCatalog.stores.find((candidate) => candidate.storeId === storeId)!;
      const blobStore = createPlatformBlobStore(appRoot, storage);
      const requests = [];
      for (let index = 0; index < preview.products.length; index += 1) {
        const productPreview = preview.products[index]!;
        const transferProduct = body.artifact.products[index]!;
        const externalized = await externalizeMarketplaceProductPackage(
          productPreview.product,
          blobStore,
          scopedFilters(filters)
        );
        const payload = marketplaceProductImportDraftPayload(
          transferProduct,
          productPreview,
          actor
        );
        payload.marketplaceProduct = {
          ...externalized.descriptor,
          transferProvenance: structuredClone(productPreview.source)
        };
        payload.marketplaceProductPublicationPolicy = marketplaceProductPublicationPolicy(store);
        if (externalized.packageReference) payload.marketplaceProductPackageRef = externalized.packageReference;
        requests.push({
          kind: "workspace" as const,
          title: `Imported Marketplace product: ${productPreview.product.name}`,
          createdBy: actor,
          projectId: filters.projectId,
          payload,
          notes: [
            `Imported as part of a signed ${preview.productCount}-product store content transfer from Marketplace store ${preview.sourceStoreId}.`,
            "The signed source provenance and recall state are retained for publication review."
          ]
        });
      }
      const result = await context.foundryConfig.createDrafts(requests);
      return { ...preview, drafts: result.drafts };
    },
productTransferReadiness: async (filters = {}) => {
      const scope = scopedFilters(filters);
      return marketplaceProductTransferInfrastructureReadiness({
        persistence,
        namespace: persistenceNamespace(storage.namespace),
        tenant: scope,
        projectId: filters.projectId,
        foundryConfig: context.foundryConfig,
        blobStore: createPlatformBlobStore(appRoot, storage),
        productTransferSigningKey: context.productTransferSigningKey,
        productTransferSigningKeyId: context.productTransferSigningKeyId,
        productTransferTrustedKeys: context.productTransferTrustedKeys,
        catalogProbe: () => effectiveCatalog(filters),
        schedulerStatus: context.installationSchedulerStatus,
        foundryProductStatusReporterConfigured: Boolean(context.foundryProductStatusReporter),
        connectedHubSecrets: context.connectedHubSecrets,
        connectedHubClient: context.connectedHubClient,
        projects: context.projectResources,
        pipelineBuilds: context.pipelineBuilds,
      });
    },
releaseReadiness: async (filters = {}) => {
      const scope = scopedFilters(filters);
      return marketplaceReleaseReadiness({
        persistence,
        namespace: persistenceNamespace(storage.namespace),
        tenant: scope,
        projectId: filters.projectId,
        foundryConfig: context.foundryConfig,
        blobStore: createPlatformBlobStore(appRoot, storage),
        productTransferSigningKey: context.productTransferSigningKey,
        productTransferSigningKeyId: context.productTransferSigningKeyId,
        productTransferTrustedKeys: context.productTransferTrustedKeys,
        catalogProbe: () => effectiveCatalog(filters),
        schedulerStatus: context.installationSchedulerStatus,
        foundryProductStatusReporterConfigured: Boolean(context.foundryProductStatusReporter),
        connectedHubSecrets: context.connectedHubSecrets,
        connectedHubClient: context.connectedHubClient,
        projects: context.projectResources,
        pipelineBuilds: context.pipelineBuilds,
      });
    }
 };
}
