import type {
  MarketplaceActivationDraft,
  MarketplaceActivationStatus,
  MarketplaceCatalogSeed,
  MarketplaceInstallation,
  MarketplaceInstallationJobPhase,
  MarketplaceInstallationResponse,
  MarketplaceInstallStatus,
  MarketplaceProduct,
  MarketplaceRuntimeActivation,
} from "#shared/marketplace";
import { getFoundryConfigDraft } from "../../platform/foundry-config/foundry_config.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";
import type {
  MarketplaceContext,
  MarketplaceRuntimeContext,
} from "../core/marketplace.js";
import {
  marketplaceDeferredRuntimeActivation,
  marketplaceRuntimeActivation,
} from "../core/marketplace_installation_activation.js";
import {
  getMarketplaceInstallationByIdInternal,
  marketplaceInstallationEventOperation,
  marketplaceInstallationResponseFromWrite,
  marketplaceInstallationStorageMetadata,
  marketplacePersistenceNamespace,
  marketplaceTenantScope,
  requireMarketplacePersistence,
  writeInstallations,
} from "../core/marketplace_installation_repository.js";
import { MarketplaceError, isMarketplaceCommitOutcomeUnknown } from "../core/marketplace_error.js";
import { withMarketplaceCatalog } from "../core/marketplace_product_contract.js";
import {
  canonicalMarketplaceJson,
} from "./marketplace_installation_identity.js";
import {
  marketplaceInstallationResourcePlanOperations,
  marketplaceInstallationResourcePlanStates,
  prepareMarketplaceInstallationResourcePlan,
} from "./marketplace_installation_resource_plan.js";
import {
  marketplaceResourceInstallationTransaction,
  type MarketplaceInstallationWriteResult,
} from "./marketplace_resource_installation_transaction.js";
import { mapMarketplaceReadLookups } from "../core/marketplace_read_concurrency.js";
import { marketplaceModelResourceLockKey } from "../installers/marketplace_model_resource_installer.js";
import { marketplaceAgentResourceLockKey } from "../installers/marketplace_agent_resource_installer.js";
import {
  marketplaceFunctionResourceLockKey,
  rollbackMarketplaceFunctionStagedArtifacts,
} from "../installers/marketplace_function_resource_installer.js";
import { marketplaceWorkshopResourceLockKey } from "../installers/marketplace_workshop_resource_installer.js";
import { marketplaceDataSourceResourceLockKey } from "../installers/marketplace_data_source_resource_installer.js";
import {
  marketplaceInstallationWithRefreshedFoundryProductManagement,
} from "../products/marketplace_foundry_products.js";
import { marketplaceCodeTemplateResourceLockKey } from "../installers/marketplace_code_template_resource_installer.js";
import { marketplacePipelineResourceLockKey } from "../installers/marketplace_pipeline_resource_installer.js";
import { marketplaceProjectFileResourceLockKey } from "../installers/marketplace_project_file_resource_installer.js";
import { marketplaceScenarioResourceLockKey } from "../installers/marketplace_scenario_resource_installer.js";
import { marketplaceVertexGraphResourceLockKey } from "../installers/marketplace_vertex_graph_resource_installer.js";
import { marketplaceInstallationSupersededEventOperation } from "./marketplace_installation_materialization.js";
import { supersedeMarketplaceInstallationSource } from "./marketplace_installation_transition.js";
import {
  executeMarketplaceInstallationBuilds,
  marketplaceInstallationBuildFailureReason,
  marketplaceInstallationBuildState,
} from "./marketplace_installation_build_settings.js";

export async function reconcileMarketplaceInstallation(
  appRoot: string,
  catalogSeed: MarketplaceCatalogSeed,
  installationId: string,
  actor: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceContext = {},
  context: MarketplaceRuntimeContext = {},
  projectAccess?: PlatformProjectAccessOptions,
): Promise<MarketplaceInstallationResponse> {
  const result = await reconcileMarketplaceInstallationInternal(
    appRoot,
    catalogSeed,
    installationId,
    actor,
    storage,
    persistence,
    filters,
    context,
    false,
    projectAccess,
  );
  if (!result) {
    throw new MarketplaceError(
      "Marketplace reconciliation did not produce a write receipt",
      500,
    );
  }
  return result;
}

