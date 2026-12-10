import type { MarketplaceInstallation } from "#shared/marketplace";
import type { PlatformProjectRecord } from "#shared/projects";
import type { PlatformPersistenceWriteOperation } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { PlatformProjectAccessOptions } from "../platform_project_contract.js";
import { projectAccessIsElevated } from "../access/platform_project_access_elevation.js";
import { PlatformProjectError } from "../model/platform_project_errors.js";

export interface PlatformMarketplaceProjectLock {
  schemaVersion: "marketplace-project-lock/v1";
  installationId: string;
  productId: string;
  productVersion: string;
  lockedAt: string;
  lockedBy: string;
}

export interface PlatformMarketplaceProjectUnlockAudit {
  schemaVersion: "marketplace-project-unlock/v1";
  installationId: string;
  reason: string;
  unlockedAt: string;
  unlockedBy: string;
}

export function marketplaceProjectLockOperation(
  project: PlatformProjectRecord,
  installation: MarketplaceInstallation,
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope,
): PlatformPersistenceWriteOperation | undefined {
  if (!marketplaceInstallationSupportsProjectLock(installation) || installation.target?.lockProject !== true) return undefined;
  const lockedAt = installation.completedAt ?? installation.installedAt;
  return {
    kind: "project.upsert",
    namespace: persistenceNamespace(storage.namespace),
    ...tenant,
    expectedUpdatedAt: project.updatedAt,
    project: {
      ...project,
      updatedAt: lockedAt,
      updatedBy: installation.installedBy,
      metadata: marketplaceProjectLockMetadata(
        project,
        installation,
        installation.installedBy,
        lockedAt,
      ),
    },
  };
}

export function marketplaceInstallationSupportsProjectLock(
  installation: Pick<MarketplaceInstallation, "installationMode">,
): boolean {
  return installation.installationMode === "production"
    || installation.installationMode === "singleton";
}

export function marketplaceProjectLockMetadata(
  project: PlatformProjectRecord,
  installation: MarketplaceInstallation,
  actor: string,
  lockedAt: string,
): Record<string, unknown> {
  if (!marketplaceInstallationSupportsProjectLock(installation)) {
    throw new PlatformProjectError(
      "only Production or Singleton Marketplace installations support project locking",
      409,
    );
  }
  const current = marketplaceProjectLock(project);
  if (current && current.installationId !== installation.installationId) {
    throw new PlatformProjectError(
      `project is locked by a different Marketplace installation '${current.installationId}'`,
      409,
    );
  }
  return {
    ...(project.metadata ?? {}),
    marketplaceProjectLock: {
      schemaVersion: "marketplace-project-lock/v1",
      installationId: installation.installationId,
      productId: installation.productId,
      productVersion: installation.version,
      lockedAt,
      lockedBy: actor,
    } satisfies PlatformMarketplaceProjectLock,
  };
}

export function assertMarketplaceProjectMutationAllowed(
  project: PlatformProjectRecord,
  access: PlatformProjectAccessOptions,
  projectId: string,
): void {
  const lock = marketplaceProjectLock(project);
  if (!lock) return;
  if (projectAccessIsElevated(access, "marketplace.execute", { projectId })) return;
  throw new PlatformProjectError(
    `project is locked by managed Marketplace installation '${lock.installationId}'`,
    423,
  );
}

export function marketplaceProjectLock(project: PlatformProjectRecord): PlatformMarketplaceProjectLock | undefined {
  const candidate = project.metadata?.marketplaceProjectLock;
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return undefined;
  const lock = candidate as Partial<PlatformMarketplaceProjectLock>;
  return lock.schemaVersion === "marketplace-project-lock/v1" &&
    typeof lock.installationId === "string" &&
    typeof lock.productId === "string" &&
    typeof lock.productVersion === "string" &&
    typeof lock.lockedAt === "string" &&
    typeof lock.lockedBy === "string"
    ? (lock as PlatformMarketplaceProjectLock)
    : undefined;
}

export function marketplaceProjectUnlockMetadata(
  project: PlatformProjectRecord,
  installationId: string,
  actor: string,
  reason: string,
  unlockedAt: string,
): Record<string, unknown> {
  const lock = marketplaceProjectLock(project);
  if (!lock) throw new PlatformProjectError("project is not locked by Marketplace", 409);
  if (lock.installationId !== installationId) {
    throw new PlatformProjectError(
      `project is locked by a different Marketplace installation '${lock.installationId}'`,
      409,
    );
  }
  const metadata = { ...(project.metadata ?? {}) };
  delete metadata.marketplaceProjectLock;
  metadata.marketplaceProjectUnlock = {
    schemaVersion: "marketplace-project-unlock/v1",
    installationId,
    reason,
    unlockedAt,
    unlockedBy: actor,
  } satisfies PlatformMarketplaceProjectUnlockAudit;
  return metadata;
}
