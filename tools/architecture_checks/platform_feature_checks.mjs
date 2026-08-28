import {
  isPlatformRouteContributionSource,
  requireProjectScopedRouteAccess,
  sourceWithoutComments
} from "./platform_feature_check_helpers.mjs";

export function checkOfficialDemoProjectBoundary(file, text, errors) {
  if (file.includes(".test.") || file.includes(".test_support.") || file.endsWith(".spec.ts") || file.endsWith(".spec.tsx")) return;
  const source = sourceWithoutComments(text);
  for (const token of [
    "demo-manufacturing-ops",
    "manufacturing-operations-demo-raw",
    "MANUFACTURING_DEMO_PROJECT",
    "/assets/demo-documents",
    "/assets/demo-documents"
  ]) {
    if (source.includes(token)) {
      errors.push(`${file}: production demo data must be scoped through OFFICIAL_DEMO_PROJECT and project resource files, not legacy scattered demo identifiers (${token})`);
    }
  }
}

export function checkMarketplaceBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "packages/shared/src/marketplace.ts") {
    for (const token of [
      '"marketplace:read-local-marketplace"',
      '"marketplace:link-to-local-marketplace"',
      '"marketplace:install-from-local-marketplace"',
      '"marketplace:use-resource-as-input"',
      '"marketplace:install-in"',
      '"marketplace:create-local-marketplace"',
      '"marketplace:create-block"',
      '"marketplace:edit-block-set"',
      '"marketplace:upload-attachment"',
      '"marketplace:export-block-set"',
      '"marketplace:import-blockset-with-provenance"',
      '"marketplace:edit-local-marketplace"',
      '"marketplace:finalize-block-set"',
      '"foundry-data-proxy:get-files"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace authorization model must expose the official operation contract (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/identity/platform_auth_model.ts") {
    for (const token of [
      "MARKETPLACE_OPERATION.readLocalStore",
      "MARKETPLACE_OPERATION.linkToLocalStore",
      "MARKETPLACE_OPERATION.installFromLocalStore",
      "MARKETPLACE_OPERATION.useResourceAsInput",
      "MARKETPLACE_OPERATION.installIn",
      "MARKETPLACE_OPERATION.createLocalStore",
      "MARKETPLACE_OPERATION.createProduct",
      "MARKETPLACE_OPERATION.editProduct",
      "MARKETPLACE_OPERATION.uploadAttachment",
      "MARKETPLACE_OPERATION.exportProduct",
      "MARKETPLACE_OPERATION.importProduct",
      "MARKETPLACE_OPERATION.editLocalStore",
      "MARKETPLACE_OPERATION.finalizeProduct",
      "MARKETPLACE_OPERATION.getResourceFiles"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Platform authorization must publish the shared Marketplace operations (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/marketplace_route_permissions.ts") {
    for (const token of [
      "actorPermissions.includes(operation)",
      "PLATFORM_PERMISSION_MARKETPLACE_LINK_TO_LOCAL",
      "linkToLocalStore: PLATFORM_PERMISSION_MARKETPLACE_LINK_TO_LOCAL",
      "projectPrincipalRole(",
      "normallyGrantedTo",
      "requireExplicitMarketplaceOperation",
      "FOUNDRY_MARKETPLACE_RESTRICT_DOWNLOADS",
      'viewer: 1',
      'editor: 2',
      'owner: 3'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace operations must combine explicit custom grants with verified Viewer, Editor, and Owner resource roles (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/marketplace.ts") {
    for (const token of [
      "MarketplaceInputPresetPolicy",
      "MarketplaceInputPresetSelection",
      "inputPresetSelections?",
      "trackDefault?",
      "installationId?: string"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace input presets and tracked defaults must remain in the shared installation contract (${token})`);
      }
    }
    for (const token of [
      "MarketplaceProductTransferArtifact",
      "MarketplaceProductTransferProvenance",
      "MarketplaceProductImportDraftResponse",
      "MarketplaceReleaseReadinessResponse",
      'downloadUrl: string',
      'oneTime: true',
      'encrypted: false'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace local-store transfer must remain a signed, provenance-preserving shared contract (${token})`);
      }
    }
  }
  if (file === "apps/api/src/marketplace/core/marketplace_product_contract.ts") {
    for (const token of [
      "resolveMarketplaceInputPresets",
      "requires one of its published presets",
      "sourceSelection?.trackDefault === true",
      "dataSourceBindings[input.id]"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace installation must enforce presets and tracked defaults server-side (${token})`);
      }
    }
  }
  if (file === "apps/api/src/marketplace/packages/marketplace_product_package_validation.ts") {
    for (const token of [
      "preset policy must declare at least one value",
      "default preset does not exist",
      "invalid portable locator",
      "source preset policy must resolve to exactly one value",
      "requires a portable locator"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace publication must validate input preset contracts (${token})`);
      }
    }
    for (const token of [
      "validateMarketplaceLinkedProducts(product)",
      "marketplaceVersionRangeIsValid",
      'link.source === "same_store"',
      'link.source === "cross_store"',
      'link.source === "installation"',
      "sourceInstallationId",
      "mappingInputIds",
      "input.ontologyObjectDependency",
      "input.resourceDependency"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace package validation must reject forged linked-product identity, versions, sources, and input mappings (${token})`);
      }
    }
  }
  if (file === "apps/api/src/marketplace/products/marketplace_product_authoring.ts") {
    for (const token of [
      "refreshMarketplaceSourceInputPresets",
      "marketplaceInputPresetSource",
      'kind: "api_name"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace source presets must be refreshed from the governed source dependency (${token})`);
      }
    }
  }
  if (file === "apps/api/src/marketplace/stores/marketplace_store_settings.ts") {
    for (const token of [
      "normalizeMarketplaceStoreTagCategories",
      "Marketplace tag category",
      "requireApprovalForNewVersions",
      "marketplaceProductsWithEffectiveStoreTags",
      "normalizeMarketplaceFeaturedProductIds",
      "Marketplace featured product IDs",
      "must belong to store",
      "normalizeMarketplaceLinkedStoreIds",
      "Marketplace stores cannot link to themselves",
      "must be a local store"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace local-store tags and version approval must remain governed store settings (${token})`);
      }
    }
  }
  if (file === "apps/api/src/marketplace/products/marketplace_linked_products.ts") {
    for (const token of [
      "marketplaceLinkedStoreIdsByStore",
      "linkedStoreIdsByStore",
      'source: sameStore ? "same_store" as const : "cross_store" as const',
      'link.source !== "cross_store"',
      "linkedStoreIds.has(link.upstreamStoreId)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: cross-store linked products must be one-way, locally configured, and derived only from authorized upstream stores (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/foundry-config/foundry_config.ts") {
    for (const token of [
      "marketplaceProductPublicationPolicyIssues(draft)",
      "context.marketplaceProductPublicationPolicy",
      "authoritativePolicy",
      "Marketplace store publication policy infrastructure is unavailable"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace store version approval must be enforced at publication, not only authoring (${token})`);
      }
    }
  }
  if (file === "apps/api/src/marketplace/installation/marketplace_installation_preflight.ts") {
    for (const token of [
      "resolveMarketplaceOntologyPresetTarget",
      "objectType.apiName === apiName"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace portable API-name presets must resolve in the target Ontology (${token})`);
      }
    }
  }
  if (file === "apps/api/src/marketplace/installation/marketplace_installation_entity_limits.ts") {
    for (const token of [
      "object_type: 500",
      "shared_property_type: 500",
      "link_type: 500",
      "action_type: 750",
      "interface: 200",
      "new Set()",
      "ontology_entity_limit_exceeded",
      "MarketplaceError"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace linked installation jobs must enforce the official distinct Ontology entity limits before writes (${token})`);
      }
    }
  }
  if (file === "apps/api/src/marketplace/installation/marketplace_installation_batch.ts") {
    for (const token of [
      "jobStoreIds",
      "jobStoreIds.size > 1",
      "installed or upgraded in one job must come from the same store"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace products installed or upgraded in one job must remain in one Store (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/projects/platform_project_marketplace_lock.ts") {
    for (const token of [
      'installation.installationMode === "production"',
      'installation.installationMode === "singleton"',
      "marketplaceProjectLockMetadata",
      "marketplaceProjectUnlockMetadata",
      "projectAccessIsElevated"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace project locking must cover Production and Singleton with symmetric governed lock and unlock metadata (${token})`);
      }
    }
  }
  if (file === "apps/api/src/marketplace/products/marketplace_auto_upgrade_policy.ts") {
    for (const token of [
      "releaseChannelStability",
      "marketplaceOfficialReleaseChannels",
      "marketplaceOfficialReleaseChannel",
      "marketplaceReleaseChannelAccepts(policy.releaseChannel, version.releaseChannel)",
      "candidateStability >= trackedStability",
      'window.mode === "always_open"',
      "marketplaceInstallationLineageDistance",
      "effectiveScopedPolicies"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace automatic upgrades must preserve hierarchical release channels and installation-scoped settings across upgrade lineages (${token})`);
      }
    }
    if (source.includes("version.releaseChannel === policy.releaseChannel")) {
      errors.push(`${file}: Marketplace automatic upgrades must not reduce hierarchical release channels to exact equality`);
    }
    return;
  }
  if (file === "apps/api/src/marketplace/core/marketplace.ts") {
    if (!source.includes('../installation/marketplace_installation_materialization.js')) {
      errors.push(`${file}: Marketplace core facade must delegate to the cohesive installation materialization domain`);
    }
    if (text.split(/\r?\n/u).length > 40) {
      errors.push(`${file}: Marketplace core facade must remain below 40 lines`);
    }
  }
  if (file === "apps/api/src/marketplace/installation/marketplace_installation_materialization.ts") {
    for (const token of [
      "marketplace_installation_resource_plan.js",
      "marketplace_installation_identity.js",
      "marketplace_catalog_queries.js",
      "marketplace_installation_reconciliation.js"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace core must delegate complete catalog, identity/locking, and resource-plan domains (${token})`);
      }
    }
    if (text.split(/\r?\n/u).length > 1250) {
      errors.push(`${file}: Marketplace installation materialization must remain below 1250 lines`);
    }
    for (const token of [
      "prepareMarketplaceModelResourceInstallation(",
      "prepareMarketplaceAgentResourceInstallation(",
      "prepareMarketplaceWorkshopResourceInstallation(",
      "prepareMarketplaceDataSourceResourceInstallation("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Marketplace installation materialization must not flatten resource-family preparation back into the orchestrator (${token})`);
      }
    }
  }
  if (file === "apps/api/src/marketplace/installation/marketplace_installation_reconciliation.ts") {
    for (const token of [
      "reconcileMarketplaceInstallationInternal",
      "withMarketplaceReconciliationResourceLocks",
      "prepareMarketplaceInstallationResourcePlan",
      "marketplaceInstallationResourcePlanOperations",
      "rollbackMarketplaceFunctionStagedArtifacts",
      "isMarketplaceCommitOutcomeUnknown",
      "marketplaceInstallationEventOperation"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace reconciliation must remain a complete locked, compensating business domain (${token})`);
      }
    }
  }
  if (file === "apps/api/src/marketplace/installation/marketplace_installation_resource_plan.ts") {
    for (const token of [
      "prepareMarketplaceInstallationResourcePlan",
      "marketplaceInstallationResourcePlanOperations",
      "marketplaceInstallationResourcePlanStates",
      "materializeMarketplaceDeveloperApplications"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace resource plan must own the complete non-governed resource transaction (${token})`);
      }
    }
  }
  if (file === "apps/api/src/marketplace/products/marketplace_product_transfer.ts") {
    for (const token of [
      'algorithm: "hmac-sha256"',
      'algorithm: "ed25519"',
      "createPrivateKey",
      "trustedKeyIds",
      "trusted keyring",
      "timingSafeEqual",
      'sourceStore.kind !== "local"',
      'targetStore.kind !== "local"',
      "marketplaceProductVersionPolicy",
      "marketplaceProductImportProvenance",
      "at least 32 bytes"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace product transfer must verify signatures, local-store scope, recall, provenance, and signing infrastructure (${token})`);
      }
    }
  }
  if (file === "apps/api/src/marketplace/products/marketplace_product_transfer_download.ts") {
    for (const token of [
      'randomBytes(32).toString("base64url")',
      "MARKETPLACE_PRODUCT_TRANSFER_DOWNLOAD_TTL_MS",
      "MARKETPLACE_PRODUCT_TRANSFER_MAX_PENDING_DOWNLOADS",
      "MARKETPLACE_PRODUCT_TRANSFER_MAX_PENDING_BYTES",
      "entry.actor !== normalizedScope.actor",
      "entry.projectId !== normalizedScope.projectId",
      "entry.organizationId !== normalizedScope.organizationId",
      "entry.spaceId !== normalizedScope.spaceId",
      "remove(token)",
      "410"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace product exports must remain bounded, short-lived, one-time, and bound to exact authenticated scope (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/control_plane_services.ts") {
    for (const token of [
      "service.preflightInstall(",
      "result.manualActionRequired.push(",
      "Marketplace auto-upgrade requires manual input or validation review",
      "Marketplace auto-upgrade policy requires installationId",
      "installationId: installation.installationId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace automatic upgrades must stop for manual action before creating an installation command (${token})`);
      }
    }
    for (const token of [
      "productTransferReadiness: async",
      "releaseReadiness: async",
      "marketplaceProductTransferInfrastructureReadiness(",
      "marketplaceReleaseReadiness("
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace control plane must delegate transfer and release readiness to the cohesive readiness domain (${token})`);
      }
    }
    for (const token of [
      "marketplaceLinkedStoreIdsByStore(remoteAccess.stores)",
      "const authoringCatalog = await effectiveCatalog(filters)",
      "marketplaceLinkedStoreIdsByStore(authoringCatalog.stores)",
      "[preview.product]",
      "{ linkedStoreIdsByStore }"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace catalog projection must apply governed one-way store links when deriving dependencies (${token})`);
      }
    }
    for (const token of [
      "marketplaceInstallationOntologyEntityAssessment(",
      "assertMarketplaceInstallationOntologyEntityLimits(",
      "ontologyEntityAssessment.issues.length"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace batch preflight and execution must fail fast on official Ontology entity limits (${token})`);
      }
    }
  }
  if (file === "apps/api/src/marketplace/core/marketplace_release_readiness.ts") {
    for (const token of [
      "persistence.ping()",
      "marketplaceCatalog",
      "listCurrentEntriesPage(",
      "listMarketplaceInstallationsPage(",
      "listPublishedDrafts(",
      "blobStore.listPage",
      "marketplaceProductTransferSigner(",
      "catalogProbe()",
      "schedulerStatus?.()",
      "status.started",
      "status.lastError"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace release readiness must use real persistence, package, signing, and scheduler probes (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/marketplace.ts") {
    if (!source.includes("handleMarketplaceInstallationRoutes(")) {
      errors.push(`${file}: marketplace installation lifecycle must be delegated to the dedicated route module`);
    }
    if (source.includes("projectId: filters.projectId || requestBody.projectId")) {
      errors.push(`${file}: marketplace installation writes must not fall back from route scope to body projectId`);
    }
    for (const token of [
      "MARKETPLACE_OPERATIONS.readLocalStore",
      "MARKETPLACE_OPERATIONS.linkToLocalStore",
      "MARKETPLACE_OPERATIONS.createLocalStore",
      "MARKETPLACE_OPERATIONS.editLocalStore",
      "MARKETPLACE_OPERATIONS.createProduct",
      "MARKETPLACE_OPERATIONS.editProduct",
      "MARKETPLACE_OPERATIONS.uploadAttachment",
      "MARKETPLACE_OPERATIONS.exportProduct",
      "MARKETPLACE_OPERATIONS.importProduct",
      "MARKETPLACE_OPERATIONS.getResourceFiles"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace HTTP routes must enforce official operations after project/store authorization (${token})`);
      }
    }
    for (const token of [
      '"/api/marketplace/release-readiness"',
      "marketplace.releaseReadiness(",
      "MarketplaceReleaseReadinessResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace release readiness must be exposed through an owner-authorized project route (${token})`);
      }
    }
    for (const token of [
      "const editsStoreDefinition",
      "requestBody.featuredProductIds !== undefined",
      "const editsStoreLinks",
      'mode: editsStoreDefinition ? "write" : "read"',
      "MARKETPLACE_OPERATIONS.editLocalStore",
      "MARKETPLACE_OPERATIONS.linkToLocalStore"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace store settings must authorize ordinary edits and viewer-default store links independently (${token})`);
      }
    }
    for (const token of [
      '"/api/marketplace/product-exports/:downloadToken"',
      "marketplace.downloadProductExport(",
      '"Cache-Control": "private, no-store, max-age=0"',
      "MARKETPLACE_OPERATIONS.exportProduct"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace product export files must use a no-store, operation-authorized download route (${token})`);
      }
    }
    return;
  }
  if (file === "apps/api/src/routes/marketplace_installation_routes.ts") {
    for (const token of [
      "MARKETPLACE_OPERATIONS.installFromLocalStore",
      "MARKETPLACE_OPERATIONS.useResourceAsInput",
      "MARKETPLACE_OPERATIONS.installIn",
      "requireMarketplaceInstallMutationOperations"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace installation routes must enforce source, input, and target operations (${token})`);
      }
    }
    for (const token of [
      '"/api/marketplace/installations/:installationId/lock-project"',
      "marketplace.lockInstallationProject(",
      "marketplace project lock requires project owner access",
      "marketplace.unlockInstallationProject(",
      "marketplace project unlock requires project owner access"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace installation settings must expose owner-authorized Lock down and Unlock operations (${token})`);
      }
    }
    for (const token of [
      "access.spaceId !== primary.spaceId",
      "installations included in one job must target projects in the same space",
      "linked installation references must remain in the same space"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace installation jobs and external references must use trusted same-Space project scope (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/foundry_config.ts") {
    for (const token of [
      "publishingDraft.payload.marketplaceProduct",
      "MARKETPLACE_OPERATIONS.finalizeProduct",
      '"marketplace product publication"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace product publication must require the finalize-block-set operation (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/marketplace/useMarketplaceController.tsx") {
    for (const token of [
      "MARKETPLACE_OPERATION.exportProduct",
      "MARKETPLACE_OPERATION.linkToLocalStore",
      "canLinkMarketplaceStores",
      "MarketplaceReleaseReadinessResponse",
      "canExportMarketplaceProduct",
      "checkMarketplaceReleaseReadiness"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace UI must expose operation-aware release checks without replacing server authorization (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/marketplace/useMarketplaceGovernanceActions.ts") {
    for (const token of [
      'withProjectIdQuery("/api/marketplace/release-readiness"',
      "anchor.href = result.downloadUrl"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace UI must expose operation-aware release checks without replacing server authorization (${token})`);
      }
    }
    if (source.includes("JSON.stringify(result.artifact")) {
      errors.push(`${file}: Marketplace UI must download the server-hosted short-lived export rather than materializing the signed artifact from the command response`);
    }
  }
  if (file === "apps/foundry-web/src/features/marketplace/MarketplaceView.tsx") {
    for (const token of [
      "<MarketplacePublishingCenter",
      "readiness={releaseReadiness}",
      "onRecheck={() => void checkMarketplaceReleaseReadiness()}"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace UI must expose operation-aware release checks without replacing server authorization (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/marketplace/publishing/MarketplacePublishingCenter.tsx") {
    for (const token of [
      'className="marketplace-publishing__checks"',
      'i18n.t("marketplace.publishing.releaseReadiness")',
      "readiness.checks.map"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace Publishing Center must render authoritative release-readiness evidence (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/marketplace/dialogs/MarketplaceStoreSettingsDialog.tsx") {
    for (const token of [
      "canLinkStores",
      "canEditStore",
      "linkedStoreIds",
      "canLinkStores ? <section",
      "canEditStore ? <section",
      'candidate.kind === "local"',
      "candidate.storeId !== store.storeId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Marketplace store-link settings must remain permission-aware, local-only, and one-way (${token})`);
      }
    }
  }
  if (file !== "apps/api/src/routes/marketplace_installation_routes.ts") return;
  for (const token of [
    "if (!filters.projectId)",
    "marketplace installation requires projectId",
    "requestBody.projectId && requestBody.projectId !== filters.projectId",
    "marketplace installation projectId does not match request scope",
    "mode: \"write\"",
    "installedBy: access.actor"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: marketplace installation writes must be authorized by explicit route project scope (${token})`);
    }
  }
}
export function checkSqlStudioBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "packages/shared/src/sql_studio.ts") {
    for (const token of [
      "SqlStudioWorkspaceResponse",
      "SqlStudioExecuteRequest",
      "SqlStudioExecuteResponse",
      "SqlStudioWorksheetSaveRequest",
      "SqlStudioWorksheetSaveResponse",
      "SqlStudioAiSuggestionResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio shared contract must own API request/response DTOs (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/sql-studio/platform_sql_studio.ts") {
    for (const token of [
      "#shared/sql-studio",
      "PlatformSqlStudioService",
      "createSqlStudioService",
      "workspace:",
      "execute:",
      "saveWorksheet:",
      "aiSuggestion:",
      "dataConnectionMirrorTables("
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio backend service must own project-scoped workspace, execution, worksheet, and AI suggestion operations (${token})`);
      }
    }
    for (const token of ["IncomingMessage", "ServerResponse", "sendJson", "readJsonBody", "sendRouteError", "HttpRouteError", "../http", "../../http", "../route_helpers"]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio service must stay independent from HTTP route handling (${token})`);
      }
    }
    if (source.includes("if (!scopedProjectId) return DEFAULT_PROJECT")) {
      errors.push(`${file}: SQL Studio service must require explicit projectId instead of falling back to a default project`);
    }
    for (const token of [
      "mergeDataConnectionMirrorTables",
      ".catch(() => null)",
      "const rowBackedTables",
      "if (!audit) return []",
      "RAW_TABLE_IDS",
      "RAW_TABLE_RIDS",
      "rawTables(",
      "objectTypeRows(",
      "objectTypeTableForSql(",
      "worksheet-service-visits-snapshot",
      "defaultSnapshotCreateTableSql"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio must not inject static data tables/default worksheets or rebuild Data Connection tables through legacy and swallowed-failure paths (${token})`);
      }
    }
    for (const token of ["DATA_CONNECTION_MIRROR_SAMPLE_LIMIT", "DATA_CONNECTION_MIRROR_RESOURCE_SEARCH_LIMIT", "DATA_CONNECTION_MIRROR_CHECKPOINT_LIMIT", "rows.slice(0, 72)"]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio must not silently truncate authoritative mirror rows (${token})`);
      }
    }
    for (const token of [
      "deterministicSqlSuggestion",
      "monthlyVisitsQuerySql",
      "monthlyVisitsCompletionRateQuerySql",
      "franchiseeObjectTypeQuerySql",
      '...["service_visits", "franchisees", "contracts"]',
      "Reference SQL shape:"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio AI and lineage must derive only from active project evidence (${token})`);
      }
    }
    for (const token of [
      'replace(/^```(?:json)?\\s*/iu, "")',
      'indexOf("{")',
      'lastIndexOf("}")',
      "trimmed.slice(start, end + 1)"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio AI responses must satisfy the structured JSON contract exactly (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/sql-studio/platform_sql_studio_workspace.ts") {
    for (const token of [
      "PlatformPersistenceService",
      "persistenceNamespace",
      "projectContextForScope",
      "stateForProject",
      "persistState",
      "writeBatch",
      "dedicated.listHistory(namespace, project.id, tenant)",
      'kind: "sql-studio.history.append"',
      "assertValidPersistedWorksheet",
      '!("savedResultTable" in payload)',
      '!("savedBuild" in payload)'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio workspace module must own project-scoped persistence and state validation (${token})`);
      }
    }
    for (const token of ["normalizeWorksheetVersions", "payload.savedResultTable ?? null", "payload.savedBuild ?? null"]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio must not normalize or default incomplete persisted workspace state (${token})`);
      }
    }
    if (!source.includes("sql studio access requires projectId")) {
      errors.push(`${file}: SQL Studio service must reject unscoped workspace access`);
    }
  }
  if (file === "apps/api/src/platform/sql-studio/platform_sql_studio_data_sql.ts") {
    for (const token of ["historyItems = [historyItem, ...state.historyItems]"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio execution history must append through the workspace persistence boundary (${token})`);
      }
    }
    if (/historyItems\s*=\s*\[historyItem,\s*\.\.\.state\.historyItems\]\.slice\s*\(/u.test(source)) {
      errors.push(`${file}: SQL Studio must not truncate durable execution history inside workspace state`);
    }
  }
  if (file === "apps/api/src/platform/sql-studio/platform_sql_studio_object_sql.ts") {
    for (const token of [
      "filters?.principal?.id",
      "sql_studio.object_principal_unavailable",
      "principal: filters.principal"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio Object mode must propagate the complete authoritative principal (${token})`);
      }
    }
    if (source.includes("groups: filters.actorGroups") || source.includes('source: "verified_session"')) {
      errors.push(`${file}: SQL Studio Object mode must not reconstruct a partial principal from actor filters`);
    }
  }
  if (file === "apps/api/src/platform/sql-studio/platform_sql_studio_mirror_tables.ts") {
    for (const token of [
      "Project Resource search is required for Data Connection SQL tables",
      "Data Connection checkpoint persistence is required for SQL tables",
      "dataConnectionMirrorTablesFromProjectResources",
      "listAllMirrorOutputResources",
      "searchResources({",
      "listSourceMirrorCheckpointsPage",
      "listAllActiveMirrorRows",
      "activeCount !== rows.length"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio Data Connection tables must resolve through authoritative project resources and checkpoint persistence (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/sql_studio.ts") {
    requireProjectScopedRouteAccess(file, source, errors, "SQL Studio", [
      "requireSqlStudioProjectAccess(request, context, url, \"write\")",
      "context.sqlStudio.execute",
      "context.sqlStudio.saveWorksheet"
    ]);
    for (const token of [
      "PlatformSqlStudioService",
      "projectContextFiltersFromUrl",
      "requireRouteProjectAccess",
      "access.accessOptions",
      "principal: access.principal",
      "context.sqlStudio.workspace",
      "context.sqlStudio.execute",
      "context.sqlStudio.saveWorksheet",
      "context.sqlStudio.aiSuggestion",
      "sqlStudioExecuteRequestSchema",
      "sendJson"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio route must be a thin adapter over PlatformSqlStudioService (${token})`);
      }
    }
    for (const token of [
      "../platform/sql-studio/platform_sql_studio.js",
      "monthlyVisitsTable",
      "monthlyVisitsQuerySql",
      "rawTables",
      "savedWorksheets",
      "interface SqlStudioWorkspace",
      "const PROJECT",
      "function executeSql(",
      "function saveWorksheet(",
      "const worksheet = saveWorksheet"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio route must not own demo workspace state or response DTOs (${token})`);
      }
    }
    if (source.includes("context.auth && !filters.projectId")) {
      errors.push(`${file}: SQL Studio route must require projectId regardless of auth configuration`);
    }
  }
  if (file === "apps/foundry-web/src/features/sql-studio/controller/SqlStudioController.tsx") {
    for (const token of ["SQL_STUDIO_OBJECT_TYPE_TABLES", 'selectSourceMode("objectTypes")']) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio must not advertise or synthesize Object mode without an authoritative object-instance query service (${token})`);
      }
    }
    for (const token of ["Gena Coblentz", "localMetadataAdded", "localTags", "historyLoading", "(master)"]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio must render persisted dataset metadata and history without local fake values (${token})`);
      }
    }
    for (const token of [
      'const parentNodes = ["service_visits", "franchisees", "contracts"]',
      '?? "Monthly Visits Summary"',
      '?? "169"',
      '?? 5',
      "showHiddenParents\", { count: 3",
      "uploadedDataset\", { count: 3",
      'i18n.t("sqlStudio.dataset.noMonitors")'
      ,
      'i18n.t("sqlStudio.dataset.enterDescription")',
      'onDatasetTabChange("health")',
      'handleDatasetTabClick("health")',
      'setPreviewAboutTab("schedules")'
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio lineage must render only persisted nodes, edges, and table metadata (${token})`);
      }
    }
    for (const token of ["datasetLoading", "buildLoading", "lineageLoading", "rebuildQueued", "setRebuildQueued", "loadingFolderId"]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio must not simulate loading or rebuild state with browser timers (${token})`);
      }
    }
    if (!source.includes("#shared/sql-studio") || !source.includes("SqlStudioWorkspaceResponse")) {
      errors.push(`${file}: SQL Studio UI must consume shared API contracts from #shared/sql-studio`);
    }
    for (const token of ["withProjectIdQuery", "projectContextId", "currentProjectId", "scopedSqlStudioPath"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio UI must keep API calls scoped to the active project (${token})`);
      }
    }
    for (const token of ["interface SqlStudioWorkspace", "interface SqlStudioExecuteResponse", "interface SqlStudioSaveWorksheetResponse", "interface SqlStudioAiSuggestionResponse"]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio UI must not duplicate backend response DTOs (${token})`);
      }
    }
    for (const token of [
      "sql?: string",
      "persisted?.sql",
      "typeof persisted?.sql",
      "scratchSql?: string",
      "worksheetDrafts?: Record<string, string>",
      "persisted?.scratchSql",
      "persisted?.worksheetDrafts",
      "sqlStudioScratchSqlForSession",
      "normalizeSqlStudioWorksheetDrafts"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio session storage must not persist worksheet SQL text in browser-local storage (${token})`);
      }
    }
    if (/sourceMode,\s*sql,\s*visibleWorksheetIds/u.test(source)) {
      errors.push(`${file}: SQL Studio session storage must keep UI session preferences only, not SQL text`);
    }
    if (!source.includes("sqlStudio.projectRequired")) {
      errors.push(`${file}: SQL Studio UI must require an active project before loading workspace state`);
    }
    for (const token of ["setWorkspace(null)", "setWorksheetDrafts({})", "clearExecutionContext()"] ) {
      if (!source.slice(source.indexOf(".catch((error: unknown)"), source.indexOf(".finally(() =>")).includes(token)) {
        errors.push(`${file}: SQL Studio workspace load failure must clear stale authoritative and editor state (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/sql-studio/model/sqlStudioTypes.ts") {
    for (const token of ["scratchSql?: string", "worksheetDrafts?: Record<string, string>"]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio persisted session contract must contain UI preferences only (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/sql-studio/model/sqlStudioSession.ts") {
    for (const token of ["sqlStudioScratchSqlForSession", "normalizeSqlStudioWorksheetDrafts", "persisted?.scratchSql", "persisted?.worksheetDrafts"]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio session helpers must not restore SQL text from browser storage (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/sql-studio/model/sqlStudioFormatters.ts") {
    for (const token of ['resourceType: "dataset"', "dataConnectionSyncId", "sqlStudioTablePreviewTable"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL-to-Dataset Preview handoff must preserve dataset identity and sync correlation (${token})`);
      }
    }
    if (source.includes('resourceType: "upload-files"') || source.includes("fileCount: 1")) {
      errors.push(`${file}: SQL datasets must not be represented as synthetic uploaded files`);
    }
    if (source.includes("createdAt: table.updatedAt")) {
      errors.push(`${file}: SQL dataset creation time must come from the table contract, not its update time`);
    }
    for (const token of ["ontologize.palantirfoundry.com", 'branch: "master"', 'transactionView: "current"', "schemaVersion:"]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL dataset details must not synthesize external preview routes or version contracts (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/sql-studio/SqlStudioPanels.tsx") {
    for (const token of ["Gena Coblentz", "localMetadataAdded", "localTags", "historyLoading", "(master)"]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio must render persisted dataset metadata and history without local fake values (${token})`);
      }
    }
    for (const token of [
      "Monthly Visit Pipeline",
      "Franchisee Service Actions",
      "Visit Completion Logic",
      "Taylor Gregoire-Wright",
      "loadingItems",
      "locationReady",
      'const recordsRead = stage ===',
      'const recordsWritten = stage ===',
      'i18n.t("sqlStudio.demo.todayAt"',
      "DatasetJobSpecDetails",
      'i18n.t("sqlStudio.sharePanel.ownerName")',
      'i18n.t("sqlStudio.sharePanel.platformTeam")'
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio project, dataset, and build views must use workspace/build evidence instead of demo state (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/sql-studio/SqlStudio.tsx") {
    for (const token of ["monthlyVisitsSummaryLabel", "accessDetailsOpen", 'i18n.t("sqlStudio.sharePanel.ownerName")', 'i18n.t("sqlStudio.sharePanel.platformTeam")']) {
      if (source.includes(token)) {
        errors.push(`${file}: SQL Studio headers must not synthesize dataset titles or access-control claims (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/dataset-preview/domain/datasetPreviewModel.ts") {
    if (!source.includes("emptyDatasetPreview") || source.includes("fallbackDatasetPreview")) {
      errors.push(`${file}: unavailable Dataset Preview data must stay explicitly empty instead of using synthesized rows`);
    }
    for (const token of ["isDatasetPreviewComparisonCandidate", 'rowComparison: "available" | "unavailable"', "identityColumnId"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Dataset Preview comparison must prove schema compatibility and stable row identity (${token})`);
      }
    }
    if (source.includes("Array.from({ length: comparedPreviewRows") || source.includes("identity: `#${index + 1}`")) {
      errors.push(`${file}: Dataset Preview comparison must never align rows by preview position`);
    }
  }
  if (file === "apps/foundry-web/src/features/dataset-preview/app/DatasetPreviewApp.tsx") {
    for (const token of [">master<", 'i18n.t("logic.notionalStrip"', "resource.fileCount || 1", "loading ? 1 : 0"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Dataset Preview must not synthesize branch, source, file-count, or health status claims (${token})`);
      }
    }
    for (const token of ["apiGet", "apiFetch", "apiPatch", 'shared/api']) {
      if (source.includes(token)) {
        errors.push(`${file}: Dataset Preview app must delegate HTTP requests to capability clients (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/dataset-preview/integrations/sql-studio/datasetPreviewSqlStudioClient.ts") {
    if (!source.includes("isDatasetPreviewComparisonCandidate(table, sqlStudioTablePreviewTable(candidate))")) {
      errors.push(`${file}: Dataset Preview must exclude schema-incompatible comparison candidates`);
    }
  }
  if (file === "apps/foundry-web/src/features/dataset-preview/surfaces/tabs/DatasetMainTabPanel.tsx") {
    for (const token of ["historyRuns.map", "run.runId", "run.syncName"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Dataset Preview history must render persisted Data Connection runs (${token})`);
      }
    }
    for (const token of ["dataConnectionMirrorHistoryItems", "datasetPreview.history.updated", "datasetPreview.history.imported", "datasetPreview.history.created"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Dataset Preview history must not synthesize activity from current preview metadata (${token})`);
      }
    }
    for (const token of ["setTags(", "setCustomMetadata(", 'i18n.t("datasetPreview.enterDescription")', 'i18n.t("datasetPreview.noMonitors")']) {
      if (source.includes(token)) {
        errors.push(`${file}: Dataset Preview must not expose browser-local metadata edits or unsupported resource claims (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/shared/services/dataConnectionClient.ts") {
    const operationHistory = source.slice(source.indexOf("loadDataConnectionOperationHistory"), source.indexOf("requestDataConnectionOperation"));
    if (operationHistory.includes("Promise.allSettled") || operationHistory.includes('operations: []') || operationHistory.includes('runs: []')) {
      errors.push(`${file}: Data Connection operation history failures must propagate instead of becoming empty history`);
    }
  }
}

export function checkModelStudioBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/routes/model_studio.ts") {
    for (const token of [
      "../core/runtime/platform_runtime_services.js",
      "PlatformModelStudioService",
      "modelStudioProjectScopeFromUrl",
      "modelStudioTrainingJobScopeFromUrl",
      "context.modelStudio.workspace",
      "context.modelStudio.createTrainingJob",
      "ModelStudioWorkspaceResponse",
      "ModelStudioRuntimeResponse",
      "ModelStudioTrainingJobCreateResponse",
      "ModelStudioModelVersionPromoteResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Model Studio route must be a thin adapter over the core runtime service contract (${token})`);
      }
    }
    if (source.includes("sendJson(response, {\n        ok: true,\n        kind: \"model_studio_runtime\"")) {
      errors.push(`${file}: Model Studio route must not duplicate runtime response DTOs inline`);
    }
    if (source.includes("../platform/models/platform_model_studio.js")) {
      errors.push(`${file}: Model Studio route must not import the concrete service implementation type`);
    }
  }
    if (file === "apps/api/src/platform/models/platform_model_studio.ts") {
      for (const token of [
        "../../core/runtime/platform_runtime_services.js",
        "PlatformModelStudioService",
        "createPlatformModelStudioService"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Model Studio implementation must implement the core runtime service contract (${token})`);
      }
    }
      if (source.includes("export interface PlatformModelStudioService")) {
        errors.push(`${file}: Model Studio implementation must not duplicate the PlatformModelStudioService contract`);
      }
    }
    if (file === "apps/api/src/platform/models/platform_model_studio_request_model.ts") {
      for (const token of ["seedDataset", "seedEvaluationDataset", "platform_model_studio_seed"]) {
        if (source.includes(token)) {
          errors.push(`${file}: Model Studio training job creation must require explicit dataset references instead of seed dataset fallback (${token})`);
        }
      }
      if (!source.includes('normalizeDatasetReference(request.inputDataset, filters, "inputDataset")') || !source.includes("model studio training job creation requires ${label}")) {
        errors.push(`${file}: Model Studio training job creation must reject missing inputDataset`);
      }
    }
    if (file === "packages/shared/src/models.ts") {
    for (const token of [
      "ModelStudioWorkspaceResponse",
      "ModelStudioRuntimeResponse",
      "ModelStudioTrainingJobCreateResponse",
      "ModelStudioModelVersionPromoteResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared Model Studio contract must include API response DTO ${token}`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/model-studio/modelStudioScope.ts") {
    for (const token of [
      "withProjectIdQuery",
      "withProjectResourceQuery",
      "MODEL_RESOURCE_TYPE",
      "MODEL_TRAINING_JOB_RESOURCE_TYPE",
      "modelStudioTrainingBindingForCreate"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Model Studio frontend scope helper must preserve project/resource API scoping (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/features/model-studio/controllers/useModelDetailController.ts") {
    for (const token of [
      "createModelStudioPipelineResource",
      "modelStudioPipelineWorkspaceState",
      "savePipelineWorkspaceState",
      "withProjectResourceQuery"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Model Studio must initialize created Pipeline resources through the platform workspace API (${token})`);
      }
    }
    for (const token of [
      "MODEL_STUDIO_PIPELINE_BOOTSTRAP_STORAGE_KEY",
      "platform-model-studio-pipeline-bootstrap",
      "window.localStorage",
      "localStorage.setItem"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Model Studio must not pass Pipeline bootstrap state through browser-local storage (${token})`);
      }
    }
  }
}

export function checkAnalysisBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/core/runtime/platform_runtime_services.ts") {
    for (const token of [
      "./platform_runtime_object_services.js",
      "PlatformAnalysisWorkspaceOptions",
      "PlatformAnalysisService",
      "analysis?: PlatformAnalysisService"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: core runtime services must re-export the canonical Analysis service contract (${token})`);
      }
    }
    if (source.includes("export interface PlatformAnalysisService")) {
      errors.push(`${file}: Analysis service contracts must be owned only by platform_runtime_object_services.ts`);
    }
    if (source.includes("../../platform/analysis/platform_analysis.js")) {
      errors.push(`${file}: core runtime services must not import Analysis contracts from the concrete implementation`);
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_object_services.ts") {
    for (const token of [
      "#shared/analysis",
      "export interface PlatformAnalysisWorkspaceOptions extends PlatformObjectSetAccessRequest",
      "export interface PlatformAnalysisService",
      "workspace(options?: PlatformAnalysisWorkspaceOptions)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: canonical object runtime contracts must own the Analysis service contract (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/analysis/platform_analysis.ts") {
    for (const token of [
      "../../core/runtime/platform_runtime_services.js",
      "PlatformAnalysisService",
      "PlatformAnalysisWorkspaceOptions",
      "createPlatformAnalysisService"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Analysis implementation must implement the core runtime service contract (${token})`);
      }
    }
    for (const token of ["export interface PlatformAnalysisService {", "export interface PlatformAnalysisWorkspaceOptions {"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Analysis implementation must not duplicate the core runtime service contract (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/analysis.ts") {
    for (const token of [
      "../core/runtime/platform_runtime_services.js",
      "PlatformAnalysisService",
      "context.analysis.workspace",
      "projectContextFiltersFromUrl"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Analysis route must depend on the core runtime service contract (${token})`);
      }
    }
    if (source.includes("../platform/analysis/platform_analysis.js")) {
      errors.push(`${file}: Analysis route must not import concrete Analysis implementation types`);
    }
  }
}

export function checkApplicationRegistryBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "apps/api/src/core/runtime/platform_runtime_services.ts") {
    for (const token of [
      "#shared/applications",
      "PlatformApplicationRegistryService",
      "list(options?: PlatformProjectContextFilters",
      "applications?: PlatformApplicationRegistryService"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: core runtime services must own the Application Registry service contract (${token})`);
      }
    }
    if (source.includes("../../platform/applications/platform_applications.js")) {
      errors.push(`${file}: core runtime services must not import Application Registry contracts from the concrete implementation`);
    }
  }
  if (file === "apps/api/src/platform/applications/platform_applications.ts") {
    for (const token of [
      "../../core/runtime/platform_runtime_services.js",
      "PlatformApplicationRegistryService",
      "createPlatformApplicationRegistryService"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Application Registry implementation must implement the core runtime service contract (${token})`);
      }
    }
    if (source.includes("export interface PlatformApplicationRegistryService {")) {
      errors.push(`${file}: Application Registry implementation must not duplicate the core runtime service contract`);
    }
  }
  if (file === "apps/api/src/routes/applications.ts") {
    for (const token of [
      "../core/runtime/platform_runtime_services.js",
      "PlatformApplicationRegistryService",
      "context.applications.list",
      "context.applications.get",
      "projectContextFiltersFromUrl"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Application Registry route must depend on the core runtime service contract (${token})`);
      }
    }
    if (source.includes("../platform/applications/platform_applications.js")) {
      errors.push(`${file}: Application Registry route must not import concrete implementation types`);
    }
  }
  if (file === "apps/api/src/platform/applications/platform_application_workbench.ts") {
    if (source.includes("INTERNAL_PLATFORM_PROJECT_ID")) {
      errors.push(`${file}: Application Workbench must not default missing projectId to the internal platform project`);
    }
    if (source.includes("existing?.projectId ?? INTERNAL_PLATFORM_PROJECT_ID")) {
      errors.push(`${file}: Application Workbench create/update must require explicit project scope instead of internal project fallback`);
    }
    if (!source.includes("application workbench save requires projectId")) {
      errors.push(`${file}: Application Workbench must reject save requests without an explicit or existing projectId`);
    }
    for (const token of ["PlatformTenantScope", "platformTenantScope", "...tenant"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Application Workbench reads, writes, and audit events must preserve tenant scope (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/model-resources/platform_model_resource_registry.ts") {
    for (const token of ["PlatformTenantScope", "modelResourceTenant(options, tenantScope)", "...tenant"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Model Resource registry reads, writes, and audit events must preserve tenant scope (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/logic/platform_logic_eval_comparisons.ts") {
    for (const token of ["PlatformTenantScope", "platformTenantScope(tenantScope)", "...tenant"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Logic eval comparison reads, writes, and audit events must preserve tenant scope (${token})`);
      }
    }
  }
}

export function checkCodeRouteProjectScopeBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file !== "apps/api/src/routes/code.ts" && file !== "apps/api/src/routes/foundry_code.ts") return;
  if (source.includes("projectId: projectId || displayName")) {
    errors.push(`${file}: Code route project scope must not use projectName/displayName as projectId`);
  }
  if (!source.includes("if (!projectId) return undefined")) {
    errors.push(`${file}: Code route project scope must require an explicit projectId`);
  }
}

export function checkProjectServiceBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "packages/shared/src/projects.ts") {
    for (const token of [
      "PlatformProjectRecord",
      "PlatformProjectResourceRecord",
      "PlatformProjectResourceFileResponse",
      "PlatformProjectResourceFileListResponse",
      "PlatformProjectCreateRequest",
      "PlatformProjectResourceCreateRequest",
      "PlatformProjectResourceUpdateRequest"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared Project API contract must own project DTOs used by API and foundry-web (${token})`);
      }
    }
    for (const token of ["projectIdOrManufacturingDemo", "stringProjectId(value) || MANUFACTURING_DEMO_PROJECT.projectId"]) {
      if (source.includes(token)) {
        errors.push(`${file}: shared project helpers must not default missing projectId to the manufacturing demo project (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/projects/platform_project_contract.ts") {
    for (const token of [
      "#shared/projects",
      "PlatformProjectRecord",
      "PlatformProjectResourceRecord",
      "PlatformProjectService",
      "PlatformProjectResourceFileResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Project service contract must own project/resource records, responses, and service interface (${token})`);
      }
    }
    for (const token of ["appendFile", "readFile", "writeFile", "PlatformPersistenceService", "createPlatformProjectService"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Project service contract must stay independent from persistence and implementation details (${token})`);
      }
    }
    if (source.includes("./platform_project_resource_file_persistence.js")) {
      errors.push(`${file}: Project service contract must own resource file metadata instead of importing it from persistence`);
    }
  }
  if (file === "apps/foundry-web/src/types.ts") {
    if (!source.includes("#shared/projects")) {
      errors.push(`${file}: foundry-web Project API DTOs must be re-exported from #shared/projects`);
    }
    for (const token of [
      "export type PlatformProjectRecord =",
      "export type PlatformProjectResourceRecord =",
      "export type PlatformProjectResourceTypeDescriptor =",
      "export type PlatformProjectListResponse =",
      "export type PlatformProjectResourceFileListResponse ="
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: foundry-web must not duplicate Project API DTOs locally (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/projects/platform_projects.ts") {
    for (const token of [
      "./platform_project_contract.js",
      "createPlatformProjectService",
      "builtInProjectResourceRecords",
      "SQL_STUDIO_PROJECT_LOCATION",
      "raw_data.clients"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Project service implementation must own project resources, including SQL Studio built-in resources, behind the service contract (${token})`);
      }
    }
    if (source.includes("export interface PlatformProjectService {")) {
      errors.push(`${file}: Project service implementation must not duplicate the PlatformProjectService contract`);
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_services.ts") {
    if (!source.includes("../../platform/projects/platform_project_contract.js") || source.includes("../../platform/projects/platform_projects.js")) {
      errors.push(`${file}: core runtime services must import Project service contracts from platform_project_contract, not the implementation`);
    }
  }
  const importStatements = source.match(/\bimport[\s\S]*?from\s+["'][^"']+["'];?/g) ?? [];
  for (const statement of importStatements) {
    if (
      statement.includes("platform_projects.js") &&
      (/\bimport\s+type\b/.test(statement) || /\btype\s+PlatformProject/.test(statement))
    ) {
      errors.push(`${file}: Project records and service types must be imported from platform_project_contract, not platform_projects`);
    }
  }
}

export function checkScenarioRunTargetBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "packages/shared/src/ai.ts") {
    for (const token of [
      "AiScenarioRunExecutionTarget",
      "AiScenarioRunTargetValidationResult",
      "savedObjectSetId?: string",
      "executionTarget?: AiScenarioRunExecutionTarget",
      "objectPreview?: AiScenarioRunSavedObjectPreview"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: scenario run contract must support validated saved ObjectSet execution targets (${token})`);
      }
    }
  }
  if (isPlatformRouteContributionSource(file)) {
    if (!source.includes("function aiRoute")) {
      errors.push(`${file}: AI scenario routes must use a runtime-aware contribution so target validation can use core.objects`);
    }
    if (!source.includes('runtimeCapabilityService(runtime, "core.objects", "objects")')) {
      errors.push(`${file}: AI scenario route contribution must pass core.objects for saved ObjectSet target validation`);
    }
  }
  if (file === "apps/api/src/routes/ai.ts") {
    for (const token of ["validateAiScenarioRunTarget", "objects?: PlatformObjectService", "executionTarget", "savedObjectSetTargetPolicy", "targetPolicy"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: scenario run route must validate and enrich saved ObjectSet execution targets (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/objects/saved_object_target_preview.ts") {
    for (const token of [
      "savedObjectTargetPreview",
      "TARGET_PREVIEW_PROPERTY_KEYS",
      "properties[key]",
      '"Number"',
      '"UsageLinkID"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: saved ObjectSet execution previews must use a bounded target-property allowlist (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/scenarios/scenario_run_target_validation.ts") {
    for (const token of ["savedObjectSetId", "loadSavedObjectSetTarget", "scenarioAcceptsObjectType", "free-text target", "requireSavedObjectSet", "savedObjectSetExecutionTarget"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: scenario run target validation must verify saved ObjectSets and ontology object types (${token})`);
      }
    }
    if (source.includes("properties: record.properties")) {
      errors.push(`${file}: scenario execution target previews must use saved_object_target_preview.ts instead of full object properties`);
    }
  }
  if (file === "apps/api/src/platform/objects/object_set_target_validation.ts") {
    for (const token of ["getSavedObjectSet", "objectPreview", "savedObjectTargetPreview"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: shared saved ObjectSet target validation helper must verify and preview saved ObjectSet execution targets (${token})`);
      }
    }
    if (source.includes("properties: record.properties")) {
      errors.push(`${file}: saved ObjectSet execution target previews must use saved_object_target_preview.ts instead of full object properties`);
    }
  }
  if (file === "apps/api/src/presets/platform_core_runtime_ai.ts") {
    if (!source.includes("executionTarget")) {
      errors.push(`${file}: source-neutral platform scenario runs must emit the execution target contract`);
    }
    for (const token of [
      "persistPlatformScenarioRun",
      "listPlatformScenarioRuns",
      "getPlatformScenarioRun"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: source-neutral platform scenario runs must use the platform scenario-run persistence store (${token})`);
      }
    }
    for (const token of [
      "const scenarioRuns: AiScenarioRunRecord[]",
      "runs.unshift("
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: source-neutral platform scenario run history must not be kept in memory (${token})`);
      }
    }
  }
  if (file === "apps/api/src/platform/scenarios/platform_scenario_runs.ts") {
    for (const token of [
      "PlatformPersistenceService",
      "persistenceService.writeBatch",
      "kind: \"scenario-run.upsert\"",
      "eventType: \"ai.scenario_run.completed\"",
      "requireScenarioRunPersistence",
      "rethrowConfiguredPersistenceError"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform scenario runs must persist through PostgreSQL with runtime-scoped file fallback (${token})`);
      }
    }
  }
}

export function checkActionTargetBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  if (file === "packages/shared/src/actions.ts") {
    for (const token of [
      "ActionExecutionTarget",
      "ActionTargetValidationResult",
      "savedObjectSetId?: string",
      "targetValidation?: ActionTargetValidationResult",
      "objectPreview?: ActionSavedObjectPreview",
      "ActionTypeRegistryConfigurationRouteResponse",
      "ActionTypeRegistryValidationRouteResponse",
      "ActionTypeRouteResponse",
      "ActionValidationListRouteResponse",
      "ActionValidationDetailRouteResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: action validation contract must support validated saved ObjectSet execution targets (${token})`);
      }
    }
  }
  if (isPlatformRouteContributionSource(file)) {
    if (!source.includes("function actionRoute")) {
      errors.push(`${file}: action routes must use a runtime-aware contribution so target validation can use core.objects`);
    }
    if (!source.includes('runtimeCapabilityService(runtime, "core.objects", "objects")')) {
      errors.push(`${file}: action route contribution must pass core.objects for saved ObjectSet target validation`);
    }
  }
  if (file === "apps/api/src/routes/action_registry_routes.ts") {
    for (const token of [
      "readActionTypeValidationRequest",
      "objects?: PlatformObjectService",
      "savedObjectSetTargetPolicy",
      "targetPolicy",
      "actionRegistryForScopeWithOverlays",
      "validateActionRegistryForScopeWithOverlays",
      "actionTypeForScopeWithOverlays",
      "actionValidationSupportedForScope",
      "actions.validateRequest",
      "ActionTypeValidationRequest",
      "actionTypeValidationRequestSchema"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: action validation route must delegate scope and saved ObjectSet execution target validation through PlatformActionService (${token})`);
      }
    }
    if (source.includes("readJsonBody<unknown>")) {
      errors.push(`${file}: action validation route must parse ActionTypeValidationRequest, not unknown`);
    }
    for (const token of [
      "requireActionValidationAuditAccess",
      "action validation audit access requires platform admin permission"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: action validation audit list/detail routes must require platform admin access (${token})`);
      }
    }
    for (const token of [
      "../actions/registry/registry_route_model.js",
      "buildActionTypeRegistryConfigurationRouteResponse",
      "buildActionTypeRegistryValidationRouteResponse",
      "buildActionTypeRouteResponse",
      "buildActionValidationListRouteResponse",
      "buildActionValidationDetailRouteResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: action registry routes must delegate response shaping through the backend route model (${token})`);
      }
    }
    for (const token of [
      "configuration: actionTypes.configuration",
      "validation: actionTypes.configuration.validation",
      "validations: await actions.listValidations",
      "validation: await actions.getValidation",
      "actionType: actions.get"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: action registry routes must not inline registry response shaping (${token})`);
      }
    }
    for (const token of [
      "function actionProjectScope",
      "function actionVisibleInScope",
      "function actionVisibleGlobally",
      "function actionRegistrySummary",
      "validateActionTypeRequest"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: action routes must not inline action service scope or target validation logic (${token})`);
      }
    }
  }
  if (file === "apps/api/src/actions/registry/service.ts") {
    for (const token of [
      "#shared/actions",
      "PlatformActionRegistryScope",
      "createScopedActionService",
      "actionRegistryForScope",
      "actionRegistryForScopeWithOverlays",
      "validateActionRegistryForScopeWithOverlays",
      "actionTypeForScopeWithOverlays",
      "actionValidationSupportedForScope",
      "actionTypeDefinitionFromFoundryConfigDraft",
      "listFoundryConfigPublishedHistory",
      "listPublishedDrafts",
      "publishedFoundryConfigActionState",
      "validateScopedActionTypeRequest",
      "validateActionTypeRequest"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: action runtime service facade must own scoped registry and validation orchestration (${token})`);
      }
    }
    if (/listDrafts\s*\(\s*\{[\s\S]{0,300}status:\s*"published"[\s\S]{0,300}kind:\s*"action_type"/.test(source)) {
      errors.push(`${file}: action overlays must read Foundry Config published-draft pages, not capped draft lists`);
    }
    for (const token of ["readJsonBody", "sendJson", "sendRouteError", "../route_helpers", "../http", "IncomingMessage", "ServerResponse"]) {
      if (source.includes(token)) {
        errors.push(`${file}: action runtime service facade must stay independent from HTTP route handling (${token})`);
      }
    }
  }
  if (file === "apps/api/src/actions/registry/registry_route_model.ts") {
    for (const token of [
      "#shared/actions",
      "ActionTypeRegistryConfigurationRouteResponse",
      "ActionTypeRegistryValidationRouteResponse",
      "ActionTypeRouteResponse",
      "ActionValidationListRouteResponse",
      "ActionValidationDetailRouteResponse",
      "buildActionTypeRegistryConfigurationRouteResponse",
      "buildActionTypeRegistryValidationRouteResponse",
      "buildActionTypeRouteResponse",
      "buildActionValidationListRouteResponse",
      "buildActionValidationDetailRouteResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: action registry route model must own API response projection helpers (${token})`);
      }
    }
    for (const token of ["readJsonBody", "sendJson", "sendRouteError", "../route_helpers", "../http", "IncomingMessage", "ServerResponse"]) {
      if (source.includes(token)) {
        errors.push(`${file}: action registry route model must stay independent from HTTP route handling (${token})`);
      }
    }
    for (const token of [
      "export type ActionTypeRegistryConfigurationRouteResponse =",
      "export type ActionTypeRegistryValidationRouteResponse =",
      "export type ActionTypeRouteResponse =",
      "export type ActionValidationListRouteResponse =",
      "export type ActionValidationDetailRouteResponse =",
      "export interface ActionTypeRegistryConfigurationRouteResponse",
      "export interface ActionTypeRegistryValidationRouteResponse",
      "export interface ActionTypeRouteResponse",
      "export interface ActionValidationListRouteResponse",
      "export interface ActionValidationDetailRouteResponse"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: action registry route model must not duplicate shared response DTOs locally (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/types.ts") {
    for (const token of [
      "ActionTypeRegistryConfigurationRouteResponse",
      "ActionTypeRegistryValidationRouteResponse",
      "ActionTypeRouteResponse",
      "ActionTypeValidationRequest",
      "ActionTypeValidationResponse",
      "ActionValidationListRouteResponse",
      "ActionValidationDetailRouteResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: foundry-web action DTOs must be re-exported from shared contracts (${token})`);
      }
    }
  }
  if (file === "apps/api/src/actions/validation/action_validation_service.ts") {
    for (const token of ["validateActionTarget", "targetValidation", "ActionTypeValidationServiceInput", "SavedObjectSetTargetPolicy", "readActionTypeValidationRequest"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: action validation service must validate and enrich saved ObjectSet execution targets (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/governed_write.ts") {
    for (const token of [
      "prepareGovernedWriteProposalRequest",
      "routeObjectSetPrincipal",
      "actions?: PlatformActionService",
      "objects?: PlatformObjectService",
      "WriteProposalListResponse",
      "WriteProposalDetailResponse",
      "WriteProposalResponse",
      "WriteProposalTransitionResponse",
      "WriteDryRunResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed write routes must delegate target policy and validation through the write proposal request service (${token})`);
      }
    }
    for (const token of [
      "validateActionTarget",
      "savedObjectSetTargetPolicy",
      "targetValidation = await",
      "executionTarget: targetValidation.executionTarget"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: governed write routes must not inline target validation or request enrichment (${token})`);
      }
    }
    for (const token of [
      "sendJson(response, { proposals:",
      "sendJson(response, { proposal:",
      "sendJson(response, await proposals.",
      "sendJson(response, await dryRuns.",
      "sendJson(response, await executions."
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: governed write routes must type successful responses with shared action DTOs (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/governed_write_outcome_routes.ts") {
    for (const token of [
      "#shared/actions",
      "PlatformWriteProposalService",
      "PlatformWriteExecutionService",
      "PlatformObjectService",
      "WriteShadowExecutionRequest",
      "WriteShadowExecutionResponse",
      "WriteOutcomeEvidenceSourceCatalogResponse",
      "WriteOutcomeObservationRequest",
      "WriteOutcomeObservationResponse",
      "WriteDecisionReviewRequest",
      "WriteDecisionReviewResponse",
      "WriteExecutionRequest",
      "WriteExecutionResponse",
      "requireGovernedActionExecutionAccess",
      "sendRouteError"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed write outcome routes must preserve scoped lifecycle contracts (${token})`);
      }
    }
  }
  if (file === "apps/api/src/actions/proposals/write_proposal_request_service.ts") {
    for (const token of [
      "#shared/actions",
      "validateActionTarget",
      "savedObjectSetTargetPolicy",
      "SavedObjectSetTargetPolicy",
      "prepareGovernedWriteProposalRequest",
      "PlatformActionService",
      "PlatformObjectService",
      "PlatformObjectSetPrincipal",
      "executionTarget: targetValidation.executionTarget",
      "targetValidation"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed write proposal request service must own target policy, validation, and request enrichment (${token})`);
      }
    }
    for (const token of ["IncomingMessage", "ServerResponse", "readJsonBody", "sendJson", "sendRouteError", "../http", "../route_helpers", "objectSetPrincipalFromRequest"]) {
      if (source.includes(token)) {
        errors.push(`${file}: governed write proposal request service must stay independent from HTTP route handling (${token})`);
      }
    }
  }
  if (file === "apps/api/src/actions/validation/action_target_validation.ts") {
    for (const token of ["savedObjectSetId", "loadSavedObjectSetTarget", "actionAcceptsObjectType", "free-text target", "requireSavedObjectSet", "savedObjectSetExecutionTarget"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: action target validation must verify saved ObjectSets and ontology object types (${token})`);
      }
    }
    if (source.includes("properties: record.properties")) {
      errors.push(`${file}: action execution target previews must use saved_object_target_preview.ts instead of full object properties`);
    }
  }
}
