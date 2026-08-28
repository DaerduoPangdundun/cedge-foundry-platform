import { randomUUID } from "node:crypto";
import {
  approveFoundryConfigOntologyOverlayImport,
  createFoundryConfigDraft,
  createFoundryConfigDrafts,
  createObjectTypeDraft,
  reviseObjectTypeDraft,
  createObjectTypeDeleteDraft,
  createObjectTypesDeleteDraft,
  createOntologyResourcesDeleteDraft,
  exportFoundryConfigOntologyOverlays,
  getFoundryConfigDraft,
  getFoundryConfigWorkspace,
  getOntologyWorkingState,
  getOntologyWorkingStateHistory,
  importFoundryConfigOntologyOverlays,
  listFoundryConfigOntologyOverlayApprovals,
  listFoundryConfigDrafts,
  listPublishedFoundryConfigDraftRecords,
  listOntologyWorkingStates,
  previewObjectTypeDeleteDraft,
  previewObjectTypesDeleteDraft,
  previewOntologyResourcesDeleteDraft,
  previewFoundryConfigOntologyOverlayImport,
  publishFoundryConfigDraft,
  rejectFoundryConfigDraft,
  rebaseOntologyWorkingState,
  resolveOntologyWorkingStateConflicts,
  saveOntologySchemaMigrationPlan,
  reviewOntologyWorkingStateResource,
  rebuildFoundryConfigOntologyDefinitionProjections,
  requestFoundryConfigDraftReview,
  validateFoundryConfigDraft,
  type FoundryConfigValidationContext
} from "../../platform/foundry-config/foundry_config.js";
import {
  getMarketplaceCatalog,
  getMarketplaceInstallationById,
  getMarketplaceProduct,
  installMarketplaceProduct,
  listMarketplaceActiveInstallationsForProduct,
  listMarketplaceInstallationDependencyState,
  listMarketplaceInstallationPlanningState,
  listMarketplaceInstallationValidationStateForRequest,
  listMarketplaceInstallations,
  listMarketplaceInstallationsPage,
  MarketplaceError,
  preflightMarketplaceProductInstallation,
  reconcileMarketplaceInstallation,
  reconcileMarketplaceInstallationIfChanged
} from "../../marketplace/core/marketplace.js";
import {
  marketplaceProjectAccess,
  requireMarketplaceInteractiveProjectAccess,
  requireMarketplaceProjectOperationAccess
} from "../../marketplace/core/marketplace_project_access.js";
import {
  marketplaceProductAuthoringOptions,
  marketplaceProductResourceOutputOptions,
  previewMarketplaceProduct
} from "../../marketplace/products/marketplace_product_authoring.js";
import {
  applyMarketplaceFolderDiscovery,
  marketplaceProductSourceFolderOptions,
  resolveMarketplaceProductSourceFolder,
} from "../../marketplace/products/marketplace_folder_tracking.js";
import {
  externalizeMarketplaceProductDraftBody,
  externalizeMarketplaceProductPackage,
  hydrateMarketplacePublishedProductPackages
} from "../../marketplace/packages/marketplace_product_blob_package.js";
import { validateMarketplaceProductPackage } from "../../marketplace/packages/marketplace_product_package_validation.js";
import { createPlatformBlobStore } from "../persistence/platform_blob_store.js";
import {
  marketplaceProjectFileAuthoringOptions,
  marketplaceProjectFileAuthoringPackages
} from "../../marketplace/products/marketplace_project_file_authoring.js";
import { marketplaceVertexGraphAuthoringPackages } from "../../marketplace/products/marketplace_vertex_graph_authoring.js";
import { marketplaceCodeSourcePackagesForRepositories } from "../../marketplace/packages/marketplace_code_template_package.js";
import {
  latestMarketplaceProducts,
  marketplaceProductVersions
} from "../../marketplace/products/marketplace_product_versions.js";
import {
  marketplaceStoresFromPublishedHistory
} from "../../marketplace/stores/marketplace_store_catalog.js";
import {
  marketplaceProductPublicationPolicy,
  marketplaceProductsWithEffectiveStoreTags,
  marketplaceStoreWithSettings
} from "../../marketplace/stores/marketplace_store_settings.js";
import {
  createMarketplaceProductTransferArtifact,
  createMarketplaceStoreContentTransferArtifact,
  marketplaceProductImportDraftPayload,
  marketplaceStoreContentTransferFileName,
  marketplaceProductTransferFileName,
  marketplaceProductTransferSigner,
  previewMarketplaceProductImport,
  previewMarketplaceStoreContentImport,
  MARKETPLACE_STORE_CONTENT_TRANSFER_MAX_PRODUCTS
} from "../../marketplace/products/marketplace_product_transfer.js";
import {
  createMarketplaceProductTransferDownloadRegistry,
  type MarketplaceProductTransferDownloadRegistry,
} from "../../marketplace/products/marketplace_product_transfer_download.js";
import {
  marketplaceProductTransferInfrastructureReadiness,
  marketplaceReleaseReadiness,
} from "../../marketplace/core/marketplace_release_readiness.js";
import {
  isMarketplaceMaintenanceDay,
  marketplaceMaintenanceWindowContains,
  marketplaceAutoUpgradeCandidates,
  marketplaceAutoUpgradeIdempotencyKey,
  marketplaceAutoUpgradePoliciesFromPublishedHistory,
  marketplaceOfficialReleaseChannel,
  validMarketplaceMaintenanceTime,
  type MarketplaceAutoUpgradeRunResult
} from "../../marketplace/products/marketplace_auto_upgrade_policy.js";
import {
  activeMarketplaceProducts,
  marketplaceProductLifecyclePoliciesFromPublishedHistory
} from "../../marketplace/products/marketplace_product_lifecycle.js";
import {
  marketplaceCatalogForRemoteStoreAccess,
  marketplaceRemoteStorePoliciesFromPublishedHistory
} from "../../marketplace/stores/marketplace_remote_store_policy.js";
import {
  marketplaceLinkedStoreIdsByStore,
  marketplaceProductsWithDependencyLinks
} from "../../marketplace/products/marketplace_linked_products.js";
import {
  MARKETPLACE_PRODUCT_DRAFT_GROUP_LIST_LIMIT,
  MARKETPLACE_PRODUCT_DRAFT_GROUP_RESOURCE_TYPE,
  marketplaceProductDraftGroupDraftRequests,
  marketplaceProductDraftGroupFromDrafts,
  marketplaceProductDraftGroupId,
  marketplaceProductDraftGroupsFromDrafts,
  previewMarketplaceProductDraftGroup,
  publishMarketplaceProductDraftGroup,
} from "../../marketplace/products/marketplace_product_draft_groups.js";
import {
  marketplaceInstallationBatchIdentity,
  marketplaceInstallationBatchItemIdempotencyKey,
  planMarketplaceInstallationBatch
} from "../../marketplace/installation/marketplace_installation_batch.js";
import {
  assertMarketplaceInstallationOntologyEntityLimits,
  marketplaceInstallationOntologyEntityAssessment,
} from "../../marketplace/installation/marketplace_installation_entity_limits.js";
import { marketplaceLinkedInstallationAvailability } from "../../marketplace/installation/marketplace_linked_installation_availability.js";
import {
  getMarketplaceInstallationBatchCommand,
  listRunningMarketplaceInstallationBatchCommands,
  writeMarketplaceInstallationBatchCommand,
  type MarketplaceInstallationBatchCommand
} from "../../marketplace/installation/marketplace_installation_batch_persistence.js";
import {
  marketplaceOwnedUninstallResources,
  marketplaceUninstallAuthorizationDraftId,
  marketplaceUninstallId
} from "../../marketplace/uninstall/marketplace_uninstall.js";
import {
  marketplaceUninstallDependencyBlockers
} from "../../marketplace/uninstall/marketplace_uninstall_dependencies.js";
import {
  getMarketplaceUninstallJob,
  listActiveMarketplaceUninstallJobs,
  listMarketplaceUninstallJobs,
  writeMarketplaceUninstallJob
} from "../../marketplace/uninstall/marketplace_uninstall_persistence.js";
import {
  requireMarketplaceUninstallOntologyAuthorization
} from "../../marketplace/uninstall/marketplace_uninstall_ontology_authorization.js";
import {
  reconcileMarketplaceUninstall
} from "../../marketplace/uninstall/marketplace_uninstall_reconciliation.js";
import {
  forceDeleteMarketplaceUninstall,
  retryMarketplaceUninstall
} from "../../marketplace/uninstall/marketplace_uninstall_failure_recovery.js";
import {
  listFailedMarketplaceInstallationCommands,
  listRunningMarketplaceInstallationCommands
} from "../../marketplace/installation/marketplace_installation_command_persistence.js";
import {
  listFoundryConfigPublishedHistory
} from "../../platform/foundry-config/foundry_config_published_history.js";
import type { FoundryConfigPublishedHistoryReader } from "../../platform/foundry-config/foundry_config_published_history.js";
import type { DeveloperApplicationService } from "../../platform/developer-applications/developer_application_service.js";
import type {
  MarketplaceCatalogSeed,
  MarketplaceCatalogOptions,
  MarketplaceAutoUpgradePolicy,
  MarketplaceMaintenanceWindow,
  MarketplaceInstallRequest,
  MarketplaceInstallation,
  MarketplaceProduct,
  MarketplaceInstallationBatchRequest,
  MarketplaceInstallationBatchResponse,
  MarketplaceInstallationPageOptions,
  MarketplaceFoundryProductManagedInstallRequest,
  MarketplacePlaceholderInputsRequest,
  MarketplacePlaceholderInputsResponse,
  MarketplaceProjectLockResponse,
  MarketplaceProjectUnlockRequest,
  MarketplaceProjectUnlockResponse,
  MarketplaceDeveloperApplicationPackage,
  MarketplaceUninstallDraftResponse,
  MarketplaceUninstallPreviewResponse
} from "#shared/marketplace";
import {
  marketplaceFoundryProductInstallationRecord,
  marketplaceManagedFoundryProductExecution
} from "../../marketplace/products/marketplace_foundry_products.js";
import {
  reportPendingMarketplaceFoundryProductStatuses,
  type MarketplaceFoundryProductStatusReporter
} from "../../marketplace/products/marketplace_foundry_product_reporting.js";
import {
  assertMarketplaceConnectedHubInstallationAllowed,
  listMarketplaceConnectedHubs,
  runMarketplaceConnectedHubPublishing,
  upsertMarketplaceConnectedHub,
  verifyMarketplaceConnectedHub,
  type MarketplaceConnectedHubClient,
} from "../../marketplace/hubs/marketplace_connected_hubs.js";
import {
  marketplaceInstallationSupportsProjectLock,
  marketplaceProjectLockMetadata,
  marketplaceProjectUnlockMetadata,
} from "../../platform/projects/platform_project_marketplace_lock.js";
import { generateMarketplacePlaceholderInputs } from "../../marketplace/installation/marketplace_placeholder_inputs.js";
import {
  archiveMarketplaceInstallationDraft,
  listMarketplaceInstallationDrafts,
  saveMarketplaceInstallationDraft,
  validateMarketplaceInstallationDraftAgainstCatalog,
} from "../../marketplace/installation/marketplace_installation_drafts.js";
import type { DeveloperApplicationMarketplacePackage } from "#shared/developer-applications";
import type { ActionTypeRegistryResponse } from "#shared/actions";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformActionRegistryScope,
  PlatformAipControlService,
  PlatformFoundryConfigService,
  PlatformLogicService,
  PlatformMarketplaceInstallationBatchAccess,
  PlatformMarketplaceService,
  PlatformPipelineService,
  PlatformToolService,
  PlatformWorkshopService
} from "./platform_runtime_services.js";
import type { FoundryConfigDraftRecord } from "../../platform/foundry-config/foundry_config_types.js";
import type {
  FoundryConfigPublishedDraftListOptions,
  FoundryConfigPublishedDraftRecord
} from "../../platform/foundry-config/foundry_config_persistence.js";
import type { PlatformModelResourceRegistryService } from "../../platform/model-resources/platform_model_resource_registry.js";
import type { PlatformAgentStudioService } from "../../platform/agents/platform_agent_contract.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService,
} from "../../platform/projects/platform_project_contract.js";
import { projectServiceAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";
import type { DataConnectionService } from "../../data_connection/service_contract.js";
import type {
  PlatformObjectService,
  PlatformSimulationService
} from "./platform_runtime_object_services.js";
import type { PlatformCodeService } from "./platform_runtime_services.js";
import type { PlatformPersistenceService } from "../persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformSecretStore } from "../../platform/secrets/platform_secret_store.js";
import {
  MARKETPLACE_CATALOG_PROJECTION_MAX_ENTRIES,
  marketplaceCatalogProjectionDraftFromEntry
} from "../../platform/marketplace_catalog_persistence.js";
import type { MarketplaceCatalogProjectionCursor } from "../../platform/marketplace_catalog_persistence.js";

const MARKETPLACE_PUBLISHED_PAYLOAD_KEYS = [
  "marketplaceProduct",
  "marketplaceStore",
  "marketplaceRemoteStorePolicy",
  "marketplaceProductVersionPolicy",
  "marketplaceProductLifecyclePolicy",
  "marketplaceAutoUpgradePolicy"
];

// Catalog reads need a bounded fallback while an older or unavailable
// projection is converging. The immutable publication stream remains the
// source of truth, but a Marketplace request must not materialize it forever.
const MARKETPLACE_CATALOG_SOURCE_HISTORY_MAX_RECORDS = 250_000;

const MARKETPLACE_AUTO_UPGRADE_RELEVANT_STATUSES = [
  "installing",
  "installed",
  "uninstalling",
  "failed"
] as const;

async function listMarketplacePublishedHistory(
  reader: FoundryConfigPublishedHistoryReader,
  options: Omit<FoundryConfigPublishedDraftListOptions, "limit" | "cursor">
): Promise<FoundryConfigDraftRecord[]> {
  try {
    return await listFoundryConfigPublishedHistory(reader, options, {
      maxRecords: MARKETPLACE_CATALOG_SOURCE_HISTORY_MAX_RECORDS
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("published history exceeds the configured")) {
      throw new MarketplaceError(
        `Marketplace publication history exceeds the configured ${MARKETPLACE_CATALOG_SOURCE_HISTORY_MAX_RECORDS}-record read budget; archive old publication records before retrying`,
        503
      );
    }
    throw error;
  }
}

async function listMarketplaceAutoUpgradeInstallations(
  persistence: PlatformPersistenceService,
  namespace: string,
  tenant: PlatformTenantScope,
  policies: MarketplaceAutoUpgradePolicy[],
  now: Date
): Promise<MarketplaceInstallation[]> {
  const experience = persistence.experience;
  if (!experience) {
    throw new MarketplaceError(
      "PostgreSQL dedicated Marketplace installation persistence is required for auto-upgrades",
      503
    );
  }

  const policyKeys = new Set<string>();
  const installations = new Map<string, MarketplaceInstallation>();
  const eligiblePolicies = policies.filter((policy) => {
    if (!policy.enabled || !marketplaceMaintenanceWindowContains(now, policy.maintenanceWindow)) {
      return false;
    }
    const key = `${policy.projectId}\u0000${policy.productId}`;
    if (policyKeys.has(key)) return false;
    policyKeys.add(key);
    return true;
  });

  for (const policy of eligiblePolicies) {
    let cursor: MarketplaceInstallationPageOptions["cursor"];
    const seenCursors = new Set<string>();
    do {
      const page = await experience.listMarketplaceInstallationsPage(namespace, {
        ...tenant,
        projectId: policy.projectId,
        productId: policy.productId,
        statuses: [...MARKETPLACE_AUTO_UPGRADE_RELEVANT_STATUSES],
        limit: 500,
        ...(cursor ? { cursor } : {})
      });
      for (const installation of page.installations) {
        installations.set(installation.installationId, installation);
      }
      const nextCursor = page.nextCursor;
      if (!nextCursor) {
        cursor = undefined;
      } else {
        const cursorKey = `${nextCursor.installedAt}:${nextCursor.installationId}`;
        if (seenCursors.has(cursorKey)) {
          throw new MarketplaceError(
            "Marketplace auto-upgrade installation pagination cursor did not advance",
            500
          );
        }
        seenCursors.add(cursorKey);
        cursor = nextCursor;
      }
    } while (cursor);
  }

  return [...installations.values()];
}

export function createFoundryConfigService(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext = {},
  tenantLocked = false
): PlatformFoundryConfigService {
  const scopedFilters = <T extends PlatformTenantScope>(filters: T): T & PlatformTenantScope => (
    tenantLocked ? { ...filters, ...context.tenant } : { ...context.tenant, ...filters }
  ) as T & PlatformTenantScope;
  const service: PlatformFoundryConfigService = {
    forTenant: (tenant) => createFoundryConfigService(appRoot, storage, persistence, {
      ...context,
      tenant: { ...context.tenant, ...tenant }
    }, true),
    attachObjectSecurityReferenceValidator: (validator) => {
      context.validateObjectSecurityReferences = validator;
    },
    objectSecurityReferenceUsage: (request) => {
      if (!persistence?.ontologyDefinitions?.objectSecurityReferenceUsage) {
        throw new Error("tenant-scoped object security reference usage persistence is unavailable");
      }
      return persistence.ontologyDefinitions.objectSecurityReferenceUsage(
        persistenceNamespace(storage.namespace),
        request,
        scopedFilters({})
      );
    },
    workspace: (options = {}) => getFoundryConfigWorkspace(appRoot, storage, persistence, scopedFilters(options)),
    listDrafts: (options) => listFoundryConfigDrafts(appRoot, foundryConfigDraftListOptionsWithTenant(scopedFilters(options)), storage, persistence),
    listPublishedDrafts: (options) => listPublishedFoundryConfigDraftRecords(appRoot, foundryConfigPublishedDraftListOptionsWithTenant(scopedFilters(options)), storage, persistence),
    createDraft: async (body, options) => createFoundryConfigDraft(
      appRoot,
      await externalizeMarketplaceProductDraftBody(
        body,
        createPlatformBlobStore(appRoot, storage),
        scopedFilters({})
      ),
      storage,
      persistence,
      context,
      options
    ),
    createDrafts: async (bodies) => {
      const externalized = [];
      for (const body of bodies) {
        externalized.push(await externalizeMarketplaceProductDraftBody(
          body,
          createPlatformBlobStore(appRoot, storage),
          scopedFilters({})
        ));
      }
      return createFoundryConfigDrafts(
        appRoot,
        externalized,
        storage,
        persistence,
        context
      );
    },
    createObjectTypeDraft: (body, options) => createObjectTypeDraft(appRoot, body, storage, persistence, context, options),
    reviseObjectTypeDraft: (draftId, body, filters = {}) => reviseObjectTypeDraft(
      appRoot,
      draftId,
      body,
      storage,
      persistence,
      context,
      scopedFilters(filters)
    ),
    previewObjectTypeDeleteDraft: (objectTypeId, body) => previewObjectTypeDeleteDraft(objectTypeId, body, context),
    createObjectTypeDeleteDraft: (objectTypeId, body) => createObjectTypeDeleteDraft(appRoot, objectTypeId, body, storage, persistence, context),
    previewObjectTypesDeleteDraft: (body) => previewObjectTypesDeleteDraft(body, context),
    createObjectTypesDeleteDraft: (body) => createObjectTypesDeleteDraft(appRoot, body, storage, persistence, context),
    previewOntologyResourcesDeleteDraft: (body) => previewOntologyResourcesDeleteDraft(body, context),
    createOntologyResourcesDeleteDraft: (body) => createOntologyResourcesDeleteDraft(appRoot, body, storage, persistence, context),
    getDraft: (draftId, filters = {}) => getFoundryConfigDraft(appRoot, draftId, storage, persistence, scopedFilters(filters)),
    listOntologyWorkingStates: (options) => listOntologyWorkingStates(
      appRoot,
      foundryConfigWorkingStateListOptionsWithTenant(scopedFilters(options)),
      storage,
      persistence,
      context
    ),
    getOntologyWorkingState: (workingStateId, filters) => getOntologyWorkingState(
      appRoot,
      workingStateId,
      storage,
      persistence,
      context,
      scopedFilters(filters ?? {})
    ),
    getOntologyWorkingStateHistory: (workingStateId, options, filters) => getOntologyWorkingStateHistory(
      appRoot,
      workingStateId,
      scopedFilters(options ?? {}),
      storage,
      persistence,
      context,
      scopedFilters(filters ?? {})
    ),
    rebaseOntologyWorkingState: (workingStateId, body, filters) => rebaseOntologyWorkingState(
      appRoot,
      workingStateId,
      body,
      storage,
      persistence,
      context,
      scopedFilters(filters ?? {})
    ),
    resolveOntologyWorkingStateConflicts: (workingStateId, body, filters) => resolveOntologyWorkingStateConflicts(
      appRoot,
      workingStateId,
      body,
      storage,
      persistence,
      context,
      scopedFilters(filters ?? {})
    ),
    saveOntologySchemaMigrationPlan: (workingStateId, body, filters) => saveOntologySchemaMigrationPlan(
      appRoot,
      workingStateId,
      body,
      storage,
      persistence,
      context,
      scopedFilters(filters ?? {})
    ),
    reviewOntologyWorkingStateResource: (workingStateId, body, filters) => reviewOntologyWorkingStateResource(
      appRoot,
      workingStateId,
      body,
      storage,
      persistence,
      context,
      scopedFilters(filters ?? {})
    ),
    validateDraft: (draftId, filters = {}) => validateFoundryConfigDraft(appRoot, draftId, storage, persistence, context, scopedFilters(filters)),
    requestReview: (draftId, body, filters) => requestFoundryConfigDraftReview(
      appRoot,
      draftId,
      body,
      storage,
      persistence,
      context,
      scopedFilters(filters ?? {})
    ),
    publishDraft: (draftId, body, filters) => publishFoundryConfigDraft(
      appRoot,
      draftId,
      body,
      storage,
      persistence,
      context,
      scopedFilters(filters ?? {})
    ),
    rejectDraft: (draftId, body, filters) => rejectFoundryConfigDraft(
      appRoot,
      draftId,
      body,
      storage,
      persistence,
      scopedFilters(filters ?? {})
    ),
    exportOntologyOverlays: () => exportFoundryConfigOntologyOverlays(appRoot, storage, persistence, context.tenant),
    rebuildOntologyProjections: () => rebuildFoundryConfigOntologyDefinitionProjections(appRoot, storage, persistence, context),
    previewOntologyOverlayImport: (body) => previewFoundryConfigOntologyOverlayImport(body, context),
    approveOntologyOverlayImport: (body) => approveFoundryConfigOntologyOverlayImport(appRoot, body, storage, persistence, context),
    listOntologyOverlayApprovals: (options) => listFoundryConfigOntologyOverlayApprovals(appRoot, {
      ...context.tenant,
      ...options
    }, storage, persistence),
    importOntologyOverlays: (body) => importFoundryConfigOntologyOverlays(appRoot, body, storage, persistence, context)
  };
  return service;
}

export async function rebuildMarketplaceCatalogProjection(
  persistence: PlatformPersistenceService | undefined,
  foundryConfig: Pick<PlatformFoundryConfigService, "listPublishedDrafts"> | undefined,
  namespace: string,
  tenant: PlatformTenantScope = {}
): Promise<void> {
  if (!persistence?.marketplaceCatalog || !foundryConfig?.listPublishedDrafts) return;
  const records = await listMarketplacePublishedHistory(foundryConfig, {
    kind: "workspace",
    payloadKeys: MARKETPLACE_PUBLISHED_PAYLOAD_KEYS,
    ...tenant
  });
  await persistence.marketplaceCatalog.rebuild({
    namespace: persistenceNamespace(namespace),
    records,
    ...tenant
  });
}

async function marketplaceDeveloperApplicationAuthoringOptions(
  service: DeveloperApplicationService,
  projectId: string,
  scope: PlatformTenantScope & { actor?: string; actorGroups?: string[]; actorPermissions?: string[] }
) {
  const actor = scope.actor?.trim();
  if (!actor) return [];
  const applications = await service.list(projectId, 1_000, {
    actor,
    actorGroups: scope.actorGroups,
    actorPermissions: scope.actorPermissions,
    projectId,
    organizationId: scope.organizationId,
    spaceId: scope.spaceId
  });
  return applications
    .filter((application) => application.status !== "archived" && !application.legacyOauthClient)
    .map((application) => ({
      id: application.applicationId,
      kind: "developer_application" as const,
      label: application.displayName,
      description: application.description || application.slug,
      icon: application.icon || "application"
    }))
    .sort((left, right) => left.label.localeCompare(right.label));
}

async function marketplaceDeveloperApplicationPackages(
  selectedIds: string[],
  supplied: MarketplaceDeveloperApplicationPackage[],
  service: DeveloperApplicationService | undefined,
  projectId: string | undefined,
  scope: PlatformTenantScope & { actor?: string; actorGroups?: string[]; actorPermissions?: string[] }
): Promise<MarketplaceDeveloperApplicationPackage[]> {
  const packages = new Map(supplied.map((packaged) => [packaged.applicationId, packaged]));
  const missingIds = [...new Set(selectedIds.map((id) => id.trim()).filter(Boolean))]
    .filter((id) => !packages.has(id));
  if (!missingIds.length) return [...packages.values()];
  const actor = scope.actor?.trim();
  if (!service || !projectId || !actor) {
    throw new MarketplaceError("Developer Application packaging requires an authenticated project-scoped registry", 503);
  }
  for (const applicationId of missingIds) {
    const portable: DeveloperApplicationMarketplacePackage = await service.exportMarketplacePackage(
      applicationId,
      {
        actor,
        actorGroups: scope.actorGroups,
        actorPermissions: scope.actorPermissions,
        projectId,
        organizationId: scope.organizationId,
        spaceId: scope.spaceId
      }
    );
    packages.set(applicationId, { applicationId, package: portable });
  }
  return [...packages.values()];
}

function foundryConfigWorkingStateListOptionsWithTenant(
  options: Parameters<PlatformFoundryConfigService["listOntologyWorkingStates"]>[0]
) {
  return {
    ...options
  };
}

function marketplaceBatchAccessForProject(
  access: PlatformProjectAccessOptions | PlatformMarketplaceInstallationBatchAccess | undefined,
  projectId: string,
): PlatformProjectAccessOptions {
  const candidate = access && "byProjectId" in access
    ? access.byProjectId[projectId]
    : access;
  return marketplaceProjectAccess({ projectAccess: candidate });
}

function marketplaceBatchProjectIds(
  request: MarketplaceInstallationBatchRequest,
  defaultProjectId?: string,
): string[] {
  return [...new Set(request.items.flatMap((item) => [
    item.projectId?.trim() || request.projectId?.trim() || defaultProjectId?.trim() || "",
    ...(item.linkedProductReferences ?? []).map((reference) => reference.projectId?.trim() || ""),
  ]).filter(Boolean))];
}

export function createMarketplaceService(
  appRoot: string,
  catalog: MarketplaceCatalogSeed,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  context: FoundryConfigValidationContext & {
    foundryConfig?: PlatformFoundryConfigService;
    workshop?: PlatformWorkshopService;
    workshopProjects?: PlatformProjectService;
    dataConnection?: Pick<DataConnectionService, "registry">;
    dataConnectionProjects?: PlatformProjectService;
    simulation?: Pick<PlatformSimulationService, "getScenario" | "listScenarios" | "listRuns">;
    scenarioProjects?: PlatformProjectService;
    projectResources?: PlatformProjectService;
    pipelineBuilds?: Pick<PlatformPipelineService, "workspace" | "deployWorkspace">;
    vertexProjects?: PlatformProjectService;
    vertexObjects?: Pick<PlatformObjectService,
      "getSavedObjectSet" | "planSavedObjectSetInstallation"
    >;
    code?: Pick<PlatformCodeService, "forTenant">;
    actionRegistryForScope?: (
      scope: PlatformActionRegistryScope & PlatformTenantScope
    ) => Promise<ActionTypeRegistryResponse>;
    ontologyRegistryForScope?: (
      scope: PlatformActionRegistryScope & PlatformTenantScope
    ) => Promise<OntologyRegistryResponse>;
    aipControl?: Pick<PlatformAipControlService, "readSettings">;
    modelResources?: PlatformModelResourceRegistryService;
    agents?: Pick<PlatformAgentStudioService, "list" | "get">;
    agentProjects?: PlatformProjectService;
    logic?: Pick<PlatformLogicService, "getDraft">;
    logicProjects?: PlatformProjectService;
    tools?: PlatformToolService;
    developerApplications?: DeveloperApplicationService;
    productTransferSigningKey?: string;
    productTransferSigningKeyId?: string;
    productTransferTrustedKeys?: string;
    productTransferDownloads?: MarketplaceProductTransferDownloadRegistry;
    installationSchedulerStatus?: () => (
      import("../../marketplace/installation/marketplace_installation_reconciliation_scheduler.js")
        .MarketplaceInstallationReconciliationSchedulerStatus & { started: boolean }
    ) | undefined;
    foundryProductStatusReporter?: MarketplaceFoundryProductStatusReporter;
    connectedHubClient?: MarketplaceConnectedHubClient;
    connectedHubSecrets?: PlatformSecretStore;
  } = {},
  tenantLocked = false
): PlatformMarketplaceService {
  const productTransferDownloads = context.productTransferDownloads
    ?? createMarketplaceProductTransferDownloadRegistry();
  const scopedFilters = <T extends PlatformTenantScope>(filters: T): T & PlatformTenantScope => (
    tenantLocked ? { ...filters, ...context.tenant } : { ...context.tenant, ...filters }
  ) as T & PlatformTenantScope;
  const connectedHubDependencies = (filters: PlatformTenantScope = {}) => ({
    namespace: persistenceNamespace(storage.namespace),
    tenant: scopedFilters(filters),
    persistence,
    secrets: context.connectedHubSecrets,
    client: context.connectedHubClient,
  });
  const installationDraftDependencies = (filters: PlatformTenantScope = {}) => ({
    namespace: persistenceNamespace(storage.namespace),
    tenant: scopedFilters(filters),
    persistence,
  });
  const effectiveCatalog = async (
    filters: PlatformTenantScope & { projectId?: string; viewerGroupIds?: string[] } = {}
  ): Promise<MarketplaceCatalogSeed> => {
    const catalogScope = scopedFilters(filters);
    const {
      projectId: _targetProjectId,
      viewerGroupIds = [],
      ...tenantCatalogScope
    } = catalogScope;
    const projectedPublished = await readMarketplaceCatalogProjection(
      persistence,
      persistenceNamespace(storage.namespace),
      tenantCatalogScope
    );
    const publishedSource = projectedPublished ?? (context.foundryConfig?.listPublishedDrafts
      ? await listMarketplacePublishedHistory(context.foundryConfig, {
          kind: "workspace",
          payloadKeys: MARKETPLACE_PUBLISHED_PAYLOAD_KEYS,
          ...tenantCatalogScope
        })
      : []);
    const published = await hydrateMarketplacePublishedProductPackages(
      publishedSource,
      createPlatformBlobStore(appRoot, storage),
      tenantCatalogScope
    );
    const versions = marketplaceProductVersions(
      catalog.products,
      published,
      catalog.productVersions ?? []
    );
    const productLifecyclePolicies = mergeMarketplacePolicies(
      catalog.productLifecyclePolicies ?? [],
      marketplaceProductLifecyclePoliciesFromPublishedHistory(published),
      (policy) => policy.productId
    );
    const remoteStorePolicies = mergeMarketplacePolicies(
      catalog.remoteStorePolicies ?? [],
      marketplaceRemoteStorePoliciesFromPublishedHistory(published),
      (policy) => policy.storeId
    );
    const remoteAccess = marketplaceCatalogForRemoteStoreAccess(
      marketplaceStoresFromPublishedHistory(catalog.stores, published),
      latestMarketplaceProducts(versions),
      versions,
      remoteStorePolicies,
      viewerGroupIds
    );
    const visibleProducts = marketplaceProductsWithEffectiveStoreTags(activeMarketplaceProducts(
      remoteAccess.products,
      productLifecyclePolicies
    ), remoteAccess.stores);
    const linkedStoreIdsByStore = marketplaceLinkedStoreIdsByStore(remoteAccess.stores);
    const linkedProducts = marketplaceProductsWithDependencyLinks(
      visibleProducts,
      visibleProducts,
      { linkedStoreIdsByStore },
    );
    return {
      ...catalog,
      stores: remoteAccess.stores,
      products: linkedProducts,
      productVersions: remoteAccess.versions.map((version) => ({
        ...version,
        product: marketplaceProductsWithDependencyLinks(
          [version.product],
          linkedProducts,
          { linkedStoreIdsByStore },
        )[0]!
      })),
      autoUpgradePolicies: mergeMarketplacePolicies(
        catalog.autoUpgradePolicies ?? [],
        marketplaceAutoUpgradePoliciesFromPublishedHistory(published),
        (policy) => [
          policy.projectId,
          policy.productId,
          policy.installationId ?? "legacy-project-product-policy"
        ].join("\u0000")
      ),
      productLifecyclePolicies,
      remoteStorePolicies
    };
  };
  const authoringPreview = async (
    body: Parameters<PlatformMarketplaceService["previewProduct"]>[0],
    filters: Parameters<PlatformMarketplaceService["previewProduct"]>[1] = {},
    projectAccess: Parameters<PlatformMarketplaceService["previewProduct"]>[2] = undefined
  ) => {
    const projectId = filters.projectId;
    const scope = scopedFilters(filters);
    const authorizedScope = projectAccess ? { ...scope, ...projectAccess } : scope;
    const authoringCatalog = await effectiveCatalog(filters);
    const authoringStore = authoringCatalog.stores.find((store) =>
      store.storeId === body.storeId && store.kind === "local" && store.projectId === projectId
    );
    const records = context.workshop
      ? await context.workshop.listPublishedApps(authorizedScope)
      : [];
    const actions = context.actionRegistryForScope
      ? await context.actionRegistryForScope(authorizedScope)
      : context.actions?.();
    const ontology = context.ontologyRegistryForScope
      ? await context.ontologyRegistryForScope(authorizedScope)
      : context.ontology?.();
    const sourceFolderTracking = body.sourceFolderTracking;
    const folderTracking = sourceFolderTracking?.mode === "tracked" || sourceFolderTracking?.mode === "strict";
    const hasModelResources = folderTracking || (body.resourceManifest?.resources.some((resource) =>
      resource.kind === "model"
    ) ?? false);
    const hasAgentResources = folderTracking || (body.resourceManifest?.resources.some((resource) =>
      resource.kind === "agent" || resource.kind === "chatbot"
    ) ?? false);
    const modelResources = hasModelResources && context.modelResources
      ? await context.modelResources.registry(authorizedScope)
      : undefined;
    const agentRecords = hasAgentResources && context.agents
      ? (await context.agents.list(500, authorizedScope)).items
      : undefined;
    const dataConnectionRegistry = context.dataConnection
      ? await context.dataConnection.registry(authorizedScope)
      : undefined;
    const simulationScenarios = context.simulation
      ? (await context.simulation.listScenarios(500, authorizedScope)).scenarios
      : undefined;
    const codeProvider = context.code?.forTenant(authorizedScope).repositories;
    const codeTemplates = codeProvider
      ? await codeProvider.listRepositoryTemplates()
      : undefined;
    const codeRepositories = codeProvider
      ? (await codeProvider.listRepositories()).filter((repository) =>
          repository.status !== "archived"
          && (repository.projectId ?? repository.projectContext?.projectId) === projectId
        )
      : [];
    const projectFileOptions = context.projectResources && projectId
      ? await marketplaceProjectFileAuthoringOptions(
          context.projectResources,
          projectId,
          scope,
          projectAccess,
        )
      : undefined;
    const vertexGraphPackages = projectId
      ? await marketplaceVertexGraphAuthoringPackages(
          context.vertexProjects,
          context.vertexObjects,
          projectId,
          scope,
          projectAccess
        )
      : [];
    const developerApplicationOptions = context.developerApplications && projectId
      ? await marketplaceDeveloperApplicationAuthoringOptions(
          context.developerApplications,
          projectId,
          authorizedScope,
        )
      : undefined;
    const authoringApplications = marketplaceProductAuthoringOptions(records);
    const resourceOptions = marketplaceProductResourceOutputOptions(
      actions,
      ontology,
      modelResources,
      agentRecords,
      dataConnectionRegistry,
      simulationScenarios,
      codeTemplates,
      projectFileOptions?.mediaPackages,
      projectFileOptions?.documentPackages,
      vertexGraphPackages,
      codeRepositories,
    );
    const sourceFolders = context.projectResources && projectId
      ? await marketplaceProductSourceFolderOptions(
          context.projectResources,
          projectId,
          scope,
          projectAccess,
        )
      : [];
    const authoringOptions = {
      applications: authoringApplications,
      ...resourceOptions,
      ...(developerApplicationOptions ? { developerApplications: developerApplicationOptions } : {}),
      sourceFolders,
      stores: authoringCatalog.stores.map((store) => ({
        ...store,
        productCount: store.productCount ?? authoringCatalog.products.filter((product) =>
          product.storeId === store.storeId
        ).length,
      })),
    };
    let resolvedBody = body;
    const folderTrackingIssues: string[] = [];
    if (folderTracking) {
      if (!context.projectResources || !projectId) {
        throw new MarketplaceError("Strict folder tracking requires the project resource service.", 503);
      }
      const resolution = await resolveMarketplaceProductSourceFolder(
        context.projectResources,
        projectId,
        sourceFolderTracking?.folderId,
        sourceFolderTracking?.ignoredFolderIds ?? [],
        scope,
        projectAccess,
      );
      resolvedBody = applyMarketplaceFolderDiscovery(body, resolution, authoringOptions);
      folderTrackingIssues.push(...resolution.unresolvedResources.map((resource) =>
        `Source-folder resource '${resource.name}' (${resource.resourceType}:${resource.resourceId}) cannot be packaged by Marketplace.`
      ));
    }
    const selectedSourceRepositories = new Set(resolvedBody.codeTemplates ?? []);
    const codeSourcePackages = codeProvider
      ? await marketplaceCodeSourcePackagesForRepositories(
          codeProvider,
          codeRepositories.filter((repository) => selectedSourceRepositories.has(repository.repoId)),
        )
      : [];
    const configuredCodeSourcePackages = codeSourcePackages.map((packaged) => ({
      ...packaged,
      ...(resolvedBody.codeSourceTemplating?.enabled && packaged.source
        ? {
            source: {
              ...packaged.source,
              templating: {
                enabled: true as const,
                parameters: { ...resolvedBody.codeSourceTemplating.parameters },
              },
            },
          }
        : {}),
    }));
    const projectFilePackages = context.projectResources && projectId
      ? await marketplaceProjectFileAuthoringPackages(context.projectResources, projectId, scope, {
          mediaIds: [
            ...(resolvedBody.media ?? []),
            ...(resolvedBody.mediaPackages ?? []).map((packaged) => packaged.mediaId),
          ],
          documentIds: [
            ...(resolvedBody.documents ?? []),
            ...(resolvedBody.documentPackages ?? []).map((packaged) => packaged.documentId),
          ],
        }, projectAccess)
      : undefined;
    const developerApplicationPackages = await marketplaceDeveloperApplicationPackages(
      resolvedBody.developerApplicationIds ?? [],
      resolvedBody.developerApplicationPackages ?? [],
      context.developerApplications,
      projectId,
      authorizedScope,
    );
    const preview = previewMarketplaceProduct(
      {
        ...resolvedBody,
        developerApplicationPackages,
        inputs: [
          ...(resolvedBody.inputs ?? []),
          ...Object.entries(resolvedBody.codeSourceTemplating?.parameters ?? {}).flatMap(([parameter, inputId], index, entries) =>
            (resolvedBody.inputs ?? []).some((input) => input.id === inputId)
              || entries.findIndex(([, candidateInputId]) => candidateInputId === inputId) !== index
              ? []
              : [{
                  id: inputId,
                  label: parameter.replaceAll("_", " "),
                  type: "string" as const,
                  required: true,
                  description: `Value for source code template parameter {{${parameter}}}.`
                }]
          )
        ],
        codeTemplatePackages: [
          ...(resolvedBody.codeTemplatePackages ?? []),
          ...configuredCodeSourcePackages.filter((packaged) =>
            !(resolvedBody.codeTemplatePackages ?? []).some((existing) => existing.templateId === packaged.templateId)
          )
        ]
      },
      records,
      actions,
      ontology,
      modelResources,
      agentRecords,
      dataConnectionRegistry,
      simulationScenarios,
      codeTemplates,
      projectFilePackages?.mediaPackages,
      projectFilePackages?.documentPackages,
      vertexGraphPackages,
      authoringStore,
      folderTrackingIssues,
    );
    const linkedStoreIdsByStore = marketplaceLinkedStoreIdsByStore(authoringCatalog.stores);
    const linkedProduct = marketplaceProductsWithDependencyLinks(
      [preview.product],
      authoringCatalog.products,
      { linkedStoreIdsByStore },
    )[0]!;
    const linkedProductIssues: string[] = [];
    if ((authoringCatalog.productVersions ?? []).some((version) =>
      version.productId === linkedProduct.productId
      && version.version === linkedProduct.version
    )) {
      linkedProductIssues.push(
        `Marketplace product version ${linkedProduct.productId}@${linkedProduct.version} already exists.`,
      );
    }
    if (preview.validation.ok) {
      try {
        validateMarketplaceProductPackage(linkedProduct);
      } catch (error) {
        linkedProductIssues.push(error instanceof Error ? error.message : String(error));
      }
    }
    return {
      ...preview,
      product: linkedProduct,
      validation: linkedProductIssues.length
        ? {
            ...preview.validation,
            ok: false,
            issues: [...preview.validation.issues, ...linkedProductIssues],
          }
        : preview.validation,
    };
  };
  const productDraftGroupPreview = async (
    body: Parameters<NonNullable<PlatformMarketplaceService["previewProductDraftGroup"]>>[0],
    filters: Parameters<NonNullable<PlatformMarketplaceService["previewProductDraftGroup"]>>[1] = {},
    projectAccess: Parameters<NonNullable<PlatformMarketplaceService["previewProductDraftGroup"]>>[2] = undefined,
  ) => {
    const projectId = filters.projectId?.trim();
    if (!projectId) throw new MarketplaceError("Marketplace product draft group requires projectId.");
    const groupId = marketplaceProductDraftGroupId(body.groupId);
    const groupCatalog = await effectiveCatalog(filters);
    const store = groupCatalog.stores.find((candidate) => candidate.storeId === body.storeId);
    if (!store || store.kind !== "local" || store.projectId !== projectId) {
      throw new MarketplaceError(
        "Marketplace product draft groups require the owning local store project.",
        store ? 403 : 404,
      );
    }
    return previewMarketplaceProductDraftGroup(
      { ...body, groupId },
      {
        projectId,
        catalog: groupCatalog,
        previewProduct: (product) => authoringPreview(product, filters, projectAccess),
      },
    );
  };
  const uninstallPreview = async (
    installationId: string,
    filters: PlatformTenantScope & { projectId?: string } = {},
    projectAccess?: Parameters<NonNullable<PlatformMarketplaceService["previewUninstall"]>>[2]
  ): Promise<MarketplaceUninstallPreviewResponse> => {
    marketplaceProjectAccess({ projectAccess });
    if (!context.foundryConfig) {
      throw new MarketplaceError("Foundry Config is required for Marketplace uninstall", 503);
    }
    const projectId = filters.projectId?.trim();
    if (!projectId) {
      throw new MarketplaceError("Marketplace uninstall preview requires projectId");
    }
    const scope = scopedFilters(filters);
    const [installation, installations] = await Promise.all([
      getMarketplaceInstallationById(installationId, storage, persistence, scope),
      listMarketplaceInstallationDependencyState(storage, persistence, {
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
        ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
      })
    ]);
    if (!installation) {
      throw new MarketplaceError("Marketplace installation was not found in project scope", 404);
    }
    if (installation.projectId !== projectId) {
      throw new MarketplaceError("Marketplace uninstall project scope mismatch", 403);
    }
    if (installation.status !== "installed" && installation.status !== "superseded") {
      throw new MarketplaceError("Only an installed Marketplace product or a superseded Marketplace product can be uninstalled", 409);
    }
    const ownershipDrafts = await Promise.all(
      installation.generatedDraftIds.map((draftId) =>
        context.foundryConfig!.getDraft(draftId, scope)
      )
    );
    const catalog = await effectiveCatalog(filters);
    const product = catalog.productVersions?.find((candidate) =>
      candidate.productId === installation.productId
      && candidate.version === installation.version
    )?.product ?? catalog.products.find((candidate) =>
      candidate.productId === installation.productId
      && candidate.version === installation.version
    ) ?? installation.productSnapshot;
    const catalogProducts = [
      ...(catalog.productVersions ?? []).map((version) => version.product),
      ...catalog.products
    ];
    const dependencyBlockers = product
      ? marketplaceUninstallDependencyBlockers(
          installation,
          product,
          installations,
          catalogProducts
        )
      : [];
    return {
      installationId: installation.installationId,
      productId: installation.productId,
      productName: installation.productName,
      version: installation.version,
      projectId: installation.projectId,
      resources: marketplaceOwnedUninstallResources(
        installation,
        ownershipDrafts,
        product
      ),
      ...(dependencyBlockers.length ? { dependencyBlockers } : {}),
      confirmationPhrase: "delete installation",
      irreversible: true
    };
  };
  const attachUninstallJobs = async (
    installations: Awaited<ReturnType<typeof listMarketplaceInstallations>>,
    filters: PlatformTenantScope
  ) => {
    if (!persistence || !installations.length) return installations;
    const jobs = await listMarketplaceUninstallJobs(
      persistence,
      persistenceNamespace(storage.namespace),
      scopedFilters(filters)
    );
    const byInstallationId = new Map(
      jobs.map((job) => [job.installationId, job])
    );
    return installations.map((installation) => {
      const uninstall = byInstallationId.get(installation.installationId);
      return uninstall ? { ...installation, uninstall } : installation;
    });
  };
  const service: PlatformMarketplaceService = {
    forTenant: (tenant) => createMarketplaceService(appRoot, catalog, storage, persistence, {
      ...context,
      productTransferDownloads,
      tenant: { ...context.tenant, ...tenant },
      ...(context.foundryConfig
        ? { foundryConfig: context.foundryConfig.forTenant(tenant) }
        : {})
    }, true),
    catalog: async (filters = {}, options: MarketplaceCatalogOptions = {}) => {
      const result = await getMarketplaceCatalog(
        appRoot,
        await effectiveCatalog(filters),
        storage,
        persistence,
        scopedFilters(filters),
        options
      );
      return {
        ...result,
        installations: await attachUninstallJobs(
          result.installations,
          filters
        )
      };
    },
    stores: async (filters = {}) => (await getMarketplaceCatalog(
      appRoot,
      await effectiveCatalog(filters),
      storage,
      persistence,
      scopedFilters(filters),
      { includeInstallations: false }
    )).stores,
    products: async (storeId, filters = {}) => {
      const marketplaceCatalog = await getMarketplaceCatalog(
        appRoot,
        await effectiveCatalog(filters),
        storage,
        persistence,
        scopedFilters(filters),
        { includeInstallations: false }
      );
      return storeId
        ? marketplaceCatalog.products.filter((product) => product.storeId === storeId)
        : marketplaceCatalog.products;
    },
    product: async (productId, filters = {}) => getMarketplaceProduct(
      productId,
      await effectiveCatalog(filters)
    ),
    previewUninstall: uninstallPreview,
    remoteStoreGovernance: async (filters = {}) => {
      const governanceScope = scopedFilters(filters);
      const projectedPublished = await readMarketplaceCatalogProjection(
        persistence,
        persistenceNamespace(storage.namespace),
        governanceScope
      );
      const published = projectedPublished ?? (context.foundryConfig?.listPublishedDrafts
        ? await listMarketplacePublishedHistory(context.foundryConfig, {
            kind: "workspace",
            payloadKeys: MARKETPLACE_PUBLISHED_PAYLOAD_KEYS,
            ...governanceScope
          })
        : []);
      const stores = marketplaceStoresFromPublishedHistory(catalog.stores, published)
        .filter((store) => store.kind === "remote" && Boolean(store.remote));
      const products = latestMarketplaceProducts(
        marketplaceProductVersions(
          catalog.products,
          published,
          catalog.productVersions ?? []
        )
      );
      const policyByStore = new Map(
        mergeMarketplacePolicies(
          catalog.remoteStorePolicies ?? [],
          marketplaceRemoteStorePoliciesFromPublishedHistory(published),
          (policy) => policy.storeId
        )
          .map((policy) => [policy.storeId, policy])
      );
      return {
        stores: stores
          .map((store) => {
            const policy = policyByStore.get(store.storeId);
            return {
              store: {
                ...store,
                productCount: products.filter((product) => product.storeId === store.storeId).length
              },
              ...(policy ? { policy } : {}),
              effectiveEnabled: policy?.enabled !== false,
              effectiveAudience: policy?.allowedGroupIds.length
                ? "selected-groups" as const
                : "all-groups" as const
            };
          })
          .sort((left, right) => left.store.name.localeCompare(right.store.name)),
        ...(governanceScope.organizationId
          ? { organizationId: governanceScope.organizationId }
          : {})
      };
    },
    createStoreDraft: async (body, filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace store authoring", 503);
      }
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace store draft requires projectId");
      const actor = body.createdBy?.trim();
      if (!actor) throw new MarketplaceError("Marketplace store draft requires verified actor", 401);
      const storeId = body.storeId?.trim() ?? "";
      const name = body.name?.trim() ?? "";
      const description = body.description?.trim() ?? "";
      if (!/^[a-z0-9][a-z0-9-]{2,63}$/u.test(storeId)) {
        throw new MarketplaceError(
          "Marketplace store ID must use 3-64 lowercase letters, numbers, or hyphens"
        );
      }
      if (!name) throw new MarketplaceError("Marketplace store name is required");
      if (!description) throw new MarketplaceError("Marketplace store description is required");
      const currentCatalog = await effectiveCatalog(filters);
      if (currentCatalog.stores.some((store) => store.storeId === storeId)) {
        throw new MarketplaceError("Marketplace store ID already exists", 409);
      }
      const store = marketplaceStoreWithSettings({
        storeId,
        projectId,
        name,
        description,
        kind: "local" as const,
        owner: actor,
        tags: [...new Set((body.tags ?? []).map((tag) => tag.trim()).filter(Boolean))],
        updatedAt: new Date().toISOString()
      }, body);
      const result = await context.foundryConfig.createDraft({
        kind: "workspace",
        title: `Marketplace store: ${name}`,
        createdBy: actor,
        projectId,
        payload: { marketplaceStore: store },
        notes: [
          "Governed local Marketplace store definition.",
          "Publish this Foundry Config draft to make the store available."
        ]
      });
      return { store, draft: result.draft };
    },
    createStoreSettingsDraft: async (storeId, body, filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace store settings", 503);
      }
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace store settings require projectId");
      const actor = body.createdBy?.trim();
      if (!actor) throw new MarketplaceError("Marketplace store settings require verified actor", 401);
      const currentCatalog = await effectiveCatalog(filters);
      const existing = currentCatalog.stores.find((store) => store.storeId === storeId);
      if (!existing) throw new MarketplaceError("Marketplace store was not found", 404);
      if (existing.kind !== "local") {
        throw new MarketplaceError("Remote Marketplace store settings cannot be edited", 422);
      }
      if (existing.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace store settings require write access through the store project",
          403
        );
      }
      const store = marketplaceStoreWithSettings(
        existing,
        body,
        currentCatalog.stores,
        currentCatalog.products,
      );
      const result = await context.foundryConfig.createDraft({
        kind: "workspace",
        title: `Marketplace store settings: ${store.name}`,
        createdBy: actor,
        projectId,
        payload: { marketplaceStore: store },
        notes: [
          "Governed local Marketplace store settings.",
          "Deleting categories or tags is permanent after publication and removes them from the effective product catalog.",
          "Separate product-version approval is enforced at the Foundry Config publication boundary."
        ]
      });
      return { store, draft: result.draft };
    },
    createRemoteStorePolicyDraft: async (storeId, body, filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for remote Marketplace store policy", 503);
      }
      const actor = body.createdBy?.trim();
      if (!actor) {
        throw new MarketplaceError("Remote Marketplace store policy requires verified actor", 401);
      }
      const store = catalog.stores.find((candidate) => candidate.storeId === storeId);
      if (!store || store.kind !== "remote" || !store.remote) {
        throw new MarketplaceError("Remote Marketplace store was not found", 404);
      }
      const allowedGroupIds = [...new Set(
        (body.allowedGroupIds ?? []).map((groupId) => groupId.trim()).filter(Boolean)
      )];
      const policy = {
        storeId,
        enabled: body.enabled !== false,
        allowedGroupIds,
        ...(filters.organizationId ? { organizationId: filters.organizationId } : {}),
        updatedAt: new Date().toISOString(),
        updatedBy: actor
      };
      const result = await context.foundryConfig.createDraft({
        kind: "workspace",
        title: `Remote Marketplace store policy: ${store.name}`,
        createdBy: actor,
        payload: { marketplaceRemoteStorePolicy: policy },
        notes: [
          "Organization-scoped remote Marketplace store visibility policy.",
          "Publishing controls storefront visibility; remote stores cannot be created or edited locally."
        ]
      });
      return { policy, draft: result.draft };
    },
    authoringOptions: async (filters = {}, projectAccess) => {
      const projectId = filters.projectId;
      const authoredCatalog = await effectiveCatalog(filters);
      const scope = scopedFilters(filters);
      const authorizedScope = projectAccess ? { ...scope, ...projectAccess } : scope;
      const actions = context.actionRegistryForScope
        ? await context.actionRegistryForScope(authorizedScope)
        : context.actions?.();
      const ontology = context.ontologyRegistryForScope
        ? await context.ontologyRegistryForScope(authorizedScope)
        : context.ontology?.();
      const modelResources = context.modelResources
        ? await context.modelResources.registry(authorizedScope)
        : undefined;
      const agentRecords = context.agents
        ? (await context.agents.list(500, authorizedScope)).items
        : undefined;
      const dataConnectionRegistry = context.dataConnection
        ? await context.dataConnection.registry(authorizedScope)
        : undefined;
      const simulationScenarios = context.simulation
        ? (await context.simulation.listScenarios(500, authorizedScope)).scenarios
        : undefined;
      const codeProvider = context.code?.forTenant(authorizedScope).repositories;
      const codeTemplates = codeProvider
        ? await codeProvider.listRepositoryTemplates()
        : undefined;
      const codeRepositories = codeProvider
        ? (await codeProvider.listRepositories()).filter((repository) =>
            repository.status !== "archived"
            && (repository.projectId ?? repository.projectContext?.projectId) === projectId
          )
        : undefined;
      const projectFileOptions = context.projectResources && projectId
        ? await marketplaceProjectFileAuthoringOptions(context.projectResources, projectId, scope, projectAccess)
        : undefined;
      const vertexGraphPackages = projectId
        ? await marketplaceVertexGraphAuthoringPackages(
            context.vertexProjects,
            context.vertexObjects,
            projectId,
            scope,
            projectAccess
          )
        : [];
      const developerApplications = context.developerApplications && projectId
        ? await marketplaceDeveloperApplicationAuthoringOptions(
            context.developerApplications,
            projectId,
            authorizedScope
          )
        : undefined;
      const sourceFolders = context.projectResources && projectId
        ? await marketplaceProductSourceFolderOptions(
            context.projectResources,
            projectId,
            scope,
            projectAccess,
          )
        : [];
      return {
        stores: authoredCatalog.stores.filter((store) =>
          store.kind === "local" && Boolean(projectId) && store.projectId === projectId
        ).map((store) => ({
          ...store,
          productCount: authoredCatalog.products.filter((product) =>
            product.storeId === store.storeId
          ).length
        })),
        applications: context.workshop
        ? marketplaceProductAuthoringOptions(
            await context.workshop.listPublishedApps(authorizedScope)
          )
        : [],
        ...marketplaceProductResourceOutputOptions(
          actions,
          ontology,
          modelResources,
          agentRecords,
          dataConnectionRegistry,
          simulationScenarios,
          codeTemplates,
          projectFileOptions?.mediaPackages,
          projectFileOptions?.documentPackages,
          vertexGraphPackages,
          codeRepositories
        ),
        ...(developerApplications ? { developerApplications } : {}),
        sourceFolders,
      };
    },
    previewProduct: authoringPreview,
    createProductDraft: async (body, filters = {}, projectAccess) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace product authoring", 503);
      }
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace product draft requires projectId");
      const authoredCatalog = await effectiveCatalog(filters);
      const store = authoredCatalog.stores.find((item) => item.storeId === body.storeId);
      if (!store) throw new MarketplaceError("Marketplace authoring store was not found", 404);
      if (store.kind !== "local") {
        throw new MarketplaceError("Marketplace products cannot be authored into a remote store", 422);
      }
      if (store.projectId && store.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace product authoring requires write access through the store project",
          403
        );
      }
      const preview = await authoringPreview(body, filters, projectAccess);
      if (!preview.validation.ok) {
        throw new MarketplaceError(
          `Marketplace product validation failed: ${preview.validation.issues.join(" ")}`
        );
      }
      const externalized = await externalizeMarketplaceProductPackage(
        preview.product,
        createPlatformBlobStore(appRoot, storage),
        scopedFilters(filters)
      );
      const draft = await context.foundryConfig.createDraft({
        kind: "workspace",
        title: `Marketplace product: ${preview.product.name}`,
        createdBy: body.createdBy,
        projectId,
        payload: {
          marketplaceProduct: externalized.descriptor,
          marketplaceProductPublicationPolicy: marketplaceProductPublicationPolicy(store),
          ...(externalized.packageReference
            ? { marketplaceProductPackageRef: externalized.packageReference }
            : {}),
          marketplaceDependencies: preview.dependencies
        },
        notes: [
          "Created from the Marketplace Workshop dependency panel.",
          "Publish this Foundry Config draft before the product is available for installation."
        ]
      });
      return { ...preview, draft: draft.draft };
    },
    previewProductDraftGroup: productDraftGroupPreview,
    createProductDraftGroup: async (body, filters = {}, projectAccess) => {
      if (!context.foundryConfig?.createDrafts) {
        throw new MarketplaceError(
          "Foundry Config batch draft persistence is required for Marketplace product draft groups.",
          503,
        );
      }
      const projectId = filters.projectId?.trim();
      if (!projectId) throw new MarketplaceError("Marketplace product draft group requires projectId.");
      const actor = body.createdBy?.trim();
      if (!actor) throw new MarketplaceError("Marketplace product draft group requires an authenticated author.");
      const groupId = marketplaceProductDraftGroupId(body.groupId);
      const existing = await context.foundryConfig.listDrafts({
        limit: 100,
        kind: "workspace",
        projectId,
        resourceId: groupId,
        resourceType: MARKETPLACE_PRODUCT_DRAFT_GROUP_RESOURCE_TYPE,
        ...scopedFilters(filters),
      });
      if (existing.length) {
        throw new MarketplaceError(`Marketplace product draft group '${groupId}' already exists.`, 409);
      }
      const preview = await productDraftGroupPreview({ ...body, groupId }, filters, projectAccess);
      if (!preview.group.validation.ok) {
        throw new MarketplaceError(
          `Marketplace product draft group validation failed: ${preview.group.validation.issues.join(" ")}`,
        );
      }
      const groupCatalog = await effectiveCatalog(filters);
      const store = groupCatalog.stores.find((candidate) => candidate.storeId === preview.group.storeId);
      if (!store || store.kind !== "local") {
        throw new MarketplaceError("Marketplace product draft group store was not found.", 404);
      }
      const blobStore = createPlatformBlobStore(appRoot, storage);
      const externalizedProducts = new Map(await Promise.all(preview.products.map(async (productPreview) => [
        productPreview.product.productId,
        await externalizeMarketplaceProductPackage(
          productPreview.product,
          blobStore,
          scopedFilters(filters),
        ),
      ] as const)));
      const requests = marketplaceProductDraftGroupDraftRequests(
        preview,
        externalizedProducts,
        marketplaceProductPublicationPolicy(store),
        actor,
      );
      const result = await context.foundryConfig.createDrafts(requests);
      const group = marketplaceProductDraftGroupFromDrafts(result.drafts, groupId);
      if (!group) {
        throw new MarketplaceError("Marketplace product draft group persistence returned no group.", 500);
      }
      return { ...preview, group, drafts: result.drafts };
    },
    productDraftGroups: async (filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace product draft groups.", 503);
      }
      const projectId = filters.projectId?.trim();
      if (!projectId) throw new MarketplaceError("Marketplace product draft groups require projectId.");
      const drafts = await context.foundryConfig.listDrafts({
        limit: MARKETPLACE_PRODUCT_DRAFT_GROUP_LIST_LIMIT,
        kind: "workspace",
        projectId,
        resourceType: MARKETPLACE_PRODUCT_DRAFT_GROUP_RESOURCE_TYPE,
        ...scopedFilters(filters),
      });
      return {
        groups: marketplaceProductDraftGroupsFromDrafts(drafts),
        truncated: drafts.length >= MARKETPLACE_PRODUCT_DRAFT_GROUP_LIST_LIMIT,
      };
    },
    productDraftGroup: async (groupId, filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace product draft groups.", 503);
      }
      const projectId = filters.projectId?.trim();
      if (!projectId) throw new MarketplaceError("Marketplace product draft group requires projectId.");
      const normalizedGroupId = marketplaceProductDraftGroupId(groupId);
      const drafts = await context.foundryConfig.listDrafts({
        limit: 100,
        kind: "workspace",
        projectId,
        resourceId: normalizedGroupId,
        resourceType: MARKETPLACE_PRODUCT_DRAFT_GROUP_RESOURCE_TYPE,
        ...scopedFilters(filters),
      });
      const group = marketplaceProductDraftGroupFromDrafts(drafts, normalizedGroupId);
      if (!group) throw new MarketplaceError("Marketplace product draft group was not found.", 404);
      return group;
    },
    publishProductDraftGroup: async (groupId, body, filters = {}, projectAccess) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace product draft group publication.", 503);
      }
      const projectId = filters.projectId?.trim();
      if (!projectId) throw new MarketplaceError("Marketplace product draft group publication requires projectId.");
      const actor = body.actor?.trim();
      if (!actor) throw new MarketplaceError("Marketplace product draft group publication requires an authenticated actor.");
      const normalizedGroupId = marketplaceProductDraftGroupId(groupId);
      const draftFilters = {
        ...scopedFilters(filters),
        ...(projectAccess ?? {}),
      };
      const drafts = await context.foundryConfig.listDrafts({
        limit: 100,
        kind: "workspace",
        projectId,
        resourceId: normalizedGroupId,
        resourceType: MARKETPLACE_PRODUCT_DRAFT_GROUP_RESOURCE_TYPE,
        ...scopedFilters(filters),
      });
      return publishMarketplaceProductDraftGroup(
        drafts,
        actor,
        body,
        async (draftId, transition) => (
          await context.foundryConfig!.publishDraft(draftId, transition, draftFilters)
        ).draft,
      );
    },
    exportProduct: async (productId, version, filters = {}) => {
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace product export requires projectId");
      const transferCatalog = await effectiveCatalog(filters);
      const productVersion = transferCatalog.productVersions?.find((candidate) =>
        candidate.productId === productId && candidate.version === version
      );
      if (!productVersion) throw new MarketplaceError("Marketplace product version was not found", 404);
      const store = transferCatalog.stores.find((candidate) =>
        candidate.storeId === productVersion.product.storeId
      );
      if (!store || store.kind !== "local" || store.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace products can be exported only through their owning local store project",
          403
        );
      }
      const signer = marketplaceProductTransferSigner(
        context.productTransferSigningKey,
        context.productTransferSigningKeyId,
        context.productTransferTrustedKeys
      );
      const exportedAt = new Date();
      return productTransferDownloads.issue({
        artifact: createMarketplaceProductTransferArtifact(
          productVersion,
          store,
          signer,
          scopedFilters(filters),
          exportedAt.toISOString()
        ),
        fileName: marketplaceProductTransferFileName(productVersion),
        scope: scopedFilters(filters),
      });
    },
    exportStoreContent: async (storeId, body, filters = {}) => {
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace store content export requires projectId");
      if (!Array.isArray(body.products) || !body.products.length || body.products.length > MARKETPLACE_STORE_CONTENT_TRANSFER_MAX_PRODUCTS) {
        throw new MarketplaceError(
          `Marketplace store content export requires between 1 and ${MARKETPLACE_STORE_CONTENT_TRANSFER_MAX_PRODUCTS} products.`,
          400
        );
      }
      const transferCatalog = await effectiveCatalog(filters);
      const store = transferCatalog.stores.find((candidate) => candidate.storeId === storeId);
      if (!store || store.kind !== "local" || store.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace store contents can be exported only through their owning local store project",
          403
        );
      }
      const coordinates = new Set<string>();
      const versions = body.products.map((selection) => {
        const productId = selection?.productId?.trim();
        const version = selection?.version?.trim();
        if (!productId || !version) {
          throw new MarketplaceError("Marketplace store content export product coordinates are invalid", 400);
        }
        const coordinate = `${productId}\u0000${version}`;
        if (coordinates.has(coordinate)) {
          throw new MarketplaceError("Marketplace store content export contains duplicate product versions", 409);
        }
        coordinates.add(coordinate);
        const productVersion = transferCatalog.productVersions?.find((candidate) =>
          candidate.productId === productId
          && candidate.version === version
          && candidate.product.storeId === store.storeId
        );
        if (!productVersion) {
          throw new MarketplaceError(`Marketplace product version ${productId}@${version} was not found in the source store`, 404);
        }
        return productVersion;
      });
      const signer = marketplaceProductTransferSigner(
        context.productTransferSigningKey,
        context.productTransferSigningKeyId,
        context.productTransferTrustedKeys
      );
      return productTransferDownloads.issue({
        artifact: createMarketplaceStoreContentTransferArtifact(
          versions,
          store,
          signer,
          scopedFilters(filters)
        ),
        fileName: marketplaceStoreContentTransferFileName(store),
        scope: scopedFilters(filters),
      });
    },
    downloadProductExport: async (token, filters = {}) => (
      productTransferDownloads.consume(token, scopedFilters(filters))
    ),
    previewProductImport: async (storeId, body, filters = {}) => {
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace product import requires projectId");
      const importCatalog = await effectiveCatalog(filters);
      const store = importCatalog.stores.find((candidate) => candidate.storeId === storeId);
      if (!store || store.kind !== "local" || store.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace products can be imported only through the target local store project",
          403
        );
      }
      return previewMarketplaceProductImport(
        body.artifact,
        store,
        marketplaceProductTransferSigner(
          context.productTransferSigningKey,
          context.productTransferSigningKeyId,
          context.productTransferTrustedKeys
        )
      );
    },
    createProductImportDraft: async (storeId, body, filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace product import", 503);
      }
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace product import requires projectId");
      const actor = body.createdBy?.trim();
      if (!actor) throw new MarketplaceError("Marketplace product import requires verified actor", 401);
      const importCatalog = await effectiveCatalog(filters);
      const store = importCatalog.stores.find((candidate) => candidate.storeId === storeId);
      if (!store || store.kind !== "local" || store.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace products can be imported only through the target local store project",
          403
        );
      }
      const preview = previewMarketplaceProductImport(
        body.artifact,
        store,
        marketplaceProductTransferSigner(
          context.productTransferSigningKey,
          context.productTransferSigningKeyId,
          context.productTransferTrustedKeys
        )
      );
      const externalized = await externalizeMarketplaceProductPackage(
        preview.product,
        createPlatformBlobStore(appRoot, storage),
        scopedFilters(filters)
      );
      const payload = marketplaceProductImportDraftPayload(
        body.artifact,
        preview,
        actor
      );
      payload.marketplaceProduct = {
        ...externalized.descriptor,
        transferProvenance: structuredClone(preview.source)
      };
      payload.marketplaceProductPublicationPolicy = marketplaceProductPublicationPolicy(store);
      if (externalized.packageReference) {
        payload.marketplaceProductPackageRef = externalized.packageReference;
      }
      const result = await context.foundryConfig.createDraft({
        kind: "workspace",
        title: `Imported Marketplace product: ${preview.product.name}`,
        createdBy: actor,
        projectId,
        payload,
        notes: [
          `Imported from Marketplace store ${preview.source.sourceStoreId}.`,
          "The signed source provenance and recall state are retained for publication review."
        ]
      });
      return { ...preview, draft: result.draft };
    },
    previewStoreContentImport: async (storeId, body, filters = {}) => {
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace store content import requires projectId");
      const importCatalog = await effectiveCatalog(filters);
      const store = importCatalog.stores.find((candidate) => candidate.storeId === storeId);
      if (!store || store.kind !== "local" || store.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace store contents can be imported only through the target local store project",
          403
        );
      }
      const preview = previewMarketplaceStoreContentImport(
        body.artifact,
        store,
        marketplaceProductTransferSigner(
          context.productTransferSigningKey,
          context.productTransferSigningKeyId,
          context.productTransferTrustedKeys
        )
      );
      for (const product of preview.products) {
        const collision = importCatalog.productVersions?.some((candidate) =>
          candidate.productId === product.product.productId
          && candidate.version === product.product.version
          && candidate.product.storeId === store.storeId
        );
        if (collision) {
          throw new MarketplaceError(
            `Marketplace product ${product.product.productId}@${product.product.version} already exists in the target store`,
            409
          );
        }
      }
      return preview;
    },
    createStoreContentImportDrafts: async (storeId, body, filters = {}) => {
      if (!context.foundryConfig?.createDrafts) {
        throw new MarketplaceError("Atomic Foundry Config batch drafts are required for Marketplace store content import", 503);
      }
      const actor = body.createdBy?.trim();
      if (!actor) throw new MarketplaceError("Marketplace store content import requires verified actor", 401);
      const preview = await service.previewStoreContentImport!(storeId, body, filters);
      const importCatalog = await effectiveCatalog(filters);
      const store = importCatalog.stores.find((candidate) => candidate.storeId === storeId)!;
      const blobStore = createPlatformBlobStore(appRoot, storage);
      const requests = [];
      for (let index = 0; index < preview.products.length; index += 1) {
        const productPreview = preview.products[index]!;
        const transferProduct = body.artifact.products[index]!;
        const externalized = await externalizeMarketplaceProductPackage(
          productPreview.product,
          blobStore,
          scopedFilters(filters)
        );
        const payload = marketplaceProductImportDraftPayload(
          transferProduct,
          productPreview,
          actor
        );
        payload.marketplaceProduct = {
          ...externalized.descriptor,
          transferProvenance: structuredClone(productPreview.source)
        };
        payload.marketplaceProductPublicationPolicy = marketplaceProductPublicationPolicy(store);
        if (externalized.packageReference) payload.marketplaceProductPackageRef = externalized.packageReference;
        requests.push({
          kind: "workspace" as const,
          title: `Imported Marketplace product: ${productPreview.product.name}`,
          createdBy: actor,
          projectId: filters.projectId,
          payload,
          notes: [
            `Imported as part of a signed ${preview.productCount}-product store content transfer from Marketplace store ${preview.sourceStoreId}.`,
            "The signed source provenance and recall state are retained for publication review."
          ]
        });
      }
      const result = await context.foundryConfig.createDrafts(requests);
      return { ...preview, drafts: result.drafts };
    },
    productTransferReadiness: async (filters = {}) => {
      const scope = scopedFilters(filters);
      return marketplaceProductTransferInfrastructureReadiness({
        persistence,
        namespace: persistenceNamespace(storage.namespace),
        tenant: scope,
        projectId: filters.projectId,
        foundryConfig: context.foundryConfig,
        blobStore: createPlatformBlobStore(appRoot, storage),
        productTransferSigningKey: context.productTransferSigningKey,
        productTransferSigningKeyId: context.productTransferSigningKeyId,
        productTransferTrustedKeys: context.productTransferTrustedKeys,
        catalogProbe: () => effectiveCatalog(filters),
        schedulerStatus: context.installationSchedulerStatus,
        foundryProductStatusReporterConfigured: Boolean(context.foundryProductStatusReporter),
        connectedHubSecrets: context.connectedHubSecrets,
        connectedHubClient: context.connectedHubClient,
        projects: context.projectResources,
        pipelineBuilds: context.pipelineBuilds,
      });
    },
    releaseReadiness: async (filters = {}) => {
      const scope = scopedFilters(filters);
      return marketplaceReleaseReadiness({
        persistence,
        namespace: persistenceNamespace(storage.namespace),
        tenant: scope,
        projectId: filters.projectId,
        foundryConfig: context.foundryConfig,
        blobStore: createPlatformBlobStore(appRoot, storage),
        productTransferSigningKey: context.productTransferSigningKey,
        productTransferSigningKeyId: context.productTransferSigningKeyId,
        productTransferTrustedKeys: context.productTransferTrustedKeys,
        catalogProbe: () => effectiveCatalog(filters),
        schedulerStatus: context.installationSchedulerStatus,
        foundryProductStatusReporterConfigured: Boolean(context.foundryProductStatusReporter),
        connectedHubSecrets: context.connectedHubSecrets,
        connectedHubClient: context.connectedHubClient,
        projects: context.projectResources,
        pipelineBuilds: context.pipelineBuilds,
      });
    },
    createVersionRecallDraft: async (productId, version, body, filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace version recall", 503);
      }
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace version recall requires projectId");
      const actor = body.createdBy?.trim();
      if (!actor) throw new MarketplaceError("Marketplace version recall requires verified actor", 401);
      const reason = body.reason?.trim();
      if (!reason) throw new MarketplaceError("Marketplace version recall requires a reason");
      const recallCatalog = await effectiveCatalog(filters);
      const productVersion = recallCatalog.productVersions?.find((item) =>
        item.productId === productId
        && item.version === version
        && item.status !== "recalled"
      );
      if (!productVersion) {
        throw new MarketplaceError("Marketplace product version was not found or is already recalled", 404);
      }
      const store = recallCatalog.stores.find((item) =>
        item.storeId === productVersion.product.storeId
      );
      if (!store) throw new MarketplaceError("Marketplace product store was not found", 404);
      if (store.kind !== "local") {
        throw new MarketplaceError("Remote Marketplace product versions cannot be recalled", 422);
      }
      if (store.projectId && store.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace version recall requires write access through the store project",
          403
        );
      }
      const policy = {
        productId,
        storeId: store.storeId,
        version,
        status: "recalled" as const,
        reason,
        requestedAt: new Date().toISOString(),
        requestedBy: actor
      };
      const result = await context.foundryConfig.createDraft({
        kind: "workspace",
        title: `Recall Marketplace product ${productVersion.product.name} ${version}`,
        createdBy: actor,
        projectId,
        payload: { marketplaceProductVersionPolicy: policy },
        notes: [
          "Governed Marketplace recall policy.",
          "Publish this Foundry Config draft to block new installs and upgrades to this version."
        ]
      });
      return { policy, draft: result.draft };
    },
    createProductDeprecationDraft: async (productId, body, filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace product deprecation", 503);
      }
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace product deprecation requires projectId");
      const actor = body.createdBy?.trim();
      if (!actor) {
        throw new MarketplaceError("Marketplace product deprecation requires verified actor", 401);
      }
      const reason = body.reason?.trim();
      if (!reason) throw new MarketplaceError("Marketplace product deprecation requires a reason");
      const currentCatalog = await effectiveCatalog(filters);
      if (currentCatalog.productLifecyclePolicies?.some((policy) =>
        policy.productId === productId && policy.status === "deprecated"
      )) {
        throw new MarketplaceError("Marketplace product is already deprecated", 409);
      }
      const product = currentCatalog.productVersions?.find((version) =>
        version.productId === productId
      )?.product;
      if (!product) throw new MarketplaceError("Marketplace product was not found", 404);
      const store = currentCatalog.stores.find((candidate) =>
        candidate.storeId === product.storeId
      );
      if (!store) throw new MarketplaceError("Marketplace product store was not found", 404);
      if (store.kind !== "local") {
        throw new MarketplaceError("Remote Marketplace products cannot be deprecated locally", 422);
      }
      if (store.projectId !== projectId) {
        throw new MarketplaceError(
          "Marketplace product deprecation requires write access through the store project",
          403
        );
      }
      const replacementProductId = body.replacementProductId?.trim();
      if (replacementProductId === productId) {
        throw new MarketplaceError("Marketplace replacement product must be different");
      }
      if (
        replacementProductId
        && !currentCatalog.products.some((candidate) =>
          candidate.productId === replacementProductId
        )
      ) {
        throw new MarketplaceError("Marketplace replacement product was not found", 404);
      }
      const policy = {
        productId,
        storeId: store.storeId,
        status: "deprecated" as const,
        reason,
        ...(replacementProductId ? { replacementProductId } : {}),
        requestedAt: new Date().toISOString(),
        requestedBy: actor
      };
      const result = await context.foundryConfig.createDraft({
        kind: "workspace",
        title: `Deprecate Marketplace product ${product.name}`,
        createdBy: actor,
        projectId,
        payload: { marketplaceProductLifecyclePolicy: policy },
        notes: [
          "Governed Marketplace product deprecation policy.",
          "Publishing hides this product from the storefront; it does not hard-delete versions or existing installations."
        ]
      });
      return { policy, draft: result.draft };
    },
    createAutoUpgradePolicyDraft: async (productId, body, filters = {}) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace auto-upgrade policy", 503);
      }
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace auto-upgrade policy requires projectId");
      const actor = body.createdBy?.trim();
      if (!actor) {
        throw new MarketplaceError("Marketplace auto-upgrade policy requires verified actor", 401);
      }
      const currentCatalog = await effectiveCatalog(filters);
      const versions = (currentCatalog.productVersions ?? []).filter((version) =>
        version.productId === productId && version.status === "available"
      );
      if (!versions.length) throw new MarketplaceError("Marketplace product was not found", 404);
      const installations = await listMarketplaceActiveInstallationsForProduct(
        productId,
        storage,
        persistence,
        scopedFilters(filters)
      );
      const installationId = body.installationId?.trim();
      if (!installationId) {
        throw new MarketplaceError(
          "Marketplace auto-upgrade policy requires installationId",
          400
        );
      }
      const installation = installations.find((candidate) =>
        candidate.installationId === installationId
        && candidate.status === "installed"
      );
      if (!installation) {
        throw new MarketplaceError(
          "Marketplace auto-upgrade policy requires the selected installed product in the target project",
          409
        );
      }
      const releaseChannel = marketplaceOfficialReleaseChannel(
        body.releaseChannel ?? "release",
      );
      if (!releaseChannel) {
        throw new MarketplaceError(
          "Marketplace installation release channel must be Release, Pre-Stable, or Stable",
          422,
        );
      }
      const maintenanceMode = body.maintenanceWindow?.mode ?? "scheduled";
      if (maintenanceMode !== "always_open" && maintenanceMode !== "scheduled") {
        throw new MarketplaceError("Marketplace maintenance window mode is invalid");
      }
      let maintenanceWindow: MarketplaceMaintenanceWindow;
      if (maintenanceMode === "always_open") {
        maintenanceWindow = { mode: "always_open" };
      } else {
        const day = body.maintenanceWindow?.day?.trim().toLowerCase() || "sunday";
        const startTime = body.maintenanceWindow?.startTime?.trim() || "02:00";
        const endTime = body.maintenanceWindow?.endTime?.trim() || "04:00";
        const timeZone = body.maintenanceWindow?.timeZone?.trim() || "UTC";
        if (!isMarketplaceMaintenanceDay(day)) {
          throw new MarketplaceError("Marketplace maintenance window day is invalid");
        }
        if (
          !validMarketplaceMaintenanceTime(startTime)
          || !validMarketplaceMaintenanceTime(endTime)
          || startTime === endTime
        ) {
          throw new MarketplaceError("Marketplace maintenance window times must be distinct HH:mm values");
        }
        try {
          new Intl.DateTimeFormat("en", { timeZone }).format();
        } catch {
          throw new MarketplaceError("Marketplace maintenance window time zone is invalid");
        }
        maintenanceWindow = {
          mode: "scheduled",
          day,
          startTime,
          endTime,
          timeZone
        };
      }
      const policy = {
        productId,
        projectId,
        installationId: installation.installationId,
        enabled: body.enabled === true,
        releaseChannel,
        maintenanceWindow,
        requestedAt: new Date().toISOString(),
        requestedBy: actor
      };
      const result = await context.foundryConfig.createDraft({
        kind: "workspace",
        title: `Marketplace auto-upgrade policy: ${versions[0]!.product.name}`,
        createdBy: actor,
        projectId,
        payload: { marketplaceAutoUpgradePolicy: policy },
        notes: [
          "Governed installation-scoped Marketplace auto-upgrade policy.",
          "Automatic upgrades remain disabled unless this published policy explicitly enables them."
        ]
      });
      return { policy, draft: result.draft };
    },
    createUninstallDraft: async (
      installationId,
      body,
      filters = {},
      ontologyAuthorization,
      projectAccess
    ) => {
      if (!context.foundryConfig) {
        throw new MarketplaceError("Foundry Config is required for Marketplace uninstall", 503);
      }
      if (!persistence) {
        throw new MarketplaceError("PostgreSQL persistence is required for Marketplace uninstall", 503);
      }
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace uninstall requires projectId");
      const actor = body.createdBy?.trim();
      if (!actor) throw new MarketplaceError("Marketplace uninstall requires verified actor", 401);
      requireMarketplaceInteractiveProjectAccess(actor, projectAccess, "uninstall");
      const reason = body.reason?.trim();
      if (!reason) throw new MarketplaceError("Marketplace uninstall requires a reason");
      if (body.confirmation?.trim().toLowerCase() !== "delete installation") {
        throw new MarketplaceError(
          "Marketplace uninstall confirmation must be 'delete installation'",
          400
        );
      }
      const scope = scopedFilters(filters);
      const installation = await getMarketplaceInstallationById(
        installationId,
        storage,
        persistence,
        scope
      );
      if (!installation) {
        throw new MarketplaceError("Marketplace installation was not found in project scope", 404);
      }
      if (installation.projectId !== projectId) {
        throw new MarketplaceError("Marketplace uninstall project scope mismatch", 403);
      }
      if (installation.status !== "installed" && installation.status !== "superseded") {
        throw new MarketplaceError("Only an installed Marketplace product or a superseded Marketplace product can be uninstalled", 409);
      }
      const preview = await uninstallPreview(installationId, filters, projectAccess);
      if (preview.dependencyBlockers?.length) {
        const downstream = preview.dependencyBlockers
          .map((blocker) => `${blocker.downstreamProductId} ${blocker.downstreamVersion}`)
          .join(", ");
        throw new MarketplaceError(
          `Marketplace uninstall is blocked by active downstream dependencies: ${downstream}.`,
          409
        );
      }
      const resources = preview.resources;
      const authorizationCheckedAt = new Date().toISOString();
      const ontologyEditAuthorization = requireMarketplaceUninstallOntologyAuthorization(
        actor,
        resources,
        ontologyAuthorization,
        authorizationCheckedAt
      );
      const uninstallId = marketplaceUninstallId(installation.installationId);
      const namespace = persistenceNamespace(storage.namespace);
      const existingJob = await getMarketplaceUninstallJob(
        persistence,
        namespace,
        uninstallId,
        scope
      );
      if (existingJob) {
        const draft = await context.foundryConfig.getDraft(
          existingJob.authorizationDraftId,
          scope
        );
        const uninstall = draft.payload.marketplaceUninstallRequest;
        if (!uninstall || typeof uninstall !== "object" || Array.isArray(uninstall)) {
          throw new MarketplaceError(
            "Marketplace uninstall authorization draft is malformed",
            409
          );
        }
        return {
          uninstall: uninstall as MarketplaceUninstallDraftResponse["uninstall"],
          job: existingJob,
          draft
        };
      }
      const requestedAt = authorizationCheckedAt;
      const uninstall = {
        uninstallId,
        installationId,
        productId: installation.productId,
        productName: installation.productName,
        version: installation.version,
        projectId,
        generatedDraftIds: [...installation.generatedDraftIds],
        resources,
        reason,
        requestedAt,
        requestedBy: actor,
        ...(ontologyEditAuthorization ? { ontologyEditAuthorization } : {}),
        status: "requested" as const
      };
      const result = await createFoundryConfigDraft(appRoot, {
        kind: "workspace",
        title: `Uninstall Marketplace product ${installation.productName} ${installation.version}`,
        createdBy: actor,
        projectId,
        payload: { marketplaceUninstallRequest: uninstall },
        notes: [
          "Governed Marketplace uninstall request.",
          "Publishing this draft authorizes cleanup of resources owned by this installation only."
        ]
      }, storage, persistence, {
        ...context,
        tenant: scope
      }, {
        deterministicDraftId: marketplaceUninstallAuthorizationDraftId(
          installation.installationId
        )
      });
      const job = {
        uninstallId,
        installationId,
        projectId,
        status: "awaiting_authorization" as const,
        attempt: 1,
        authorizationDraftId: result.draft.draftId,
        cleanupDraftIds: [],
        resources,
        requestedAt,
        requestedBy: actor,
        ...(ontologyEditAuthorization ? { ontologyEditAuthorization } : {}),
        updatedAt: requestedAt
      };
      await writeMarketplaceUninstallJob(
        persistence,
        namespace,
        job,
        scope
      );
      return { uninstall, job, draft: result.draft };
    },
    retryInstallation: async (installationId, actor, filters = {}, projectAccess, ontologyAuthorization) => {
      const scope = scopedFilters(filters);
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace retry requires projectId");
      const installedBy = actor.trim();
      if (!installedBy) throw new MarketplaceError("Marketplace retry requires verified actor", 401);
      const verifiedProjectAccess = requireMarketplaceProjectOperationAccess(
        installedBy,
        projectAccess,
        "installation retry",
        projectId
      );
      const source = await getMarketplaceInstallationById(
        installationId,
        storage,
        persistence,
        scope
      );
      if (!source) {
        throw new MarketplaceError("Marketplace failed installation was not found in project scope", 404);
      }
      if (source.projectId !== projectId) {
        throw new MarketplaceError("Marketplace retry project scope mismatch", 403);
      }
      if (source.status !== "failed") {
        throw new MarketplaceError("Only a failed Marketplace installation can be retried", 409);
      }
      return installMarketplaceProduct(
        appRoot,
        await effectiveCatalog(filters),
        {
          idempotencyKey: `marketplace-retry:${source.installationId}`,
          productId: source.productId,
          version: source.version,
          installationMode: source.installationMode,
          operation: "retry",
          sourceInstallationId: source.installationId,
          projectId,
          projectName: source.projectName,
          target: source.target,
          installedBy,
          inputValues: { ...source.inputValues },
          dataSourceBindings: source.dataSourceBindings,
          activationMode: source.activation?.mode
        },
        storage,
        persistence,
        scope,
        { ...context, ...(ontologyAuthorization ? { pipelineOntologyAuthorization: ontologyAuthorization } : {}) },
        { projectAccess: verifiedProjectAccess }
      );
    },
    unlockInstallationProject: async (
      installationId: string,
      body: MarketplaceProjectUnlockRequest,
      actor: string,
      filters = {},
      projectAccess
    ): Promise<MarketplaceProjectUnlockResponse> => {
      const scope = scopedFilters(filters);
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace project unlock requires projectId");
      const unlockedBy = actor.trim();
      if (!unlockedBy) throw new MarketplaceError("Marketplace project unlock requires verified actor", 401);
      const reason = body.reason?.trim();
      if (!reason) throw new MarketplaceError("Marketplace project unlock requires a reason");
      if (body.confirmation?.trim().toLowerCase() !== "unlock project") {
        throw new MarketplaceError("Marketplace project unlock confirmation must be 'unlock project'");
      }
      const verifiedProjectAccess = requireMarketplaceProjectOperationAccess(
        unlockedBy,
        projectAccess,
        "project unlock",
        projectId
      );
      const installation = await getMarketplaceInstallationById(
        installationId,
        storage,
        persistence,
        scope
      );
      if (!installation) throw new MarketplaceError("Marketplace installation was not found", 404);
      if (installation.projectId !== projectId) {
        throw new MarketplaceError("Marketplace project unlock scope mismatch", 403);
      }
      if (!context.projectResources?.updateProject) {
        throw new MarketplaceError("Marketplace project unlock requires project update infrastructure", 503);
      }
      const project = (await context.projectResources.getProject(projectId, verifiedProjectAccess)).project;
      if (!project) throw new MarketplaceError("Marketplace project unlock target was not found", 404);
      const unlockedAt = new Date().toISOString();
      const marketplaceUnlockAccess = projectServiceAccessElevation(
        "marketplace-installation",
        "unlock governed Marketplace installation project",
        { projectId }
      );
      await context.projectResources.updateProject(projectId, {
        expectedUpdatedAt: project.updatedAt,
        metadata: marketplaceProjectUnlockMetadata(
          project,
          installationId,
          unlockedBy,
          reason,
          unlockedAt
        ),
        ...marketplaceUnlockAccess
      });
      return { installationId, projectId, reason, unlockedAt, unlockedBy };
    },
    lockInstallationProject: async (
      installationId: string,
      actor: string,
      filters = {},
      projectAccess
    ): Promise<MarketplaceProjectLockResponse> => {
      const scope = scopedFilters(filters);
      const projectId = filters.projectId;
      if (!projectId) throw new MarketplaceError("Marketplace project lock requires projectId");
      const lockedBy = actor.trim();
      if (!lockedBy) throw new MarketplaceError("Marketplace project lock requires verified actor", 401);
      const verifiedProjectAccess = requireMarketplaceProjectOperationAccess(
        lockedBy,
        projectAccess,
        "project lock",
        projectId
      );
      const installation = await getMarketplaceInstallationById(
        installationId,
        storage,
        persistence,
        scope
      );
      if (!installation) throw new MarketplaceError("Marketplace installation was not found", 404);
      if (installation.projectId !== projectId) {
        throw new MarketplaceError("Marketplace project lock scope mismatch", 403);
      }
      if (installation.status !== "installed") {
        throw new MarketplaceError("Only a completed Marketplace installation can lock its project", 409);
      }
      if (!marketplaceInstallationSupportsProjectLock(installation)) {
        throw new MarketplaceError("Only Production or Singleton Marketplace installations can lock a project", 409);
      }
      if (!context.projectResources?.updateProject) {
        throw new MarketplaceError("Marketplace project lock requires project update infrastructure", 503);
      }
      const project = (await context.projectResources.getProject(projectId, verifiedProjectAccess)).project;
      if (!project) throw new MarketplaceError("Marketplace project lock target was not found", 404);
      const lockedAt = new Date().toISOString();
      const marketplaceLockAccess = projectServiceAccessElevation(
        "marketplace-installation",
        "lock governed Marketplace installation project",
        { projectId }
      );
      await context.projectResources.updateProject(projectId, {
        expectedUpdatedAt: project.updatedAt,
        metadata: marketplaceProjectLockMetadata(
          project,
          installation,
          lockedBy,
          lockedAt
        ),
        ...marketplaceLockAccess
      });
      return { installationId, projectId, lockedAt, lockedBy };
    },
    generatePlaceholderInputs: async (
      body: MarketplacePlaceholderInputsRequest,
      actor: string,
      filters = {},
      projectAccess
    ): Promise<MarketplacePlaceholderInputsResponse> => {
      const scope = scopedFilters(filters);
      const projectId = filters.projectId;
      if (!projectId || body.projectId !== projectId) {
        throw new MarketplaceError("Marketplace placeholder project scope mismatch", 403);
      }
      const requestedBy = actor.trim();
      const interactiveAccess = requireMarketplaceProjectOperationAccess(
        requestedBy,
        projectAccess,
        "placeholder generation",
        projectId
      );
      if (!context.projectResources) {
        throw new MarketplaceError("Marketplace placeholder project infrastructure is unavailable", 503);
      }
      await context.projectResources.getProject(projectId, interactiveAccess);
      const product = getMarketplaceProduct(body.productId, await effectiveCatalog(filters), body.version);
      const marketplaceWriteAccess = projectServiceAccessElevation(
        "marketplace-installation",
        "execute governed Marketplace installation",
        { projectId }
      );
      return generateMarketplacePlaceholderInputs({
        request: body,
        product,
        actor: requestedBy,
        projects: context.projectResources,
        projectAccess: marketplaceWriteAccess,
        tenant: scope
      });
    },
    reconcileInstallation: async (installationId, actor, filters = {}, projectAccess, ontologyAuthorization) => {
      const verifiedProjectAccess = requireMarketplaceProjectOperationAccess(
        actor,
        projectAccess,
        "installation reconciliation",
        filters.projectId ?? ""
      );
      return reconcileMarketplaceInstallation(
        appRoot,
        await effectiveCatalog(filters),
        installationId,
        actor,
        storage,
        persistence,
        scopedFilters(filters),
        { ...context, ...(ontologyAuthorization ? { pipelineOntologyAuthorization: ontologyAuthorization } : {}) },
        verifiedProjectAccess
      );
    },
    reconcileInstallationIfChanged: async (installationId, actor, filters = {}, projectAccess) => {
      const verifiedProjectAccess = requireMarketplaceProjectOperationAccess(
        actor,
        projectAccess,
        "installation reconciliation",
        filters.projectId ?? ""
      );
      return reconcileMarketplaceInstallationIfChanged(
        appRoot,
        await effectiveCatalog(filters),
        installationId,
        actor,
        storage,
        persistence,
        scopedFilters(filters),
        context,
        verifiedProjectAccess
      );
    },
    runAutoUpgrades: async (
      filters = {},
      limit = 50,
      actor = "runtime:marketplace-auto-upgrader",
      now = new Date()
    ): Promise<MarketplaceAutoUpgradeRunResult> => {
      if (!persistence) {
        throw new MarketplaceError(
          "PostgreSQL persistence is required for Marketplace auto-upgrades.",
          503
        );
      }
      const installedBy = actor.trim();
      if (!installedBy) {
        throw new MarketplaceError("Marketplace auto-upgrade requires verified actor", 401);
      }
      const scope = scopedFilters(filters);
      const currentCatalog = await effectiveCatalog(scope);
      const installations = await listMarketplaceAutoUpgradeInstallations(
        persistence,
        persistenceNamespace(storage.namespace),
        scope,
        currentCatalog.autoUpgradePolicies ?? [],
        now
      );
      const failedCommands = await listFailedMarketplaceInstallationCommands(
        persistence,
        persistenceNamespace(storage.namespace),
        scope,
        Math.max(100, (Number.isFinite(limit) ? Math.floor(limit) : 0) * 4)
      );
      const failedIdempotencyKeys = new Set(
        failedCommands
          .filter((command) =>
            command.request.operation === "upgrade"
            && command.request.idempotencyKey?.startsWith("marketplace-auto-upgrade:")
          )
          .map((command) => command.request.idempotencyKey!)
      );
      const candidates = marketplaceAutoUpgradeCandidates(
        currentCatalog.autoUpgradePolicies ?? [],
        currentCatalog.productVersions ?? [],
        installations,
        now,
        { failedIdempotencyKeys }
      ).slice(0, Math.max(0, Number.isFinite(limit) ? Math.floor(limit) : 0));
      const result: MarketplaceAutoUpgradeRunResult = {
        started: [],
        failed: [],
        manualActionRequired: []
      };
      for (const candidate of candidates) {
        const upgradeRequest: MarketplaceInstallRequest = {
          idempotencyKey: marketplaceAutoUpgradeIdempotencyKey(candidate),
          productId: candidate.targetVersion.product.productId,
          version: candidate.targetVersion.version,
          installationMode: candidate.sourceInstallation.installationMode
            ?? candidate.targetVersion.product.installationMode,
          operation: "upgrade",
          sourceInstallationId: candidate.sourceInstallation.installationId,
          projectId: candidate.sourceInstallation.projectId,
          projectName: candidate.sourceInstallation.projectName,
          target: candidate.sourceInstallation.target,
          installedBy,
          inputValues: { ...candidate.sourceInstallation.inputValues },
          inputPresetSelections: candidate.sourceInstallation.inputPresetSelections,
          dataSourceBindings: candidate.sourceInstallation.dataSourceBindings,
          activationMode: candidate.sourceInstallation.activation?.mode
        };
        try {
          const projectAccess = projectServiceAccessElevation(
            "marketplace-runtime-recovery",
            "run governed Marketplace auto upgrade",
            { projectId: candidate.sourceInstallation.projectId }
          );
          const preflight = await service.preflightInstall(
            upgradeRequest,
            { ...scope, projectId: candidate.sourceInstallation.projectId },
            projectAccess
          );
          if (!preflight.ok) {
            result.manualActionRequired.push({
              projectId: candidate.sourceInstallation.projectId,
              productId: candidate.sourceInstallation.productId,
              sourceInstallationId: candidate.sourceInstallation.installationId,
              targetVersion: candidate.targetVersion.version,
              reason: preflight.issues.map((issue) => issue.message).join("; ")
                || "Marketplace auto-upgrade requires manual input or validation review"
            });
            continue;
          }
          const response = await service.install(
            upgradeRequest,
            { ...scope, projectId: candidate.sourceInstallation.projectId },
            projectAccess
          );
          if (response.installation.status === "failed") {
            result.failed.push({
              projectId: candidate.sourceInstallation.projectId,
              productId: candidate.sourceInstallation.productId,
              sourceInstallationId: candidate.sourceInstallation.installationId,
              targetVersion: candidate.targetVersion.version,
              reason: response.installation.failureReason ?? "Marketplace auto-upgrade installation failed"
            });
          } else {
            result.started.push(response);
          }
        } catch (error) {
          if (error instanceof MarketplaceError && [400, 422].includes(error.status)) {
            result.manualActionRequired.push({
              projectId: candidate.sourceInstallation.projectId,
              productId: candidate.sourceInstallation.productId,
              sourceInstallationId: candidate.sourceInstallation.installationId,
              targetVersion: candidate.targetVersion.version,
              reason: error.message
            });
            continue;
          }
          result.failed.push({
            projectId: candidate.sourceInstallation.projectId,
            productId: candidate.sourceInstallation.productId,
            sourceInstallationId: candidate.sourceInstallation.installationId,
            targetVersion: candidate.targetVersion.version,
            reason: error instanceof Error ? error.message : String(error)
          });
        }
      }
      return result;
    },
    installations: async (filters = {}) => attachUninstallJobs(
      await listMarketplaceInstallations(
        appRoot,
        storage,
        persistence,
        scopedFilters(filters)
      ),
      filters
    ),
    installationsPage: async (filters = {}, options: MarketplaceInstallationPageOptions = {}) => {
      const result = await listMarketplaceInstallationsPage(
        appRoot,
        storage,
        persistence,
        scopedFilters(filters),
        options
      );
      return {
        ...result,
        installations: await attachUninstallJobs(result.items, filters)
      };
    },
    linkedInstallationCandidates: async (
      downstreamProductId,
      downstreamVersion,
      projectIds,
      filters = {},
    ) => {
      const productId = downstreamProductId.trim();
      const projectIdSet = new Set(projectIds.map((value) => value.trim()).filter(Boolean));
      if (!productId) {
        throw new MarketplaceError("Marketplace linked installation candidate lookup requires downstream product id.");
      }
      if (!projectIdSet.size || projectIdSet.size > 100) {
        throw new MarketplaceError("Marketplace linked installation candidate lookup requires 1-100 project ids.");
      }
      const candidates = await listMarketplaceInstallationPlanningState(
        storage,
        persistence,
        scopedFilters(filters)
      );
      return marketplaceLinkedInstallationAvailability(
        await effectiveCatalog(filters),
        productId,
        downstreamVersion,
        candidates,
        [...projectIdSet],
      );
    },
    foundryProductInstallations: async (filters = {}, options: MarketplaceInstallationPageOptions = {}) => {
      const result = await service.installationsPage!(filters, {
        ...options,
        foundryProductOnly: true
      });
      const installations = result.items
        .map(marketplaceFoundryProductInstallationRecord)
        .filter((record) => record !== undefined);
      return {
        items: installations,
        page: result.page,
        summary: {
          pageTotal: installations.length,
          managed: installations.filter((record) => record.management.deliveryMode === "managed").length,
          artifact: installations.filter((record) => record.management.deliveryMode === "artifact").length,
          healthy: installations.filter((record) => record.health === "healthy").length,
          inProgress: installations.filter((record) => record.health === "in_progress").length,
          failed: installations.filter((record) => record.health === "failed").length
        }
      };
    },
    reportFoundryProductStatuses: async (filters = {}, limit = 100, now = new Date()) =>
      reportPendingMarketplaceFoundryProductStatuses({
        storage,
        persistence,
        tenant: scopedFilters(filters),
        reporter: context.foundryProductStatusReporter,
        limit,
        now
      }),
    connectedHubs: async (filters = {}) =>
      listMarketplaceConnectedHubs(connectedHubDependencies(filters)),
    upsertConnectedHub: async (body, actor, filters = {}) => {
      const currentCatalog = await effectiveCatalog(filters);
      return upsertMarketplaceConnectedHub(
        connectedHubDependencies(filters),
        body,
        actor,
        currentCatalog.stores,
      );
    },
    verifyConnectedHub: async (hubId, actor, filters = {}) =>
      verifyMarketplaceConnectedHub(connectedHubDependencies(filters), hubId, actor),
    publishConnectedHubReleases: async (filters = {}, limit = 100, now = new Date()) => {
      const currentCatalog = await effectiveCatalog(filters);
      return runMarketplaceConnectedHubPublishing(
        connectedHubDependencies(filters),
        currentCatalog.productVersions ?? [],
        limit,
        now,
      );
    },
    installationDrafts: async (projectId, filters = {}, limit = 50) =>
      listMarketplaceInstallationDrafts(
        installationDraftDependencies(filters),
        projectId,
        limit,
      ),
    saveInstallationDraft: async (body, actor, filters = {}) => {
      validateMarketplaceInstallationDraftAgainstCatalog(
        body,
        await effectiveCatalog(filters),
      );
      return saveMarketplaceInstallationDraft(
        installationDraftDependencies(filters),
        body,
        actor,
      );
    },
    archiveInstallationDraft: async (draftId, projectId, actor, filters = {}) =>
      archiveMarketplaceInstallationDraft(
        installationDraftDependencies(filters),
        draftId,
        projectId,
        actor,
      ),
    preflightInstall: async (body, filters = {}, projectAccess) => {
      const verifiedProjectAccess = marketplaceProjectAccess({ projectAccess });
      const scope = scopedFilters(filters);
      const catalog = await effectiveCatalog(filters);
      const installationModeScope = {
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
        ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
      };
      const product = getMarketplaceProduct(
        body.productId?.trim() || "",
        catalog,
        body.version
      );
      const projectInstallations = await listMarketplaceInstallationValidationStateForRequest(
        product,
        body,
        storage,
        persistence,
        scope
      );
      const installationMode = body.installationMode ?? product.installationMode ?? "production";
      const singletonInstallations = installationMode === "singleton"
        ? await listMarketplaceActiveInstallationsForProduct(
            product.productId,
            storage,
            persistence,
            installationModeScope
          )
        : [];
      const existingInstallations = [...new Map(
        [...projectInstallations, ...singletonInstallations]
          .map((installation) => [installation.installationId, installation] as const)
      ).values()];
      return preflightMarketplaceProductInstallation(
        catalog,
        body,
        scope,
        { ...context, projectAccess: verifiedProjectAccess },
        existingInstallations
      );
    },
    preflightBatch: async (body, filters = {}, projectAccess) => {
      const scope = scopedFilters(filters);
      const catalog = await effectiveCatalog(filters);
      const installationModeScope = {
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
        ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
      };
      const existingInstallations = await listMarketplaceInstallationPlanningState(
        storage,
        persistence,
        installationModeScope
      );
      const plan = planMarketplaceInstallationBatch(
        catalog,
        body,
        filters.projectId,
        existingInstallations
      );
      const ontologyEntityAssessment = marketplaceInstallationOntologyEntityAssessment(
        plan.items.map((item) => item.product),
      );
      if (ontologyEntityAssessment.issues.length) {
        return {
          ok: false,
          status: "blocked",
          projectId: plan.projectId,
          projectIds: plan.projectIds,
          productIds: plan.productIds,
          items: [],
          issues: ontologyEntityAssessment.issues,
          ontologyEntityBudget: ontologyEntityAssessment.budget,
          dependencyGraph: plan.dependencyGraph,
        };
      }
      for (const referenceProjectId of plan.referenceProjectIds) {
        const referenceAccess = marketplaceBatchAccessForProject(projectAccess, referenceProjectId);
        requireMarketplaceProjectOperationAccess(
          referenceAccess.actor ?? "",
          referenceAccess,
          "linked installation reference",
          referenceProjectId
        );
      }
      const plannedOntologyObjects = [];
      const plannedUpstreamProducts: MarketplaceProduct[] = [];
      const items = [];
      for (const item of plan.items) {
        const itemProjectId = item.request.projectId!;
        const verifiedProjectAccess = marketplaceBatchAccessForProject(projectAccess, itemProjectId);
        const response = await preflightMarketplaceProductInstallation(
          catalog,
          item.request,
          { ...scope, projectId: itemProjectId },
          { ...context, projectAccess: verifiedProjectAccess },
          existingInstallations,
          plannedOntologyObjects,
          plannedUpstreamProducts
        );
        items.push(response);
        if (response.ok) {
          plannedOntologyObjects.push(...item.product.content.ontologyObjects);
          plannedUpstreamProducts.push(item.product);
        }
      }
      const ready = items.every((item) => item.ok);
      return {
        ok: ready,
        status: ready ? "ready" : "blocked",
        projectId: plan.projectId,
        projectIds: plan.projectIds,
        productIds: plan.productIds,
        items,
        issues: ontologyEntityAssessment.issues,
        ontologyEntityBudget: ontologyEntityAssessment.budget,
        dependencyGraph: plan.dependencyGraph
      };
    },
    installBatch: async (
      body: MarketplaceInstallationBatchRequest,
      filters = {},
      projectAccess
    ): Promise<MarketplaceInstallationBatchResponse> => {
      const scope = scopedFilters(filters);
      const projectId = filters.projectId?.trim() || body.projectId?.trim() || "";
      if (!projectId) {
        throw new MarketplaceError("Marketplace installation batch requires projectId.");
      }
      for (const item of body.items) {
        const itemProjectId = item.projectId?.trim() || projectId;
        requireMarketplaceProjectOperationAccess(
          item.installedBy?.trim() ?? "",
          marketplaceBatchAccessForProject(projectAccess, itemProjectId),
          "installation batch",
          itemProjectId
        );
      }
      for (const referenceProjectId of marketplaceBatchProjectIds(body, projectId).filter((candidate) =>
        !body.items.some((item) => (item.projectId?.trim() || projectId) === candidate)
      )) {
        const referenceAccess = marketplaceBatchAccessForProject(projectAccess, referenceProjectId);
        requireMarketplaceProjectOperationAccess(
          referenceAccess.actor ?? "",
          referenceAccess,
          "linked installation reference",
          referenceProjectId
        );
      }
      if (!persistence?.withAdvisoryLock) {
        throw new MarketplaceError(
          "Cross-instance advisory locking is required for Marketplace installation batches.",
          503
        );
      }
      const batchIdentity = marketplaceInstallationBatchIdentity(body, {
        namespace: persistenceNamespace(storage.namespace),
        organizationId: scope.organizationId,
        spaceId: scope.spaceId,
        projectIds: marketplaceBatchProjectIds(body, projectId)
      });
      return persistence.withAdvisoryLock(batchIdentity.lockKey, async () => {
      const catalog = await effectiveCatalog(filters);
      const commandNamespace = persistenceNamespace(storage.namespace);
      const existingCommand = await getMarketplaceInstallationBatchCommand(
        persistence,
        commandNamespace,
        batchIdentity.batchId,
        scope
      );
      if (
        existingCommand
        && existingCommand.requestFingerprint !== batchIdentity.requestFingerprint
      ) {
        throw new MarketplaceError(
          "Marketplace installation batch idempotencyKey was already used for a different request.",
          409
        );
      }
      const installationModeScope = {
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
        ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
      };
      const existingInstallations = await listMarketplaceInstallations(
        appRoot,
        storage,
        persistence,
        installationModeScope
      );
      const planningRequest = existingCommand?.request ?? body;
      const plan = planMarketplaceInstallationBatch(
        catalog,
        planningRequest,
        filters.projectId,
        existingInstallations
      );
      assertMarketplaceInstallationOntologyEntityLimits(
        plan.items.map((item) => item.product),
      );
      for (const referenceProjectId of plan.referenceProjectIds) {
        const referenceAccess = marketplaceBatchAccessForProject(projectAccess, referenceProjectId);
        requireMarketplaceProjectOperationAccess(
          referenceAccess.actor ?? "",
          referenceAccess,
          "linked installation reference",
          referenceProjectId
        );
      }
      const existingBatchInstallations = existingInstallations.filter((installation) =>
        installation.batch?.batchId === batchIdentity.batchId
      );
      if (existingBatchInstallations.some((installation) =>
        JSON.stringify(installation.batch?.productIds) !== JSON.stringify(plan.productIds)
      )) {
        throw new MarketplaceError(
          "Marketplace installation batch idempotencyKey was already used for a different product set.",
          409
        );
      }
      const plannedOntologyObjects = [];
      const plannedUpstreamProducts: MarketplaceProduct[] = [];
      for (const item of plan.items) {
        const itemProjectId = item.request.projectId!;
        const verifiedProjectAccess = projectServiceAccessElevation(
          "marketplace-installation",
          "execute governed Marketplace installation",
          { projectId: itemProjectId }
        );
        const response = await preflightMarketplaceProductInstallation(
          catalog,
          item.request,
          { ...scope, projectId: itemProjectId },
          { ...context, projectAccess: verifiedProjectAccess },
          existingInstallations,
          plannedOntologyObjects,
          plannedUpstreamProducts
        );
        if (!response.ok) {
          throw new MarketplaceError(
            `Marketplace installation batch preflight failed for '${item.product.productId}': ${
              response.issues.map((issue) => issue.message).join("; ")
            }`,
            422
          );
        }
        plannedOntologyObjects.push(...item.product.content.ontologyObjects);
        plannedUpstreamProducts.push(item.product);
      }

      const batchId = batchIdentity.batchId;
      const startedAt = existingCommand?.startedAt ?? existingBatchInstallations
        .map((installation) => installation.job?.startedAt ?? installation.installedAt)
        .sort()[0] ?? new Date().toISOString();
      let batchCommand: MarketplaceInstallationBatchCommand = {
        schemaVersion: "marketplace-installation-batch-command/v1",
        batchId,
        idempotencyKey: batchIdentity.idempotencyKey,
        requestFingerprint: batchIdentity.requestFingerprint,
        request: {
          ...planningRequest,
          projectId: plan.projectId,
          projectName: plan.projectName,
          items: plan.items.map((item) => item.request)
        },
        status: "running",
        startedAt,
        updatedAt: new Date().toISOString(),
        completedProductIds: existingCommand?.completedProductIds ?? []
      };
      await writeMarketplaceInstallationBatchCommand(
        persistence,
        commandNamespace,
        batchCommand,
        scope
      );
      const checkpointBatchCommand = async (
        updates: Partial<MarketplaceInstallationBatchCommand>
      ) => {
        batchCommand = {
          ...batchCommand,
          ...updates,
          updatedAt: new Date().toISOString()
        };
        await writeMarketplaceInstallationBatchCommand(
          persistence,
          commandNamespace,
          batchCommand,
          scope
        );
      };
      const installations = [];
      let storageMetadata;
      const executionPlannedOntologyObjects = [];
      const executionPlannedUpstreamProducts: MarketplaceProduct[] = [];
      for (const [index, item] of plan.items.entries()) {
        try {
          const itemProjectId = item.request.projectId!;
          const verifiedProjectAccess = projectServiceAccessElevation(
            "marketplace-installation",
            "execute governed Marketplace installation",
            { projectId: itemProjectId }
          );
          const result = await installMarketplaceProduct(
            appRoot,
            catalog,
            {
              ...item.request,
              idempotencyKey: marketplaceInstallationBatchItemIdempotencyKey(
                batchIdentity.idempotencyKey,
                item.product.productId
              )
            },
            storage,
            persistence,
            { ...scope, projectId: itemProjectId },
            context,
            {
              plannedOntologyObjects: executionPlannedOntologyObjects,
              plannedUpstreamProducts: executionPlannedUpstreamProducts,
              linkedInstallations: existingInstallations.filter((installation) =>
                item.request.linkedProductReferences?.some((reference) =>
                  reference.installationId === installation.installationId
                  && reference.projectId === installation.projectId
                )
              ),
              batch: {
                batchId,
                position: index + 1,
                total: plan.items.length,
                productIds: plan.productIds
              },
              projectAccess: verifiedProjectAccess
            }
          );
          installations.push(result.installation);
          await checkpointBatchCommand({
            completedProductIds: [...new Set([
              ...batchCommand.completedProductIds,
              item.product.productId
            ])]
          });
          storageMetadata = result.storage ?? storageMetadata;
          if (result.installation.status === "failed") {
            await checkpointBatchCommand({
              status: "failed",
              failedProductId: item.product.productId,
              failureReason: result.installation.failureReason
            });
            return {
              batch: {
                batchId,
                idempotencyKey: batchIdentity.idempotencyKey,
                projectId: plan.projectId,
                projectName: plan.projectName,
                projectIds: plan.projectIds,
                productIds: plan.productIds,
                dependencyGraph: plan.dependencyGraph,
                status: "failed",
                startedAt,
                updatedAt: new Date().toISOString(),
                installations,
                failedProductId: item.product.productId,
                failureReason: result.installation.failureReason
              },
              ...(storageMetadata ? { storage: storageMetadata } : {})
            };
          }
          executionPlannedOntologyObjects.push(...item.product.content.ontologyObjects);
          executionPlannedUpstreamProducts.push(item.product);
        } catch (error) {
          const persisted = await listMarketplaceInstallations(
            appRoot,
            storage,
            persistence,
            scope
          );
          const batchInstallations = persisted
            .filter((installation) => installation.batch?.batchId === batchId)
            .sort((left, right) =>
              (left.batch?.position ?? 0) - (right.batch?.position ?? 0)
            );
          const updatedAt = new Date().toISOString();
          await checkpointBatchCommand({
            status: "failed",
            failedProductId: item.product.productId,
            failureReason: error instanceof Error ? error.message : String(error)
          });
          return {
            batch: {
              batchId,
              idempotencyKey: batchIdentity.idempotencyKey,
              projectId: plan.projectId,
              projectName: plan.projectName,
              projectIds: plan.projectIds,
              productIds: plan.productIds,
              dependencyGraph: plan.dependencyGraph,
              status: "failed",
              startedAt,
              updatedAt,
              installations: batchInstallations,
              failedProductId: item.product.productId,
              failureReason: error instanceof Error ? error.message : String(error)
            },
            ...(storageMetadata ? { storage: storageMetadata } : {})
          };
        }
      }
      const updatedAt = new Date().toISOString();
      const batchStatus = installations.every((installation) =>
        installation.status === "installed"
      )
        ? "completed"
        : "awaiting_review";
      await checkpointBatchCommand({
        status: batchStatus,
        failedProductId: undefined,
        failureReason: undefined
      });
      return {
        batch: {
          batchId,
          idempotencyKey: batchIdentity.idempotencyKey,
          projectId: plan.projectId,
          projectName: plan.projectName,
          projectIds: plan.projectIds,
          productIds: plan.productIds,
          dependencyGraph: plan.dependencyGraph,
          status: batchStatus,
          startedAt,
          updatedAt,
          installations
        },
        ...(storageMetadata ? { storage: storageMetadata } : {})
      };
      }, { timeoutMs: 10_000 });
    },
    resumeInstallationBatches: async (filters = {}, limit = 50) => {
      if (!persistence) {
        throw new MarketplaceError(
          "PostgreSQL persistence is required for Marketplace batch recovery.",
          503
        );
      }
      const scope = scopedFilters(filters);
      const commands = await listRunningMarketplaceInstallationBatchCommands(
        persistence,
        persistenceNamespace(storage.namespace),
        scope,
        limit
      );
      const results: MarketplaceInstallationBatchResponse[] = [];
      for (const command of commands) {
        const projectIds = marketplaceBatchProjectIds(command.request, command.request.projectId);
        results.push(await service.installBatch!(
          command.request,
          { ...scope, projectId: command.request.projectId },
          {
            byProjectId: Object.fromEntries(projectIds.map((projectId) => [
              projectId,
              projectServiceAccessElevation(
                "marketplace-runtime-recovery",
                "resume Marketplace installation batch",
                { projectId }
              )
            ]))
          }
        ));
      }
      return results;
    },
    resumeInstallations: async (filters = {}, limit = 50) => {
      if (!persistence) {
        throw new MarketplaceError(
          "PostgreSQL persistence is required for Marketplace installation recovery.",
          503
        );
      }
      const scope = scopedFilters(filters);
      const commands = await listRunningMarketplaceInstallationCommands(
        persistence,
        persistenceNamespace(storage.namespace),
        scope,
        limit
      );
      const results = [];
      for (const command of commands) {
        results.push(await service.install(
          command.request,
          { ...scope, projectId: command.request.projectId },
          projectServiceAccessElevation(
            "marketplace-runtime-recovery",
            "resume Marketplace installation",
            { projectId: command.request.projectId }
          )
        ));
      }
      return results;
    },
    reconcileUninstall: async (uninstallId, actor, filters = {}) =>
      reconcileMarketplaceUninstall(
        appRoot,
        uninstallId,
        actor,
        storage,
        persistence,
        scopedFilters(filters),
        context,
        await effectiveCatalog(filters)
      ),
    retryUninstall: async (uninstallId, actor, filters = {}, projectAccess) =>
      retryMarketplaceUninstall(
        appRoot,
        uninstallId,
        actor,
        storage,
        persistence,
        scopedFilters(filters),
        projectAccess
      ),
    forceDeleteUninstall: async (uninstallId, actor, reason, filters = {}, projectAccess) =>
      forceDeleteMarketplaceUninstall(
        appRoot,
        uninstallId,
        actor,
        reason,
        storage,
        persistence,
        scopedFilters(filters),
        projectAccess
      ),
    resumeUninstalls: async (filters = {}, limit = 50) => {
      if (!persistence) {
        throw new MarketplaceError(
          "PostgreSQL persistence is required for Marketplace uninstall recovery.",
          503
        );
      }
      const scope = scopedFilters(filters);
      const jobs = await listActiveMarketplaceUninstallJobs(
        persistence,
        persistenceNamespace(storage.namespace),
        scope,
        limit
      );
      const results = [];
      for (const job of jobs) {
        results.push(await service.reconcileUninstall!(
          job.uninstallId,
          "runtime:marketplace-reconciler",
          { ...scope, projectId: job.projectId }
        ));
      }
      return results;
    },
    install: async (body: MarketplaceInstallRequest, filters = {}, projectAccess, ontologyAuthorization) => {
      const serverIssuedProjectAccess = marketplaceProjectAccess({ projectAccess });
      requireMarketplaceProjectOperationAccess(
        body.installedBy?.trim() ?? "",
        serverIssuedProjectAccess,
        "install",
        filters.projectId ?? body.projectId ?? ""
      );
      const projectId = filters.projectId ?? body.projectId ?? "";
      const verifiedProjectAccess = projectServiceAccessElevation(
        "marketplace-installation",
        "execute governed Marketplace installation",
        { projectId }
      );
      return installMarketplaceProduct(
        appRoot,
        await effectiveCatalog(filters),
        body,
        storage,
        persistence,
        scopedFilters(filters),
        { ...context, ...(ontologyAuthorization ? { pipelineOntologyAuthorization: ontologyAuthorization } : {}) },
        { projectAccess: verifiedProjectAccess }
      );
    },
    installManagedFoundryProduct: async (
      body: MarketplaceFoundryProductManagedInstallRequest,
      filters = {},
      projectAccess
    ) => {
      const serverIssuedProjectAccess = marketplaceProjectAccess({ projectAccess });
      requireMarketplaceProjectOperationAccess(
        body.installedBy?.trim() ?? "",
        serverIssuedProjectAccess,
        "install",
        filters.projectId ?? body.projectId ?? ""
      );
      const { provider: _provider, providerInstallationId: _providerInstallationId,
        changeId: _changeId, changedAt: _changedAt, hubId: _hubId,
        apolloEnvironmentId: _apolloEnvironmentId, ...request } = body;
      const projectId = filters.projectId ?? request.projectId ?? "";
      const managedCatalog = await effectiveCatalog(filters);
      const product = getMarketplaceProduct(
        request.productId?.trim() || "",
        managedCatalog,
        request.version,
      );
      await assertMarketplaceConnectedHubInstallationAllowed(
        connectedHubDependencies(filters),
        body,
        product,
        scopedFilters(filters).spaceId,
      );
      const verifiedProjectAccess = projectServiceAccessElevation(
        "marketplace-installation",
        "execute governed Marketplace installation",
        { projectId }
      );
      return installMarketplaceProduct(
        appRoot,
        managedCatalog,
        request,
        storage,
        persistence,
        scopedFilters(filters),
        context,
        {
          projectAccess: verifiedProjectAccess,
          foundryProduct: marketplaceManagedFoundryProductExecution(body)
        }
      );
    },
    installProductPackage: async (product, body, filters = {}, projectAccess) => {
      const request: MarketplaceInstallRequest = {
        ...body,
        productId: product.productId,
        version: product.version
      };
      requireMarketplaceProjectOperationAccess(
        request.installedBy?.trim() ?? "",
        projectAccess,
        "install",
        filters.projectId ?? request.projectId ?? ""
      );
      const projectId = filters.projectId ?? request.projectId ?? "";
      const verifiedProjectAccess = projectServiceAccessElevation(
        "marketplace-installation",
        "execute governed Marketplace installation",
        { projectId }
      );
      const catalog = await effectiveCatalog(filters);
      const generatedCatalog: MarketplaceCatalogSeed = {
        ...catalog,
        products: [
          ...catalog.products.filter((candidate) => !(
            candidate.productId === product.productId && candidate.version === product.version
          )),
          product
        ]
      };
      return installMarketplaceProduct(
        appRoot,
        generatedCatalog,
        request,
        storage,
        persistence,
        scopedFilters(filters),
        context,
        { projectAccess: verifiedProjectAccess }
      );
    }
  };
  return service;
}

