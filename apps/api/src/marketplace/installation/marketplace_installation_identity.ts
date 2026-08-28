import { createHash } from "node:crypto";
import type {
  MarketplaceInstallationBatchReference,
  MarketplaceInstallRequest,
  MarketplaceProduct,
  MarketplaceProductInstallationMode
} from "#shared/marketplace";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  marketplaceAgentResourceLockKey,
  marketplaceAgentResources
} from "../installers/marketplace_agent_resource_installer.js";
import {
  marketplaceCodeTemplateResourceLockKey,
  marketplaceCodeTemplateResources
} from "../installers/marketplace_code_template_resource_installer.js";
import {
  marketplaceDataSourceResourceLockKey,
  marketplaceDataSourceResources
} from "../installers/marketplace_data_source_resource_installer.js";
import {
  marketplaceFunctionResourceLockKey,
  marketplaceFunctionResources
} from "../installers/marketplace_function_resource_installer.js";
import {
  marketplaceModelResourceLockKey,
  marketplaceModelResources
} from "../installers/marketplace_model_resource_installer.js";
import {
  marketplacePipelineResourceLockKey,
  marketplacePipelineResources
} from "../installers/marketplace_pipeline_resource_installer.js";
import {
  marketplaceProjectFileResourceLockKey,
  marketplaceProjectFileResources
} from "../installers/marketplace_project_file_resource_installer.js";
import {
  marketplaceScenarioResourceLockKey,
  marketplaceScenarioResources
} from "../installers/marketplace_scenario_resource_installer.js";
import {
  marketplaceVertexGraphResourceLockKey,
  marketplaceVertexGraphResources
} from "../installers/marketplace_vertex_graph_resource_installer.js";
import {
  marketplaceWorkshopResourceLockKey,
  marketplaceWorkshopResources
} from "../installers/marketplace_workshop_resource_installer.js";
import { MarketplaceError } from "../core/marketplace_error.js";
import {
  marketplacePersistenceNamespace,
  marketplaceTenantScope
} from "../core/marketplace_installation_repository.js";
import type { MarketplaceFoundryProductExecution } from "../products/marketplace_foundry_products.js";

export interface MarketplaceInstallationIdentity {
  idempotencyKey: string;
  installationId: string;
  requestFingerprint: string;
}

interface MarketplaceInstallationIdentityOptions {
  batch?: MarketplaceInstallationBatchReference;
  foundryProduct?: MarketplaceFoundryProductExecution;
}

