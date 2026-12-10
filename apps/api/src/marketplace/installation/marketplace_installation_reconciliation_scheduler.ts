import type {
  MarketplaceInstallation,
  MarketplaceInstallationPageOptions,
  MarketplaceInstallationResponse,
  MarketplaceInstallationsResponse,
  MarketplaceFoundryProductReportRunResult,
  MarketplaceConnectedHubPublishRunResult
} from "#shared/marketplace";
import type { MarketplaceAutoUpgradeRunResult } from "../products/marketplace_auto_upgrade_policy.js";
import type {
  PlatformProjectContextFilters
} from "../../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";
import { projectServiceAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import type {
  PlatformTenantScope
} from "../../platform/tenancy/platform_tenant_scope.js";

export interface MarketplaceInstallationReconciliationSchedulerStatus {
  started?: boolean;
  running?: boolean;
  intervalMs: number;
  limit: number;
  ticks: number;
  completedTicks: number;
  emptyTicks: number;
  failedTicks: number;
  scannedInstallations: number;
  reconciledInstallations: number;
  pendingInstallations: number;
  failedInstallations: number;
  resumedBatches: number;
  resumedInstallations: number;
  resumedUninstalls: number;
  autoUpgradeInstallations: number;
  autoUpgradeFailures: number;
  autoUpgradeManualActions: number;
  foundryProductReportingConfigured?: boolean;
  foundryProductReportsAttempted: number;
  foundryProductReportsReported: number;
  foundryProductReportsRetrying: number;
  connectedHubPublishingConfigured?: boolean;
  connectedHubPublicationsAttempted: number;
  connectedHubPublicationsPublished: number;
  connectedHubPublicationsRetrying: number;
  lastTickAt?: string;
  lastStartedAt?: string;
  lastFinishedAt?: string;
  lastError?: string;
}

interface MarketplaceInstallationReconciliationService {
  installations(
    filters?: PlatformProjectContextFilters & PlatformTenantScope
  ): Promise<MarketplaceInstallation[]>;
  installationsPage?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    options?: MarketplaceInstallationPageOptions
  ): Promise<MarketplaceInstallationsResponse>;
  reconcileInstallation(
    installationId: string,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceInstallationResponse>;
  reconcileInstallationIfChanged?(
    installationId: string,
    actor: string,
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    projectAccess?: PlatformProjectAccessOptions
  ): Promise<MarketplaceInstallationResponse | undefined>;
  resumeInstallationBatches?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    limit?: number
  ): Promise<unknown[]>;
  resumeInstallations?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    limit?: number
  ): Promise<unknown[]>;
  resumeUninstalls?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    limit?: number
  ): Promise<unknown[]>;
  runAutoUpgrades?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    limit?: number,
    actor?: string,
    now?: Date
  ): Promise<MarketplaceAutoUpgradeRunResult>;
  reportFoundryProductStatuses?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    limit?: number,
    now?: Date
  ): Promise<MarketplaceFoundryProductReportRunResult>;
  publishConnectedHubReleases?(
    filters?: PlatformProjectContextFilters & PlatformTenantScope,
    limit?: number,
    now?: Date
  ): Promise<MarketplaceConnectedHubPublishRunResult>;
}

async function marketplaceReviewCandidates(
  marketplace: MarketplaceInstallationReconciliationService,
  tenant: PlatformTenantScope,
  limit: number
): Promise<MarketplaceInstallation[]> {
  if (!marketplace.installationsPage) {
    return (await marketplace.installations(tenant))
      .filter((installation) => (
        installation.status === "installing"
        && (installation.job?.phase === "awaiting_review"
          || installation.job?.phase === "building_outputs")
      ))
      .slice(0, limit);
  }

  const candidates: MarketplaceInstallation[] = [];
  const seenInstallations = new Set<string>();
  const seenCursors = new Set<string>();
  const pageLimit = Math.max(100, Math.min(limit, 500));
  let cursor: MarketplaceInstallationPageOptions["cursor"];
  do {
    const page = await marketplace.installationsPage(
      tenant,
      {
        limit: pageLimit,
        status: "installing",
        ...(cursor ? { cursor } : {})
      }
    );
    for (const installation of page.items) {
      if (seenInstallations.has(installation.installationId)) continue;
      seenInstallations.add(installation.installationId);
      if (
        installation.status === "installing"
        && (installation.job?.phase === "awaiting_review"
          || installation.job?.phase === "building_outputs")
      ) {
        candidates.push(installation);
      }
    }
    if (candidates.length >= limit) return candidates.slice(0, limit);
    const nextCursor = page.page?.nextCursor;
    if (!nextCursor) break;
    const cursorKey = `${nextCursor.installedAt}:${nextCursor.installationId}`;
    if (seenCursors.has(cursorKey)) {
      throw new Error("Marketplace reconciliation installation pagination cursor did not advance");
    }
    seenCursors.add(cursorKey);
    cursor = nextCursor;
  } while (cursor);
  return candidates.slice(0, limit);
}

export class MarketplaceInstallationReconciliationScheduler {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private readonly state: MarketplaceInstallationReconciliationSchedulerStatus;

  constructor(
    private readonly marketplace: MarketplaceInstallationReconciliationService,
    private readonly tenant: PlatformTenantScope,
    private readonly actor: string,
    options: { intervalMs: number; limit: number }
  ) {
    this.state = {
      started: false,
      running: false,
      intervalMs: options.intervalMs,
      limit: options.limit,
      ticks: 0,
      completedTicks: 0,
      emptyTicks: 0,
      failedTicks: 0,
      scannedInstallations: 0,
      reconciledInstallations: 0,
      pendingInstallations: 0,
      failedInstallations: 0,
      resumedBatches: 0,
      resumedInstallations: 0,
      resumedUninstalls: 0,
      autoUpgradeInstallations: 0,
      autoUpgradeFailures: 0,
      autoUpgradeManualActions: 0,
      foundryProductReportsAttempted: 0,
      foundryProductReportsReported: 0,
      foundryProductReportsRetrying: 0,
      connectedHubPublicationsAttempted: 0,
      connectedHubPublicationsPublished: 0,
      connectedHubPublicationsRetrying: 0
    };
  }

