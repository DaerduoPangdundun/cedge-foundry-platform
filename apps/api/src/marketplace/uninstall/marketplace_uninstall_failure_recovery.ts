import type {
  MarketplaceInstallation,
  MarketplaceInstallationResponse,
  MarketplaceUninstallJob
} from "#shared/marketplace";
import {
  getFoundryConfigDraft
} from "../../platform/foundry-config/foundry_config.js";
import {
  persistenceNamespace
} from "../../core/persistence/platform_persistence_helpers.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../../platform/tenancy/platform_tenant_scope.js";
import {
  getMarketplaceInstallationById,
  listMarketplaceInstallations,
  marketplaceInstallationResponseFromWrite,
  MarketplaceError,
  type MarketplaceContext
} from "../core/marketplace.js";
import { requireMarketplaceInteractiveProjectAccess } from "../core/marketplace_project_access.js";
import {
  getMarketplaceUninstallJob,
  writeMarketplaceUninstallJob
} from "./marketplace_uninstall_persistence.js";

interface MarketplaceUninstallFailureScope {
  appRoot: string;
  uninstallId: string;
  actor: string;
  namespace: string;
  storage: PlatformStorageOptions;
  persistence: PlatformPersistenceService;
  tenant: Required<PlatformTenantScope>;
  projectId: string;
}

export async function retryMarketplaceUninstall(
  appRoot: string,
  uninstallId: string,
  actor: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceContext = {},
  projectAccess?: PlatformProjectAccessOptions
): Promise<MarketplaceInstallationResponse> {
  const scope = requiredFailureScope(
    appRoot,
    uninstallId,
    actor,
    storage,
    persistence,
    filters,
    projectAccess,
    "retry"
  );
  return scope.persistence.withAdvisoryLock!(
    uninstallLockKey(scope),
    async () => {
      const job = await requiredFailedJob(scope);
      if (!job.resources.some((resource) => resource.status === "failed")) {
        throw new MarketplaceError(
          "Marketplace uninstall retry requires at least one failed resource",
          409
        );
      }
      const authorization = await getFoundryConfigDraft(
        scope.appRoot,
        job.authorizationDraftId,
        scope.storage,
        scope.persistence,
        { ...scope.tenant, projectId: scope.projectId }
      );
      if (authorization.status !== "published") {
        throw new MarketplaceError(
          "Marketplace uninstall retry requires the original authorization to remain published",
          409
        );
      }
      const { installation, installations } = await scopedInstallation(scope, job);
      const retriedAt = nowIso();
      const retried = await persistJob(scope, {
        ...job,
        attempt: (job.attempt ?? 1) + 1,
        status: "creating_cleanup_drafts",
        cleanupDraftIds: [],
        resources: job.resources.map((resource) =>
          resource.status === "failed"
            ? { ...resource, status: "pending" as const, reason: undefined }
            : resource
        ),
        updatedAt: retriedAt,
        lastRetriedAt: retriedAt,
        lastRetriedBy: scope.actor,
        failureReason: undefined
      });
      return installationResponse(
        installation,
        retried,
        "uninstalling",
        installations,
        scope
      );
    },
    { timeoutMs: 10_000 }
  );
}

export async function forceDeleteMarketplaceUninstall(
  appRoot: string,
  uninstallId: string,
  actor: string,
  reason: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceContext = {},
  projectAccess?: PlatformProjectAccessOptions
): Promise<MarketplaceInstallationResponse> {
  const scope = requiredFailureScope(
    appRoot,
    uninstallId,
    actor,
    storage,
    persistence,
    filters,
    projectAccess,
    "force delete"
  );
  const forceReason = reason.trim();
  if (!forceReason) {
    throw new MarketplaceError("Marketplace force delete requires a reason");
  }
  return scope.persistence.withAdvisoryLock!(
    uninstallLockKey(scope),
    async () => {
      const job = await requiredFailedJob(scope);
      const { installation, installations } = await scopedInstallation(scope, job);
      const forcedAt = nowIso();
      const completed = await persistJob(scope, {
        ...job,
        status: "completed",
        resources: job.resources.map((resource) =>
          resource.status === "deleted" || resource.status === "retained"
            ? resource
            : {
                ...resource,
                status: "retained" as const,
                reason: `Retained after force delete: ${forceReason}`
              }
        ),
        updatedAt: forcedAt,
        completedAt: forcedAt,
        forced: true,
        forcedAt,
        forcedBy: scope.actor,
        forceReason,
        failureReason: undefined
      });
      return installationResponse(
        installation,
        completed,
        "uninstalled",
        installations,
        scope,
        [uninstallEvent(installation, completed, scope)]
      );
    },
    { timeoutMs: 10_000 }
  );
}

