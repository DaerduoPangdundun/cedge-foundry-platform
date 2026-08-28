import type {
  MarketplaceCatalogSeed,
  MarketplaceProductTransferReadinessResponse,
  MarketplaceReleaseReadinessResponse,
} from "#shared/marketplace";
import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformFoundryConfigService,
  PlatformPipelineService,
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { MarketplaceInstallationReconciliationSchedulerStatus } from "../installation/marketplace_installation_reconciliation_scheduler.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { marketplaceProductTransferSigner } from "../products/marketplace_product_transfer.js";
import type { PlatformSecretStore } from "../../platform/secrets/platform_secret_store.js";
import {
  marketplaceConnectedHubReadinessCheck,
  type MarketplaceConnectedHubClient,
} from "../hubs/marketplace_connected_hubs.js";
import {
  marketplaceProductResourceManifest,
  marketplaceProductResourceManifestIssues,
} from "../packages/marketplace_resource_manifest.js";

interface MarketplaceReadinessDependencies {
  persistence?: PlatformPersistenceService;
  namespace: string;
  tenant: PlatformTenantScope;
  projectId?: string;
  foundryConfig?: Pick<
    PlatformFoundryConfigService,
    "listPublishedDrafts" | "listDrafts" | "createDraft" | "createDrafts" | "publishDraft"
  >;
  blobStore: PlatformBlobStore;
  productTransferSigningKey?: string;
  productTransferSigningKeyId?: string;
  productTransferTrustedKeys?: string;
  catalogProbe: () => Promise<MarketplaceCatalogSeed>;
  schedulerStatus?: () => (
    MarketplaceInstallationReconciliationSchedulerStatus & { started: boolean }
  ) | undefined;
  /** True only when a durable provider status-reporting adapter is configured. */
  foundryProductStatusReporterConfigured?: boolean;
  connectedHubSecrets?: PlatformSecretStore;
  connectedHubClient?: MarketplaceConnectedHubClient;
  projects?: Pick<
    PlatformProjectService,
    "getResource" | "getResourceBatchCreateOperations" | "getResourceUpdateOperations"
  >;
  pipelineBuilds?: Pick<PlatformPipelineService, "deployWorkspace">;
}

type ReleaseCheck = MarketplaceReleaseReadinessResponse["checks"][number];

export async function marketplaceProductTransferInfrastructureReadiness(
  dependencies: MarketplaceReadinessDependencies,
): Promise<MarketplaceProductTransferReadinessResponse> {
  const checks: MarketplaceProductTransferReadinessResponse["checks"] = [];
  let keyId: string | undefined;
  let algorithm: MarketplaceProductTransferReadinessResponse["algorithm"];
  let trustedKeyIds: string[] | undefined;
  try {
    const signer = marketplaceProductTransferSigner(
      dependencies.productTransferSigningKey,
      dependencies.productTransferSigningKeyId,
      dependencies.productTransferTrustedKeys,
    );
    keyId = signer.keyId;
    algorithm = signer.algorithm;
    trustedKeyIds = [...signer.trustedKeyIds];
    checks.push({ id: "signing", status: "ready", message: "Product transfer signing key and trusted verification keyring are configured." });
  } catch (error) {
    checks.push({ id: "signing", status: "blocked", message: errorMessage(error) });
  }
  if (
    !dependencies.foundryConfig?.listPublishedDrafts
    || !dependencies.foundryConfig.createDraft
    || !dependencies.foundryConfig.createDrafts
  ) {
    checks.push({ id: "foundry_config", status: "blocked", message: "Foundry Config publication and atomic batch-draft services are unavailable." });
  } else {
    try {
      await dependencies.foundryConfig.listPublishedDrafts({
        ...dependencies.tenant,
        limit: 1,
        kind: "workspace",
        payloadKeys: ["marketplaceProduct"],
        ...(dependencies.projectId ? { projectId: dependencies.projectId } : {}),
      });
      checks.push({ id: "foundry_config", status: "ready", message: "Foundry Config Marketplace publication probe succeeded." });
    } catch (error) {
      checks.push({ id: "foundry_config", status: "blocked", message: `Foundry Config Marketplace publication probe failed: ${errorMessage(error)}` });
    }
  }
  await probeCatalogProjection(dependencies, checks);
  await probeBlobStore(dependencies.blobStore, checks);
  return {
    ready: checks.every((check) => check.status === "ready"),
    checkedAt: new Date().toISOString(),
    ...(keyId ? { keyId } : {}),
    ...(algorithm ? { algorithm } : {}),
    ...(trustedKeyIds ? { trustedKeyIds } : {}),
    checks,
  };
}