export function canonicalMarketplaceJson(value: unknown): string {
  if (value === undefined || value === null) return "null";
  if (Array.isArray(value)) return `[${value.map(canonicalMarketplaceJson).join(",")}]`;
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalMarketplaceJson(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function requireMarketplaceIdempotencyKey(value: unknown): string {
  const key = typeof value === "string" ? value.trim() : "";
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{7,199}$/u.test(key)) {
    throw new MarketplaceError(
      "marketplace installation idempotencyKey must contain 8-200 safe characters",
      400
    );
  }
  return key;
}

export function marketplaceInstallationIdentity(
  request: MarketplaceInstallRequest,
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope,
  projectId: string,
  execution: MarketplaceInstallationIdentityOptions
): MarketplaceInstallationIdentity {
  const idempotencyKey = requireMarketplaceIdempotencyKey(request.idempotencyKey);
  const scopeDigest = sha256(canonicalMarketplaceJson({
    namespace: marketplacePersistenceNamespace(storage),
    ...marketplaceTenantScope(tenant),
    projectId,
    idempotencyKey
  }));
  const requestFingerprint = `sha256:${sha256(canonicalMarketplaceJson({
    idempotencyKey,
    productId: request.productId,
    version: request.version,
    installationMode: request.installationMode,
    operation: request.operation,
    sourceInstallationId: request.sourceInstallationId,
    projectId,
    projectName: request.projectName,
    target: request.target,
    installedBy: request.installedBy,
    inputValues: request.inputValues,
    inputPresetSelections: request.inputPresetSelections,
    dataSourceBindings: request.dataSourceBindings,
    activationMode: request.activationMode,
    batch: execution.batch,
    foundryProduct: execution.foundryProduct
  }))}`;
  return {
    idempotencyKey,
    installationId: `marketplace-installation-${scopeDigest.slice(0, 40)}`,
    requestFingerprint
  };
}

export function marketplaceInstallationIdempotencyLockKey(
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope,
  projectId: string,
  idempotencyKey: string
): string {
  return canonicalMarketplaceJson([
    "marketplace-installation-idempotency",
    marketplacePersistenceNamespace(storage),
    marketplaceTenantScope(tenant),
    projectId,
    idempotencyKey
  ]);
}

export function marketplaceInstallationProductLockKey(
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope,
  projectId: string,
  productId: string,
  installationMode: MarketplaceProductInstallationMode
): string {
  return canonicalMarketplaceJson([
    "marketplace-installation-product",
    marketplacePersistenceNamespace(storage),
    marketplaceTenantScope(tenant),
    installationMode === "singleton" ? "tenant" : projectId,
    productId
  ]);
}

export function marketplaceInstallationDraftId(
  installationId: string,
  kind: "ontology" | "ontology-link" | "action" | "manifest",
  resourceId: string
): string {
  const digest = sha256(canonicalMarketplaceJson([
    "marketplace-installation-draft",
    installationId,
    kind,
    resourceId
  ]));
  return `marketplace-draft-${digest.slice(0, 40)}`;
}

/** Acquire every required resource lock in one canonical deadlock-safe order. */
export function withMarketplaceInstallResourceLocks<T>(
  product: MarketplaceProduct,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope,
  projectId: string,
  task: () => Promise<T>
): Promise<T> {
  if (!persistence.withAdvisoryLock) {
    throw new MarketplaceError(
      "cross-instance advisory locking is required for Marketplace resource installation",
      503
    );
  }
  const acquire = <R>(key: string, next: () => Promise<R>): Promise<R> =>
    persistence.withAdvisoryLock!(key, next, { timeoutMs: 10_000 });
  const withVertexGraphLock = marketplaceVertexGraphResources(product).length
    ? () => acquire(marketplaceVertexGraphResourceLockKey(storage, tenant, projectId), task)
    : task;
  const withScenarioLock = marketplaceScenarioResources(product).length
    ? () => acquire(marketplaceScenarioResourceLockKey(storage, tenant, projectId), withVertexGraphLock)
    : withVertexGraphLock;
  const withProjectFileLock = marketplaceProjectFileResources(product).length
    ? () => acquire(marketplaceProjectFileResourceLockKey(storage, tenant, projectId), withScenarioLock)
    : withScenarioLock;
  const withPipelineLock = marketplacePipelineResources(product).length
    ? () => acquire(marketplacePipelineResourceLockKey(storage, tenant, projectId), withProjectFileLock)
    : withProjectFileLock;
  const withCodeTemplateLock = marketplaceCodeTemplateResources(product).length
    ? () => acquire(marketplaceCodeTemplateResourceLockKey(storage, tenant, projectId), withPipelineLock)
    : withPipelineLock;
  const withDataSourceLock = marketplaceDataSourceResources(product).length
    ? () => acquire(marketplaceDataSourceResourceLockKey(storage, tenant, projectId), withCodeTemplateLock)
    : withCodeTemplateLock;
  const withWorkshopLock = marketplaceWorkshopResources(product).length
    ? () => acquire(marketplaceWorkshopResourceLockKey(storage, tenant, projectId), withDataSourceLock)
    : withDataSourceLock;
  const withFunctionLock = marketplaceFunctionResources(product).length
    ? () => acquire(marketplaceFunctionResourceLockKey(storage, tenant, projectId), withWorkshopLock)
    : withWorkshopLock;
  const withAgentLock = marketplaceAgentResources(product).length
    ? () => acquire(marketplaceAgentResourceLockKey(storage, tenant, projectId), withFunctionLock)
    : withFunctionLock;
  return marketplaceModelResources(product).length
    ? acquire(marketplaceModelResourceLockKey(storage, tenant), withAgentLock)
    : withAgentLock();
}
