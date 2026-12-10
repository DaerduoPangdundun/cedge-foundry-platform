import {
  platformDatasetKernelDatasetRefFromMarketplaceInstallations,
  platformDatasetKernelMarketplaceStorageMetadata,
} from "#shared/platform-dataset-kernel";
import type {
  MarketplaceInstallation,
  MarketplaceInstallationPageOptions,
  MarketplaceInstallationResponse,
  MarketplaceStorageKernelMetadata,
} from "#shared/marketplace";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation,
} from "../../core/persistence/platform_persistence_service.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError,
} from "../../core/persistence/platform_persistence_helpers.js";
import {
  executePlatformDatasetKernelReadPlan,
  planPlatformDatasetKernelGovernedActiveViewRead,
  type PlatformDatasetKernelReadPlanResult,
} from "../../core/persistence/platform_dataset_kernel_read_planner.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { MarketplaceInstallationCursor } from "../../platform/experience_persistence.js";
import {
  projectContextFilters,
  projectContextMatches,
  type PlatformProjectContextFilters,
} from "../../platform/projects/access/project_context_filtering.js";
import {
  platformTenantScope,
  type PlatformTenantScope,
} from "../../platform/tenancy/platform_tenant_scope.js";
import {
  writeMarketplaceInstallationPrepareRecord as persistMarketplaceInstallationPrepareRecord,
  writeMarketplaceResourceInstallationTransaction,
  type MarketplaceInstallationWriteResult,
} from "../installation/marketplace_resource_installation_transaction.js";
import { MarketplaceError } from "./marketplace_error.js";

const MARKETPLACE_AREA = "marketplace";
export const MARKETPLACE_INSTALLATION_FULL_READ_MAX_ROWS = 250_000;

export type MarketplaceRepositoryContext = PlatformProjectContextFilters &
  PlatformTenantScope;

export function marketplacePersistenceNamespace(
  storage: PlatformStorageOptions = {},
): string {
  return persistenceNamespace(storage.namespace);
}

export function marketplaceRoot(storage: PlatformStorageOptions = {}): string {
  return `postgres://${marketplacePersistenceNamespace(storage)}/${MARKETPLACE_AREA}`;
}

export function requireMarketplacePersistence(
  persistence: PlatformPersistenceService | undefined,
): PlatformPersistenceService {
  if (!persistence) {
    throw new MarketplaceError(
      "PostgreSQL persistence is required for Marketplace installations",
      503,
    );
  }
  return persistence;
}

function requireMarketplaceExperiencePersistence(
  persistence: PlatformPersistenceService,
): NonNullable<PlatformPersistenceService["experience"]> {
  if (!persistence.experience) {
    throw new MarketplaceError(
      "PostgreSQL dedicated Marketplace installation persistence is required",
      503,
    );
  }
  return persistence.experience;
}

export function marketplaceTenantScope(
  scope: PlatformTenantScope = {},
): PlatformTenantScope {
  return platformTenantScope(scope);
}

function marketplaceInstallationViewLockKey(
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope,
  projectId: string,
): string {
  return canonicalJson([
    "marketplace-installation-active-view",
    marketplacePersistenceNamespace(storage),
    marketplaceTenantScope(tenant),
    projectId,
  ]);
}

function canonicalJson(value: unknown): string {
  if (value === undefined || value === null) return "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function marketplaceInstallationPageLimit(value?: number): number {
  if (value === undefined || !Number.isFinite(value)) return 100;
  return Math.max(1, Math.min(Math.floor(value), 500));
}

export async function listInstallationsInternal(
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceRepositoryContext = {},
  pageFilters: Pick<
    MarketplaceInstallationPageOptions,
    "productId" | "status" | "statuses" | "installationId"
  > = {},
  maxRows?: number,
): Promise<MarketplaceInstallation[]> {
  const normalizedFilters = projectContextFilters(filters);
  const tenant = marketplaceTenantScope(filters);
  const persistenceService = requireMarketplacePersistence(persistence);
  const experience =
    requireMarketplaceExperiencePersistence(persistenceService);
  try {
    const installations: MarketplaceInstallation[] = [];
    const seenInstallations = new Set<string>();
    const seenCursors = new Set<string>();
    let cursor: MarketplaceInstallationCursor | undefined;
    do {
      const page = await experience.listMarketplaceInstallationsPage(
        marketplacePersistenceNamespace(storage),
        {
          ...tenant,
          ...normalizedFilters,
          limit: 500,
          ...(pageFilters.productId
            ? { productId: pageFilters.productId }
            : {}),
          ...(pageFilters.status ? { status: pageFilters.status } : {}),
          ...(pageFilters.statuses?.length
            ? { statuses: pageFilters.statuses }
            : {}),
          ...(pageFilters.installationId
            ? { installationId: pageFilters.installationId }
            : {}),
          ...(cursor ? { cursor } : {}),
        },
      );
      const newInstallations = page.installations.filter(
        (installation) => !seenInstallations.has(installation.installationId),
      );
      if (
        maxRows !== undefined &&
        installations.length + newInstallations.length > maxRows
      ) {
        throw new Error(
          `Marketplace installation read exceeds the configured ${maxRows}-row budget; archive terminal history before retrying`,
        );
      }
      for (const installation of newInstallations) {
        seenInstallations.add(installation.installationId);
        installations.push(installation);
      }
      const nextCursor = page.nextCursor;
      const cursorKey = nextCursor
        ? `${nextCursor.installedAt}:${nextCursor.installationId}`
        : "";
      if (!nextCursor) {
        cursor = undefined;
      } else if (seenCursors.has(cursorKey)) {
        throw new Error(
          "Marketplace installation pagination cursor did not advance",
        );
      } else {
        seenCursors.add(cursorKey);
        cursor = nextCursor;
      }
    } while (cursor);
    return installations
      .filter((installation) =>
        projectContextMatches(installation, normalizedFilters),
      )
      .sort(
        (left, right) =>
          right.installedAt.localeCompare(left.installedAt) ||
          right.installationId.localeCompare(left.installationId),
      );
  } catch (error) {
    rethrowConfiguredPersistenceError(
      persistenceService,
      error,
      "List Marketplace installations",
    );
    throw error;
  }
}