function requiredFailureScope(
  appRoot: string,
  uninstallId: string,
  actor: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  filters: MarketplaceContext,
  projectAccess: PlatformProjectAccessOptions | undefined,
  operation: string
): MarketplaceUninstallFailureScope {
  if (!persistence) {
    throw new MarketplaceError(
      `PostgreSQL persistence is required for Marketplace uninstall ${operation}`,
      503
    );
  }
  if (!persistence.withAdvisoryLock) {
    throw new MarketplaceError(
      `cross-instance advisory locking is required for Marketplace uninstall ${operation}`,
      503
    );
  }
  const projectId = filters.projectId?.trim();
  if (!projectId) {
    throw new MarketplaceError(`Marketplace uninstall ${operation} requires projectId`);
  }
  const verifiedActor = actor.trim();
  if (!verifiedActor) {
    throw new MarketplaceError(
      `Marketplace uninstall ${operation} requires verified actor`,
      401
    );
  }
  requireMarketplaceInteractiveProjectAccess(verifiedActor, projectAccess, `uninstall ${operation}`);
  return {
    appRoot,
    uninstallId,
    actor: verifiedActor,
    namespace: persistenceNamespace(storage.namespace),
    storage,
    persistence,
    tenant: platformTenantScope(filters),
    projectId
  };
}

async function requiredFailedJob(
  scope: MarketplaceUninstallFailureScope
): Promise<MarketplaceUninstallJob> {
  const job = await getMarketplaceUninstallJob(
    scope.persistence,
    scope.namespace,
    scope.uninstallId,
    scope.tenant
  );
  if (!job) {
    throw new MarketplaceError("Marketplace uninstall job was not found", 404);
  }
  if (job.status !== "failed") {
    throw new MarketplaceError(
      "Only a failed Marketplace uninstall can be recovered",
      409
    );
  }
  return job;
}

async function scopedInstallation(
  scope: MarketplaceUninstallFailureScope,
  job: MarketplaceUninstallJob
): Promise<{
  installation: MarketplaceInstallation;
  installations: MarketplaceInstallation[];
}> {
  const installation = await getMarketplaceInstallationById(
    job.installationId,
    scope.storage,
    scope.persistence,
    { ...scope.tenant, projectId: scope.projectId }
  );
  if (!installation) {
    throw new MarketplaceError(
      "Marketplace uninstall installation was not found in project scope",
      404
    );
  }
  if (installation.projectId !== scope.projectId) {
    throw new MarketplaceError("Marketplace uninstall project scope mismatch", 403);
  }
  const installations = await listMarketplaceInstallations(
    scope.appRoot,
    scope.storage,
    scope.persistence,
    { ...scope.tenant, projectId: scope.projectId }
  );
  return { installation, installations };
}

function installationResponse(
  installation: MarketplaceInstallation,
  uninstall: MarketplaceUninstallJob,
  status: MarketplaceInstallation["status"],
  installations: MarketplaceInstallation[],
  scope: MarketplaceUninstallFailureScope,
  operations: PlatformPersistenceWriteOperation[] = []
): Promise<MarketplaceInstallationResponse> {
  return marketplaceInstallationResponseFromWrite(
    {
      ...installation,
      status,
      uninstall,
      ...(status === "uninstalled" ? { completedAt: uninstall.completedAt } : {})
    },
    installations,
    scope.storage,
    scope.persistence,
    scope.tenant,
    { ...scope.tenant, projectId: scope.projectId },
    false,
    operations
  );
}

async function persistJob(
  scope: MarketplaceUninstallFailureScope,
  job: MarketplaceUninstallJob
): Promise<MarketplaceUninstallJob> {
  await writeMarketplaceUninstallJob(
    scope.persistence,
    scope.namespace,
    job,
    scope.tenant
  );
  return job;
}

function uninstallEvent(
  installation: MarketplaceInstallation,
  uninstall: MarketplaceUninstallJob,
  scope: MarketplaceUninstallFailureScope
): PlatformPersistenceWriteOperation {
  return {
    kind: "event.append",
    event: {
      namespace: scope.namespace,
      area: "marketplace",
      ...scope.tenant,
      eventType: "marketplace.product.uninstalled",
      recordId: installation.installationId,
      payload: {
        at: uninstall.completedAt,
        uninstallId: uninstall.uninstallId,
        installationId: installation.installationId,
        productId: installation.productId,
        version: installation.version,
        projectId: installation.projectId,
        actor: scope.actor,
        forced: true,
        forcedAt: uninstall.forcedAt,
        forcedBy: uninstall.forcedBy,
        forceReason: uninstall.forceReason,
        resources: uninstall.resources
      }
    }
  };
}

function uninstallLockKey(scope: MarketplaceUninstallFailureScope): string {
  return JSON.stringify([
    "marketplace-uninstall",
    scope.namespace,
    scope.tenant,
    scope.projectId,
    scope.uninstallId
  ]);
}

function nowIso(): string {
  return new Date().toISOString();
}
