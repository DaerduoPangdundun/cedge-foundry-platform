import type {
  MarketplaceFoundryProductReportRunResult,
  MarketplaceFoundryProductStatusReport,
  MarketplaceInstallation,
} from "#shared/marketplace";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation,
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { MarketplaceError } from "../core/marketplace_error.js";
import {
  getMarketplaceInstallationByIdInternal,
  marketplacePersistenceNamespace,
  marketplaceTenantScope,
  requireMarketplacePersistence,
  writeInstallations,
} from "../core/marketplace_installation_repository.js";
import { canonicalMarketplaceJson } from "../installation/marketplace_installation_identity.js";
import { marketplaceInstallationWithRefreshedFoundryProductManagement } from "./marketplace_foundry_products.js";

const REPORT_LEASE_MS = 120_000;
const INITIAL_RETRY_MS = 5_000;
const MAX_RETRY_MS = 15 * 60_000;

/**
 * Provider integration boundary. Implementations must treat reportId as an
 * idempotency key because a crash after remote success can cause safe replay.
 */
export interface MarketplaceFoundryProductStatusReporter {
  readonly name: string;
  report(report: MarketplaceFoundryProductStatusReport): Promise<void>;
}

export async function reportPendingMarketplaceFoundryProductStatuses(options: {
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  tenant?: PlatformTenantScope;
  reporter?: MarketplaceFoundryProductStatusReporter;
  limit?: number;
  now?: Date;
  leaseMs?: number;
}): Promise<MarketplaceFoundryProductReportRunResult> {
  const reporter = options.reporter;
  if (!reporter) {
    return { configured: false, scanned: 0, attempted: 0, reported: 0, retrying: 0, skipped: 0 };
  }
  const persistence = requireMarketplacePersistence(options.persistence);
  const experience = persistence.experience;
  if (!experience || !persistence.withAdvisoryLock) {
    throw new MarketplaceError(
      "Durable Foundry product status reporting requires dedicated installation persistence and advisory locking.",
      503,
    );
  }
  const storage = options.storage ?? {};
  const tenant = marketplaceTenantScope(options.tenant);
  const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 100), 500));
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const page = await experience.listMarketplaceInstallationsPage(
    marketplacePersistenceNamespace(storage),
    {
      ...tenant,
      foundryProductOnly: true,
      foundryProductReportDueAt: nowIso,
      limit,
    },
  );
  const result: MarketplaceFoundryProductReportRunResult = {
    configured: true,
    scanned: page.installations.length,
    attempted: 0,
    reported: 0,
    retrying: 0,
    skipped: 0,
  };
  for (const candidate of page.installations) {
    const outcome = await persistence.withAdvisoryLock(
      reportLockKey(storage, tenant, candidate.installationId),
      () => reportInstallationStatus({
        candidate,
        storage,
        persistence,
        tenant,
        reporter,
        now,
        leaseMs: Math.max(10_000, options.leaseMs ?? REPORT_LEASE_MS),
      }),
      { timeoutMs: 10_000 },
    );
    result.attempted += outcome.attempted ? 1 : 0;
    result.reported += outcome.reported ? 1 : 0;
    result.retrying += outcome.retrying ? 1 : 0;
    result.skipped += outcome.skipped ? 1 : 0;
  }
  return result;
}

async function reportInstallationStatus(options: {
  candidate: MarketplaceInstallation;
  storage: PlatformStorageOptions;
  persistence: PlatformPersistenceService;
  tenant: PlatformTenantScope;
  reporter: MarketplaceFoundryProductStatusReporter;
  now: Date;
  leaseMs: number;
}): Promise<{ attempted?: true; reported?: true; retrying?: true; skipped?: true }> {
  const current = await getMarketplaceInstallationByIdInternal(
    options.storage,
    options.persistence,
    { ...options.tenant, projectId: options.candidate.projectId },
    options.candidate.installationId,
  );
  if (!current) return { skipped: true };
  const refreshed = marketplaceInstallationWithRefreshedFoundryProductManagement(current);
  const reporting = refreshed.foundryProduct?.reporting;
  if (!reporting || refreshed.foundryProduct?.deliveryMode !== "managed") return { skipped: true };
  if (!reportIsDue(reporting, options.now)) return { skipped: true };

  const claimedAt = options.now.toISOString();
  const claimed: MarketplaceInstallation = {
    ...refreshed,
    foundryProduct: {
      ...refreshed.foundryProduct,
      reporting: {
        reportId: reporting.reportId,
        status: "reporting",
        attempts: reporting.attempts + 1,
        updatedAt: claimedAt,
        leaseUntil: new Date(options.now.getTime() + options.leaseMs).toISOString(),
      },
    },
  };
  await persistReportingState(claimed, options, "claimed", claimedAt);
  const report = foundryProductStatusReport(claimed);
  try {
    await options.reporter.report(report);
  } catch (error) {
    const retryAt = new Date(
      options.now.getTime() + retryDelayMs(claimed.foundryProduct!.reporting!.attempts),
    ).toISOString();
    const retrying: MarketplaceInstallation = {
      ...claimed,
      foundryProduct: {
        ...claimed.foundryProduct!,
        reporting: {
          reportId: report.reportId,
          status: "retrying",
          attempts: claimed.foundryProduct!.reporting!.attempts,
          updatedAt: claimedAt,
          nextAttemptAt: retryAt,
          lastError: safeProviderError(error),
        },
      },
    };
    await persistReportingState(retrying, options, "retrying", claimedAt);
    return { attempted: true, retrying: true };
  }

  const reported: MarketplaceInstallation = {
    ...claimed,
    foundryProduct: {
      ...claimed.foundryProduct!,
      reporting: {
        reportId: report.reportId,
        status: "reported",
        attempts: claimed.foundryProduct!.reporting!.attempts,
        updatedAt: claimedAt,
        reportedAt: claimedAt,
      },
    },
  };
  await persistReportingState(reported, options, "reported", claimedAt);
  return { attempted: true, reported: true };
}

