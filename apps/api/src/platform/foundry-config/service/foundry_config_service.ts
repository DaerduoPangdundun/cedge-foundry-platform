import { approveFoundryConfigOntologyOverlayImport, createFoundryConfigDraft, createFoundryConfigDrafts, createObjectTypeDraft, reviseObjectTypeDraft, createObjectTypeDeleteDraft, createObjectTypesDeleteDraft, createOntologyResourcesDeleteDraft, exportFoundryConfigOntologyOverlays, getFoundryConfigDraft, getFoundryConfigWorkspace, getOntologyWorkingState, getOntologyWorkingStateHistory, importFoundryConfigOntologyOverlays, listFoundryConfigOntologyOverlayApprovals, listFoundryConfigDrafts, listPublishedFoundryConfigDraftRecords, listOntologyWorkingStates, previewObjectTypeDeleteDraft, previewObjectTypesDeleteDraft, previewOntologyResourcesDeleteDraft, previewFoundryConfigOntologyOverlayImport, publishFoundryConfigDraft, rejectFoundryConfigDraft, rebaseOntologyWorkingState, resolveOntologyWorkingStateConflicts, saveOntologySchemaMigrationPlan, reviewOntologyWorkingStateResource, rebuildFoundryConfigOntologyDefinitionProjections, requestFoundryConfigDraftReview, validateFoundryConfigDraft, type FoundryConfigValidationContext } from "../foundry_config.js";
import { externalizeMarketplaceProductDraftBody } from "../../../marketplace/packages/marketplace_product_blob_package.js";
import { createPlatformBlobStore } from "../../../core/persistence/platform_blob_store.js";
import type { PlatformFoundryConfigService } from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { readFoundryConfigPendingOntologyDrafts } from "../queries/foundry_config_pending_ontology_drafts.js";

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
  const publicationStore = persistence?.foundryConfig;
  const listActionTypePublications = publicationStore?.listActionTypePublications?.bind(publicationStore);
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
    listPendingOntologyDrafts: async (scope) => (await readFoundryConfigPendingOntologyDrafts(scopedFilters(scope), storage, persistence)).drafts,
    listPublishedDrafts: (options) => listPublishedFoundryConfigDraftRecords(appRoot, foundryConfigPublishedDraftListOptionsWithTenant(scopedFilters(options)), storage, persistence),
    ...(listActionTypePublications ? {
      listActionTypePublications: (lookup) => listActionTypePublications(persistenceNamespace(storage.namespace), scopedFilters(lookup))
    } : {}),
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

function foundryConfigWorkingStateListOptionsWithTenant(
  options: Parameters<PlatformFoundryConfigService["listOntologyWorkingStates"]>[0]
) {
  return {
    ...options
  };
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