export async function marketplaceReleaseReadiness(
  dependencies: MarketplaceReadinessDependencies,
): Promise<MarketplaceReleaseReadinessResponse> {
  const checks: ReleaseCheck[] = [];
  await probePersistence(dependencies, checks);
  await probeCatalogProjection(dependencies, checks);
  await probeInstallationLedger(dependencies, checks);
  await probeFoundryConfig(dependencies, checks);
  await probeBlobStore(dependencies.blobStore, checks);
  probeTransferSigning(dependencies, checks);
  const catalog = await probePackageHydration(dependencies, checks);
  probeSupportedResources(catalog, checks);
  probeProductSettingsInfrastructure(dependencies, catalog, checks);
  await probeFoundryProductLifecycle(dependencies, catalog, checks);
  if (catalog) {
    try {
      checks.push(await marketplaceConnectedHubReadinessCheck({
        namespace: dependencies.namespace,
        tenant: dependencies.tenant,
        persistence: dependencies.persistence,
        secrets: dependencies.connectedHubSecrets,
        client: dependencies.connectedHubClient,
      }, catalog.productVersions ?? []));
    } catch (error) {
      checks.push({ id: "connected_hubs", status: "blocked", message: `Connected hub readiness probe failed: ${errorMessage(error)}` });
    }
  } else {
    checks.push({ id: "connected_hubs", status: "blocked", message: "Connected hub readiness cannot be evaluated because catalog hydration failed." });
  }
  probeScheduler(dependencies, checks);
  return {
    ready: checks.every((check) => check.status !== "blocked"),
    checkedAt: new Date().toISOString(),
    checks,
    summary: {
      stores: catalog?.stores.length ?? 0,
      products: catalog?.products.length ?? 0,
      versions: catalog?.productVersions?.length ?? 0,
    },
  };
}

function probeSupportedResources(
  catalog: MarketplaceCatalogSeed | undefined,
  checks: ReleaseCheck[],
): void {
  if (!catalog) {
    checks.push({
      id: "supported_resources",
      status: "blocked",
      message: "Marketplace supported-resource coverage cannot be evaluated because catalog hydration failed.",
    });
    return;
  }
  const products = catalog.productVersions?.map((version) => version.product) ?? catalog.products;
  const unsupported = products.flatMap((product) =>
    marketplaceProductResourceManifestIssues(marketplaceProductResourceManifest(product))
      .filter((issue) => issue.code === "unsupported_resource")
      .map((issue) => ({ productId: product.productId, resourceKey: issue.resourceKey ?? "unknown" })),
  );
  checks.push({
    id: "supported_resources",
    status: unsupported.length ? "blocked" : "ready",
    message: unsupported.length
      ? `Marketplace publication is blocked by ${unsupported.length} unsupported resource output${unsupported.length === 1 ? "" : "s"}.`
      : "Every published Marketplace resource output has a governed installation strategy.",
    details: {
      products: products.length,
      unsupportedResources: unsupported.length,
    },
  });
}