export async function listMarketplaceActiveInstallationsForProduct(
  productId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceRepositoryContext = {},
): Promise<MarketplaceInstallation[]> {
  return listInstallationsInternal(
    storage,
    persistence,
    filters,
    { productId, statuses: ["installing", "installed"] },
    MARKETPLACE_INSTALLATION_FULL_READ_MAX_ROWS,
  );
}

export async function listMarketplaceInstallationDependencyState(
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceRepositoryContext = {},
): Promise<MarketplaceInstallation[]> {
  return listInstallationsInternal(
    storage,
    persistence,
    filters,
    { statuses: ["installing", "installed", "superseded", "uninstalling"] },
    MARKETPLACE_INSTALLATION_FULL_READ_MAX_ROWS,
  );
}

export async function listMarketplaceInstallationPlanningState(
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceRepositoryContext = {},
): Promise<MarketplaceInstallation[]> {
  return listInstallationsInternal(
    storage,
    persistence,
    filters,
    {
      statuses: [
        "installing",
        "installed",
        "superseded",
        "uninstalling",
        "failed",
      ],
    },
    MARKETPLACE_INSTALLATION_FULL_READ_MAX_ROWS,
  );
}

export async function listInstallationsPageInternal(
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceRepositoryContext = {},
  options: MarketplaceInstallationPageOptions = {},
): Promise<{
  installations: MarketplaceInstallation[];
  nextCursor?: MarketplaceInstallationCursor;
}> {
  const normalizedFilters = projectContextFilters(filters);
  const tenant = marketplaceTenantScope(filters);
  const persistenceService = requireMarketplacePersistence(persistence);
  const experience =
    requireMarketplaceExperiencePersistence(persistenceService);
  const limit = marketplaceInstallationPageLimit(options.limit);
  try {
    const page = await experience.listMarketplaceInstallationsPage(
      marketplacePersistenceNamespace(storage),
      {
        ...tenant,
        ...normalizedFilters,
        limit,
        ...(options.status ? { status: options.status } : {}),
        ...(options.statuses?.length ? { statuses: options.statuses } : {}),
        ...(options.productId ? { productId: options.productId } : {}),
        ...(options.installationId
          ? { installationId: options.installationId }
          : {}),
        ...(options.foundryProductOnly ? { foundryProductOnly: true } : {}),
        ...(options.cursor ? { cursor: options.cursor } : {}),
      },
    );
    return {
      installations: page.installations
        .filter((installation) =>
          projectContextMatches(installation, normalizedFilters),
        )
        .sort(
          (left, right) =>
            right.installedAt.localeCompare(left.installedAt) ||
            right.installationId.localeCompare(left.installationId),
        ),
      ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
    };
  } catch (error) {
    rethrowConfiguredPersistenceError(
      persistenceService,
      error,
      "List Marketplace installation page",
    );
    throw error;
  }
}

export async function getMarketplaceInstallationByIdInternal(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  filters: MarketplaceRepositoryContext,
  installationId: string,
): Promise<MarketplaceInstallation | undefined> {
  const page = await listInstallationsPageInternal(
    storage,
    persistence,
    filters,
    { installationId, limit: 1 },
  );
  return page.installations.find(
    (installation) => installation.installationId === installationId,
  );
}

export async function getMarketplaceInstallationById(
  installationId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceRepositoryContext = {},
): Promise<MarketplaceInstallation | undefined> {
  return getMarketplaceInstallationByIdInternal(
    storage,
    requireMarketplacePersistence(persistence),
    filters,
    installationId,
  );
}