export function reconcileMarketplaceInstallationIfChanged(
  appRoot: string,
  catalogSeed: MarketplaceCatalogSeed,
  installationId: string,
  actor: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceContext = {},
  context: MarketplaceRuntimeContext = {},
  projectAccess?: PlatformProjectAccessOptions,
): Promise<MarketplaceInstallationResponse | undefined> {
  return reconcileMarketplaceInstallationInternal(
    appRoot,
    catalogSeed,
    installationId,
    actor,
    storage,
    persistence,
    filters,
    context,
    true,
    projectAccess,
  );
}

async function reconcileMarketplaceInstallationInternal(
  appRoot: string,
  catalogSeed: MarketplaceCatalogSeed,
  installationId: string,
  actor: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  filters: MarketplaceContext,
  context: MarketplaceRuntimeContext,
  skipUnchanged: boolean,
  projectAccess?: PlatformProjectAccessOptions,
): Promise<MarketplaceInstallationResponse | undefined> {
  const runtimeContext: MarketplaceRuntimeContext = projectAccess
    ? { ...context, projectAccess }
    : context;
  const persistenceService = requireMarketplacePersistence(persistence);
  if (!persistenceService.withAdvisoryLock) {
    throw new MarketplaceError(
      "cross-instance advisory locking is required for Marketplace installation reconciliation",
      503,
    );
  }
  const projectId = requiredProjectId(filters.projectId);
  const reconciledBy = requiredActor(actor);
  const tenant = marketplaceTenantScope(filters);
  const installationScope = { ...tenant, projectId };
  const reconcileLockKey = [
    "marketplace-installation-reconcile",
    marketplacePersistenceNamespace(storage),
    tenant.organizationId ?? "default-organization",
    tenant.spaceId ?? "default-space",
    projectId,
    installationId,
  ].join("\u0000");
  return persistenceService.withAdvisoryLock(
    reconcileLockKey,
    () => withMarketplaceReconciliationResourceLocks(
      persistenceService,
      reconciliationResourceLockKeys(storage, tenant, projectId),
      () => reconcileLockedInstallation({
        appRoot,
        catalogSeed,
        installationId,
        installationScope,
        persistence: persistenceService,
        projectId,
        reconciledBy,
        runtimeContext,
        skipUnchanged,
        storage,
        tenant,
      }),
    ),
    { timeoutMs: 10_000 },
  );
}