function probeProductSettingsInfrastructure(
  dependencies: MarketplaceReadinessDependencies,
  catalog: MarketplaceCatalogSeed | undefined,
  checks: ReleaseCheck[],
): void {
  if (!catalog) {
    checks.push({
      id: "product_settings",
      status: "blocked",
      message: "Product Settings infrastructure cannot be evaluated because catalog hydration failed.",
    });
    return;
  }
  const products = catalog.productVersions?.map((version) => version.product) ?? catalog.products;
  const folderProducts = products.filter((product) => product.devops?.folderStructure?.enabled);
  const datasetBuildProducts = products.filter((product) => product.devops?.buildSettings?.buildDatasets);
  const unsupportedModelBuildProducts = products.filter((product) =>
    product.devops?.buildSettings?.buildModels
    && product.resourceManifest?.resources.some((resource) => resource.kind === "model")
  );
  const reasons: string[] = [];
  if (folderProducts.length && (
    !dependencies.projects?.getResource
    || !dependencies.projects.getResourceBatchCreateOperations
    || !dependencies.projects.getResourceUpdateOperations
  )) {
    reasons.push("atomic project-folder hierarchy planning is unavailable");
  }
  if (datasetBuildProducts.length && !dependencies.pipelineBuilds?.deployWorkspace) {
    reasons.push("the governed Pipeline deployment runtime is unavailable");
  }
  if (unsupportedModelBuildProducts.length) {
    reasons.push("published products request Model builds for non-buildable AIP registry model outputs");
  }
  checks.push({
    id: "product_settings",
    status: reasons.length ? "blocked" : "ready",
    message: reasons.length
      ? `Marketplace Product Settings infrastructure is blocked: ${reasons.join("; ")}.`
      : "Marketplace Folder Structure and Build Settings infrastructure matches the published catalog.",
    details: {
      folderProducts: folderProducts.length,
      datasetBuildProducts: datasetBuildProducts.length,
      unsupportedModelBuildProducts: unsupportedModelBuildProducts.length,
    },
  });
}

async function probeFoundryProductLifecycle(
  dependencies: MarketplaceReadinessDependencies,
  catalog: MarketplaceCatalogSeed | undefined,
  checks: ReleaseCheck[],
): Promise<void> {
  if (!catalog) {
    checks.push({
      id: "foundry_product_lifecycle",
      status: "blocked",
      message: "Foundry product lifecycle readiness cannot be evaluated because catalog hydration failed.",
    });
    return;
  }
  const portableProducts = catalog.products.filter((product) => product.foundryProduct);
  const invalidProducts = portableProducts.filter((product) => (
    product.foundryProduct?.provider !== "apollo"
    || product.foundryProduct.portability !== "cross_enrollment"
    || !product.foundryProduct.distributionId.trim()
  ));
  if (invalidProducts.length) {
    checks.push({
      id: "foundry_product_lifecycle",
      status: "blocked",
      message: "Portable Foundry product catalog metadata is invalid.",
      details: { portableProducts: portableProducts.length, invalidProducts: invalidProducts.length },
    });
    return;
  }
  try {
    await dependencies.persistence?.experience?.listMarketplaceInstallationsPage(
      dependencies.namespace,
      { ...dependencies.tenant, foundryProductOnly: true, limit: 1 },
    );
  } catch (error) {
    checks.push({
      id: "foundry_product_lifecycle",
      status: "blocked",
      message: `Foundry product lifecycle ledger probe failed: ${errorMessage(error)}`,
    });
    return;
  }
  if (portableProducts.length > 0 && !dependencies.foundryProductStatusReporterConfigured) {
    checks.push({
      id: "foundry_product_lifecycle",
      status: "blocked",
      message: "Portable Foundry products are published, but durable Apollo lifecycle status reporting is not configured.",
      details: { portableProducts: portableProducts.length, statusReporting: false },
    });
    return;
  }
  checks.push({
    id: "foundry_product_lifecycle",
    status: "ready",
    message: portableProducts.length
      ? "Portable Foundry product lifecycle ledger and durable Apollo status reporting are configured."
      : "Foundry product lifecycle ledger is ready; no portable products currently require Apollo status reporting.",
    details: {
      portableProducts: portableProducts.length,
      statusReporting: Boolean(dependencies.foundryProductStatusReporterConfigured),
    },
  });
}