async function readMarketplaceCatalogProjection(
  persistence: PlatformPersistenceService | undefined,
  namespace: string,
  tenant: PlatformTenantScope
): Promise<FoundryConfigDraftRecord[] | undefined> {
  const projection = persistence?.marketplaceCatalog;
  if (!projection) return undefined;
  try {
    if (!await projection.projectionReady(namespace, tenant)) return undefined;
    const entries = [];
    const seenCursors = new Set<string>();
    let cursor: MarketplaceCatalogProjectionCursor | undefined;
    for (;;) {
      const page = await projection.listCurrentEntriesPage(namespace, {
        ...tenant,
        limit: 5000,
        ...(cursor ? { cursor } : {})
      });
      entries.push(...page.entries);
      if (entries.length > MARKETPLACE_CATALOG_PROJECTION_MAX_ENTRIES) {
        throw new MarketplaceError(
          `Marketplace catalog projection exceeds the configured ${MARKETPLACE_CATALOG_PROJECTION_MAX_ENTRIES}-entry read budget; archive or rebuild old catalog versions before retrying`,
          503
        );
      }
      if (!page.nextCursor) break;
      const cursorKey = `${page.nextCursor.entryKind}:${page.nextCursor.entryId}`;
      if (seenCursors.has(cursorKey)) {
        throw new MarketplaceError(
          "Marketplace catalog projection pagination cursor did not advance",
          500
        );
      }
      seenCursors.add(cursorKey);
      cursor = page.nextCursor;
    }
    const productEntries = entries.filter((entry) => entry.entryKind === "product");
    if (!productEntries.length) return entries.map(marketplaceCatalogProjectionDraftFromEntry);

    // Product projection rows deliberately omit package bytes. Restore the
    // authoritative published product bodies in bounded tenant-scoped bulk reads;
    // if the source boundary is unavailable or incomplete, use full history
    // instead of serving a partial catalog to installers.
    const foundryConfigPersistence = persistence.foundryConfig;
    if (!foundryConfigPersistence?.getPublishedDraftsByRecordIds) return undefined;
    const sourceRecordIds = [...new Set(productEntries.map((entry) => entry.sourceRecordId))];
    const sourceDrafts: FoundryConfigPublishedDraftRecord[] = [];
    for (let offset = 0; offset < sourceRecordIds.length; offset += 5000) {
      sourceDrafts.push(...await foundryConfigPersistence.getPublishedDraftsByRecordIds(
        namespace,
        sourceRecordIds.slice(offset, offset + 5000),
        tenant
      ));
    }
    const draftsBySourceRecordId = new Map(sourceDrafts.map((draft) => [draft.recordId, draft] as const));
    if (sourceRecordIds.some((recordId) => !draftsBySourceRecordId.has(recordId))) return undefined;
    return entries.map((entry) => {
      if (entry.entryKind !== "product") return marketplaceCatalogProjectionDraftFromEntry(entry);
      return draftsBySourceRecordId.get(entry.sourceRecordId)!;
    });
  } catch (error) {
    if (error instanceof MarketplaceError) throw error;
    // The publication history remains authoritative while an older database
    // is converging on the projection schema.
    return undefined;
  }
}

