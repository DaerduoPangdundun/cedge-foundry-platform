import type { FoundryConfigValidationContext } from "../../platform/foundry-config/foundry_config.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import {
  marketplaceInstallationSupportsProjectLock,
  marketplaceProjectLockOperation,
} from "../../platform/projects/resources/platform_project_marketplace_lock.js";
import type {
  MarketplaceCatalogSeed,
  MarketplaceInstallation,
  MarketplaceInstallationTransition,
  MarketplaceInstallationResponse,
  MarketplaceInstallRequest,
  MarketplaceActionTypePackage,
  MarketplaceProduct
} from "#shared/marketplace";
import { resolveMarketplaceFunctions } from "../packages/marketplace_function_package.js";
import {
  marketplaceProductResourceManifest
} from "../packages/marketplace_resource_manifest.js";
import { validateMarketplaceProductPackage } from "../packages/marketplace_product_package_validation.js";
import {
  rewriteMarketplaceActionTypesForFunctions
} from "./marketplace_installation_preflight.js";
import { marketplaceInstallationPreflightResult } from "../core/marketplace_preflight_orchestration.js";
import { marketplaceProjectAccess } from "../core/marketplace_project_access.js";
import {
  rollbackMarketplaceFunctionStagedArtifacts,
} from "../installers/marketplace_function_resource_installer.js";
import {
  marketplaceActionDraftPayload,
  marketplaceOntologyDraftPayload,
  marketplaceOntologyLinkDraftPayload,
  planMarketplaceGovernedDraftTransaction,
  type MarketplaceGovernedDraftDescriptor
} from "./marketplace_governed_draft_transaction.js";
import {
  marketplaceResourceInstallationTransaction,
} from "./marketplace_resource_installation_transaction.js";
import {
  getMarketplaceProduct,
  resolveMarketplaceInputPresets,
  validateMarketplaceInputs
} from "../core/marketplace_product_contract.js";
import {
  activateMarketplaceInstallationDrafts
} from "../core/marketplace_installation_activation.js";
import {
  MARKETPLACE_INSTALLATION_FULL_READ_MAX_ROWS,
  getMarketplaceInstallationByIdInternal,
  listInstallationsInternal,
  listMarketplaceActiveInstallationsForProduct,
  marketplaceInstallationEventOperation,
  marketplaceInstallationStorageMetadata,
  marketplacePersistenceNamespace,
  marketplaceTenantScope,
  writeInstallations,
  writeMarketplaceInstallationPrepareRecord
} from "../core/marketplace_installation_repository.js";
export {
  getMarketplaceInstallationById,
  listMarketplaceActiveInstallationsForProduct,
  listMarketplaceInstallationDependencyState,
  listMarketplaceInstallationPlanningState,
  marketplaceInstallationResponseFromWrite
} from "../core/marketplace_installation_repository.js";
export { getMarketplaceProduct } from "../core/marketplace_product_contract.js";
import {
  isMarketplaceCommitOutcomeUnknown,
  MarketplaceError
} from "../core/marketplace_error.js";
import {
  marketplaceInstallationResourcePlanOperations,
  marketplaceInstallationResourcePlanStates,
  prepareMarketplaceInstallationResourcePlan
} from "./marketplace_installation_resource_plan.js";
import {
  marketplaceInstallationDraftId,
  type MarketplaceInstallationIdentity,
} from "./marketplace_installation_identity.js";
export {
  marketplaceInstallationDraftId,
  withMarketplaceInstallResourceLocks
} from "./marketplace_installation_identity.js";
export {
  getMarketplaceCatalog,
  getMarketplaceInstallations,
  listMarketplaceInstallations,
  listMarketplaceInstallationsPage
} from "../core/marketplace_catalog_queries.js";
import {
  marketplaceInstallationModeForRequest,
  resolveMarketplaceInstallationTransition,
  supersedeMarketplaceInstallationSource,
  validateMarketplaceProductInstallationMode
} from "./marketplace_installation_transition.js";
import {
  marketplaceFoundryProductManagement,
} from "../products/marketplace_foundry_products.js";
import {
  listMarketplaceInstallationValidationState,
  marketplaceInstallationProjectId,
  marketplaceStringValue as stringValue,
  type MarketplaceContext,
  type MarketplaceExecutionOptions,
  type MarketplaceRuntimeContext,
} from "./marketplace_installation_validation.js";
import { runMarketplaceInstallationCommand } from "./marketplace_installation_command.js";
import { prepareMarketplaceInstallationFolderStructure } from "./marketplace_installation_folder_structure.js";
import {
  executeMarketplaceInstallationBuilds,
  marketplaceInstallationBuildFailureReason,
  marketplaceInstallationBuildState,
} from "./marketplace_installation_build_settings.js";
export {
  listMarketplaceInstallationValidationStateForRequest,
  preflightMarketplaceProductInstallation,
} from "./marketplace_installation_validation.js";
export type {
  MarketplaceContext,
  MarketplaceExecutionOptions,
  MarketplaceRuntimeContext,
} from "./marketplace_installation_validation.js";
export { MarketplaceError } from "../core/marketplace_error.js";
export {
  marketplaceInstallationModeForRequest,
  resolveMarketplaceInstallationTransition,
  supersedeMarketplaceInstallationSource,
  validateMarketplaceProductInstallationMode
} from "./marketplace_installation_transition.js";
export type {
  MarketplaceCatalogResponse,
  MarketplaceCatalogSeed,
  MarketplaceActivationDraft,
  MarketplaceActivationDraftStatus,
  MarketplaceActivationMode,
  MarketplaceActivationStatus,
  MarketplaceInstallationActivation,
  MarketplaceInstallation,
  MarketplaceInstallationPreflightResponse,
  MarketplaceInstallationResponse,
  MarketplaceInstallationsResponse,
  MarketplaceInstallRequest,
  MarketplaceInstallStatus,
  MarketplaceActionTypeDependencies,
  MarketplaceActionTypePackage,
  MarketplaceOntologyObjectTypePackage,
  MarketplaceProduct,
  MarketplaceProductContent,
  MarketplaceProductInput,
  MarketplaceProductVersion,
  MarketplaceProductVersionStatus,
  MarketplaceRuntimeActivation,
  MarketplaceRuntimeActivationStatus,
  MarketplaceRuntimePluginPackage,
  MarketplaceStore,
  MarketplaceStoreKind,
  MarketplaceStoreSeed
} from "#shared/marketplace";