async function probePersistence(
  dependencies: MarketplaceReadinessDependencies,
  checks: ReleaseCheck[],
): Promise<void> {
  if (!dependencies.persistence) {
    checks.push({ id: "persistence", status: "blocked", message: "Marketplace persistence service is unavailable." });
    return;
  }
  try {
    await dependencies.persistence.ready();
    const health = await dependencies.persistence.ping();
    checks.push({
      id: "persistence",
      status: health.ok ? "ready" : "blocked",
      message: health.ok ? "Marketplace persistence health probe succeeded." : "Marketplace persistence health probe reported not ready.",
      details: { backend: health.status.backend, state: health.status.state },
    });
  } catch (error) {
    checks.push({ id: "persistence", status: "blocked", message: `Marketplace persistence health probe failed: ${errorMessage(error)}` });
  }
}

async function probeCatalogProjection(
  dependencies: MarketplaceReadinessDependencies,
  checks: Array<ReleaseCheck | MarketplaceProductTransferReadinessResponse["checks"][number]>,
): Promise<void> {
  const catalogProjection = dependencies.persistence?.marketplaceCatalog;
  if (!catalogProjection) {
    checks.push({ id: "catalog_projection", status: "blocked", message: "Marketplace catalog projection persistence is unavailable." });
    return;
  }
  try {
    await catalogProjection.listCurrentEntriesPage(dependencies.namespace, {
      ...dependencies.tenant,
      ...(dependencies.projectId ? { projectId: dependencies.projectId } : {}),
      limit: 1,
    });
    checks.push({ id: "catalog_projection", status: "ready", message: "Marketplace catalog projection probe succeeded." });
  } catch (error) {
    checks.push({ id: "catalog_projection", status: "blocked", message: `Marketplace catalog projection probe failed: ${errorMessage(error)}` });
  }
}

async function probeInstallationLedger(
  dependencies: MarketplaceReadinessDependencies,
  checks: ReleaseCheck[],
): Promise<void> {
  const experience = dependencies.persistence?.experience;
  if (!experience) {
    checks.push({ id: "installation_ledger", status: "blocked", message: "Marketplace installation ledger persistence is unavailable." });
    return;
  }
  try {
    await experience.listMarketplaceInstallationsPage(dependencies.namespace, {
      ...dependencies.tenant,
      ...(dependencies.projectId ? { projectId: dependencies.projectId } : {}),
      limit: 1,
    });
    checks.push({ id: "installation_ledger", status: "ready", message: "Marketplace installation ledger probe succeeded." });
  } catch (error) {
    checks.push({ id: "installation_ledger", status: "blocked", message: `Marketplace installation ledger probe failed: ${errorMessage(error)}` });
  }
}

async function probeFoundryConfig(
  dependencies: MarketplaceReadinessDependencies,
  checks: ReleaseCheck[],
): Promise<void> {
  if (
    !dependencies.foundryConfig?.listPublishedDrafts
    || !dependencies.foundryConfig.listDrafts
    || !dependencies.foundryConfig.createDraft
    || !dependencies.foundryConfig.createDrafts
    || !dependencies.foundryConfig.publishDraft
  ) {
    checks.push({ id: "foundry_config", status: "blocked", message: "Foundry Config publication, draft-group reads, and atomic batch-draft services are unavailable." });
    return;
  }
  try {
    await Promise.all([
      dependencies.foundryConfig.listPublishedDrafts({
        ...dependencies.tenant,
        limit: 1,
        kind: "workspace",
        payloadKeys: ["marketplaceProduct", "marketplaceStore"],
        ...(dependencies.projectId ? { projectId: dependencies.projectId } : {}),
      }),
      dependencies.foundryConfig.listDrafts({
        ...dependencies.tenant,
        limit: 1,
        kind: "workspace",
        resourceType: "marketplace_product_draft_group",
        ...(dependencies.projectId ? { projectId: dependencies.projectId } : {}),
      }),
    ]);
    checks.push({ id: "foundry_config", status: "ready", message: "Foundry Config Marketplace publication and product draft-group probes succeeded." });
  } catch (error) {
    checks.push({ id: "foundry_config", status: "blocked", message: `Foundry Config Marketplace publication probe failed: ${errorMessage(error)}` });
  }
}