  start(): void {
    if (this.timer) return;
    this.state.started = true;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.state.intervalMs);
    this.timer.unref?.();
    void this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    this.state.started = false;
  }

  started(): boolean {
    return Boolean(this.timer);
  }

  status(): MarketplaceInstallationReconciliationSchedulerStatus {
    return structuredClone(this.state);
  }

  async tick(): Promise<MarketplaceInstallationResponse[]> {
    if (this.running) return [];
    this.running = true;
    this.state.running = true;
    this.state.ticks += 1;
    this.state.lastTickAt = new Date().toISOString();
    this.state.lastStartedAt = this.state.lastTickAt;
    delete this.state.lastError;
    try {
      const resumedInstallations = await this.marketplace.resumeInstallations?.(
        this.tenant,
        this.state.limit
      ) ?? [];
      this.state.resumedInstallations += resumedInstallations.length;
      const resumedBatches = await this.marketplace.resumeInstallationBatches?.(
        this.tenant,
        this.state.limit
      ) ?? [];
      this.state.resumedBatches += resumedBatches.length;
      const resumedUninstalls = await this.marketplace.resumeUninstalls?.(
        this.tenant,
        this.state.limit
      ) ?? [];
      this.state.resumedUninstalls += resumedUninstalls.length;
      let autoUpgradeResults: MarketplaceInstallationResponse[] = [];
      try {
        const autoUpgradeRun = await this.marketplace.runAutoUpgrades?.(
          this.tenant,
          this.state.limit,
          `${this.actor}:auto-upgrader`,
          new Date()
        ) ?? { started: [], failed: [], manualActionRequired: [] };
        autoUpgradeResults = autoUpgradeRun.started;
        this.state.autoUpgradeInstallations += autoUpgradeRun.started.length;
        this.state.autoUpgradeFailures += autoUpgradeRun.failed.length;
        this.state.autoUpgradeManualActions += autoUpgradeRun.manualActionRequired.length;
        if (autoUpgradeRun.failed.length) {
          this.state.lastError = autoUpgradeRun.failed.at(-1)?.reason;
        }
      } catch (error) {
        this.state.autoUpgradeFailures += 1;
        this.state.lastError = error instanceof Error ? error.message : String(error);
      }
      try {
        const reporting = await this.marketplace.reportFoundryProductStatuses?.(
          this.tenant,
          this.state.limit,
          new Date()
        );
        if (reporting) {
          this.state.foundryProductReportingConfigured = reporting.configured;
          this.state.foundryProductReportsAttempted += reporting.attempted;
          this.state.foundryProductReportsReported += reporting.reported;
          this.state.foundryProductReportsRetrying += reporting.retrying;
        }
      } catch (error) {
        this.state.foundryProductReportsRetrying += 1;
        this.state.lastError = error instanceof Error ? error.message : String(error);
      }
      try {
        const publishing = await this.marketplace.publishConnectedHubReleases?.(
          this.tenant,
          this.state.limit,
          new Date()
        );
        if (publishing) {
          this.state.connectedHubPublishingConfigured = publishing.configured;
          this.state.connectedHubPublicationsAttempted += publishing.attempted;
          this.state.connectedHubPublicationsPublished += publishing.published;
          this.state.connectedHubPublicationsRetrying += publishing.retrying;
        }
      } catch (error) {
        this.state.connectedHubPublicationsRetrying += 1;
        this.state.lastError = error instanceof Error ? error.message : String(error);
      }
      const candidates = await marketplaceReviewCandidates(
        this.marketplace,
        this.tenant,
        this.state.limit
      );
      this.state.scannedInstallations += candidates.length;
      if (!candidates.length) {
        if (!autoUpgradeResults.length) this.state.emptyTicks += 1;
        this.state.completedTicks += 1;
        return autoUpgradeResults;
      }
      const results: MarketplaceInstallationResponse[] = [...autoUpgradeResults];
      for (const installation of candidates) {
        try {
          const reconcile = this.marketplace.reconcileInstallationIfChanged
            ?? this.marketplace.reconcileInstallation;
          const result = await reconcile.call(
            this.marketplace,
            installation.installationId,
            this.actor,
            { ...this.tenant, projectId: installation.projectId },
            projectServiceAccessElevation(
              "marketplace-installation-reconciliation-scheduler",
              "reconcile governed Marketplace installation",
              { projectId: installation.projectId }
            )
          );
          if (!result) {
            this.state.pendingInstallations += 1;
            continue;
          }
          results.push(result);
          if (result.installation.status === "installing") {
            this.state.pendingInstallations += 1;
          } else {
            this.state.reconciledInstallations += 1;
            if (result.installation.status === "failed") {
              this.state.failedInstallations += 1;
            }
          }
        } catch (error) {
          this.state.failedInstallations += 1;
          this.state.lastError = error instanceof Error ? error.message : String(error);
        }
      }
      this.state.completedTicks += 1;
      return results;
    } catch (error) {
      this.state.failedTicks += 1;
      this.state.lastError = error instanceof Error ? error.message : String(error);
      return [];
    } finally {
      this.state.lastFinishedAt = new Date().toISOString();
      this.state.running = false;
      this.running = false;
    }
  }
}