const MARKETPLACE_AREA = "marketplace";

async function marketplaceInstallationProjectLockOperation(
  installation: MarketplaceInstallation,
  context: MarketplaceRuntimeContext,
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope
): Promise<PlatformPersistenceWriteOperation | undefined> {
  if (!marketplaceInstallationSupportsProjectLock(installation) || installation.target?.lockProject !== true) {
    return undefined;
  }
  if (!context.projectResources?.getProject) {
    throw new MarketplaceError(
      "Project storage is required to lock a Marketplace production installation target.",
      503
    );
  }
  const response = await context.projectResources.getProject(
    installation.projectId,
    marketplaceProjectAccess(context)
  );
  if (!response.project) {
    throw new MarketplaceError("Marketplace installation target project was not found.", 404);
  }
  return marketplaceProjectLockOperation(response.project, installation, storage, tenant);
}

function nowIso(): string {
  return new Date().toISOString();
}

function requireInstalledBy(value: unknown): string {
  const installedBy = stringValue(value);
  if (!installedBy) {
    throw new MarketplaceError("marketplace install requires verified actor", 401);
  }
  return installedBy;
}

export function marketplaceInstallationSupersededEventOperation(
  source: MarketplaceInstallation,
  replacement: MarketplaceInstallation,
  storage: PlatformStorageOptions = {},
  tenant: PlatformTenantScope = {}
): PlatformPersistenceWriteOperation {
  return {
    kind: "event.append",
    event: {
      namespace: marketplacePersistenceNamespace(storage),
      area: MARKETPLACE_AREA,
      ...marketplaceTenantScope(tenant),
      eventType: "marketplace.product.superseded",
      recordId: source.installationId,
      payload: {
        at: source.supersededAt,
        installationId: source.installationId,
        supersededByInstallationId: replacement.installationId,
        productId: source.productId,
        productName: source.productName,
        version: source.version,
        replacementVersion: replacement.version,
        projectId: source.projectId,
        projectName: source.projectName,
        transition: replacement.transition,
        installedBy: replacement.installedBy
      }
    }
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function installMarketplaceProduct(
  appRoot: string,
  catalogSeed: MarketplaceCatalogSeed,
  request: MarketplaceInstallRequest,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: MarketplaceContext = {},
  context: MarketplaceRuntimeContext = {},
  execution: MarketplaceExecutionOptions = {}
): Promise<MarketplaceInstallationResponse> {
  return runMarketplaceInstallationCommand(
    appRoot,
    catalogSeed,
    request,
    storage,
    persistence,
    filters,
    context,
    execution,
    ({ appRoot: lockedRoot, catalog, request: lockedRequest, storage: lockedStorage,
      persistence: lockedPersistence, filters: lockedFilters, context: lockedContext,
      execution: lockedExecution, identity }) => installMarketplaceProductLocked(
      lockedRoot,
      catalog,
      lockedRequest,
      lockedStorage,
      lockedPersistence,
      lockedFilters,
      lockedContext,
      lockedExecution,
      identity,
    ),
  );
}

async function installMarketplaceProductLocked(
  appRoot: string,
  catalog: MarketplaceCatalogSeed,
  request: MarketplaceInstallRequest,
  storage: PlatformStorageOptions,
  persistenceService: PlatformPersistenceService,
  filters: MarketplaceContext,
  context: MarketplaceRuntimeContext,
  execution: MarketplaceExecutionOptions,
  identity: MarketplaceInstallationIdentity
): Promise<MarketplaceInstallationResponse> {
  const runtimeContext: MarketplaceRuntimeContext = execution.projectAccess
    ? { ...context, projectAccess: execution.projectAccess }
    : context;
  const productId = stringValue(request.productId);
  const product = getMarketplaceProduct(productId, catalog, request.version);
  const tenant = marketplaceTenantScope(filters);
  const projectId = marketplaceInstallationProjectId(request, filters);
  const projectName = stringValue(request.projectName) || projectId;
  const installedBy = requireInstalledBy(request.installedBy);
  let inputValues = request.inputValues && typeof request.inputValues === "object" ? request.inputValues : {};
  const installationMode = marketplaceInstallationModeForRequest(product, request);
  validateMarketplaceProductPackage(product);
  const installationScope = { ...tenant, projectId };
  const localExistingInstallations = await listMarketplaceInstallationValidationState(
    storage,
    persistenceService,
    installationScope,
    product,
    request,
    identity
  );
  const existingInstallations = [...new Map([
    ...(execution.linkedInstallations ?? []),
    ...localExistingInstallations,
  ].map((installation) => [installation.installationId, installation])).values()];
  const idempotentInstallation = existingInstallations.find((installation) =>
    installation.installationId === identity.installationId
  );
  let resumedInstallation: MarketplaceInstallation | undefined;
  if (idempotentInstallation) {
    if (idempotentInstallation.requestFingerprint !== identity.requestFingerprint) {
      throw new MarketplaceError(
        "marketplace installation idempotencyKey was already used for a different request",
        409
      );
    }
    if (
      idempotentInstallation.status === "installing"
      && idempotentInstallation.job?.phase === "creating_outputs"
    ) {
      resumedInstallation = idempotentInstallation;
    } else {
      const replayWrite = await writeInstallations(
        [idempotentInstallation],
        storage,
        persistenceService,
        [],
        tenant
      );
      return {
        installation: idempotentInstallation,
        idempotencyReplay: true,
        writeProjection: replayWrite.writeProjection,
        publishReceipt: replayWrite.publishReceipt,
        activeView: replayWrite.activeView,
        storage: await marketplaceInstallationStorageMetadata(
          "marketplace_installations",
          nowIso(),
          storage,
          persistenceService,
          installationScope
        )
      };
    }
  }
  const transition = resumedInstallation?.transition ?? resolveMarketplaceInstallationTransition(
      product,
      projectId,
      request,
      existingInstallations
    );
  const sourceInstallation = transition.sourceInstallationId
    ? existingInstallations.find((installation) =>
        installation.installationId === transition.sourceInstallationId
      )
    : undefined;
  const effectiveRequest: MarketplaceInstallRequest = {
    ...request,
    ...resolveMarketplaceInputPresets(product, request, sourceInstallation)
  };
  inputValues = effectiveRequest.inputValues ?? {};
  validateMarketplaceInputs(
    product,
    effectiveRequest,
    catalog,
    projectId,
    existingInstallations,
    execution.plannedUpstreamProducts
  );
  if (!resumedInstallation) {
    const installationModeScope = installationMode === "singleton"
      ? tenant
      : installationScope;
    const installationModeInstallations = installationModeScope === installationScope
      ? existingInstallations
      : await listMarketplaceActiveInstallationsForProduct(
          product.productId,
          storage,
          persistenceService,
          installationModeScope
        );
    validateMarketplaceProductInstallationMode(
      product,
      transition,
      installationModeInstallations,
      installationMode
    );
  }
  const preflight = await marketplaceInstallationPreflightResult(
    product,
    projectId,
    effectiveRequest,
    filters,
    runtimeContext,
    execution.plannedOntologyObjects,
    identity.installationId
  );
  if (!preflight.response.ok) {
    throw new MarketplaceError(
      `marketplace installation preflight failed: ${
        preflight.response.issues.map((issue) => issue.message).join("; ")
      }`,
      422
    );
  }
  let installationRuntimeContext: MarketplaceRuntimeContext = {
    ...runtimeContext,
    installationTarget: preflight.response.target
  };

  const installationId = identity.installationId;
  const resourceManifest = preflight.response.resourceManifest
    ?? marketplaceProductResourceManifest(product);
  const installedAt = resumedInstallation?.installedAt ?? nowIso();
  const foundryConfigContext: FoundryConfigValidationContext = {
    ...runtimeContext,
    tenant
  };
  const functionHistory = product.content.functions?.length
    ? await listInstallationsInternal(
        storage,
        persistenceService,
        installationScope,
        { productId: product.productId },
        MARKETPLACE_INSTALLATION_FULL_READ_MAX_ROWS
      )
    : [];
  const functionResolutions = resumedInstallation?.functionResolutions ?? resolveMarketplaceFunctions(
    product.content.functions ?? [],
      functionHistory.filter((installation) =>
        installation.productId === product.productId
        && installation.installationId !== resumedInstallation?.installationId
      ),
      inputValues
    );
  const actionTypes = rewriteMarketplaceActionTypesForFunctions(
    preflight.actionTypes,
    functionResolutions
  );
  const totalOutputs = preflight.ontologyObjects.length + preflight.ontologyLinks.length + actionTypes.length + 1;
  let installingInstallation: MarketplaceInstallation = resumedInstallation
    ? {
        ...resumedInstallation,
        resourceManifest,
        failureReason: undefined,
        completedAt: undefined,
        status: "installing",
        job: {
          phase: "creating_outputs",
          startedAt: resumedInstallation.job?.startedAt ?? installedAt,
          updatedAt: nowIso(),
          completedOutputs: resumedInstallation.generatedDraftIds.length,
          totalOutputs,
          attempt: (resumedInstallation.job?.attempt ?? 1) + 1,
          recoveredAt: nowIso(),
          lastCheckpoint: resumedInstallation.job?.lastCheckpoint
        }
      }
    : {
    installationId,
    idempotencyKey: identity.idempotencyKey,
    requestFingerprint: identity.requestFingerprint,
    productId: product.productId,
    productName: product.name,
    version: product.version,
    productSnapshot: structuredClone(product),
    installationMode,
    projectId,
    projectName,
    target: preflight.response.target,
    installedAt,
    installedBy,
    transition,
    job: {
      phase: "creating_outputs",
      startedAt: installedAt,
      updatedAt: installedAt,
      completedOutputs: 0,
      totalOutputs,
      attempt: 1
    },
    inputValues,
    ...(effectiveRequest.linkedProductReferences?.length
      ? { linkedProductReferences: structuredClone(effectiveRequest.linkedProductReferences) }
      : {}),
    inputPresetSelections: effectiveRequest.inputPresetSelections,
    dataSourceBindings: request.dataSourceBindings,
    dataSourceResolutions: preflight.response.dataSourceResolutions,
    resourceManifest,
    generatedDraftIds: [],
    ...(functionResolutions.length ? { functionResolutions } : {}),
    ...(execution.batch ? { batch: execution.batch } : {}),
    status: "installing"
  };
  const installingFoundryProduct = marketplaceFoundryProductManagement(
    product,
    installingInstallation,
    execution.foundryProduct,
    resumedInstallation?.foundryProduct,
  );
  if (installingFoundryProduct) {
    installingInstallation = { ...installingInstallation, foundryProduct: installingFoundryProduct };
  }
  const transactionPreparedAt = nowIso();
  installingInstallation = {
    ...installingInstallation,
    resourceTransaction: marketplaceResourceInstallationTransaction({
      installationId,
      attempt: installingInstallation.job?.attempt ?? 1,
      preparedAt: transactionPreparedAt,
      updatedAt: transactionPreparedAt,
      status: "prepared"
    })
  };
  await writeMarketplaceInstallationPrepareRecord(
    installingInstallation,
    storage,
    persistenceService,
    tenant
  );

  const draftDescriptors: MarketplaceGovernedDraftDescriptor[] = [];
  const previousGeneratedDraftIds = [...installingInstallation.generatedDraftIds];
  let generatedDraftIds = [...previousGeneratedDraftIds];
  let committedGeneratedDraftIds = [...previousGeneratedDraftIds];
  let outputIndex = 0;
  let functionResourcePlan: Awaited<ReturnType<typeof prepareMarketplaceInstallationResourcePlan>>["function"];
  let folderPlan: Awaited<ReturnType<typeof prepareMarketplaceInstallationFolderStructure>> | undefined;
  let resourceTransactionCommitted = false;
  try {
  folderPlan = await prepareMarketplaceInstallationFolderStructure(
    product,
    projectId,
    installationId,
    sourceInstallation,
    installedBy,
    installationRuntimeContext,
    tenant,
  );
  installingInstallation = {
    ...installingInstallation,
    folderStates: folderPlan.states,
    job: {
      ...installingInstallation.job!,
      phase: folderPlan.operations.length ? "materializing_folders" : "creating_outputs",
      updatedAt: nowIso(),
      lastCheckpoint: folderPlan.operations.length ? "folder-structure" : installingInstallation.job?.lastCheckpoint,
    },
  };
  if (folderPlan.operations.length) {
    await writeInstallations(
      [installingInstallation],
      storage,
      persistenceService,
      folderPlan.operations,
      tenant,
    );
  }
  if (folderPlan.requiresReplan) {
    folderPlan = await prepareMarketplaceInstallationFolderStructure(
      product,
      projectId,
      installationId,
      sourceInstallation,
      installedBy,
      installationRuntimeContext,
      tenant,
    );
    installingInstallation = {
      ...installingInstallation,
      folderStates: folderPlan.states,
      job: {
        ...installingInstallation.job!,
        phase: folderPlan.operations.length ? "materializing_folders" : "creating_outputs",
        updatedAt: nowIso(),
        lastCheckpoint: "folder-structure",
      },
    };
    if (folderPlan.operations.length) {
      await writeInstallations(
        [installingInstallation],
        storage,
        persistenceService,
        folderPlan.operations,
        tenant,
      );
    }
  }
  installationRuntimeContext = {
    ...installationRuntimeContext,
    installationFolderIdBySourceResourceId: folderPlan.folderIdBySourceResourceId,
  };
  for (const packaged of preflight.ontologyObjects) {
    const objectName = typeof packaged.definition.label === "string"
      ? packaged.definition.label
      : packaged.definition.label.default;
    const deterministicDraftId = generatedDraftIds[outputIndex]
      ?? marketplaceInstallationDraftId(installationId, "ontology", packaged.definition.id);
    draftDescriptors.push({
      checkpoint: `ontology:${packaged.definition.id}`,
      deterministicDraftId,
      request: {
        kind: "ontology_object_type",
        title: `${product.name}: ${objectName}`,
        createdBy: installedBy,
        projectId,
        notes: [`Installed from Marketplace product ${product.productId}`],
        payload: marketplaceOntologyDraftPayload(
          product,
          packaged,
          installationId,
          preflight.response.dataSourceResolutions,
          preflight.response.target
        )
      }
    });
    outputIndex += 1;
  }
  for (const packaged of preflight.ontologyLinks) {
    const linkName = typeof packaged.definition.label === "string"
      ? packaged.definition.label
      : packaged.definition.label.default;
    const deterministicDraftId = generatedDraftIds[outputIndex]
      ?? marketplaceInstallationDraftId(installationId, "ontology-link", packaged.definition.id);
    draftDescriptors.push({
      checkpoint: `ontology-link:${packaged.definition.id}`,
      deterministicDraftId,
      request: {
        kind: "ontology",
        title: `${product.name}: ${linkName}`,
        createdBy: installedBy,
        projectId,
        notes: [`Installed from Marketplace product ${product.productId}`],
        payload: marketplaceOntologyLinkDraftPayload(
          product,
          packaged,
          installationId,
          projectId,
          preflight.response.target
        )
      }
    });
    outputIndex += 1;
  }
  for (const packaged of actionTypes) {
    const actionName = packaged.definition.title;
    const deterministicDraftId = generatedDraftIds[outputIndex]
      ?? marketplaceInstallationDraftId(installationId, "action", packaged.definition.id);
    draftDescriptors.push({
      checkpoint: `action:${packaged.definition.id}`,
      deterministicDraftId,
      request: {
        kind: "action_type",
        title: `${product.name}: ${actionName}`,
        createdBy: installedBy,
        projectId,
        notes: [`Installed from Marketplace product ${product.productId}`],
        payload: marketplaceActionDraftPayload(
          product,
          packaged,
          installationId,
          projectId,
          preflight.response.target
        )
      }
    });
    outputIndex += 1;
  }
  const manifestDraftId = generatedDraftIds[outputIndex]
    ?? marketplaceInstallationDraftId(installationId, "manifest", product.productId);
  draftDescriptors.push({
    checkpoint: "manifest",
    deterministicDraftId: manifestDraftId,
    request: {
      kind: "workspace",
      title: `${product.name} installation manifest`,
      createdBy: installedBy,
      projectId,
      notes: [`Marketplace installation manifest for ${product.productId}`],
      payload: {
        installationId,
        productId: product.productId,
        productName: product.name,
        version: product.version,
        installationMode,
        transition,
        projectId,
        projectName,
        target: preflight.response.target,
        inputValues,
        linkedProductReferences: effectiveRequest.linkedProductReferences,
        inputPresetSelections: effectiveRequest.inputPresetSelections,
        dataSourceBindings: request.dataSourceBindings,
        dataSourceResolutions: preflight.response.dataSourceResolutions,
        functionResolutions,
        resourceManifest,
        capabilityIds: product.capabilityIds ?? [],
        content: {
          ...product.content,
          ontologyObjects: preflight.ontologyObjects,
          ontologyLinks: preflight.ontologyLinks,
          actionTypes
        }
      }
    }
  });
  const governedDraftPlan = await planMarketplaceGovernedDraftTransaction(
    appRoot,
    draftDescriptors,
    storage,
    persistenceService,
    foundryConfigContext
  );
  generatedDraftIds = governedDraftPlan.generatedDraftIds;
  const generatedDrafts = governedDraftPlan.generatedDrafts;
  const draftOperations = governedDraftPlan.operations;
  installingInstallation = {
    ...installingInstallation,
    generatedDraftIds: [...generatedDraftIds],
    job: {
      ...installingInstallation.job!,
      phase: "creating_outputs",
      updatedAt: nowIso(),
      completedOutputs: generatedDraftIds.length,
      totalOutputs,
      lastCheckpoint: governedDraftPlan.lastCheckpoint
    }
  };

  const activation = await activateMarketplaceInstallationDrafts(product, generatedDrafts, effectiveRequest);
  const resourcePlan = await prepareMarketplaceInstallationResourcePlan({
    active: activation.status === "active",
    stageValidationResources:
      effectiveRequest.activationMode === "single_operator"
      && activation.status === "pending_runtime_activation",
    actor: installedBy,
    appRoot,
    context: installationRuntimeContext,
    functionResolutions,
    inputValues,
    installationId,
    installationMode,
    persistence: persistenceService,
    product,
    projectId,
    sourceInstallation,
    storage,
    tenant
  });
  functionResourcePlan = resourcePlan.function;
  const resourceOperations = marketplaceInstallationResourcePlanOperations(resourcePlan);
  const resourceStates = marketplaceInstallationResourcePlanStates(
    product,
    generatedDraftIds,
    functionResolutions,
    activation.runtime,
    [],
    activation.status,
    resourcePlan
  );
  const buildState = marketplaceInstallationBuildState(product, resourceStates);
  const buildPending = activation.status === "active" && buildState.status === "pending";
  const validationBuildPending = activation.status === "pending_runtime_activation"
    && effectiveRequest.activationMode === "single_operator"
    && buildState.status === "pending";
  const shouldExecuteBuild = buildPending || validationBuildPending;
  const resourceOperationCount = draftOperations.length
    + resourceOperations.length
    + (preflight.response.target?.lockProject === true
      && (installationMode === "production" || installationMode === "singleton") ? 1 : 0);
  const transactionUpdatedAt = nowIso();

  let installation: MarketplaceInstallation = {
    installationId,
    idempotencyKey: identity.idempotencyKey,
    requestFingerprint: identity.requestFingerprint,
    productId: product.productId,
    productName: product.name,
    version: product.version,
    productSnapshot: structuredClone(product),
    installationMode,
    projectId,
    projectName,
    target: preflight.response.target,
    installedAt,
    ...(activation.status !== "pending_runtime_activation" && !buildPending
      ? { completedAt: nowIso() }
      : {}),
    installedBy,
    transition,
    inputValues,
    ...(effectiveRequest.linkedProductReferences?.length
      ? { linkedProductReferences: structuredClone(effectiveRequest.linkedProductReferences) }
      : {}),
    inputPresetSelections: effectiveRequest.inputPresetSelections,
    dataSourceBindings: request.dataSourceBindings,
    dataSourceResolutions: preflight.response.dataSourceResolutions,
    resourceManifest,
    resourceStates,
    folderStates: folderPlan?.states ?? [],
    build: buildState,
    generatedDraftIds,
    ...(functionResolutions.length ? { functionResolutions } : {}),
    ...(execution.batch ? { batch: execution.batch } : {}),
    status: activation.status === "failed"
      ? "failed"
      : activation.status === "pending_runtime_activation" || buildPending
        ? "installing"
        : "installed",
    ...(activation.status === "failed"
      ? { failureReason: activation.runtime.reason }
      : {}),
    job: {
      ...installingInstallation.job,
      phase: activation.status === "failed"
        ? "failed"
      : activation.status === "pending_runtime_activation"
          ? "awaiting_review"
          : buildPending
            ? "building_outputs"
          : "completed",
      startedAt: installedAt,
      updatedAt: nowIso(),
      completedOutputs: generatedDraftIds.length,
      totalOutputs
    },
    resourceTransaction: marketplaceResourceInstallationTransaction({
      installationId,
      attempt: installingInstallation.job?.attempt ?? 1,
      preparedAt: transactionPreparedAt,
      updatedAt: transactionUpdatedAt,
      status: activation.status === "failed"
        ? "failed"
        : activation.status === "pending_runtime_activation"
          ? "awaiting_review"
          : "committed",
      operationCount: resourceOperationCount,
      artifacts: functionResourcePlan?.stagedArtifacts,
      artifactStatus: activation.status === "active" ? "referenced" : "staged"
    }),
    activation
  };
  const completedFoundryProduct = marketplaceFoundryProductManagement(
    product,
    installation,
    execution.foundryProduct,
    installingInstallation.foundryProduct,
  );
  if (completedFoundryProduct) installation = { ...installation, foundryProduct: completedFoundryProduct };
  const projectLockOperation = await marketplaceInstallationProjectLockOperation(
    installation,
    installationRuntimeContext,
    storage,
    tenant
  );
  const supersededSource = shouldExecuteBuild || activation.status === "pending_runtime_activation"
    ? undefined
    : supersedeMarketplaceInstallationSource(installation, existingInstallations);
  const installationWrites = supersededSource
    ? [installation, supersededSource]
    : [installation];
  let installationWrite = await writeInstallations(installationWrites, storage, persistenceService, [
    ...(!shouldExecuteBuild ? [marketplaceInstallationEventOperation(installation, storage, tenant)] : []),
    ...(supersededSource
      ? [marketplaceInstallationSupersededEventOperation(supersededSource, installation, storage, tenant)]
      : []),
    ...draftOperations,
    ...resourceOperations,
    ...(projectLockOperation ? [projectLockOperation] : [])
  ], tenant);
  resourceTransactionCommitted = true;
  installingInstallation = installation;
  committedGeneratedDraftIds = [...generatedDraftIds];
  if (shouldExecuteBuild) {
    const executedBuild = await executeMarketplaceInstallationBuilds(
      buildState,
      projectId,
      installedBy,
      installationRuntimeContext,
      tenant,
    );
    const buildFailureReason = marketplaceInstallationBuildFailureReason(executedBuild);
    installation = {
      ...installation,
      build: executedBuild,
      ...(validationBuildPending ? { completedAt: undefined } : { completedAt: nowIso() }),
      status: buildFailureReason ? "failed" : validationBuildPending ? "installing" : "installed",
      ...(buildFailureReason ? { failureReason: buildFailureReason } : { failureReason: undefined }),
      job: {
        ...installation.job!,
        phase: buildFailureReason ? "failed" : validationBuildPending ? "awaiting_review" : "completed",
        updatedAt: nowIso(),
      },
    };
    const finalFoundryProduct = marketplaceFoundryProductManagement(
      product,
      installation,
      execution.foundryProduct,
      installation.foundryProduct,
    );
    if (finalFoundryProduct) installation = { ...installation, foundryProduct: finalFoundryProduct };
    const finalSupersededSource = buildFailureReason || validationBuildPending
      ? undefined
      : supersedeMarketplaceInstallationSource(installation, existingInstallations);
    installationWrite = await writeInstallations(
      finalSupersededSource ? [installation, finalSupersededSource] : [installation],
      storage,
      persistenceService,
      [
        ...(!buildFailureReason && !validationBuildPending
          ? [marketplaceInstallationEventOperation(installation, storage, tenant)]
          : []),
        ...(finalSupersededSource
          ? [marketplaceInstallationSupersededEventOperation(finalSupersededSource, installation, storage, tenant)]
          : []),
      ],
      tenant,
    );
  }
  return {
    installation,
    writeProjection: installationWrite.writeProjection,
    publishReceipt: installationWrite.publishReceipt,
    activeView: installationWrite.activeView,
    storage: await marketplaceInstallationStorageMetadata(
      "marketplace_installations",
      nowIso(),
      storage,
      persistenceService,
      installationScope
    )
  };
  } catch (error) {
    if (isMarketplaceCommitOutcomeUnknown(error)) throw error;
    let rollbackError: unknown;
    try {
      if (!resourceTransactionCommitted) {
        await rollbackMarketplaceFunctionStagedArtifacts(
          appRoot,
          functionResourcePlan?.stagedArtifacts ?? [],
          storage,
          persistenceService,
          tenant
        );
      }
    } catch (candidate) {
      rollbackError = candidate;
    }
    const failedAt = nowIso();
    const failureReason = rollbackError
      ? `${errorMessage(error)}; Function artifact compensation failed: ${errorMessage(rollbackError)}`
      : errorMessage(error);
    let failedInstallation: MarketplaceInstallation = {
      ...installingInstallation,
      completedAt: failedAt,
      failureReason,
      generatedDraftIds: [...committedGeneratedDraftIds],
      status: "failed",
      job: {
        ...installingInstallation.job,
        phase: "failed",
        startedAt: installedAt,
        updatedAt: failedAt,
        completedOutputs: generatedDraftIds.length,
        totalOutputs
      },
      resourceTransaction: marketplaceResourceInstallationTransaction({
        installationId,
        attempt: installingInstallation.job?.attempt ?? 1,
        preparedAt: transactionPreparedAt,
        updatedAt: failedAt,
        status: "failed",
        artifacts: functionResourcePlan?.stagedArtifacts,
        artifactStatus: rollbackError ? "staged" : "rolled_back"
      })
    };
    const failedFoundryProduct = marketplaceFoundryProductManagement(
      product,
      failedInstallation,
      execution.foundryProduct,
      installingInstallation.foundryProduct,
    );
    if (failedFoundryProduct) failedInstallation = { ...failedInstallation, foundryProduct: failedFoundryProduct };
    try {
      await writeInstallations(
        [failedInstallation],
        storage,
        persistenceService,
        [marketplaceInstallationEventOperation(failedInstallation, storage, tenant)],
        tenant
      );
    } catch (persistenceError) {
      throw new MarketplaceError(
        `marketplace installation failed (${failureReason}) and failure state could not be persisted: ${errorMessage(persistenceError)}`,
        500
      );
    }
    if (rollbackError) {
      throw new AggregateError(
        [error, rollbackError],
        "Marketplace installation failed and Function artifact compensation was incomplete."
      );
    }
    throw error;
  }
}

export {
  reconcileMarketplaceInstallation,
  reconcileMarketplaceInstallationIfChanged
} from "../installation/marketplace_installation_reconciliation.js";