async function probeBlobStore(
  blobStore: PlatformBlobStore,
  checks: Array<ReleaseCheck | MarketplaceProductTransferReadinessResponse["checks"][number]>,
): Promise<void> {
  try {
    if (blobStore.listPage) {
      await blobStore.listPage({ limit: 1 });
    } else {
      await blobStore.list({ collection: "__marketplace_release_readiness_probe__" });
    }
    checks.push({ id: "blob_store", status: "ready", message: "Marketplace Blob storage probe succeeded." });
  } catch (error) {
    checks.push({ id: "blob_store", status: "blocked", message: `Marketplace Blob storage probe failed: ${errorMessage(error)}` });
  }
}

function probeTransferSigning(
  dependencies: MarketplaceReadinessDependencies,
  checks: ReleaseCheck[],
): void {
  try {
    const signer = marketplaceProductTransferSigner(
      dependencies.productTransferSigningKey,
      dependencies.productTransferSigningKeyId,
      dependencies.productTransferTrustedKeys,
    );
    checks.push({
      id: "transfer_signing",
      status: "ready",
      message: "Marketplace product transfer signing and trusted verification keyring are configured.",
      details: { keyId: signer.keyId, algorithm: signer.algorithm, trustedKeys: signer.trustedKeyIds.length }
    });
  } catch (error) {
    checks.push({ id: "transfer_signing", status: "blocked", message: errorMessage(error) });
  }
}

async function probePackageHydration(
  dependencies: MarketplaceReadinessDependencies,
  checks: ReleaseCheck[],
): Promise<MarketplaceCatalogSeed | undefined> {
  try {
    const catalog = await dependencies.catalogProbe();
    checks.push({
      id: "package_hydration",
      status: "ready",
      message: "Published Marketplace package hydration and catalog validation succeeded.",
      details: {
        stores: catalog.stores.length,
        products: catalog.products.length,
        versions: catalog.productVersions?.length ?? 0,
      },
    });
    return catalog;
  } catch (error) {
    checks.push({ id: "package_hydration", status: "blocked", message: `Published Marketplace package hydration failed: ${errorMessage(error)}` });
    return undefined;
  }
}

function probeScheduler(
  dependencies: MarketplaceReadinessDependencies,
  checks: ReleaseCheck[],
): void {
  const status = dependencies.schedulerStatus?.();
  if (!status) {
    checks.push({ id: "reconciliation_scheduler", status: "blocked", message: "Marketplace reconciliation and automatic-upgrade scheduler is unavailable." });
    return;
  }
  const blocked = !status.started || Boolean(status.lastError);
  checks.push({
    id: "reconciliation_scheduler",
    status: blocked ? "blocked" : "ready",
    message: !status.started
      ? "Marketplace reconciliation and automatic-upgrade scheduler is not started."
      : status.lastError
        ? `Marketplace reconciliation scheduler reported an error: ${status.lastError}`
        : "Marketplace reconciliation and automatic-upgrade scheduler is running.",
    details: {
      started: status.started,
      ticks: status.ticks,
      failedTicks: status.failedTicks,
      pendingInstallations: status.pendingInstallations,
      autoUpgradeFailures: status.autoUpgradeFailures,
      foundryProductReportingConfigured: status.foundryProductReportingConfigured ?? false,
      foundryProductReportsAttempted: status.foundryProductReportsAttempted,
      foundryProductReportsReported: status.foundryProductReportsReported,
      foundryProductReportsRetrying: status.foundryProductReportsRetrying,
      connectedHubPublishingConfigured: status.connectedHubPublishingConfigured ?? false,
      connectedHubPublicationsAttempted: status.connectedHubPublicationsAttempted,
      connectedHubPublicationsPublished: status.connectedHubPublicationsPublished,
      connectedHubPublicationsRetrying: status.connectedHubPublicationsRetrying,
    },
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
