import type {
  MarketplaceUninstallJob
} from "#shared/marketplace";
import type {
  PlatformPersistenceService
} from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformTenantScope
} from "../../platform/tenancy/platform_tenant_scope.js";
import {
  getMarketplaceExecution,
  listMarketplaceExecutions,
  writeMarketplaceExecution
} from "../core/marketplace_execution_persistence.js";

const MARKETPLACE_UNINSTALL_KIND = {
  kindId: "marketplace.uninstall-command",
  displayName: "Marketplace uninstall command",
  description: "Governed, restart-safe Marketplace product removal.",
  scope: "project",
  lifecycle: "job",
  allowedStatuses: [
    "awaiting_authorization",
    "creating_cleanup_drafts",
    "awaiting_cleanup_review",
    "completed",
    "failed"
  ],
  terminalStatuses: ["completed", "failed"],
  defaultMaxAttempts: 10
} as const;

export async function getMarketplaceUninstallJob(
  persistence: PlatformPersistenceService,
  namespace: string,
  uninstallId: string,
  tenant: PlatformTenantScope
): Promise<MarketplaceUninstallJob | null> {
  return getMarketplaceExecution(
    persistence,
    namespace,
    MARKETPLACE_UNINSTALL_KIND.kindId,
    uninstallId,
    tenant
  );
}

export async function writeMarketplaceUninstallJob(
  persistence: PlatformPersistenceService,
  namespace: string,
  job: MarketplaceUninstallJob,
  tenant: PlatformTenantScope
): Promise<void> {
  await writeMarketplaceExecution(
    persistence,
    MARKETPLACE_UNINSTALL_KIND,
    namespace,
    job.uninstallId,
    job.projectId,
    job.requestedBy,
    job,
    {
      status: job.status,
      startedAt: job.requestedAt,
      updatedAt: job.updatedAt,
      attempt: job.attempt ?? 1,
      maxAttempts: MARKETPLACE_UNINSTALL_KIND.defaultMaxAttempts
    },
    tenant
  );
}

export async function listActiveMarketplaceUninstallJobs(
  persistence: PlatformPersistenceService,
  namespace: string,
  tenant: PlatformTenantScope,
  limit: number
): Promise<MarketplaceUninstallJob[]> {
  const activeStatuses = [
    "awaiting_authorization",
    "creating_cleanup_drafts",
    "awaiting_cleanup_review"
  ] as const;
  const jobsById = new Map<string, MarketplaceUninstallJob>();
  const jobsByStatus = await Promise.all(activeStatuses.map((status) =>
    listMarketplaceExecutions<MarketplaceUninstallJob>(
      persistence,
      namespace,
      MARKETPLACE_UNINSTALL_KIND.kindId,
      tenant,
      limit,
      status
    )
  ));
  for (const jobs of jobsByStatus) {
    for (const job of jobs) jobsById.set(job.uninstallId, job);
  }
  return [...jobsById.values()]
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.uninstallId.localeCompare(left.uninstallId))
    .slice(0, limit);
}

export async function listMarketplaceUninstallJobs(
  persistence: PlatformPersistenceService,
  namespace: string,
  tenant: PlatformTenantScope,
  limit = 500
): Promise<MarketplaceUninstallJob[]> {
  return listMarketplaceExecutions(
    persistence,
    namespace,
    MARKETPLACE_UNINSTALL_KIND.kindId,
    tenant,
    limit
  );
}
