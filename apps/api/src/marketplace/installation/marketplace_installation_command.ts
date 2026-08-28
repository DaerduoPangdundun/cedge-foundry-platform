import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type {
  MarketplaceCatalogSeed,
  MarketplaceInstallationResponse,
  MarketplaceInstallRequest,
} from "#shared/marketplace";
import {
  getMarketplaceInstallationCommand,
  writeMarketplaceInstallationCommand,
  type MarketplaceInstallationCommand,
} from "./marketplace_installation_command_persistence.js";
import {
  marketplaceInstallationIdentity,
  marketplaceInstallationIdempotencyLockKey,
  marketplaceInstallationProductLockKey,
  withMarketplaceInstallResourceLocks,
} from "./marketplace_installation_identity.js";
import {
  marketplacePersistenceNamespace,
  marketplaceTenantScope,
  requireMarketplacePersistence,
} from "../core/marketplace_installation_repository.js";
import { getMarketplaceProduct, withMarketplaceCatalog } from "../core/marketplace_product_contract.js";
import { marketplaceInstallationModeForRequest } from "./marketplace_installation_transition.js";
import { MarketplaceError } from "../core/marketplace_error.js";
import {
  marketplaceInstallationProjectId,
  marketplaceStringValue,
  type MarketplaceContext,
  type MarketplaceExecutionOptions,
  type MarketplaceRuntimeContext,
} from "./marketplace_installation_validation.js";

export async function runMarketplaceInstallationCommand(
  appRoot: string,
  catalogSeed: MarketplaceCatalogSeed,
  request: MarketplaceInstallRequest,
  storage: PlatformStorageOptions = {},
  persistence: PlatformPersistenceService | undefined,
  filters: MarketplaceContext,
  context: MarketplaceRuntimeContext,
  execution: MarketplaceExecutionOptions,
  executeLocked: (input: {
    appRoot: string;
    catalog: MarketplaceCatalogSeed;
    request: MarketplaceInstallRequest;
    storage: PlatformStorageOptions;
    persistence: PlatformPersistenceService;
    filters: MarketplaceContext;
    context: MarketplaceRuntimeContext;
    execution: MarketplaceExecutionOptions;
    identity: ReturnType<typeof marketplaceInstallationIdentity>;
  }) => Promise<MarketplaceInstallationResponse>,
): Promise<MarketplaceInstallationResponse> {
  const persistenceService = requireMarketplacePersistence(persistence);
  if (!persistenceService.withAdvisoryLock) {
    throw new MarketplaceError("cross-instance advisory locking is required for Marketplace installations", 503);
  }
  const catalog = withMarketplaceCatalog(catalogSeed);
  const product = getMarketplaceProduct(marketplaceStringValue(request.productId), catalog, request.version);
  const tenant = marketplaceTenantScope(filters);
  const projectId = marketplaceInstallationProjectId(request, filters);
  const installationMode = marketplaceInstallationModeForRequest(product, request);
  const identity = marketplaceInstallationIdentity(request, storage, tenant, projectId, execution);
  return persistenceService.withAdvisoryLock(
    marketplaceInstallationIdempotencyLockKey(storage, tenant, projectId, identity.idempotencyKey),
    async () => {
      const persistCommand = !execution.batch;
      const commandNamespace = marketplacePersistenceNamespace(storage);
      const startedAt = new Date().toISOString();
      let command: MarketplaceInstallationCommand | undefined;
      if (persistCommand) {
        const existing = await getMarketplaceInstallationCommand(
          persistenceService,
          commandNamespace,
          identity.installationId,
          tenant,
        );
        if (existing && existing.requestFingerprint !== identity.requestFingerprint) {
          throw new MarketplaceError("marketplace installation idempotencyKey was already used for a different request", 409);
        }
        command = {
          schemaVersion: "marketplace-installation-command/v1",
          installationId: identity.installationId,
          idempotencyKey: identity.idempotencyKey,
          requestFingerprint: identity.requestFingerprint,
          request: {
            ...request,
            projectId,
            projectName: marketplaceStringValue(request.projectName) || projectId,
          },
          status: "running",
          startedAt: existing?.startedAt ?? startedAt,
          updatedAt: startedAt,
        };
        await writeMarketplaceInstallationCommand(persistenceService, commandNamespace, command, tenant);
      }
      try {
        const result = await persistenceService.withAdvisoryLock!(
          marketplaceInstallationProductLockKey(storage, tenant, projectId, product.productId, installationMode),
          () => withMarketplaceInstallResourceLocks(product, storage, persistenceService, tenant, projectId, () => executeLocked({
            appRoot, catalog, request, storage, persistence: persistenceService,
            filters, context, execution, identity,
          })),
          { timeoutMs: 10_000 },
        );
        if (command) {
          await writeMarketplaceInstallationCommand(persistenceService, commandNamespace, {
            ...command,
            status: result.installation.status === "installed"
              ? "completed"
              : result.installation.status === "installing" ? "awaiting_review" : "failed",
            updatedAt: new Date().toISOString(),
            ...(result.installation.failureReason ? { failureReason: result.installation.failureReason } : {}),
          }, tenant);
        }
        return result;
      } catch (error) {
        if (command) {
          await writeMarketplaceInstallationCommand(persistenceService, commandNamespace, {
            ...command,
            status: "failed",
            updatedAt: new Date().toISOString(),
            failureReason: error instanceof Error ? error.message : String(error),
          }, tenant);
        }
        throw error;
      }
    },
    { timeoutMs: 10_000 },
  );
}