async function reconcileLockedInstallation(input: {
  appRoot: string;
  catalogSeed: MarketplaceCatalogSeed;
  installationId: string;
  installationScope: MarketplaceContext;
  persistence: PlatformPersistenceService;
  projectId: string;
  reconciledBy: string;
  runtimeContext: MarketplaceRuntimeContext;
  skipUnchanged: boolean;
  storage: PlatformStorageOptions;
  tenant: MarketplaceContext;
}): Promise<MarketplaceInstallationResponse | undefined> {
  const {
    appRoot,
    catalogSeed,
    installationId,
    installationScope,
    persistence,
    projectId,
    reconciledBy,
    runtimeContext,
    skipUnchanged,
    storage,
    tenant,
  } = input;
  const installation = await getMarketplaceInstallationByIdInternal(
    storage,
    persistence,
    installationScope,
    installationId,
  );
  if (!installation) {
    throw new MarketplaceError("marketplace installation was not found", 404);
  }
  const awaitingReview = installation.status === "installing"
    && installation.job?.phase === "awaiting_review";
  const awaitingBuild = installation.status === "installing"
    && installation.job?.phase === "building_outputs";
  const runtimePlugin = installation.activation?.runtime.plugin ?? installation.productSnapshot?.runtimePlugin;
  const legacyRuntimeActivation = installation.status === "installed" && runtimePlugin !== undefined
    && (!installation.activation?.runtime.activationId || !runtimePlugin.moduleSha256 || !runtimePlugin.descriptorVersion);
  if (!awaitingReview && !awaitingBuild && !legacyRuntimeActivation) {
    if (skipUnchanged) return undefined;
    return marketplaceInstallationResponseFromWrite(
      installation,
      [installation],
      storage,
      persistence,
      tenant,
      installationScope,
      true,
    );
  }
  if (awaitingReview && !installation.generatedDraftIds.length) {
    throw new MarketplaceError(
      "marketplace installation awaiting review has no governed outputs",
      409,
    );
  }
  const catalog = withMarketplaceCatalog(catalogSeed);
  const product = catalog.productVersions.find((candidate) =>
    candidate.productId === installation.productId
    && candidate.version === installation.version
  )?.product ?? catalog.products.find((candidate) =>
    candidate.productId === installation.productId
    && candidate.version === installation.version
  ) ?? installation.productSnapshot;
  if (!product) {
    throw new MarketplaceError(
      "marketplace installation product version is unavailable for reconciliation",
      409,
    );
  }
  if (awaitingBuild) {
    const pendingBuild = installation.build ?? marketplaceInstallationBuildState(
      product,
      installation.resourceStates ?? [],
    );
    const executedBuild = await executeMarketplaceInstallationBuilds(
      {
        ...pendingBuild,
        attempt: Math.max(1, pendingBuild.attempt + 1),
      },
      projectId,
      reconciledBy,
      {
        ...runtimeContext,
        installationTarget: installation.target,
      },
      tenant,
    );
    const failureReason = marketplaceInstallationBuildFailureReason(executedBuild);
    const completedAt = new Date().toISOString();
    const completed = marketplaceInstallationWithRefreshedFoundryProductManagement({
      ...installation,
      build: executedBuild,
      status: failureReason ? "failed" : "installed",
      completedAt,
      ...(failureReason ? { failureReason } : { failureReason: undefined }),
      job: {
        ...installation.job,
        phase: failureReason ? "failed" : "completed",
        startedAt: installation.job?.startedAt ?? installation.installedAt,
        updatedAt: completedAt,
        recoveredAt: completedAt,
      },
    });
    const completedSource = installation.transition?.sourceInstallationId
      ? await getMarketplaceInstallationByIdInternal(
          storage,
          persistence,
          installationScope,
          installation.transition.sourceInstallationId,
        ) ?? undefined
      : undefined;
    const supersededSource = failureReason || !completedSource
      ? undefined
      : supersedeMarketplaceInstallationSource(completed, [completedSource]);
    const write = await writeInstallations(
      supersededSource ? [completed, supersededSource] : [completed],
      storage,
      persistence,
      failureReason ? [] : [
        marketplaceInstallationEventOperation(completed, storage, tenant),
        ...(supersededSource
          ? [marketplaceInstallationSupersededEventOperation(supersededSource, completed, storage, tenant)]
          : []),
      ],
      tenant,
    );
    return {
      installation: completed,
      writeProjection: write.writeProjection,
      publishReceipt: write.publishReceipt,
      activeView: write.activeView,
      storage: await marketplaceInstallationStorageMetadata(
        "marketplace_installations",
        completedAt,
        storage,
        persistence,
        installationScope,
      ),
    };
  }
  const reconciliationRuntimeContext: MarketplaceRuntimeContext = {
    ...runtimeContext,
    installationTarget: installation.target,
    installationFolderIdBySourceResourceId: marketplaceInstallationFolderPlacementMap(product, installation),
  };
  const drafts = await mapMarketplaceReadLookups(
    installation.generatedDraftIds,
    (draftId) => getFoundryConfigDraft(
      appRoot,
      draftId,
      storage,
      persistence,
      installationScope,
    ),
  );
  const rejectedDraftIds = drafts
    .filter((draft) => draft.status === "rejected")
    .map((draft) => draft.draftId);
  const pendingDraftIds = drafts
    .filter((draft) => draft.status !== "published" && draft.status !== "rejected")
    .map((draft) => draft.draftId);
  const activeDraftIds = drafts
    .filter((draft) => draft.status === "published")
    .map((draft) => draft.draftId);
  const activationDrafts: MarketplaceActivationDraft[] = drafts.map((draft) => ({
    draftId: draft.draftId,
    kind: draft.kind,
    status: draft.status === "published"
      ? "active"
      : draft.status === "rejected"
        ? "failed"
        : "pending_review",
    ...(draft.status === "published" && draft.publishedVersion
      ? { publishedVersion: draft.publishedVersion }
      : {}),
    ...(draft.status === "rejected"
      ? { reason: "Governed installation draft was rejected." }
      : draft.status !== "published"
        ? { reason: `Governed installation draft is ${draft.status}.` }
        : {}),
  }));
  const reconciledAt = new Date().toISOString();
  let runtime: MarketplaceRuntimeActivation = marketplaceDeferredRuntimeActivation(product);
  let status: MarketplaceInstallStatus = "installing";
  let phase: MarketplaceInstallationJobPhase = "awaiting_review";
  let activationStatus: MarketplaceActivationStatus = "pending_runtime_activation";
  let failureReason: string | undefined;
  if (rejectedDraftIds.length) {
    status = "failed";
    phase = "failed";
    activationStatus = "failed";
    failureReason = `Marketplace installation draft review was rejected: ${rejectedDraftIds.join(", ")}`;
  } else if (!pendingDraftIds.length) {
    runtime = await marketplaceRuntimeActivation(appRoot, product, {persistence, runtimePluginOperations: runtimeContext.runtimePluginOperations});
    if (runtime.status === "failed_registry_activation") {
      status = "failed";
      phase = "failed";
      activationStatus = "failed";
      failureReason = runtime.reason;
    } else if (runtime.status === "active" || runtime.status === "not_required") {
      status = "installed";
      phase = "completed";
      activationStatus = "active";
    }
  }
  const sourceInstallation = installation.transition?.sourceInstallationId
    ? await getMarketplaceInstallationByIdInternal(
        storage,
        persistence,
        installationScope,
        installation.transition.sourceInstallationId,
      ) ?? undefined
    : undefined;
  const resourcePlan = await prepareMarketplaceInstallationResourcePlan({
    active: status === "installed",
    actor: reconciledBy,
    appRoot,
    context: reconciliationRuntimeContext,
    functionResolutions: installation.functionResolutions ?? [],
    inputValues: installation.inputValues,
    installationId: installation.installationId,
    installationMode: installation.installationMode,
    persistence,
    product,
    projectId,
    sourceInstallation,
    storage,
    tenant,
  });
  const resourceOperations = marketplaceInstallationResourcePlanOperations(resourcePlan);
  const reconciledResourceStates = marketplaceInstallationResourcePlanStates(
    product,
    installation.generatedDraftIds,
    installation.functionResolutions ?? [],
    runtime,
    rejectedDraftIds,
    activationStatus,
    resourcePlan,
  );
  const reconciledBuild = marketplaceInstallationBuildState(product, reconciledResourceStates);
  const buildPending = status === "installed" && reconciledBuild.status === "pending";
  if (buildPending) {
    status = "installing";
    phase = "building_outputs";
  }
  const reconciliationOperationCount = activationStatus === "pending_runtime_activation"
    ? 0
    : 1 + resourceOperations.length;
  let reconciled: MarketplaceInstallation = {
    ...installation,
    status,
    ...(status === "installing" ? { completedAt: undefined } : { completedAt: reconciledAt }),
    ...(failureReason ? { failureReason } : {}),
    job: {
      ...installation.job,
      phase,
      startedAt: installation.job?.startedAt ?? installation.installedAt,
      updatedAt: reconciledAt,
    },
    activation: {
      mode: installation.activation?.mode ?? "immediate",
      status: activationStatus,
      ...(activationStatus === "pending_runtime_activation"
        ? {}
        : { activatedAt: reconciledAt, activatedBy: reconciledBy }),
      activeDraftIds,
      pendingDraftIds,
      failedDraftIds: rejectedDraftIds,
      drafts: activationDrafts,
      runtime,
    },
    resourceStates: reconciledResourceStates,
    build: reconciledBuild,
    resourceTransaction: marketplaceResourceInstallationTransaction({
      installationId: installation.installationId,
      attempt: installation.resourceTransaction?.attempt ?? installation.job?.attempt ?? 1,
      preparedAt: installation.resourceTransaction?.preparedAt ?? installation.installedAt,
      updatedAt: reconciledAt,
      status: activationStatus === "active"
        ? "committed"
        : status === "failed"
          ? "failed"
          : "awaiting_review",
      operationCount: reconciliationOperationCount,
      artifacts: resourcePlan.function?.stagedArtifacts,
      artifactStatus: activationStatus === "active" ? "referenced" : "staged",
    }),
  };
  reconciled = marketplaceInstallationWithRefreshedFoundryProductManagement(reconciled);
  const supersededSource = status === "installed" && sourceInstallation
    ? supersedeMarketplaceInstallationSource(reconciled, [sourceInstallation])
    : undefined;
  if (
    skipUnchanged
    && canonicalMarketplaceJson(reconciliationState(reconciled))
      === canonicalMarketplaceJson(reconciliationState(installation))
  ) {
    return undefined;
  }
  let write: MarketplaceInstallationWriteResult;
  try {
    write = await writeInstallations(
      supersededSource ? [reconciled, supersededSource] : [reconciled],
      storage,
      persistence,
      phase === "awaiting_review"
        ? []
        : [
            ...(phase === "completed"
              ? [marketplaceInstallationEventOperation(reconciled, storage, tenant)]
              : []),
            ...(supersededSource
              ? [marketplaceInstallationSupersededEventOperation(supersededSource, reconciled, storage, tenant)]
              : []),
            ...resourceOperations,
          ],
      tenant,
    );
  } catch (error) {
    if (isMarketplaceCommitOutcomeUnknown(error)) throw error;
    try {
      await rollbackMarketplaceFunctionStagedArtifacts(
        appRoot,
        resourcePlan.function?.stagedArtifacts ?? [],
        storage,
        persistence,
        tenant,
      );
    } catch (rollbackError) {
      throw new AggregateError(
        [error, rollbackError],
        "Marketplace reconciliation failed and Function artifact compensation was incomplete.",
      );
    }
    throw error;
  }
  return {
    installation: reconciled,
    writeProjection: write.writeProjection,
    publishReceipt: write.publishReceipt,
    activeView: write.activeView,
    storage: await marketplaceInstallationStorageMetadata(
      "marketplace_installations",
      reconciledAt,
      storage,
      persistence,
      installationScope,
    ),
  };
}

