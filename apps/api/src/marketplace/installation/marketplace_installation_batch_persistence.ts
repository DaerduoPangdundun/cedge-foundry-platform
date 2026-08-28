import type {
  MarketplaceInstallationBatchRequest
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
  marketplaceExecutionActor,
  marketplaceExecutionProjectId,
  writeMarketplaceExecution
} from "../core/marketplace_execution_persistence.js";

const MARKETPLACE_BATCH_KIND = {
  kindId: "marketplace.installation-batch-command",
  displayName: "Marketplace installation batch command",
  description: "Durable, restart-safe linked-product installation batch.",
  scope: "project",
  lifecycle: "job",
  allowedStatuses: ["planned", "running", "awaiting_review", "completed", "failed"],
  terminalStatuses: ["completed", "failed"],
  defaultMaxAttempts: 1
} as const;

export type MarketplaceInstallationBatchCommandStatus =
  | "planned"
  | "running"
  | "awaiting_review"
  | "completed"
  | "failed";

export interface MarketplaceInstallationBatchCommand {
  schemaVersion: "marketplace-installation-batch-command/v1";
  batchId: string;
  idempotencyKey: string;
  requestFingerprint: string;
  request: MarketplaceInstallationBatchRequest;
  status: MarketplaceInstallationBatchCommandStatus;
  startedAt: string;
  updatedAt: string;
  completedProductIds: string[];
  failedProductId?: string;
  failureReason?: string;
}

export async function getMarketplaceInstallationBatchCommand(
  persistence: PlatformPersistenceService,
  namespace: string,
  batchId: string,
  tenant: PlatformTenantScope
): Promise<MarketplaceInstallationBatchCommand | null> {
  return getMarketplaceExecution(
    persistence,
    namespace,
    MARKETPLACE_BATCH_KIND.kindId,
    batchId,
    tenant
  );
}

export async function writeMarketplaceInstallationBatchCommand(
  persistence: PlatformPersistenceService,
  namespace: string,
  command: MarketplaceInstallationBatchCommand,
  tenant: PlatformTenantScope
): Promise<void> {
  await writeMarketplaceExecution(
    persistence,
    MARKETPLACE_BATCH_KIND,
    namespace,
    command.batchId,
    marketplaceExecutionProjectId(command.request.projectId),
    marketplaceExecutionActor(command.request.items[0]?.installedBy),
    command,
    command,
    tenant
  );
}

export async function listRunningMarketplaceInstallationBatchCommands(
  persistence: PlatformPersistenceService,
  namespace: string,
  tenant: PlatformTenantScope,
  limit: number
): Promise<MarketplaceInstallationBatchCommand[]> {
  const [planned, running] = await Promise.all([
    listMarketplaceExecutions<MarketplaceInstallationBatchCommand>(
      persistence,
      namespace,
      MARKETPLACE_BATCH_KIND.kindId,
      tenant,
      limit,
      "planned"
    ),
    listMarketplaceExecutions<MarketplaceInstallationBatchCommand>(
      persistence,
      namespace,
      MARKETPLACE_BATCH_KIND.kindId,
      tenant,
      limit,
      "running"
    )
  ]);
  return [...planned, ...running]
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.batchId.localeCompare(left.batchId))
    .slice(0, limit);
}