function foundryProductStatusReport(
  installation: MarketplaceInstallation,
): MarketplaceFoundryProductStatusReport {
  const management = installation.foundryProduct;
  const reporting = management?.reporting;
  if (!management || management.deliveryMode !== "managed" || !management.providerInstallationId || !reporting) {
    throw new MarketplaceError("Managed Foundry product report payload is incomplete.", 500);
  }
  return {
    schemaVersion: "marketplace-foundry-product-status-report/v1",
    reportId: reporting.reportId,
    provider: "apollo",
    providerInstallationId: management.providerInstallationId,
    distributionId: management.distributionId,
    installationId: installation.installationId,
    productId: installation.productId,
    productName: installation.productName,
    version: installation.version,
    projectId: installation.projectId,
    projectName: installation.projectName,
    change: management.lastChange,
  };
}

function reportIsDue(
  reporting: NonNullable<NonNullable<MarketplaceInstallation["foundryProduct"]>["reporting"]>,
  now: Date,
): boolean {
  if (reporting.status === "reported") return false;
  if (reporting.status === "pending") return true;
  const dueAt = reporting.status === "reporting" ? reporting.leaseUntil : reporting.nextAttemptAt;
  return !dueAt || Date.parse(dueAt) <= now.getTime();
}

async function persistReportingState(
  installation: MarketplaceInstallation,
  options: Pick<Parameters<typeof reportInstallationStatus>[0], "storage" | "persistence" | "tenant" | "reporter">,
  action: "claimed" | "retrying" | "reported",
  at: string,
): Promise<void> {
  await writeInstallations(
    [installation],
    options.storage,
    options.persistence,
    [reportingEvent(installation, options, action, at)],
    options.tenant,
  );
}

function reportingEvent(
  installation: MarketplaceInstallation,
  options: Pick<Parameters<typeof reportInstallationStatus>[0], "storage" | "tenant" | "reporter">,
  action: "claimed" | "retrying" | "reported",
  at: string,
): PlatformPersistenceWriteOperation {
  return {
    kind: "event.append",
    event: {
      namespace: marketplacePersistenceNamespace(options.storage),
      area: "marketplace",
      ...marketplaceTenantScope(options.tenant),
      eventType: `marketplace.foundry-product.status-report.${action}`,
      recordId: installation.installationId,
      payload: {
        at,
        installationId: installation.installationId,
        projectId: installation.projectId,
        reportId: installation.foundryProduct?.reporting?.reportId,
        reportStatus: installation.foundryProduct?.reporting?.status,
        reportAttempts: installation.foundryProduct?.reporting?.attempts,
        provider: options.reporter.name,
      },
    },
  };
}

function retryDelayMs(attempts: number): number {
  return Math.min(MAX_RETRY_MS, INITIAL_RETRY_MS * (2 ** Math.min(Math.max(0, attempts - 1), 16)));
}

function safeProviderError(error: unknown): string {
  return (error instanceof Error ? error.message : String(error))
    .replace(/[\r\n]+/gu, " ")
    .slice(0, 1_000);
}

function reportLockKey(
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope,
  installationId: string,
): string {
  return canonicalMarketplaceJson([
    "marketplace-foundry-product-status-report",
    marketplacePersistenceNamespace(storage),
    marketplaceTenantScope(tenant),
    installationId,
  ]);
}