function marketplaceInstallationFolderPlacementMap(
  product: MarketplaceProduct,
  installation: MarketplaceInstallation,
): Record<string, string> {
  const targetByKey = new Map((installation.folderStates ?? []).map((state) => [state.folderKey, state.targetFolderId]));
  return Object.fromEntries((product.devops?.folderStructure?.placements ?? []).flatMap((placement) => {
    if (!placement.folderKey) return [];
    const targetFolderId = targetByKey.get(placement.folderKey);
    return targetFolderId ? [[placement.sourceResourceId, targetFolderId]] : [];
  }));
}

function reconciliationResourceLockKeys(
  storage: PlatformStorageOptions,
  tenant: MarketplaceContext,
  projectId: string,
): string[] {
  return [
    marketplaceModelResourceLockKey(storage, tenant),
    marketplaceAgentResourceLockKey(storage, tenant, projectId),
    marketplaceFunctionResourceLockKey(storage, tenant, projectId),
    marketplaceWorkshopResourceLockKey(storage, tenant, projectId),
    marketplaceDataSourceResourceLockKey(storage, tenant, projectId),
    marketplaceCodeTemplateResourceLockKey(storage, tenant, projectId),
    marketplacePipelineResourceLockKey(storage, tenant, projectId),
    marketplaceProjectFileResourceLockKey(storage, tenant, projectId),
    marketplaceScenarioResourceLockKey(storage, tenant, projectId),
    marketplaceVertexGraphResourceLockKey(storage, tenant, projectId),
  ];
}

