import type {
  MarketplaceInstallRequest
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

const MARKETPLACE_COMMAND_KIND = {
  kindId: "marketplace.installation-command",
  displayName: "Marketplace installation command",
  description: "Durable, restart-safe Marketplace product installation.",
  scope: "project",
  lifecycle: "job",
  allowedStatuses: ["running", "awaiting_review", "completed", "failed"],
  terminalStatuses: ["completed", "failed"],
  defaultMaxAttempts: 1
} as const;

export type MarketplaceInstallationCommandStatus =
  | "running"
  | "awaiting_review"
  | "completed"
  | "failed";

export interface MarketplaceInstallationCommand {
  schemaVersion: "marketplace-installation-command/v1";
  installationId: string;
  idempotencyKey: string;
  requestFingerprint: string;
  request: MarketplaceInstallRequest;
  status: MarketplaceInstallationCommandStatus;
  startedAt: string;
  updatedAt: string;
  failureReason?: string;
}

export async function getMarketplaceInstallationCommand(
  persistence: PlatformPersistenceService,
  namespace: string,
  installationId: string,
  tenant: PlatformTenantScope
): Promise<MarketplaceInstallationCommand | null> {
  return getMarketplaceExecution(
    persistence,
    namespace,
    MARKETPLACE_COMMAND_KIND.kindId,
    installationId,
    tenant
  );
}

export async function writeMarketplaceInstallationCommand(
  persistence: PlatformPersistenceService,
  namespace: string,
  command: MarketplaceInstallationCommand,
  tenant: PlatformTenantScope
): Promise<void> {
  await writeMarketplaceExecution(
    persistence,
    MARKETPLACE_COMMAND_KIND,
    namespace,
    command.installationId,
    marketplaceExecutionProjectId(command.request.projectId),
    marketplaceExecutionActor(command.request.installedBy),
    command,
    command,
    tenant
  );
}

export async function listRunningMarketplaceInstallationCommands(
  persistence: PlatformPersistenceService,
  namespace: string,
  tenant: PlatformTenantScope,
  limit: number
): Promise<MarketplaceInstallationCommand[]> {
  const commands = await listMarketplaceExecutions<MarketplaceInstallationCommand>(
    persistence,
    namespace,
    MARKETPLACE_COMMAND_KIND.kindId,
    tenant,
    limit,
    "running"
  );
  return commands.slice(0, limit);
}

export async function listFailedMarketplaceInstallationCommands(
  persistence: PlatformPersistenceService,
  namespace: string,
  tenant: PlatformTenantScope,
  limit: number
): Promise<MarketplaceInstallationCommand[]> {
  return listMarketplaceExecutions<MarketplaceInstallationCommand>(
    persistence,
    namespace,
    MARKETPLACE_COMMAND_KIND.kindId,
    tenant,
    limit,
    "failed"
  );
}