function foundryConfigDraftListOptionsWithTenant(options: Parameters<PlatformFoundryConfigService["listDrafts"]>[0]) {
  const tenant = options as typeof options & PlatformTenantScope;
  return {
    limit: options.limit,
    cursor: options.cursor,
    status: options.status,
    kind: options.kind,
    projectId: options.projectId,
    branchId: options.branchId,
    resourceId: options.resourceId,
    resourceType: options.resourceType,
    ...(tenant.organizationId ? { organizationId: tenant.organizationId } : {}),
    ...(tenant.spaceId ? { spaceId: tenant.spaceId } : {})
  };
}

function foundryConfigPublishedDraftListOptionsWithTenant(options: Parameters<NonNullable<PlatformFoundryConfigService["listPublishedDrafts"]>>[0]) {
  const tenant = options as typeof options & PlatformTenantScope;
  return {
    limit: options.limit,
    cursor: options.cursor,
    publishedAtTo: options.publishedAtTo,
    kind: options.kind,
    payloadKeys: options.payloadKeys,
    projectId: options.projectId,
    branchId: options.branchId,
    resourceId: options.resourceId,
    resourceType: options.resourceType,
    ...(tenant.organizationId ? { organizationId: tenant.organizationId } : {}),
    ...(tenant.spaceId ? { spaceId: tenant.spaceId } : {})
  };
}

function mergeMarketplacePolicies<T>(
  seeded: T[],
  published: T[],
  key: (policy: T) => string
): T[] {
  const byKey = new Map<string, T>();
  for (const policy of seeded) byKey.set(key(policy), policy);
  for (const policy of published) byKey.set(key(policy), policy);
  return [...byKey.values()];
}