function withMarketplaceReconciliationResourceLocks<T>(
  persistence: PlatformPersistenceService,
  lockKeys: readonly string[],
  task: () => Promise<T>,
  index = 0,
): Promise<T> {
  if (index === 0 && persistence.withAdvisoryLocks) {
    return persistence.withAdvisoryLocks(lockKeys, task, { timeoutMs: 10_000 });
  }
  const lockKey = lockKeys[index];
  if (!lockKey) return task();
  return persistence.withAdvisoryLock!(
    lockKey,
    () => withMarketplaceReconciliationResourceLocks(
      persistence,
      lockKeys,
      task,
      index + 1,
    ),
    { timeoutMs: 10_000 },
  );
}

function reconciliationState(installation: MarketplaceInstallation): unknown {
  return {
    status: installation.status,
    completedAt: installation.completedAt,
    failureReason: installation.failureReason,
    job: installation.job ? {
      phase: installation.job.phase,
      completedOutputs: installation.job.completedOutputs,
      totalOutputs: installation.job.totalOutputs,
      lastCheckpoint: installation.job.lastCheckpoint,
    } : undefined,
    activation: installation.activation,
    resourceStates: installation.resourceStates,
    resourceTransaction: installation.resourceTransaction ? {
      protocolVersion: installation.resourceTransaction.protocolVersion,
      transactionId: installation.resourceTransaction.transactionId,
      status: installation.resourceTransaction.status,
      attempt: installation.resourceTransaction.attempt,
      preparedAt: installation.resourceTransaction.preparedAt,
      operationCount: installation.resourceTransaction.operationCount,
      externalArtifacts: installation.resourceTransaction.externalArtifacts,
    } : undefined,
  };
}

function requiredProjectId(value: string | undefined): string {
  const projectId = value?.trim();
  if (!projectId) {
    throw new MarketplaceError(
      "marketplace installation reconciliation requires projectId",
    );
  }
  return projectId;
}

function requiredActor(value: string): string {
  const actor = value.trim();
  if (!actor) {
    throw new MarketplaceError("marketplace install requires verified actor", 401);
  }
  return actor;
}