export async function marketplaceInstallationStorageMetadata(
  source: "marketplace_catalog" | "marketplace_installations",
  generatedAt: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceRepositoryContext = {},
) {
  const persistenceService = requireMarketplacePersistence(persistence);
  const normalizedFilters = projectContextFilters(filters);
  const tenant = marketplaceTenantScope(filters);
  const dataset = platformDatasetKernelDatasetRefFromMarketplaceInstallations({
    projectId: normalizedFilters.projectId,
  });
  const readPlan = planPlatformDatasetKernelGovernedActiveViewRead(
    dataset,
    {
      namespace: marketplacePersistenceNamespace(storage),
      ...tenant,
      limit: 1,
    },
    { proofMode: "projection_head" },
  );
  const readResult = await executePlatformDatasetKernelReadPlan(
    persistenceService,
    readPlan,
  );
  return platformDatasetKernelMarketplaceStorageMetadata({
    source,
    generatedAt,
    activeView:
      readResult.read.status === "ready"
        ? readResult.read.activeView
        : undefined,
    kernelRead: marketplaceDatasetKernelReadDiagnostic(readResult),
  });
}

function marketplaceDatasetKernelReadDiagnostic(
  result: PlatformDatasetKernelReadPlanResult,
): NonNullable<MarketplaceStorageKernelMetadata["kernelRead"]> {
  return {
    kind: "marketplace_dataset_kernel_read_diagnostic",
    datasetId: result.plan.dataset.datasetId,
    planId: result.plan.planId,
    status: result.read.status,
    recommendedAction: result.recommendedAction,
    ...(result.failedProofStep
      ? { failedProofStep: result.failedProofStep }
      : {}),
    ...(result.read.activeView?.transactionId
      ? { activeViewTransactionId: result.read.activeView.transactionId }
      : {}),
    ...(result.read.ledgerTransactionId
      ? { ledgerTransactionId: result.read.ledgerTransactionId }
      : {}),
  };
}

export async function writeInstallations(
  installations: MarketplaceInstallation[],
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  extraOperations: PlatformPersistenceWriteOperation[] = [],
  tenant: PlatformTenantScope = {},
): Promise<MarketplaceInstallationWriteResult> {
  const persistenceService = requireMarketplacePersistence(persistence);
  const tenantScope = marketplaceTenantScope(tenant);
  const projectIds = [
    ...new Set(
      installations
        .map((installation) => installation.projectId)
        .filter(Boolean),
    ),
  ];
  if (projectIds.length !== 1) {
    throw new MarketplaceError(
      "Marketplace installation writes must target exactly one project active view",
      400,
    );
  }
  const projectId = projectIds[0]!;
  return writeMarketplaceResourceInstallationTransaction({
    installations,
    persistence: persistenceService,
    namespace: marketplacePersistenceNamespace(storage),
    tenant: tenantScope,
    lockKey: marketplaceInstallationViewLockKey(
      storage,
      tenantScope,
      projectId,
    ),
    extraOperations,
  });
}

export async function writeMarketplaceInstallationPrepareRecord(
  installation: MarketplaceInstallation,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope,
): Promise<void> {
  return persistMarketplaceInstallationPrepareRecord({
    installation,
    persistence,
    namespace: marketplacePersistenceNamespace(storage),
    tenant: marketplaceTenantScope(tenant),
  });
}

export function marketplaceInstallationEventOperation(
  installation: MarketplaceInstallation,
  storage: PlatformStorageOptions = {},
  tenant: PlatformTenantScope = {},
): PlatformPersistenceWriteOperation {
  return {
    kind: "event.append",
    event: {
      namespace: marketplacePersistenceNamespace(storage),
      area: MARKETPLACE_AREA,
      ...marketplaceTenantScope(tenant),
      eventType: "marketplace.product.installed",
      recordId: installation.installationId,
      payload: {
        at: installation.installedAt,
        installationId: installation.installationId,
        productId: installation.productId,
        productName: installation.productName,
        version: installation.version,
        installationMode: installation.installationMode,
        transition: installation.transition,
        projectId: installation.projectId,
        projectName: installation.projectName,
        target: installation.target,
        installedBy: installation.installedBy,
        completedAt: installation.completedAt,
        failureReason: installation.failureReason,
        job: installation.job,
        resourceManifest: installation.resourceManifest,
        resourceStates: installation.resourceStates,
        generatedDraftIds: installation.generatedDraftIds,
        activation: installation.activation,
      },
    },
  };
}

export async function marketplaceInstallationResponseFromWrite(
  installation: MarketplaceInstallation,
  _installations: MarketplaceInstallation[],
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope,
  installationScope: MarketplaceRepositoryContext,
  idempotencyReplay = false,
  additionalOperations: PlatformPersistenceWriteOperation[] = [],
): Promise<MarketplaceInstallationResponse> {
  const write = await writeInstallations(
    [installation],
    storage,
    persistence,
    additionalOperations,
    tenant,
  );
  return {
    installation,
    ...(idempotencyReplay ? { idempotencyReplay: true } : {}),
    writeProjection: write.writeProjection,
    publishReceipt: write.publishReceipt,
    activeView: write.activeView,
    storage: await marketplaceInstallationStorageMetadata(
      "marketplace_installations",
      new Date().toISOString(),
      storage,
      persistence,
      installationScope,
    ),
  };
}
